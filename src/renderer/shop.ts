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
// Pubs' menus ("Dried Fruit      10 coppers") are answered to "read menu", not "list", and aren't read here.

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
    const name = rawName.replace(/^(?:an?|the)\s+/i, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!name || count <= 0) return;
    const w = by.get(name);
    if (w) { w.count += count; w.cc = Math.min(w.cc, cc); w.maxCc = Math.max(w.maxCc, cc); }
    else by.set(name, { name, count, cc, maxCc: cc, ...(category ? { category } : {}) });
  };
  // a boxed table: its columns from its header row (the name, how many, its kind, the four coins); a table without
  // one read by what its cells look like
  let cols: { name: number; qty: number; cat: number; price: number } | null = null;
  let hashCol = -1;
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
      add(name.replace(/\.{2,}$/, ''), cc, qi >= 0 ? Number(cells[qi]) : 1);
      continue;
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

/** What to call a ware in "buy": its name without "pair of" (lib/shop.c finds it among the store's objects by name). */
export function buyWord(name: string): string {
  return name.replace(/^(?:a\s+)?pairs? of\s+/i, '').trim();
}

/** A price in coins, short: "6g 9s 10c". */
export function coinsShort(cc: number): string {
  cc = Math.round(cc);
  if (cc <= 0) return 'next to nothing';
  const p = Math.floor(cc / 1728), g = Math.floor((cc % 1728) / 144), s = Math.floor((cc % 144) / 12), c = cc % 12;
  return [p && `${p}p`, g && `${g}g`, s && `${s}s`, c && `${c}c`].filter(Boolean).join(' ');
}
