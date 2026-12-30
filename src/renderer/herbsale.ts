// What a herbalist said to "sell <herb>": whether it was bought, how many of it, and for how much. The words are each
// shop's own (domain code, not in the mudlib), as Scar's logs have them:
//  - "You got 16 gold and 8 silver coins." "You sold four bits of strange moss." (lib/shop.c's own);
//  - "The wizened elderly female hobbit places three snow-white mushrooms in a pouch." "… hands you five silver and a
//    copper coins and completes the transaction." (Michel Delving, 2026-12-30: never a "You sold").

import { parseCoins, worth } from './finances';
import { wordsToNumber } from './loot';

export interface HerbSale {
  sold: boolean;
  /** How many were bought, when it was said in numbers ("many" isn't). */
  count?: number;
  /** All he had of it went: nothing is left to put back. */
  all: boolean;
  /** What was paid, in copper, when every coin was counted. */
  cc?: number;
}

const WHAT = /\bYou sold ([^\n]+?)\.?\s*$|\bplaces ([^\n]+?) in(?:to)? (?:an?|the|his|her|its) [\w' -]+?\.?\s*$/gim;
const PAID = /\b(?:You got|(?:gives|hands) you) ([^\n]+?\bcoins?)\b/gi;

export function readHerbSale(reply: string, had: number): HerbSale {
  // (a long line may be wrapped: joined, unless the next begins a sentence of its own)
  const flat = reply.replace(/\s*\n(?!\s*(?:>\s*)*(?:You|The|An?|He|She|It)\s)\s*/g, ' ');
  const names = [...flat.matchAll(WHAT)].map(m => m[1] ?? m[2]); // (one a line when sold one at a time)
  const paid = [...flat.matchAll(PAID)].map(m => parseCoins(m[1])).filter(p => !!p);
  const sold = !!names.length || !!paid.length || /\bgives you\b/i.test(flat);
  const counts = names.map(n => (/^an?\b/i.test(n) ? 1 : wordsToNumber(n.split(' ')[0])));
  const count = counts.length && counts.every(n => n > 0) ? counts.reduce((a, b) => a + b, 0) : undefined;
  const all = !!names.length && (count !== undefined ? count >= had : /^many\b/i.test(names[0]));
  const cc = paid.length && paid.every(p => !p!.vague.length) ? paid.reduce((t, p) => t + worth(p!.coins), 0) : undefined;
  return { sold, all, ...(count !== undefined ? { count } : {}), ...(cc ? { cc } : {}) };
}
