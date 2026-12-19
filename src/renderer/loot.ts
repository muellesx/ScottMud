// What mobs are worth: the loot each corpse gave, and (since the game never says what one item sells
// for) the bank's exact word on what a stretch of grinding earned. "You deposited one hundred seventy-
// five silver and three hundred ninety-seven copper coins." is everything sold since the last deposit,
// plus the coins looted. That sum is shared among the corpses looted since then, by what each gave
// (coins as counted, items by their worth where the Codex knows it, else alike), and each mob's share
// goes on its Codex entry: an average per corpse that sharpens with every shop run.

export interface LootDrop { npcId?: string; desc: string; items: string[]; coinsCc: number; at: string }

const SMALL: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** "one hundred seventy-five" -> 175; "a" -> 1; "57" -> 57. NaN when it isn't a number. */
export function wordsToNumber(text: string): number {
  const t = text.trim().toLowerCase();
  if (/^\d+$/.test(t)) return Number(t);
  let total = 0, cur = 0, any = false;
  for (const w of t.split(/[\s-]+/)) {
    if (w === 'and') continue;
    if (w in SMALL) { cur += SMALL[w]; any = true; }
    else if (w in TENS) { cur += TENS[w]; any = true; }
    else if (w === 'hundred') { cur = (cur || 1) * 100; any = true; }
    else if (w === 'thousand') { total += (cur || 1) * 1000; cur = 0; any = true; }
    else return NaN;
  }
  return any ? total + cur : NaN;
}

const COIN: Record<string, number> = { copper: 1, silver: 12, gold: 144, platinum: 1728 };

/** "a platinum, ten gold, eighty-nine silver and four hundred eleven copper coins" -> copper coins. */
export function coinWords(text: string): number {
  let cc = 0;
  for (const part of text.replace(/\bcoins?\b/gi, '').split(/,\s*|\s+and\s+/)) {
    const m = /^(.+?)\s+(copper|silver|gold|platinum)\s*$/i.exec(part.trim());
    if (!m) continue;
    const n = wordsToNumber(m[1]);
    if (!Number.isNaN(n)) cc += n * COIN[m[2].toLowerCase()];
  }
  return cc;
}

/** "You get a broken old dagger and four copper coins from the corpse of a meager male kobold." */
export const LOOTED = /^You (?:get|take) (.+?) from the corpse of (?:an? |the )?(.+?)\.?$/i;
/** The bank: "The gnome says: You deposited one hundred seventy-five silver and … copper coins." */
export const DEPOSITED = /\bYou deposited (.+?) coins?\.?$/i;

/** A corpse's loot: the items (one entry each, "two old daggers" counted twice) and the coins. */
export function parseLoot(what: string): { items: string[]; coinsCc: number } {
  const items: string[] = [];
  let coinsCc = 0;
  for (const part of what.split(/,\s*|\s+and\s+/).map(x => x.trim()).filter(Boolean)) {
    const c = /^(.+?)\s+(copper|silver|gold|platinum)\s+coins?$/i.exec(part);
    if (c) { const n = wordsToNumber(c[1]); if (!Number.isNaN(n)) coinsCc += n * COIN[c[2].toLowerCase()]; continue; }
    const m = /^(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(.+)$/i.exec(part);
    const n = m ? wordsToNumber(m[1]) || 1 : 1;
    const name = (m ? m[2] : part).toLowerCase().replace(/\s*\(.*\)$/, '');
    for (let i = 0; i < Math.min(n, 20); i++) items.push(n > 1 ? name.replace(/(?<=\w)s\b(?=(?: of |$))/, '') : name);
  }
  return { items, coinsCc };
}

/**
 * Share a deposit among the corpses looted since the last one: by what each gave (its coins, plus its
 * items' worth from `worth`, or a like amount each when unknown). Returns each drop's share in copper.
 */
export function shareDeposit(drops: LootDrop[], depositCc: number, worth: (item: string) => number | undefined): number[] {
  if (!drops.length || depositCc <= 0) return drops.map(() => 0);
  const known = drops.flatMap(d => d.items.map(worth)).filter((x): x is number => x !== undefined && x > 0);
  const typical = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 12; // an item of unknown worth counts as a typical one
  const weights = drops.map(d => d.coinsCc + d.items.reduce((a, i) => a + (worth(i) ?? typical), 0));
  const sum = weights.reduce((a, b) => a + b, 0);
  return sum ? weights.map(w => (depositCc * w) / sum) : drops.map(() => depositCc / drops.length);
}
