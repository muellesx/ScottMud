// The experience a kill gives, measured: the game never shows experience as a number, but it does say how much Scar
// has gained since he logged in, as a word ("You have made slight progress since you logged in.", and GMCP
// char.vitals "progress"). std/player/stats_sec.c query_exp_gain_desc: the gain (combat + general experience since
// login, or since "stats reset") over a limit of max(experience at login / 15, 75000) (sys/state_desc.h
// SD_IMPROVE_MIN), in 19 even words (SD_PROGRESS, lib get_num_desc). Below 1.125 million experience, then, each word
// is 75000 / 19 ≈ 3947 experience: counting kills, by kind, between one word and the next measures what each kind is
// worth.
// A session counts from a fresh login ("Last login at", not a reconnect from linkdead, which keeps the game's count)
// or "stats reset". Used only once "stats" has shown him not recovering from a death ("You are currently recovering
// your lost experience at an increased rate": a boost the mudlib snapshot doesn't have, by an unknown factor), and
// not if he died in it (a death takes experience).
// A guild takes its tax off the top (std/living/savevars.c add_exp_combat: stat_exp = exp × (1 − brute), then less
// stat_exp × query_guild_pref_total() / 100, the sum of his guilds' rates): the counter, which reads exp_combat +
// exp_general, sees only what's left. The rate isn't shown anywhere (each guild sets its own, set_guild_pref), so
// unless the player gives it, it's measured: the readings since he joined, against what the same foes were worth
// before he did.

import { bruteBand } from './mechanics';

export const PROGRESS_WORDS = ['insignificant', 'a tiny amount of', 'minimal', 'slight', 'low', 'a little', 'some', 'modest', 'decent', 'nice', 'good', 'very good', 'major', 'great', 'extremely good', 'awesome', 'immense', 'tremendous', 'fantastic'];
/** Experience in one progress word, below 1.125 million experience (SD_IMPROVE_MIN / 19). */
export const PROGRESS_STEP = 75000 / PROGRESS_WORDS.length;

/** The word's step: 0 "insignificant" up to 18; -1 "no measurable" (nothing gained). Null if it isn't one. */
export function progressStep(word: string): number | null {
  const w = word.trim().toLowerCase();
  if (w === 'no measurable') return -1;
  const i = PROGRESS_WORDS.indexOf(w);
  return i < 0 ? null : i;
}

export interface XpSession {
  /** When it began (a login, or "stats reset"). */
  at: string;
  /** He was recovering from a death: experience came faster, by a factor not known (and a death takes some). */
  recovering?: boolean;
  /** "stats" showed him not recovering: its count is plain experience. Only these are used. */
  clean?: boolean;
  /** He died: how many progress readings had been seen by then (those after it are no use). */
  diedAt?: number;
  /** The foes he killed, in order (their descriptions: "orcish runt"). */
  kills: string[];
  /** The progress word seen, after how many of the kills. */
  /** b: the brute factor then (as "stats" last put it), which took its share of each kill's experience. */
  obs: { k: number; step: number; b?: number }[];
  /** He joined a guild during it: the readings from this one on are taxed. */
  taxFrom?: number;
}
/** His guild (the one whose tax is taken), from when he joined, and its rate if the player gave it. */
/** changed: when his guilds changed after that (another joined, one left for another): the rate is a new one from each. */
export interface XpGuild { name: string; joined: string; taxPct?: number; changed?: string[] }
/** His guilds after joining one more: a layman guild goes beside what he had, an occupation takes the last one's place. */
export function guildJoined(was: XpGuild | null, name: string, layman: boolean, at: string): XpGuild {
  return was ? { name: layman ? `${was.name} and the ${name}` : name, joined: was.joined, changed: [...(was.changed ?? []), at] } : { name, joined: at };
}
export interface XpData { version: 1; sessions: XpSession[]; /** his brutality as "stats" last put it ("slightly touchy"), and the brute factor's middle */ brute?: { word: string; b: number; at: string }; /** rebuilt from the logs then (xp-seed.json): a store from an older rebuild takes the newer one */ rebuiltAt?: string }

/** raw: a kill's experience before brutality (exp_on_kill); xp: what Scar gets of it at his brutality and guild tax now; margin: on xp. */
export interface XpFit { raw: number; xp: number; margin: number; kills: number }
/** The guild tax in use: given by the player, or measured (with its doubt and how many readings), or not known yet. */
export interface XpTax { guild: string; pct: number | null; sd?: number; readings: number; given: boolean }

export class XpMeter {
  data: XpData;
  /** The guild tax the last fit used (null: not in a guild). */
  tax: XpTax | null = null;
  constructor(raw: unknown, private changed: () => void = () => {}, private clock: () => string = () => new Date().toISOString(), private guild: () => XpGuild | null = () => null, private joinedNow: (name: string, layman: boolean) => void = () => {}) {
    const d = raw as Partial<XpData> | null;
    this.data = { version: 1, sessions: Array.isArray(d?.sessions) ? d!.sessions : [], ...(d?.rebuiltAt ? { rebuiltAt: d.rebuiltAt } : {}), ...(d?.brute ? { brute: d.brute } : {}) };
  }
  private get cur(): XpSession | undefined { return this.data.sessions.at(-1); }
  /** He's getting back experience lost to a death in this count (as "stats" last showed): undefined when not known. */
  get recovering(): boolean | undefined { const c = this.cur; return c ? (c.recovering ? true : c.clean ? false : undefined) : undefined; }
  /** A new count: he logged in, or reset the counter. */
  start() {
    const c = this.cur;
    if (c && !c.kills.length && !c.obs.length) { c.at = this.clock(); return; }
    this.data.sessions.push({ at: this.clock(), kills: [], obs: [] });
    if (this.data.sessions.length > 400) this.data.sessions.splice(0, this.data.sessions.length - 400);
    this.changed();
  }
  /** The progress word (GMCP or the "stats" line). */
  progress(word: string, fromStats = false) {
    const step = progressStep(word);
    if (step === null) return;
    if (!this.cur) this.start();
    const c = this.cur!, last = c.obs.at(-1);
    if (last && last.k === c.kills.length && last.step === step) return;
    c.obs.push({ k: c.kills.length, step, ...(this.data.brute ? { b: this.data.brute.b } : {}) });
    // ("stats" says it's recovering just before the progress line: not said, he isn't)
    if (fromStats && !c.clean && !c.recovering && this.lines - this.recoveringLine > 15) c.clean = true;
    // (a count begun while recovering, and "stats" no longer says so: the recovery is over, and a fresh count would be clean)
    if (fromStats && c.recovering && this.lines - this.recoveringLine > 15) this.recoveryOver = true;
    this.changed();
  }
  private recoveringLine = -1e9;
  /** "stats" showed a count that began while recovering, with the recovery now over. */
  recoveryOver = false;
  /** What a "stats" would settle now: 'confirm' (this count not yet shown free of a recovery), 'recheck' (it began while recovering: whether that's over), or null (nothing). */
  statsDue(): 'confirm' | 'recheck' | null {
    const c = this.cur;
    if (!c) return 'confirm';
    if (c.clean || c.diedAt !== undefined) return null;
    return c.recovering ? 'recheck' : 'confirm';
  }
  private lines = 0;
  kill(desc: string) {
    if (!this.cur) this.start();
    this.cur!.kills.push(desc.replace(/^(?:the|an?)\s+/i, '').trim().toLowerCase());
    this.changed();
  }
  /** A line of game text. */
  line(raw: string) {
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    this.lines++;
    let m: RegExpExecArray | null;
    if ((m = /^You have made (.+?) progress since you logged in\.$/.exec(l))) this.progress(m[1], true);
    else if (/^You are currently recovering your lost experience\b/.test(l)) { this.recoveringLine = this.lines; if (!this.cur) this.start(); if (!this.cur!.recovering && this.cur!.diedAt === undefined) { this.cur!.recovering = true; this.changed(); } } // (after a death in it: its readings before still count)
    // a fresh login (not a reconnect: "You were linkdead…" keeps the game's count going)
    else if (/^Last login at\s*:/.test(l)) this.start();
    // a death: the game restarts the count (std/player/death_sec.c calls reset_exp_gain_desc), so a new count starts
    // here. It's used once "stats" shows him not recovering (the live game's faster recovery after a death would
    // inflate it): the same rule as a login.
    else if (/^You die\.$/.test(l)) { if (!this.cur) this.start(); if (this.cur!.diedAt === undefined) this.cur!.diedAt = this.cur!.obs.length; this.data.sessions.push({ at: this.clock(), kills: [], obs: [] }); this.changed(); }
    else if (/^Resetting your progress counter\.$/.test(l)) this.start();
    else if ((m = /^You killed (.+?)\.$/.exec(l))) this.kill(m[1]);
    // joined a guild: the readings from here on are taxed
    // (the Academy's words, the School's, and the Minstrels', a layman guild: Scar's logs of 2026-12-16, -27 and -30)
    else if ((m = /^You are now a (?:member|student) of (?:the )?(.+?)!$/.exec(l) ?? /^You have joined [Tt]he (.+?)!$/.exec(l))) { if (!this.cur) this.start(); this.cur!.taxFrom = this.cur!.obs.length; this.changed(); this.joinedNow(m[1], /^You have joined/.test(l)); }
    // his brutality ("stats": "You are slightly touchy."): its share of each kill's experience is taken
    else if ((m = /^You are ((?:(?:slightly|somewhat|very|extremely) )?(?:pacifistic|meek|touchy|brutal|violent))\.$/.exec(l))) {
      const band = bruteBand(m[1]);
      if (band && this.data.brute?.word !== m[1]) { this.data.brute = { word: m[1], b: (band[0] + band[1]) / 2, at: this.clock() }; this.changed(); }
    }
  }

  /**
   * Experience a kill of each kind gives, fitted to every progress reading in the sessions that can be used (a fresh
   * count, "stats" showing him not recovering; up to a death, or the count going down): each says the experience so far,
   * the kills before it each worth its kind's share less the brutality then, lies within its word's range
   * ([step, step + 1) × PROGRESS_STEP; a word that didn't change bounds it from above as much as a new one from below).
   * Later sessions count more (`halfLifeDays`: he grows, and kills give him less). Each kind is held loosely to `prior`
   * (what its size predicts), or else to what his foes typically give. The answer is the average over the kill values
   * these readings allow (a seeded random walk over them, the same each time), and how far they spread (`margin`).
   * `kind` files a kill under its NPC entry.
   */
  /** The fit, worked out at once (see fitSteps). */
  fit(kind: (desc: string) => string, prior: (key: string) => { mid: number; sd: number } | null = () => null, halfLifeDays = 10, now = Date.now()): Map<string, XpFit> {
    const g = this.fitSteps(kind, prior, halfLifeDays, now);
    for (;;) { const r = g.next(); if (r.done) return r.value; }
  }
  /**
   * The fit, a slice at a time: it yields every few hundred proposals, so the window can run it in small pieces
   * between other work instead of freezing for the seconds it takes. Run to the end, it gives the same answer as fit.
   */
  *fitSteps(kind: (desc: string) => string, prior: (key: string) => { mid: number; sd: number } | null = () => null, halfLifeDays = 10, today = Date.now()): Generator<void, Map<string, XpFit>, void> {
    // the readings: kills by kind (each times what brutality left then), and the range the experience was in
    const obs: Reading[] = [];
    const killsOf = new Map<string, number>();
    const g = this.guild();
    // (when his guilds changed: each begins a new rate; none before the first)
    const changes = g ? [g.joined, ...(g.changed ?? [])].map(x => Date.parse(x)).sort((a, b) => a - b) : [];
    for (const s of this.data.sessions) {
      if (s.recovering || !s.clean) continue;
      const w = 0.5 ** ((today - Date.parse(s.at)) / 86_400_000 / halfLifeDays);
      const keys = s.kills.map(kind);
      let use = s.obs.slice(0, s.diedAt ?? s.obs.length);
      // (the count went down: a death or a reset not caught; nothing from there on)
      const down = use.findIndex((o, i) => i > 0 && o.step < use[i - 1].step);
      if (down > 0) use = use.slice(0, down);
      // which rate its readings were at: how many changes came before it, and one more from where he joined in it (a
      // session he joined in without it being seen: no telling which readings, so none of it)
      const began = Date.parse(s.at), next = Math.min(Infinity, ...this.data.sessions.filter(x => x !== s && Date.parse(x.at) > began).map(x => Date.parse(x.at)));
      const upTo = (t: number) => changes.filter(c => c < t).length, before = s.taxFrom === undefined ? changes.filter(c => c <= began).length : Math.max(0, upTo(next) - 1);
      if (s.taxFrom === undefined && changes.some(c => c > began && c < next)) continue;
      let lastK = 0;
      use.forEach((o, oi) => {
        if (o.k <= 0) return;
        const keep = 1 - (o.b ?? this.data.brute?.b ?? 0.4);
        const c = new Map<string, number>();
        for (let i = 0; i < o.k && i < keys.length; i++) c.set(keys[i], (c.get(keys[i]) ?? 0) + keep);
        obs.push({ c, lo: o.step < 0 ? -Infinity : o.step * PROGRESS_STEP, hi: o.step < 0 ? 0 : (o.step + 1) * PROGRESS_STEP, w, rate: Math.min(changes.length, before + (s.taxFrom !== undefined && oi >= s.taxFrom ? 1 : 0)) });
        lastK = Math.max(lastK, o.k);
      });
      for (let i = 0; i < lastK && i < keys.length; i++) killsOf.set(keys[i], (killsOf.get(keys[i]) ?? 0) + 1);
    }
    // the tax: as given; else measured, each rate from the readings at it, against what the untaxed ones make each foe worth
    const now = changes.length, taxed = obs.filter(o => o.rate === now), rates = new Map<number, number>([[0, 0]]);
    this.tax = g ? { guild: g.name, pct: null, readings: taxed.length, given: false } : null;
    if (g && g.taxPct !== undefined) { rates.set(now, g.taxPct / 100); this.tax = { guild: g.name, pct: g.taxPct, readings: taxed.length, given: true }; }
    if (g && obs.some(o => o.rate && !rates.has(o.rate))) {
      const before = yield* this.fitReadings(obs.filter(o => !o.rate), prior, killsOf);
      for (let k = 1; k <= now; k++) {
        const est = rates.has(k) ? null : estimateTax(obs.filter(o => o.rate === k), before);
        if (!est) continue;
        rates.set(k, est.t);
        if (k === now) this.tax = { guild: g.name, pct: est.t * 100, sd: est.sd * 100, readings: est.n, given: false };
      }
    }
    // (what he pays now: until the newest rate has readings, the last one known)
    const t = g ? [...rates].sort((x, y) => y[0] - x[0])[0][1] : 0;
    // with its rate known, a reading counts (each kill times what the tax left); without it, it waits
    const use = obs.filter(o => rates.has(o.rate!)).map(o => (o.rate ? { ...o, c: new Map([...o.c].map(([k, v]) => [k, v * (1 - rates.get(o.rate!)!)])) } : o));
    const raw = yield* this.fitReadings(use, prior, killsOf);
    // (fitted as the kill's own worth; what he gets now is that less his brutality now, and his guild's tax)
    const keepNow = (1 - (this.data.brute?.b ?? 0.4)) * (1 - t);
    return new Map([...raw].map(([k, f]) => [k, { raw: f.raw, xp: f.raw * keepNow, margin: f.sd * keepNow, kills: f.kills }]));
  }

  /** Each kind's worth before brutality (and tax), fitted to these readings. */
  private *fitReadings(obs: Reading[], prior: (key: string) => { mid: number; sd: number } | null, killsOf: Map<string, number>): Generator<void, Map<string, { raw: number; sd: number; kills: number }>, void> {
    const kinds = [...new Set(obs.flatMap(o => [...o.c.keys()]))];
    if (!kinds.length) return new Map();
    const n = kinds.length, idx = new Map(kinds.map((k, i) => [k, i]));
    const pri = kinds.map(k => prior(k));
    // what his foes typically give (before brutality): the middle of the predictions, else the steps over the kills
    const mids = pri.filter((p): p is { mid: number; sd: number } => !!p).map(p => p.mid).sort((a, b) => a - b);
    const per = obs.filter(o => o.lo > 0).map(o => o.lo / [...o.c.values()].reduce((t, v) => t + v, 0)).sort((a, b) => a - b);
    // (from the readings themselves: the experience over the kills, readings' middle. Not the predictions' middle: a few
    // big foes sized up as much stronger would make every kind not sized up worth thousands, and the common ones nothing)
    const typical = per.length ? Math.max(20, per[Math.floor(per.length / 2)]) : mids.length ? mids[Math.floor(mids.length / 2)] : 150;
    // (a prediction from "compare stats" is a hint at the scale only: its bands are coarse and go stale, and a confident
    // wrong one for a big foe killed a few times pushes the kills he made most of down to nothing. Held at ±150% of it.)
    const pm = kinds.map((_, i) => pri[i]?.mid ?? typical), ps = kinds.map((_, i) => (pri[i] ? Math.max(pri[i]!.sd, 1.5 * pri[i]!.mid, 20) : 2 * typical));
    // the readings each kind is in, and each reading's kills as a vector
    const cv = obs.map(o => { const v = new Float64Array(n); for (const [k, c] of o.c) v[idx.get(k)!] = c; return v; });
    const of: number[][] = kinds.map(() => []);
    cv.forEach((v, j) => v.forEach((c, i) => { if (c) of[i].push(j); }));
    const ll = (j: number, mu: number) => readingLl(obs[j], mu);
    // a random walk over the kill values (Metropolis, one kind at a time), seeded so the answer doesn't jitter
    let seed = 0x9e3779b9;
    const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
    // (it starts every kind at what the readings make typical, not at its prediction: kinds killed together trade off
    // along a narrow ridge, and a walk one kind at a time started far out along it, at a big foe's prediction, never
    // comes back within the time it has)
    const x = kinds.map(() => typical), mu = cv.map(v => v.reduce((t, c, i) => t + c * x[i], 0));
    const step = ps.map(s => s / 3), acc = new Array(n).fill(0);
    const sum = new Array(n).fill(0), sq = new Array(n).fill(0);
    const BURN = 1500, KEEP = 2500;
    // (each reading's likelihood at the values as they stand, kept: only a proposal's new ones are worked out)
    const cur = mu.map((m, j) => ll(j, m)), next = new Float64Array(cv.length);
    let work = 0;
    for (let it = 0; it < BURN + KEEP; it++) {
      for (let i = 0; i < n; i++) {
        const nx = x[i] + step[i] * gauss();
        if (nx <= 0) continue;
        let d = -((nx - pm[i]) ** 2 - (x[i] - pm[i]) ** 2) / (2 * ps[i] ** 2);
        for (const j of of[i]) { next[j] = ll(j, mu[j] + cv[j][i] * (nx - x[i])); d += next[j] - cur[j]; }
        work += of[i].length;
        if (Math.log(rnd()) < d) { for (const j of of[i]) { mu[j] += cv[j][i] * (nx - x[i]); cur[j] = next[j]; } x[i] = nx; acc[i]++; }
        // (while settling: steps sized for about a third accepted)
        if (it < BURN && it % 50 === 49) { const r = acc[i] / 50; step[i] *= r > 0.4 ? 1.3 : r < 0.2 ? 0.7 : 1; acc[i] = 0; }
      }
      if (it >= BURN) for (let i = 0; i < n; i++) { sum[i] += x[i]; sq[i] += x[i] * x[i]; }
      if (work > 20_000) { work = 0; yield; } // (a slice's worth: about 10 ms)
    }
    return new Map(kinds.map((k, i) => { const m = sum[i] / KEEP, sd = Math.sqrt(Math.max(0, sq[i] / KEEP - m * m)); return [k, { raw: m, sd, kills: killsOf.get(k) ?? 0 }]; }));
  }
}

/** rate: which guild tax it was at (0: none yet; then one more each time his guilds changed). */
interface Reading { c: Map<string, number>; lo: number; hi: number; w: number; rate?: number }

/** A reading's likelihood: its word's range, softened (general experience from other things, and its own rounding). */
function readingLl(o: Reading, mu: number): number {
  const sd = 300 + 0.04 * Math.max(Math.abs(mu), o.lo > 0 ? o.lo : 0);
  const a = o.lo === -Infinity ? -Infinity : (o.lo - mu) / sd, b = (o.hi - mu) / sd;
  // log(Φ(b) - Φ(a)), steadily
  if (a === -Infinity) return o.w * lnPhi(b);
  if (a > 0) return o.w * (lnPhi(-a) + Math.log(Math.max(1e-300, 1 - Math.exp(lnPhi(-b) - lnPhi(-a)))));
  return o.w * (lnPhi(b) + Math.log(Math.max(1e-300, 1 - Math.exp(lnPhi(a) - lnPhi(b)))));
}
function lnPhi(z: number) { return z > -6 ? Math.log(Math.max(1e-300, 0.5 * erfc(-z / Math.SQRT2))) : -0.5 * z * z - Math.log(-z) - 0.919; }

/**
 * The guild's rate from the readings since he joined: each says what he was credited, the kills before it each
 * worth what the readings before he joined made that foe worth (only readings whose every foe was measured then).
 * The rate's likelihood over 0–60%, in half-percent steps (a flat prior), gives its middle and spread.
 */
export function estimateTax(taxed: Reading[], before: Map<string, { raw: number; sd: number }>): { t: number; sd: number; n: number } | null {
  const usable = taxed.filter(o => o.lo > -Infinity || o.hi > 0).filter(o => [...o.c.keys()].every(k => before.has(k)));
  if (!usable.length) return null;
  const mus = usable.map(o => [...o.c].reduce((t, [k, c]) => t + c * before.get(k)!.raw, 0));
  const grid: { t: number; l: number }[] = [];
  for (let t = 0; t <= 0.6 + 1e-9; t += 0.005) grid.push({ t, l: usable.reduce((s, o, j) => s + readingLl({ ...o, w: 1 }, mus[j] * (1 - t)), 0) });
  const top = Math.max(...grid.map(x => x.l));
  const ws = grid.map(x => Math.exp(x.l - top)), W = ws.reduce((a, b) => a + b, 0);
  const mean = grid.reduce((s, x, i) => s + x.t * ws[i], 0) / W;
  const spread = Math.sqrt(grid.reduce((s, x, i) => s + (x.t - mean) ** 2 * ws[i], 0) / W);
  // (and the doubt in what each foe was worth before: the same for every reading, so it doesn't shrink with more of
  // them. Taken from the reading with the most behind it, its kinds' doubts added as if they went together)
  const j = mus.indexOf(Math.max(...mus)), o = usable[j];
  const rel = mus[j] > 0 ? [...o.c].reduce((t, [k, c]) => t + c * before.get(k)!.sd, 0) / mus[j] : 0;
  return { t: mean, sd: Math.hypot(spread, (1 - mean) * rel), n: usable.length };
}

/** The complementary error function (Numerical Recipes erfcc, good to 1.2e-7). */
function erfc(x: number): number {
  const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
