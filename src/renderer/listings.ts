// How to see what a room has for sale: the command each thing it sells is listed by ("list", "list equipment", "read
// menu", "read pricelist"), kept with the room (Room.listings) for each of its selling flags (roomfacts.ts SALES).
// The player's own stands; otherwise it's what has worked there before, or what's found by trying the usual ones.
// Pure: app.ts does the asking.

import { SALES, isSale, type SaleId } from './roomfacts';
import { wareIs, type Reply } from './places';
import { parseListing } from './shop';

/** One listing command. An empty one: looked for, and none found. */
export interface ListCmd { cmd: string; by: 'player' | 'claude' | 'seen'; at: string }
export type Listings = Partial<Record<SaleId, ListCmd>>;
type Has = { listings?: Listings };

/** The usual commands, likeliest first. */
const READ = ['read menu', 'read pricelist', 'read sign', 'read list'];
export function usualCommands(id: SaleId): string[] {
  switch (id) {
    case 'food': case 'drink': return [...READ, 'list', `list ${id === 'food' ? 'food' : 'drinks'}`];
    case 'herbs': return ['list herbs', 'list', 'read sign', 'read list', 'read pricelist'];
    case 'equipment': return ['list equipment', 'list', 'read sign', 'read pricelist', 'read list'];
    default: return ['list', `list ${id}`, 'read sign', 'read pricelist', 'read list'];
  }
}

/** A command as kept: "Read the  Menu" is "read menu". */
export const tidyCmd = (cmd: string) => cmd.trim().replace(/^\[claude\]\s*/i, '').toLowerCase().replace(/\s+/g, ' ').replace(/^(read|exa|examine|look at) the /, '$1 ');
/** Commands that only ask: the ones Claude may save, since ScottMud sends them by itself at each visit. */
export const ASKS = /^(?:list|browse|read|exa|examine|look at|l at|view|study|peruse)\b[\w' -]*$/i;
/** Those whose replies are looked through for one that has worked. */
const LISTS = /^(?:list|browse|read|exa|examine|look at)(?: [\w'-]+){0,3}$/;

/**
 * Whether a reply is the list of a kind of thing: it has wares at a price, and of that kind, or the command is the one for
 * that kind. A plain "list" is where weapons, armour, gems and magic are, whatever is in stock today; it isn't where a
 * shop's equipment is unless the equipment shows.
 */
export function listsKind(id: SaleId, cmd: string, reply: string): boolean {
  const l = parseListing(cmd, reply), c = tidyCmd(cmd), stock = /^(?:list|browse)\b/.test(c);
  if (!l.wares.length) return l.empty && usualCommands(id)[0] === c;
  if (l.wares.length < 2 && !stock) return false; // (one price on a sign is a price, not a list)
  if (l.wares.some(w => wareIs(id, w.name) || (w.category && wareIs(id, w.category)))) return true;
  if (id === 'food' || id === 'drink') return /\b(?:menu|pricelist|price list)\b/.test(c); // (a menu is food and drink, whatever they call it: "Donut Eat This", "Ouisku")
  if (id === 'equipment') return /\bequip/.test(c);
  if (id === 'herbs') return /\bherbs?\b/.test(c) || (stock && !l.wares.some(w => SALES.some(s => s !== 'herbs' && s !== 'food' && wareIs(s, w.name))));
  return c === 'list' || c === `list ${id}`;
}

/** The command that has listed a kind of thing in a room, from the replies recorded there: the usual ones first, then whichever worked last. */
export function workedCommand(id: SaleId, replies: readonly Reply[]): string | null {
  const usual = usualCommands(id), rank = (c: string) => { const i = usual.indexOf(c); return i < 0 ? usual.length : i; };
  let best: string | null = null;
  for (const e of replies) {
    const c = tidyCmd(e.cmd);
    if (!LISTS.test(c) || (best !== null && rank(c) > rank(best)) || c === best) continue;
    if (listsKind(id, c, e.reply)) best = c;
  }
  return best;
}

/** How long before a room where none was found is tried again (its keeper may have been away, or the shop shut). */
const AGAIN_MS = 24 * 3600_000;
/** The command to list a kind of thing: on record, or worked before; null when it still has to be found; '' when it was looked for in vain. */
export function listingCommand(r: Has, id: SaleId, replies: readonly Reply[], now = Date.now()): string | null {
  const k = r.listings?.[id];
  if (k?.cmd) return k.cmd;
  return workedCommand(id, replies) ?? (k && (k.by !== 'seen' || now - Date.parse(k.at) < AGAIN_MS) ? '' : null);
}

/** What to send to see everything a room sells, each command once, with the kinds it lists. */
export function askList(cmds: Partial<Record<SaleId, string | null>>): { cmd: string; ids: SaleId[] }[] {
  const out = new Map<string, SaleId[]>();
  for (const id of SALES) { const c = cmds[id]; if (c) out.set(c, [...(out.get(c) ?? []), id]); }
  return [...out].map(([cmd, ids]) => ({ cmd, ids }));
}

/** Put a command on record (null: take it off). What the player put gives way only to the player. Returns whether anything changed. */
export function setListing(r: Has, id: SaleId, cmd: string | null, by: ListCmd['by'], at = new Date().toISOString()): boolean {
  const had = r.listings?.[id];
  if (!isSale(id) || (had?.by === 'player' && by !== 'player')) return false;
  if (cmd === null) {
    if (!had) return false;
    delete r.listings![id];
    if (!Object.keys(r.listings!).length) delete r.listings;
    return true;
  }
  if (had && had.cmd === cmd && had.by === by && cmd) return false;
  (r.listings ??= {})[id] = { cmd, by, at };
  return true;
}
/** Two records of one room made one: the player's first, then any over none. */
export function mergeListings(a: Has, b: Has) {
  for (const id of SALES) { const x = a.listings?.[id], y = b.listings?.[id]; if (x && (!y || (x.by === 'player' && y.by !== 'player') || (!y.cmd && x.cmd))) (b.listings ??= {})[id] = x; }
}
