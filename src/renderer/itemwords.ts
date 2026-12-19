// What the game calls his things, learnt from trying. A command about an item is tried by its whole name, then
// less of it, until the game understands; whatever worked is remembered for that item (next time it's tried
// first), and the words dropped to make it work are remembered as ones the game doesn't take ("terra cotta
// oil-lamp" is "Light what?", "oil-lamp" works: "terra" and "cotta" aren't its adjectives), so any other
// item that shows them skips straight past them.

export interface ItemWordsLearnt {
  /** An item's name (as shown, lower case, state words removed) → the words the game knew it by. */
  names: Record<string, string>;
  /** Words seen in names that the game doesn't take as adjectives. */
  notAdj: string[];
}

const STOP = new Set(['the', 'a', 'an', 'on', 'in', 'of', 'at', 'by', 'to', 'with', 'from', 'and', 'sitting', 'standing', 'lying']);

export function emptyLearnt(): ItemWordsLearnt { return { names: {}, notAdj: [] }; }

/** The forms to try, in order: what worked before first, then the rest; a form with a word known not to work goes last. */
export function orderWords(key: string, cands: string[], l: ItemWordsLearnt): string[] {
  const bad = new Set(l.notAdj);
  const known = l.names[key];
  const clean = cands.filter(c => !c.split(' ').some(w => bad.has(w)));
  const dirty = cands.filter(c => !clean.includes(c));
  return [...new Set([...(known ? [known] : []), ...clean, ...dirty])];
}

/** After a command went through with `worked` (having failed with `failed` first): remember it. True when anything changed. */
export function learnWords(key: string, failed: string[], worked: string, l: ItemWordsLearnt): boolean {
  let changed = false;
  if (failed.length && l.names[key] !== worked) { l.names[key] = worked; changed = true; }
  if (!failed.length && l.names[key] && l.names[key] !== worked) { delete l.names[key]; changed = true; } // (the full name works now)
  // adjectives that made it fail: what a failed form had in front of the form that worked ("X of Y" names aside)
  for (const f of failed) {
    if (/\bof\b/.test(f) || /\bof\b/.test(worked) || !f.endsWith(` ${worked}`)) continue;
    const dropped = f.slice(0, -worked.length - 1).split(' ').filter(Boolean);
    // (a long run dropped, or little words in it: not a thing's adjectives, but something else the game didn't take, like a person's whole description)
    if (dropped.length > 2 || dropped.some(w => !/^[a-z][a-z'-]+$/.test(w) || STOP.has(w))) continue;
    for (const w of dropped) if (!l.notAdj.includes(w)) { l.notAdj.push(w); changed = true; }
  }
  return changed;
}
