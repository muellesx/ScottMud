// Supplies: what Scar carries that has to be kept up (light: an oil-lamp and spare flasks of oil; food),
// where to buy it, and what he's short of. Read from the game's own words: buying, filling
// and lighting the lamp, eating, and the inventory ("i").
//
// Food: Scar can only eat food up to his size, which grows with his constitution. Each food is learnt as
// he eats ("The X is too much for you." on a nearly empty stomach: too big for him for now), so a supply
// run can skip what he can't manage; foods too big at a smaller constitution are fine to try again later.
//
// The lamp is looked after by ScottMud itself as Scar moves (see LampKeeper in app.ts): lit on
// stepping into a dark room, put out on stepping into one known to be lit, refilled from a flask when
// it runs low or goes out, and empty flasks dropped.

import { type PermanentData, emptyPermanent, refusedItem, noteRefusal, sameItem } from './permanent';
import { wearEvent, slotsFromPlace, slotsFromName, type Slot } from './equipslots';
import { notAPickup } from './equipment';

/** A shopkeeper taking what was sold ("The beak-nosed pale male human puts a staff of the medusa and many long sharp daggers into the storeroom."). */
const STOREROOM = /^(?:The|An?)\s+[\w' -]+? puts (.+?) (?:into|in) (?:the|his|her|its) (?:storeroom|store|stockroom|back room)\.?$/i;

/** How many spare flasks of oil Scar should carry (more than this is fine). */

export const WANT_FLASKS = 3;
/** How many meals Scar should carry (food that fits him, or not tried yet). */
export const WANT_MEALS = 5;

/** Genesis's stomach words, emptiest first (the food vital). */
export const STOMACH = ['eat quite a lot more', 'eat a lot more', 'eat some more', 'eat a little more', 'barely eat more'];
/** Time to eat: anything short of "barely eat more" (he eats until he's stuffed). */
export const HUNGRY_AT = STOMACH.length - 2;
/** "Too much for you" this hungry or more can only mean the food is too big for him. */
export const EMPTY_AT = 1;

/** What Scar knows about one food. */
export interface FoodKnown {
  /** He has eaten it. */
  fits?: boolean;
  /** It was too much for him while his stomach was this empty, at this constitution. */
  tooBig?: { con: string; stomach: string; at: string };
  eaten?: number;
}
export interface FoodCarried { name: string; count: number; /** The game said "many": at least this many (followed exactly when it can be). */ atLeast?: boolean; /** The qarraba's own word for it (its listing's Type: "Herb"; body parts for spells go in it too). */ type?: string; /** The herb jar's word on what it does: its section, type and strength ("restore", "fatigue", "min"). */ jar?: JarSays }
/** What the herb jar's table says of an herb (supplies.ts jarLine): the section it's under ("restore", "enhance",
 *  "poison", "special"), its type ("health", "con", "fire", "herb"; "" for none) and strength ("min", "norm", "maj"). */
export interface JarSays { section: string; type: string; str: string }

/** Where the game stops counting and says "many". Two rules (the mudlib):
 *  - separate things (nine scimitars, nine shields): sys/global/composite.c names up to eight, "many" from 9, always;
 *  - heaps (coins, berries, anything that stacks): std/heap.c names up to twelve, "a dozen", then digits up to
 *    F_HEAP_SEE_COUNT of his intelligence, then "many": that limit is learnt (a count it names means it counts at
 *    least that high; "many" for a heap followed exactly means it stops at or below that).
 *  A heap shows itself by a named count of 9 or more ("eleven gold coins", "27 berries"): separate things never get one. */
export const OBJ_MANY = 9;
let manyAt = 13;
export const MANY = () => OBJ_MANY;
export function setMany(n: number) { if (Number.isFinite(n)) manyAt = Math.max(13, Math.round(n)); }

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12 };
const count = (w: string) => NUM[w.toLowerCase()] ?? (Number(w) || (/^(?:many|several|some)$/i.test(w) ? OBJ_MANY : 1));

/** A room a supply can be bought in. */
export interface Supplier { roomId: string; sells: string[]; note?: string; at: string }

export interface SupplyData {
  version: 1;
  /** Scar has an oil-lamp (null: not known yet; an inventory look tells). */
  lamp: boolean | null;
  lit: boolean;
  /** Full or part-full flasks of oil carried (null: not known yet). */
  flasks: number | null;
  /** Empty flasks still carried (to drop). */
  empties: number;
  /** The lamp said it's running out of oil. */
  low: boolean;
  suppliers: Supplier[];
  /** When the inventory was last read. */
  checkedAt?: string;
  /** The food Scar carries (from the inventory's Food line; null: not read yet). */
  food: FoodCarried[] | null;
  /** Every food Scar has eaten or failed to eat, by its name (one of it: "cup of creamed oats"). */
  foods: Record<string, FoodKnown>;
  /** What Scar wields and wears now (from the inventory: "Wielded : a short broad cutlass in your right hand"). */
  wielded?: string[];
  /** The coins he carries, as the inventory's "Value" line says ("nine copper coins, six silver coins…"). */
  purse?: string;
  /** Where the game's counting of a heap stops and "many" starts (learnt; Scar's intelligence moves it). */
  manyAt?: number;
  /** Things seen as heaps (a count of 9 or more named): their "many" starts at manyAt, not at nine. */
  heaps?: string[];
  worn?: string[];
  /** How many of a thing he wears, where more than one (two shields, one on each arm). */
  wornCount?: Record<string, number>;
  /** Where each thing he wears or wields sits (the game's places): several can share one (a pin under a vest), last put on last. */
  slots?: Partial<Record<Slot, string[]>>;
  /** Everything carried, from the last inventory: the items one by one ("short dagger" ×2), and which category they were under. */
  carried?: { name: string; count: number; category: string }[];
  /** What's in each container he carries (a backpack, a jar…), from the last look inside it. */
  containers?: Record<string, { contents: FoodCarried[]; at: string }>;
  /** Items under keep protection ("Set keep protection on an iron oil-lamp."): never sold by "sell all". */
  kept?: string[];
  /** Items the game says can't be kept ("Not keepable: five cups of creamed oats."): never asked again. */
  notKeepable?: string[];
  /** Items the game has shown aren't kept (an appraisal: "It could reject being sold by keep protecting it."). */
  notKept?: string[];
  /** Things whose keep came back with them at login ("Already kept: a terra cotta oil-lamp." to the keep sent after "You recover a terra cotta oil-lamp."): not kept again. */
  keepSurvives?: string[];
  /** What he has for good (autoloading things: the bone flute, the magic map): see permanent.ts. */
  permanent?: PermanentData;
  /**
   * Items a general shop's "sell all" left behind: kept from before this was tracked, quest items (they
   * can't be dropped, so they never sell), or otherwise not for sale. Left off what's to sell.
   */
  unsellable?: string[];
  /** What each container holds, in kg, as learnt when it refused something (between what was in it and that plus the refused thing). */
  packCaps?: Record<string, { lo: number; hi: number; at: string }>;
  /** An open container's appraisal: how full it said it was (band 0-6, SD_CONTAINER_FILLED) and the Codex's kg in it then. */
  packFill?: Record<string, { band: number; kg: number; at: string }>;
  /** How each herb is taken, where it isn't "eat" (std/herb.c: eating one meant for another verb wastes it): chosen in the Herbs panel. */
  herbVerbs?: Record<string, string>;
  /** Each herb's own verb, where the game took one other than eat ("chew": std/herb.c's ingest verb): the only one that works. */
  herbVerbProven?: Record<string, string>;
  /** Verbs the game didn't take for a herb ("What?": no such ingest verb on it): left out of its menu. */
  herbVerbNot?: Record<string, string[]>;
  /** Herbs that, eaten, gave "You don't feel any effect." (they want another verb, or nothing to heal). */
  herbNoEffect?: string[];
  /** Herbs (by key) he marked as sellable: sold together, in one go, where herbs are bought. */
  herbSellable?: string[];
  /** What an herb fetched at an herbalist, by key: coppers for one, how many were sold then, and when. */
  herbPrices?: Record<string, { each: number; n: number; at: string }>;
  /** What an herb does as the player said it (he knows it from play, the game's words don't say): by key, its panel
   *  category and the words shown. Outranks what's read from its description or measured. */
  herbTold?: Record<string, { use: import('./herbs').HerbUse; text: string; at: string }>;
  /** What examining each herb said (herbs.ts), by its short name: identified or not, and what it's for. */
  herbInfo?: Record<string, import('./herbs').HerbInfo>;
  /** What the herb jar's table said of each herb, by its listed name ("[frosty raspberry] frosty red berry") and by its
   *  description alone: kept once it's out of the jar. */
  herbJar?: Record<string, JarSays & { trueName?: string; at: string }>;
  /** Each use of each herb (herbeffects.ts): what it said and the vital words before and after, the last 40. */
  herbUses?: Record<string, import('./herbeffects').HerbUse[]>;
  /** How long a herb's raise lasted, in seconds at least and at most: timed by meditating, or by the stat's word falling back. */
  herbDurations?: Record<string, { at: string; lo: number; hi: number; how: 'meditating' | 'word' }[]>;
  /** Stat tests (meditate, use the herb, meditate): what moved, by how much at least and at most. */
  herbStatTests?: Record<string, { at: string; said: string[]; moved: { stat: string; from: string; to: string; lo: number; hi: number }[] }[]>;
  /** Goes up each time his herbalism improves: an herb not identified at an older one is examined again. */
  herbalismRev?: number;
  /** His herbalism rank as last seen in his skills (a change there also moves herbalismRev on). */
  herbalismRank?: string;
  /** The game's own aliases (alias sh = "search here for herbs") that search for herbs: learnt from the alias line or the reply. */
  herbSearchAliases?: string[];
  /** His spells, from "spells" and each one's help scroll (spells.ts). */
  spells?: Record<string, import('./spells').Spell>;
  /** His spellbook, from "read spellbook" (spellbook.ts). */
  spellbook?: import('./spellbook').Spellbook;
  /** The backpack Scar carries (null: none; undefined: not known yet), and what examining it said about using it. */
  pack?: { name: string; help?: string } | null;
  /** The steed he rides, with its saddlebag ("haughty sorrel horse"), from "You mount the …" / "You are riding a …". */
  steed?: { name: string; at: string } | null;
  /** What's in its saddlebag ("hpack"), and the bag's name ("leather saddlebag"). */
  steedBag?: { bag: string; contents: { name: string; count: number }[]; at: string };
  /** Its needs in the game's words, last read ("hglance": "very thirsty", "not tired"). */
  steedVitals?: { tired?: string; thirsty?: string; hungry?: string; at: string };
}

const EMPTY: SupplyData = { version: 1, lamp: null, lit: false, flasks: null, empties: 0, low: false, suppliers: [], food: null, foods: {} };

export { singular } from './plural';
import { singular } from './plural';
import { isComponent } from './spells';

/** One of a food, from the game's words for some of it: "ten cups of creamed oats" -> "cup of creamed oats". */
export function oneOf(text: string): { name: string; count: number; atLeast?: boolean } {
  const t = text.trim().replace(/\.$/, '').replace(/^a dozen\s+/i, 'dozen ');
  const m = /^(a|an|the|dozen|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|many|several|some|\d+)\s+(.*)$/i.exec(t);
  const n = m ? count(m[1]) : 1;
  let rest = (m ? m[2] : t).trim();
  const sing = singular;
  if (n > 1 || /^(many|several|some)$/i.test(m?.[1] ?? '')) {
    const of = rest.indexOf(' of ');
    if (of > 0) { const head = rest.slice(0, of).split(' '); head[head.length - 1] = sing(head[head.length - 1]); rest = `${head.join(' ')}${rest.slice(of)}`; }
    else { const w = rest.split(' '); w[w.length - 1] = sing(w[w.length - 1]); rest = w.join(' '); }
  }
  return { name: rest.toLowerCase(), count: n, ...(/^(?:many|several|some)$/i.test(m?.[1] ?? '') ? { atLeast: true } : {}) };
}

export const ATE = /^You eat (.+?)\.$/i;
/** A look inside: "The leather backpack (open) contains …" / "The wicker basket (open) is empty." */
export const CONTAINER_LINE = /^The ([\w' -]+?)(?: \((?:open|closed)\))? (?:contains (.+?)|is empty)\.?$/i;
/** Things that hold other things. */
export const CONTAINER_NOUN = /\b(?:qarraba|backpack|rucksack|knapsack|haversack|dufflebag|duffle bag|duffel bag|sack|pouch|bag|jar|purse|quiver|chest|box|pack)s?$/i;
/**
 * His herb container, one of two kinds (the mechanics differ; both are opened to put in or take out, then closed):
 *  - the qarraba (a glass carboy worn on the shoulder, from an apothecary): "qlist" lists what's in it even closed, as a
 *    table ("|   27 | little blue berry | Herb |", an identified herb "[frosty raspberry] frosty red berry"); it holds a
 *    spell's body parts too ("orc tooth" | Corpse).
 *  - the herb jar ("a blue glass herb jar", 200 cc at an herbalist's, carried under Other, not worn): its examine lists
 *    what's in it, by kind, with each herb's true name, what it does and how strongly (logs/2026-12-27-16-15-45.log):
 *        Herb (Restore)     Description                        Type       Str    Qty
 *      | frosty raspberry | frosty red berry                 | fatigue  | min  |   2 |
 *    "The colour prevents the herbal contents from decaying." Only herbs: body parts don't go in it.
 * "put herbs in <it>" (open) stores every herb carried; "get <herb> from <it>" (open) takes one out. Herbs in either are
 * never for sale.
 */
export const HERB_BOX = /\b(?:qarraba|herb jar)\b/i;
/** Where what's in his herb container is kept (data.containers), whichever kind it is. */
export const HERB_KEY = 'herb box';
export type HerbBoxKind = 'qarraba' | 'jar';
/** The kind of herb container a carried thing is. */
export const herbBoxKind = (name: string): HerbBoxKind | undefined => /\bqarraba\b/i.test(name) ? 'qarraba' : /\bherb jar\b/i.test(name) ? 'jar' : undefined;
/** A backpack and its kin. */
export const PACK = /\b(?:backpack|rucksack|knapsack|haversack|dufflebag|duffle bag|duffel bag)s?\b/i;
export const TOO_MUCH = /^The (.+?) is too much for you\.?$/i;

/** Rooms already known to sell light (the Magic Lamp in Sparkle, Gont Port's equipment shop…). */
const SEED: Supplier[] = [
  { roomId: 'gznXBl1', sells: ['oil-lamp', 'flask of oil'], note: 'The Magic Lamp, lamp shop', at: '2026-12-11T00:00:00Z' },
  { roomId: 'gdfr3F0', sells: ['oil-lamp', 'flask of oil', 'torch'], note: 'Equipment shop: oil-lamp 250cc, oil-flask 150cc ("list equip" shows the stock)', at: '2026-12-11T00:00:00Z' },
];

export const LAMP_LIT = /^You light (?:an? |the |your )?[\w -]*\blamp\b/i;
export const LAMP_OUT = /^You (?:extinguish|put out|blow out|douse) (?:an? |the |your )?[\w -]*\blamp\b/i;
export const LAMP_DIED = /^Your [\w -]*\blamp\b flickers and goes out\b/i;
export const LAMP_LOW = /^Your [\w -]*\blamp\b flickers briefly\b/i;
export const LAMP_FILLED = /^You fill the [\w -]*\blamp\b with\b/i;
/** Lighting a lamp with no oil in it (a new one comes empty): "You try to light your iron oil-lamp, but it does not contain any oil!" */
export const LAMP_EMPTY = /^You try to light (?:your |the |an? )?[\w -]*\blamp\b.*\b(?:does not|doesn't) contain any oil\b|^(?:The|Your) [\w -]*\blamp\b (?:is|has) (?:empty|no oil)\b/i;
/** It was burning already. */
export const LAMP_ALREADY = /^(?:The|Your) (?:burning )?[\w -]*\blamp\b is already lit\b/i;
/** Filling from flasks with no oil left in them. */
export const NO_OIL = /^(?:You (?:have|don't have|do not have) no (?:lamp-)?oil|There is no (?:lamp-)?oil|The flask is empty|Fill what with what)/i;
export const BOUGHT_FLASK = /^You pay [^.]* and get (?:your |an? )?(?:(\w+) )?flasks? of (?:lamp-)?oil\b/i;
export const BOUGHT_LAMP = /^You pay [^.]* and get (?:your |an? )?[\w -]*\blamp\b/i;
export const DARK_ROOM = /^(?:A dark room\.?|It is too dark to see\.?)$/i;
const INV_LINE = /^([A-Z][a-z]+)\s*:\s+(.*)$/;

export class Supplies {
  /** Where an item is worn, from what's known of it (its Codex text: "made to be worn on…"), when the game hasn't said. */
  slotGuess?: (name: string) => Slot[] | undefined;
  data: SupplyData;
  private invUntil = 0;
  private inv: string[] | null = null;

  /**
   * @param body Scar now: his stomach (the food vital's word) and his constitution's word.
   */
  constructor(raw: unknown, private changed: () => void = () => {}, private body: () => { stomach?: string; con?: string; fatigue?: string } = () => ({})) {
    const d = raw as Partial<SupplyData> | null;
    this.data = { ...EMPTY, ...(d ?? {}), suppliers: Array.isArray(d?.suppliers) ? d!.suppliers : [], foods: d?.foods && typeof d.foods === 'object' ? d.foods : {}, food: Array.isArray(d?.food) ? d!.food : null };
    if (this.data.manyAt) setMany(this.data.manyAt);
    this.data.permanent ??= emptyPermanent();
    for (const s of SEED) if (!this.data.suppliers.some(x => x.roomId === s.roomId)) this.data.suppliers.push(s);
    // (a cloak filed as body armour, from when "around your body" was read as the body: back to the cloak's place)
    const sl = this.data.slots;
    if (sl?.chest) for (const name of [...sl.chest]) if (/\b(?:cloak|cape|robe|mantle)\b/i.test(name)) { const rest: string[] = (sl.chest ?? []).filter((x: string) => x !== name); if (rest.length) sl.chest = rest; else delete sl.chest; (sl.cloak ??= []).includes(name) || sl.cloak!.push(name); }
  }

  /** A "sell all" under way: what he carried before it, what the shop said it bought, and whether it only buys one kind of thing. */
  private selling: { before: string[]; sold: string[]; soldText: string; specialist: boolean; done: boolean } | null = null;

  /** Something changed from outside (the permanent things): saved and shown. */
  touch() { this.changed(); }

  /** A command Scar sent ("i" starts an inventory read). */
  onCommand(cmd: string) {
    if (/^sell all!?$/i.test(cmd.trim())) this.selling = { before: (this.data.carried ?? []).filter(c => !/^(?:worn|wielded)$/.test(c.category)).map(c => c.name), sold: [], soldText: '', specialist: false, done: false };
    if (/^(?:i|inv|inventory)$/i.test(cmd.trim())) { this.inv = []; this.invUntil = Date.now() + 4000; }

  }

  /** A line of game text. Returns what happened to the light, if anything. */
  onLine(raw: string): 'lit' | 'out' | 'died' | 'low' | 'filled' | 'no-oil' | 'empty' | 'bought-lamp' | 'inventory' | 'dark' | 'ate' | 'too-much' | null {
    const line = raw.replace(/^(?:>\s*)+/, '').trim();
    // a look inside one of his own containers, and keep protection set or removed
    const box = CONTAINER_LINE.exec(line);
    if (box && (this.containerNames().includes(oneOf(box[1]).name) || this.data.pack?.name === oneOf(box[1]).name)) { this.containerSeen(line); return null; }
    if (this.keepLine(line)) return null;
    { const r = refusedItem(line); if (r && (this.data.carried ?? []).some(c => sameItem(c.name, r))) { noteRefusal(this.data.permanent!, r); this.changed(); return null; } }
    // a "sell all": what the shop says it bought ("You sold two ragged furs, …" may run over lines), or that it only buys one kind of thing
    if (this.selling && !this.selling.done) {
      const sl = this.selling;
      if (/\bonly interested in\b/i.test(line)) sl.specialist = true;
      // (some shopkeepers say it the other way: "The beak-nosed pale male human puts a staff of the medusa and many long sharp daggers into the storeroom.")
      else if (STOREROOM.test(line)) sl.sold.push(...STOREROOM.exec(line)![1].split(/,\s*|\s+and\s+/).map(x => oneOf(x.replace(/\s*\(.*\)$/, '')).name).filter(Boolean));
      else if (/^You sold\b/.test(line) || (sl.soldText && !/\.$/.test(sl.soldText))) {
        sl.soldText += ` ${line}`;
        if (/\.$/.test(line)) sl.sold.push(...sl.soldText.replace(/^\s*You sold\s*/, '').replace(/\.$/, '').split(/,\s*|\s+and\s+/).map(x => oneOf(x.replace(/\s*\(.*\)$/, '')).name).filter(Boolean));
        return null;
      }
      if (!line) sl.done = true; // (the prompt: the shop has answered)
    }
    // the inventory: "Category : items." lines straight after "i" (ended by the prompt or any other line)
    if (this.inv && Date.now() < this.invUntil) {
      const m = INV_LINE.exec(line);
      if (m) { this.inv.push(`${m[1]}\t${m[2]}`); return null; }
      if (this.inv.length) { this.readInventory(this.inv); this.inv = null; return 'inventory'; }
    }
    if (!line) return null;
    const d = this.data;
    let ev: ReturnType<Supplies['onLine']> = null;
    if (LAMP_EMPTY.test(line)) { d.lamp = true; d.lit = false; d.low = true; ev = 'empty'; }
    else if (LAMP_ALREADY.test(line)) { d.lamp = true; d.lit = true; ev = null; }
    else if (LAMP_LIT.test(line)) { d.lamp = true; d.lit = true; ev = 'lit'; }
    else if (LAMP_OUT.test(line)) { d.lit = false; ev = 'out'; }
    else if (LAMP_DIED.test(line)) { d.lit = false; d.low = true; ev = 'died'; }
    else if (LAMP_LOW.test(line)) { d.low = true; ev = 'low'; }
    else if (LAMP_FILLED.test(line)) { d.low = false; ev = 'filled'; }
    else if (NO_OIL.test(line)) ev = 'no-oil';
    else if (BOUGHT_FLASK.test(line)) { const m = BOUGHT_FLASK.exec(line)!; d.flasks = (d.flasks ?? 0) + (m[1] ? count(m[1]) : 1); ev = null; }
    else if (BOUGHT_LAMP.test(line)) { d.lamp = true; d.lit = false; d.low = true; ev = 'bought-lamp'; } // (shops sell them empty)
    else if (DARK_ROOM.test(line)) ev = 'dark';
    else if (ATE.test(line)) { this.ate(ATE.exec(line)![1]); ev = 'ate'; }
    else if (TOO_MUCH.test(line)) { this.tooMuch(TOO_MUCH.exec(line)![1]); ev = 'too-much'; }
    else return null;
    this.changed();
    return ev;
  }

  /** "You eat a cup of creamed oats and two apples.": each fits, and there's less of it. */
  private ate(what: string) {
    for (const part of what.split(/,\s*|\s+and\s+/)) {
      const { name, count: n } = oneOf(part);
      const k = (this.data.foods[name] ??= {});
      k.fits = true; delete k.tooBig; k.eaten = (k.eaten ?? 0) + n;
      const c = this.data.food?.find(f => f.name === name);
      if (c) { c.count -= n; if (c.count <= 0) this.data.food = this.data.food!.filter(f => f !== c); }
    }
  }

  /**
   * "The plate of roasted duck is too much for you.": too big for Scar only if his stomach was nearly
   * empty (otherwise he was just full for now).
   */
  private tooMuch(what: string) {
    const { name } = oneOf(`a ${what}`);
    const b = this.body();
    const empty = b.stomach ? STOMACH.indexOf(b.stomach) : -1;
    if (empty >= 0 && empty <= EMPTY_AT) {
      const k = (this.data.foods[name] ??= {});
      if (!k.fits) k.tooBig = { con: b.con ?? '?', stomach: b.stomach!, at: new Date().toISOString() };
    } else if (empty >= 0) this.fullFor.set(name, empty); // just full for it now: not again until he's emptier
  }

  /** Foods that were too much only because he was full: the stomach level it failed at (try again when emptier). */
  private fullFor = new Map<string, number>();

  /** Scar now: his stomach and constitution words, and his fatigue. */
  now() { return this.body(); }

  /** Scar can eat this now (not known to be too big, or too big only at a smaller constitution than he has). */
  edible(name: string): boolean {
    // (the game's inventory files an orc tooth under Food, but it's a spell's component, or a body part kept for one:
    // never a meal. Taken out of the qarraba to cast, one was eaten by a hungry Scar before the cast went out.)
    if (this.notFood(name)) return false;
    const k = this.data.foods[name];
    return !k?.tooBig || k.tooBig.con !== (this.body().con ?? k.tooBig.con);
  }

  /** A spell's component, or something the qarraba lists as a body part ("Corpse"): not to be eaten. */
  notFood(name: string): boolean {
    const n = name.toLowerCase();
    if (Object.values(this.data.spells ?? {}).some(sp => sp.components.some(c => isComponent(c, n)))) return true;
    return Object.values(this.data.containers ?? {}).some(b => b.contents.some(i => i.type && /^corpse$/i.test(i.type) && i.name.toLowerCase().replace(/^\[[^\]]*\]\s*/, '') === n.replace(/^(?:an?|the)\s+/, '')));
  }

  /** What to eat next from what he carries: something known to fit (the biggest-eaten first), else something untried. */
  nextMeal(): FoodCarried | null {
    const st = this.body().stomach, now = st ? STOMACH.indexOf(st) : -1;
    const have = (this.data.food ?? []).filter(f => f.count > 0 && this.edible(f.name) && !(this.fullFor.has(f.name) && now >= this.fullFor.get(f.name)!));
    have.sort((a, b) => Number(!!this.data.foods[b.name]?.fits) - Number(!!this.data.foods[a.name]?.fits));
    return have[0] ?? null;
  }

  /** Meals carried: food that fits him or hasn't been tried. */
  meals(): number { return (this.data.food ?? []).filter(f => this.edible(f.name)).reduce((a, f) => a + f.count, 0); }

  /**
   * What Scar carries kept current between inventory looks, from his own actions: he takes or gets
   * something (from the floor, a corpse, or one of his containers), drops it, puts or stores it in a
   * container, sells or gives it away. Carried things are a stack: what arrived last is on top.
   */
  onItemEvent(line: string): boolean {
    const t = line.replace(/^(?:>\s*)+/, '').trim();
    // putting something on or taking it off: its place on Scar
    const we = wearEvent(t);
    if (we) {
      const name = oneOf(we.item.replace(/\s*\(.*?\)\s*$/, '')).name;
      const slots = (this.data.slots ??= {});
      // (the game may name it shorter: "You stop wielding the cutlass." for the short broad cutlass)
      const same = (x: string) => x === name || x.endsWith(` ${name}`) || name.endsWith(` ${x}`);
      for (const k of Object.keys(slots) as Slot[]) { slots[k] = slots[k]!.filter(x => !same(x)); if (!slots[k]!.length) delete slots[k]; }
      // (worn: every place its own text says it covers, which the wear message often doesn't, "over your shoulders" being
      // the chest and back; wielded: the hand the message says)
      const hand = we.slots.some(x => x === 'rhand' || x === 'lhand');
      if (we.on) for (const sl of hand ? we.slots : (this.slotGuess?.(name) ?? (we.slots.length ? we.slots : slotsFromName(name)))) (slots[sl] ??= []).push(name);
      // what he wears and wields, at once (not at the next inventory): on, it's in use and off the inventory's list
      // of things carried; off, back among them
      const hands = we.slots.some(x => x === 'rhand' || x === 'lhand');
      const worn = (this.data.worn ??= []), wielded = (this.data.wielded ??= []);
      this.data.worn = worn.filter(x => !same(x)); this.data.wielded = wielded.filter(x => !same(x));
      if (we.on) (hands ? this.data.wielded : this.data.worn).push(name);
      const c = (this.data.carried ?? []).find(x => same(oneOf(x.name.replace(/\s*\(.*?\)\s*$/, '')).name));
      if (c) c.category = we.on ? (hands ? 'wielded' : 'worn') : (/^(?:worn|wielded)$/.test(c.category) ? '' : c.category);
      this.changed();
      return true;
    }
    const list = (s: string) => s.replace(/\.$/, '').split(/,\s*|\s+and\s+/).map(x => x.trim()).filter(Boolean).filter(x => !/\bcoins?\b/i.test(x)).map(x => oneOf(x.replace(/\s*\(.*?\)\s*$/, '')));
    const carried = (this.data.carried ??= []);
    const containerOf = (name: string) => HERB_BOX.test(name) ? (this.data.containers?.[HERB_KEY] ? HERB_KEY : undefined) : Object.keys(this.data.containers ?? {}).find(c => oneOf(name.replace(/\s*\(.*?\)\s*$/, '')).name === c || c.endsWith(oneOf(name).name.split(' ').pop()!));
    type It = { name: string; count: number; atLeast?: boolean };
    /** Out of a list: how many went (and whether that's only a lower bound). "many" of a thing takes all there are. */
    const take = (it: It, from: It[]): It => {
      const i = from.findIndex(c => c.name === it.name);
      if (i < 0) return it;
      if (it.atLeast) { const all = from.splice(i, 1)[0]; return all.count >= it.count ? { ...it, count: all.count, atLeast: all.atLeast } : it; }
      if (from[i].count > it.count) from[i] = { ...from[i], count: from[i].count - it.count }; else from.splice(i, 1);
      return it;
    };
    const give = (it: It, to: (It & { category?: string })[], category?: string) => {
      const i = to.findIndex(c => c.name === it.name);
      const had = i >= 0 ? to.splice(i, 1)[0] : undefined;
      const atLeast = !!(had?.atLeast || it.atLeast);
      const { atLeast: _was, ...rest } = had ?? ({} as It);
      to.unshift({ ...rest, name: it.name, count: (had?.count ?? 0) + it.count, ...(atLeast ? { atLeast: true } : {}), ...(category !== undefined ? { category: (had as { category?: string } | undefined)?.category ?? category } : {}) } as never); // (on top of the stack)
    };
    let m: RegExpExecArray | null;
    // taking from one of his containers: out of it, onto the top of what he carries
    // (the herb jar's rows are named as its table names them, "[attanar] little blue berry", the description cut at 32
    // letters: a herb going in or out is its row by description, so the jar is kept in step without examining it
    // each time (the player's wish, 2026-12-27; a periodic examine trues it up: app.ts jarTrueUp). Of two look-alike
    // rows, the first: the next examine sorts them)
    const jarRow = (name: string, rows: (It & { type?: string; jar?: JarSays })[]) => rows.findIndex(r => { const d = r.name.replace(/^\[[^\]]*\]\s*/, ''); return d === name || (d.length >= 30 && name.startsWith(d)); /* (32 letters, less a trailing space) */ });
    if ((m = /^You (?:get|take|remove|retrieve|fetch|pull|draw|withdraw|fish|take out) (.+?)(?: out)? from (?:the |your )?(.+?)\.?$/i.exec(t)) && containerOf(m[2]) === HERB_KEY && this.herbBoxKind() === 'jar' && !notAPickup(m[1])) {
      const box = this.data.containers![HERB_KEY];
      for (const it of list(m[1])) {
        const i = jarRow(it.name, box.contents);
        if (i >= 0) { if (box.contents[i].count > it.count) box.contents[i] = { ...box.contents[i], count: box.contents[i].count - it.count }; else box.contents.splice(i, 1); }
        give(it, carried, 'other');
      }
      this.jarMoved = true;
    } else if ((m = /^You (?:put|store|place|stow|pack|slip|stuff|tuck|insert) (.+?) (?:in|into|inside) (?:the |your )?(.+?)\.?$/i.exec(t)) && containerOf(m[2]) === HERB_KEY && this.herbBoxKind() === 'jar') {
      const box = this.data.containers![HERB_KEY];
      for (const it of list(m[1])) {
        take(it, carried);
        const i = jarRow(it.name, box.contents);
        if (i >= 0) box.contents[i] = { ...box.contents[i], count: box.contents[i].count + it.count };
        else { const j = this.data.herbJar?.[it.name]; box.contents.push({ name: j?.trueName ? `[${j.trueName}] ${it.name}` : it.name, count: it.count, type: 'Herb', ...(j ? { jar: { section: j.section, type: j.type, str: j.str } } : {}) }); }
      }
      this.jarMoved = true;
    } else if ((m = /^You (?:get|take|remove|retrieve|fetch|pull|draw|withdraw|fish|take out) (.+?)(?: out)? from (?:the |your )?(.+?)\.?$/i.exec(t)) && containerOf(m[2]) && !notAPickup(m[1])) {
      const box = this.data.containers![containerOf(m[2])!];
      for (const it of list(m[1])) give(take(it, box.contents), carried, 'other');
    } else if ((m = /^You (?:get|take|pick up) (.+?)(?: from .+)?\.?$/i.exec(t)) && !notAPickup(m[1])) {
      for (const it of list(m[1])) give(it, carried, 'other');
    } else if ((m = /^You (?:drop|give|hand over|surrender) your ([a-z][\w' -]*?)(?: (?:to|for) .+)?\.?$/i.exec(t))) {
      // ("You give your ticket to the massive muscular male human and board the swift blue ship.": one of his things, by
      // its noun, the "blue ticket" he carries)
      const noun = m[1].toLowerCase().replace(/s$/, '');
      const c = carried.find(x => x.name === noun || x.name.endsWith(` ${noun}`) || x.name.endsWith(` ${noun}s`));
      if (c) take({ name: c.name, count: 1 }, carried);
    } else if ((m = /^You (?:drop|sold|sell|give) (.+?)(?: (?:to|for) .+)?\.?$/i.exec(t))) {
      for (const it of list(m[1])) take(it, carried);
    } else if ((m = STOREROOM.exec(t))) {
      for (const it of list(m[1])) take({ ...it, atLeast: it.atLeast || /^many\b/i.test(m[1]) }, carried);
    } else if ((m = /^You (?:put|store|place|stow|pack|slip|stuff|tuck|insert) (.+?) (?:in|into|inside) (?:the |your )?(.+?)\.?$/i.exec(t)) && containerOf(m[2])) {
      const box = this.data.containers![containerOf(m[2])!];
      for (const it of list(m[1])) give(take(it, carried), box.contents);
    } else return false;
    this.changed();
    return true;
  }

  /** The inventory lines' items: is there a lamp, how many flasks of oil, any empty flasks, what food. */
  readInventory(lines: string[]) {
    const food: FoodCarried[] = [];
    for (const l of lines) {
      const [cat, rest] = l.includes('\t') ? l.split('\t') : ['', l];
      if (/^food$/i.test(cat)) for (const part of rest.replace(/\.$/, '').split(/,\s*|\s+and\s+/)) { const f = oneOf(part); if (f.name) food.push(f); }
    }
    this.data.food = food;
    this.data.purse = ''; // (no Value line: no coins)
    // everything carried, item by item, with the category it was listed under
    this.data.carried = lines.flatMap(l => {
      const [cat, rest] = l.includes('\t') ? l.split('\t') : ['', l];
      if (/^value$/i.test(cat)) { this.data.purse = rest.replace(/\.$/, '').trim(); return []; } // (money, not things: kept as his purse)
      return rest.replace(/\.$/, '').split(/,\s*|\s+and\s+/).map(x => x.trim()).filter(Boolean)
        .map(x => { const o = oneOf(x.replace(/\s+in (?:your|both) [\w ]+$/i, '').replace(/\s*\(.*\)$/, '')); return { name: o.name, count: o.count, category: cat.toLowerCase() }; });
    });
    // containers he no longer has (left in his corpse at a death, sold, dropped, given away): gone, with what was in
    // them (a qarraba is filed as "qarraba": any carried thing of that noun keeps it)
    if (this.data.containers) {
      const have = (this.data.carried ?? []).map(c => c.name);
      for (const cn of Object.keys(this.data.containers)) {
        if (cn === HERB_KEY) { if (!this.herbBox()) delete this.data.containers[cn]; continue; }
        if (!have.some(h => h === cn || h.split(' ').pop() === cn.split(' ').pop())) delete this.data.containers[cn];
      }
      // (what the qarraba held, kept under its own name before the herb jar came: the herb box's now)
      delete this.data.containers.qarraba;
    }
    this.learnMany(lines.flatMap(l => { const [cat, rest] = l.includes('\t') ? l.split('\t') : ['', l]; return /^value$/i.test(cat) ? [] : rest.replace(/\.$/, '').split(/,\s*|\s+and\s+/).filter(x => x.trim() && !/\bcoins?$/i.test(x.trim())).map(x => oneOf(x.replace(/\s*\(.*\)$/, ''))); }));
    // after a general shop's "sell all": what he had before, didn't sell, and still has won't sell (kept, a quest item…)
    if (this.selling) {
      const sl = this.selling;
      this.selling = null;
      const sold = new Set(sl.sold), now = new Set((this.data.carried ?? []).map(c => c.name));
      this.data.unsellable = (this.data.unsellable ?? []).filter(n => !sold.has(n));
      if (!sl.specialist && sl.sold.length) for (const n of sl.before) if (!sold.has(n) && now.has(n) && !(this.data.unsellable ?? []).includes(n)) (this.data.unsellable ??= []).push(n);
    }
    const gear = (cat: RegExp) => lines.filter(l => cat.test(l.split('\t')[0] ?? '')).flatMap(l => (l.split('\t')[1] ?? '').replace(/\.$/, '').split(/,\s*|\s+and\s+/))
      .map(x => oneOf(x.replace(/\s+in (?:your|both) [\w ]+$/i, '').replace(/\s*\(.*\)$/, '')).name).filter(Boolean);
    this.data.wielded = gear(/^wielded$/i);
    this.data.worn = gear(/^worn$/i); // ("Clothes" are carried, not worn: loot furs go there too)
    // (how many of each he wears, where it's more than one: "two strong Gondorian shields", one on each arm)
    {
      const counts: Record<string, number> = {};
      for (const l of lines) if (/^worn$/i.test(l.split('\t')[0] ?? '')) for (const x of (l.split('\t')[1] ?? '').replace(/\.$/, '').split(/,\s*|\s+and\s+/)) { const o = oneOf(x.replace(/\s*\(.*\)$/, '')); if (o.name && o.count > 1) counts[o.name] = o.count; }
      if (Object.keys(counts).length) this.data.wornCount = counts; else delete this.data.wornCount;
    }
    // the places: what's no longer on him goes (a backpack worn shows under Clothes, so that counts too);
    // what's on him without a place yet gets one (a wielded thing by its hand, the rest from its Codex text or name)
    {
      const slots = (this.data.slots ??= {});
      const onHim = new Set([...this.data.wielded, ...this.data.worn, ...(this.data.carried ?? []).filter(c => /^clothes$/i.test(c.category)).map(c => c.name)]);
      for (const k of Object.keys(slots) as Slot[]) { slots[k] = slots[k]!.filter(x => onHim.has(x)); if (!slots[k]!.length) delete slots[k]; }
      const placed = new Set(Object.values(slots).flat());
      for (const l of lines.filter(l => /^wielded$/i.test(l.split('\t')[0] ?? ''))) for (const x of (l.split('\t')[1] ?? '').replace(/\.$/, '').split(/,\s*|\s+and\s+/)) {
        const m = /^(.+?)\s+in (?:your |both )?(right hand|left hand|hands)$/i.exec(x.trim());
        const name = oneOf((m?.[1] ?? x).replace(/\s*\(.*\)$/, '')).name;
        if (!name || placed.has(name)) continue;
        for (const sl of m ? slotsFromPlace(m[2], true) : ['rhand' as Slot]) (slots[sl] ??= []).push(name);
        placed.add(name);
      }
      for (const name of this.data.worn) if (!placed.has(name)) { const sl = this.slotGuess?.(name) ?? slotsFromName(name); for (const x of sl) (slots[x] ??= []).push(name); placed.add(name); }
    }
    // a backpack (or rucksack, knapsack, haversack, dufflebag): critical for farming
    const packItem = lines.map(l => (l.includes('\t') ? l.split('\t')[1] : l)).join(', ').split(/,\s*|\s+and\s+/).map(x => x.trim().replace(/\.$/, '')).find(x => PACK.test(x));
    if (packItem) { const name = oneOf(packItem.replace(/\s*\(.*\)$/, '')).name; this.data.pack = { name, help: this.data.pack?.name === name ? this.data.pack.help : undefined }; }
    else this.data.pack = null;
    const items = lines.map(l => (l.includes('\t') ? l.split('\t')[1] : l)).join(', ').replace(/\.$/, '').split(/,\s*|\s+and\s+/).map(s => s.trim()).filter(Boolean);
    let flasks = 0, empties = 0, lamp = false;
    for (const it of items) {
      if (/\blamp\b/i.test(it)) lamp = true;
      let m = /^(\w+) (?:full |half-full |nearly empty )?flasks? of (?:lamp-)?oil\b/i.exec(it);
      if (m) { flasks += count(m[1]); continue; }
      m = /^(\w+) empty (?:oil-?)?flasks?\b/i.exec(it);
      if (m) empties += count(m[1]);
    }
    const d = this.data;
    d.lamp = lamp; d.flasks = flasks; d.empties = empties; d.checkedAt = new Date().toISOString();
    if (!lamp) d.lit = false;
    this.changed();
  }

  /** Where "many" starts, from a listing: a named count past it moves it up; "many" for a pile followed exactly (\`known\`) at fewer moves it down. */
  learnMany(listed: { name: string; count: number; atLeast?: boolean }[], known: FoodCarried[] = []) {
    const was = manyAt, heaps = (this.data.heaps ??= []), nh = heaps.length;
    for (const x of listed) if (!x.atLeast && x.count >= OBJ_MANY) {
      if (!heaps.includes(x.name)) heaps.push(x.name);
      if (x.count >= manyAt) manyAt = x.count + 1;
    }
    // "many" for a heap followed exactly, at fewer: the limit is at or below that
    for (const x of listed) {
      const had = x.atLeast && heaps.includes(x.name) && known.find(k => k.name === x.name && !k.atLeast);
      if (had && had.count >= 13 && had.count < manyAt) manyAt = had.count;
    }
    if (manyAt !== was) this.data.manyAt = manyAt;
    if (manyAt !== was || heaps.length !== nh) this.changed();
  }
  /** Where "many" starts for this thing: nine for separate things, the learnt limit for a heap. */
  manyFor(name: string): number { return this.data.heaps?.includes(name) ? manyAt : OBJ_MANY; }


  private qrows: FoodCarried[] | null = null;
  /**
   * A line of the qarraba's "qlist" table: the header starts a fresh list, each row is a count and a name, the closing
   * border ends it, and what's in the qarraba is then exactly that. True when the line was part of it.
   */
  qlistLine(line: string): boolean {
    const t = line.replace(/^(?:>\s*)+/, '').trim();
    if (this.jarLine(t)) return true;
    if (/^\|\s*#+\s*\|\s*Item Name\s*\|/i.test(t)) { this.qrows = []; return true; }
    if (!this.qrows) return false;
    // (a blank row: the table's sections, herbs then body parts ("orc tooth" | Corpse), are set apart by one)
    if (/^\|\s*\|\s*\|\s*\|$/.test(t)) return true;
    const m = /^\|\s*(\d+)\s*\|\s*(.+?)\s*\|\s*([\w -]+?)\s*\|$/.exec(t);
    if (m) { this.qrows.push({ name: m[2].toLowerCase(), count: Number(m[1]), type: m[3].trim() }); return true; }
    if (/^\+-+\+$/.test(t)) {
      if (this.qrows.length || this.qsawRows) { (this.data.containers ??= {})[HERB_KEY] = { contents: this.qrows, at: new Date().toISOString() }; this.qrows = null; this.qsawRows = false; this.changed(); }
      else this.qsawRows = true; // (the border under the header: rows come next)
      return true;
    }
    // (an empty qarraba, or the table cut off)
    if (/\bqarraba\b.*\b(?:empty|nothing)\b/i.test(t)) { (this.data.containers ??= {})[HERB_KEY] = { contents: [], at: new Date().toISOString() }; this.changed(); }
    this.qrows = null; this.qsawRows = false;
    return false;
  }
  private qsawRows = false;

  /** The herb jar's table, as read so far (null: not reading one). Its sections each have a header and borders. */
  private jrows: FoodCarried[] | null = null;
  private jarLast = 0;
  private jarSection = '';
  /** Something went in or out of the herb jar since it was last examined (kept in step meanwhile: onItemEvent). */
  jarMoved = false;
  /**
   * A line of the herb jar's examine table ("Herb (Restore)  Description  Type  Str  Qty", then "| true name | description |
   * type | str | qty |" rows between "+---+" borders, a section for each kind). A header with no table just before it
   * starts the list afresh; every border after rows writes what's been read, so the last one leaves exactly the jar's
   * contents. True when the line was part of it.
   */
  private jarLine(t: string): boolean {
    const fresh = Date.now() - this.jarLast > 3000;
    // (a section for each kind: "Herb (Restore)", "Herb (Cure)"… and "Unidentified", herbs he can't name, every column
    // but the description and count "-", 2026-12-27)
    const head = /^(?:Herb \(([\w -]+)\)|(Unidentified))\s+Description\s+Type\s+Str\s+Qty$/i.exec(t);
    if (head) { if (!this.jrows || fresh) this.jrows = []; this.jarSection = (head[1] ?? head[2]).trim().toLowerCase(); this.jarLast = Date.now(); return true; }
    if (!this.jrows || fresh) { this.jrows = null; return false; }
    if (!t.trim()) return true; // (the blank line between two sections)
    const m = /^\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(\d+)\s*\|$/.exec(t);
    if (m) {
      // (named as the qarraba named an identified herb, "[true name] description", so the rest reads it the same way;
      // the true name column is cut at 16 letters, "three-leaf clove": kept as it is)
      let truth = m[1].trim().toLowerCase();
      const desc = m[2].trim().toLowerCase();
      // (its column holds 16 letters: a name that fills it may go on, "three-leaf clove" for three-leaf clover; made
      // whole from a true name already known that starts so, when only one does)
      if (truth.length >= 16) {
        const known = [...new Set(Object.values(this.data.herbInfo ?? {}).map(h => h.trueName?.toLowerCase()).filter((n): n is string => !!n && n.startsWith(truth) && n !== truth))];
        if (known.length === 1) truth = known[0];
        // (none known (the cut name, filed as his, had taken the whole one's place: "three-leaf clove", 2026-12-27): the
        // last word finished from the herb's own description, where one word there starts with it, "A leaf of the
        // genus Trifolium, or clover.")
        else if (!known.length) {
          const last = truth.split(/\s+/).pop()!, words = new Set<string>();
          for (const [k, h] of Object.entries(this.data.herbInfo ?? {})) if (k.split('#')[0] === desc && h.text) for (const m of h.text.toLowerCase().matchAll(/[a-z][a-z'-]*/g)) if (m[0].startsWith(last) && m[0] !== last) words.add(m[0].replace(/s$/, ''));
          if (words.size === 1) truth = truth.replace(/\S+$/, [...words][0]);
        }
      }
      const field = (x: string) => { const v = x.trim().toLowerCase(); return v === '-' ? '' : v; };
      const jar: JarSays = { section: this.jarSection, type: field(m[3]), str: field(m[4]) };
      const named = truth && truth !== '-' && truth !== '?';
      this.jrows.push({ name: named ? `[${truth}] ${desc}` : desc, count: Number(m[5]), type: 'Herb', jar });
      // (by its whole listed name, true name and all: two herbs can look alike, "[attanar] little blue berry" (health,
      // maj) and "[blueberry] little blue berry" (fatigue, min), 2026-12-27. By the description too, with its true name,
      // for a herb out of the jar that names no true name: used only where that's the one it can be)
      // (an unidentified one: the jar says nothing of it, so nothing is kept)
      const at = new Date().toISOString(), says = { ...jar, ...(named ? { trueName: truth } : {}), at };
      if (this.jarSection !== 'unidentified') {
        (this.data.herbJar ??= {})[named ? `[${truth}] ${desc}` : desc] = says;
        if (named) this.data.herbJar[desc] = says;
      }
      this.jarLast = Date.now();
      return true;
    }
    if (/^\+[-+]+\+$/.test(t)) {
      if (this.jrows.length) { (this.data.containers ??= {})[HERB_KEY] = { contents: [...this.jrows], at: new Date().toISOString() }; this.jarMoved = false; this.changed(); }
      this.jarLast = Date.now();
      return true;
    }
    this.jrows = null;
    return false;
  }

  /** He has an herb container (a qarraba or an herb jar, carried or worn): its name as the inventory has it ("closed qarraba"). */
  herbBox(): string | undefined { return (this.data.carried ?? []).find(c => HERB_BOX.test(c.name))?.name; }
  /** Which kind it is. */
  herbBoxKind(): HerbBoxKind | undefined { const b = this.herbBox(); return b ? herbBoxKind(b) : undefined; }
  /**
   * The word the game takes for it: "qarraba", or plain "jar". Never "herb jar": every herb answers to "herb" (std/herb.c
   * set_name("herb")), so "put aromatic seeds in herb jar" was "Put what in the a handful of small brown aromatic
   * seeds?" and "exa herb jar" examined a herb (2026-12-27). "qarraba" when he has none (its messages still read).
   */
  herbBoxWord(): string { return this.herbBoxKind() === 'jar' ? 'jar' : 'qarraba'; }
  /** The command that lists what's in it: "qlist" (even closed), or the jar's examine. */
  herbListCmd(): string { return this.herbBoxKind() === 'jar' ? 'exa jar' : 'qlist'; }
  /** What's in it, as last listed. */
  herbStock(): FoodCarried[] { return this.data.containers?.[HERB_KEY]?.contents ?? []; }
  /** Whether it holds a spell's body parts too (the qarraba does; the herb jar, herbs only). */
  herbBoxHoldsParts(): boolean { return this.herbBoxKind() === 'qarraba'; }
  /** Herbs carried loose (the inventory's Herbs line), not in the qarraba. */
  looseHerbs(): { name: string; count: number }[] { return (this.data.carried ?? []).filter(c => /^herbs?$/i.test(c.category)).map(c => ({ name: c.name, count: c.count })); }

  /** A look inside a container: "The leather backpack (open) contains a short dagger and two patchwork furs." / "… is empty." */
  containerSeen(line: string): boolean {
    const m = CONTAINER_LINE.exec(line.trim());
    if (!m) return false;
    const name = oneOf(m[1]).name;
    if (HERB_BOX.test(name)) return false; // (the herb container's contents come from its own listing, under HERB_KEY)
    const before = this.data.containers?.[name]?.contents ?? [];
    const listed = m[2] ? m[2].replace(/\.$/, '').split(/,\s*|\s+and\s+/).filter(x => !/\bcoins?$/i.test(x.trim())).map(x => oneOf(x)).filter(x => x.name) : [];
    this.learnMany(listed, before);
    const contents: FoodCarried[] = listed.map(x => {
      if (!x.atLeast) return { name: x.name, count: x.count };
      // "many": the count followed so far stands if it's that high (exact if it was), else at least where "many" starts
      const had = before.find(b => b.name === x.name);
      const at = this.manyFor(x.name);
      return had && had.count >= at ? { name: x.name, count: had.count, ...(had.atLeast ? { atLeast: true } : {}) } : { name: x.name, count: at, atLeast: true };
    });
    (this.data.containers ??= {})[name] = { contents, at: new Date().toISOString() };
    this.changed();
    return true;
  }

  /**
   * What the game says about keep protection: "Set keep protection on an iron oil-lamp.", "Already kept: a
   * leather backpack (open).", "Removed keep protection from …", "Not keepable: five cups of creamed oats."
   */
  keepLine(line: string): boolean {
    const t = line.trim();
    const names = (list: string) => list.replace(/\.$/, '').split(/,\s*|\s+and\s+/).map(x => oneOf(x.replace(/\s*\(.*?\)\s*$/, '')).name).filter(Boolean);
    let m = /^(?:Set keep protection on|Already kept:)\s*(.+?)\.?$/i.exec(t);
    if (m) {
      const ns = names(m[1]);
      // (the keep sent after a login's recovery: "already" means the thing keeps its keep; "set", that it doesn't)
      const back = ns.filter(n => this.rekeepAsked.has(n));
      if (back.length) {
        const surv = new Set(this.data.keepSurvives ?? []);
        for (const n of back) { this.rekeepAsked.delete(n); if (/^Already/i.test(t)) surv.add(n); else surv.delete(n); }
        this.data.keepSurvives = [...surv];
      }
      this.setKept(ns, true); return true;
    }
    m = /^(?:Removed|Remove) keep protection (?:from|on) (.+?)\.?$/i.exec(t);
    if (m) { this.setKept(names(m[1]), false); return true; }
    m = /^Not keepable:\s*(.+?)\.?$/i.exec(t);
    if (m) { this.data.notKeepable = [...new Set([...(this.data.notKeepable ?? []), ...names(m[1])])]; this.changed(); return true; }
    return false;
  }

  /**
   * "You recover a staff of the medusa." at login: a thing brought back from the last session comes back without
   * its keep protection unless its own code saves it (genesis-mudlib lib/keep.c; std/weapon.c and std/armour.c
   * don't), so it's taken as not kept. Returns those that were kept before: to be kept again.
   */
  private rekeepAsked = new Set<string>();
  recoveredLine(line: string): string[] {
    const m = /^You recover (.+?)\.?$/i.exec(line.replace(/^(?:>\s*)+/, '').trim());
    if (!m) return [];
    const names = m[1].split(/,\s*|\s+and\s+/).map(x => oneOf(x.replace(/\s*\(.*?\)\s*$/, '')).name).filter(Boolean);
    // (live, 2026-12-20: the lamp, flasks, qarraba, bottle and haversack all came back kept; what's been seen to keep
    // its keep isn't asked again)
    const surv = new Set(this.data.keepSurvives ?? []);
    const was = names.filter(n => this.isKept(n) && !surv.has(n));
    if (was.length) this.setKept(was, false);
    for (const n of was) this.rekeepAsked.add(n);
    return was;
  }

  /** Kept or not, as the game says (also from an appraisal or an examine: see keepFromText). */
  setKept(names: string[], kept: boolean) {
    const set = new Set(this.data.kept ?? []), not = new Set(this.data.notKept ?? []);
    for (const n of names) { if (kept) { set.add(n); not.delete(n); } else { set.delete(n); not.add(n); } }
    this.data.kept = [...set]; this.data.notKept = [...not];
    this.changed();
  }
  /** The game has shown it isn't kept (as opposed to not knowing). */
  isKnownNotKept(name: string) { return (this.data.notKept ?? []).includes(name); }

  /**
   * An appraisal or examine of one of his things says whether it's kept: "It rejects being sold as it is
   * keep protected." / "At present, you do not want to sell the oil-lamp." (kept); "It could reject being
   * sold by keep protecting it." / "…just decide to <keep flask>." (not).
   */
  keepFromText(name: string, text: string) {
    if (/\brejects being sold as it is keep protected\b|\bAt present, you do not want to sell\b/i.test(text)) this.setKept([name], true);
    else if (/\bcould reject being sold by keep protecting\b|\bjust decide to <keep\b/i.test(text)) this.setKept([name], false);
  }
  isNotKeepable(name: string) { return (this.data.notKeepable ?? []).includes(name); }
  isKept(name: string) { return (this.data.kept ?? []).includes(name); }

  /** The containers Scar carries (a backpack, a jar, a sack, a pouch…), by name. */
  containerNames(): string[] {
    return (this.data.carried ?? []).map(c => c.name).filter(n => CONTAINER_NOUN.test(n));
  }

  /**
   * What "sell all" ought to sell: everything carried and in his containers, but not what he wears or
   * wields, not what's kept, not his supplies (lamp, oil, food, the pack itself), and not money.
   */
  toSell(): string[] {
    const keepNames = new Set([...(this.data.kept ?? []), ...(this.data.unsellable ?? []), ...(this.data.wielded ?? []), ...(this.data.worn ?? [])]);
    const supplies = (n: string) => /\blamp\b|\bflasks? of (?:lamp-)?oil\b|\boil-?flask\b/i.test(n) || PACK.test(n) || CONTAINER_NOUN.test(n);
    const out: string[] = [];
    for (const c of this.data.carried ?? []) {
      if (/^(?:food|worn|wielded|herbs|torches)$/.test(c.category) || keepNames.has(c.name) || supplies(c.name)) continue;
      out.push(c.count > 1 ? `${c.count} × ${c.name}` : c.name);
    }
    for (const [cn, box] of Object.entries(this.data.containers ?? {})) for (const c of box.contents) {
      if (cn === HERB_KEY || HERB_BOX.test(cn) || keepNames.has(c.name) || supplies(c.name)) continue; // (the herbs in the qarraba: never sold)
      out.push(`${c.count > 1 ? `${c.count} × ` : ''}${c.name} (in the ${cn})`);
    }
    return out;
  }

  /**
   * The commands to fill and empty Scar's pack: what examining it named ("fillpack", "fill backpack"),
   * else "fill <its noun>" / "empty <its noun>" ("fill backpack"), which most packs take.
   */
  packCommands(): { fill: string; empty: string } | null {
    const pk = this.data.pack;
    if (!pk) return null;
    const noun = pk.name.split(' ').pop()!;
    const help = pk.help ?? '';
    const fill = /\bfillpack\b/i.exec(help)?.[0] ?? /\bfill (?:the )?(\w+)\b/i.exec(help)?.[0] ?? `fill ${noun}`;
    const empty = /\bemptypack\b/i.exec(help)?.[0] ?? /\bempty (?:the )?(\w+)\b/i.exec(help)?.[0] ?? `empty ${noun}`;
    return { fill: fill.toLowerCase(), empty: empty.toLowerCase() };
  }

  /**
   * His steed: "You mount the haughty sorrel horse." / "You are riding a haughty sorrel horse." (Bree's stable, a
   * domain steed, not in the mudlib: seen live 2026-12-25). Its saddlebag is filled and emptied with "fill pack on
   * horse" and "empty pack on horse" (the player's word; "hpack" lists it).
   */
  steedLine(t: string): boolean {
    const m = /^You (?:mount the|dismount the|(?:start|stop) leading the|are riding an?) ([a-z][a-z' -]*?(?:horse|pony|steed|mare|stallion|gelding|warhorse|charger|mule))\.$/i.exec(t)
      ?? /^(?:An? )([a-z][a-z' -]*?) with you riding on (?:him|her|it)\b/i.exec(t); // (the room's contents, ridden)
    if (!m || this.data.steed?.name === m[1].toLowerCase()) return false;
    this.data.steed = { name: m[1].toLowerCase(), at: new Date().toISOString() };
    this.changed();
    return true;
  }
  /** He has no steed any more (left behind and gone, sold): it and its saddlebag forgotten. */
  steedGone() {
    if (!this.data.steed && !this.data.steedBag) return;
    delete this.data.steed; delete this.data.steedBag; delete this.data.steedVitals;
    this.changed();
  }
  /** The commands for his steed's saddlebag (null: no steed known). */
  steedCommands(): { fill: string; empty: string } | null {
    const s = this.data.steed;
    if (!s) return null;
    const noun = s.name.split(' ').pop()!;
    return { fill: `fill pack on ${noun}`, empty: `empty pack on ${noun}` };
  }

  /** Examining the backpack: how to put things in and get them out (packs differ a little). */
  packExamined(reply: string) {
    if (!this.data.pack) return;
    this.data.pack.help = reply.trim().slice(0, 1500);
    this.changed();
  }

  addSupplier(roomId: string, sells: string[], note?: string): Supplier {
    let s = this.data.suppliers.find(x => x.roomId === roomId);
    if (s) { s.sells = [...new Set([...s.sells, ...sells])]; if (note) s.note = note; s.at = new Date().toISOString(); }
    else { s = { roomId, sells, note, at: new Date().toISOString() }; this.data.suppliers.push(s); }
    this.changed();
    return s;
  }

  removeSupplier(roomId: string) { this.data.suppliers = this.data.suppliers.filter(s => s.roomId !== roomId); this.changed(); }

  /** What's missing, as errands (empty: all set). More kinds of errand go here. */
  errands(): Errand[] {
    const d = this.data, out: Errand[] = [];
    if (d.lamp === false) out.push({ id: 'lamp', need: 'an oil-lamp', buy: ['oil-lamp'], steps: 'buy an oil-lamp ("buy lamp"), then "keep lamp" so it is never sold or dropped by mistake' });
    if (d.flasks !== null && d.flasks < WANT_FLASKS) {
      const n = WANT_FLASKS - d.flasks;
      out.push({ id: 'oil', need: `${n} flask${n === 1 ? '' : 's'} of oil (has ${d.flasks}, wants ${WANT_FLASKS})`, buy: ['flask of oil'], steps: `buy ${n} flask${n === 1 ? '' : 's'} of oil ("buy flask", once per flask)` });
    }
    if (d.food !== null && this.meals() < WANT_MEALS) {
      const n = WANT_MEALS - this.meals();
      const big = Object.keys(d.foods).filter(f => !this.edible(f));
      out.push({ id: 'food', need: `${n} meal${n === 1 ? '' : 's'} of food`, buy: ['food'],
        steps: `buy about ${n} meal${n === 1 ? '' : 's'} at the nearest place that sells food (on the way, if there are other errands), from what they have.${big.length ? ` Skip these, which are too big for him for now: ${big.join(', ')}.` : ''}` });
    }
    if (d.pack === null) out.push({ id: 'pack', need: 'a backpack', buy: ['backpack'],
      steps: 'buy a backpack (a rucksack, knapsack, haversack or dufflebag does too) at the nearest shop that sells one (supply_status: pack_places), wear it if it\'s worn, then examine it ("exa backpack") so ScottMud learns how it\'s used' });
    if (d.empties > 0) out.push({ id: 'empties', need: `drop ${d.empties} empty flask${d.empties === 1 ? '' : 's'}`, buy: [], steps: 'drop each empty one by its place among his flasks: "appraise first flask", "appraise second flask" and so on says which is which ("empty" isn\'t a word to name it by), then "drop <that ordinal> flask"' });
    return out;
  }

  /** Short state, for Claude and the status line. */
  summary(): string {
    const d = this.data;
    const lamp = d.lamp === null ? 'lamp: not known yet' : d.lamp ? `lamp${d.lit ? ' (lit)' : ''}${d.low ? ', low on oil' : ''}` : 'no lamp';
    const oil = d.flasks === null ? 'flasks: not known yet' : `${d.flasks} flask${d.flasks === 1 ? '' : 's'} of oil`;
    const food = d.food === null ? 'food: not known yet' : `${this.meals()} meal${this.meals() === 1 ? '' : 's'} of food`;
    return `${lamp}; ${oil}${d.empties ? `; ${d.empties} empty` : ''}; ${food}`;
  }
}

export interface Errand { id: string; need: string; buy: string[]; steps: string }

/** A room that looks like a shop (by its name). */
const SHOP_NAME = /\b(?:shop|shoppe|store|emporium|market|merchant|trader|trading post|outfitter|general goods|supplies|chandler|bazaar|stall|armou?ry|armou?rer|weaponsmith)\b/i; // ("Alwine's Armoury", Edoras: buys weapons and armour)
/** Words in a stock list that show a shop sells light. */
const SELLS_LIGHT = /\boil-?lamps?\b|\blamps?\b|\bflasks? of (?:lamp-?)?oil\b|\boil-?flasks?\b|\blamp-?oil\b|\blanterns?\b/i;
/** The same in a write-up, where a lamp may just hang from the ceiling: only goods named as such. */
const SELLS_LIGHT_WRITTEN = /\boil-?lamps?\b|\bflasks? of (?:lamp-?)?oil\b|\boil-?flasks?\b|\blamp-?oil\b/i;
/** A command whose reply shows what a shop sells. */
const STOCK_CMD = /^(?:list|browse|read (?:the )?(?:sign|list|pricelist|price list|menu|plaque)|exa (?:the )?(?:sign|pricelist|list))/i;

export interface ShopKnowledge { roomId: string; title: string; checked: boolean; light: boolean; evidence?: string }

/** A place that sells food or drink (by its name). */
const FOOD_PLACE = /\b(?:inn|pub|tavern|bakery|baker|grocer|grocery|butcher|eatery|restaurant|kitchen|canteen|caf[eé]|food|deli|provisions?|bar|alehouse|taproom|mess hall)\b/i;
/** Food in a menu or price list (not drinks only). */
const SELLS_FOOD = /\b(?:bread|loaf|cheese|soup|stew|meat|steak|duck|chicken|fish|pie|sandwich|oats|porridge|apple|berr(?:y|ies)|nuts|ham|bacon|sausage|roast|cake|biscuits?|ration|meal|plate of|bowl of|egg|potato|jerky|pastry|bun|muffin)\b/i;

export interface FoodPlace { roomId: string; title: string; evidence?: string }

/** Places whose saved menu, price list or write-up shows food for sale. */
export function foodPlaces(rooms: Iterable<{ id: string; name: string; short?: string; summary?: string; findings?: { item: string; description: string }[] }>,
  transcript: (id: string) => { cmd: string; reply: string }[]): FoodPlace[] {
  const out: FoodPlace[] = [];
  for (const r of rooms) {
    const title = r.short || r.name;
    if ((!FOOD_PLACE.test(title) && !SHOP_NAME.test(title)) || /\b(?:of here|(?:is|lies) (?:to the )?(?:north|south|east|west))\b/i.test(title)) continue;
    const menu = transcript(r.id).filter(e => STOCK_CMD.test(e.cmd.trim()) && e.reply.length > 40).map(e => e.reply).join('\n');
    const written = [r.summary ?? '', ...(r.findings ?? []).filter(f => /menu|price|sign|list/i.test(f.item)).map(f => f.description)].join('\n');
    const text = menu || written;
    const m = SELLS_FOOD.exec(text);
    if (m && (menu || /\b(?:menu|pricelist|price list|sells?|for sale|buy)\b/i.test(written))) out.push({ roomId: r.id, title, evidence: text.slice(Math.max(0, m.index - 60), m.index + 100).replace(/\s+/g, ' ').trim() });
  }
  return out;
}


export const WEAPON_WORD = /\b(?:swords?|shortswords?|longswords?|broadswords?|sabres?|sabers?|scimitars?|cutlass(?:es)?|rapiers?|falchions?|katanas?|blades?|daggers?|knives|knife|dirks?|stilettos?|axes?|hatchets?|cleavers?|carvers?|maces?|clubs?|hammers?|morningstars?|flails?|spears?|lances?|pikes?|halberds?|glaives?|polearms?|tridents?|staffs?|staves|bows?|crossbows?|slings?|whips?)\b/i;
export const ARMOUR_WORD = /\b(?:armou?rs?|(?:chain|ring|scale|plate|splint)? ?mail|hauberks?|breastplates?|cuirass(?:es)?|plate (?:armou?r|mail)|helms?|helmets?|coifs?|shields?|bucklers?|greaves|leggings|boots|gauntlets|gloves|bracers|vests?|jerkins?|brigandines?)\b/i;
/** A price on a line: digits, or a coin word. */
const PRICED = /\d|\b(?:copper|silver|gold|platinum|cc|sc|gc|pc)\b/i;

/**
 * Shops that buy and sell weapons, and armour: their stock list shows them with prices, Scar has sold them
 * there ("You sold a notched longsword…"), or the shopkeeper said they're all it takes ("only interested
 * in weapons").
 */
export function gearPlaces(rooms: Iterable<{ id: string; name: string; short?: string }>, transcript: (id: string) => { cmd: string; reply: string }[]): { weapons: Set<string>; armour: Set<string> } {
  const weapons = new Set<string>(), armour = new Set<string>();
  for (const r of rooms) {
    for (const e of transcript(r.id)) {
      const cmd = e.cmd.trim();
      const lines = e.reply.split('\n');
      const stock = STOCK_CMD.test(cmd) || /^value\b/i.test(cmd);
      for (const l of lines) {
        const sold = /^You (?:sold|sell)\b/i.test(l.trim());
        if (!(sold || (stock && PRICED.test(l)))) continue;
        if (WEAPON_WORD.test(l) && !/\b(?:coast|map|book|chapter|tale|history|plate of|bowl of|cup of|glass of|mug of)\b/i.test(l)) weapons.add(r.id);
        if (ARMOUR_WORD.test(l) && !/\b(?:plate of|bowl of|cup of|glass of|mug of)\b/i.test(l)) armour.add(r.id);
      }
      const only = /only interested in ([\w ]+?)[.,!]/i.exec(e.reply)?.[1];
      if (only && /weapon/i.test(only)) weapons.add(r.id);
      if (only && /armou?r/i.test(only)) armour.add(r.id);
    }
  }
  return { weapons, armour };
}

/**
 * Light for sale: shops whose stock shows both oil-lamps and flasks of oil (lamps), and those that sell
 * torches but not that pair (torches: only worth marking where lamps can't be had). From priced stock lines
 * and the suppliers noted.
 */
export function lightPlaces(rooms: Iterable<{ id: string }>, transcript: (id: string) => { cmd: string; reply: string }[], suppliers: { roomId: string; sells: string[] }[] = []): { lamps: Set<string>; torches: Set<string> } {
  const LAMP = /\b(?:oil-?lamps?|lamps?|lanterns?)\b/i, FLASK = /\b(?:flasks? of (?:lamp-?)?oil|oil-?flasks?|lamp-?oil)\b/i, TORCH = /\btorch(?:es)?\b/i;
  const lamps = new Set<string>(), torches = new Set<string>();
  const noted = new Map(suppliers.map(s => [s.roomId, s.sells.join(' ')]));
  for (const r of rooms) {
    const stock = transcript(r.id).filter(e => STOCK_CMD.test(e.cmd.trim())).flatMap(e => e.reply.split('\n')).filter(l => PRICED.test(l));
    const text = `${stock.join('\n')}\n${noted.get(r.id) ?? ''}`;
    const lamp = stock.some(l => LAMP.test(l) && !FLASK.test(l)) || /\b(?:oil-?)?lamps?\b|lanterns?/i.test(noted.get(r.id) ?? '');
    const flask = FLASK.test(text);
    if (lamp && flask) lamps.add(r.id);
    else if (TORCH.test(text)) torches.add(r.id);
  }
  return { lamps, torches };
}

/**
 * Where Scar can train: a guild room where a lesson went through ("learn climb", "improve trading" not
 * turned down) or that showed its skill list (skills with levels and costs).
 */
export function trainingPlaces(rooms: Iterable<{ id: string }>, transcript: (id: string) => { cmd: string; reply: string }[]): Set<string> {
  const LEVEL = /\b(?:student|layman|amateur|apprentice|journeyman|master|novice|superior|eminent|untrained|expert|guru|adept|beginner)\b/i;
  const NO = /\b(?:you (?:can(?:no|')t|cannot|are not able|don't have|do not have|lack)|not enough|no one here|there is no(?:one)?|what\s*\?|you need|isn't|is not (?:taught|available))\b/i;
  const out = new Set<string>();
  for (const r of rooms) for (const e of transcript(r.id)) {
    const cmd = e.cmd.trim();
    if (!/^(?:learn|improve|train|study|practi[cs]e)\b/i.test(cmd)) continue;
    const lines = e.reply.split('\n');
    if (lines.filter(l => LEVEL.test(l) && /\d/.test(l)).length >= 3 || (cmd.split(/\s+/).length > 1 && e.reply.trim() && !NO.test(e.reply))) { out.add(r.id); break; }
  }
  return out;
}

/**
 * Smiths: rooms that are a smithy, forge or armourer's (by name or description) whose sign, write-up or
 * smith says they work on weapons (sharpen, wax, repair, mend) or repair armour (repair, mend, fix).
 */
export function smithPlaces(rooms: Iterable<{ id: string; name: string; short?: string; desc: string; summary?: string; findings?: { item: string; description: string }[] }>, transcript: (id: string) => { cmd: string; reply: string }[]): { weapons: Set<string>; armour: Set<string> } {
  const SMITHY = /\b(?:smiths?|smithy|smithies|blacksmiths?|weaponsmiths?|armou?rsmiths?|armou?rers?|forges?|anvils?|smithing)\b/i;
  const WORK_WEAPONS = /\b(?:sharpen|wax|hone|repair|mend|fix(?!ture))\w*\b[^.\n]{0,60}\b(?:weapons?|swords?|blades?|axes?|daggers?)\b|\bwcost\b/i;
  const REPAIR_ARMOUR = /\b(?:repair|mend|fix(?!ture)|patch)\w*\b[^.\n]{0,60}\b(?:armou?rs?|mail|shields?|helms?|helmets?)\b|\bacost\b/i;
  const weapons = new Set<string>(), armour = new Set<string>();
  for (const r of rooms) {
    if (!SMITHY.test(`${r.short || r.name} ${r.desc}`)) continue;
    const text = [r.summary ?? '', ...(r.findings ?? []).map(f => `${f.item}: ${f.description}`), ...transcript(r.id).filter(e => /^(?:read|exa|examine|look at|list|ask)\b/i.test(e.cmd.trim())).map(e => e.reply)].join('\n');
    if (WORK_WEAPONS.test(text)) weapons.add(r.id);
    if (REPAIR_ARMOUR.test(text)) armour.add(r.id);
  }
  return { weapons, armour };
}

/**
 * More special places, each from its name and what was seen there:
 *   gems      a gem shop or jeweller: by name, or gems with prices in its lists or displays
 *   healers   a healer, temple or church that offers healing, curing or resurrection (not one that's only scenery)
 *   herbs     a herbalist or herb shop (not an abandoned one), or herbs with prices in its list
 *   post      a post office (not a street pointing at one)
 *   magic     a magic, potion or alchemy shop: by name, or potions, scrolls and wands with prices
 */
export function specialPlaces(rooms: Iterable<{ id: string; name: string; short?: string; desc: string; summary?: string; findings?: { item: string; description: string }[] }>, transcript: (id: string) => { cmd: string; reply: string }[]): Record<'gems' | 'healers' | 'herbs' | 'post' | 'magic', Set<string>> {
  const out = { gems: new Set<string>(), healers: new Set<string>(), herbs: new Set<string>(), post: new Set<string>(), magic: new Set<string>() };
  const POINTING = /\b(?:of here|(?:is|lies) (?:to the )?(?:north|south|east|west)|(?:north|south|east|west)(?:east|west)? of|outside|beside|near|across from|opposite)\b/i;
  const GEM = /\b(?:diamonds?|rub(?:y|ies)|emeralds?|sapphires?|pearls?|opals?|garnets?|topaz(?:es)?|amethysts?|tourmalines?|spinels?|agates?|jaspers?|beryls?|quartz(?:es)?|peridots?|onyx|jade|alexandrites?|aquamarines?|moonstones?)\b/i;
  const MAGICWARE = /\b(?:potions?|elixirs?|philt(?:er|re)s?|scrolls?|wands?|amulets?|talismans?|charms?|enchant\w*)\b/i;
  const HEAL = /\b(?:heal(?:s|ing|er)?|cure[sd]?|curing|resurrect\w*|restore[sd]? (?:your|you|life|health)|remove(?:s)? (?:curses?|poison))\b/i;
  for (const r of rooms) {
    const title = r.short || r.name;
    const lines = transcript(r.id).filter(e => STOCK_CMD.test(e.cmd.trim()) || /^(?:exa|examine|look at)\s+(?:the\s+)?(?:displays?|cases?|counters?|shelves|shelf|racks?|tables?|cabinets?|wares)\b/i.test(e.cmd.trim())).flatMap(e => e.reply.split('\n')).filter(l => PRICED.test(l));
    const pointing = POINTING.test(title);
    // gems
    if ((/\b(?:gem|gems|jewel\w*|jeweller|jeweler)\b/i.test(title) && !pointing) || lines.filter(l => GEM.test(l)).length >= 2) out.gems.add(r.id);
    // post
    if (/\bpost ?office\b/i.test(title) && !pointing && !/^(?:on|in|at|along|by)\s/i.test(title)) out.post.add(r.id);
    // herbs
    if ((/\b(?:herbalist|herb ?shop|herbs?)\b/i.test(title) && !/\babandoned|ruined|old\b/i.test(title) && !pointing) || lines.filter(l => /\bherbs?\b/i.test(l)).length >= 2) out.herbs.add(r.id); // (a menu's berries and mushrooms are food, not herbs)
    // magic
    const shopish = /\b(?:shop|store|emporium|alchemist\w*|apothecar\w*|potion\w*)\b/i.test(title);
    if ((/\b(?:magic|enchant\w*|alchem\w*|potion\w*|apothecar\w*|arcane|wizard'?s? (?:shop|store))\b/i.test(title) && shopish && !pointing && !/\blamps?\b/i.test(title)) || lines.filter(l => MAGICWARE.test(l)).length >= 2) out.magic.add(r.id);
    // healers: a healer by name, or a temple/church whose text offers healing
    const holy = /\b(?:healer|temple|church|chapel|shrine|infirmary|hospital|sanctuary|monastery)\b/i.test(title) && !pointing;
    if (holy) {
      const text = [r.desc, r.summary ?? '', ...(r.findings ?? []).map(f => f.description), ...transcript(r.id).map(e => e.reply)].join('\n');
      if (/\bhealer\b/i.test(title) || (HEAL.test(text) && /\b(?:for|fee|cost|price|pay|coins?|copper|silver|gold|platinum|donation|<\w+)\b/i.test(text))) out.healers.add(r.id);
    }
  }
  return out;
}

/** Drinks on a menu or price list. */
const SELLS_DRINK = /\b(?:beers?|ales?|wines?|meads?|whiske?y|brandy|ciders?|rum|grog|spirits|lagers?|liquors?|cognac|vodka|gin|sherry|tea|coffee|juice|milk|brews?|pints? of|mugs? of|glass(?:es)? of|flagons? of|tankards? of|shots? of)\b/i;
/** Where drinks are sold, by name: a pub, an inn, a tavern, a bar. */
const DRINK_PLACE = /\b(?:inn|pub|tavern|bar|alehouse|taproom|saloon|brewery|winery|tea ?house|caf[eé]|coffee ?house|mead ?hall|beer ?hall|wine ?shop)\b/i;

/**
 * Rooms where drinks can be bought: their saved menu or price list ("read menu", "list") shows drinks,
 * or (for a pub, inn, tavern or bar by name) their write-up says drinks are served or sold.
 */
export function drinkPlaces(rooms: Iterable<{ id: string; name: string; short?: string; summary?: string; findings?: { item: string; description: string }[] }>,
  transcript: (id: string) => { cmd: string; reply: string }[]): Set<string> {
  const out = new Set<string>();
  for (const r of rooms) {
    const title = r.short || r.name;
    if (/\b(?:of here|(?:is|lies) (?:to the )?(?:north|south|east|west))\b/i.test(title)) continue; // (a street pointing at a pub)
    const menu = transcript(r.id).filter(e => STOCK_CMD.test(e.cmd.trim()) && e.reply.length > 30).map(e => e.reply).join('\n');
    // a price on the same line as a drink: "Ale ...... 12 cc", "a pint of stout  3 silver"
    if (menu && menu.split('\n').some(l => SELLS_DRINK.test(l) && /\d|\b(?:copper|silver|gold|platinum|cc|sc|gc|pc)\b/i.test(l))) { out.add(r.id); continue; }
    if (!DRINK_PLACE.test(title)) continue;
    const written = [r.summary ?? '', ...(r.findings ?? []).filter(f => /menu|price|sign|list|bar|drink/i.test(f.item)).map(f => f.description)].join('\n');
    if (SELLS_DRINK.test(written) && /\b(?:menu|price|sells?|serves?|served|for sale|buy|order|drinks?)\b/i.test(written)) out.add(r.id);
  }
  return out;
}

/**
 * What the map already knows about shops: a shop whose stock list, sign or write-up is saved has been
 * checked, and either sells light (lamps, oil) or doesn't. A checked shop never needs a visit to find out.
 */
export function shopKnowledge(rooms: Iterable<{ id: string; name: string; short?: string; summary?: string; findings?: { item: string; description: string }[] }>,
  transcript: (id: string) => { cmd: string; reply: string }[]): ShopKnowledge[] {
  const out: ShopKnowledge[] = [];
  for (const r of rooms) {
    const title = r.short || r.name;
    // (not a street that only points at a shop: "a shop is north of here", "South is a general store")
    if (!SHOP_NAME.test(title) || /\b(?:of here|(?:is|lies) (?:to the )?(?:north|south|east|west)|(?:north|south|east|west) is)\b/i.test(title)) continue;
    const stock = transcript(r.id).filter(e => STOCK_CMD.test(e.cmd.trim()) && e.reply.length > 40).map(e => e.reply);
    const written = [r.summary ?? '', ...(r.findings ?? []).map(f => `${f.item}: ${f.description}`)].join('\n');
    const checked = stock.length > 0 || /\b(?:list|stock|sells?|for sale|prices?)\b/i.test(written);
    const listed = stock.join('\n');
    let text = listed, m = SELLS_LIGHT.exec(listed);
    if (!m) { text = written; m = SELLS_LIGHT_WRITTEN.exec(written); }
    out.push({ roomId: r.id, title, checked, light: !!m, evidence: m ? text.slice(Math.max(0, m.index - 60), m.index + 80).replace(/\s+/g, ' ').trim() : undefined });
  }
  return out;
}

/** Shops whose saved stock shows a backpack (or rucksack, knapsack, haversack, dufflebag). */
export function packPlaces(rooms: Iterable<{ id: string; name: string; short?: string; summary?: string; findings?: { item: string; description: string }[] }>,
  transcript: (id: string) => { cmd: string; reply: string }[]): FoodPlace[] {
  const out: FoodPlace[] = [];
  for (const r of rooms) {
    const title = r.short || r.name;
    if (!SHOP_NAME.test(title) || /\b(?:of here|(?:is|lies) (?:to the )?(?:north|south|east|west))\b/i.test(title)) continue;
    const stock = transcript(r.id).filter(e => STOCK_CMD.test(e.cmd.trim()) && e.reply.length > 40).map(e => e.reply).join('\n') || (r.summary ?? '');
    const m = PACK.exec(stock);
    if (m) out.push({ roomId: r.id, title, evidence: stock.slice(Math.max(0, m.index - 60), m.index + 80).replace(/\s+/g, ' ').trim() });
  }
  return out;
}

/** Places to bank coins: a bank, or a branch of the Gnomes of Genesis deposit. */
export function bankPlaces(rooms: Iterable<{ id: string; name: string; short?: string; desc: string; summary?: string; findings?: { item: string; description: string }[] }>): { roomId: string; title: string }[] {
  // a room titled as a bank (not a street pointing at one), or with a Gnomes of Genesis deposit in it
  const DEPOSIT_HERE = /\bbranch of the Gnomes of Genesis deposit here\b|\b(?:a|the) (?:gnome )?money deposit offers\b|\bGnomes of Genesis deposit\b[^.]*\bhere\b/i;
  const out: { roomId: string; title: string }[] = [];
  for (const r of rooms) {
    const title = r.short || r.name;
    const titled = /\bbank\b/i.test(title) && !/\b(?:of here|(?:is|lies) (?:to the )?(?:north|south|east|west)|(?:north|south|east|west) is)\b|\briver ?bank\b|\bbank (?:of|by) (?:a |the )?(?:river|stream|lake|[A-Z][\w-]* River|Anduin)\b|\b(?:muddy|sandy|grassy|steep|river|far|near|east|west|north|south)(?:ern)? bank\b|\bon the bank\b|\balong the bank\b/i.test(title);
    const deposit = DEPOSIT_HERE.test([r.desc, ...(r.findings ?? []).map(f => f.description)].join(' '));
    if (titled || deposit) out.push({ roomId: r.id, title });
  }
  return out;
}

/** Shops that buy things: any shop (general stores, traders), not a pub's menu. */
export function sellPlaces(rooms: Iterable<{ id: string; name: string; short?: string; summary?: string }>): { roomId: string; title: string }[] {
  const out: { roomId: string; title: string }[] = [];
  for (const r of rooms) {
    const title = r.short || r.name;
    if (!SHOP_NAME.test(title) || /\b(?:of here|(?:is|lies) (?:to the )?(?:north|south|east|west))\b/i.test(title)) continue;
    // (a street named for its shops or its quarter isn't one: "On Old Circle in the west of the merchant quarter", "On
    // Green Marble road in the center of a great deal of shops", Palanthas, 2026-12-22: the sale dropped the pack there)
    if (/^(?:on|along|at|near|outside|inside|by|before|beside|in front of)\b|\b(?:quarter|district)\b|\bshops\b/i.test(title)) continue;
    // specialists buy little or nothing of what mobs carry (an enchanter, a herbalist, a jeweller, an office)
    if (/\b(?:herb|book|map|tattoo|lamp|pet|bait|ticket|scroll|spell|potion|magic|jewel|gem|flower|candle|perfume|cake|bakery|candy|sweet|tea|wine|ale)s? (?:shop|store)\b|\bbank\b|\b(?:enchant|alchem|herbal|apothec|jewell?|mage|wizard|sorcer|magic|arcane|post|real estate|shipping|warehouse|office|museum|archive|library|temple|church|guild)/i.test(title)) continue;
    out.push({ roomId: r.id, title });
  }
  return out;
}
