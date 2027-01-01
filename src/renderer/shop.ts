// A shop's "list": what it has for sale and what each costs.
//
// lib/shop.c do_list writes one line per thing in the store room (at most MAXLIST, 30, then "Truncated..."), through
// shop_hook_list_object: sprintf("%-25s", capitalize(LANG_ASHORT(ob))) and the price as text(split_values(price)), or
// "That item wouldn't cost you much." A name of 25 letters or more runs straight into its price ("A pair of copper
// leggings3 silver and 11 copper coins."). Each copy is listed, each at its own price (the price follows the object's
// own worth and the shop's noise). An empty store says so (shop_hook_list_empty_store).
//
// Most shops Scar has listed write their own (domain code, not in the mudlib), all seen in his transcripts:
//  - a boxed table: "| keen battle axe   | Axe      |    1 |  1  1 11 10 |" under "| Name | Category | Qty. |  P  G  S  C |"
//    (Green Oaks and most others), or "|   1 | blue topaz   |  0  7  2  4 |" under "| Qty | Gem Name | P G S C |";
//  - a line a copy with the price in short coins: "A heavy flanged mace          2 pc  6 gc  1 sc  2 cc";
//  - a gem's stock: "Spinels         (in stock:    2 ) -  1 pc  1 gc  3 sc 10 cc";
//  - "squashy tomato, 3 cc." (a market stall);
//  - a herbalist's "499 nightshades for 80 coppers each.", a food seller's "Round of Cheese  210 coppers";
//  - tables without a coin header: "| 95  | adildra   |   0 pc |   0 gc |   2 sc |   2 cc |" (Ariel's herbs, the first
//    number its stock), "| 1 | A heavy leather backpack (open)......| 0 P  5 G 11 S  4 C|" (the first number a "#").
//  - two wares a line under " Qty   Herb Name          PC GC SC CC | Qty    Herb Name          PC GC SC CC" (the
//    herbalist by Michel Delving, who answers only "list herbs": "list" gets "List what? <list chapters> perhaps?").
// Pubs, bakeries, tack shops and the like put theirs on a menu, pricelist or sign instead ("read menu"): parseMenu.
// parseListing reads either, going by the command it answers.

import { coinsToCc } from './equipment';

export interface ShopWare {
  /** As listed, without its article or a state in brackets: "sharp longsword", "pair of old gloves". */
  name: string;
  /** How many copies are listed. */
  count: number;
  /** The cheapest copy's price, in copper coins (0: "wouldn't cost you much"). */
  cc: number;
  /** The dearest copy's price, when copies differ. */
  maxCc: number;
  /** The shop's own word for its kind, where its table has one ("Axe", "Helmet", "General"). */
  category?: string;
  /** Off a menu, pricelist or sign: as many as he likes, one price, and no "list <it>" or "show <it>" to ask about it. */
  menu?: boolean;
  /** The menu's heading it stands under ("DRINKS"). */
  section?: string;
  /** A room for the night: the command that rents it, where it's known. */
  rent?: string;
  /** Its price isn't known (a room only offered in words). */
  unpriced?: boolean;
  /** The command whose reply listed it, where a room has several lists. */
  list?: string;
}

export interface ShopListing {
  wares: ShopWare[];
  /** More than the 30 shown: "Truncated...". */
  truncated: boolean;
  /** The shop said it has nothing for sale. */
  empty: boolean;
}

const COINS = '(?:\\d+ (?:platinum|gold|silver|copper)(?:,\\s*|\\s+and\\s+)?)+\\s*coins?';
const SHORT = '(?:\\d+\\s*[pgsc]c\\b\\s*)+';
/** lib/shop.c's own line. */
const LINE = new RegExp(`^([A-Z][^\\n|]*?)\\s*(${COINS}|That item wouldn't cost you much)\\.\\s*$`);
/** A copy a line, its price in short coins after a gap. */
const SHORT_LINE = new RegExp(`^([A-Za-z][^|\\n]*?\\S)\\s{2,}(${SHORT})\\s*$`);
/** A gem's stock: its name, how many, its price. */
const STOCK_LINE = new RegExp(`^([A-Za-z][^(\\n]*?)\\s*\\(in stock:\\s*(\\d+)\\s*\\)\\s*-\\s*(${SHORT})\\s*$`, 'i');
/** "499 nightshades for 80 coppers each." */
const EACH_LINE = /^(\d+)\s+(.+?)\s+for\s+(\d+)\s+coppers?\s+each\.?\s*$/i;
/** "Round of Cheese  210 coppers" */
const COPPERS_LINE = /^([A-Za-z][^|\n]*?\S)\s{2,}-?\s*(\d+)\s+coppers?\s*$/i;
/** "squashy tomato, 3 cc." */
const COMMA_LINE = new RegExp(`^([A-Za-z][^,|\\n]*?),\\s*(${SHORT})\\.?\\s*$`);
// ("The store room is currently empty.": lib/shop.c shop_hook_list_empty_store; other shops' own words, roughly)
const EMPTY = /\bstore(?: room)? is (?:currently )?empty\b|\b(?:shop|stock) is (?:empty|bare)\b|\bnothing (?:for sale|in stock|to sell)\b/i;

/** The wares in a reply to "list", copies of one thing counted together, in the order the shop listed them. */
export function parseShopList(text: string): ShopListing {
  const by = new Map<string, ShopWare>();
  let truncated = false;
  const add = (rawName: string, cc: number, count = 1, category?: string) => {
    const name = rawName.replace(/\s*\.{2,}\s*:?\s*$/, '').replace(/^(?:an?|the)\s+/i, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!name || count <= 0) return;
    const w = by.get(name);
    if (w) { w.count += count; w.cc = Math.min(w.cc, cc); w.maxCc = Math.max(w.maxCc, cc); }
    else by.set(name, { name, count, cc, maxCc: cc, ...(category ? { category } : {}) });
  };
  // a boxed table: its columns from its header row (the name, how many, its kind, the four coins); a table without
  // one read by what its cells look like
  let cols: { name: number; qty: number; cat: number; price: number } | null = null;
  let hashCol = -1, paired = false;
  const coinCell = /^(\d+)\s*([pgsc])c$/i, fourCell = /^(\d+)\s*P\s+(\d+)\s*G\s+(\d+)\s*S\s+(\d+)\s*C$/i;
  const V: Record<string, number> = { p: 1728, g: 144, s: 12, c: 1 };
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^\s*(?:>\s*)+/, '').trimEnd();
    if (/^\s*Truncated\.\.\./.test(line)) { truncated = true; continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = line.trim().slice(1, -1).split('|').map(c => c.trim());
      const price = cells.findIndex(c => /^P\s+G\s+S\s+C$/i.test(c));
      if (price >= 0) { cols = { name: cells.findIndex(c => /\bname\b/i.test(c)), qty: cells.findIndex(c => /^qty\.?$/i.test(c)), cat: cells.findIndex(c => /^category$/i.test(c)), price }; continue; }
      if (cells.includes('#')) { hashCol = cells.indexOf('#'); continue; }
      if (cols && cols.name >= 0) {
        const nums = (cells[cols.price] ?? '').split(/\s+/).map(Number);
        if (nums.length !== 4 || nums.some(n => !Number.isFinite(n))) continue;
        const [p, g, s2, c] = nums;
        add(cells[cols.name] ?? '', p * 1728 + g * 144 + s2 * 12 + c, cols.qty >= 0 ? Number(cells[cols.qty]) || 1 : 1, cols.cat >= 0 ? cells[cols.cat] || undefined : undefined);
        continue;
      }
      let cc = 0, priced = false;
      for (const c of cells) { const m = coinCell.exec(c); if (m) { cc += Number(m[1]) * V[m[2].toLowerCase()]; priced = true; } }
      if (!priced) { const f = cells.map(c => fourCell.exec(c)).find(Boolean); if (f) { cc = Number(f[1]) * 1728 + Number(f[2]) * 144 + Number(f[3]) * 12 + Number(f[4]); priced = true; } }
      const name = cells.find(c => /[a-z]{2}/i.test(c) && !coinCell.test(c) && !fourCell.test(c));
      if (!priced || !name) continue;
      const qi = cells.findIndex((c, i) => i !== hashCol && /^\d+$/.test(c));
      add(name.replace(/\s*\.{2,}:?$/, ''), cc, qi >= 0 ? Number(cells[qi]) : 1);
      continue;
    }
    if (/^\s*Qty\s+.*\bName\s+PC\s+GC\s+SC\s+CC\b/i.test(line)) { paired = true; continue; }
    if (paired) {
      const half = line.split('|').map(h => /^\s*(\d+)\s+([a-z].*?)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/i.exec(h));
      if (half[0]) { for (const h of half) if (h) add(h[2], Number(h[3]) * V.p + Number(h[4]) * V.g + Number(h[5]) * V.s + Number(h[6]), Number(h[1])); continue; }
    }
    let m = LINE.exec(line.trim());
    if (m) { add(m[1], /^That item/.test(m[2]) ? 0 : coinsToCc(m[2]) ?? 0); continue; }
    m = STOCK_LINE.exec(line.trim());
    if (m) { add(m[1], coinsToCc(m[3]) ?? 0, Number(m[2])); continue; }
    m = SHORT_LINE.exec(line.trim());
    if (m) { add(m[1], coinsToCc(m[2]) ?? 0); continue; }
    m = EACH_LINE.exec(line.trim());
    if (m) { add(m[2], Number(m[3]), Number(m[1])); continue; }
    m = COPPERS_LINE.exec(line.trim());
    if (m) { add(m[1], Number(m[2])); continue; }
    m = COMMA_LINE.exec(line.trim());
    if (m) { add(m[1], coinsToCc(m[2]) ?? 0); continue; }
  }
  return { wares: [...by.values()], truncated, empty: !by.size && EMPTY.test(text) };
}

const COIN = '(?:platinum|plat|gold|silver|coppers?|[pgsc]c|[pgsc])\\b(?:\\s*coins?\\b)?';
/** A line's price at its end: "12 cc", "1g  6 sc", "1 silver and 3 copper coins", "13 /  7 cc" (a price a size), "20 cc's", "5 cc each". */
const MENU_PRICE = new RegExp(`^(.*?)((?:\\d+\\s*/\\s*)*\\d+\\s*${COIN}(?:\\s*(?:,|and)?\\s*\\d+\\s*${COIN})*)(?:'s)?(?:\\s+each)?[.!]?(?:\\s*<(?:buy|order)\\s[^>]*>)?$`, 'i');
const COIN_CC: Record<string, number> = { p: 1728, g: 144, s: 12, c: 1 };

/**
 * The wares on a menu, pricelist or sign, a line each with the price at the end: "Ale ....... 12 cc", "| Red Wine. . . 24 cc |",
 * "4. 'A shot of whiskey' ...  175 cc", "Beer    - 70 cc", "Oats, by the bag:   2 gold", "| Rack of Lamb |  13 sc ||". The
 * name and the price stand apart (dots, a dash, a colon, a rule or a gap), so a price in a sentence isn't a ware.
 */
export function parseMenu(text: string): ShopListing {
  const by = new Map<string, ShopWare>();
  let last = '', section: string | undefined;
  for (const raw of text.split('\n')) {
    // (the box around it: rules, stars and corners at either side)
    const line = raw.replace(/^[\s>|*+]+/, '').replace(/[\s|*+\\]+$/, ''), before = last;
    last = line;
    const m = MENU_PRICE.exec(line);
    { const h = /^[^A-Za-z]*([A-Z][A-Za-z '&-]{2,28}?)\s*(:?)[\s.=_-]*$/.exec(line); if (h && !m && (h[2] || /^[A-Z '&-]+$/.test(h[1]))) section = h[1].trim(); }
    if (!m) continue;
    const bullet = /^-\s+/.test(line);
    let name = m[1].replace(/^(?:-+\s+|\d+[.)]\s*)/, '').replace(/^[A-Z][A-Za-z ]*:\s+(?=\S)/, '');
    const cut = /[\s.:|-]*$/.exec(name)![0];
    name = name.slice(0, name.length - cut.length);
    if (!(bullet ? cut.length : /[.:|-]|\s{2}/.test(cut))) continue;
    name = name.replace(/\s*\([^)]*\)\s*$/, '').replace(/^['"‘“]+|['"’”]+$/g, '');
    if (/^[^a-z]*(?:bottle|glass|mug|bowl|plate|bag|basket)\b.*\bof$/i.test(before.split(/\s+/).slice(1).join(' '))) name = `${before} ${name}`; // ("Small bottle of", the rest on the next line)
    name = name.replace(/^(?:an?|the)\s+/i, '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!/^[a-z]/.test(name) || name.length > 50 || /[<>!?:;|]|\.\s|\b(?:costs?|prices?|fees?|you|your)\b/.test(name)) continue;
    const each = /^((?:\d+\s*\/\s*)+)(\d+)\s*([pgsc])/i.exec(m[2]);
    const prices = each ? [...each[1].split('/').filter(x => x.trim()), each[2]].map(n => Number(n) * COIN_CC[each[3].toLowerCase()])
      : [[...m[2].matchAll(/(\d+)\s*([pgsc])/gi)].reduce((a, c) => a + Number(c[1]) * COIN_CC[c[2].toLowerCase()], 0)];
    const lo = Math.min(...prices), hi = Math.max(...prices), had = by.get(name);
    if (had) { had.cc = Math.min(had.cc, lo); had.maxCc = Math.max(had.maxCc, hi); } else by.set(name, { name, count: 1, cc: lo, maxCc: hi, menu: true, ...(section ? { section } : {}) });
  }
  return { wares: [...by.values()], truncated: false, empty: false };
}

/** What a listing command's reply has for sale: a stock list for "list", a menu for anything read; the other when that finds nothing. */
export function parseListing(cmd: string, text: string): ShopListing {
  const stock = /^(?:list|browse)\b/i.test(cmd.trim()), first = stock ? parseShopList(text) : parseMenu(text);
  if (first.wares.length || first.empty) return first;
  const other = stock ? parseMenu(text) : parseShopList(text);
  return other.wares.length || other.empty ? other : first;
}

/** Several lists of one room as one, each ware under the first list that has it. */
export function joinListings(lists: { cmd: string; text: string }[]): ShopListing {
  const wares = new Map<string, ShopWare>();
  let truncated = false, empty = false;
  for (const { cmd, text } of lists) {
    const l = parseListing(cmd, text);
    truncated ||= l.truncated; empty ||= l.empty;
    for (const w of l.wares) if (!wares.has(w.name)) wares.set(w.name, { ...w, list: cmd });
  }
  return { wares: [...wares.values()], truncated, empty: empty && !wares.size };
}

/**
 * What to call something off a menu, likeliest first: its whole name, its noun when nothing else there shares it ("ale" of
 * "pint of ale", "beer" of "nice cold beer", "wine" of "wine from ithilien"), and what it comes in ("bale" of "bale of hay").
 * A word the keeper doesn't know costs nothing, so they're tried in turn.
 */
export function menuWords(name: string, all: string[]): string[] {
  const alone = (w: string) => !all.some(o => o !== name && o.split(/[\s-]+/).includes(w));
  const main = name.replace(/\s+(?:from|with|in|on|and|by|for)\s.*$/, ''), parts = main.split(/\s+of\s+/);
  const nouns = [...parts].reverse().map(p => p.split(/\s+/).at(-1)!).filter(w => w.length > 2 && alone(w));
  return [...new Set([name, main, ...(parts.length > 1 ? [parts.at(-1)!] : []), ...nouns])].filter(w => w === name || all.every(o => o !== w));
}

/** A price in coins, short: "6g 9s 10c". */
export function coinsShort(cc: number): string {
  cc = Math.round(cc);
  if (cc <= 0) return 'next to nothing';
  const p = Math.floor(cc / 1728), g = Math.floor((cc % 1728) / 144), s = Math.floor((cc % 144) / 12), c = cc % 12;
  return [p && `${p}p`, g && `${g}g`, s && `${s}s`, c && `${c}c`].filter(Boolean).join(' ');
}

// ---- several at once
/** How many a Buy 10 asks for, until a shop says it's too many. */
export const BULK = 10;
const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
// "You cannot buy more than 6 items at a time!" (the Silver Swan), "You can't buy more than 20 at a time.", "… can only fix a
// maximum of 10 items at a time." (a marble inn), "You cannot buy more than 20 meals or drinks at a time." (lib/pub.c)
const TOO_MANY = /\b(?:(?:can't|cannot|can not|may not) (?:buy|order|purchase) more than|(?:only|at) [\w ]{0,30}?(?:maximum of|most)) (\w+)\b[^.!]{0,40}?\bat (?:a time|once)\b/i;
/** The most a shop sells in one go, by its own words in a reply: null where it doesn't say. */
export function saidLimit(reply: string): number | null {
  const m = TOO_MANY.exec(reply.replace(/\s+/g, ' '))?.[1].toLowerCase();
  if (!m) return null;
  const n = /^\d+$/.test(m) ? Number(m) : NUMBERS.indexOf(m);
  return n > 0 ? n : null;
}
/** The same, by the last thing it said of it: refusing an order, or on its menu or sign. */
export function shopLimit(replies: readonly { cmd: string; reply: string }[]): number | null {
  for (let i = replies.length - 1; i >= 0; i--) {
    if (!/^(?:\[claude\]\s*)?(?:buy|order|list|read|exa|examine)\b/i.test(replies[i].cmd.trim())) continue;
    const n = saidLimit(replies[i].reply);
    if (n) return n;
  }
  return null;
}
/** How many to ask for: what the player set for the shop, else ten, and never more than it says it sells. */
export const bulkOf = (set: number | undefined, limit: number | null) => Math.max(1, Math.min(set ?? BULK, limit ?? Infinity));
