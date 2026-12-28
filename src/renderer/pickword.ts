/**
 * The words that pick one living thing out of a room, for "compare stats with …", "exa …" and "kill …".
 *
 * The game matches the words given against every living thing there and counts an ordinal over all that answer to
 * them ("second gullible aghar" is the second of everything "gullible aghar" fits: parse_command), not over one
 * description. So: its first word and its noun ("gullible aghar"), or a word learnt for its kind when that fits nothing
 * else here; and where other descriptions answer to the words too, an ordinal over all of them, in the room's order.
 * ("A gullible chubby male aghar, a gullible chubby female aghar and a scared sickly female aghar.": "gullible aghar"
 * was the male every time, and the female was never sized up. Scar's log, 2026-12-22.)
 */
export const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/** Its words up to its noun: what someone's called comes before "of" ("elite guardsman of kabal" is a guardsman). */
const headOf = (desc: string) => { const w = desc.split(' '); const of = w.indexOf('of'); return of > 0 ? w.slice(0, of) : w; };

/** Whether a description answers to these words: each one is among its words, the last its noun. */
function answers(desc: string, words: string[]): boolean {
  const dw = headOf(desc);
  return dw[dw.length - 1] === words[words.length - 1] && words.every(x => dw.includes(x));
}

/**
 * desc: the description ("gullible chubby female aghar"); k: which copy of it (1 for the first); counts: the room's
 * living, by description, in the game's order, with how many of each; learnt: a word the game took for its kind before.
 */
export function pickWord(desc: string, k: number, counts: Map<string, number>, learnt?: string): string {
  const w = headOf(desc), noun = w[w.length - 1];
  const pick = w.length > 1 ? [w[0], noun] : [noun];
  const all = [...counts].filter(([d]) => answers(d, pick));
  const total = all.reduce((t, [, n]) => t + n, 0) || 1;
  if (total <= 1) {
    // (a learnt word, as long as nothing else here answers to it)
    const lw = learnt?.trim().toLowerCase().split(/\s+/);
    if (lw?.length && [...counts.keys()].every(d => d === desc || !answers(d, lw))) return learnt!;
    return pick.join(' ');
  }
  let before = 0;
  for (const [d, n] of all) { if (d === desc) break; before += n; }
  const i = before + k;
  return `${ORDINALS[i - 1] ?? i} ${pick.join(' ')}`;
}

/**
 * "thing" (secure/master/language.c parse_command_id_list: "one", "it", "thing", "item") is a name of every object, so
 * "compare stats with third thing" is the third of everything there, whatever its words: no noun to get wrong ("first
 * strong cityguard" was "You find no first strong cityguard.", the cityguard's noun being "human"; 945 of 3088 exa and
 * compare commands failed so, 2026-12-28). The count (sys/global/cmdparse.c visible_access) is over what's there grouped
 * by short description (COMPOSITE_SORT), Scar left out. What's in it differs by command: kill (cmd/live/social.c) the
 * room's own contents; compare stats (lib/commands.c parse_this_one) those and Scar's inventory; examine
 * (cmd/live/things.c look) also what's inside open containers (Scar's haversack, a corpse). Seen live: a shop's "A pair
 * of wooden oars and a large black banner." / "A slender young male human.": thing the oars, second the banner, third
 * the shopkeeper; a guard alone: thing the guard, second Scar's haversack.
 * Where the living fall among the room's things is the room's own order, which its listing doesn't show (it lists
 * things, then the living): taken as after them all until a compare's reply, which names whom it sized up, says.
 */
export interface StackPart { desc: string; n: number; living: boolean }
/** How many objects a listed group of things is: a heap of coins is one ("26 sybarun coins"); else as many as it says. */
export const objectsIn = (p: StackPart) => (/\bcoins?\b/i.test(p.desc) ? 1 : p.n);
/** Things listed before the living, as objects: the living's place in the count when nothing's been learnt. */
export const itemsFirst = (stack: StackPart[]) => stack.filter(p => !p.living).reduce((t, p) => t + objectsIn(p), 0);
/** The k-th copy of a living description: its place among the living (1 for the first), or null if not here. */
export function livingIndex(stack: StackPart[], desc: string, k: number): number | null {
  let before = 0;
  for (const p of stack) { if (!p.living) continue; if (p.desc === desc) return k <= p.n ? before + k : null; before += p.n; }
  return null;
}
/** Its words: "third thing", the living counted from `itemsBefore` objects (null past "tenth": too far to trust). */
export function thingWord(stack: StackPart[], desc: string, k: number, itemsBefore = itemsFirst(stack)): string | null {
  const j = livingIndex(stack, desc, k);
  if (j === null) return null;
  const n = itemsBefore + j;
  return n >= 1 && n <= ORDINALS.length ? (n === 1 ? 'thing' : `${ORDINALS[n - 1]} thing`) : null;
}
/** "third thing" -> 3, "thing" / "one" / "item" -> 1; anything else null. */
export function thingNumber(words: string): number | null {
  const m = /^(?:the\s+)?(?:(\w+)\s+)?(?:thing|one|item)$/i.exec(words.trim());
  if (!m) return null;
  if (!m[1]) return 1;
  const i = ORDINALS.indexOf(m[1].toLowerCase());
  return i >= 0 ? i + 1 : null;
}
/** The living description that place n of the count is, the living counted from `itemsBefore` (null: a thing, or past them). */
export function livingAt(stack: StackPart[], n: number, itemsBefore = itemsFirst(stack)): string | null {
  let j = n - itemsBefore;
  if (j < 1) return null;
  for (const p of stack) { if (!p.living) continue; if (j <= p.n) return p.desc; j -= p.n; }
  return null;
}
/**
 * A compare's reply to place n named `named`: where the living start in the count, from that (null: not one listed).
 * (several copies of what it named: taken as the first of them; the copy asked for is checked again on its own reply)
 */
export function learnItemsBefore(stack: StackPart[], n: number, named: string, k = 1): number | null {
  const j = livingIndex(stack, named, k);
  return j === null ? null : n - j;
}
