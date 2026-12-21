import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectOf, herbOwnLine, restoreRange, measured, HERB_REACTION, type HerbUse, gradeSpan } from '../src/renderer/herbeffects';

const L = ['w0', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8', 'w9']; // ten bands of 10%
const use = (b: string, a: string, maxHp = 200): HerbUse => ({ at: '2026-12-19T10:00:00Z', verb: 'eat', effects: [{ kind: 'heal' }], lines: ['You feel healthier.'], before: { health: b }, after: { health: a }, maxHp });

test('herbeffects: the lines lib/herb_support.c prints', () => {
  assert.deepEqual(effectOf('You feel healthier.'), { kind: 'heal' });
  assert.deepEqual(effectOf('You feel strengthened.'), { kind: 'stat', detail: 'strength' });
  assert.deepEqual(effectOf('A chill washes over your flesh, and tiny ice crystals form along your body as you gain protection from fire.'), { kind: 'resist', detail: 'fire' });
  assert.deepEqual(effectOf("You don't feel any effect."), { kind: 'none' });
  assert.equal(effectOf('You feel calm again.'), null);
});

test('herbeffects: a fixed heal, narrowed by each use', () => {
  const one = restoreRange([use('w2', 'w4')], 'health', L, u => u.maxHp)!;
  assert.deepEqual([Math.round(one.lo), Math.round(one.hi)], [20, 60], 'one use: two to six bands of 200');
  const two = restoreRange([use('w2', 'w4'), use('w5', 'w6')], 'health', L, u => u.maxHp)!;
  assert.deepEqual([Math.round(two.lo), Math.round(two.hi)], [20, 40], 'a second use narrows it');
  const top = restoreRange([use('w3', 'w9')], 'health', L, u => u.maxHp)!;
  assert.equal(top.hi, Infinity, 'ending at full only bounds it from below');
  assert.equal(Math.round(top.lo), 100);
  const m = measured([use('w2', 'w4'), use('w5', 'w6')], { health: L })!;
  assert.equal(m.short, 'heals: moderate', '20–40 of 200: 10–20%');
  assert.ok(m.long.some(l => /heals 20–40 hp/.test(l)), 'the numbers in the tooltip');
});

test('herbeffects: a resistance timed to its end; a stat boost only bounded', () => {
  const r: HerbUse = { at: '2026-12-19T10:00:00Z', verb: 'eat', effects: [{ kind: 'resist', detail: 'fire' }], lines: [], before: {}, after: {}, resistEnded: '2026-12-19T10:03:20Z' };
  const s: HerbUse = { at: '2026-12-19T11:00:00Z', verb: 'eat', effects: [{ kind: 'stat', detail: 'strength' }], lines: [], before: {}, after: {} };
  const m = measured([r, s], {})!;
  assert.match(m.short, /resists fire, lasting 3 min 20 s/);
  assert.match(m.short, /strength \+1–3 for up to 10 min/);
  assert.ok(m.long.some(l => /can't be measured/.test(l)));
});

test('herbeffects: grades by share of his maximum', () => {
  assert.equal(gradeSpan(0.001, 0.066), 'minor');
  assert.equal(gradeSpan(0.001, 0.13), 'minor–moderate');
  assert.equal(gradeSpan(0.13, 0.83), 'moderate–high');
  assert.equal(gradeSpan(0.3, 0.5), 'high');
  assert.equal(gradeSpan(0.02, Infinity), 'minor or more');
});

test("herbeffects: an herb's own effect line is kept in its words", () => {
  assert.equal(herbOwnLine('Your skin starts to glow a bright white color!'), true);
  assert.equal(herbOwnLine('You eat a glowing yellow mushroom.'), false);
  assert.equal(herbOwnLine('You feel ready to consume another herb.'), false); // (std/player.c cooldown_expired_hook)
  for (const l of ["You swing at the slight furious male kroug's body with your deadly steel broadsword, but he easily dodges your attack.", 'You feel calm again.', 'You are physically feeling well and mentally in full vigour.', 'You pass the gates.', 'You swim across the river.', 'You sense the power of the elements stirring within you and feel ready again to invoke the powers of cheiropoto.'])
    assert.equal(herbOwnLine(l), false, l);
  // (an herb's own reaction, right after its taste line: kept)
  for (const l of ['You grimace painfully.', 'You gag.', 'Your stomach feels a bit queasy.', 'You feel better.']) assert.equal(herbOwnLine(l), true, l);
  assert.equal(herbOwnLine('You close the qarraba.'), false);
  assert.equal(herbOwnLine('The goblin leaves north.'), false);
  assert.equal(herbOwnLine('You pass the gates.'), false);
  assert.equal(herbOwnLine('You sense the power of the elements stirring within you and feel ready again to invoke the powers of cheiropoto.'), false);
  assert.equal(herbOwnLine('You swim across the river.'), false);
  const u: HerbUse = { at: '2026-12-20T07:40:00Z', verb: 'eat', effects: [{ kind: 'other', detail: 'Your skin starts to glow a bright white color!' }], lines: [], before: {}, after: {} };
  assert.equal(measured([u], {})?.short, '“Your skin starts to glow a bright white color!”');
});

test("herbeffects: an herb's reactions (an emote, its taste) aren't listed as what it does; its own effect is", () => {
  for (const l of ['You grimace painfully.', 'You gag.', 'Your stomach feels a bit queasy.', 'You feel better.']) assert.ok(HERB_REACTION.test(l), l);
  assert.ok(!HERB_REACTION.test('Your skin starts to glow a bright white color!'));
  const use = (d: string): HerbUse => ({ at: '2026-12-21T00:00:00Z', verb: 'eat', effects: [{ kind: 'other', detail: d }], lines: [d], before: {}, after: {} });
  assert.equal(measured([use('You gag.'), use('Your stomach feels a bit queasy.')], {})?.short, '');
  assert.match(measured([use('Your skin starts to glow a bright white color!')], {})!.short, /glow/);
});
