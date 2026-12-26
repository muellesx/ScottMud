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
