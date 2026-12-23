// What Scar has for good: Genesis's autoloading things (the bone flute, the glowing magic map, the newbie pin)
// that come back with him every login and that he never bought, looted or picked up. Kept protection is
// something else (anything can be kept). Told apart by:
//  - every login inventory since it first appeared has it (at least three), it isn't food, herbs, a drink or a
//    light (those last a while too), and the Codex has no record of it being bought, looted or picked up
//    (recoverable gear comes back at login too, but it came from somewhere);
//  - or the game refused to let it go (drop, sell, give);
//  - or the player said so (a right-click in Inventory), which beats both.

export interface PermanentData {
  /** Login inventories read. */
  logins: number;
  /** Each thing seen in a login inventory: the first login it was in, how many it was in, and whether one since lacked it. */
  atLogin: Record<string, { first: number; seen: number; missed: boolean; category: string }>;
  /** The game wouldn't let it go. */
  refused: string[];
  /** The player's word: permanent or not. */
  marks: Record<string, boolean>;
  /** The player's word: a quest item or not. */
  quest?: Record<string, boolean>;
}

export const emptyPermanent = (): PermanentData => ({ logins: 0, atLogin: {}, refused: [], marks: {} });

/** The same thing under a name that sometimes carries an adjective ("glowing magic map" / "magic map"). */
export function sameItem(a: string, b: string): boolean {
  a = a.toLowerCase().trim(); b = b.toLowerCase().trim();
  return a === b || a.endsWith(` ${b}`) || b.endsWith(` ${a}`);
}

const CONSUMABLE = /^(?:food|herbs?|drinks?|torches|potions?)$/i;
const key = (rec: Record<string, unknown>, name: string) => Object.keys(rec).find(k => sameItem(k, name));

/** A login's inventory (everything listed, worn and wielded too). */
export function loginInventory(p: PermanentData, carried: { name: string; category: string }[]) {
  const idx = p.logins++;
  for (const [k, e] of Object.entries(p.atLogin)) if (e.first < idx && !carried.some(c => sameItem(c.name, k))) e.missed = true;
  const counted = new Set<string>();
  for (const c of carried) {
    const k = key(p.atLogin, c.name);
    if (!k) { p.atLogin[c.name] = { first: idx, seen: 1, missed: false, category: c.category }; counted.add(c.name); continue; }
    if (counted.has(k)) continue;
    counted.add(k);
    p.atLogin[k].seen++;
    // (the name it goes by now)
    if (k !== c.name) { p.atLogin[c.name] = p.atLogin[k]; delete p.atLogin[k]; counted.add(c.name); }
  }
}

/** The game refusing to let something go: "You cannot drop the bone flute.", "The magic map refuses to leave you." */
export function refusedItem(line: string): string | null {
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  let m = /^You (?:can(?:no|')t|are not (?:able|allowed) to|may not) (?:drop|give away|give|sell|put down|discard|part with|get rid of) (?:the |your |an? )?(.+?)(?: to .+?| here)?[.!]$/i.exec(t);
  if (m) return m[1];
  m = /^(?:The |Your )?(.+?) (?:refuses to (?:leave|be dropped|be sold|part)|cannot be (?:dropped|sold|given away)|can't be (?:dropped|sold|given away)|won't leave you|will not leave you)\b/i.exec(t);
  return m ? m[1] : null;
}

export function noteRefusal(p: PermanentData, name: string) {
  const n = name.toLowerCase().trim();
  if (!p.refused.some(x => sameItem(x, n))) p.refused.push(n);
}

export type Why = 'yours' | 'refused' | 'every login' | null;

/** Is it his for good, and why. `acquired`: the Codex says he bought, looted or picked it up. */
export function permanentWhy(p: PermanentData, name: string, category: string, acquired: boolean): Why {
  const mk = key(p.marks, name);
  if (mk) return p.marks[mk] ? 'yours' : null;
  if (p.refused.some(x => sameItem(x, name))) return 'refused';
  const k = key(p.atLogin, name);
  const e = k ? p.atLogin[k] : undefined;
  if (e && !e.missed && e.seen >= 3 && !CONSUMABLE.test(category || e.category) && !acquired) return 'every login';
  return null;
}

/** The player's word on it (null: leave it to the signs). */
export function mark(p: PermanentData, name: string, on: boolean | null) {
  const k = key(p.marks, name);
  if (k) delete p.marks[k];
  if (on !== null) p.marks[name] = on;
}

/** Seed from old session logs' login inventories (the same shape, worked out offline). */
export function seed(p: PermanentData, from: Partial<PermanentData>) {
  if (typeof from.logins === 'number' && from.logins > p.logins) p.logins = from.logins;
  for (const [k, e] of Object.entries(from.atLogin ?? {})) if (!key(p.atLogin, k)) p.atLogin[k] = { first: e.first, seen: e.seen, missed: !!e.missed, category: e.category ?? '' };
}

// Quest items (the iron ring the fortune teller gave, Carlsan's checklist): things a quest is about, not gear.
//  - an NPC handed it to him (NPCs give things for quests; a player's gift is just a gift);
//  - or a quest not yet solved names it, by its whole name, in what's known of it (its summary, its leads
//    and their evidence, what blocks it), and he didn't buy it;
//  - or the player said so (right-click in Inventory), which beats both.

export type QuestWhy = 'yours' | 'given' | 'named';

const words = (t: string) => t.toLowerCase().replace(/[^a-z' -]+/g, ' ');
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Is it a quest item, and why. `givenBy`: NPCs (not players) that handed it over; `bought`: he paid for it; `questTexts`: each unsolved quest's text, with its name. */
/** Each quest text normalised once, however many carried items are checked against it (it was per item, per render). */
const normed = new WeakMap<object, string>();
const normedText = (q: { text: string }) => { let t = normed.get(q); if (t === undefined) { t = words(q.text); normed.set(q, t); } return t; };
export function questWhy(p: PermanentData, name: string, givenBy: string[], bought: boolean, questTexts: { quest: string; text: string }[]): { why: QuestWhy; quest?: string } | null {
  const mk = key(p.quest ?? {}, name);
  if (mk) return p.quest![mk] ? { why: 'yours' } : null;
  if (givenBy.length) return { why: 'given', quest: givenBy[0] };
  if (bought) return null;
  const n = words(name).trim();
  if (n.length < 4) return null;
  const re = new RegExp(`(?:^|[^a-z])${esc(n)}s?(?![a-z])`);
  const hit = questTexts.find(q => re.test(normedText(q)));
  return hit ? { why: 'named', quest: hit.quest } : null;
}

/** The player's word on whether it's a quest item (null: leave it to the signs). */
export function markQuest(p: PermanentData, name: string, on: boolean | null) {
  const q = (p.quest ??= {});
  const k = key(q, name);
  if (k) delete q[k];
  if (on !== null) q[name] = on;
}
