// One shape for every number the Codex works out, so each can say how far to trust it.
//
// The game hides its numbers behind words; everything here is inferred. An Estimate carries the value, its doubt
// (one standard deviation, in the value's own units), how many observations it rests on, and where it came from:
//  - 'measured':  fitted from play (fights, health readings, progress words);
//  - 'appraised': read from the game's own appraisal of a thing (noisy by skill: std/object.c);
//  - 'mudlib':    worked out from the mudlib's formulas and something known (a stat band, a skill level);
//  - 'guess':     a prior or a default, used until something better is known.
// The interface shows an estimate with its doubt, never as a bare number, and says which of these it is.

export type EstimateSource = 'measured' | 'appraised' | 'mudlib' | 'guess';

export interface Estimate {
  value: number;
  /** One standard deviation, in the value's units (0: exact). */
  sd: number;
  /** Observations it rests on (0 for a formula or a guess). */
  n: number;
  source: EstimateSource;
  /** What limits it, in a few words ("old logs: load not known"), when something does. */
  note?: string;
}

export const estimate = (value: number, sd: number, n: number, source: EstimateSource, note?: string): Estimate =>
  ({ value, sd: Math.max(0, sd), n, source, ...(note ? { note } : {}) });

/** A value known only to lie between two bounds, evenly likely anywhere between (a stat's word, a band): its middle and spread. */
export const fromBand = (lo: number, hi: number, source: EstimateSource, n = 0, note?: string): Estimate =>
  estimate((lo + hi) / 2, Math.abs(hi - lo) / Math.sqrt(12), n, source, note);

const RANK: Record<EstimateSource, number> = { measured: 3, appraised: 2, mudlib: 1, guess: 0 };

/**
 * Several estimates of one thing, combined by how sure each is (precision weights): the surer ones count for more,
 * and the result is surer than any of them. An exact one (sd 0) is the answer. Null when there are none.
 */
export function combine(parts: (Estimate | null | undefined)[]): Estimate | null {
  const ps = parts.filter((p): p is Estimate => !!p && Number.isFinite(p.value) && Number.isFinite(p.sd));
  if (!ps.length) return null;
  const exact = ps.find(p => p.sd === 0);
  if (exact) return exact;
  let w = 0, sum = 0, n = 0;
  for (const p of ps) { const k = 1 / (p.sd * p.sd); w += k; sum += k * p.value; n += p.n; }
  // (its source: the best kind among those that carry real weight, a tenth of the total or more)
  const weighty = ps.filter(p => 1 / (p.sd * p.sd) >= w / 10);
  const source = weighty.reduce((a, p) => (RANK[p.source] > RANK[a] ? p.source : a), 'guess' as EstimateSource);
  const notes = [...new Set(ps.map(p => p.note).filter((x): x is string => !!x))];
  return estimate(sum / w, Math.sqrt(1 / w), n, source, notes.join('; ') || undefined);
}

const erf = (x: number) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };

/** How sure it is, as one number: the chance the truth is within `within` (15%) of the value. 0 to 1. */
export function sureness(e: Estimate | null | undefined, within = 0.15): number {
  if (!e || !Number.isFinite(e.value) || !Number.isFinite(e.sd)) return 0;
  if (e.sd === 0) return 1;
  const half = Math.abs(e.value) * within;
  if (half === 0) return 0;
  return erf(half / (e.sd * Math.SQRT2));
}

/** 'good' (80%+ sure), 'mid' (50%+) or 'low': the colour a figure is shown in. */
export const grade = (e: Estimate | null | undefined): 'good' | 'mid' | 'low' => { const s = sureness(e); return s >= 0.8 ? 'good' : s >= 0.5 ? 'mid' : 'low'; };

const round = (v: number, sd: number) => { const d = sd >= 10 || Math.abs(v) >= 100 ? 0 : sd >= 1 || Math.abs(v) >= 10 ? (sd < 1 ? 1 : 0) : 1; return v.toFixed(d); };

/** "14 ±2", "4.8 ±0.9%", or just "14" when exact: never a bare number where there's doubt. */
export function show(e: Estimate, unit = ''): string {
  if (e.sd === 0) return `${round(e.value, 0)}${unit}`;
  const d = e.sd >= 10 || Math.abs(e.value) >= 100 ? 0 : e.sd >= 1 ? 0 : 1;
  return `${e.value.toFixed(d)} ±${e.sd.toFixed(d)}${unit}`;
}

const SOURCE_WORDS: Record<EstimateSource, string> = { measured: 'measured in play', appraised: 'from appraisals', mudlib: 'worked out from the game\'s formulas', guess: 'a rough guess so far' };

/** One line for a tooltip: where the figure comes from, what it rests on, how sure, and what limits it. */
export function explain(e: Estimate): string {
  const on = e.n ? `, from ${e.n} observation${e.n === 1 ? '' : 's'}` : '';
  return `${SOURCE_WORDS[e.source][0].toUpperCase()}${SOURCE_WORDS[e.source].slice(1)}${on}: ${Math.round(sureness(e) * 100)}% sure to be within 15%.${e.note ? ` Limited: ${e.note}.` : ''}`;
}
