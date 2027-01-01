// Every number the game turns on and never says, gathered in one shape: Scar's, an NPC's, a weapon's, a piece of
// armour's. Nothing is worked out here that isn't somewhere else: this asks each part for what it has (stats.ts,
// npcs.ts, combatmodel.ts, equipment.ts, xpmeter.ts), puts it through the mudlib's formulas where one follows from
// another, and says of each how far off it may be and what it rests on. One with nothing known is listed all the same,
// with what would tell.

import { type Estimate, estimate, fromBand } from './estimate';
import { capacityKg, encBand, fleeAt, hpPerTick, manaPerTick, maxFatigue, maxHp, maxMana, statToExp, attackPen, meanBlow } from './mechanics';
import { STAT_KEYS, STAT_SHORT, type StatKey, type StatRange } from './stats';
import { skillLevel, type Equipment, type Item } from './equipment';
import type { Npc, Npcs } from './npcs';
import type { MobFacts } from './npcsview';
import type { CombatModel } from './combatmodel';

export interface Figure {
  key: string; label: string; est: Estimate | null; unit?: string;
  /** Where it comes from, in a sentence (its tooltip). For one not known: what would tell. */
  how: string;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
/** An estimate through a formula that rises (or falls) steadily: its middle, and its doubt by the formula's slope there. */
export function through(e: Estimate, f: (x: number) => number, source = e.source): Estimate {
  const d = Math.max(e.sd, 1e-3);
  return estimate(f(e.value), e.sd === 0 ? 0 : Math.abs(f(e.value + d) - f(Math.max(0, e.value - d))) / 2, e.n, source, e.note);
}
const ladderBand = (i: number, n: number): [number, number] => [i / n, (i + 1) / n];

export interface ScarSource {
  ranges: StatRange[];
  /** A vital's word as a place on its ladder: [step, steps]. */
  vital: (key: string) => [number, number] | null;
  encumbrance?: string;
  /** What his things weigh, added up (kg), and how many of them were never weighed. */
  carried?: { kg: number; unweighed: number } | null;
  brute?: { word: string; b: number } | null;
  tax?: { guild: string; pct: number | null; sd?: number; readings: number; given: boolean } | null;
  skills: Record<string, string>;
  /** His armour class where blows land, as his fights measured it (and as his pieces add up). */
  ac: { place: string; measured: { ac: number; margin: number; blows: number } | null; worn: Estimate | null }[];
}

export function scarFigures(s: ScarSource): Figure[] {
  const out: Figure[] = [];
  const stat = new Map<StatKey, Estimate>();
  for (const k of STAT_KEYS) {
    const r = s.ranges.find(x => x.stat === k);
    // (whole numbers lo to hi, each as likely)
    const e = r ? estimate((r.lo + r.hi) / 2, r.hi > r.lo ? Math.sqrt(((r.hi - r.lo + 1) ** 2 - 1) / 12) : 0, 1, 'appraised') : null;
    if (e) stat.set(k, e);
    out.push({ key: k, label: cap(k), est: e, how: r ? `"${r.word}"${r.fifth !== undefined ? ' and what meditating said of the next step: a fifth of it' : ': meditate, and it narrows to a fifth of the step'}, so ${r.lo} to ${r.hi} (sys/state_desc.h). A herb or spell that raises it for now is in it.` : 'Not known: type "stats".' });
  }
  const from = (k: StatKey, f: (x: number) => number) => { const e = stat.get(k); return e ? through(e, f, 'mudlib') : null; };
  const all = STAT_KEYS.map(k => stat.get(k)).filter((e): e is Estimate => !!e);
  if (all.length === 6) {
    out.push({ key: 'average', label: 'Average of his stats', est: estimate(all.reduce((t, e) => t + e.value, 0) / 6, Math.sqrt(all.reduce((t, e) => t + e.sd ** 2, 0)) / 6, 1, 'mudlib'), how: 'What a kill\'s experience goes by (std/living/combat.c).' });
    // (a stat of 52 is anywhere from what 52 costs to what 53 does)
    const ex = all.map(e => fromBand(statToExp(e.value - e.sd * Math.sqrt(3)), statToExp(e.value + e.sd * Math.sqrt(3) + 1), 'mudlib'));
    const xp = estimate(ex.reduce((t, e) => t + e.value, 0), Math.sqrt(ex.reduce((t, e) => t + e.sd ** 2, 0)), 1, 'mudlib');
    out.push({ key: 'xp', label: 'Experience', est: xp, how: 'What his six stats cost, added up: every point he has is in one of them (std/living/stats.c update_acc_exp; F_STAT_TO_EXP). Too high while a herb or spell raises a stat.' });
    if (s.brute) {
      const cb = xp.value * s.brute.b;
      out.push({ key: 'xp-combat', label: 'Experience from combat', est: estimate(cb, Math.hypot(xp.sd * s.brute.b, xp.value * 0.02), 1, 'mudlib'), how: `His experience times his brutality ("${s.brute.word}").` });
    }
  }
  const health = from('constitution', maxHp), mana = from('intelligence', maxMana), fatigue = from('constitution', maxFatigue), carry = from('strength', capacityKg);
  const part = (max: Estimate | null, key: string) => { const v = s.vital(key); if (!max || !v) return null; const [a, b] = ladderBand(...v); return estimate(max.value * (a + b) / 2, Math.hypot(max.value * (b - a) / Math.sqrt(12), max.sd * (a + b) / 2), 1, 'appraised'); };
  out.push({ key: 'hp', label: 'Hit points, most', est: health, how: 'CON × 25 - 125 (F_MAX_HP).' });
  out.push({ key: 'hp-now', label: 'Hit points now', est: part(health, 'health'), how: 'The health word is one of fifteen even steps of his most.' });
  out.push({ key: 'hp-tick', label: 'Hit points healed every 20 s', est: from('constitution', c => hpPerTick(c)), how: 'F_HEAL_FORMULA, sober.' });
  out.push({ key: 'mana', label: 'Mana, most', est: mana, how: 'INT × 10 / 3 + 90 (F_MAX_MANA).' });
  out.push({ key: 'mana-now', label: 'Mana now', est: part(mana, 'mana'), how: 'The mana word is one even step of his most.' });
  const sc = skillLevel(s.skills.spellcraft);
  out.push({ key: 'mana-tick', label: 'Mana back every 20 s', est: sc === null ? null : from('wisdom', w => manaPerTick(w, sc)), how: 'F_MANA_HEAL_FORMULA, from WIS and spellcraft, sober.' });
  out.push({ key: 'fatigue', label: 'Fatigue, most', est: fatigue, how: 'CON + 50.' });
  out.push({ key: 'flee', label: 'Panic he flees at', est: from('discipline', fleeAt), how: '10 + 3 × DIS.' });
  out.push({ key: 'carry', label: 'Can carry', est: carry, unit: ' kg', how: 'STR + 10 kg (std/living/inventory.c).' });
  const enc = s.encumbrance ? encBand(s.encumbrance) : null;
  {
    // (the word's band, and what his things weigh added up: that where it falls inside the word)
    const band = enc && carry ? fromBand(enc[0] * carry.value, enc[1] * carry.value, 'appraised', 1) : null;
    const sum = s.carried && !s.carried.unweighed && s.carried.kg > 0 ? estimate(s.carried.kg, Math.max(0.3, s.carried.kg * 0.06), 1, 'appraised') : null;
    const fits = band && sum && carry && enc && sum.value >= enc[0] * carry.value - 0.5 && sum.value <= enc[1] * carry.value + 0.5;
    out.push({ key: 'load', label: 'Carrying', est: fits ? sum : band ?? sum, unit: ' kg', how: fits ? 'What each thing he carries weighs, added up; the encumbrance word agrees.' : 'From the encumbrance word, against what he can carry.' });
  }
  for (const a of s.ac) {
    const m = a.measured && a.measured.blows >= 20 ? estimate(a.measured.ac, a.measured.margin, a.measured.blows, 'measured') : null;
    out.push({ key: `ac-${a.place}`, label: `Armour class, ${a.place}`, est: m ?? a.worn ?? estimate(0, 0, 0, 'mudlib'), how: m ? 'How often what he wears there stopped a landed blow outright (cb_hit_me: ac / 2 in a hundred).' : a.worn ? 'What he wears there, each piece\'s armour class added up.' : 'Nothing worn there.' });
  }
  out.push({ key: 'brute', label: 'Brutality', est: s.brute ? estimate(s.brute.b * 100, 2 / Math.sqrt(3), 1, 'appraised') : null, unit: '%', how: s.brute ? `"${s.brute.word}": the share of a kill's experience he doesn't get (std/living/savevars.c).` : 'Not known: type "stats".' });
  if (s.tax) out.push({ key: 'tax', label: 'Guild tax', est: s.tax.pct === null ? null : estimate(s.tax.pct, s.tax.given ? 0 : s.tax.sd ?? s.tax.pct, s.tax.readings, s.tax.given ? 'mudlib' : 'measured'), unit: '%', how: s.tax.pct === null ? 'Not measured yet: kills of foes measured before he joined tell.' : s.tax.given ? 'As you gave it.' : 'What kills since he joined gave, against what the same foes gave before.' });
  for (const [k, w] of Object.entries(s.skills).sort(([a], [b]) => a.localeCompare(b))) { const l = skillLevel(w); if (l) out.push({ key: `skill-${k}`, label: `Skill: ${k}`, est: estimate(l, 0, 1, 'mudlib'), how: `"${w.replace(/\*$/, '')}": every rank word is one level (lib/skill_raise.c).` }); }
  return out;
}

/** How far the experience fit and what a foe's size predicts stand apart, over the foes that have both (2026-12-30): the fit's own margin is narrower than that, so this is added to it. */
export const XP_APART = 0.3;

export function npcFigures(N: Npcs, n: Npc, f: MobFacts | null, scarHp: Estimate | null = null): Figure[] {
  const e = N.estimates(n), out: Figure[] = [];
  const never = 'Never sized up ("compare stats with" it).';
  for (const k of STAT_KEYS) out.push({ key: k, label: STAT_SHORT[k], est: e?.stats[k] ?? null, how: e?.stats[k] ? `From ${e.readings} sizing${e.readings === 1 ? '' : 's'} up against Scar's own ${k} at the time, and its other stats beside it (cmd/live/state.c). Each one that lands when his own has changed narrows it.` : never });
  out.push({ key: 'average', label: 'Average', est: e?.average ?? null, how: e ? 'The average of the six: what a kill\'s experience goes by.' : never });
  const con = e?.stats.constitution;
  out.push({ key: 'hp', label: 'Hit points', est: f?.hp?.est ?? (con ? through(con, maxHp, 'appraised') : null), how: f?.hp?.fights ? `Scar's ${f.hp.fights.blows} blows at it with ${f.hp.fights.weapons} weapon${f.hp.fights.weapons === 1 ? '' : 's'}${f.hp.compared ? ' and its constitution as compared' : ''}, fitted together with every other foe and weapon (F_MAX_HP; std/combat/cbase.c).` : con ? 'Its constitution × 25 - 125 (F_MAX_HP).' : never });
  // (a handful of blows says nothing of a stop rate: ten at least)
  for (const [place, a] of Object.entries(f?.acAt ?? {})) { if (a.blows < 10) continue; const p = Math.min(0.99, a.ac / 200); out.push({ key: `ac-${place}`, label: `Armour class, ${place}`, est: estimate(a.ac, 200 * Math.sqrt(Math.max(p * (1 - p), 1 / (4 * a.blows)) / a.blows), a.blows, 'measured'), how: 'How often its armour stopped Scar\'s blows there outright.' }); }
  if (f?.itsBlow?.landed) { const b = f.itsBlow, k = scarHp ? scarHp.value / 100 : 1; out.push({ key: 'blow', label: 'Its blow at Scar', est: estimate(b.pct * k, b.pct * k * 0.8 / Math.sqrt(b.landed), b.landed, 'measured'), unit: scarHp ? ' hp' : '%', how: 'What one of its landed blows takes off him, on average, by the words.' }); }
  const x = f?.xp, m = x?.measured;
  const raw = m ? estimate(m.raw, Math.hypot(m.raw * m.margin / Math.max(1, m.xp), m.raw * XP_APART), m.kills, 'measured', 'the progress words and its size disagree by about 30% from foe to foe') : null;
  if (raw) out.push({ key: 'worth', label: 'Experience it\'s worth', est: raw, how: 'A kill\'s worth before his brutality and guild tax, fitted to the progress words (std/player/stats_sec.c).' });
  out.push({ key: 'xp', label: 'Experience Scar gets', est: m && raw ? estimate(m.xp, raw.sd * m.xp / Math.max(1, m.raw), m.kills, 'measured', raw.note) : x ? fromBand(x.lo, x.hi, 'mudlib') : null, how: m ? 'What a kill gives him, after brutality and tax.' : x ? 'Predicted from its size and his (sys/global/formulas.c exp_on_kill), after brutality and tax.' : never });
  return out;
}

export function itemFigures(E: Equipment, M: CombatModel, it: Item, str?: Estimate | null): Figure[] {
  const out: Figure[] = [];
  const w = E.worth(it), sd = (r: { lo: number; hi: number }) => (r.hi - r.lo) / 2;
  if (it.slot === 'weapon') {
    const x = M.weapon(it), sk = skillLevel(E.weaponSkill(it));
    const ties = `${it.comparisons.length ? `, ${it.comparisons.length} comparison${it.comparisons.length === 1 ? '' : 's'}` : ''}${x?.blows ? `, ${x.blows} of Scar's blows` : ''}`;
    const how = x ? `From its worth (20 + to-hit × penetration, sys/formulas.h)${ties}, fitted together with every other weapon and foe.` : 'Never appraised.';
    out.push({ key: 'hit', label: 'To-hit', est: x?.hit ?? null, how }, { key: 'pen', label: 'Penetration', est: x?.pen ?? null, how });
    if (x && str && sk !== null) {
      const blow = (p: number) => meanBlow(attackPen(p, sk, str.value));
      out.push({ key: 'blow', label: 'Scar\'s blow with it', est: through(x.pen, blow, x.pen.source), unit: ' hp', how: `What a landed blow takes off an unarmoured foe, on average, at his skill (${sk}) and strength (F_PENMOD, F_STR_FACTOR; std/combat/cbase.c).` });
    }
  } else if (it.slot === 'armour') {
    out.push({ key: 'ac', label: 'Armour class', est: M.armour(it) ?? (w && w.cc <= 21 ? estimate(0, 0.5, it.readings.length, 'appraised') : null), how: w ? 'From its worth (20 + ac × (ac + 21) / 3, sys/formulas.h), its comparisons, and how often it stopped a landed blow outright.' : 'Never appraised.' });
  }
  out.push({ key: 'worth', label: 'Worth', est: w ? estimate(w.cc / 144, sd(w) / 144, it.readings.length + (it.quotes?.length ?? 0), 'appraised') : null, unit: ' gold', how: w ? 'New, from every appraisal and sale, each read through the game\'s own noise at his skill then (std/object.c, lib/shop.c).' : 'Never appraised or sold.' });
  const kg = E.weight(it);
  out.push({ key: 'weight', label: 'Weight', est: kg ? estimate(kg.kg, sd(kg), it.readings.length, 'appraised') : null, unit: ' kg', how: kg ? 'From its appraisals, each corrected for the game\'s noise at his skill then.' : 'Never weighed.' });
  return out;
}
