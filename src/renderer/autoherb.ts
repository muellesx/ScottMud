// Auto-herb: each time the herb cooldown runs out, the herb of his that does him the most good. What a herb does and how
// strongly is as his herb jar lists it (restore health/mana/fatigue, enhance a stat; min, norm, maj). Nothing the jar calls
// harmful, a poison or a cure, and nothing it hasn't listed, is ever taken, but for the skunk berry: the jar has it as
// "special", with no more said, and what it does was measured from Scar's logs (29 eaten, 70 bursts, 2026-12-20 to 31).
import type { JarSays } from './supplies';

export interface HerbChoice { name: string; count: number; jar?: JarSays }
/** How full each vital is, 0 to 1 (vitals.ts vitalFill); null or undefined while the game hasn't said. */
export type Fills = Partial<Record<'health' | 'mana' | 'fatigue', number | null>>;

const STR: Record<string, number> = { min: 1, norm: 2, maj: 3 };
/**
 * The skunk berry heals later, not at once: "You feel the nutritional benefits of the herb going to work in your body.", a
 * burst worth about one health word, two or three to a berry, at chance moments (30 s apart or a multiple of it) from the
 * eating to 273 s after it, and none later. So another goes down once that's over.
 */
export const LASTING_MS = 280_000;
export const isLasting = (name: string) => /\bskunk berr(?:y|ies)\b/i.test(name);
export const LASTING_EATEN = /^You eat (?:a|an|the) handful of small purple berries\.$/i;
/** Health this low ("in a bad shape" or worse) wants a herb that heals at once, before the skunk berry: a normal or strong one (a minor one gives a word at most, the berry two or three). */
const DANGER = 0.36;
/** Lost health counts for more than lost mana, and that for more than tiredness. */
const WEIGHT = { health: 1.5, mana: 1, fatigue: 0.7 } as const;
/** The stats worth raising in a fight, best first: more hit points, fewer blows taken, steadier nerves. */
const STATS = ['con', 'dex', 'dis', 'str', 'int', 'wis'];

/**
 * The herb to take now, or null when none would do anything. A skunk berry whenever the last one's effect is over (`lasting`
 * false), unless his health is so low that it can't wait. Then the vital furthest down that he has a herb for comes first: a strong
 * herb when a quarter or more is gone, else a weak one, so the strong ones last. With all of them full, a stat is raised, but
 * only in a fight, and none that's still raised (`raised`).
 */
export function pickHerb(herbs: HerbChoice[], fills: Fills, fight: boolean, raised: Set<string>, none: Set<string> = new Set(), lasting = false): HerbChoice | null {
  const berry = lasting ? undefined : herbs.find(h => h.count > 0 && isLasting(h.name));
  const have = herbs.filter(h => h.count > 0 && h.jar && STR[h.jar.str] && !none.has(h.name));
  const need = (Object.keys(WEIGHT) as (keyof typeof WEIGHT)[]).map(k => ({ k, gone: 1 - (fills[k] ?? 1) })).filter(x => x.gone > 0.001)
    .sort((a, b) => b.gone * WEIGHT[b.k] - a.gone * WEIGHT[a.k]);
  const danger = typeof fills.health === 'number' && fills.health <= DANGER;
  if (danger) need.sort((a, b) => Number(b.k === 'health') - Number(a.k === 'health'));
  if (berry && !(danger && have.some(h => h.jar!.section === 'restore' && h.jar!.type === 'health' && h.jar!.str !== 'min'))) return berry;
  for (const { k, gone } of need) {
    const of = have.filter(h => h.jar!.section === 'restore' && h.jar!.type === k);
    const dir = gone >= 0.25 ? -1 : 1;
    // (of two as strong, the one he has more of)
    of.sort((a, b) => dir * (STR[a.jar!.str] - STR[b.jar!.str]) || b.count - a.count);
    if (of.length) return of[0];
  }
  if (!fight) return null;
  const up = have.filter(h => h.jar!.section === 'enhance' && STATS.includes(h.jar!.type) && !raised.has(h.jar!.type));
  up.sort((a, b) => STATS.indexOf(a.jar!.type) - STATS.indexOf(b.jar!.type) || STR[b.jar!.str] - STR[a.jar!.str]);
  return up[0] ?? null;
}
