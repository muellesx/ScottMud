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
import { skillLevel } from './equipment';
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

export class CombatModel {
  constructor(private d: CombatModelDeps) {}
  private get log() { return this.d.log(); }
  private get eq() { return this.d.equipment(); }
  private mid(k: StatKey): number | undefined { const b = this.d.stat(k); return b ? (b.lo + b.hi) / 2 : undefined; }
  private scarStats() { const out: Partial<Record<StatKey, { lo: number; hi: number }>> = {}; for (const k of ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'discipline'] as StatKey[]) { const b = this.d.stat(k); if (b) out[k] = b; } return out; }

  /** Everything worked out from the fights is good until they change (or the app says something else did). */
  private stamp = -1;
  private penScaleCache: { per: Map<string, { s: number; blows: number }>; all: { s: number; n: number; spread: number } | null } | null = null;
  private foeHpCache = new Map<string, FoeHp | null>();
  private wearCache = new Map<string, { key: string; at: number[]; cum: number[] }>();
  private fresh() { const len = this.log?.data.fights.length ?? 0; if (len !== this.stamp) { this.stamp = len; this.penScaleCache = null; this.foeHpCache.clear(); } }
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
   * How far appraisals put each weapon's penetration off, by the bare-hand yardstick: on a kind of foe whose maximum
   * hit points Scar's fists and feet have pinned (30 or more of their blows: their pen is the mudlib's own), what a
   * weapon's blows did there in hit points against what its appraised pen predicts. Per weapon fought with on such
   * foes (20 or more blows there), and for the rest the middle one's, with their spread as doubt (one weapon's odd
   * price, a cutlass priced at three times its bite, mustn't move every other).
   */
  penScales() {
    this.fresh();
    if (this.penScaleCache) return this.penScaleCache;
    const log = this.log;
    const per = new Map<string, { s: number; blows: number }>();
    const scar = this.scarForFit();
    const base = { acAt: (f: string, w: string) => this.foeAcAt(f, w), attackPen, meanBlow, scar, wear: (g: string, at: string) => this.wearPen(g, at) };
    const foes = new Set((log?.data.fights ?? []).filter(r => r.dir === 'out' && /\b(?:fist|foot)$/.test(r.gear)).map(r => r.foe));
    const acc = new Map<string, { logS: number; w: number; blows: number }>();
    for (const f of foes) {
      const hands = log!.foeHp(f, { ...base, pen: (g, st) => this.handPen(g, st) });
      if (!hands || hands.blows < 30) continue;
      for (const g of new Set(log!.data.fights.filter(r => r.dir === 'out' && r.foe === f).map(r => r.gear))) {
        const ap = this.appraisedPen(g);
        if (!ap) continue;
        const byIt = log!.foeHp(f, { ...base, pen: x => (x === g ? ap : null) });
        if (!byIt || byIt.blows < 20) continue;
        // what one of its blows should do for the foe's hit points to come out as the hands say: the pen that does that
        const sk = scar?.skill(g) ?? 30, st = scar?.str ?? 40;
        const want = meanBlow(attackPen(ap.pen, sk, st)) * hands.hp / byIt.hp;
        let lo = 0.2, hi = 3;
        for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (meanBlow(attackPen(ap.pen * m, sk, st)) < want) lo = m; else hi = m; }
        const sc = (lo + hi) / 2, w = Math.min(hands.blows, byIt.blows);
        if (sc < 0.21 || sc > 2.9) continue; // (at the search's edge: something else is wrong with those fights)
        const a = acc.get(g) ?? { logS: 0, w: 0, blows: 0 };
        a.logS += w * Math.log(sc); a.w += w; a.blows += byIt.blows; acc.set(g, a);
      }
    }
    for (const [g, a] of acc) per.set(g, { s: Math.exp(a.logS / a.w), blows: a.blows });
    // (for the rest: the middle weapon's, and how far they spread, as doubt; one weapon's odd price doesn't move it)
    const ls = [...per.values()].map(x => Math.log(x.s)).sort((a, b) => a - b);
    const mid = ls.length ? ls[Math.floor(ls.length / 2)] : 0;
    const spread = ls.length > 1 ? Math.sqrt(ls.reduce((t, x) => t + (x - mid) ** 2, 0) / (ls.length - 1)) : 0.3;
    return (this.penScaleCache = { per, all: ls.length ? { s: Math.exp(mid), n: ls.length, spread } : null });
  }
  /** A weapon's penetration as his fights measured it (the bare-hand yardstick), for the Codex: null until measured. */
  measuredPen(name: string): { pen: number; appraised: number; blows: number } | null {
    const ap = this.appraisedPen(name), own = this.penScales().per.get(name.toLowerCase());
    return ap && own && Number.isFinite(own.s) ? { pen: ap.pen * own.s, appraised: ap.pen, blows: own.blows } : null;
  }
  /**
   * A weapon's penetration for the fight arithmetic, and its doubt: a bare hand's from the mudlib; a weapon's as
   * appraised, corrected by the bare-hand yardstick (its own where measured, else all weapons' together).
   */
  penOf(gear: string, str?: number): { pen: number; sd: number; skill?: number } | null {
    const h = this.handPen(gear, str);
    if (h) return h;
    const ap = this.appraisedPen(gear);
    if (!ap) return null;
    const sc = this.penScales(), own = sc.per.get(gear.toLowerCase());
    if (own && Number.isFinite(own.s)) return { pen: ap.pen * own.s, sd: ap.pen * own.s * 0.1 };
    if (sc.all) { const pen = ap.pen * sc.all.s; return { pen, sd: pen * Math.hypot(ap.sd / ap.pen, sc.all.spread) }; }
    return ap;
  }
  /** The same, as an estimate that says where it came from. */
  pen(gear: string): Estimate | null {
    const h = this.handPen(gear);
    if (h) return estimate(h.pen, h.sd, 0, 'mudlib');
    const ap = this.appraisedPen(gear);
    if (!ap) return null;
    const own = this.penScales().per.get(gear.toLowerCase());
    const p = this.penOf(gear)!;
    return own && Number.isFinite(own.s) ? estimate(p.pen, p.sd, own.blows, 'measured') : estimate(p.pen, p.sd, 0, 'appraised', this.penScales().all ? undefined : 'no weapon measured against bare hands yet');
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
    const n = N?.get(foe);
    const con = n ? N!.statOf(n, 'constitution', this.scarStats()) : null;
    const fights = this.log?.foeHp(foe, { pen: (g, s) => this.penOf(g, s), acAt: (f, w) => this.foeAcAt(f, w), attackPen, meanBlow, except, wear: (g, at) => this.wearPen(g, at), scar: this.scarForFit() }) ?? null;
    const parts: Estimate[] = [];
    if (con) { const lo = maxHp(con.lo), hi = maxHp(con.hi), mid = (lo + hi) / 2; parts.push(estimate(mid, Math.max(mid * 0.1, (hi - lo) / Math.sqrt(12)), 0, 'mudlib')); }
    if (fights && fights.blows >= 5) parts.push(estimate(fights.hp, Math.max(fights.margin, fights.hp * 0.05), fights.blows, 'measured', this.limits(foe)));
    const est = combine(parts);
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
    const foeDex = n ? N!.statOf(n, 'dexterity', this.scarStats()) : null;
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
