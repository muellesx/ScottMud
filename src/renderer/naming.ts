/**
 * What to call a thing in a command, all over ScottMud. The player's rule (2026-12-28): "Always: known noun; if
 * multiple exist, differentiate with ordinal." Never an adjective: not every object takes its adjectives, and one that
 * two things share picks the wrong one without a word. The only name of more than one word is a herb's own true name
 * ("black raspberry", std/herb.c set_herb_name), which the game registers for that herb alone.
 *
 * How the game counts an ordinal (sys/global/cmdparse.c visible_access, order_num): over everything that answers to the
 * noun, grouped by short description in the container's own order, single items through heaps ("twelfth berry" is the
 * first blackberry after eleven black raspberries), and it takes one. That order isn't shown for what he holds (the
 * inventory is listed by category) or what the herb jar holds (by alphabet), so there the game is asked which one an
 * ordinal is before anything is done to it (askWhich): "appraise second vest" finds it exactly as "sell second vest"
 * does (both FIND_STR_IN_OBJECT) and says what it is ("You study the crude leather vest carefully.").
 */
import { itemNoun } from './itemwords';
import { isPlural, plural, singular } from './plural';

/** The game's own words (sys/global/language.c numo): single words to nineteenth; past it none is trusted. */
export const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth',
  'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth'];
const ORDINAL_RE = new RegExp(`^(?:the\\s+)?(${ORDINALS.join('|')}|\\d+(?:st|nd|rd|th)?)\\s+(.+)$`, 'i');
/** "third vest" -> { n: 3, rest: "vest" }; no ordinal: null. */
export function splitOrdinal(words: string): { n: number; rest: string } | null {
  const m = ORDINAL_RE.exec(words.trim());
  if (!m) return null;
  const i = ORDINALS.indexOf(m[1].toLowerCase());
  return { n: i >= 0 ? i + 1 : parseInt(m[1], 10), rest: m[2] };
}
export const nth = (n: number, noun: string) => (ORDINALS[n - 1] ? `${ORDINALS[n - 1]} ${noun}` : null);

/** Words that are every object's name, or someone's, never one thing's own. */
const NOT_A_NAME = /^(?:thing|one|it|item|me|myself|self|all|him|her|them|everything|enemy|team)$/;

/** A name made plural: its last word, or the one before "of" ("bunches of leaves"); "second berry" is one, as it is. */
export function pluralName(name: string): string {
  if (splitOrdinal(name)) return name;
  const of = / of /.exec(name);
  if (of) return `${pluralName(name.slice(0, of.index))}${name.slice(of.index)}`;
  const ws = name.split(' '), last = ws.pop()!;
  return [...ws, isPlural(last) ? last : plural(last)].join(' ');
}

const bare = (name: string) => name.replace(/\s*\(.*?\)\s*$/, '').toLowerCase().replace(/^(?:an?|the|some)\s+/, '')
  .replace(/\b(?:burning|lit|unlit|open|opened|closed|empty|full|lighted|extinguished)\s+/g, '').trim();

/**
 * The single words a thing may answer to, the likeliest first: its noun, then (for "X of Y") the other side's, its last
 * word, and what the game took for it before (`learnt`). A word the game refused for it (`refused`) goes last. A learnt
 * word that is only one of its adjectives isn't a noun and is left out.
 */
export function itemNouns(name: string, learnt: string[] = [], refused: string[] = []): string[] {
  const n = bare(name), noun = itemNoun(n), last = (s: string) => s.split(' ').pop()!;
  const of = /^(.+?) of (?:the |an? )?(.+)$/.exec(n);
  const own = [noun, ...(of ? [last(of[2]), last(of[1])] : [last(n.replace(/\s+with\b.*$/, ''))])];
  const words = n.split(/\s+/);
  const extra = learnt.map(w => w.toLowerCase().trim()).filter(w => !w.includes(' ') && w.length > 2 && !words.includes(w));
  // ("oil-lamp" is a "lamp" as well; and of its own nouns, one the game took before comes first: "flask" for the flask of oil)
  const each = own.flatMap(w => (w.includes('-') ? [w, w.split('-').pop()!] : [w]));
  const took = each.filter(w => learnt.includes(w));
  const all = [...new Set([...took, ...each, ...extra])].filter(w => /^[a-z][a-z'-]+$/.test(w) && !NOT_A_NAME.test(w));
  return [...all.filter(w => !refused.includes(w)), ...all.filter(w => refused.includes(w))];
}
/**
 * Whether a thing might answer to a noun: any of its words is it or ends in it (a longsword may be a "sword" too), one
 * or several. Generous on purpose: saying yes wrongly costs one question to the game, saying no wrongly the wrong thing.
 */
export function mayAnswer(name: string, noun: string, learnt: string[] = []): boolean {
  const s = singular(noun);
  const hit = (w: string) => w === noun || singular(w).endsWith(s);
  return bare(name.replace(/[[\]]/g, ' ')).split(/[\s-]+/).some(hit) || learnt.some(w => !w.includes(' ') && hit(w.toLowerCase()));
}

/** What a name says without its article, count, state or plural: two wordings of one thing come out the same. */
export function sameKey(name: string): string {
  return bare(name.replace(/\s+/g, ' ').trim())
    .replace(/^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|many|several|\d+)\s+(?=\S)/, '')
    .split(' ').map(singular).join(' ');
}
/** Whether two names are one thing (the herb jar's table cuts a name off at 32 letters: what it begins). */
export function sameThing(a: string, b: string): boolean {
  const x = sameKey(a), y = sameKey(b);
  if (x === y) return true;
  const cut = (short: string, whole: string) => short.length >= 31 && short.length <= 32 && bare(whole).startsWith(bare(short));
  return cut(a.trim(), b.trim()) || cut(b.trim(), a.trim());
}

/** What "appraise" says it's looking at: "You study the polished scalemail carefully." (null: it knew no such thing). */
export function studied(reply: string): string | null {
  return /\bYou study (?:the |an? |your )?(.+?) carefully\./i.exec(reply.replace(/\s*\n\s*/g, ' '))?.[1] ?? null;
}
/** What a get says came: "You get a black raspberry from your blue glass herb jar." -> "a black raspberry". */
export function gotten(reply: string): string | null {
  return /\bYou (?:get|take|pick up) (.+?)(?: from\b.*?)?\.(?:\s|$)/i.exec(reply.replace(/\s*\n\s*/g, ' '))?.[1] ?? null;
}

/**
 * Which ordinal of a noun is the thing meant: the game is asked, one after another, until it names that one. `ask`
 * sends the question and `named` reads what it was about from the reply (null: nothing answers there, so there are no
 * more). null: none of them is it, and nothing should be done.
 */
export async function askWhich(noun: string, ask: (word: string) => Promise<string>, named: (reply: string) => string | null, isIt: (named: string) => boolean, max = ORDINALS.length): Promise<{ word: string; reply: string } | null> {
  for (let n = 1; n <= Math.min(max, ORDINALS.length); n++) {
    const word = nth(n, noun)!, reply = await ask(word), what = named(reply);
    if (what === null) return null;
    if (isIt(what)) return { word, reply };
  }
  return null;
}
