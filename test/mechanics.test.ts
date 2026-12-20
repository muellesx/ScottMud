import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weaponWorth, armourWorth, hitPenFor, acFor, conditionFactor, capacityKg, encBand, expOnKill, maxHp, maxMana, fleeAt, statToExp, expToStat, skillCost, skillFactor, restMinutes, fatiguePerMinute, penLoss, herbFindChance } from '../src/renderer/mechanics';

test('mechanics: the mudlib formulas', () => {
  assert.equal(weaponWorth(20, 15), 320);
  assert.equal(hitPenFor(320), 300);
  assert.equal(armourWorth(10), 20 + 10 * 31 / 3);
  assert.ok(Math.abs(acFor(armourWorth(10)) - 10) < 1e-9);
  assert.equal(conditionFactor('It looks like it is in prime condition.', 'weapon'), 1);
  assert.equal(conditionFactor('You find some rust marks on it!\nIt looks like it is scarred by battle.', 'weapon'), (100 - 9 - 6) / 100);
  assert.equal(conditionFactor('It looks like it is a little worn down.', 'armour'), (100 - 7.5) / 100);
  assert.equal(conditionFactor('It is a fine sword.', 'weapon'), null);
  assert.equal(capacityKg(30), 40);
  assert.deepEqual(encBand('over taxed'), [0.75, 0.875]);
  // a victim smaller than him: 800 va³ / (va + ka) / (ka + 50)
  assert.equal(expOnKill(40, 20), Math.floor(800 * 8000 / 60 / 90));
  // bigger: 4800 va³ / (va + 11 ka) / (va + 50)
  assert.equal(expOnKill(20, 40), Math.floor(4800 * 64000 / 260 / 90));
  assert.equal(maxHp(30), 625);
  assert.equal(maxHp(8), 96);
  assert.equal(maxMana(30), 190);
  assert.equal(fleeAt(20), 70);
  assert.equal(expToStat(statToExp(50)), 50);
  const f = skillFactor(skillCost(29, 30, 85), 29, 30)!;
  assert.ok(Math.abs(f - 85) < 0.5);
  assert.equal(fatiguePerMinute(1), 50);
  assert.equal(restMinutes(10, 30, 0), Math.ceil(0.5 * 80 / 5));
});

test('mechanics: what a wielder gets out of a weapon\'s penetration (F_PENMOD, F_STR_FACTOR)', async () => {
  const { penMod, strFactor, effectivePen } = await import('../src/renderer/mechanics');
  assert.ok(Math.abs(penMod(30, 30) - (((30 + 50) * (30 + 50) / 30 - 80) * 60 / 100)) < 1e-9);
  assert.equal(strFactor(100), 100);
  // full skill, STR 100: the weapon's own
  assert.ok(Math.abs(effectivePen(30, 30, 100) - 30) < 1e-9);
  // less skill, less strength: less
  assert.ok(effectivePen(30, 15, 35) < effectivePen(30, 30, 35));
  assert.ok(effectivePen(30, 30, 35) < 30);
});

test('mechanics: brutality words to the brute factor (GET_NUM_DESC_SUB, the lower two read upwards)', async () => {
  const { bruteBand } = await import('../src/renderer/mechanics');
  assert.deepEqual(bruteBand('slightly touchy'), [0.4, 0.44]);
  assert.deepEqual(bruteBand('touchy'), [0.48, 0.52]);
  assert.deepEqual(bruteBand('slightly meek'), [0.36, 0.4]);
  assert.deepEqual(bruteBand('meek'), [0.28, 0.32]);
  assert.equal(bruteBand('angry'), null);
});

test('armour harm in a fight: the game\'s lines (std/armour.c got_hit, remove_broken) and the chance it breaks next (F_ARMOUR_BREAK, likely_break 2)', async () => {
  const { ARMOUR_DAMAGED, GEAR_BROKE, armourBreakChance } = await import('../src/renderer/mechanics');
  for (const w of ['brunt', 'force', 'impact']) assert.equal(ARMOUR_DAMAGED.exec(`The heavy steel chainmail took the full ${w} of that last hit and looks a bit more damaged than before.`)?.[1], 'heavy steel chainmail');
  assert.equal(GEAR_BROKE.exec('The basket-hilt falchion breaks!!!')?.[1], 'basket-hilt falchion');
  assert.equal(GEAR_BROKE.exec('The Gondorian steel helmet breaks!!!')?.[1], 'Gondorian steel helmet');
  assert.equal(armourBreakChance(0), 0, 'first steps: (c - 3) > random(38) can\'t happen');
  assert.equal(armourBreakChance(3), 1 / 38);
  assert.equal(Math.round(armourBreakChance(9) * 100), 18);
  assert.equal(armourBreakChance(19), 1, 'past 19: it breaks for sure');
});

test('penLoss: the game\'s many words for a blow map to its kind (impale 2/3, slash all, bludgeon 1/3)', () => {
  assert.equal(penLoss(3, 0, ['slash']), 3);
  assert.equal(penLoss(3, 0, ['hack']), 3);
  assert.equal(penLoss(3, 0, ['cut']), 3);
  assert.equal(penLoss(3, 0, ['stab']), 2);
  assert.equal(penLoss(3, 0, ['pierce']), 2);
  assert.equal(penLoss(3, 0, ['batter']), 1);
  assert.equal(penLoss(3, 0, ['beat']), 1);
  assert.equal(penLoss(2, 1, ['impale', 'slash']), 2.5, 'two kinds: the average');
  assert.equal(penLoss(2, 0, undefined), 2, 'unknown kind: all of it');
});

test('to-hit: the mudlib\'s rule (cb_tohit): hit class against defence, DEX and load', async () => {
  const { fixnorm, defensiveToHit, toHitTerm, hitChance } = await import('../src/renderer/mechanics');
  assert.equal(fixnorm(50, 50), 0); assert.equal(fixnorm(100, 0), 50); assert.equal(fixnorm(0, 0), 0);
  assert.equal(defensiveToHit(40), 80);
  assert.equal(toHitTerm(40, 40), 0);
  assert.equal(toHitTerm(40, 40, 80, 0), -20, 'four fifths loaded: twenty off');
  const even = hitChance(30, defensiveToHit(30));
  assert.ok(even > 0.7 && even < 0.9, `equal skill and hit class: about four swings in five land: ${even}`);
  assert.ok(hitChance(30, defensiveToHit(30), toHitTerm(40, 40, 90, 0)) < even - 0.03, 'loaded down, he lands fewer');
  assert.ok(hitChance(30, defensiveToHit(30), toHitTerm(60, 30)) > even + 0.05, 'the nimbler lands more');
  assert.ok(hitChance(30, defensiveToHit(30), 0, { attacker: 20 }) < even / 2, 'blind with little blind combat');
  assert.equal(hitChance(30, defensiveToHit(30), 250), 1); assert.equal(hitChance(30, 80, -250), 0);
  // it agrees with rolling the dice as the game does
  let hits = 0, seed = 12345; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const T = toHitTerm(45, 35, 40, 0);
  for (let i = 0; i < 40000; i++) { const s = rnd(28) + rnd(28) + rnd(28) + rnd(28), d = rnd(72); if (4 * fixnorm(s, d) + T > 0) hits++; }
  assert.ok(Math.abs(hits / 40000 - hitChance(28, 72, T)) < 0.02, `${hits / 40000} against ${hitChance(28, 72, T)}`);
});

test('mechanics: a herb search finds as std/room/description.c says', () => {
  const o = { skill: 30, wis: 60, int: 60, searched: 0, difficulty: 5 };
  // 30 + random(20) − random(13) − 0 > 0: always
  assert.equal(herbFindChance(o), 1);
  // searched 3 times: −45 more; 30 − 45 + x − y > 0 needs x ≥ 16: rarely
  assert.ok(herbFindChance({ ...o, searched: 3 }) < 0.1 && herbFindChance({ ...o, searched: 3 }) > 0);
  assert.equal(herbFindChance({ ...o, searched: 4 }), 0);
  // an easy herb (difficulty 2: +30) still turns up after three searches
  assert.equal(herbFindChance({ ...o, searched: 3, difficulty: 2 }), 1);
});
