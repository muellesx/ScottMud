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

/**
 * What a thing is, in one word: its noun, the simplest the game takes (std/object.c: an object answers to its
 * names, which its coder sets to its noun; adjectives are optional). "helm with two short straight orange horns" is a
 * helm (Scar's log of 2026-12-20: "appraise helm horns" and "get horns" were "What?"); "suit of hardened leather
 * armour" is armour ("sell armour" took it); "pair of soft leather boots" is boots; "black partisan" is a partisan.
 * A portion or vessel of something is known by what's in it; any other "X of Y" by X ("staff of the Medusa").
 */
export const PORTION_WORDS = /^(?:bits?|patch(?:es)?|tufts?|clumps?|clusters?|blades?|twigs?|shreds?|flakes?|scraps?|drops?|dabs?|pairs?|sets?|suits?|bundles?|bunches?|piles?|heaps?|coils?|lengths?|bolts?|bales?|bowls?|cups?|mugs?|glass(?:es)?|goblets?|tankards?|pints?|flasks?|bottles?|jugs?|vials?|plates?|platters?|slices?|pieces?|chunks?|loa(?:f|ves)|handfuls?|bunch(?:es)?|sprigs?|bags?|sacks?|pouch(?:es)?|portions?|helpings?|skins?|kegs?|barrels?|jars?|pots?|baskets?|strips?|hunks?|wedges?|sticks?|rolls?|bars?|pinch(?:es)?|cans?)$/;
export function itemNoun(name: string): string {
  const n = name.replace(/\s*\(.*?\)\s*$/, '').toLowerCase().replace(/^(?:an?|the|some|\d+|two|three|four|five|six|seven|eight|nine|ten|many)\s+/, '')
    .replace(/\b(?:burning|lit|unlit|open|opened|closed|empty|full|lighted|extinguished)\s+/g, '')
    // (what it's with, or what's on it, describes it: not its noun)
    .replace(/\s+(?:with|bearing|showing|covered|decorated|adorned|engraved|inlaid|set|made|that|which)\b.*$/, '').trim();
  const last = (s: string) => s.split(' ').pop() ?? s;
  const of = /^(.+?) of (?:the |an? )?(.+)$/.exec(n);
  if (of) return PORTION_WORDS.test(last(of[1])) ? last(of[2]) : last(of[1]);
  return last(n);
}
/** Its noun with the adjective just before it, to tell two of a kind apart ("orange helm", "leather armour"). */
export function itemNounAdj(name: string): string {
  const noun = itemNoun(name);
  const n = name.replace(/\s*\(.*?\)\s*$/, '').toLowerCase().replace(/\s+(?:with|bearing|showing|covered|decorated|adorned|engraved|inlaid|set|made|that|which)\b.*$/, '');
  const words = (/ of /.test(n) && PORTION_WORDS.test(n.split(' of ')[0].split(' ').pop() ?? '') ? n.split(' of ').slice(1).join(' of ') : n.split(' of ')[0]).split(' ');
  const i = words.lastIndexOf(noun);
  const adj = i > 0 ? words[i - 1] : undefined;
  return adj && !/^(?:an?|the|some|burning|lit|unlit|open|opened|closed|empty|full)$/.test(adj) ? `${adj} ${noun}` : noun;
}
