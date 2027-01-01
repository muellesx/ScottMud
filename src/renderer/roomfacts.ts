// What a room is known to be: one record per room (Room.facts), whoever learnt it. Each fact keeps its value, who
// said so and why, and one rule settles every disagreement: the player's word stands until the player takes it back;
// anything else is replaced by what's learnt later.
//
// Two kinds of fact are kept here: what a room IS (a shop, a bank, a pier: PLACES) and how it stands (dangerous, dark,
// of interest…: FLAGS). What ScottMud only works out from a room's name, text and recorded replies is never stored:
// places.ts works that out afresh, so a better rule corrects every room at once. Pure: no DOM, no mapper.

export type PlaceId = 'shop' | 'weapons' | 'armour' | 'gems' | 'magic' | 'herbs' | 'equipment' | 'food' | 'drink'
  | 'bank' | 'deposit' | 'post' | 'healer' | 'lodging' | 'stage' | 'weaponSmith' | 'armourSmith' | 'trainer' | 'library' | 'ship' | 'portal';
export type FlagId = 'dangerous' | 'dark' | 'meditate';
export type TextId = 'interest' | 'herbNamer';
export type FactId = PlaceId | FlagId | TextId;

/** Who said so: the player by hand, Claude while exploring, the game's own words, or a record older than facts are. */
export type FactBy = 'player' | 'claude' | 'game' | 'before';
export interface Fact { v: boolean | string; by: FactBy; why?: string; at?: string }
export type Facts = Partial<Record<FactId, Fact>>;
type Has = { facts?: Facts } | null | undefined;

export interface PlaceDef { id: PlaceId; /** As its checkbox has it, under its group's heading. */ label: string; /** On its own, where the label needs its heading. */ name?: string; /** What it means, and what ScottMud does with it. */ use: string }
export const PLACES: PlaceDef[] = [
  { id: 'shop', label: 'Shop that buys', use: 'The Shop panel opens here, and selling runs come here.' },
  { id: 'weapons', label: 'Weapons', name: 'trades in weapons', use: 'Sword on the map. The Shop panel opens here, and selling runs come here.' },
  { id: 'armour', label: 'Armour', name: 'trades in armour', use: 'Shield on the map. The Shop panel opens here, and selling runs come here.' },
  { id: 'gems', label: 'Gems', name: 'trades in gems', use: 'Gem on the map. The Shop panel opens here.' },
  { id: 'magic', label: 'Magic', name: 'trades in magic', use: 'Potion on the map. The Shop panel opens here.' },
  { id: 'herbs', label: 'Herbs', name: 'trades in herbs', use: 'Herb on the map. Herbs can be sold here from the Shop panel.' },
  { id: 'equipment', label: 'Equipment', name: 'trades in equipment', use: 'Lamps, oil, torches, backpacks and the like, often on a list of their own that "list" doesn\'t show. Lamp on the map; Claude buys light here. The Shop panel opens here.' },
  { id: 'food', label: 'Sells Food', use: 'Apple on the map. Claude buys food here. The Shop panel opens here.' },
  { id: 'drink', label: 'Sells Drink', use: 'Bottle on the map. The Shop panel opens here.' },
  { id: 'healer', label: 'Healing', name: 'healing services', use: 'Healer\'s sign on the map.' },
  { id: 'lodging', label: 'Lodging', use: 'Rents a room for the night ("buy key", "rent room"). Bed on the map.' },
  { id: 'stage', label: 'Performances', use: 'Its patrons can be performed for ("offer to perform"). Note on the map.' },
  { id: 'bank', label: 'Bank Services', use: 'Changes and minimizes coins. Coins on the map.' },
  { id: 'deposit', label: 'Bank Deposit', use: 'Keeps his money: deposit, withdraw, account. Coins on the map; a long sale banks its coins here.' },
  { id: 'weaponSmith', label: 'Weapons', name: 'weapon smith', use: 'Anvil and blade on the map.' },
  { id: 'armourSmith', label: 'Armour', name: 'armour smith', use: 'Anvil and shield on the map.' },
  { id: 'trainer', label: 'Training', name: 'training services', use: 'Scroll on the map.' },
  { id: 'library', label: 'Library', name: 'library services', use: 'Book on the map.' },
  { id: 'ship', label: 'Has Pier', use: 'Anchor on the map. (Boarding goes by the exits, not by this.)' },
  { id: 'portal', label: 'Has Portal', use: 'Portal on the map. (Routes go by the exits, not by this.)' },
  { id: 'post', label: 'Post office', use: 'Letter on the map.' },
];
/** What a shop can trade in. */
export const TRADES: PlaceId[] = ['weapons', 'armour', 'gems', 'magic', 'herbs', 'equipment'];
/** Everything a room can have for sale: each has a listing command (listings.ts). */
export type SaleId = 'weapons' | 'armour' | 'gems' | 'magic' | 'herbs' | 'equipment' | 'food' | 'drink';
export const SALES: SaleId[] = ['weapons', 'armour', 'gems', 'magic', 'herbs', 'equipment', 'food', 'drink'];
export const isSale = (id: string): id is SaleId => (SALES as string[]).includes(id);
export const placeDef = (id: PlaceId): PlaceDef => PLACES.find(p => p.id === id)!;

/** What's on record: true, false, or undefined when nobody has said. */
export function known(r: Has, id: FactId): boolean | undefined { const v = r?.facts?.[id]?.v; return typeof v === 'boolean' ? v : undefined; }
export const yes = (r: Has, id: FactId): boolean => r?.facts?.[id]?.v === true;
export function textOf(r: Has, id: TextId): string | undefined { const v = r?.facts?.[id]?.v; return typeof v === 'string' ? v : undefined; }
/** What the player said by hand, if anything. */
export const said = (r: Has, id: FactId): boolean | undefined => (r?.facts?.[id]?.by === 'player' ? known(r, id) : undefined);

/**
 * Put a fact on record (v null: take it off). Returns whether anything changed. What the player said gives way only
 * to the player. The reason and the time are kept where there is one to give: "lit" is noted of nearly every room.
 */
export function setFact(r: { facts?: Facts }, id: FactId, v: boolean | string | null, by: FactBy, why?: string, at = new Date().toISOString()): boolean {
  const had = r.facts?.[id];
  if (had?.by === 'player' && by !== 'player') return false;
  if (v === null || v === '') {
    if (!had) return false;
    delete r.facts![id];
    if (!Object.keys(r.facts!).length) delete r.facts;
    return true;
  }
  if (had && had.v === v && (had.by === by || by !== 'player')) return false;
  (r.facts ??= {})[id] = { v, by, ...(why ? { why } : {}), ...(why || by === 'player' || by === 'claude' ? { at } : {}) };
  return true;
}

/** Two records of one room made one (a duplicate merged into b): the player's word first, then yes over no. */
export function mergeFacts(a: { facts?: Facts }, b: { facts?: Facts }) {
  for (const [k, f] of Object.entries(a.facts ?? {}) as [FactId, Fact][]) {
    const g = b.facts?.[k];
    const both = g && typeof f.v === 'string' && typeof g.v === 'string' && f.v !== g.v;
    if (both && k === 'interest') { g.v = `${g.v}; ${f.v}`; if (f.by === 'player') g.by = 'player'; continue; }
    // (danger marked on either copy is danger)
    if (!g || (k === 'dangerous' && f.v === true) || (f.by === 'player' && g.by !== 'player') || (g.by !== 'player' && g.v === false && f.v !== false)) (b.facts ??= {})[k] = f;
  }
}

/** The fields rooms had before facts did. The map is kept, so a map saved then is read into facts once and they go. */
interface OldFlags { dark?: boolean; dangerous?: boolean; meditate?: boolean; herbShop?: boolean; herbIdentifier?: string; interest?: string }
export function takeOldFlags(r: { facts?: Facts }): boolean {
  const o = r as { facts?: Facts } & OldFlags;
  const move = (key: keyof OldFlags, id: FactId, by: FactBy) => {
    const v = o[key];
    if (!(key in o)) return false;
    if (v !== undefined && v !== '' && !r.facts?.[id]) (r.facts ??= {})[id] = { v, by };
    delete o[key];
    return true;
  };
  return [move('dark', 'dark', 'game'), move('dangerous', 'dangerous', 'player'), move('meditate', 'meditate', 'game'),
    move('herbShop', 'herbs', 'game'), move('herbIdentifier', 'herbNamer', 'game'), move('interest', 'interest', 'before')].some(Boolean);
}
