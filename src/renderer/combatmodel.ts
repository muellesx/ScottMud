// The combat model: what the fights say about weapons, foes and Scar, worked out from the fight records
// (combatlog.ts), the Codex's readings of things (equipment.ts), what "compare stats" said of a foe (npcs.ts) and
// the mudlib's arithmetic (mechanics.ts, each formula citing its file). Nothing here touches the window or the
// game: it's given what it needs to read, so it can be tested by itself.
//
// What it allows for, and how (std/combat/cbase.c unless said):
//  - Scar's strength and skill at the time of each fight (F_STR_FACTOR, F_PENMOD), from the fight's own context;
//  - the weapon's wear at the time (its appraisals, spread over the blows between them);
//  - the foe's armour where each blow landed (F_NEW_DAMAGE: stopped outright, or cut);
//  - a swing's chance to land (cb_tohit): hit class against the defender's skills, the DEX comparison, and how
//    loaded each is. Scar's load and whether he could see are in each fight's context, so a hit rate is read
//    through them (hitRate) instead of blaming the weapon for a full pack;
//  - a round with no fatigue left costing 1% of his hit points (combatlog.ts);
//  - a foe's special move taking the place of its round (heart_beat: special_attack returning true ends the round):
//    its ordinary blows and its special moves are measured apart and neither is counted twice.
// What it can't allow for, and says so in each estimate's note: how much of his load is bulk (the game shows weight
// and bulk as two words; only weight is kept), a foe's own load and blind combat, effects that change the round's
// length (F_SPEED_MOD), and anyone fighting beside him.

import type { CombatLog, FightContext, FightRecord } from './combatlog';
import type { Equipment, Item } from './equipment';
import { skillLevel, comparisonSteps } from './equipment';
import { solve, STEP_LN, type Fit, type Row } from './jointfit';
import type { Npcs } from './npcs';
import type { StatKey } from './stats';
import { type Estimate, estimate, combine, sureness } from './estimate';
import { penMod, strFactor, unarmedAttack, attackPen, meanBlow, penLoss, armourCut, conForHp, maxHp, hitChance, toHitTerm, defensiveToHit } from './mechanics';

export interface CombatModelDeps {
  log: () => CombatLog | undefined;
  equipment: () => Equipment | undefined;
  npcs: () => Npcs | undefined;
  /** One of Scar's stats now, as its word and meditation bound it. */
  stat: (k: StatKey) => { lo: number; hi: number } | null;
}

export interface FoeHp { hp: number; margin: number; con: number; est: Estimate; fights?: { hp: number; margin: number; blows: number; weapons: number }; compared?: { lo: number; hi: number } }
export interface HitRate {
  /** Swings counted (fights where misses were shown) and how many landed. */
  swings: number; hits: number;
  /** The share that landed, as fought. */
  raw: number;
  /** The share that would land with nothing carried and light to see by: what the weapon and the foe make of it, his load aside. */
  unloaded: Estimate;
  /** How loaded he was over those swings, on average (0–1), and whether any were in the dark. */
  load: number; dark: number;
}

/** (real minutes: a replay's clock runs hundreds of times faster) */
const REFIT_MS = 5 * 60_000;
/** How far a maker's price stands from sys/formulas.h (the weapons fought with: right on it on average), how far a weapon's to-hit and penetration differ, and how much copies of a kind of foe differ in hit points (all in logs). */
const PRICE_SLACK = 0.2, EVEN_SPLIT = 0.35, COPIES = 0.2;
/**
 * How far apart a piece's comparisons put it from each other one (ln), once a pair: comparing the same two again gives
 * the same step (their numbers haven't changed), so ten of them say no more than one.
 */
function tiesOf(it: Item, has: (id: string) => boolean): Map<string, Partial<Record<'hit' | 'dmg' | 'ac', { y: number; sd: number; half: number }>>> {
  const by = new Map<string, Record<'hit' | 'dmg' | 'ac', { y: number; half: number }[]>>();
  for (const c of it.comparisons) {
    if (c.other <= it.id || !has(c.other)) continue; // (each is on both entries: once)
    const s = comparisonSteps(c.text ?? '');
    if (!s) continue;
    const t = by.get(c.other) ?? { hit: [], dmg: [], ac: [] };
    for (const k of ['hit', 'dmg', 'ac'] as const) if (s[k] !== undefined) t[k].push({ y: Math.sign(k === 'dmg' ? c.dmg : c.hit) * STEP_LN[s[k]!].mid, half: STEP_LN[s[k]!].half });
    by.set(c.other, t);
  }
  // (copies near a cut-off fall now to one side, now the other: the middle of what they said. The game's draw: 8%)
  const mean = (xs: { y: number; half: number }[]) => xs.length ? { y: xs.reduce((a, x) => a + x.y, 0) / xs.length, half: xs.reduce((a, x) => a + x.half, 0) / xs.length, sd: 0.08 } : undefined;
  return new Map([...by].map(([k, t]) => [k, { hit: mean(t.hit), dmg: mean(t.dmg), ac: mean(t.ac) }]));
}
interface Joint { weapons: Map<string, { hit: Estimate; pen: Estimate; blows: number }>; foes: Map<string, Estimate> }

export class CombatModel {
  constructor(private d: CombatModelDeps) {}
  private get log() { return this.d.log(); }
  private get eq() { return this.d.equipment(); }
  private mid(k: StatKey): number | undefined { const b = this.d.stat(k); return b ? (b.lo + b.hi) / 2 : undefined; }

  /** Everything worked out from the fights is good until they change (or the app says something else did). */
  private stamp = -1;
  private jointCache: Joint | null = null;
  /** The fights moved on since it was fitted: fitted again, but no oftener than every few minutes (one fight among thousands hardly moves it). */
  private jointStale = false;
  private jointAt = 0;
  private armourCache: Map<string, Estimate> | null = null;
  private foeHpCache = new Map<string, FoeHp | null>();
  private wearCache = new Map<string, { key: string; at: number[]; cum: number[] }>();
  private fresh() { const len = this.log?.data.fights.length ?? 0; if (len !== this.stamp) { this.stamp = len; this.jointStale = true; this.foeHpCache.clear(); } }
  /** Something the fights are read through changed (a weapon's wear, a skill, a stat): worked out again. */
  dirty() { this.stamp = -1; this.wearCache.clear(); }

  /** Scar's strength now and his skill with a weapon, for fights whose record doesn't say. */
  scarNow() {
    const str = this.mid('strength');
    return { str: str === undefined ? undefined : Math.round(str), skill: (weapon: string) => { const it = this.eq?.find(weapon); const w = it ? this.eq!.weaponSkill(it) : undefined; return w ? skillLevel(w) ?? undefined : undefined; } };
  }
  private scarForFit() { const s = this.scarNow(); return s.str === undefined ? null : { str: this.mid('strength')!, skill: s.skill }; }

  /**
   * What a weapon's wear had taken off its penetration at a time (F_WEAPON_VALUE_REDUCE: dull and corroded), from its
   * wear log (each appraise or examine of it). The game dulls a weapon a landed blow at a time
   * (F_WEAPON_CONDITION_DULL), so between two readings the wear is spread over his landed blows with it between
   * them; after the last, it's the last; before the first, the first. A repair between two readings (the wear went
   * down): the earlier one's, until the later. 0 when no reading.
   */
  wearPen(gear: string, at: string): number {
    const it = this.eq?.find(gear);
    const log = it?.wear;
    if (!it || it.slot !== 'weapon' || !log?.length) return 0;
    const t = Date.parse(at);
    const loss = (w: { dull: number; corr: number }) => penLoss(w.dull, w.corr, it.damage);
    let i = log.length - 1;
    while (i >= 0 && Date.parse(log[i].at) > t) i--;
    if (i < 0) return loss(log[0]);
    const prev = log[i], next = log[i + 1];
    if (!next || next.dull + next.corr <= prev.dull + prev.corr) return loss(prev);
    const fights = this.log?.data.fights ?? [];
    const key = `${fights.length}:${log.length}`;
    let c = this.wearCache.get(gear);
    if (!c || c.key !== key) {
      const rs = fights.filter(r => r.dir === 'out' && r.gear === gear && r.hits).map(r => ({ t: Date.parse(r.at), n: r.hits })).sort((a, b) => a.t - b.t);
      let s = 0; c = { key, at: rs.map(r => r.t), cum: rs.map(r => (s += r.n)) };
      this.wearCache.set(gear, c);
    }
    const hitsBy = (tt: number) => { let lo = 0, hi = c!.at.length; while (lo < hi) { const m = (lo + hi) >> 1; if (c!.at[m] <= tt) lo = m + 1; else hi = m; } return lo ? c!.cum[lo - 1] : 0; };
    const t0 = Date.parse(prev.at), t1 = Date.parse(next.at);
    const span = hitsBy(t1) - hitsBy(t0);
    const frac = span > 0 ? (hitsBy(t) - hitsBy(t0)) / span : (t - t0) / Math.max(1, t1 - t0);
    return loss({ dull: prev.dull + (next.dull - prev.dull) * frac, corr: prev.corr + (next.corr - prev.corr) * frac });
  }

  /** A bare hand's pen: from his unarmed combat and strength (the mudlib's own numbers; only his STR band in doubt). */
  handPen(gear: string, str?: number): { pen: number; sd: number; skill: number } | null {
    const us = skillLevel(this.eq?.data.skills?.['unarmed combat']);
    const s = str ?? this.mid('strength');
    if (us === null || s === undefined) return null;
    const u = unarmedAttack(gear, us, s);
    return u ? { pen: u.pen, sd: u.pen * 0.05, skill: u.skill } : null;
  }
  /** A weapon's penetration as appraisals and comparisons put it, uncorrected, and its doubt. */
  appraisedPen(gear: string): { pen: number; sd: number } | null {
    const it = this.eq?.find(gear);
    if (!it || it.slot !== 'weapon') return null;
    const split = this.eq!.weaponSplit(it);
    if (split) return { pen: split.pen, sd: split.pen * (split.compares ? 0.2 : 0.35) };
    const w = this.eq!.worth(it);
    if (!w || w.cc <= 21) return null;
    const pen = Math.sqrt(w.cc - 20); // (hit and pen even: an even guess)
    return { pen, sd: pen * 0.5 };
  }
  /**
   * Every weapon and every foe he's fought, worked out together (jointfit.ts), in logs:
   *  - a weapon's worth: to-hit + penetration (sys/formulas.h; a maker may price it off the formula: give or take 20%);
   *  - a comparison of two weapons: their to-hits apart, and their penetrations;
   *  - his blows with a weapon on a kind of foe: its penetration (as his skill and strength then, its wear, and the
   *    foe's armour let it through) against the foe's maximum hit points. A weapon used beyond his skill says nothing
   *    more of itself (F_PENMOD): the fit sees that by how little the damage would change;
   *  - a bare hand's blows, whose penetration is the mudlib's own: the foe's hit points alone;
   *  - a foe's constitution as "compare stats" put it: its hit points (F_MAX_HP).
   * Fitted on his fights to 2026-12-30: foes' hit points foretold with their own comparison held back came within
   * about 20%, two thirds within their stated doubt, nine in ten within twice it.
   */
  private joint(): Joint {
    this.fresh();
    if (this.jointCache && !(this.jointStale && performance.now() - this.jointAt > REFIT_MS)) return this.jointCache;
    this.jointStale = false; this.jointAt = performance.now(); this.armourCache = null;
    const learnt = new Map<string, number | null>(), found = new Map<string, Item | undefined>(), acs = new Map<string, number>();
    const memo = <K, V>(m: Map<K, V>, k: K, f: () => V): V => { if (!m.has(k)) m.set(k, f()); return m.get(k)!; };
    const log = this.log, E = this.eq, N = this.d.npcs(), scar = this.scarForFit();
    interface Part { n: number; skill: number; str: number; ac: number; wear: number; hand?: number }
    const pairs = new Map<string, { w: string | null; foe: string; pct: number; parts: Part[] }>();
    for (const r of log?.data.fights ?? []) {
      if (r.dir !== 'out' || !r.hits) continue;
      const str = r.ctx?.str ?? scar?.str;
      if (str === undefined) continue;
      const hand = this.handPen(r.gear, str), it = hand ? undefined : memo(found, r.gear, () => E?.find(r.gear));
      if (!hand && it?.slot !== 'weapon') continue;
      const skill = hand?.skill ?? r.ctx?.skill ?? scar?.skill(r.gear);
      if (skill === undefined) continue;
      // (a weapon's own blows count at what each has been learnt to do, or not at all)
      let n = r.hits - r.absorbed, pct = r.dmg;
      for (const [k, c] of Object.entries(r.custom ?? {})) { const d = memo(learnt, k, () => log!.learntDamage(k)); if (d === null) n -= c; else pct += c * d; }
      if (n <= 0 || pct <= 0) continue;
      let ac = 0, at = 0;
      for (const [where, x] of Object.entries(r.locs ?? {})) { ac += memo(acs, `${r.foe}|${where}`, () => this.foeAcAt(r.foe, where) ?? 0) * x.n; at += x.n; }
      const key = `${hand ? '' : it!.id}|${r.foe}`;
      const p = pairs.get(key) ?? { w: hand ? null : it!.id, foe: r.foe, pct: 0, parts: [] };
      p.pct += pct; p.parts.push({ n, skill, str, ac: at ? ac / at : 0, wear: hand ? 0 : this.wearPen(r.gear, r.at), ...(hand ? { hand: hand.pen } : {}) });
      pairs.set(key, p);
    }
    const all = (E?.all ?? []).filter(x => x.slot === 'weapon');
    const used = new Set([...pairs.values()].map(p => p.w));
    const into = all.filter(x => x.comparisons.length || used.has(x.id)), inFit = new Set(into.map(x => x.id));
    // what doesn't change from round to round
    const base: Row[] = [], pen = new Map<string, number>();
    for (const it of into) {
      const w = E!.worth(it), L = Math.log(Math.max(2, (w?.cc ?? 900) - 20));
      base.push({ of: [[`h:${it.id}`, 1], [`p:${it.id}`, 1]], y: L, sd: w ? Math.hypot(w.margin * Math.LN2, PRICE_SLACK) : 1.5, tag: w ? 'worth' : 'prior' });
      base.push({ of: [[`h:${it.id}`, 1], [`p:${it.id}`, -1]], y: 0, sd: EVEN_SPLIT, tag: 'prior' });
      pen.set(it.id, L / 2);
      for (const [other, t] of tiesOf(it, x => inFit.has(x))) for (const k of ['hit', 'dmg'] as const) if (t[k]) base.push({ of: [[`${k === 'hit' ? 'h' : 'p'}:${it.id}`, 1], [`${k === 'hit' ? 'h' : 'p'}:${other}`, -1]], ...t[k]!, tag: 'compared' });
    }
    for (const foe of new Set([...pairs.values()].map(p => p.foe))) {
      base.push({ of: [[`f:${foe}`, 1]], y: Math.log(500), sd: 1.2, tag: 'prior' });
      const n = this.kind(foe), con = n ? N!.estimates(n)?.stats.constitution : undefined;
      if (con?.n) { const hp = maxHp(con.value); if (hp > 20) base.push({ of: [[`f:${foe}`, 1]], y: Math.log(hp), sd: Math.min(1, Math.hypot(COPIES, con.sd * 25 / hp)), tag: 'con' }); }
    }
    let fit: Fit = { at: new Map() };
    const blows = new Map<string, number>(), tells = new Map<string, number>();
    // (what a blow does isn't quite a straight line in the weapon's penetration: solved, then again from there)
    for (let round = 0; round < 4 && base.length; round++) {
      const rows = [...base];
      blows.clear(); tells.clear();
      for (const p of pairs.values()) {
        if (p.w !== null && !inFit.has(p.w)) continue;
        const x0 = p.w ? pen.get(p.w)! : 0;
        const did = (x: number) => p.parts.reduce((s, q) => s + q.n * meanBlow(attackPen(Math.max(1, (q.hand ?? Math.exp(x)) - q.wear), q.skill, q.str), q.ac), 0);
        const b = did(x0), lo = did(x0 - 0.2), hi = did(x0 + 0.2);
        if (!(b > 0) || !(lo > 0)) continue;
        const slope = p.w ? (Math.log(hi) - Math.log(lo)) / 0.4 : 0;
        const n = p.parts.reduce((s, q) => s + q.n, 0);
        rows.push({ of: p.w ? [[`f:${p.foe}`, 1], [`p:${p.w}`, -slope]] : [[`f:${p.foe}`, 1]], y: Math.log(100 * b / p.pct) - slope * x0, sd: Math.hypot(0.6 / Math.sqrt(n), 0.2), tag: 'blows' });
        blows.set(`f:${p.foe}`, (blows.get(`f:${p.foe}`) ?? 0) + n);
        if (p.w) { blows.set(p.w, (blows.get(p.w) ?? 0) + n); tells.set(p.w, (tells.get(p.w) ?? 0) + n * slope); }
      }
      fit = solve(rows, k => k.startsWith('f:'));
      for (const k of pen.keys()) pen.set(k, Math.max(1, Math.min(6, fit.at.get(`p:${k}`)!.x)));
    }
    const est = (k: string, n: number, source: Estimate['source'], note?: string) => { const v = fit.at.get(k); return v ? estimate(Math.exp(v.x), Math.exp(v.x) * v.sd, n, source, note) : null; };
    const weapons: Joint['weapons'] = new Map();
    for (const it of into) {
      const n = blows.get(it.id) ?? 0, telling = (tells.get(it.id) ?? 0) >= 10;
      const pe = est(`p:${it.id}`, telling ? n : it.readings.length + it.comparisons.length, telling ? 'measured' : 'appraised', n >= 20 && !telling ? 'his skill with it in those fights was under its penetration, so his blows can\'t show all of it' : undefined);
      const hi = est(`h:${it.id}`, it.readings.length + it.comparisons.length, 'appraised');
      if (pe && hi) weapons.set(it.id, { hit: hi, pen: pe, blows: n });
    }
    const foes: Joint['foes'] = new Map();
    for (const k of fit.at.keys()) if (k.startsWith('f:') && (blows.get(k) ?? 0) >= 5) foes.set(k.slice(2), est(k, blows.get(k)!, 'measured', this.limits(k.slice(2)))!);
    return (this.jointCache = { weapons, foes });
  }
  /** The NPC a foe's fights are filed under; for a kind of several entries, the one sized up most. */
  private kind(foe: string) { const N = this.d.npcs(); return N?.get(foe) ?? N?.ofKind(foe).sort((a, b) => (b.appraisals?.length ?? 0) - (a.appraisals?.length ?? 0))[0]; }
  /** A weapon's to-hit and penetration, each with its doubt: from everything (joint), or its worth alone, split evenly. */
  weapon(it: Item): { hit: Estimate; pen: Estimate; blows: number } | null {
    if (it.slot !== 'weapon') return null;
    const j = this.joint().weapons.get(it.id);
    if (j) return j;
    const w = this.eq?.worth(it);
    if (!w || w.cc <= 21) return null;
    const v = Math.sqrt(w.cc - 20), e = estimate(v, v * Math.hypot((w.margin ?? 0.15) * Math.LN2, PRICE_SLACK, EVEN_SPLIT) / 2, it.readings?.length ?? 0, 'appraised', 'never compared with another weapon: split evenly between to-hit and penetration');
    return { hit: e, pen: e, blows: 0 };
  }
  /** Each piece of armour's class: its worth (sys/formulas.h), its comparisons, and how often it stopped a blow (cb_hit_me), together. */
  armour(it: Item): Estimate | null {
    if (it.slot !== 'armour') return null;
    this.joint(); // (as old as the rest)
    this.armourCache ??= this.armourFit();
    return this.armourCache.get(it.id) ?? null;
  }
  private armourFit(): Map<string, Estimate> {
    const E = this.eq, out = new Map<string, Estimate>();
    if (!E?.all) return out;
    // (landed blows by piece: Scar's own, as his fights filed them, and those foes wore)
    const took = new Map<string, { n: number; stops: number }>();
    const add = (name: string, n: number, stops: number) => { const it = E.find(name); if (!it) return; const t = took.get(it.id) ?? { n: 0, stops: 0 }; t.n += n; t.stops += stops; took.set(it.id, t); };
    const foes = new Set<string>();
    for (const r of this.log?.data.fights ?? []) { if (r.dir === 'in' && r.hits) add(r.gear, r.hits, r.absorbed); else if (r.dir === 'out') foes.add(r.foe); }
    for (const f of foes) { const ac = this.log!.foeAcAt(f), worn = this.log!.armourOf(f); for (const [where, piece] of Object.entries(worn)) { const a = ac[where]; if (a) add(piece, a.blows, a.ac * a.blows / 200); } }
    const rows: Row[] = [], pieces = E.all.filter(x => x.slot === 'armour');
    const known = new Map(pieces.map(it => [it.id, E.combat(it)] as const).filter(([, c]) => c && c.value >= 1));
    const measured = new Set<string>();
    for (const [id, c] of known) {
      rows.push({ of: [[id, 1]], y: Math.log(c!.value), sd: Math.max(0.12, Math.log(Math.max(c!.hi, 1) / Math.max(c!.lo, 0.5)) / 2), tag: 'worth' });
      const t = took.get(id);
      if (t && t.stops >= 5) { const p = t.stops / t.n; measured.add(id); rows.push({ of: [[id, 1]], y: Math.log(200 * p), sd: Math.hypot(Math.sqrt((1 - p) / t.stops), 0.12), tag: 'stops' }); }
      for (const [other, t] of tiesOf(E.get(id)!, x => known.has(x))) if (t.ac) rows.push({ of: [[id, 1], [other, -1]], ...t.ac, tag: 'compared' });
    }
    const tied = new Set(rows.filter(r => r.of.length > 1).flatMap(r => r.of.map(([k]) => k)));
    const fit = solve(rows, k => !tied.has(k));
    for (const [id, v] of fit.at) { const t = took.get(id); out.set(id, estimate(Math.exp(v.x), Math.exp(v.x) * Math.max(0.08, v.sd), measured.has(id) ? t!.n : E.get(id)!.readings.length, measured.has(id) ? 'measured' : 'appraised')); }
    return out;
  }
  /** A weapon's penetration as his fights measured it, for the Codex: null until enough blows told something of it. */
  measuredPen(name: string): { pen: number; sd: number; appraised: number; blows: number } | null {
    const it = this.eq?.find(name), w = it ? this.weapon(it) : null, ap = this.appraisedPen(name);
    return w && ap && w.pen.source === 'measured' ? { pen: w.pen.value, sd: w.pen.sd, appraised: ap.pen, blows: w.blows } : null;
  }
  /** A weapon's penetration for the fight arithmetic, and its doubt: a bare hand's from the mudlib, a weapon's from everything known of it. */
  penOf(gear: string, str?: number): { pen: number; sd: number; skill?: number } | null {
    const h = this.handPen(gear, str);
    if (h) return h;
    const it = this.eq?.find(gear), w = it ? this.weapon(it) : null;
    return w ? { pen: w.pen.value, sd: w.pen.sd } : null;
  }
  /** The same, as an estimate that says where it came from. */
  pen(gear: string): Estimate | null {
    const h = this.handPen(gear);
    if (h) return estimate(h.pen, h.sd, 0, 'mudlib');
    const it = this.eq?.find(gear);
    return it ? this.weapon(it)?.pen ?? null : null;
  }

  /** The armour class a foe has where a blow landed: as its armour stopped Scar's blows there (20 or more), else its piece's Codex entry. */
  foeAcAt(foe: string, where: string): number | null {
    const m = this.log?.foeAcAt(foe)[where];
    if (m && m.blows >= 20) return m.ac;
    const piece = this.log?.armourOf(foe)[where];
    const a = piece ? this.eq?.find(piece) : undefined;
    const cb = a ? this.eq!.combat(a) : null;
    return cb ? cb.value : m?.ac ?? null;
  }

  /**
   * A foe's maximum hit points, both ways: F_MAX_HP from its CON as "compare stats" put it against Scar's, and what
   * his blows did to it (combatlog.ts foeHp; `except` leaves out the weapon being judged), each by how sure it is.
   */
  foeHp(foe: string, except?: string): FoeHp | null {
    this.fresh();
    const key = `${foe}|${except ?? ''}`;
    if (this.foeHpCache.has(key)) return this.foeHpCache.get(key)!;
    const N = this.d.npcs();
    const n = this.kind(foe);
    const con = n ? N!.statOf(n, 'constitution') : null;
    const joint = except ? undefined : this.joint().foes.get(foe);
    const fights = this.log?.foeHp(foe, { pen: (g, s) => this.penOf(g, s), acAt: (f, w) => this.foeAcAt(f, w), attackPen, meanBlow, except, wear: (g, at) => this.wearPen(g, at), scar: this.scarForFit() }) ?? null;
    const parts: Estimate[] = [];
    if (con) { const lo = maxHp(con.lo), hi = maxHp(con.hi), mid = (lo + hi) / 2; parts.push(estimate(mid, Math.max(mid * COPIES, (hi - lo) / Math.sqrt(12)), n!.appraisals?.length ?? 0, 'appraised')); }
    if (fights && fights.blows >= 5) parts.push(estimate(fights.hp, Math.max(fights.margin, fights.hp * 0.05), fights.blows, 'measured', this.limits(foe)));
    // (all together, where there are fights; a weapon being judged by them left out: the two put side by side)
    const est = joint ?? combine(parts);
    const out = est ? { hp: est.value, margin: est.sd, con: conForHp(est.value), est, ...(fights && fights.blows >= 5 ? { fights } : {}), ...(con ? { compared: con } : {}) } : null;
    this.foeHpCache.set(key, out);
    return out;
  }
  /** A foe's maximum hit points (both ways, above): for fights' damage in hit points. */
  foeMaxHp(foe: string, except?: string): number | null { return this.foeHp(foe, except)?.hp ?? null; }

  /** What some of a foe's fight records don't say (replayed from old logs), for its estimates' notes. */
  private limits(foe: string, gear?: string): string | undefined {
    const notes = new Set<string>();
    for (const r of this.log?.data.fights ?? []) if (r.foe === foe && (!gear || r.gear === gear) && r.limited) notes.add(r.limited);
    return notes.size ? [...notes].join('; ') : undefined;
  }

  /**
   * How often Scar's swings with a weapon land on a kind of foe, read through what he was at the time (cb_tohit).
   * Each fight's context gives the part of the to-hit that isn't the weapon's or the foe's doing: how loaded he was
   * (a quarter of his weight encumbrance comes off) and whether he could see. One number is left unknown, the foe's
   * defence against this weapon, and it's the one that best explains every fight's hits and misses together; from
   * it, the rate with nothing carried. Only fights where the game showed misses count (gagmisses off).
   */
  hitRate(gear: string, foe: string): HitRate | null {
    const g = gear.toLowerCase();
    const rs = (this.log?.data.fights ?? []).filter(r => r.dir === 'out' && r.gear === g && r.foe === foe && r.misses && r.swings > 0);
    const swings = rs.reduce((s, r) => s + r.swings, 0), hits = rs.reduce((s, r) => s + r.hits, 0);
    if (swings < 10) return null;
    const it = this.eq?.find(gear);
    const split = it ? this.eq!.weaponSplit(it) : null;
    const hand = this.handPen(gear);
    // the attack's hit class: the weapon's as the Codex has it (a bare hand's from the mudlib: F_UNARMED_HIT is near its pen)
    const wchit = split?.hit ?? (hand ? hand.pen : this.appraisedPen(gear)?.pen ?? 30);
    const N = this.d.npcs(), n = N?.get(foe);
    const foeDex = n ? N!.statOf(n, 'dexterity') : null;
    const term = (c: FightContext | undefined, load: number) => { const dex = c?.dex ?? this.mid('dexterity'); return dex !== undefined && foeDex ? toHitTerm(dex, (foeDex.lo + foeDex.hi) / 2, load * 100, 0) : -(load * 100) / 4; };
    // (in the dark with no blind combat known: taken as a quarter of his hit class, the skill's start for most)
    const p = (r: FightRecord | null, def: number, load: number, dark: boolean) => hitChance(wchit, def, term(r?.ctx, load), dark ? { attacker: 25 } : undefined);
    const ll = (def: number) => rs.reduce((s, r) => { const q = Math.min(1 - 1e-6, Math.max(1e-6, p(r, def, r.ctx?.load ?? 0, !!r.ctx?.dark))); return s + r.hits * Math.log(q) + (r.swings - r.hits) * Math.log(1 - q); }, 0);
    // the foe's defence (as cb_tohit rolls it: F_DEFENSIVE_TOHIT_MODIFIER of its skills), the likeliest value
    let lo = defensiveToHit(0), hi = defensiveToHit(300);
    for (let i = 0; i < 50; i++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (ll(a) < ll(b)) lo = a; else hi = b; }
    const def = (lo + hi) / 2;
    const un = p(null, def, 0, false);
    const load = rs.reduce((s, r) => s + (r.ctx?.load ?? 0) * r.swings, 0) / swings, dark = rs.reduce((s, r) => s + (r.ctx?.dark ? r.swings : 0), 0) / swings;
    const notes = [this.limits(foe, g), rs.some(r => r.ctx?.load === undefined) ? 'his load not known for some fights' : '', foeDex ? '' : 'the foe\'s DEX not compared', 'his bulk and the foe\'s own load aren\'t known'].filter(Boolean).join('; ');
    return { swings, hits, raw: hits / swings, unloaded: estimate(un, Math.sqrt(Math.max(un * (1 - un), 0.01) / swings), swings, 'measured', notes), load, dark };
  }

  /**
   * How many of Scar's landed blows with a weapon kill a kind of foe: from his fights with that weapon against it
   * (the share of its health a landed blow took, its armour's stops counted in), once there are ten blows; else
   * predicted from its maximum hit points and the weapon's damage a blow as he delivers it today (what his fights
   * with it measured, else its penetration), less what its armour stops and cuts.
   */
  blowsToKill(foe: string, gear: string): { blows: number; landed: number; sure: number; how: 'fights' | 'predicted'; est: Estimate } | null {
    const seen = this.log?.record(gear, 'out').find(r => r.foe === foe);
    if (seen && seen.blows >= 10 && seen.perHit > 0) {
      const e = estimate(100 / seen.perHit, (100 / seen.perHit) * (seen.margin / seen.perHit), seen.blows, 'measured', this.limits(foe, gear.toLowerCase()));
      return { blows: e.value, landed: seen.blows, sure: Math.round(100 * sureness(e)), how: 'fights', est: e };
    }
    const it = this.eq?.find(gear);
    const hp = this.foeHp(foe);
    if (!it || !hp) return null;
    const str = this.d.stat('strength'), sk = skillLevel(this.eq!.weaponSkill(it));
    let per = this.weaponFights(it)?.now ?? null, rel = 0.35;
    if (per === null) { const p = this.penOf(gear); if (!p || !str || sk === null) return null; per = meanBlow(attackPen(p.pen, sk, (str.lo + str.hi) / 2)); rel = Math.max(rel, p.sd / p.pen); }
    // its armour where his blows land, as many as landed there
    const acs = Object.values(this.log?.foeAcAt(foe) ?? {}), tot = acs.reduce((s, x) => s + x.blows, 0);
    const ac = tot ? acs.reduce((s, x) => s + x.ac * x.blows, 0) / tot : 0;
    const landedHp = per * (1 - ac / 200) * armourCut(ac);
    if (!(landedHp > 0)) return null;
    const doubt = Math.sqrt(rel ** 2 + (hp.margin / hp.hp) ** 2);
    const e = estimate(hp.hp / landedHp, (hp.hp / landedHp) * doubt, seen?.blows ?? 0, hp.est.source === 'measured' ? 'measured' : 'mudlib', hp.est.note);
    return { blows: e.value, landed: seen?.blows ?? 0, sure: Math.round(100 * sureness(e)), how: 'predicted', est: e };
  }

  /** A weapon's damage from fights, Scar's part and the foe's taken out (combatlog.ts weaponDamage). */
  weaponFights(it: Item) {
    const log = this.log, E = this.eq;
    if (!log || !E || it.slot !== 'weapon') return null;
    const w = E.worth(it), split = E.weaponSplit(it);
    const pen = split?.pen ?? (w ? Math.sqrt(Math.max(1, w.cc - 20)) : null);
    const str = this.d.stat('strength'), sk = skillLevel(E.weaponSkill(it));
    return log.weaponDamage(it.name, {
      foeMaxHp: (f, x) => this.foeMaxHp(f, x), pen, penMod, strFactor,
      acAt: (f, wh) => this.foeAcAt(f, wh),
      scar: str && sk !== null ? { str: (str.lo + str.hi) / 2, skill: sk } : null,
    });
  }
}
