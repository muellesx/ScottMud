// What each room is (a shop, a bank, a smithy, a pier…), worked out from its name, its description and write-up, and
// what the game answered there. Nothing here is stored: the player's word and what the game proved are the room's facts
// (roomfacts.ts), and they come before anything worked out here. One room at a time, so only a room that changed is
// looked at again (Places), and always with the reason, so the room panel can say why.

import { coinsToCc } from './equipment';
import { PLACES, known, said, type FactBy, type Facts, type PlaceId, type SaleId } from './roomfacts';
import { PACK } from './supplies';

export interface PlaceRoom {
  id: string; name: string; short?: string; desc?: string; summary?: string;
  findings?: { item: string; description: string }[];
  exits?: Record<string, string | null>; transit?: Record<string, unknown>;
  facts?: Facts;
}
export interface Reply { cmd: string; reply: string }
/** A sign that a room is something: seen (the game's own reply there), read (a write-up or description) or its name. */
export interface Sign { by: 'seen' | 'read' | 'name'; why: string }
export type Signs = Partial<Record<PlaceId, Sign>>;

/** A room that looks like a shop (by its name). */
const SHOP_NAME = /\b(?:shop|shoppe|store|emporium|market|merchant|trader|trading post|outfitter|general goods|supplies|chandler|bazaar|stall|armou?ry|armou?rer|weaponsmith)\b/i; // ("Alwine's Armoury", Edoras: buys weapons and armour)
/** Words in a stock list that show a shop sells light. */
const SELLS_LIGHT = /\boil-?lamps?\b|\blamps?\b|\bflasks? of (?:lamp-?)?oil\b|\boil-?flasks?\b|\blamp-?oil\b|\blanterns?\b/i;
/** The same in a write-up, where a lamp may just hang from the ceiling: only goods named as such. */
const SELLS_LIGHT_WRITTEN = /\boil-?lamps?\b|\bflasks? of (?:lamp-?)?oil\b|\boil-?flasks?\b|\blamp-?oil\b/i;
/** A command whose reply shows what a shop sells. */
const STOCK_CMD = /^(?:list|browse|read (?:the )?(?:sign|list|pricelist|price list|menu|plaque)|exa (?:the )?(?:sign|pricelist|list))/i;
/** A place that sells food or drink (by its name). */
const FOOD_PLACE = /\b(?:inn|pub|tavern|bakery|baker|grocer|grocery|butcher|eatery|restaurant|kitchen|canteen|caf[eé]|food|deli|provisions?|bar|alehouse|taproom|mess hall)\b/i;
/** Food in a menu or price list (not drinks only). */
const SELLS_FOOD = /\b(?:bread|loaf|cheese|soup|stew|meat|steak|duck|chicken|fish|pie|sandwich|oats|porridge|apple|berr(?:y|ies)|nuts|ham|bacon|sausage|roast|cake|biscuits?|ration|meal|plate of|bowl of|egg|potato|jerky|pastry|bun|muffin)\b/i;
export const WEAPON_WORD = /\b(?:swords?|shortswords?|longswords?|broadswords?|sabres?|sabers?|scimitars?|cutlass(?:es)?|rapiers?|falchions?|katanas?|blades?|daggers?|knives|knife|dirks?|stilettos?|axes?|hatchets?|cleavers?|carvers?|maces?|clubs?|hammers?|morningstars?|flails?|spears?|lances?|pikes?|halberds?|glaives?|polearms?|tridents?|staffs?|staves|bows?|crossbows?|slings?|whips?)\b/i;
export const ARMOUR_WORD = /\b(?:armou?rs?|(?:chain|ring|scale|plate|splint)? ?mail|hauberks?|breastplates?|cuirass(?:es)?|plate (?:armou?r|mail)|helms?|helmets?|coifs?|shields?|bucklers?|greaves|leggings|boots|gauntlets|gloves|bracers|vests?|jerkins?|brigandines?)\b/i;
/** A price on a line: digits, or a coin word. */
const PRICED = /\d|\b(?:copper|silver|gold|platinum|cc|sc|gc|pc)\b/i;
/** Drinks on a menu or price list. */
const SELLS_DRINK = /\b(?:beers?|ales?|wines?|meads?|whiske?y|brandy|ciders?|rum|grog|spirits|lagers?|liquors?|cognac|vodka|gin|sherry|tea|coffee|juice|milk|brews?|pints? of|mugs? of|glass(?:es)? of|flagons? of|tankards? of|shots? of)\b/i;
/** Where drinks are sold, by name: a pub, an inn, a tavern, a bar. */
const DRINK_PLACE = /\b(?:inn|pub|tavern|bar|alehouse|taproom|saloon|brewery|winery|tea ?house|caf[eé]|coffee ?house|mead ?hall|beer ?hall|wine ?shop)\b/i;
/** A street that only points at a place: "a shop is north of here". */
const POINTS_AT = /\b(?:of here|(?:is|lies) (?:to the )?(?:north|south|east|west))\b/i;

const GEM = /\b(?:diamonds?|rub(?:y|ies)|emeralds?|sapphires?|pearls?|opals?|garnets?|topaz(?:es)?|amethysts?|tourmalines?|spinels?|agates?|jaspers?|beryls?|quartz(?:es)?|peridots?|onyx|jade|alexandrites?|aquamarines?|moonstones?)\b/i;
const MAGICWARE = /\b(?:potions?|elixirs?|philt(?:er|re)s?|scrolls?|wands?|amulets?|talismans?|charms?|enchant\w*)\b/i;
/** An adventurer's equipment: light and packs. */
const GOODS = /\b(?:oil-?lamps?|lamps?|lanterns?|flasks? of (?:lamp-?)?oil|oil-?flasks?|lamp-?oil|torch(?:es)?)\b/i;
/** Whether something for sale is of a kind, by its name (herbs can't be told by theirs). */
export function wareIs(id: SaleId, name: string): boolean {
  switch (id) {
    case 'weapons': return WEAPON_WORD.test(name);
    case 'armour': return ARMOUR_WORD.test(name);
    case 'gems': return GEM.test(name);
    case 'magic': return MAGICWARE.test(name);
    case 'herbs': return /\bherbs?\b/i.test(name);
    case 'equipment': return GOODS.test(name) || PACK.test(name);
    case 'food': return SELLS_FOOD.test(name);
    case 'drink': return SELLS_DRINK.test(name);
  }
}

const titleOf = (r: PlaceRoom) => r.short || r.name;
const stockOf = (es: Reply[]) => es.filter(e => STOCK_CMD.test(e.cmd.trim()));
const around = (t: string, i: number, after = 80) => t.slice(Math.max(0, i - 60), i + after).replace(/\s+/g, ' ').trim();
const clip = (t: string) => { const x = t.replace(/\s+/g, ' ').trim(); return x.length > 140 ? `${x.slice(0, 139)}…` : x; };
const seen = (why: string): Sign => ({ by: 'seen', why: clip(why) });
const read = (why: string): Sign => ({ by: 'read', why: clip(why) });
const named = (r: PlaceRoom): Sign => ({ by: 'name', why: clip(titleOf(r)) });

/** Somewhere that buys what Scar carries: he has sold there, or it's a shop by name (general stores, traders), not a pub's menu. */
function shopSign(r: PlaceRoom, es: Reply[]): Sign | undefined {
  const sale = es.find(e => /^(?:\[claude\]\s*)?sell\b/i.test(e.cmd.trim()) && /\bYou (?:sold|got) /.test(e.reply));
  if (sale) return seen(around(sale.reply, sale.reply.search(/\bYou (?:sold|got) /)));
  const title = titleOf(r);
  if (!SHOP_NAME.test(title) || POINTS_AT.test(title)) return undefined;
  // (a street named for its shops or its quarter isn't one: "On Old Circle in the west of the merchant quarter", "On
  // Green Marble road in the center of a great deal of shops", Palanthas, 2026-12-22: the sale dropped the pack there)
  if (/^(?:on|along|at|near|outside|inside|by|before|beside|in front of)\b|\b(?:quarter|district)\b|\bshops\b/i.test(title)) return undefined;
  // specialists buy little or nothing of what mobs carry (an enchanter, a herbalist, a jeweller, an office)
  if (SPECIALIST.test(title)) return undefined;
  return named(r);
}
const SPECIALIST = /\b(?:herb|book|map|tattoo|lamp|pet|bait|ticket|scroll|spell|potion|magic|jewel|gem|flower|candle|perfume|cake|bakery|candy|sweet|tea|wine|ale)s? (?:shop|store)\b|\bbank\b|\b(?:enchant|alchem|herbal|apothec|jewell?|mage|wizard|sorcer|magic|arcane|post|real estate|shipping|warehouse|office|museum|archive|library|temple|church|guild)/i;

/** Food for sale: a menu, price list or write-up that shows it. The words shown, whole. */
function foodText(r: PlaceRoom, es: Reply[]): Sign | undefined {
  const title = titleOf(r);
  if ((!FOOD_PLACE.test(title) && !SHOP_NAME.test(title)) || POINTS_AT.test(title)) return undefined;
  const menu = stockOf(es).filter(e => e.reply.length > 40).map(e => e.reply).join('\n');
  const written = [r.summary ?? '', ...(r.findings ?? []).filter(f => /menu|price|sign|list/i.test(f.item)).map(f => f.description)].join('\n');
  const text = menu || written, m = SELLS_FOOD.exec(text);
  if (!m || !(menu || /\b(?:menu|pricelist|price list|sells?|for sale|buy)\b/i.test(written))) return undefined;
  return { by: menu ? 'seen' : 'read', why: around(text, m.index, 100) };
}

/** Drinks: on a menu or price list with a price, or (for a pub, inn, tavern or bar by name) in the write-up. */
function drinkSign(r: PlaceRoom, es: Reply[]): Sign | undefined {
  const title = titleOf(r);
  if (POINTS_AT.test(title)) return undefined; // (a street pointing at a pub)
  // a price on the same line as a drink: "Ale ...... 12 cc", "a pint of stout  3 silver"
  const line = stockOf(es).filter(e => e.reply.length > 30).flatMap(e => e.reply.split('\n')).find(l => SELLS_DRINK.test(l) && PRICED.test(l));
  if (line) return seen(line);
  if (!DRINK_PLACE.test(title)) return undefined;
  const written = [r.summary ?? '', ...(r.findings ?? []).filter(f => /menu|price|sign|list|bar|drink/i.test(f.item)).map(f => f.description)].join('\n');
  const m = SELLS_DRINK.exec(written);
  return m && /\b(?:menu|price|sells?|serves?|served|for sale|buy|order|drinks?)\b/i.test(written) ? read(around(written, m.index)) : undefined;
}

/**
 * Weapons and armour bought and sold: the stock list shows them with prices, Scar has sold them there ("You sold a
 * notched longsword…"), or the shopkeeper said they're all it takes ("only interested in weapons").
 */
function gearSigns(es: Reply[]): Signs {
  const out: Signs = {};
  for (const e of es) {
    const cmd = e.cmd.trim();
    const stock = STOCK_CMD.test(cmd) || /^value\b/i.test(cmd);
    for (const l of e.reply.split('\n')) {
      if (!(/^You (?:sold|sell)\b/i.test(l.trim()) || (stock && PRICED.test(l)))) continue;
      if (!out.weapons && WEAPON_WORD.test(l) && !/\b(?:coast|map|book|chapter|tale|history|plate of|bowl of|cup of|glass of|mug of)\b/i.test(l)) out.weapons = seen(l);
      if (!out.armour && ARMOUR_WORD.test(l) && !/\b(?:plate of|bowl of|cup of|glass of|mug of)\b/i.test(l)) out.armour = seen(l);
    }
    const only = /only interested in ([\w ]+?)[.,!]/i.exec(e.reply);
    if (only && /weapon/i.test(only[1])) out.weapons ??= seen(only[0]);
    if (only && /armou?r/i.test(only[1])) out.armour ??= seen(only[0]);
  }
  return out;
}

/** An adventurer's equipment for sale: lamps, oil, torches, packs. From priced stock lines and the suppliers noted (sells). */
function equipmentSign(es: Reply[], sells?: string[]): Sign | undefined {
  const goods = (l: string) => GOODS.test(l) || PACK.test(l);
  const line = stockOf(es).flatMap(e => e.reply.split('\n')).find(l => PRICED.test(l) && goods(l));
  if (line) return seen(line);
  const noted = sells?.join(', ') ?? '';
  return goods(noted) ? seen(`Noted as selling ${noted}`) : undefined;
}

/** Where Scar can train: a lesson went through ("learn climb", not turned down), or the guild showed its skill list. */
function trainerSign(es: Reply[]): Sign | undefined {
  const LEVEL = /\b(?:student|layman|amateur|apprentice|journeyman|master|novice|superior|eminent|untrained|expert|guru|adept|beginner)\b/i;
  const NO = /\b(?:you (?:can(?:no|')t|cannot|are not able|don't have|do not have|lack)|not enough|no one here|there is no(?:one)?|what\s*\?|you need|isn't|is not (?:taught|available))\b/i;
  for (const e of es) {
    const cmd = e.cmd.trim();
    if (!/^(?:learn|improve|train|study|practi[cs]e)\b/i.test(cmd)) continue;
    const list = e.reply.split('\n').filter(l => LEVEL.test(l) && /\d/.test(l));
    if (list.length >= 3 || (cmd.split(/\s+/).length > 1 && e.reply.trim() && !NO.test(e.reply))) return seen(`${cmd}: ${list[0] ?? e.reply}`);
  }
  return undefined;
}

/**
 * Smiths: a smithy, forge or armourer's (by name or description) whose sign, write-up or smith says they work on
 * weapons (sharpen, wax, repair, mend) or repair armour (repair, mend, fix).
 */
function smithSigns(r: PlaceRoom, es: Reply[]): Signs {
  const SMITHY = /\b(?:smiths?|smithy|smithies|blacksmiths?|weaponsmiths?|armou?rsmiths?|armou?rers?|forges?|anvils?|smithing)\b/i;
  const WORK_WEAPONS = /\b(?:sharpen|wax|hone|repair|mend|fix(?!ture))\w*\b[^.\n]{0,60}\b(?:weapons?|swords?|blades?|axes?|daggers?)\b|\bwcost\b/i;
  const REPAIR_ARMOUR = /\b(?:repair|mend|fix(?!ture)|patch)\w*\b[^.\n]{0,60}\b(?:armou?rs?|mail|shields?|helms?|helmets?)\b|\bacost\b/i;
  if (!SMITHY.test(`${titleOf(r)} ${r.desc ?? ''}`)) return {};
  const text = [r.summary ?? '', ...(r.findings ?? []).map(f => `${f.item}: ${f.description}`), ...es.filter(e => /^(?:read|exa|examine|look at|list|ask)\b/i.test(e.cmd.trim())).map(e => e.reply)].join('\n');
  const w = WORK_WEAPONS.exec(text), a = REPAIR_ARMOUR.exec(text);
  return { ...(w ? { weaponSmith: read(around(text, w.index)) } : {}), ...(a ? { armourSmith: read(around(text, a.index)) } : {}) };
}

/**
 * More places, each from its name and what was seen there:
 *   gems      a gem shop or jeweller: by name, or gems with prices in its lists or displays
 *   healer    a healer, temple or church that offers healing, curing or resurrection (not one that's only scenery)
 *   herbs     a herbalist or herb shop (not an abandoned one), or herbs with prices in its list
 *   post      a post office (not a street pointing at one)
 *   magic     a magic, potion or alchemy shop: by name, or potions, scrolls and wands with prices
 */
function specialSigns(r: PlaceRoom, es: Reply[]): Signs {
  const POINTING = /\b(?:of here|(?:is|lies) (?:to the )?(?:north|south|east|west)|(?:north|south|east|west)(?:east|west)? of|outside|beside|near|across from|opposite)\b/i;
  const HEAL = /\b(?:heal(?:s|ing|er)?|cure[sd]?|curing|resurrect\w*|restore[sd]? (?:your|you|life|health)|remove(?:s)? (?:curses?|poison))\b/i;
  const out: Signs = {}, title = titleOf(r), pointing = POINTING.test(title);
  const lines = es.filter(e => STOCK_CMD.test(e.cmd.trim()) || /^(?:exa|examine|look at)\s+(?:the\s+)?(?:displays?|cases?|counters?|shelves|shelf|racks?|tables?|cabinets?|wares)\b/i.test(e.cmd.trim())).flatMap(e => e.reply.split('\n')).filter(l => PRICED.test(l));
  /** At least two priced lines of a kind (one alone is an oddment). */
  const two = (re: RegExp) => { const m = lines.filter(l => re.test(l)); return m.length >= 2 ? seen(m.slice(0, 2).map(l => l.trim()).join(' / ')) : undefined; };
  const put = (id: PlaceId, byName: boolean, s?: Sign) => { if (s) out[id] = s; else if (byName) out[id] = named(r); };
  put('gems', /\b(?:gem|gems|jewel\w*|jeweller|jeweler)\b/i.test(title) && !pointing, two(GEM));
  put('post', /\bpost ?office\b/i.test(title) && !pointing && !/^(?:on|in|at|along|by)\s/i.test(title));
  put('herbs', /\b(?:herbalist|herb ?shop|herbs?)\b/i.test(title) && !/\babandoned|ruined|old\b/i.test(title) && !pointing, two(/\bherbs?\b/i)); // (a menu's berries and mushrooms are food, not herbs)
  const shopish = /\b(?:shop|store|emporium|alchemist\w*|apothecar\w*|potion\w*)\b/i.test(title);
  put('magic', /\b(?:magic|enchant\w*|alchem\w*|potion\w*|apothecar\w*|arcane|wizard'?s? (?:shop|store))\b/i.test(title) && shopish && !pointing && !/\blamps?\b/i.test(title), two(MAGICWARE));
  // healers: a healer by name, or a temple or church whose text offers healing
  if (/\b(?:healer|temple|church|chapel|shrine|infirmary|hospital|sanctuary|monastery)\b/i.test(title) && !pointing) {
    if (/\bhealer\b/i.test(title)) out.healer = named(r);
    else {
      const text = [r.desc ?? '', r.summary ?? '', ...(r.findings ?? []).map(f => f.description), ...es.map(e => e.reply)].join('\n');
      const m = HEAL.exec(text);
      if (m && /\b(?:for|fee|cost|price|pay|coins?|copper|silver|gold|platinum|donation|<\w+)\b/i.test(text)) out.healer = read(around(text, m.index));
    }
  }
  return out;
}

/** Where coins are kept: Scar has used his account there, or it's a Gnomes of Genesis deposit. (A bank needn't be one: the
 *  Bank of Gondor only changes money, and the deposit's branch in Minas Tirith doesn't.) */
function depositSign(r: PlaceRoom, es: Reply[]): Sign | undefined {
  const USED = /\bYou deposited\b|\bNo coins deposited\b|\bthe following money in our trust\b/i;
  const did = es.find(e => /^(?:deposit|withdraw|account)\b/i.test(e.cmd.trim()) && USED.test(e.reply));
  if (did) return seen(around(did.reply, did.reply.search(USED)));
  const DEPOSIT_HERE = /\bbranch of the Gnomes of Genesis deposit here\b|\b(?:a|the) (?:gnome )?money deposit offers\b|\bGnomes of Genesis deposit\b[^.]*\bhere\b/i;
  const text = [r.desc ?? '', ...(r.findings ?? []).map(f => f.description)].join(' '), m = DEPOSIT_HERE.exec(text);
  return m ? read(around(text, m.index)) : undefined;
}

/** A bank (genesis-mudlib/lib/bank.c: change, minimize): it has changed Scar's coins, or it's titled as one (not a street pointing at one). */
function bankSign(r: PlaceRoom, es: Reply[]): Sign | undefined {
  const CHANGED = /\bminimized? your coins\b|\bcoins are (?:already|now) minimized\b|\bto minimize your coins now\b|\bYou get [^.]+ back\./i;
  const did = es.find(e => /^(?:minimi[sz]e|change|exchange)\b/i.test(e.cmd.trim()) && CHANGED.test(e.reply));
  if (did) return seen(around(did.reply, did.reply.search(CHANGED)));
  const title = titleOf(r);
  if (/\bmoney-? ?changer'?s?\b/i.test(title) && !POINTS_AT.test(title)) return named(r);
  return /\bbank\b/i.test(title) && !/\b(?:of here|(?:is|lies) (?:to the )?(?:north|south|east|west)|(?:north|south|east|west) is)\b|\briver ?bank\b|\bbank (?:of|by) (?:a |the )?(?:river|stream|lake|[A-Z][\w-]* River|Anduin)\b|\b(?:muddy|sandy|grassy|steep|river|far|near|east|west|north|south)(?:ern)? bank\b|\bon the bank\b|\balong the bank\b/i.test(title) ? named(r) : undefined;
}

/** A room for the night taken: "You order a single room to spend the night in Edoras and pay 1 gold coin." / "You pay 12 silver coins and order yourself wooden key." */
export const LODGED = /^\s*(?:>\s*)*You (?:pay|order|rent|buy|hire)\b[^\n]*\b(?:room|key|bed)\b/m;
const LODGE_CMD = /^(?:buy|rent|order|hire) (?:an? |the )?(?:room|key|bed)$/i;
/** The words that offer one: a sign's <buy key> or 'rent room', the innkeeper's "you will have to buy a key", a menu's "Rent a room for the night". */
const LODGE_ASKS = /[<'"`]((?:buy|rent|order|hire) (?:key|room|bed))[>'"`]/i;
const LODGE_TOLD = /\b(?:have to|must|need to|can|may) (buy|rent) (?:an? |the )(key|room)\b/i;
const LODGE_ITEM = /\brent (?:a )?room (?:for the night|to stay)\b|^\W*lodgings?\b[ .]*\d+ ?[cgsp]c\b|^\W*(?:room key|key (?:for|to) (?:a|the|your) room)\b[^\n]*\d+ ?[cgsp]c\b/im;
/** Said of another room: "a key bought from the barkeep ("buy key" in the bar)", "if you have purchased a key downstairs". */
const LODGE_ELSEWHERE = /\b(?:downstairs|in the (?:bar|pub|tavern|common room)\)|from the (?:barkeep|innkeep|bartender))/i;

const LODGE_PRICE = /(?:\bfor |\. ?)(\d+ ?[pgsc]c)\b/i;
const priceIn = (t: string | undefined) => { const cc = t ? coinsToCc(t) : undefined; return cc ? { cc } : {}; };
/** Where a room for the night is rented (not the bedroom it's for), and the command that does it, where that's been said or done. */
export function lodging(r: PlaceRoom, es: readonly Reply[]): { sign: Sign; cmd?: string; /** What it costs, in copper, where that's said. */ cc?: number } | undefined {
  const did = es.find(e => LODGE_CMD.test(bare(e.cmd)) && LODGED.test(e.reply));
  if (did) return { sign: seen(LODGED.exec(did.reply)![0]), cmd: bare(did.cmd), ...priceIn(/\bpay ([^.\n]+?coins?)\b/i.exec(did.reply)?.[1]) };
  // (what's written or said here; not a book's story of a night at an inn, which has none of a sign's marks)
  const said = es.filter(e => /^(?:list|browse|read|exa|examine|look|l|ask)\b/i.test(bare(e.cmd))).map(e => ({ t: e.reply, game: true }));
  const texts = [...said, ...[r.desc ?? '', ...(r.findings ?? []).map(f => f.description), r.summary ?? ''].map(t => ({ t, game: false }))];
  let item: Sign | undefined;
  for (const { t, game } of texts) {
    const flat = t.replace(/[|*]/g, ' ').replace(/\s+/g, ' '), by = game ? seen : read;
    const m = LODGE_ASKS.exec(flat) ?? LODGE_TOLD.exec(flat);
    if (m && !LODGE_ELSEWHERE.test(around(flat, m.index, 60))) return { sign: by(around(flat, m.index)), ...priceIn(LODGE_PRICE.exec(around(flat, m.index))?.[1]), cmd: (m[2] ? `${m[1]} ${m[2]}` : m[1]).toLowerCase() };
    const i = LODGE_ITEM.exec(t);
    if (i && !LODGE_ELSEWHERE.test(around(t, i.index, 60))) item ??= by(around(t, i.index));
  }
  return item && { sign: item };
}
const bare = (cmd: string) => cmd.trim().replace(/^\[claude\]\s*/i, '').toLowerCase();

/** Everything one room shows itself to be. sells: what it's noted as selling (supplies); books: recorded from it. */
export function placeSigns(r: PlaceRoom, es: Reply[], more: { sells?: string[]; books?: number } = {}): Signs {
  const out: Signs = { ...gearSigns(es), ...smithSigns(r, es), ...specialSigns(r, es) };
  const put = (id: PlaceId, s?: Sign) => { if (s) out[id] = s; };
  put('shop', shopSign(r, es)); put('food', foodText(r, es)); put('drink', drinkSign(r, es)); put('lodging', lodging(r, es)?.sign); put('trainer', trainerSign(es)); put('bank', bankSign(r, es)); put('deposit', depositSign(r, es)); put('equipment', equipmentSign(es, more.sells));
  // libraries: several books recorded into the Codex, or one in a room named as a library or its stacks
  const n = more.books ?? 0;
  if (n >= 3 || (n && /\b(?:librar|stacks|archive|reading room|scriptorium)/i.test(titleOf(r)))) out.library = seen(`${n} book${n === 1 ? '' : 's'} recorded here`);
  // a berth or a gangway, where boarding or leaving a ship has been seen
  const board = Object.keys(r.transit ?? {});
  if (board.length) out.ship = seen(`"${board.join('", "')}" has boarded or left a ship here`);
  return out;
}

// ---------------------------------------------------------------- the whole map, kept up to date

export interface PlaceInfo { on: boolean; by: FactBy | Sign['by']; why?: string; at?: string }
export interface PlacesDeps {
  rooms(): Record<string, PlaceRoom>;
  /** The game's replies recorded in a room. */
  replies(id: string): Reply[];
  /** Per room: what it's noted as selling, and how many books came from it. */
  sells?(): Map<string, string[]>;
  books?(): Map<string, number>;
  /** The rooms at either end of a portal, with why (it takes the whole map to tell). */
  portals?(): Map<string, string>;
}

/** What every room is: its facts first, then what it shows itself to be. The one place anything asks. */
export class Places {
  private memo = new Map<string, { key: string; signs: Signs }>();
  private sets = new Map<PlaceId, Set<string>>();
  private sells = new Map<string, string[]>();
  private books = new Map<string, number>();
  private portals = new Map<string, string>();
  constructor(private d: PlacesDeps) {}

  /** (worked out again only when something it goes by has changed) */
  signs(r: PlaceRoom): Signs {
    const es = this.d.replies(r.id), sells = this.sells.get(r.id), books = this.books.get(r.id) ?? 0;
    const key = `${r.name}|${r.short ?? ''}|${r.desc?.length ?? 0}|${r.summary?.length ?? 0}|${r.findings?.length ?? 0}|${r.findings?.at(-1)?.item ?? ''}|${es.length}|${sells?.join() ?? ''}|${books}|${Object.keys(r.transit ?? {}).join()}`;
    let m = this.memo.get(r.id);
    if (m?.key !== key) this.memo.set(r.id, (m = { key, signs: placeSigns(r, es, { sells, books }) }));
    const p = this.portals.get(r.id);
    return p ? { ...m!.signs, portal: { by: 'seen', why: p } } : m!.signs;
  }
  is(r: PlaceRoom | null | undefined, id: PlaceId): boolean { return !!r && (known(r, id) ?? !!this.signs(r)[id]); }
  /** For certain: on record, or the game's own replies show it (not just its name or a write-up). */
  proven(r: PlaceRoom | null | undefined, id: PlaceId): boolean { return !!r && (known(r, id) ?? this.signs(r)[id]?.by === 'seen'); }
  info(r: PlaceRoom, id: PlaceId): PlaceInfo {
    const f = r.facts?.[id], s = this.signs(r)[id];
    if (f && typeof f.v === 'boolean') return { on: f.v, by: f.by, why: f.why ?? (f.v && s?.by === 'seen' ? s.why : undefined), at: f.at };
    return s ? { on: true, ...s } : { on: false, by: 'name' };
  }
  /** Everything a room is. */
  of(r: PlaceRoom): PlaceId[] { return PLACES.map(p => p.id).filter(id => this.is(r, id)); }
  /** Every room that is this, as of the last refresh. */
  rooms(id: PlaceId): Set<string> { return this.sets.get(id) ?? EMPTY; }
  /** Look over the whole map again. Returns whether any place changed (the map is drawn again then). */
  refresh(): boolean {
    this.sells = this.d.sells?.() ?? this.sells; this.books = this.d.books?.() ?? this.books; this.portals = this.d.portals?.() ?? this.portals;
    const rooms = this.d.rooms(), next = new Map<PlaceId, Set<string>>(PLACES.map(p => [p.id, new Set<string>()]));
    for (const r of Object.values(rooms)) {
      const signs = this.signs(r);
      for (const k in signs) if (known(r, k as PlaceId) !== false) next.get(k as PlaceId)!.add(r.id);
      for (const k in r.facts) if (r.facts[k as PlaceId]!.v === true) next.get(k as PlaceId)?.add(r.id);
    }
    for (const id of this.memo.keys()) if (!rooms[id]) this.memo.delete(id);
    let changed = false;
    for (const [k, s] of next) { const was = this.sets.get(k); if (!was || was.size !== s.size || [...s].some(x => !was.has(x))) changed = true; }
    this.sets = next;
    return changed;
  }
}
const EMPTY = new Set<string>();

// ---------------------------------------------------------------- lists for Claude's errands

type Transcript = (id: string) => Reply[];
export interface FoundPlace { roomId: string; title: string; evidence?: string }

/** The rooms a finder picks out, the player's word before its own. */
function find(rooms: Iterable<PlaceRoom>, id: PlaceId, sign: (r: PlaceRoom) => Sign | undefined): FoundPlace[] {
  const out: FoundPlace[] = [];
  for (const r of rooms) {
    const k = known(r, id);
    if (k === false) continue;
    const s = sign(r);
    if (s || k) out.push({ roomId: r.id, title: titleOf(r), ...(s && s.by !== 'name' ? { evidence: s.why } : {}) });
  }
  return out;
}
export const foodPlaces = (rooms: Iterable<PlaceRoom>, transcript: Transcript) => find(rooms, 'food', r => foodText(r, transcript(r.id)));
/** Rooms that buy things, by name or because Scar has sold there. */
export const sellPlaces = (rooms: Iterable<PlaceRoom>, transcript: Transcript = () => []) => find(rooms, 'shop', r => shopSign(r, transcript(r.id)));

export interface ShopKnowledge { roomId: string; title: string; checked: boolean; light: boolean; evidence?: string }
/**
 * What the map already knows about shops: a shop whose stock list, sign or write-up is saved has been
 * checked, and either sells light (lamps, oil) or doesn't. A checked shop never needs a visit to find out.
 */
export function shopKnowledge(rooms: Iterable<PlaceRoom>, transcript: Transcript): ShopKnowledge[] {
  const out: ShopKnowledge[] = [];
  for (const r of rooms) {
    const title = titleOf(r), goods = said(r, 'equipment');
    if (goods === true) { out.push({ roomId: r.id, title, checked: true, light: true, evidence: 'the player says it trades in equipment (lamps, torches, packs)' }); continue; }
    // (not a street that only points at a shop: "a shop is north of here", "South is a general store")
    if (said(r, 'shop') !== true && (said(r, 'shop') === false || !SHOP_NAME.test(title) || /\b(?:of here|(?:is|lies) (?:to the )?(?:north|south|east|west)|(?:north|south|east|west) is)\b/i.test(title))) continue;
    const stock = stockOf(transcript(r.id)).filter(e => e.reply.length > 40).map(e => e.reply);
    const written = [r.summary ?? '', ...(r.findings ?? []).map(f => `${f.item}: ${f.description}`)].join('\n');
    const checked = goods === false || stock.length > 0 || /\b(?:list|stock|sells?|for sale|prices?)\b/i.test(written);
    let text = stock.join('\n'), m = SELLS_LIGHT.exec(text);
    if (!m) { text = written; m = SELLS_LIGHT_WRITTEN.exec(written); }
    if (goods === false) m = null;
    out.push({ roomId: r.id, title, checked, light: !!m, evidence: m ? around(text, m.index) : undefined });
  }
  return out;
}

/** Shops whose saved stock shows a backpack (or rucksack, knapsack, haversack, dufflebag). */
export function packPlaces(rooms: Iterable<PlaceRoom>, transcript: Transcript): FoundPlace[] {
  const out: FoundPlace[] = [];
  for (const r of rooms) {
    const title = titleOf(r), shop = said(r, 'shop');
    if (shop === false || (shop !== true && (!SHOP_NAME.test(title) || POINTS_AT.test(title)))) continue;
    const stock = stockOf(transcript(r.id)).filter(e => e.reply.length > 40).map(e => e.reply).join('\n') || (r.summary ?? '');
    const m = PACK.exec(stock);
    if (m) out.push({ roomId: r.id, title, evidence: around(stock, m.index) });
  }
  return out;
}
