// What kind of thing each of a room's wares is, for the Shop panel's tabs: food, drink, lodging, weapons, armour… In order
// of how sure each is: the menu's own heading ("DRINKS:", "ROOMS:"), what the command that listed it is on record as
// listing, the Codex, the shop's own word for its kind, the ware's name, and on a menu what stands beside it (a menu
// keeps its drinks together). What nothing tells is Other. Pure: no DOM.
import { wareIs } from './places';
import { SALES, placeDef, type SaleId } from './roomfacts';
import type { ShopWare } from './shop';

export type WareKind = SaleId | 'lodging' | 'other';
export const WARE_KINDS: WareKind[] = ['food', 'drink', 'lodging', ...SALES.filter(k => k !== 'food' && k !== 'drink'), 'other'];
export const kindLabel = (k: WareKind) => (k === 'other' ? 'Other' : placeDef(k).label.replace(/^Sells /, ''));

const SECTIONS: [RegExp, WareKind][] = [
  [/\b(?:rooms?|lodgings?|beds?)\b/i, 'lodging'],
  [/\b(?:drinks?|beverages?|drafts?|draughts|ales?|beers?|wines?|spirits|liquors?)\b/i, 'drink'],
  [/\b(?:food|meals?|snacks?|grub|desserts?|dishes|donuts?|cakes?|pastries|breads?|sandwiches|starters?|soups?)\b/i, 'food'],
];
/** What a menu's heading says is under it. */
export const sectionKind = (heading: string): WareKind | undefined => SECTIONS.find(([re]) => re.test(heading))?.[1];

const LODGING = /^(?:room key|key (?:for|to) (?:a|the|your) room|(?:rent )?(?:a )?(?:single |double )?room(?: for .*)?|lodgings?|key for (?:the|one|a) night|night's (?:stay|lodging)\b.*|bed for .*)$/i;
/** Drinks and gems by names too broad to flag a room by, but plain enough on a list of wares. */
const MORE_DRINK = /\b(?:water|stout|porter|nectar|moonshine|cocktail|punch|cordial|lemonade|firebreather|liqueur|schnapps|bitter|draught)\b/i;
const MORE_GEM = /\b(?:carnelians?|ambers?|lapis lazulis?|coral|bloodstones?|aventurines?|turquoises?|obsidians?)$/i;
const MORE_WEAPON = /(?:axe|claymore|main-gauche|cesti|sword)s?$/i;
/** Worn, by its last word: clothes and jewellery are armour to the game. */
const MORE_ARMOUR = /(?:plate|mail|pants|trousers|leggings|tunic|shirt|robe|cloak|shoes?|sandals|slippers|boots|skirt|hat|cap|sash|collar|girdle|bandana|loincloth|harness|kilt|filibeg|belt|armlet|rings?|earrings?|necklace|bracelet|toe-ring|stocking|gloves)$/i;
/** What holds or carries things, whatever it's for: a scabbard is no weapon, a herb jar no herb. */
const HOLDER = /\b(?:scabbard|sheath|pouch|jar|purse|wallet|sack|rucksack|backpack|pack|saddlebag|beltpack|bag|waterskin|flask|rope|crowbar|vials?)$/i;
const WEAPON_CATEGORY = /\b(?:weapons?|swords?|axes?|knives|knife|daggers?|clubs?|maces?|polearms?|spears?|halberds?|bows?|missiles?)\b/i;
const ARMOUR_CATEGORY = /\b(?:armou?rs?|helms?|helmets?|shields?|gloves?|gauntlets?|boots?|greaves?|bracers?|mail|robes?|cloaks?|arms|legs|feet|head|body)\b/i;

const isKind = (k: SaleId, name: string) => wareIs(k, name) || (k === 'weapons' && MORE_WEAPON.test(name)) || (k === 'armour' && MORE_ARMOUR.test(name)) || (k === 'drink' && MORE_DRINK.test(name)) || (k === 'gems' && MORE_GEM.test(name));
function byName(name: string, menu: boolean, served: SaleId[]): WareKind | undefined {
  // (what it is stands at the end: "apple cider" is a drink, "wine from ithilien" and "steak with ale" go by what's before)
  const main = name.replace(/\s+(?:from|with|in|on|and|by|for|decorated|of multi-\S+)\s.*$/, ''), head = main.split(/[\s-]+/).at(-1)!;
  // (nothing on a pub's menu is a weapon or armour: "buckler muffin", "large meat cleaver")
  const can = SALES.filter(k => !(menu && (k === 'weapons' || k === 'armour') && !served.includes(k)));
  const pick = (t: string) => { const ks = can.filter(k => isKind(k, t)); return ks.find(k => served.includes(k)) ?? ks[0]; };
  return pick(head) ?? pick(main) ?? pick(name);
}

/** Whether a ware is one of these herbs by its true name, one or many ("darferns", "poison ivies"). */
export function herbTest(names: Iterable<string>): (name: string) => boolean {
  const known = new Set([...names].map(n => n.toLowerCase()));
  return n => known.has(n) || known.has(n.replace(/ies$/, 'y')) || known.has(n.replace(/s$/, '')) || known.has(n.replace(/es$/, ''));
}

/** Each ware's kind. isHerb: whether it's a herb ScottMud knows by name. served: what each listing command is on record as listing; slot: the Codex's word on a ware, by its exact name. */
export function wareKinds(wares: ShopWare[], served: (list: string | undefined) => SaleId[], slot: (name: string) => 'weapon' | 'armour' | 'other' | undefined = () => undefined, isHerb: (name: string) => boolean = () => false): Map<string, WareKind> {
  // (a herbalist's stock: potatoes, tea and berries there are herbs, not a meal)
  const lists = new Map<string | undefined, ShopWare[]>();
  for (const w of wares) if (!w.menu) lists.set(w.list, [...(lists.get(w.list) ?? []), w]);
  const herbal = new Set([...lists].filter(([, ws]) => { const n = ws.filter(w => isHerb(w.name)).length; return n >= 4 && n * 3 >= ws.length; }).map(([c]) => c));
  const out = new Map<string, WareKind>(), unsure: ShopWare[] = [];
  for (const w of wares) {
    const ids = served(w.list), s = slot(w.name), c = w.category ?? '';
    const holds = HOLDER.test(w.name) && (!w.menu || ids.some(k => k === 'weapons' || k === 'armour' || k === 'equipment'));
    const k: WareKind | undefined = w.rent || LODGING.test(w.name) ? 'lodging' : (w.section && sectionKind(w.section))
      || (holds ? 'equipment' : undefined)
      || (!w.menu && herbal.has(w.list) ? 'herbs' : undefined)
      || (ids.length === 1 && ids[0] !== 'equipment' ? ids[0] : undefined)
      || (s === 'weapon' ? 'weapons' : s === 'armour' ? 'armour' : undefined)
      || (WEAPON_CATEGORY.test(c) ? 'weapons' : ARMOUR_CATEGORY.test(c) ? 'armour' : /\bgems?\b/i.test(c) ? 'gems' : undefined)
      || byName(w.name, !!w.menu, ids) || (ids.length === 1 ? ids[0] : undefined);
    if (k) out.set(w.name, k); else unsure.push(w);
  }
  for (const w of unsure) {
    // (a dish or a drink whose name doesn't say: as the one before it on the same menu, else the one after)
    const same = w.menu ? wares.filter(x => x.list === w.list && x.menu && (x === w || ['food', 'drink'].includes(out.get(x.name) ?? ''))) : [], i = same.indexOf(w);
    const by = same[i - 1] ?? same[i + 1];
    out.set(w.name, (by && out.get(by.name)) || 'other');
  }
  return out;
}
/** The tabs a room's wares make, in order, each with its wares cheapest first. */
export function wareTabs(wares: ShopWare[], kinds: Map<string, WareKind>): { kind: WareKind; wares: ShopWare[] }[] {
  return WARE_KINDS.map(kind => ({ kind, wares: wares.filter(w => (kinds.get(w.name) ?? 'other') === kind).sort((a, b) => a.cc - b.cc || a.name.localeCompare(b.name)) })).filter(t => t.wares.length);
}
