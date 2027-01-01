import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Equipment, parseAppraisal, coinsToCc, degree } from '../src/renderer/equipment';

const cutlass = `You study the short broad cutlass carefully.
A short but broad cutlass usually with a curved blade and one cutting edge. It is suited for close, cramped conditions like in a forest.
It looks like it is in prime condition.

You consider that the weight is 2.2 kilograms and you consider its volume is about 410 millilitres. You estimate its worth to 9 gold and 8 silver coins. It could reject being sold by keep protecting it.
Judging by its age and how much it appears to have been used in combat you determine that it will last a minimum of 4 days and a maximum of 80 days before it succumbs to wear and tear.

The sword can be wielded in any hand. It can be used to stab and cut.`;
const spear = `You study the splintered wooden spear carefully.
This long branch has been hastily sharpened at one end.
It looks like it is in a fine condition.

You appraise that the weight is 3.9 kilograms and you assess its volume is about 3.9 litres. You estimate its worth to 1 gold and 4 silver coins. It could reject being sold by keep protecting it.
Judging by its age and how much it appears to have been used in combat you determine that it will last a minimum of 4 days and a maximum of 86 days before it succumbs to wear and tear.

The polearm can be wielded in both hands. It can be used to stab.`;

test('equipment: an appraisal parses into a reading, the kind and how it is wielded', () => {
  assert.equal(coinsToCc('9 gold and 8 silver coins'), 9 * 144 + 8 * 12);
  const p = parseAppraisal(cutlass);
  assert.equal(p.name, 'short broad cutlass');
  assert.equal(p.kind, 'sword'); assert.equal(p.slot, 'weapon'); assert.equal(p.hands, 'any hand');
  assert.deepEqual(p.damage, ['stab', 'cut']);
  assert.equal(p.reading.weightKg, 2.2); assert.ok(Math.abs(p.reading.volumeL! - 0.41) < 1e-9);
  assert.equal(p.reading.condition, 'prime');
  assert.equal(p.reading.lastMinDays, 4); assert.equal(p.reading.lastMaxDays, 80);
  const s = parseAppraisal(spear);
  assert.equal(s.kind, 'polearm'); assert.equal(s.hands, 'both hands');
});

test('equipment: comparisons and strength; a better one is told apart', () => {
  const E = new Equipment(null);
  E.appraised('cutlass', cutlass);
  assert.ok(E.strength(E.find('cutlass')!));
  assert.equal(degree('a bit easier'), 0.5); assert.equal(degree('largely comparable'), 0); assert.equal(degree('much harder'), -2);
  const c = E.compared('Hitting someone with the old dagger is a bit easier than the short dagger and damage inflicted by the old dagger is largely comparable to the short dagger.')!;
  assert.equal(c.a.name, 'old dagger'); assert.equal(c.b.name, 'short dagger');
  assert.equal(c.hit, 0.5); assert.equal(c.dmg, 0);
  const big = E.compared('Hitting someone with the fine longsword is much easier than the rusty sword and damage inflicted by the fine longsword is much more than the rusty sword.')!;
  assert.equal(E.judge(big.a, big.b), 'better');
  assert.equal(E.judge(big.b, big.a), 'worse');
});

test('equipment: a shopkeeper\'s offer is the item\'s sell value, stamped with Scar\'s trading', async () => {
  const { OFFER, coinsToCc } = await import('../src/renderer/equipment');
  const m = OFFER.exec('The grimacing male dwarf thunders: I could offer about 5 silver and 58 copper coins for your worn shortsword.')!;
  assert.equal(m[2], 'worn shortsword');
  const E = new Equipment(null);
  E.quoted(m[2], coinsToCc(m[1])!);
  assert.equal(E.sellValue('worn shortsword'), 5 * 12 + 58);
  assert.ok(E.valuedNow('worn shortsword'));
  E.setTrading('novice student');
  assert.ok(!E.valuedNow('worn shortsword'), 'quoted before his trading improved: due again');
  assert.equal(E.sellValue('worn shortsword'), 5 * 12 + 58, 'still the best we have');
});

test('equipment: armour is read by where it is worn; loot names lose their counts', () => {
  const vest = parseAppraisal('You study the crude leather vest carefully.\nThe art of leatherwork was surely not well-studied by the maker of this armour.\nIt looks like it is in prime condition.\n\nYou assess that the weight is 2.1 kilograms and you consider its volume is about 420 millilitres. You estimate its worth to 1 gold and 1 silver coins.\n\nThe crude leather vest is made to be worn on the chest and on the back.');
  assert.equal(vest.slot, 'armour'); assert.equal(vest.kind, 'chest');
  const shield = parseAppraisal('You study the rough metal shield carefully.\nIt isn\'t pretty, but it would protect someone from a basic attack.\n\nYou estimate its worth to 11 silver and 10 copper coins.\n\nThe rough metal shield is made to be worn on the arm of choice.');
  assert.equal(shield.kind, 'arm');
  const E = new Equipment(null);
  E.appraised('crude vest', 'You study the crude leather vest carefully.\nYou estimate its worth to 1 gold and 1 silver coins.');
  assert.ok(E.estimatedSellValue('crude leather vest')! > 0, 'appraised worth stands in for a quote');
});

test('equipment: both shopkeepers\' wordings are quotes; "not interesting" is a refusal, not a price', async () => {
  const { OFFER, NOT_INTERESTING, coinsToCc } = await import('../src/renderer/equipment');
  const m = OFFER.exec('You would get 12 silver and 33 copper coins for the crude leather vest.')!;
  assert.equal(m[2], 'crude leather vest'); assert.equal(coinsToCc(m[1]), 12 * 12 + 33);
  const E = new Equipment(null);
  E.quoted('crude leather vest', 177); E.quoted('crude leather vest', 177);
  assert.equal(E.find('crude leather vest')!.quotes!.length, 1, 'the same quote is kept once');
  assert.ok(E.valuedNow('crude leather vest'));
  assert.equal(NOT_INTERESTING.exec('The bone flute is not interesting.')?.[1], 'bone flute');
  E.quoted('bone flute', 0);
  assert.ok(E.valuedNow('bone flute'), 'refused at a shop: not asked again there');
  assert.equal(E.sellValue('bone flute'), 0);
});

test('objects: the words the game takes are learnt; one entry per kind (the same long description)', () => {
  const E = new Equipment(null);
  E.appraised('chipped hatchet', 'You study the chipped stone hatchet carefully.\nA rough head of knapped flint is bound to a short wooden haft with gut.\nIt looks like it is in prime condition.\nYou estimate its worth to 1 gold coins.\nThe axe can be wielded in any hand. It can be used to cut.');
  E.appraised('crude hatchet', 'You study the crude stone hatchet carefully.\nA rough head of knapped flint is bound to a short wooden haft with gut.\nIt looks like it is very scarred by battle.\nYou estimate its worth to 1 gold and 2 silver coins.\nThe axe can be wielded in any hand. It can be used to cut.');
  const it = E.find('crude stone hatchet')!;
  assert.equal(E.all.length, 1, 'one kind, two labels');
  assert.deepEqual(it.variants, ['crude stone hatchet']);
  assert.equal(it.classWord, 'axe');
  assert.equal(it.readings.length, 2);
  E.learnWords('chipped stone hatchet', 'short hatchet', false);
  E.learnWords('chipped stone hatchet', 'hatchet', true);
  assert.equal(E.wordFor('chipped stone hatchet'), 'hatchet');
});

test('where items were found: kept by name until there is an entry, then counted per place', () => {
  const E = new Equipment(null);
  E.foundAt('blue-steel broadsword', { how: 'bought', from: 'shopkeeper', roomId: 'r1', room: 'Weapon shop', cc: 1414 });
  E.foundAt('short broad cutlass', { how: 'looted', from: 'orcish runt', roomId: 'r2' });
  E.foundAt('short broad cutlass', { how: 'looted', from: 'orcish runt', roomId: 'r2' });
  assert.equal(E.all.length, 0);
  const it = E.appraised('cutlass', cutlass)!;
  assert.equal(it.sources?.length, 1);
  assert.equal(it.sources![0].times, 2);
  assert.equal(it.sources![0].from, 'orcish runt');
  E.foundAt('short broad cutlass', { how: 'ground', roomId: 'r3' });
  assert.equal(it.sources!.length, 2);
  assert.ok(E.data.pendingSources!['blue-steel broadsword']);
});

test('equipment: an armour comparison (compare_armour) counts for the one named first', () => {
  const E = new Equipment(null);
  const r = E.compared('The large steel helmet gives a bit more protection than the leather cap.');
  assert.ok(r);
  assert.equal(r!.a.name, 'large steel helmet');
  assert.equal(r!.hit, 0.5);
  assert.equal(E.compared('The iron greaves gives a whole lot more protection than the second iron greaves.')!.hit, 2);
  assert.equal(E.compared('The leather cap gives about the same protection as the felt cap.')!.hit, 0);
});

test('equipment: the mudlib arithmetic: skill ranks, appraisal and sale windows, repeat readings', async () => {
  const { skillLevel, worthWindow, saleWindow } = await import('../src/renderer/equipment');
  assert.equal(skillLevel('superior layman'), 30);
  assert.equal(skillLevel('layman'), 24);
  assert.equal(skillLevel('novice student'), 1);
  assert.equal(skillLevel('superior journeyman*'), 50);
  assert.equal(skillLevel('untrained'), 0);
  assert.equal(skillLevel('improved'), null);
  // level 30: s from 0 to 31, so from 31% under to 30% over
  const [lo, hi] = worthWindow(100, 30);
  assert.ok(Math.abs(lo - 100 / 1.30) < 1e-9 && Math.abs(hi - 101 / 0.69) < 1e-9);
  // untrained: up to 998% over, 69% under
  const [ulo] = worthWindow(1000, 0);
  assert.ok(Math.abs(ulo - 1000 / 10.98) < 1e-9);
  // a sale, untrained, at a shop of greed 100: worth × 100 / (115..129)
  const [slo, shi] = saleWindow(173, 0);
  assert.ok(Math.abs(slo - 173 * 1.15) < 1e-9 && Math.abs(shi - 174 * 1.29) < 1e-9);
  // the same object appraised again at the same skill: one reading, not two
  const E = new Equipment(null);
  E.setSkill('superior layman');
  const rep = 'You study the iron dagger carefully.\nYou guess that the weight is 1.2 kilograms and you appraise its volume is about 300 millilitres. You estimate its worth to 2 silver and 4 copper coins.';
  E.appraised('iron dagger', rep); E.appraised('iron dagger', rep);
  assert.equal(E.find('iron dagger')!.readings.length, 1);
  // a sale narrows the worth: the window shrinks to what both allow
  const before = E.worth(E.find('iron dagger')!)!;
  E.quoted('iron dagger', 25);
  const after = E.worth(E.find('iron dagger')!)!;
  assert.ok(after.margin < before.margin);
  // an untrained appraisal reads high on the whole (up to ten times over, never below 31%): corrected down
  const U = new Equipment(null);
  U.appraised('iron dagger', rep);
  assert.ok(U.worth(U.find('iron dagger')!)!.cc < 20);
});

test('equipment: a plain item never finds its imbued copy\'s entry (wooden buckler vs unusual wooden buckler)', () => {
  const E = new Equipment(null);
  const u = (E as unknown as { ensure(n: string): unknown }).ensure('unusual wooden buckler');
  assert.equal(E.find('unusual wooden buckler'), u);
  assert.equal(E.find('wooden buckler'), undefined, 'the plain one has no entry yet: not the unusual one\'s');
  const p = (E as unknown as { ensure(n: string): unknown }).ensure('wooden buckler');
  assert.equal(E.find('wooden buckler'), p);
  assert.notEqual(p, u);
});

test('equipment: once recorded, a better appraise skill does not make it due again', () => {
  const E = new Equipment({ version: 1, skill: 'novice', items: [] } as never, () => {});
  assert.ok(!E.recorded('short broad cutlass'));
  E.appraised('short broad cutlass', cutlass);
  assert.ok(E.recorded('short broad cutlass'), 'described and appraised');
  E.described('blue glass jar', 'A large transparent blue jar.', []);
  E.setSkill('journeyman');
  assert.ok(E.recorded('short broad cutlass') && E.recorded('blue glass jar'), 'the first record stands');
});

test('codex: the object a longer name in the game means, never by one shared word', () => {
  const e = new Equipment(null); e.described('wooden key', "It's a small wooden key.", []); e.described('stone key', "It's a heavy key.", []);
  assert.deepEqual([e.named('small wooden key')?.name, e.named('wooden key')?.name, e.named('key'), e.named('brass key')], ['wooden key', 'wooden key', undefined, undefined]);
});
