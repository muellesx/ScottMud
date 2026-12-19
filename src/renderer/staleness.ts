// When a room's write-up is due another look. Two exact signals (ageing comes later):
//   1. The game's text for it changed: its description no longer matches the one it was described
//      from (the time of day and the weather aside), or it lists a way out it didn't have.
//   2. A skill stood in its way ("You can't make out the runes", "too steep to climb") and Scar has
//      trained that skill since. Rooms where nothing stood in the way never care about his skills.

import type { Room } from './mapper';
import { dirVector, normalizeDir } from './mapper';

/** The game saying a skill stood in the way, and which skill. */
export const SKILL_GATES: { skill: string; re: RegExp }[] = [
  { skill: 'language', re: /\b(?:you (?:can(?:no|')t|cannot|fail to|are unable to|do not|don't) (?:read|understand|decipher|make (?:out|sense of))|written in (?:a |an )?(?:strange|foreign|unknown|ancient|unfamiliar|alien) (?:language|script|tongue|letters|runes)|in a (?:language|tongue) you (?:do not|don't) (?:know|understand))\b/i },
  { skill: 'climb', re: /\b(?:too (?:difficult|hard|steep|high|slippery) (?:to climb|for you to climb|for you)|you (?:fail|try) to climb|you (?:slip|fall) (?:down|back|off)|(?:you )?(?:can(?:no|')t|cannot) climb)\b/i },
  { skill: 'swim', re: /\b(?:(?:the )?current is too strong|too (?:deep|dangerous|rough|cold) (?:to swim|for you)|you (?:fail|struggle) to swim|you (?:can(?:no|')t|cannot) swim|you (?:almost|nearly) drown)\b/i },
  { skill: 'herbalism', re: /\b(?:you (?:do not|don't|can(?:no|')t|cannot) (?:recogni[sz]e|identify|find any) (?:any |the )?(?:herbs?|plants?)|you search for herbs.*\b(?:nothing|fail)|you are not (?:skilled|knowledgeable) enough (?:in|with) herbs)\b/i },
  { skill: 'open lock', re: /\b(?:you fail to (?:pick|unlock|open) the lock|the lock (?:resists|is too (?:difficult|complex))|you (?:can(?:no|')t|cannot) pick)\b/i },
  { skill: 'awareness', re: /\b(?:you (?:sense|feel) (?:that )?(?:something|there) (?:is )?(?:hidden|here)|you have a feeling (?:that )?(?:something|there)'?s? (?:hidden|more)|you suspect (?:something|there is more))\b/i },
];

/** A line of the game's reply showing a skill stood in the way: the skill, or null. */
export function skillGate(line: string): string | null {
  for (const g of SKILL_GATES) if (g.re.test(line)) return g.skill;
  return null;
}

/**
 * Why a described room is due another look (empty: it isn't). `trained` is how many lessons Scar has
 * had in a skill.
 */
export function staleWhy(r: Room, trained: (skill: string) => number): string[] {
  const e = r.explored;
  if (!e || (e.status !== 'described' && e.status !== 'nothing')) return [];
  const why: string[] = [];
  // 1. the game's text changed (the scene, not the time of day: two descriptions of a different place, or one that matters)
  // (many rooms rotate their other sentences from visit to visit, weather, birds, passers-by: only the
  // name and the opening sentence, which stay put through that, count; a rework changes them)
  // (the time of day aside: Krynn rooms open "It is morning on a trail…" / "It is evening on a trail…")
  // (and the sky and the weather: Krynn's roads open "The day sky is grey, with heavy winter clouds…", which turns
  // with the season: the first sentence that isn't about them is what counts)
  const SKY = /\b(?:sky|skies|sun|sunlight|moon|moons|moonlight|clouds?|cloudy|rain|raining|drizzle|snow|snowing|snowflakes|weather|winds?|breeze|winter|summer|autumn|spring|season|stars?|starlight|daylight|fog|mist|haze|dawn|dusk|twilight)\b/i;
  const opening = (t: string) => { const ss = t.split(/(?<=[.!?])\s+/).filter(Boolean); return ss.find(x => !SKY.test(x)) ?? ss[0] ?? ''; };
  const first = (t: string) => opening(t).toLowerCase()
    .replace(/\b(?:it is|it's)\s+(?:early |late |mid-?)?(?:morning|evening|night|afternoon|noon|dawn|dusk|midnight|day|daytime|nighttime)\b,?\s*(?:on|in|at|along|by)?\s*/g, '')
    .replace(/\b(?:morning|evening|night|afternoon|noon|dawn|dusk|midnight|sunrise|sunset|daytime|nighttime)\b/g, '')
    .replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  // the share of words two texts have in common (0-1)
  const alike = (x: string, y: string) => { const A = new Set(x.match(/[a-z']{3,}/g) ?? []), B = new Set(y.match(/[a-z']{3,}/g) ?? []); let n = 0; for (const w of A) if (B.has(w)) n++; return n / (A.size + B.size - n || 1); };
  const T = /\b(?:twilight|shadowy|dark|darkened|moonlit|sunlit|misty|foggy|rainy|snowy)\b/g; // (the light and the weather in a room's name)
  const nameThen = first(e.name ?? r.name).replace(T, ''), nameNow = first(r.name).replace(T, '');
  const dark = (t?: string) => !t || /^(?:a dark room|it is too dark to see|it's too dark)/i.test(t.trim());
  if (dark(r.desc) || dark(r.name)) { /* seen without light now: says nothing about the room */ }
  else if (dark(e.desc) || dark(e.name)) why.push('it was described in the dark');
  else if (e.desc && r.desc && (alike(nameThen, nameNow) < 0.5 || alike(first(e.desc), first(r.desc)) < 0.5)) why.push('the game describes it differently now');
  const was = new Set(e.exits ?? []), hidden = new Set(r.hidden ?? []);
  // (only ways the game lists by direction: boarding a ship, "back", "disembark" are ScottMud's own additions)
  const added = Object.keys(r.exits).filter(x => !was.has(x) && !hidden.has(x) && !r.transit?.[x] && dirVector(normalizeDir(x)) !== null);
  if (e.exits && added.length) why.push(`it has a way out it didn't have (${added.join(', ')})`);
  // 2. a skill stood in the way, and he has trained it since
  for (const g of r.skillGates ?? []) if (trained(g.skill) > g.rev) why.push(`${g.skill} stood in the way ("${g.text.slice(0, 70)}"), and Scar has trained it since`);
  return why;
}
