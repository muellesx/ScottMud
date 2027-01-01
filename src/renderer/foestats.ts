// A foe's own stats, from every "compare stats with" of it (genesis-mudlib cmd/live/state.c compare_living).
//
// One comparison says only which of seven bands the foe's stat over Scar's lies in: a stat of 53 against "a bit
// stronger" is anywhere from 56 to 83. But Scar's own stats grow, and each time they do the bands' edges move, so
// comparisons made at different times cut the range from different sides. And a creature's six stats run together (a
// maker gives it a level, and stats around it), so what's known of five says something of the sixth. This works out
// what all of it allows at once, by the game's own arithmetic: how likely each reading is for every value the stat
// could have, times how likely that value is beside its other stats. The answer is the middle of what's left, and its
// spread is the doubt.

import { estimate, type Estimate } from './estimate';

/** One stat of one comparison: the step (0 "about as" to 3 "much"), who's ahead (+1 the foe, -1 Scar), Scar's own stat then. */
export interface CompareReading { step: number; ahead: 1 | -1; lo: number; hi: number }

/** How far a creature's stats stray from its level, and copies of a kind from one another (log scale): fitted on the Codex. */
export const STAT_SCATTER = 0.2, COPY_SCATTER = 0.06;
/** Some stats stray much further (a mage's INT, an animal's WIS): this share of them, by this much. */
const WILD = 0.3, WIDE = 0.9;
/** A reading that belongs to another creature, or was made while a spell or herb had changed a stat: this share says nothing. */
const ODD = 0.03;

/** How creatures' levels spread (ln): the middle one and the spread, over those in the Codex whose readings bound them both ways. */
export const LEVELS_MID = Math.log(55), LEVELS_SD = 0.75;

const N = 72, LO = Math.log(2), HI = Math.log(450), DX = (HI - LO) / (N - 1);
const V = Array.from({ length: N }, (_, i) => Math.exp(LO + i * DX));

/** The step the game would say for two numbers, by its own whole-number arithmetic (0 to 3). */
export function compareStep(a: number, b: number): number {
  const big = Math.max(a, b), small = Math.min(a, b);
  return big <= 0 ? 0 : Math.min(3, Math.floor((100 - Math.floor(80 * small / big)) * 4 / 100));
}

/**
 * How likely a reading is for each value of the foe's stat: over where Scar's own could be in its range, the game's
 * draw on each side (up to a tenth of the average of the two), and how copies of a kind differ.
 */
function likelihood(r: CompareReading): Float64Array {
  const out = new Float64Array(N);
  const mine = [1 / 6, 1 / 2, 5 / 6].map(f => r.lo + f * (r.hi - r.lo));
  const copy = [-1.4, -0.7, 0, 0.7, 1.4].map(z => ({ m: Math.exp(z * COPY_SCATTER), w: Math.exp(-z * z / 2) }));
  const W = copy.reduce((s, c) => s + c.w, 0);
  for (let i = 0; i < N; i++) {
    let p = 0;
    for (const s of mine) for (const c of copy) {
      const v = V[i] * c.m, top = Math.max(0, Math.floor((s + v) / 20) - 1);
      for (const n1 of [0, top]) for (const n2 of [0, top]) {
        const me = s + n1, it = v + n2;
        // ("about as" is said the same whoever is ahead)
        const step = compareStep(me, it);
        if (step === r.step && (step === 0 || (it > me) === (r.ahead > 0))) p += c.w;
      }
    }
    out[i] = ODD / 7 + (1 - ODD) * p / (mine.length * W * 4);
  }
  return out;
}

/** Every reading said "much" more (or less) than Scar: that sets only one end of it. */
function openEnded(rs: CompareReading[]): string | undefined {
  if (rs.some(r => r.step !== 3 || r.ahead !== rs[0].ahead)) return undefined;
  return rs[0].ahead > 0 ? `only known to be over about ${Math.round(Math.max(...rs.map(r => r.lo / 0.325)))}: the rest is how big creatures usually are` : `only known to be under about ${Math.round(Math.min(...rs.map(r => r.hi * 0.325)))}`;
}

export type StatEstimates<K extends string> = Partial<Record<K, Estimate>>;

/**
 * Its stats, worked out together from its readings by stat. `also`: what else is known of one (its CON from the hit
 * points fights measured) or of its average (the experience a kill gives), as estimates.
 */
export function inferStats<K extends string>(readings: Partial<Record<K, CompareReading[]>>, keys: readonly K[], also: { stat?: Partial<Record<K, Estimate>>; average?: Estimate } = {}, scatter = STAT_SCATTER): { stats: StatEstimates<K>; average: Estimate | null } {
  const gauss = (e: Estimate, v: number) => Math.exp(-0.5 * ((v - e.value) / Math.max(e.sd, e.value * 0.02)) ** 2) + 1e-6;
  const lik = new Map<K, Float64Array>();
  for (const k of keys) {
    const rs = readings[k] ?? [], e = also.stat?.[k];
    if (!rs.length && !e) continue;
    const log = new Float64Array(N);
    // (the same reading again, Scar unchanged, is the same evidence but for the copy it was made of: it counts, less and less)
    const same = new Map<string, { r: CompareReading; n: number }>();
    for (const r of rs) { const key = `${r.step}|${r.step ? r.ahead : 0}|${r.lo.toFixed(1)}|${r.hi.toFixed(1)}`; const x = same.get(key); if (x) x.n++; else same.set(key, { r, n: 1 }); }
    for (const { r, n } of same.values()) { const l = likelihood(r); const w = Math.sqrt(n); for (let i = 0; i < N; i++) log[i] += w * Math.log(l[i]); }
    if (e) for (let i = 0; i < N; i++) log[i] += Math.log(gauss(e, V[i]));
    const top = Math.max(...log);
    lik.set(k, log.map(x => Math.exp(x - top)));
  }
  if (!lik.size) return { stats: {}, average: null };
  // how likely each value is beside a creature's level
  const near = new Float64Array(2 * N);
  for (let d = 0; d < 2 * N; d++) near[d] = (1 - WILD) * Math.exp(-0.5 * (d * DX / scatter) ** 2) / scatter + WILD * Math.exp(-0.5 * (d * DX / WIDE) ** 2) / WIDE;
  // each stat's evidence at each level; and the level's, from all of them
  const ev = new Map<K, Float64Array>();
  const level = new Float64Array(N);
  for (const [k, l] of lik) { const m = new Float64Array(N); for (let L = 0; L < N; L++) { let s = 0; for (let i = 0; i < N; i++) s += l[i] * near[Math.abs(i - L)]; m[L] = s; } ev.set(k, m); }
  for (let L = 0; L < N; L++) { let x = -0.5 * ((Math.log(V[L]) - LEVELS_MID) / LEVELS_SD) ** 2; for (const m of ev.values()) x += Math.log(m[L] + 1e-300); if (also.average) x += Math.log(gauss(also.average, V[L])); level[L] = x; }
  const top = Math.max(...level);
  for (let L = 0; L < N; L++) level[L] = Math.exp(level[L] - top);
  const stats: StatEstimates<K> = {};
  const flat = new Float64Array(N).fill(1);
  let sum = 0, varSum = 0, reads = 0;
  for (const k of keys) {
    const l = lik.get(k) ?? flat, m = ev.get(k);
    let w = 0, s = 0, q = 0;
    for (let i = 0; i < N; i++) {
      if (!l[i]) continue;
      let p = 0;
      for (let L = 0; L < N; L++) p += level[L] / (m ? m[L] + 1e-300 : 1) * near[Math.abs(i - L)];
      p *= l[i]; w += p; s += p * V[i]; q += p * V[i] * V[i];
    }
    const v = s / w, sd = Math.sqrt(Math.max(0, q / w - v * v) + (v * DX) ** 2 / 12), n = readings[k]?.length ?? 0;
    stats[k] = estimate(v, sd, n, also.stat?.[k] ? 'measured' : n ? 'appraised' : 'guess', also.stat?.[k] ? undefined : !n ? 'never compared: judged from its other stats' : openEnded(readings[k]!));
    sum += v; varSum += sd * sd; reads = Math.max(reads, n);
  }
  // (their doubts partly go together, through the level: halfway between independent and one)
  const k = keys.length, sdInd = Math.sqrt(varSum) / k, sdAll = Math.sqrt(varSum / k);
  return { stats, average: estimate(sum / k, (sdInd + sdAll) / 2, reads, also.average ? 'measured' : 'appraised') };
}
