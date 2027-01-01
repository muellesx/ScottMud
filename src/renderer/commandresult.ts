// What a room's command is expected to do: one of a fixed set of results, each worked out from what's on record about
// the room (what it sells, its services, its exits, its ships) or from what the game answered, never typed in. The
// words shown are made from the record at the time, so they follow it: tick Sells Food, and "buy …" buys food.
// Pure: no DOM, no mapper.
import { SALES, placeDef, type PlaceId, type SaleId } from './roomfacts';

export type ResultId = 'lists' | 'buys' | 'sells' | 'prices' | 'ticket' | 'boards' | 'lands' | 'opens' | 'deposits' | 'withdraws' | 'balance' | 'changes'
  | 'trains' | 'borrows' | 'returns' | 'mends' | 'heals' | 'lodges' | 'meditates' | 'starts' | 'joins' | 'leaves' | 'gives';
/** exit: the way it opens. what: the thing it gives, in the game's own words (only ever read from a reply). */
export interface Result { is: ResultId; exit?: string; what?: string }
export interface ResultRoom { exits: Record<string, string | null>; transit?: Record<string, unknown> }
/** Whether the room is known to be something (its flags; 'meditate' works there). */
export type Has = (id: PlaceId | 'meditate') => boolean;

const and = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0] ?? '');
const goods = (kinds: SaleId[]) => and(kinds.map(k => placeDef(k).label.replace(/^Sells /, '').toLowerCase()));
const smithOf = (has: Has) => and([...(has('weaponSmith') ? ['weapons'] : []), ...(has('armourSmith') ? ['armour'] : [])]);
const PLAIN: Partial<Record<ResultId, string>> = {
  sells: 'Sells goods', prices: 'Prices goods', ticket: 'Buys a ticket', boards: 'Boards the ship', lands: 'Leaves the ship', deposits: 'Deposits money', withdraws: 'Withdraws money',
  balance: 'Shows the bank balance', changes: 'Changes coins', trains: 'Trains skills', borrows: 'Borrows a book', returns: 'Returns a book', heals: 'Heals', lodges: 'Rents a room',
  meditates: 'Meditates', starts: 'Sets the starting place', joins: 'Joins the group here', leaves: 'Leaves the group here',
};

/** A result in words. lists: the kinds a listing command is known to list. */
export function resultText(x: Result, has: Has, lists?: SaleId[]): string {
  const sold = SALES.filter(k => has(k));
  switch (x.is) {
    case 'lists': return `Lists ${goods(lists?.length ? lists : sold) || 'what\'s for sale'}`;
    case 'buys': return `Buys ${goods(sold) || 'goods'}`;
    case 'mends': return `Mends ${smithOf(has) || 'gear'}`;
    case 'opens': return x.exit ? `Opens the way ${x.exit}` : 'Opens a way';
    case 'gives': return `Gives ${x.what ?? 'an item'}`;
    default: return PLAIN[x.is]!;
  }
}

/** The results a command can have in this room, by what's on record about it. */
export function resultChoices(r: ResultRoom, has: Has): Result[] {
  const out: Result[] = [], add = (on: boolean, ...ids: ResultId[]) => { if (on) out.push(...ids.map(is => ({ is }))); };
  add(SALES.some(k => has(k)), 'lists', 'buys');
  add(has('shop'), 'sells', 'prices');
  add(Object.keys(r.transit ?? {}).length > 0, 'ticket', 'boards', 'lands');
  add(has('bank') || has('deposit'), 'changes');
  add(has('deposit'), 'deposits', 'withdraws', 'balance');
  add(has('trainer'), 'trains');
  add(has('library'), 'borrows', 'returns');
  add(has('weaponSmith') || has('armourSmith'), 'mends');
  add(has('healer'), 'heals');
  add(has('lodging'), 'lodges');
  add(has('meditate'), 'meditates');
  for (const exit of Object.keys(r.exits)) if (!(exit in (r.transit ?? {}))) out.push({ is: 'opens', exit });
  add(true, 'gives', 'joins', 'leaves', 'starts');
  return out;
}

/** What a verb does where the room is on record as somewhere it works. */
const VERBS: [RegExp, ResultId, (has: Has, r: ResultRoom) => boolean][] = [
  [/^buy ticket\b/, 'ticket', (_, r) => Object.keys(r.transit ?? {}).length > 0],
  [/^(?:buy|order|rent|hire) (?:an? |the )?(?:key|room|bed)$/, 'lodges', has => has('lodging')],
  [/^(?:buy|order)\b/, 'buys', has => SALES.some(k => has(k))],
  [/^(?:list|browse|peruse|read (?:menu|price ?list|list|slate|board))\b/, 'lists', has => SALES.some(k => has(k))],
  [/^sell\b/, 'sells', has => has('shop') || has('herbs')],
  [/^value\b/, 'prices', has => has('shop')],
  [/^deposit\b/, 'deposits', has => has('deposit')],
  [/^(?:withdraw|retrieve)\b/, 'withdraws', has => has('deposit')],
  [/^account\b/, 'balance', has => has('deposit')],
  [/^(?:minimi[sz]e|change)\b/, 'changes', has => has('bank') || has('deposit')],
  [/^(?:learn|improve)\b/, 'trains', has => has('trainer')],
  [/^borrow\b/, 'borrows', has => has('library')],
  [/^return\b/, 'returns', has => has('library')],
  [/^(?:fix|repair|mend|sharpen)\b/, 'mends', has => has('weaponSmith') || has('armourSmith')],
  [/^meditate$/, 'meditates', has => has('meditate')],
  [/^start here$/, 'starts', () => true],
];
/** What the game's answer says he got: "You get a torn ticket from…", "The librarian gives you a book." */
const GOT = /(?:^|[.!] )(?:You (?:get|receive|are (?:given|handed))|[A-Z][\w' -]*? (?:gives|hands) you) (an? [a-z][a-z' -]*?)(?: (?:from|as|by|in|for)\b[^.]*)?[.!,]/m;

/** A command's result by what's on record: null where nothing says (then what the game last answered is all there is). */
export function resultOf(cmd: string, r: ResultRoom, has: Has, reply?: string): Result | null {
  for (const [re, is, there] of VERBS) if (re.test(cmd) && there(has, r)) return { is };
  const got = reply ? GOT.exec(reply)?.[1] : undefined;
  return got ? { is: 'gives', what: got } : null;
}
