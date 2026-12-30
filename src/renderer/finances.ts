// Scar's money: what's in the bank (the Gnomes of Genesis say it exactly, after every deposit and on
// "account") and what he carries, which the game only half says: the inventory's "Value" line counts each
// kind of coin up to eleven and then says "many". So what he carries is followed from line to line
// (paid, sold, looted, handed over at the bank, given) from the last moment it was known, each kind of coin
// marked exact or not, and the inventory puts it right where it can: a number it gives is exact; "many"
// with a count under twelve means at least twelve. A "deposit coins" (all of them) leaves none.

import { wordsToNumber } from './loot';
import { skillCost, skillFactor } from './mechanics';
import { skillLevel } from './equipment';
import { oneOf } from './supplies';

export const DENOMS = ['platinum', 'gold', 'silver', 'copper'] as const;
export type Denom = (typeof DENOMS)[number];
export type Coins = Record<Denom, number>;
export const VALUE: Coins = { platinum: 1728, gold: 144, silver: 12, copper: 1 };

export interface FinanceData {
  version: 1;
  /** In the bank (the gnomes' word), and when it was said. */
  bank?: { coins: Coins; at: string; room?: string };
  /** What he carries: each kind's count, and whether it's exact (else at least that many, or about). */
  held: { coins: Coins; exact: Record<Denom, boolean>; at?: string };
  /** The gems he carries, by name (the inventory's Value line names them, with the coins). */
  gems?: Record<string, number>;
  /** Coins that aren't money (a sybarun coin, arena coins): by name, as many as he carries. */
  tokens?: Record<string, number>;
  /** Gems in the gnomes' care. Each bank keeps its own (secure/gog_accounts.c): by the bank's room, then gem. */
  bankGems?: Record<string, Record<string, number>>;
  bankGemsAt?: string;
  /** What a gem is worth, in copper: what a shop paid for one (sold), else Scar's own appraisal (appraised). */
  gemValue?: Record<string, { cc: number; how: 'sold' | 'appraised'; at: string }>;
  /** The gnomes' last words about gems, kept as said (their listing's form isn't known yet). */
  gemStatement?: string[];
}

const zero = (): Coins => ({ platinum: 0, gold: 0, silver: 0, copper: 0 });
const allExact = (v: boolean): Record<Denom, boolean> => ({ platinum: v, gold: v, silver: v, copper: v });
export const worth = (c: Coins) => DENOMS.reduce((a, d) => a + c[d] * VALUE[d], 0);

/** "a platinum, eleven gold, four silver and a copper coins" / "319 silver and 653 copper coins" / "many copper coins". */
export function parseCoins(text: string): { coins: Coins; vague: Denom[] } | null {
  const coins = zero(), vague: Denom[] = [];
  let any = false;
  for (const part of text.replace(/\bcoins?\b/gi, '').replace(/[.!]\s*$/, '').split(/,\s*|\s+and\s+/)) {
    const m = /^(.+?)\s+(platinum|gold|silver|copper)\s*$/i.exec(part.trim());
    if (!m) continue;
    const d = m[2].toLowerCase() as Denom;
    const n = wordsToNumber(m[1]);
    if (Number.isNaN(n)) { vague.push(d); any = true; continue; } // "many", "a huge heap of"
    coins[d] += n; any = true;
  }
  return any ? { coins, vague } : null;
}

/** Coins as the game would put them, short: "4p 24g 26s 16c". */
export function coinsShort(c: Coins, exact?: Record<Denom, boolean>): string {
  const parts = DENOMS.filter(d => c[d] || (exact && !exact[d])).map(d => `${exact && !exact[d] ? '≥' : ''}${c[d]}${d[0]}`);
  return parts.length ? parts.join(' ') : 'none';
}

/** A worth in copper, in the largest coins: "1 platinum, 4 gold, 9 silver, 11 copper" (12 copper a silver, 12 silver a gold, 12 gold a platinum). */
export function worthWords(cc: number): string {
  const out: string[] = [];
  for (const d of DENOMS) { const n = Math.floor(cc / VALUE[d]); cc -= n * VALUE[d]; if (n) out.push(`${n} ${d}`); }
  return out.length ? out.join(', ') : 'nothing';
}

/** A worth in platinum and gold, rounded up to the gold: "13p 7g" (12 gold a platinum; any silver or copper makes one gold more). */
export function goldUp(cc: number): string {
  const g = Math.ceil(cc / VALUE.gold), p = Math.floor(g / 12), r = g % 12;
  return p ? `${p}p${r ? ` ${r}g` : ''}` : `${r}g`;
}

const TRUST = /^The gnome says: You have placed the following money in our trust:/i;
const TRUST_LINE = /^\s*(\d+)\s+(platinum|gold|silver|copper) coins?\s*$/i;
const CLOSED = /\bno longer have any coins in our trust\b/i;
const DEPOSITED = /\bYou deposited (.+? coins?)\.?$/i;
const HANDED = /^You are handed (.+? coins?)\.?$/i;
const SOLD = /^You got (.+? coins?)\.?$/i;
const PAY = /\bpay (.+? coins?)(?:\s+(?:and|to)\b|[.,]|$)/i;
const CHANGE = /\b(?:and (?:get|receive)|receive|get back) (.+? coins?)(?: in return| back)?[.,]?/i;
const GOT = /^You (?:get|take|pick up|find)\b(.+)$/i;
const GIVEN_ME = /^.+? gives you (.+)$/i;
/** A herbalist's payment: "… hands you five silver and a copper coins and completes the transaction." */
const PAID_ME = /^.+? hands you (.+? coins?)\b/i;
const GIVE = /^You (?:give|drop|put) (.+? coins?)\b/i;

export class Finances {
  data: FinanceData;
  private trust: Coins | null = null;
  private trustLines = 0;
  private depositAll = false;

  constructor(raw: unknown, private changed: () => void = () => {}, private clock: () => string = () => new Date().toISOString()) {
    const d = raw as Partial<FinanceData> | null;
    this.data = { ...(d ?? {}), version: 1, bank: d?.bank, held: d?.held ?? { coins: zero(), exact: allExact(false) } } as FinanceData;
  }

  /** A gem's worth in copper, if known. */
  gemWorth(name: string): number | undefined { return this.data.gemValue?.[name]?.cc; }
  /** All the gems: carried, and in every bank, with their worth (unknown values not counted, but named). */
  gemTotals(): { carried: number; banked: number; unknown: string[]; appraised: boolean } {
    const unknown = new Set<string>(); let appraised = false;
    const sum = (g?: Record<string, number>) => Object.entries(g ?? {}).reduce((a, [n, k]) => {
      const v = this.data.gemValue?.[n];
      if (!v) { unknown.add(n); return a; }
      if (v.how === 'appraised') appraised = true;
      return a + v.cc * k;
    }, 0);
    const carried = sum(this.data.gems);
    const banked = Object.values(this.data.bankGems ?? {}).reduce((a, g) => a + sum(g), 0);
    return { carried, banked, unknown: [...unknown], appraised };
  }
  /** Gems he carries whose worth isn't known yet (to appraise). */
  unvaluedGems(): string[] { return Object.keys(this.data.gems ?? {}).filter(n => !this.data.gemValue?.[n]); }

  /** Every kind of coin he carries known exactly. */
  get heldExact() { return DENOMS.every(d => this.data.held.exact[d]); }

  onCommand(cmd: string) {
    const c = cmd.trim();
    this.depositAll = /^deposit (?:coins|all|all coins|money)$/i.test(c);
    this.selling = /^sell\s+(.+)$/i.exec(c)?.[1].toLowerCase() ?? null;
    this.minimizing = /^minimi[sz]e\b/i.test(c);
    // "improve swords" (one level: its price from the list), "improve swords max" (several: unknown)
    const m = /^(?:improve|learn|train)\s+(.+?)(\s+max)?$/i.exec(c);
    this.training = m ? { skill: m[1].toLowerCase(), max: !!m[2] } : null;
  }
  private minimizing = false;
  private selling: string | null = null;
  private gemList: { bank: string; lines: string[] } | null = null;
  private training: { skill: string; max: boolean } | null = null;
  /** The guild's last price list ("improve"): each skill's cost for its next level. */
  private prices = new Map<string, Coins>();
  /** The level each listed price takes the skill to (its rank word: "eminent layman" 28). */
  private nextLevel = new Map<string, number>();

  private add(c: Coins, sign: 1 | -1, vague: Denom[] = []) {
    const h = this.data.held;
    for (const d of DENOMS) h.coins[d] += sign * c[d];
    // short of one kind: a bigger coin was broken for it (the change comes in the kind paid with)
    for (let i = DENOMS.length - 1; i > 0; i--) {
      const d = DENOMS[i], up = DENOMS[i - 1];
      if (h.coins[d] >= 0) continue;
      const need = Math.ceil(-h.coins[d] / (VALUE[up] / VALUE[d]));
      h.coins[up] -= need; h.coins[d] += need * (VALUE[up] / VALUE[d]);
    }
    for (const d of DENOMS) h.coins[d] = Math.max(0, h.coins[d]);
    // (an amount the game didn't count: he has some more of it, how many isn't known)
    for (const d of vague) { if (sign > 0) h.coins[d] = Math.max(h.coins[d], 12); h.exact[d] = false; }
    h.at = this.clock();
  }

  /** The inventory's coins ("Value : two platinum coins, … and many copper coins."), '' when it had no Value line. */
  inventory(value: string) {
    const h = this.data.held;
    const p = value ? parseCoins(value) : null;
    for (const d of DENOMS) {
      if (p?.vague.includes(d)) { if (h.coins[d] < 12) { h.coins[d] = 12; h.exact[d] = false; } } // (many: twelve or more; a count followed exactly stands)
      else { h.coins[d] = p?.coins[d] ?? 0; h.exact[d] = true; }
    }
    h.at = this.clock();
    // the rest of the Value line: coins that aren't money (a sybarun coin), and gems
    const gems: Record<string, number> = {}, tokens: Record<string, number> = {};
    for (const part of value.replace(/\.$/, '').split(/,\s*|\s+and\s+/)) {
      const t = part.trim();
      if (!t || /\b(?:platinum|gold|silver|copper)\s+coins?$/i.test(t)) continue;
      const o = oneOf(t);
      const name = o.name.toLowerCase();
      (/\bcoin$/.test(name) ? tokens : gems)[name] = ((/\bcoin$/.test(name) ? tokens : gems)[name] ?? 0) + o.count;
    }
    this.data.gems = gems; this.data.tokens = tokens;
    this.changed();
  }

  /** A line of game text. True when it was about money. */
  line(raw: string, room?: string): boolean {
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    // a guild's price list: "Swords            1 p       7 s  3 c  eminent layman       superior layman"
    const pl = /^([A-Z][a-z]+(?: [a-z]+)*)\s{2,}((?:\d+ [pgsc]\s+)+)\S/.exec(l);
    if (pl) {
      const c = zero();
      for (const [, n, d] of pl[2].matchAll(/(\d+) ([pgsc])/g)) c[({ p: 'platinum', g: 'gold', s: 'silver', c: 'copper' } as const)[d as 'p']] += Number(n);
      this.prices.set(pl[1].toLowerCase(), c);
      const next = skillLevel(/^((?:[a-z]+ )?[a-z]+)(?:\s{2,}|$)/.exec(l.slice(pl[0].length - 1).trim())?.[1]);
      if (next) this.nextLevel.set(pl[1].toLowerCase(), next);
      return false;
    }
    // training: the game takes the fee without a word. One level: the listed price; several: not known
    if (this.training && /^You (?:improve your ability|learn|have learned|are now able)\b/i.test(l)) {
      const tr = this.training;
      this.training = null;
      const hit = [...this.prices].find(([k]) => k === tr.skill || k.startsWith(tr.skill));
      const price = hit?.[1];
      // several levels at once ("improve swords max"): the guild's price is (to³ - from³) × its factor / 100
      // (lib/skill_raise.c sk_cost), and the one-level price on its list shows the factor
      const reached = skillLevel(/achieve the rank of ([a-z ]+?)\.?$/i.exec(l)?.[1]);
      const next = hit ? this.nextLevel.get(hit[0]) : undefined;
      let paid = false;
      if (price && tr.max && reached && next && reached >= next) {
        const cc = price.platinum * 1728 + price.gold * 144 + price.silver * 12 + price.copper;
        const f = skillFactor(cc, next - 1, next);
        if (f) { this.add({ ...zero(), copper: skillCost(next - 1, reached, Math.round(f)) }, -1); paid = true; }
      } else if (price) { this.add(price, -1); paid = !tr.max; }
      if (!paid) this.data.held.exact = allExact(false);
      this.data.held.at = this.clock();
      this.changed();
      return true;
    }
    // what a gem's worth: Scar's appraisal ("You assess the fire opal to be worth 6 gold and 7 silver coins.")
    const ap = /\b[Yy]ou (?:assess|appraise|estimate|judge|reckon|guess|determine) the (.+?) to be worth (.+? coins?)\.?$/.exec(l);
    if (ap) {
      const name = ap[1].toLowerCase(), p = parseCoins(ap[2]);
      if (p && (name in (this.data.gems ?? {}) || Object.values(this.data.bankGems ?? {}).some(g => name in g)) && this.data.gemValue?.[name]?.how !== 'sold') {
        (this.data.gemValue ??= {})[name] = { cc: worth(p.coins), how: 'appraised', at: this.clock() };
        this.changed();
      }
      return false;
    }
    // the gnomes on gems: none at all, or their listing (kept as said, and read where it can be: "2 red rubies")
    if (this.gemList) {
      if (!l || /^>/.test(raw.trim()) || /^The gnome\b|^Total value\b/i.test(l)) { this.endGemList(); }
      else { this.gemList.lines.push(l); return true; }
    }
    if (/^You have no gems in the care of the Gnomes/i.test(l)) {
      this.data.bankGems = {}; this.data.bankGemsAt = this.clock(); this.data.gemStatement = [l]; this.changed(); return true;
    }
    if (/\bgems?\b.*\bcare of the Gnomes\b/i.test(l) && !/^The .+ deposits\b/.test(l)) {
      this.gemList = { bank: room ?? 'a bank', lines: [l] };
      // (a listing on the same line: "…: a red ruby and two fire opals.")
      const after = /:\s*(.+)$/.exec(l)?.[1];
      if (after) this.endGemList();
      return true;
    }
    // the gnomes' statement, line by line after its header
    if (this.trust) {
      const m = TRUST_LINE.exec(raw);
      if (m) {
        this.trust[m[2].toLowerCase() as Denom] = Number(m[1]);
        if (++this.trustLines >= 4) { this.data.bank = { coins: this.trust, at: this.clock(), room }; this.trust = null; this.changed(); }
        return true;
      }
      if (this.trustLines) { this.data.bank = { coins: this.trust, at: this.clock(), room }; this.changed(); }
      this.trust = null;
    }
    if (TRUST.test(l)) { this.trust = zero(); this.trustLines = 0; return true; }
    if (CLOSED.test(l)) { this.data.bank = { coins: zero(), at: this.clock(), room }; this.changed(); return true; }
    let m = DEPOSITED.exec(l);
    if (m) {
      const p = parseCoins(m[1]);
      if (p) {
        if (this.data.bank) for (const d of DENOMS) this.data.bank.coins[d] += p.coins[d];
        if (this.depositAll) { this.data.held = { coins: zero(), exact: allExact(true), at: this.clock() }; this.depositAll = false; }
        else this.add(p.coins, -1);
        this.changed();
      }
      return true;
    }
    if ((m = HANDED.exec(l))) {
      const p = parseCoins(m[1]);
      if (p) { this.add(p.coins, 1, p.vague); if (this.data.bank) for (const d of DENOMS) this.data.bank.coins[d] = Math.max(0, this.data.bank.coins[d] - p.coins[d]); this.changed(); }
      return true;
    }
    if ((m = SOLD.exec(l))) {
      const p = parseCoins(m[1]);
      if (p) {
        // a gem sold, one at a time: what the shop paid is its worth
        const sold = this.selling ? Object.keys(this.data.gems ?? {}).find(g => g === this.selling || g.endsWith(` ${this.selling}`) || this.selling!.endsWith(g.split(' ').pop()!)) : undefined;
        if (sold && !p.vague.length) (this.data.gemValue ??= {})[sold] = { cc: worth(p.coins), how: 'sold', at: this.clock() };
        this.selling = null;
        this.add(p.coins, 1, p.vague); this.changed(); return true;
      }
    }
    // paying (a shop, an inn, the bank's changing of coins), with any coins back
    if (/\bcoins?\b/i.test(l) && /^You\b/.test(l) && (m = PAY.exec(l))) {
      const p = parseCoins(m[1]);
      if (p) {
        if (this.minimizing) {
          // "minimize coins" swaps every coin he carries: what he gets back is everything he has, exactly
          this.minimizing = false;
          const back = CHANGE.exec(l.slice(m.index + m[0].indexOf(m[1]) + m[1].length));
          const q = back ? parseCoins(back[1]) : null;
          if (q && !q.vague.length) { this.data.held = { coins: q.coins, exact: allExact(true), at: this.clock() }; this.changed(); return true; }
        }
        this.add(p.coins, -1);
        const back = CHANGE.exec(l.slice(m.index + m[0].indexOf(m[1]) + m[1].length));
        const q = back ? parseCoins(back[1]) : null;
        if (q) this.add(q.coins, 1, q.vague);
        this.changed();
        return true;
      }
    }
    if ((m = GIVE.exec(l))) { const p = parseCoins(m[1]); if (p) { this.add(p.coins, -1); this.changed(); return true; } }
    if ((m = PAID_ME.exec(l))) { const p = parseCoins(m[1]); if (p) { this.add(p.coins, 1, p.vague); this.changed(); return true; } }
    // coins coming his way: off a corpse, the ground, out of something; or handed to him
    const g = GOT.exec(l) ?? GIVEN_ME.exec(l);
    if (g && /\bcoins?\b/i.test(g[1]) && !/\bfrom (?:your|my) /i.test(g[1])) {
      const what = g[1].replace(/\s+(?:from|out of|off) (?:the |an? )?.+$/i, '').replace(/\.$/, '');
      const coinParts = what.split(/,\s*|\s+and\s+/).filter(x => /\bcoins?$/i.test(x.trim()));
      const p = parseCoins(coinParts.join(', '));
      if (p) { this.add(p.coins, 1, p.vague); this.changed(); return true; }
    }
    return false;
  }

  /** A prompt: anything the gnomes were listing is over. */
  prompt() { if (this.gemList) this.endGemList(); }

  /** The gnomes' gem listing ended: what's at this bank, read from it where the lines say a count and a gem. */
  private endGemList() {
    const g = this.gemList; this.gemList = null;
    if (!g) return;
    this.data.gemStatement = g.lines;
    const here: Record<string, number> = {};
    const items = [/:\s*(.+)$/.exec(g.lines[0])?.[1] ?? '', ...g.lines.slice(1)].join(', ').replace(/\.\s*$/, '');
    for (const part of items.split(/,\s*|\s+and\s+/)) {
      const t = part.trim().replace(/\.$/, '').replace(/^\|?\s*|\s*\|$/g, '');
      if (!t || /\b(?:at|in) the bank\b|\bcare of\b/i.test(t)) continue;
      const m = /^(\d+)\s*[x:]?\s+(.+)$/i.exec(t) ?? /^(.+?)\s*[x:]\s*(\d+)$/i.exec(t);
      if (m && /^\d+$/.test(m[1])) { const o = oneOf(`${m[1]} ${m[2]}`); here[o.name.toLowerCase()] = (here[o.name.toLowerCase()] ?? 0) + o.count; continue; }
      if (m) { const o = oneOf(m[1]); here[o.name.toLowerCase()] = (here[o.name.toLowerCase()] ?? 0) + Number(m[2]); continue; }
      const o = oneOf(t);
      if (o.count && o.name && o.name.split(' ').length <= 4) here[o.name.toLowerCase()] = (here[o.name.toLowerCase()] ?? 0) + o.count;
    }
    (this.data.bankGems ??= {})[g.bank] = here;
    this.data.bankGemsAt = this.clock();
    this.changed();
  }
}
