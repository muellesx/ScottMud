// A shop's "list": what it has for sale and what each costs.
//
// lib/shop.c do_list writes one line per thing in the store room (at most MAXLIST, 30, then "Truncated..."), through
// shop_hook_list_object: sprintf("%-25s", capitalize(LANG_ASHORT(ob))) and the price as text(split_values(price)), or
// "That item wouldn't cost you much." A name of 25 letters or more runs straight into its price ("A pair of copper
// leggings3 silver and 11 copper coins.", Scar's logs). Each copy is listed, each at its own price (the price follows
// the object's own worth and the shop's noise). An empty store says so (shop_hook_list_empty_store).
// Confirmed live: the line format above, in Scar's logs at Iron Delving's smithy. Domain shops that write their own
// menu ("Dried Fruit      10 coppers", pubs) don't use this format and aren't read here.

import { coinsToCc } from './equipment';

export interface ShopWare {
  /** As listed, without its article: "sharp longsword", "pair of old gloves". */
  name: string;
  /** How many copies are listed. */
  count: number;
  /** The cheapest copy's price, in copper coins (0: "wouldn't cost you much"). */
  cc: number;
  /** The dearest copy's price, when copies differ. */
  maxCc: number;
}

export interface ShopListing {
  wares: ShopWare[];
  /** More than the 30 shown: "Truncated...". */
  truncated: boolean;
  /** The shop said it has nothing for sale. */
  empty: boolean;
}

const LINE = /^\s*(?:>\s*)*([A-Z][^\n]*?)\s*((?:\d+ (?:platinum|gold|silver|copper)(?:,\s*|\s+and\s+)?)+\s*coins?|That item wouldn't cost you much)\.\s*$/;
// ("The store room is currently empty.": lib/shop.c shop_hook_list_empty_store; other shops' own words, roughly)
const EMPTY = /\bstore(?: room)? is (?:currently )?empty\b|\b(?:shop|stock) is (?:empty|bare)\b|\bnothing (?:for sale|in stock|to sell)\b/i;

/** The wares in a reply to "list", copies of one thing counted together, in the order the shop listed them. */
export function parseShopList(text: string): ShopListing {
  const by = new Map<string, ShopWare>();
  let truncated = false;
  for (const raw of text.split('\n')) {
    if (/^\s*(?:>\s*)*Truncated\.\.\./.test(raw)) { truncated = true; continue; }
    const m = LINE.exec(raw);
    if (!m) continue;
    const name = m[1].replace(/^(?:an?|the)\s+/i, '').trim();
    if (!name) continue;
    const cc = /^That item/.test(m[2]) ? 0 : coinsToCc(m[2]) ?? 0;
    const key = name.toLowerCase();
    const w = by.get(key);
    if (w) { w.count++; w.cc = Math.min(w.cc, cc); w.maxCc = Math.max(w.maxCc, cc); }
    else by.set(key, { name: key, count: 1, cc, maxCc: cc });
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
