import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareStep, inferStats, type CompareReading } from '../src/renderer/foestats';
import { solve } from '../src/renderer/jointfit';
import { CombatLog, type FightRecord } from '../src/renderer/combatlog';
import { CombatModel } from '../src/renderer/combatmodel';
import { Equipment, comparisonSteps, skillRank } from '../src/renderer/equipment';
import { attackPen, compareRatio, maxHp, meanBlow, statToExp, weaponWorth } from '../src/renderer/mechanics';
import { rangeOf, STAT_KEYS } from '../src/renderer/stats';
import { scarFigures, through } from '../src/renderer/numbers';
import { digits } from '../src/renderer/numbersview';
import { estimate } from '../src/renderer/estimate';

let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

test('numbers: the steps of a comparison, by the game\'s whole-number arithmetic', () => {
  assert.equal(compareStep(100, 96), 0);
  assert.equal(compareStep(100, 94), 1);
  assert.equal(compareStep(100, 64), 1);
  assert.equal(compareStep(100, 63), 2);
  assert.equal(compareStep(100, 32), 3);
  assert.deepEqual(compareRatio(1, false), [0.6375, 0.95]);
  // "somewhat more" is the third of the four, not the least
  assert.deepEqual(comparisonSteps('Hitting someone with the steel axe is a bit easier than the iron axe and damage inflicted by the steel axe is somewhat more than the iron axe.'), { hit: 1, dmg: 2 });
});

test('numbers: a foe\'s stats narrow as Scar grows past them, and the stated doubt holds', () => {
  const errs: number[] = [], within: number[] = [];
  let one = 0, many = 0;
  for (let t = 0; t < 60; t++) {
    const level = 15 + 80 * rnd(), truth = STAT_KEYS.map(() => Math.max(3, Math.round(level * Math.exp(0.2 * gauss()))));
    const read = (mine: number[]) => Object.fromEntries(STAT_KEYS.map((k, i) => [k, mine.map((m): CompareReading => ({ step: compareStep(m, truth[i]), ahead: truth[i] > m ? 1 : -1, lo: m, hi: m }))]));
    const a = inferStats(read([40]), STAT_KEYS).stats, b = inferStats(read([22, 27, 33, 40, 47, 53]), STAT_KEYS).stats;
    STAT_KEYS.forEach((k, i) => { one += a[k]!.sd / truth[i]; many += b[k]!.sd / truth[i]; errs.push(Math.abs(b[k]!.value - truth[i]) / truth[i]); within.push(Math.abs(b[k]!.value - truth[i]) <= 2 * b[k]!.sd ? 1 : 0); });
  }
  errs.sort((x, y) => x - y);
  assert.ok(many < one * 0.8, `six stats' worth of growth narrows it: ${many} against ${one}`);
  assert.ok(errs[errs.length >> 1] < 0.1, `half within a tenth: ${errs[errs.length >> 1]}`);
  assert.ok(within.reduce((x, y) => x + y, 0) / within.length > 0.9, 'nine in ten within twice the doubt');
});

test('numbers: a band holds a sum inside it and never pulls it to its middle', () => {
  const at = (y: number) => solve([{ of: [['a', 1]], y, sd: 0.2 }, { of: [['a', 1]], y: 0, sd: 0.05, half: 1 }]).at.get('a')!;
  assert.ok(Math.abs(at(0.8).x - 0.8) < 0.02);
  assert.ok(at(1.3).x < 1.1, 'outside: held to the edge');
  // an odd reading is let go of
  const odd = solve([1, 1.05, 0.95, 1, 8].map(y => ({ of: [['a', 1]] as [string, number][], y, sd: 0.1 }))).at.get('a')!;
  assert.ok(Math.abs(odd.x - 1) < 0.1);
});

/** A small world with known numbers: weapons Scar fought foes with, priced and compared as the game would. */
function world() {
  const weapons = [[30, 25], [35, 34], [28, 38], [40, 30]].map(([hit, pen], i) => ({ name: `sword number${i}`, hit, pen }));
  const foes = [150, 300, 420, 650, 900, 1200].map((hp, i) => ({ id: `npc${i}`, hp }));
  const E = new Equipment({ version: 1, items: weapons.map((w, i) => ({ id: `eq${i}`, name: w.name, kind: 'sword', slot: 'weapon', classWord: 'sword', first: '', readings: [{ at: '2026-12-20T00:00:00Z', skill: skillRank(60), valueSkill: skillRank(60), text: '', worthCc: weaponWorth(w.hit, w.pen) }], comparisons: [] })), next: 9, skill: skillRank(60), skills: { swords: skillRank(45) } });
  const fights: FightRecord[] = [];
  for (const f of foes) for (const w of weapons) for (let k = 0; k < 5; k++) {
    let dmg = 0; const n = 20;
    for (let i = 0; i < n; i++) dmg += 100 * meanBlow(attackPen(w.pen, 45, 50)) * Math.max(0.05, 1 + 0.35 * gauss()) / f.hp;
    fights.push({ at: new Date(Date.UTC(2026, 11, 20, k)).toISOString(), gear: w.name, foe: f.id, dir: 'out', swings: n, hits: n, absorbed: 0, dmg, ctx: { str: 50, dex: 50, skill: 45 } });
  }
  const log = new CombatLog({ version: 2, fights }, undefined, () => '2026-12-21T00:00:00Z');
  // (half the foes were sized up: their constitution known to a tenth)
  const con = new Map(foes.filter((_, i) => i % 2 === 0).map(f => [f.id, (f.hp + 125) / 25]));
  const npcs = { get: (id: string) => foes.find(f => f.id === id), ofKind: () => [], statOf: () => null, estimates: (n: { id: string }) => con.has(n.id) ? { stats: { constitution: estimate(con.get(n.id)!, con.get(n.id)! * 0.1, 3, 'appraised') } } : null };
  const M = new CombatModel({ log: () => log, equipment: () => E, npcs: () => npcs as never, stat: k => (k === 'strength' ? { lo: 50, hi: 50 } : null) });
  return { weapons, foes, E, M };
}

test('numbers: weapons and foes fitted together come out at what they are, each inside its doubt', () => {
  const { weapons, foes, E, M } = world();
  for (const w of weapons) {
    const x = M.weapon(E.find(w.name)!)!;
    assert.equal(x.pen.source, 'measured');
    assert.ok(Math.abs(x.pen.value - w.pen) < Math.max(3 * x.pen.sd, 0.12 * w.pen), `${w.name}: pen ${x.pen.value} ±${x.pen.sd}, really ${w.pen}`);
    assert.ok(Math.abs(x.hit.value - w.hit) < 0.25 * w.hit, `${w.name}: hit ${x.hit.value}, really ${w.hit}`);
  }
  // those never compared too: the weapons carry it over
  for (const f of foes) { const h = M.foeHp(f.id)!; assert.ok(Math.abs(h.hp - f.hp) < 0.2 * f.hp, `${f.id}: ${h.hp} ±${h.margin}, really ${f.hp}`); }
});

test('numbers: what stopped blows at Scar is kept when the app starts again', () => {
  const myAc = { 'body|leather vest': { n: 40, stops: 4, at: '2026-12-30T00:00:00Z' } };
  assert.deepEqual(new CombatLog({ version: 2, fights: [], myAc }).data.myAc, myAc);
});

test('numbers: Scar\'s own, through the formulas, each with its doubt', () => {
  const ranges = STAT_KEYS.map(k => rangeOf(k, { level: 5, fifth: 2 }));
  const figs = scarFigures({ ranges, vital: k => (k === 'health' ? [14, 15] : null), brute: { word: 'touchy', b: 0.5 }, skills: { trading: 'superior journeyman', spellcraft: 'untrained' }, ac: [{ place: 'head', measured: null, worn: null }] });
  const get = (k: string) => figs.find(f => f.key === k)!.est;
  assert.equal(get('strength')!.value, 52.5);
  assert.equal(get('hp')!.value, maxHp(52.5));
  assert.ok(get('xp')!.value > 6 * statToExp(52) && get('xp')!.value < 6 * statToExp(54));
  assert.ok(Math.abs(get('hp-now')!.value / get('hp')!.value - 14.5 / 15) < 0.01);
  assert.equal(get('mana-now'), null, 'not known is said, not guessed');
  assert.equal(get('skill-trading')!.sd, 0);
  assert.equal(through(estimate(10, 1, 3, 'measured'), x => 2 * x).sd, 2);
  assert.equal(digits(1798.4, 60), '1,800');
  assert.equal(digits(33.46, 1.7), '33');
});
