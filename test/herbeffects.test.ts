import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectOf, restoreRange, measured, type HerbUse } from '../src/renderer/herbeffects';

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
  assert.match(m.short, /^heals 20–40 hp · 2 uses$/);
});

test('herbeffects: a resistance timed to its end; a stat boost only bounded', () => {
  const r: HerbUse = { at: '2026-12-19T10:00:00Z', verb: 'eat', effects: [{ kind: 'resist', detail: 'fire' }], lines: [], before: {}, after: {}, resistEnded: '2026-12-19T10:03:20Z' };
  const s: HerbUse = { at: '2026-12-19T11:00:00Z', verb: 'eat', effects: [{ kind: 'stat', detail: 'strength' }], lines: [], before: {}, after: {} };
  const m = measured([r, s], {})!;
  assert.match(m.short, /resists fire, lasting 3 min 20 s/);
  assert.match(m.short, /strength up for a while/);
  assert.ok(m.long.some(l => /can't be measured/.test(l)));
});
