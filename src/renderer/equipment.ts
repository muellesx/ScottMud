// The Codex · Objects: every kind of item Scar has looked at closely (weapons, armour, clothes), one
// entry per item type, kept in equipment.json, with an estimate of how good it is and how sure that is.
//
// Genesis never shows an item's real combat values (a weapon's to-hit and damage, armour's protection);
// what Scar sees are readings, noisy in proportion to his appraise object skill (with none, very):
//   - appraise: weight, volume, worth, condition, how long it will last, how it's wielded or worn
//   - compare <a> with <b> (same kind): "Hitting someone with the A is a bit easier than the B and damage
//     inflicted by the A is largely comparable to the B."
// Every reading is kept, stamped with his appraise object level then. Strength is estimated within a
// kind (swords against swords, helmets against helmets): mostly from worth (Genesis prices weapons and
// armour from those hidden values), and moved by head-to-head comparisons, each counting for more the
// better his skill was. The margin narrows with more readings and better skill.

export interface ItemReading {
  at: string;
  /** Scar's appraise object level when he looked. */
  skill: string;
  /** His appraise value level then (worth is appraise value's, std/object.c appraise_value; weight and volume appraise object's). */
  valueSkill?: string;
  weightKg?: number;
  volumeL?: number;
  /** Worth in copper coins. */
  worthCc?: number;
  condition?: string;
  lastMinDays?: number;
  lastMaxDays?: number;
  text: string;
}

/** A shopkeeper's quote ("I could offer about 5 silver and 58 copper coins for your worn shortsword."): what this item sells for. */
export interface ItemQuote { at: string; cc: number; /** Scar's trading skill then (quotes depend on it) */ trading: string; roomId?: string; condition?: string }

/** Where Scar has come by it (or seen it to buy): one entry per place and way, counted. */
export interface ItemSource {
  how: 'bought' | 'for sale' | 'looted' | 'ground' | 'given' | 'container';
  /** The shopkeeper, the creature it was looted from, who gave it, the container it came out of. */
  from?: string;
  roomId?: string;
  room?: string;
  /** What he paid (bought), or the asking price (for sale), in copper coins: the last time. */
  cc?: number;
  first: string;
  last: string;
  times: number;
}

export interface ItemComparison { at: string; other: string; /** how much easier to hit with this than the other (-2..2) */ hit: number; /** how much more damage (-2..2) */ dmg: number; skill: string; text: string }

export interface Item {
  id: string;
  /** Its short description: "splintered wooden spear". */
  name: string;
  /** What it is: a weapon's class ("sword", "polearm", "knife") or where armour goes ("head", "body"); "" until known. */
  kind: string;
  slot: 'weapon' | 'armour' | 'other';
  /** "both hands", "any hand". */
  hands?: string;
  /** "stab", "cut", "bludgeon". */
  damage?: string[];
  /** Its description (from examining it). */
  desc?: string;
  readings: ItemReading[];
  comparisons: ItemComparison[];
  /** What shopkeepers have offered for it. */
  quotes?: ItemQuote[];
  /**
   * Genesis objects answer to a set of names and adjectives (a cutlass: "cutlass", "sword", "weapon";
   * "short", "broad"), its short description just a label. The words the game took for it in a command
   * ("cutlass", "short sword"), and words it didn't.
   */
  words?: string[];
  notWords?: string[];
  /** Its class, as the game names it ("The sword can be wielded…"): a name every object of the kind answers to. */
  classWord?: string;
  /** Other labels of the same kind of object (the same long description: the same object file, random adjectives aside). */
  variants?: string[];
  /** His own one's wear over time (weapons: dullness, corrosion; armour: dull = its wear), from each appraise or examine of it. */
  wear?: { at: string; dull: number; corr: number }[];
  /** What examining it said, and what following its hints found ("exa carvings", "read carvings"): describe mode. */
  details?: { cmd: string; text: string; at: string }[];
  /** When codex maintenance last went through it fully (its hints chased), and Scar's appraise skill then. */
  describedAt?: string;
  describedSkill?: string;
  /** Its imbuements (imbuements.ts), from what its description showed: an imbued item is rare, and never sold. */
  imbuements?: Imbuement[];
  /** Lines of its description that look like an imbuement's but aren't known yet. */
  marks?: string[];
  /** Where it has been found: bought, looted, picked up, given, seen for sale. */
  sources?: ItemSource[];
  firstSeen: string;
  lastSeen: string;
}

export interface EquipmentData { version: 1; items: Item[]; next: number; /** past transcripts read for where things were found (once) */ sourcesBackfilled?: boolean; /** where things were found before they had an entry (by name): moved onto the entry when it's made */ pendingSources?: Record<string, ItemSource[]>; /** Scar's appraise object skill level */ skill?: string; /** his trading skill level (shop quotes depend on it) */ trading?: string; /** his appraise value skill level (an appraisal's worth depends on it) */ valueSkill?: string; /** every skill's rank, from the skills list (weapon skills set how sharp a weapon compare is) */ skills?: Record<string, string>; /** when old readings and quotes were relabelled with the skills Scar really had then */ relabelledAt?: string }

const now = () => new Date().toISOString();
const norm = (s: string) => s.toLowerCase().replace(/^(?:an?|the|one|two|three|\d+)\s+/, '').replace(/\s*\(.*\)$/, '').replace(/[.!]+$/, '').replace(/\s+/g, ' ').trim();

/**
 * A long description as the mark of a kind of object: its text without the lines that differ from one copy
 * to the next (condition, open or closed, contents), lower-cased; empty when too short to tell kinds apart.
 */
export function descKey(desc?: string): string {
  if (!desc) return '';
  const t = desc.split('\n').map(l => l.trim()).filter(l => l && !/^(?:it|he|she) (?:looks|seems)\b|^it is (?:open|closed|empty|lit|unlit|in )|condition|^the .+ (?:is|are) (?:empty|open)|contains\b/i.test(l)).join(' ').toLowerCase().replace(/\s+/g, ' ').trim();
  return t.length >= 40 ? t : '';
}

/** Coins: copper 1, silver 12, gold 144, platinum 1728. */
export function coinsToCc(text: string): number | undefined {
  const V: Record<string, number> = { copper: 1, silver: 12, gold: 144, platinum: 1728 };
  let total = 0, any = false;
  for (const m of text.matchAll(/(\d+)\s*(copper|silver|gold|platinum)\b/gi)) { total += Number(m[1]) * V[m[2].toLowerCase()]; any = true; }
  for (const m of text.matchAll(/(\d+)\s*([pgsc])c\b/gi)) { total += Number(m[1]) * ({ p: 1728, g: 144, s: 12, c: 1 } as Record<string, number>)[m[2].toLowerCase()]; any = true; }
  return any ? total : undefined;
}

/** How much a reading counts for, by Scar's appraise object skill (untrained: a little). */
export function skillWeight(skill: string): number {
  // by its level now (the words were ranked by guesswork before: a "brilliant student", 9, above a "superior layman", 30)
  const k = skillLevel(skill);
  if (k === null) return 0.5;
  return 0.25 + 0.65 * Math.min(1, k / 50);
}

import { itemNoun } from './itemwords';
import { itemNouns } from './naming';
import { conditionFactor, hitPenFor, acFor, weaponWear, armourWear } from './mechanics';
import { imbuementsIn, unknownMarks, type Imbuement } from './imbuements';

// ---- the game's own arithmetic (genesis-mudlib), so a reading says exactly how far off it can be

const SKILL_SUB = ['novice', 'junior', 'apprentice', '', 'confident', 'seasoned', 'expert', 'eminent', 'brilliant', 'superior'];
const SKILL_MAIN = ['student', 'amateur', 'layman', 'acolyte', 'journeyman', 'craftsman', 'professional', 'veteran', 'master', 'guru'];
/**
 * A skill's rank as its exact level: each rank word is one level (lib/skill_raise.c sk_rank: level-1 = main*10 +
 * sub). "superior layman" 30, "layman" 24, "novice student" 1; untrained 0. Null for words that aren't a rank.
 * (A trailing "*" in the skills list marks a bonus on top; the level shown already includes it.)
 */
export function skillLevel(rank?: string | null): number | null {
  const r = (rank ?? '').toLowerCase().replace(/\*$/, '').trim();
  if (!r || /^(?:untrained|without skill|none)$/.test(r)) return 0;
  const m = /^(?:([a-z]+) )?([a-z]+)$/.exec(r);
  if (!m) return null;
  const main = SKILL_MAIN.indexOf(m[2]), sub = SKILL_SUB.indexOf(m[1] ?? '');
  return main < 0 || sub < 0 ? null : main * 10 + sub + 1;
}

/** A level as its rank word (lib/skill_raise.c sk_rank): 30 "superior layman", 24 "layman"; 0 "untrained". */
export function skillRank(level: number): string {
  if (level <= 0) return 'untrained';
  const l = Math.min(100, Math.round(level)) - 1, sub = SKILL_SUB[l % 10], main = SKILL_MAIN[Math.floor(l / 10)];
  return sub ? `${sub} ${main}` : main;
}

/** std/object.c cut_sig_fig: kept to two figures (in base 12 for money), cut down, not rounded. How much it may have been cut by. */
function sigFigSlack(shown: number, base: number): number {
  let f = 1;
  while (shown % (f * base) === 0 && shown / (f * base) >= base) f *= base;
  return f - 1;
}

/**
 * The true worth an appraisal allows (std/object.c appraise_value, at appraise value level k): the game draws
 * s from 0 to 1000/(k+1) - 1, seeded by the object, and shows worth × (1 + s%) for an even s, worth × (1 - (s
 * mod 70)%) for an odd one, cut to two figures. So untrained, a reading can be ten times too high but never
 * less than 31% of the truth; at level 30, from 31% under to 30% over. [lo, hi] in copper.
 */
export function worthWindow(shown: number, k: number): [number, number] {
  const n = Math.max(1, Math.floor(1000 / (Math.max(0, k) + 1)));
  const top = n - 1;
  const over = top % 2 === 0 ? top : top - 1;                       // the largest even s
  const under = top >= 69 ? 69 : top >= 1 ? (top % 2 ? top : top - 1) : 0; // the largest odd s mod 70
  return [shown / (1 + over / 100), (shown + sigFigSlack(shown, 12) + 1) / (1 - under / 100)];
}

/**
 * The true worth a sale (or a shopkeeper's offer) allows (lib/shop.c query_sell_price): worth × 100 / (greed + 15
 * - trading/3 + r), r from 0 to 14 (seeded by the object), greed 100 unless the shop sets its own. [lo, hi].
 */
export function saleWindow(price: number, trading: number, greed = 100): [number, number] {
  const d = greed + 15 - Math.floor(Math.max(0, trading) / 3);
  return [price * d / 100, (price + 1) * (d + 14) / 100];
}

/** log2 of (true / shown) over every draw the game can make: its mean (the bias) and variance, for an appraisal at value level k. */
const apprCache = new Map<number, { m: number; v: number }>();
function apprSpread(k: number): { m: number; v: number } {
  const key = Math.max(0, Math.min(100, Math.round(k)));
  const hit = apprCache.get(key);
  if (hit) return hit;
  const n = Math.max(1, Math.floor(1000 / (key + 1)));
  let sum = 0, sq = 0;
  for (let s = 0; s < n; s++) { const e = s % 2 ? -(s % 70) : s; const x = -Math.log2(1 + e / 100); sum += x; sq += x * x; }
  const m = sum / n, r = { m, v: Math.max(1e-4, sq / n - m * m) };
  apprCache.set(key, r);
  return r;
}
/** The same for a sale at trading level t (r from 0 to 14, greed 100): log2(true / price). */
function saleSpread(t: number): { m: number; v: number } {
  const d = 115 - Math.floor(Math.max(0, t) / 3);
  let sum = 0, sq = 0;
  for (let r = 0; r < 15; r++) { const x = Math.log2((d + r) / 100); sum += x; sq += x * x; }
  const m = sum / 15;
  return { m, v: Math.max(1e-4, sq / 15 - m * m) };
}

/** (sys/state_desc.h SD_COMPARE_PEN: "somewhat more than" is the third of its four steps, above "a bit more than".)
 *  "a bit easier than" -> +0.5; "much harder than" -> -2; "largely comparable to" -> 0. */
export function degree(phrase: string): number {
  const p = phrase.toLowerCase();
  if (/\b(?:comparable|similar|same|equal|alike|no different)\b/.test(p)) return 0;
  const up = /\b(?:easier|more|greater|higher|better|heavier|larger|stronger)\b/.test(p);
  const down = /\b(?:harder|less|lower|smaller|worse|weaker|lighter|fewer)\b/.test(p);
  if (!up && !down) return 0;
  const mag = /\b(?:much|a lot|a whole lot|far|considerably|significantly|vastly|greatly)\b/.test(p) ? 2 : /\b(?:a bit|slightly|a little|marginally|a tad)\b/.test(p) ? 0.5 : 1;
  return up ? mag : -mag;
}

/** "Hitting someone with the A is … than the B and damage inflicted by the A is … the B." */
export const COMPARE_REPLY = /^Hitting someone with the (.+?) is (.+?) (?:than|to) the (.+?) and damage inflicted by the .+? is (.+?) (?:than|to) the .+?\.?$/i;

/** "The A gives a bit more protection than the B." (genesis-mudlib cmd/live/state.c compare_armour, SD_COMPARE_AC): the better one is always named first. */
export const ARMOUR_COMPARE = /^The (.+?) gives ((?:about the same|a bit more|more|a whole lot more) protection) (?:than|as) the (.+?)\.?$/i;

/** A comparison's steps in the game's own four (0 the same, 1 "a bit", 2 plain or "somewhat", 3 "a lot"): to-hit and damage, or protection. Null: not a comparison. */
export function comparisonSteps(text: string): { hit?: number; dmg?: number; ac?: number } | null {
  const step = (p: string) => { const d = Math.abs(degree(p)); return d === 0 ? 0 : d < 1 ? 1 : d < 2 ? 2 : 3; };
  const w = COMPARE_REPLY.exec(text.trim());
  if (w) return { hit: step(w[2]), dmg: step(w[4]) };
  const a = ARMOUR_COMPARE.exec(text.trim());
  return a ? { ac: step(a[2]) } : null;
}

/** Parse an appraise (or examine) reply. */
export function parseAppraisal(reply: string): { name?: string; kind?: string; slot?: Item['slot']; hands?: string; damage?: string[]; desc?: string; classWord?: string; reading: Omit<ItemReading, 'at' | 'skill'> } {
  const t = reply.replace(/\r/g, '');
  const name = /You study (?:the |an? )?(.+?) carefully\./.exec(t)?.[1];
  const r: Omit<ItemReading, 'at' | 'skill'> = { text: t.trim() };
  const w = /weight is ([\d.]+) (kilograms?|grams?)/i.exec(t);
  if (w) r.weightKg = Number(w[1]) * (/^kilo/i.test(w[2]) ? 1 : 0.001);
  const v = /volume is (?:about )?([\d.]+) (litres?|liters?|millilitres?|milliliters?)/i.exec(t);
  if (v) r.volumeL = Number(v[1]) * (/^milli/i.test(v[2]) ? 0.001 : 1);
  const worth = /worth to (.+?)\./i.exec(t);
  if (worth) r.worthCc = coinsToCc(worth[1]);
  const c = /in (?:a |an )?([\w -]+?) condition/i.exec(t);
  if (c) r.condition = c[1].toLowerCase();
  const d = /minimum of (\d+) days? and a maximum of (\d+) days?/i.exec(t);
  if (d) { r.lastMinDays = Number(d[1]); r.lastMaxDays = Number(d[2]); }
  const wield = /The (\w[\w -]*?) can be wielded in ([\w ]+?)\.(?:\s*It can be used to ([\w ,]+?)\.)?/i.exec(t);
  // "The crude leather vest is made to be worn on the chest and on the back." / "…worn on the arm of choice." -> "chest", "arm"
  const wornAt = /The [\w' -]+? is made to be worn (?:on|over|around|in|across) (?:the |your |one )?(.+?)\.?$/im.exec(t);
  const worn = wornAt ? [wornAt[0], wornAt[1].split(/\s+and\s+|\s+of\s+|,/)[0].replace(/^(?:the|your)\s+/, '').trim()] : null;
  const desc = t.split('\n').map(l => l.trim()).filter(l => l && !/^You (?:study|consider|appraise|estimate|assess|judge|guess)|^Judging|^It (?:looks like|could reject)|^The \w[\w -]* (?:can be|is made to be)/.test(l))[0];
  if (wield) return { name, kind: wield[1].toLowerCase(), slot: 'weapon', hands: wield[2].toLowerCase(), damage: wield[3]?.split(/,\s*|\s+and\s+/).map(x => x.trim().toLowerCase()), desc, classWord: wield[1].toLowerCase().split(' ').pop(), reading: r };
  if (worn) return { name, kind: worn[1].toLowerCase().replace(/^(?:your|the)\s+/, ''), slot: 'armour', desc, reading: r };
  return { name, desc, reading: r };
}

const sameSource = (a: ItemSource, b: ItemSource) => a.how === b.how && (a.from ?? '') === (b.from ?? '') && (a.roomId ?? a.room ?? '') === (b.roomId ?? b.room ?? '');
function addSource(it: Item, x: ItemSource) {
  const list = (it.sources ??= []);
  const had = list.find(o => sameSource(o, x));
  if (had) { had.times += x.times; if (x.first < had.first) had.first = x.first; if (x.last > had.last) { had.last = x.last; if (x.cc !== undefined) had.cc = x.cc; } }
  else list.push({ ...x });
  if (list.length > 40) list.splice(0, list.length - 40);
}

export class Equipment {
  data: EquipmentData;
  /** Each shop's greed, learnt (log2 of what it pays over what greed 100 would): cleared whenever anything changes. */
  private shopOffsets: Map<string, number> | null = null;
  private notify() { this.shopOffsets = null; this.calib = undefined; this.strengths.clear(); this.onChange(); }
  /** Each item's strength, worked out once until anything changes (the Codex asks for every item's at each render). */
  private strengths = new Map<string, { score: number; margin: number } | null>();
  private strengthsAt = 0;
  /** Something it doesn't hold changed (a fight was counted): what's worked out from it is worked out again. */
  recalc() { this.calib = undefined; this.strengths.clear(); }
  constructor(raw: unknown, private onChange: () => void = () => {}) {
    const d = raw as Partial<EquipmentData> | null;
    this.data = { version: 1, items: Array.isArray(d?.items) ? d!.items : [], next: Number(d?.next) || 1, skill: d?.skill ?? 'untrained', trading: d?.trading ?? 'untrained', ...(d?.valueSkill ? { valueSkill: d.valueSkill } : {}), ...(d?.skills ? { skills: d.skills } : {}), ...(d?.relabelledAt ? { relabelledAt: d.relabelledAt } : {}), pendingSources: d?.pendingSources && typeof d.pendingSources === 'object' ? d.pendingSources : {}, sourcesBackfilled: !!d?.sourcesBackfilled };
    // what each item is, read again from its saved appraisals (the way armour is worn was misread before)
    for (const it of this.data.items) for (const r of [...it.readings].reverse()) {
      const p = parseAppraisal(r.text);
      if (p.kind) { it.kind = p.kind; it.slot = p.slot ?? it.slot; if (p.classWord) it.classWord = p.classWord; break; }
    }
    // imbuements in what's on file: an imbued copy filed under a plain kind ("exotic carved wooden spear" under the
    // splintered wooden spear) is taken out into an entry of its own, with its readings, so the plain ones stay plain
    for (const it of [...this.data.items]) {
      const imbuedReadings = it.readings.filter(r => imbuementsIn(r.text).length);
      if (!imbuedReadings.length) continue;
      const named = /^You study (?:the |an? )?(.+?) carefully\./m.exec(imbuedReadings[0].text)?.[1]?.toLowerCase();
      let own = it;
      if (named && named !== it.name && imbuedReadings.length < it.readings.length) {
        own = this.all.find(x => x.name === named) ?? (() => { const t = imbuedReadings[0].at; const x: Item = { id: `eq${this.data.next++}`, name: named, kind: it.kind, slot: it.slot, hands: it.hands, damage: it.damage, classWord: it.classWord, readings: [], comparisons: [], firstSeen: t, lastSeen: t }; this.data.items.push(x); return x; })();
        own.readings.push(...imbuedReadings);
        it.readings = it.readings.filter(r => !imbuedReadings.includes(r));
        it.variants = it.variants?.filter(v => v !== named);
      }
      for (const r of imbuedReadings) for (const x of imbuementsIn(r.text)) if (!own.imbuements?.some(y => y.stone === x.stone)) (own.imbuements ??= []).push(x);
    }
    // how far apart each comparison put them, read again from its words ("somewhat more damage" was once taken for the
    // smallest step): the way it goes is as it was filed (the other's entry has it turned round)
    for (const it of this.data.items) for (const c of it.comparisons ?? []) {
      const m = COMPARE_REPLY.exec((c.text ?? '').trim());
      if (m) { c.hit = Math.sign(c.hit) * Math.abs(degree(m[2])); c.dmg = Math.sign(c.dmg) * Math.abs(degree(m[4])); }
    }
    // one entry per kind of object (the same long description), from what's on file
    for (const it of [...this.data.items]) if (this.data.items.includes(it)) this.kindOf(it);
  }
  get all() { return this.data.items; }
  /** Take entries out of the Codex (detritus filed before it was told apart). Returns how many went. */
  removeWhere(test: (it: Item) => boolean): number {
    const before = this.data.items.length;
    this.data.items = this.data.items.filter(it => !test(it));
    const gone = before - this.data.items.length;
    if (gone) this.notify();
    return gone;
  }
  get skill() { return this.data.skill ?? 'untrained'; }
  get(id: string) { return this.data.items.find(i => i.id === id); }
  /** Describe mode: what examining an object (and following its hints) said, kept on its entry (made if it has none). */
  described(name: string, look: string, details: { cmd: string; text: string }[]): Item {
    const it = this.ensure(name);
    if (look.trim()) it.desc = look.split('\n').map(l => l.trim()).filter(l => l && !/^(?:it|he|she) (?:looks|seems)\b|^it is (?:open|closed|empty|lit|unlit)|^the .+ is (?:empty|open)/i.test(l)).join('\n') || look.trim();
    for (const d of details) {
      const list = (it.details ??= []);
      const had = list.find(x => x.cmd === d.cmd);
      if (had) { had.text = d.text; had.at = now(); } else list.push({ ...d, at: now() });
    }
    this.noteImbuements(it, look);
    it.lastSeen = now();
    it.describedAt = now(); it.describedSkill = this.skill;
    const kind = this.kindOf(it);
    this.notify();
    return kind;
  }

  /** Its entry changed outside the methods here (a description filled in): saved. */
  looked() { this.notify(); }

  /** What a description of it shows of imbuements: kept on its entry (and any unknown imbuement-like lines). True when it has any. */
  noteImbuements(it: Item, text: string): boolean {
    const found = imbuementsIn(text), marks = unknownMarks(text);
    let changed = false;
    let more = false;
    for (const x of found) if (!it.imbuements?.some(y => y.stone === x.stone)) { (it.imbuements ??= []).push(x); changed = more = true; }
    for (const m of marks) if (!it.marks?.includes(m)) { (it.marks ??= []).push(m); changed = true; }
    if (changed) this.notify();
    if (more) this.onImbued(it);
    return !!it.imbuements?.length;
  }
  /** Called when an item is first seen to be imbued (or gains one more). */
  onImbued: (it: Item) => void = () => {};
  /** A description of an item, by name (an examine): its imbuements noted on its entry (made if new). */
  imbuedSeen(name: string, text: string): Item | null {
    if (!imbuementsIn(text).length) return null;
    const it = this.ensure(name);
    return this.noteImbuements(it, text) ? it : null;
  }
  /** Is this item (by name) one known to be imbued? */
  imbued(name: string): Item | undefined { const it = this.find(name); return it?.imbuements?.length ? it : undefined; }

  /**
   * Its details are in the Codex already: gone through once, or described and appraised, at whatever skill. The first
   * record stands, a better appraise skill since or not: only the player asks for a fresh one (/fresh; his rule, 2026-12-28).
   */
  recorded(name: string): boolean {
    const it = this.find(name);
    return !!it && (!!it.describedAt || (!!it.desc && it.readings.length > 0));
  }

  find(name: string) {
    const n = norm(name);
    // (an imbued copy is its own entry: "unusual wooden buckler" isn't the wooden buckler, so a name without the
    // rarity word doesn't reach it by its last words)
    const rare = (i: Item) => /\b(?:unusual|peculiar|exotic)\b/.test(i.name) && !/\b(?:unusual|peculiar|exotic)\b/.test(n);
    return this.all.find(i => i.name === n) ?? this.all.find(i => i.variants?.includes(n))
      ?? this.all.find(i => !rare(i) && (i.name.endsWith(` ${n}`) || i.name.split(' ').includes(n))) ?? this.all.find(i => !rare(i) && i.words?.includes(n));
  }

  /** The entry a name the game uses means: by its name, a variant's, or its last words where the game says more ("small wooden key": the "wooden key" the inventory lists). Never a guess from one word. */
  named(name: string): Item | undefined {
    const n = norm(name);
    return this.all.find(i => i.name === n || i.variants?.includes(n)) ?? this.all.filter(i => i.name.includes(' ') && n.endsWith(` ${i.name}`)).sort((a, b) => b.name.length - a.name.length)[0];
  }

  /** The game took (ok) or didn't take a phrase for this object in a command: kept, to name it well later. */
  learnWords(name: string, phrase: string, ok: boolean) {
    const it = this.find(name);
    const p = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!it || !p || p.split(' ').length > 4) return;
    const list = ok ? (it.words ??= []) : (it.notWords ??= []);
    if (list.includes(p)) return;
    if (ok) it.notWords = (it.notWords ?? []).filter(x => x !== p);
    else if (it.words?.includes(p)) return; // (it worked before: a refusal now is about where it is, not its name)
    list.push(p);
    if (list.length > 20) list.shift();
    this.notify();
  }

  /** The single words it may answer to, the likeliest first (naming.ts itemNouns), from what the game took and refused. */
  nounsFor(name: string): string[] {
    const it = this.find(name);
    return itemNouns(name, it?.words, it?.notWords);
  }
  /** Its noun: how to name it when nothing else there answers to it. */
  wordFor(name: string): string { return this.nounsFor(name)[0] ?? itemNoun(name); }

  /**
   * Its kind: objects with the same long description come from the same file (random adjectives in their
   * labels aside), so they're one entry. Merges `it` into the oldest entry of its kind; returns that one.
   */
  private kindOf(it: Item): Item {
    const key = descKey(it.desc);
    if (!key || it.imbuements?.length) return it; // (an imbued one is its own entry: what it carries is its alone)
    const other = this.all.find(o => o !== it && !o.imbuements?.length && descKey(o.desc) === key);
    if (!other) return it;
    const [keep, gone] = other.firstSeen <= it.firstSeen ? [other, it] : [it, other];
    keep.variants = [...new Set([...(keep.variants ?? []), gone.name, ...(gone.variants ?? [])])].filter(v => v !== keep.name);
    keep.readings = [...keep.readings, ...gone.readings].sort((a, b) => a.at.localeCompare(b.at)).slice(-20);
    keep.comparisons = [...keep.comparisons, ...gone.comparisons];
    for (const x of gone.sources ?? []) addSource(keep, x);
    if (gone.quotes?.length) keep.quotes = [...(keep.quotes ?? []), ...gone.quotes].slice(-20);
    if (gone.details?.length) keep.details = [...(keep.details ?? []), ...gone.details.filter(d => !keep.details?.some(x => x.cmd === d.cmd))];
    keep.words = [...new Set([...(keep.words ?? []), ...(gone.words ?? [])])];
    keep.kind ||= gone.kind; if (keep.slot === 'other') keep.slot = gone.slot;
    keep.classWord ??= gone.classWord; keep.hands ??= gone.hands; keep.damage ??= gone.damage;
    if (gone.lastSeen > keep.lastSeen) keep.lastSeen = gone.lastSeen;
    for (const o of this.all) for (const c of o.comparisons) if (c.other === gone.id) c.other = keep.id;
    this.data.items = this.data.items.filter(x => x !== gone);
    return keep;
  }

  private ensure(name: string): Item {
    const n = norm(name);
    let it = this.all.find(i => i.name === n);
    if (!it) {
      const t = now(); it = { id: `eq${this.data.next++}`, name: n, kind: '', slot: 'other', readings: [], comparisons: [], firstSeen: t, lastSeen: t }; this.data.items.push(it);
      // found before it had an entry: those finds are its own now
      const pend = this.data.pendingSources?.[n];
      if (pend) { for (const x of pend) addSource(it, x); delete this.data.pendingSources![n]; }
    }
    it.lastSeen = now();
    return it;
  }

  /** Scar came by it (or saw it for sale) somewhere: on its entry, or kept for it until it has one. */
  foundAt(name: string, src: Omit<ItemSource, 'first' | 'last' | 'times'> & { when?: string }) {
    const n = norm(name);
    if (!n) return;
    const { when, ...rest } = src;
    const t = when ?? now();
    const x: ItemSource = { ...rest, first: t, last: t, times: 1 };
    const it = this.all.find(i => i.name === n) ?? this.all.find(i => i.variants?.includes(n));
    if (it) addSource(it, x);
    else {
      const p = (this.data.pendingSources ??= {});
      const list = (p[n] ??= []);
      const had = list.find(o => sameSource(o, x));
      if (had) { had.times++; if (t < had.first) had.first = t; if (t >= had.last) { had.last = t; if (x.cc !== undefined) had.cc = x.cc; } } else list.push(x);
      // (not forever: the oldest names go past a few hundred)
      const keys = Object.keys(p);
      if (keys.length > 400) for (const k of keys.slice(0, keys.length - 400)) delete p[k];
    }
    this.notify();
  }

  /** An appraise (or examine) of an item: a reading on its entry (made if new). Returns the entry, or null when it isn't gear. */
  appraised(target: string, reply: string): Item | null {
    const p = parseAppraisal(reply);
    if (!p.name && !p.kind && p.reading.worthCc === undefined) return null; // (an examine with nothing to go on)
    const it = this.ensure(p.name ?? target);
    if (p.kind) { it.kind = p.kind; it.slot = p.slot ?? it.slot; }
    if (p.hands) it.hands = p.hands;
    if (p.damage?.length) it.damage = p.damage;
    if (p.desc && !it.desc) it.desc = p.desc;
    this.noteImbuements(it, reply);
    if (p.classWord) it.classWord = p.classWord;
    if (p.reading.worthCc !== undefined || p.reading.weightKg !== undefined || p.reading.condition) {
      // the same object at the same skill always reads the same (its noise is seeded by the object): not news
      const same = it.readings.find(r => r.skill === this.skill && (r.valueSkill ?? r.skill) === this.valueSkill && r.worthCc === p.reading.worthCc && r.weightKg === p.reading.weightKg && r.volumeL === p.reading.volumeL);
      if (same) { same.at = now(); this.notify(); return this.kindOf(it); }
      it.readings.push({ at: now(), skill: this.skill, valueSkill: this.valueSkill, ...p.reading });
      if (it.readings.length > 20) it.readings.shift();
    }
    const kind = this.kindOf(it);
    this.notify();
    return kind;
  }

  /**
   * His own one (wielded or worn) was appraised or examined: its wear now, kept with when (a new entry when it changed,
   * or the last one dated afresh). The wear itself as the game words it: null when the text doesn't say.
   */
  /** One step more worn than last known (the game said so, in a fight): its wear log carries on from there. */
  wearStep(name: string): { dull: number; was?: number } | null {
    const it = this.find(name);
    if (!it) return null;
    const log = (it.wear ??= []);
    const last = log.at(-1);
    const dull = (last?.dull ?? 0) + 1;
    log.push({ at: now(), dull, corr: last?.corr ?? 0 });
    if (log.length > 60) log.shift();
    this.notify();
    return { dull, was: last?.dull };
  }

  noteWear(name: string, text: string): { dull: number; corr: number; was?: { dull: number; corr: number } } | null {
    const it = this.find(name);
    if (!it) return null;
    const w = it.slot === 'armour' ? (x => (x === null ? null : { dull: x, corr: 0 }))(armourWear(text)) : weaponWear(text);
    if (!w) return null;
    const log = (it.wear ??= []);
    const last = log.at(-1);
    if (last && last.dull === w.dull && last.corr === w.corr) { last.at = now(); this.notify(); return { ...w, was: last }; }
    log.push({ at: now(), dull: w.dull, corr: w.corr });
    if (log.length > 60) log.shift();
    this.notify();
    return { ...w, was: last };
  }

  /** "compare A with B": both entries get the comparison (B's the other way round). */
  compared(reply: string): { a: Item; b: Item; hit: number; dmg: number } | null {
    const ar = ARMOUR_COMPARE.exec(reply.trim());
    if (ar) {
      // armour: protection only, counted on both scores so it weighs like a weapon's hit and damage together
      const a = this.ensure(ar[1].replace(/^(?:first|second) /, '')), b = this.ensure(ar[3].replace(/^(?:first|second) /, ''));
      const d = degree(ar[2]);
      const at = now(), skill = this.skill, text = reply.trim();
      if (a.comparisons.some(c => c.other === b.id && c.skill === skill && c.text === text)) return { a, b, hit: d, dmg: d }; // (the same pair again: the same answer, seeded by the two objects)
      a.comparisons.push({ at, other: b.id, hit: d, dmg: d, skill, text });
      b.comparisons.push({ at, other: a.id, hit: -d, dmg: -d, skill, text });
      this.notify();
      return { a, b, hit: d, dmg: d };
    }
    const m = COMPARE_REPLY.exec(reply.trim());
    if (!m) return null;
    const a = this.ensure(m[1]), b = this.ensure(m[3]);
    const hit = degree(m[2]), dmg = degree(m[4]);
    const at = now(), skill = this.skill, text = reply.trim();
    if (a.comparisons.some(c => c.other === b.id && c.skill === skill && c.text === text)) return { a, b, hit, dmg }; // (the same pair again tells nothing new)
    a.comparisons.push({ at, other: b.id, hit, dmg, skill, text });
    b.comparisons.push({ at, other: a.id, hit: -hit, dmg: -dmg, skill, text });
    this.notify();
    return { a, b, hit, dmg };
  }

  setSkill(level: string) { this.data.skill = level; this.notify(); }
  /**
   * Once: every reading and quote on file relabelled with the skill levels Scar really had when it was made (a timeline
   * rebuilt from his logs: what his skills lists showed, and each training since; the levels shown include his +20
   * bonus). Before, appraise value was taken to be appraise object's, and trading "untrained" until known. Returns how
   * many were changed.
   */
  relabel(history: unknown): number {
    const h = history as { timeline?: { at: string; object?: number; value?: number; trading?: number }[] } | null;
    if (this.data.relabelledAt || !h?.timeline?.length) return 0;
    const tl = h.timeline;
    const at = (t: string) => { let x = tl[0]; for (const e of tl) { if (e.at <= t) x = e; else break; } return x; };
    let n = 0;
    for (const it of this.data.items) {
      for (const r of it.readings) { const e = at(r.at); if (e.object != null) { r.skill = skillRank(e.object); n++; } if (e.value != null) r.valueSkill = skillRank(e.value); }
      // (an old offer re-filed at a startup under his trading then: the same price and shop as an earlier quote, under a
      // different label; a real second sale at the same price keeps its label, and stays)
      if (it.quotes?.length) it.quotes = it.quotes.filter(q => !it.quotes!.some(o => o !== q && o.cc === q.cc && o.roomId === q.roomId && o.at < q.at && o.trading !== q.trading));
      for (const q of it.quotes ?? []) { const e = at(q.at); if (e.trading != null) { q.trading = skillRank(e.trading); n++; } }
      for (const c of it.comparisons) { const e = at(c.at); if (e.object != null) c.skill = skillRank(e.object); }
    }
    this.data.relabelledAt = now();
    this.notify();
    return n;
  }

  /** Appraise value: unknown until the skills list says, then as appraise object was (they were taken as one before). */
  get valueSkill() { return this.data.valueSkill ?? this.skill; }
  setValueSkill(level: string) { this.data.valueSkill = level; this.notify(); }
  /** Scar's skill with this weapon's type, as the skills list ranks it: the list names them in the plural ("Clubs",
   *  "Knives", "Polearms") where the weapon's type is singular ("club"). Undefined until the list has been read. */
  weaponSkill(it: Item): string | undefined {
    const k = (it.classWord ?? it.kind ?? '').toLowerCase();
    if (!k) return undefined;
    const sk = this.data.skills ?? {};
    return sk[k] ?? sk[k === 'knife' ? 'knives' : `${k}s`] ?? sk[k.replace(/s$/, '')];
  }
  /** A skill's rank from the skills list ("club": "superior layman"). */
  setSkillRank(name: string, rank: string) { const k = name.toLowerCase(); if ((this.data.skills ??= {})[k] === rank) return; this.data.skills[k] = rank; this.notify(); }

  /**
   * How far off a comparison of this item can be, in log2 units (cmd/live/state.c compare_weapon / compare_armour):
   * values up to a cap are read within a few percent, above it with noise up to half the excess. The cap is (appraise
   * object + his skill with that weapon) / 4 for weapons, appraise object / 2 for armour. Plus the coarseness of the
   * answer itself (four steps).
   */
  compareSd(it: Item): number {
    const obj = skillLevel(this.skill) ?? 20;
    const wep = it.slot === 'weapon' ? skillLevel(this.weaponSkill(it)) ?? 0 : 0;
    const cap = it.slot === 'weapon' ? (obj + wep) / 4 : obj / 2;
    const w = this.worth(it);
    // a typical value being compared: hit or pen (each about the square root of hit × pen), or the ac
    const v = !w ? 25 : it.slot === 'weapon' ? Math.sqrt(hitPenFor(w.cc)) : acFor(w.cc);
    const rel = v > cap ? (v - cap) / 2 / Math.sqrt(6) / v : 0.03;
    return Math.sqrt(0.25 ** 2 + (rel / Math.LN2) ** 2);
  }

  /**
   * A weapon's to-hit and penetration, apart: its worth gives their product (hit × pen ≤ worth - 20), and each comparison
   * with another weapon gives how their to-hits and their damages differ, so how the product splits, settled across all
   * the weapons compared (an even split until a comparison says otherwise). Null without a worth or any comparison.
   */
  weaponSplit(it: Item): { hit: number; pen: number; compares: number } | null {
    if (it.slot !== 'weapon' || !it.comparisons.length) return null;
    const ws = this.all.filter(x => x.slot === 'weapon' && x.comparisons.length);
    const d = new Map<string, number>(ws.map(x => [x.id, 0]));
    for (let round = 0; round < 20; round++) for (const x of ws) {
      let sum = 0, wsum = 1; // (the prior: an even split, weighted as one comparison)
      for (const c of x.comparisons) { const o = d.get(c.other); if (o === undefined) continue; sum += o + (c.hit - c.dmg); wsum++; }
      d.set(x.id, sum / wsum);
    }
    const w = this.worth(it);
    if (!w) return null;
    const S = Math.log2(Math.max(1, hitPenFor(w.cc))), dd = d.get(it.id) ?? 0;
    return { hit: 2 ** ((S + dd) / 2), pen: 2 ** ((S - dd) / 2), compares: it.comparisons.length };
  }
  get trading() { return this.data.trading ?? 'untrained'; }
  setTrading(level: string) { this.data.trading = level; this.notify(); }

  /** A shopkeeper's offer: kept on the item's entry (made if new). */
  quoted(name: string, cc: number, roomId?: string, past?: string): Item {
    const condition = /^(worn|rusty|battered|damaged|broken|chipped|dented|old|fine|new|polished)\b/i.exec(name)?.[1]?.toLowerCase();
    const it = this.ensure(name);
    // (the same offer at the same skill from the same shop again: kept once; an old one read again from a transcript
    // at startup, `past`, is the same offer whatever his trading is now)
    if ((it.quotes ?? []).some(q => q.cc === cc && q.roomId === roomId && (past ? true : q.trading === this.trading))) return it;
    (it.quotes ??= []).push({ at: past ?? now(), cc, trading: this.trading, roomId, condition });
    if (it.quotes.length > 20) it.quotes.shift();
    this.notify();
    return it;
  }

  /**
   * What it sells for (copper): the shop quotes made at Scar's trading skill now (their average), or
   * failing those, the latest quote at all. Null when it has never been quoted.
   */
  sellValue(name: string): number | null {
    const it = this.find(name);
    const all = it?.quotes ?? [];
    if (!all.length) return null;
    const q = all.filter(x => x.cc > 0); // (a shop that wasn't interested says nothing about what it's worth elsewhere)
    if (!q.length) return 0;
    const now = q.filter(x => x.trading === this.trading);
    const use = now.length ? now : q.slice(-1);
    return use.reduce((a, x) => a + x.cc, 0) / use.length;
  }
  /**
   * What it likely sells for when no shop has quoted it: its appraised worth, scaled by what shops have
   * paid against what appraisals said for items with both (1:1 until there are any). Null when never appraised.
   */
  estimatedSellValue(name: string): number | null {
    const it = this.find(name);
    const w = it ? this.worth(it) : null;
    if (!w) return null;
    // what a shop pays for that worth at his trading now (lib/shop.c, r at its middle), at the greed the shops he
    // sells at have shown (their middle one; greed 100 until there are any)
    const t = skillLevel(this.trading) ?? 0;
    const offs = [...this.offsets().values()].sort((a, b) => a - b);
    const off = offs.length ? offs[Math.floor(offs.length / 2)] : 0;
    return w.cc * this.typicalCondition(it!) * 100 / (115 - Math.floor(t / 3) + 7) * 2 ** off; // (a typical copy: worn as they come)
  }

  /** How much of its full worth a copy of it typically keeps (the middle of what its appraisals said of wear; 1 when they never said). */
  typicalCondition(it: Item): number {
    const fs = it.readings.map(r => conditionFactor(r.text, it.slot)).filter((f): f is number => f !== null && f > 0).sort((a, b) => a - b);
    return fs.length ? fs[Math.floor(fs.length / 2)] : 1;
  }

  /**
   * What its worth says of its fighting value (sys/formulas.h: a weapon's worth is at least 20 + hit × pen, armour's
   * 20 + ac(ac + 21)/3, at full condition): the most hit × pen or ac can be. "At most", since a coder may price it
   * above the floor. Null for other things, or with nothing read.
   */
  combat(it: Item): { what: 'hit × pen' | 'armour class'; value: number; lo: number; hi: number } | null {
    if (it.slot === 'other') return null;
    const w = this.worth(it);
    if (!w) return null;
    const f = it.slot === 'weapon' ? hitPenFor : acFor;
    return { what: it.slot === 'weapon' ? 'hit × pen' : 'armour class', value: f(w.cc), lo: f(w.lo), hi: f(w.hi) };
  }

  /**
   * What it weighs (kg): its appraisals' weights, each corrected for the game's known bias at the appraise object
   * skill it was read at (std/object.c appraise_weight: the same draw as worth's, from that skill), weighted by its
   * spread. Null when never weighed.
   */
  weight(it: Item): { kg: number; lo: number; hi: number } | null {
    const es = it.readings.filter(r => r.weightKg).map(r => { const sp = apprSpread(skillLevel(r.skill) ?? 20); return { x: Math.log2(r.weightKg!) + sp.m, v: sp.v }; });
    if (!es.length) return null;
    const w = es.reduce((a, e) => a + 1 / e.v, 0), x = es.reduce((a, e) => a + e.x / e.v, 0) / w;
    const m = Math.sqrt(1 / w);
    return { kg: 2 ** x, lo: 2 ** (x - m), hi: 2 ** (x + m) };
  }

  /** What each reading of an item says its worth is (log2 copper), and how sure (variance), by the game's own arithmetic. */
  private estimates(it: Item, offsets?: Map<string, number>, salesToo = true): { x: number; v: number }[] {
    const level = (s?: string) => skillLevel(s) ?? 20;
    const out: { x: number; v: number }[] = [];
    // (each at full condition: wear takes worth down, F_WEAPON_VALUE_REDUCE / F_ARMOUR_VALUE_REDUCE, and the
    // appraisal says how worn that one was; a sale's object wasn't looked at, so it's taken as typically worn)
    const typical = Math.log2(this.typicalCondition(it));
    for (const r of it.readings) if (r.worthCc) {
      const sp = apprSpread(level(r.valueSkill ?? r.skill));
      const f = conditionFactor(r.text, it.slot);
      out.push({ x: Math.log2(r.worthCc + sigFigSlack(r.worthCc, 12) / 2) + sp.m - (f ? Math.log2(f) : typical), v: sp.v });
    }
    if (salesToo) for (const q of it.quotes ?? []) if (q.cc > 0) {
      const sp = saleSpread(level(q.trading));
      out.push({ x: Math.log2(q.cc + 0.5) + sp.m - (q.roomId ? offsets?.get(q.roomId) ?? 0 : 0) - typical, v: sp.v });
    }
    return out;
  }

  /**
   * How much more (or less) each shop pays than greed 100 would: the median, over what it has bought that was
   * also appraised, of the sale's worth against the appraisals' (shops set their own greed; three items at least).
   */
  offsets(): Map<string, number> {
    if (this.shopOffsets) return this.shopOffsets;
    const per = new Map<string, number[]>();
    for (const it of this.all) {
      const a = this.estimates(it, undefined, false);
      if (!a.length) continue;
      const wa = a.reduce((s, e) => s + 1 / e.v, 0), xa = a.reduce((s, e) => s + e.x / e.v, 0) / wa;
      const level = (s?: string) => skillLevel(s) ?? 20;
      for (const q of it.quotes ?? []) if (q.cc > 0 && q.roomId) {
        const xs = Math.log2(q.cc + 0.5) + saleSpread(level(q.trading)).m;
        (per.get(q.roomId) ?? per.set(q.roomId, []).get(q.roomId)!).push(xs - xa);
      }
    }
    const out = new Map<string, number>();
    for (const [room, d] of per) if (d.length >= 3) { const sorted = [...d].sort((a, b) => a - b); out.set(room, sorted[Math.floor(sorted.length / 2)]); }
    return (this.shopOffsets = out);
  }

  /**
   * Its worth (copper) at full condition: every appraisal and sale, each corrected for the game's known bias and weighted by its known
   * spread (std/object.c appraise_value at his appraise value level then; lib/shop.c at his trading then, and the
   * shop's greed as learnt), averaged in log terms. Copies of a kind differ in worth (wear, condition), so the margin
   * takes in how far the readings scatter as well. lo/hi: the margin around it. Null when nothing's been read.
   */
  worth(it: Item): { cc: number; lo: number; hi: number; margin: number } | null {
    const es = this.estimates(it, this.offsets());
    if (!es.length) return null;
    const w = es.reduce((s, e) => s + 1 / e.v, 0);
    const x = es.reduce((s, e) => s + e.x / e.v, 0) / w;
    const scatter = es.length > 1 ? es.reduce((s, e) => s + (e.x - x) ** 2, 0) / (es.length - 1) : 0;
    const margin = Math.max(0.05, Math.sqrt(1 / w + scatter / es.length));
    return { cc: 2 ** x, lo: 2 ** (x - margin), hi: 2 ** (x + margin), margin };
  }

  /** Quoted at his trading skill now (a quote from before it improved is due again). */
  valuedNow(name: string): boolean { return (this.find(name)?.quotes ?? []).some(q => q.trading === this.trading); }

  /**
   * How good it is within its kind, and how sure: worth (log scale, its readings weighted by the skill
   * they were made at) moved by its comparisons with others of its kind. Null when there's nothing to go on.
   */
  /**
   * What fights say of a weapon: its own damage a blow in hit points, Scar's part and the foe's taken out
   * (combatlog.ts weaponDamage), and how many blows that rests on. Set by the app.
   */
  combatOf?: (it: Item) => { own: number; margin: number; blows: number } | null;
  private calib: { c: number; sd: number } | null | undefined;
  /**
   * How fights' damage lines up with the worth-based score: worth goes with hit × pen, damage with pen, so about twice
   * the log of the damage plus a constant, found from the weapons that have both (their middle). Null until two have.
   */
  private combatCalibration(): { c: number; sd: number } | null {
    if (this.calib !== undefined) return this.calib;
    this.calib = null;
    const d: number[] = [];
    for (const x of this.all) {
      if (x.slot !== 'weapon') continue;
      const ev = this.combatOf?.(x), b = this.baseStrength(x);
      if (ev && ev.blows >= 20 && b) d.push(b.score - 2 * Math.log2(ev.own));
    }
    if (d.length < 2) return this.calib;
    d.sort((a, b) => a - b);
    const c = d[Math.floor(d.length / 2)];
    const sd = Math.sqrt(d.reduce((s, x) => s + (x - c) ** 2, 0) / (d.length - 1));
    return (this.calib = { c, sd: Math.max(0.15, sd) });
  }

  /** Blows that have landed on Scar where he wore this piece of armour (set by the app, from the combat log). */
  armourBlowsOf?: (it: Item) => number;
  /** Battle tested: a weapon with 5+ blows struck with it (where its fights start to count in its strength), armour
   *  with 20+ blows landed on him where it was worn (where his armour class there counts as measured). Only these rank. */
  static readonly TESTED_WEAPON_BLOWS = 5;
  static readonly TESTED_ARMOUR_BLOWS = 20;
  /** Every blow landed with a weapon (set by the app): its fights, whether or not what each did is known. */
  weaponHitsOf?: (it: Item) => number;
  fightBlows(it: Item): number { return it.slot === 'weapon' ? this.weaponHitsOf?.(it) ?? this.combatOf?.(it)?.blows ?? 0 : it.slot === 'armour' ? this.armourBlowsOf?.(it) ?? 0 : 0; }
  battleTested(it: Item): boolean {
    return it.slot === 'weapon' ? this.fightBlows(it) >= Equipment.TESTED_WEAPON_BLOWS : it.slot === 'armour' ? this.fightBlows(it) >= Equipment.TESTED_ARMOUR_BLOWS : false;
  }

  /**
   * How good it is among its like: its worth-based strength (below), and for a weapon fought with, what the fights
   * measured, each by how sure it is. An hour of fights outweighs every appraisal; with none, the worth stands.
   */
  strength(it: Item, depth = 0): { score: number; margin: number } | null {
    if (depth === 0) {
      // (also anything outside the Codex it hangs on, like his skills: worked out afresh every half minute at least)
      if (Date.now() - this.strengthsAt > 30_000) { this.strengths.clear(); this.strengthsAt = Date.now(); }
      if (this.strengths.has(it.id)) return this.strengths.get(it.id)!;
      const r = this.strengthNow(it, 0);
      this.strengths.set(it.id, r);
      return r;
    }
    return this.strengthNow(it, depth);
  }
  private strengthNow(it: Item, depth: number): { score: number; margin: number } | null {
    // (worth is a maker's price: however sharply it's read, it says only roughly how a piece fights, never surer than
    // about ±40%; ±60% for a weapon with no comparison yet, whose to-hit and penetration are an even guess)
    const raw = this.baseStrength(it, depth);
    const floor = it.slot === 'weapon' ? (it.comparisons.length ? 0.5 : 0.7) : it.slot === 'armour' ? 0.5 : 0;
    const base = raw ? { score: raw.score, margin: Math.max(raw.margin, floor) } : null;
    if (it.slot !== 'weapon' || !this.combatOf) return base;
    const ev = this.combatOf(it), cal = this.combatCalibration();
    if (!ev || ev.blows < 5 || !cal || !(ev.own > 0) || !Number.isFinite(ev.margin)) return base; // (no usable measure: worth alone)
    // (how sure the fights are: their own spread; where the constant sits shifts every weapon alike, so it doesn't
    // muddy one against another)
    const cs = 2 * Math.log2(ev.own) + cal.c;
    const cm = Math.max(0.05, 2 * ev.margin / ev.own / Math.LN2);
    if (!base) return { score: cs, margin: cm };
    const p0 = 1 / base.margin ** 2, p1 = 1 / cm ** 2;
    return { score: (base.score * p0 + cs * p1) / (p0 + p1), margin: 1 / Math.sqrt(p0 + p1) };
  }

  /** Its strength from worth and comparisons alone. */
  baseStrength(it: Item, depth = 0): { score: number; margin: number } | null {
    // its worth (log2), and how sure
    const w = this.worth(it);
    let score = w ? Math.log2(w.cc) : NaN;
    const m0 = w ? w.margin : NaN;
    // comparisons: worth goes with hit × pen (armour's with ac squared), so a step in to-hit plus a step in damage
    // moves it by both; how much one counts is its real precision (compareSd)
    let prec = w ? 1 / (m0 * m0) : 0, sum = w ? prec * score : 0;
    for (const c of it.comparisons) {
      const o = this.get(c.other);
      const os = o && depth < 1 ? this.strength(o, depth + 1) : null;
      if (!os) continue;
      const sd = Math.sqrt(this.compareSd(it) ** 2 + os.margin ** 2);
      const p = 1 / (sd * sd);
      sum += p * (os.score + (c.hit + c.dmg)); prec += p;
    }
    if (!prec) return null;
    score = sum / prec;
    return { score, margin: 1 / Math.sqrt(prec) };
  }

  /** Is `a` likely better than `b` (same kind)? 'better' | 'worse' | 'unsure'. */
  judge(a: Item, b: Item): 'better' | 'worse' | 'unsure' {
    const direct = a.comparisons.filter(c => c.other === b.id);
    if (direct.length) { const n = direct.reduce((s, c) => s + c.hit + c.dmg, 0) / direct.length; if (n > 0.4) return 'better'; if (n < -0.4) return 'worse'; }
    const sa = this.strength(a), sb = this.strength(b);
    if (!sa || !sb) return 'unsure';
    const gap = sa.score - sb.score;
    if (gap > (sa.margin + sb.margin) * 0.6) return 'better';
    if (gap < -(sa.margin + sb.margin) * 0.6) return 'worse';
    return 'unsure';
  }
}

/** Items in "You get X, Y and Z from the corpse of …." */
/**
 * "You take a closer look at the bushes. They sparkle…", "You take a deep breath": taking that isn't picking
 * anything up. A real pickup is one sentence, and what's taken starts with a/an/the/some/a number or a name.
 */
export function notAPickup(what: string): boolean {
  const w = what.trim();
  if (/[.!?]\s+\S/.test(w)) return true; // (more than one sentence: a description going on)
  if (/^(?:an? |the )?(?:(?:closer|close|good|quick|long|careful|brief|deep|last|second|small|little|short|few) )*(?:look|looks|glance|peek|peep|breath|breaths|step|steps|moment|seat|sip|bite|swig|gulp|rest|nap|break|walk|stroll|chance|risk|turn|bow|stand|stance|aim|note|notice|hint|liking|fancy|pause|minute|second|while|deep breath)\b/i.test(w)) return true;
  return false;
}
export const LOOT = /^You (?:get|take|pick up|retrieve) (.+?)(?: from .+)?\.$/i; // (from a corpse, the ground, or his pack: "…from the leather backpack (open).")

/** "The grimacing male dwarf thunders: I could offer about 5 silver and 58 copper coins for your worn shortsword." */
export const OFFER = /\b(?:I (?:could|can|would|will) (?:offer|give|pay)(?: you)?|You would (?:get|receive|be paid)) (?:about |around |roughly )?(.+?) for (?:your |the |that )(.+?)\.?$/i;
/** The shop won't buy it: "The bone flute is not interesting." */
export const NOT_INTERESTING = /^The ([\w' -]+?) is not interesting\.?$/i;
