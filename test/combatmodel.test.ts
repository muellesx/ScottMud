import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CombatLog, type FightRecord } from '../src/renderer/combatlog';
import { CombatModel, type CombatModelDeps } from '../src/renderer/combatmodel';
import { hitChance } from '../src/renderer/mechanics';

/** A Codex with one weapon in it, enough for the model. */
const codex = (hit: number, pen: number) => ({
  data: { skills: { sword: 'superior layman', 'unarmed combat': 'superior layman' } },
  find: (name: string) => (name === 'basket-hilt falchion' ? { name, slot: 'weapon', kind: 'sword', wear: [] } : undefined),
  weaponSplit: () => ({ hit, pen, compares: 3 }),
  weaponSkill: () => 'superior layman',
  worth: () => ({ cc: 20 + hit * pen }),
  combat: () => null,
}) as unknown as ReturnType<CombatModelDeps['equipment']>;

const model = (fights: FightRecord[], hit = 30, pen = 30) => {
  const log = new CombatLog({ version: 2, fights });
  return new CombatModel({ log: () => log, equipment: () => codex(hit, pen), npcs: () => undefined, stat: k => (k === 'strength' ? { lo: 38, hi: 42 } : k === 'dexterity' ? { lo: 38, hi: 42 } : null) });
};
const fight = (at: number, load: number, swings: number, p: number, extra: Partial<FightRecord> = {}): FightRecord =>
  ({ at: new Date(Date.UTC(2026, 11, 20, 0, at)).toISOString(), gear: 'basket-hilt falchion', foe: 'npc1', dir: 'out', swings, hits: Math.round(swings * p), absorbed: 0, dmg: 0, misses: true, ctx: { str: 40, dex: 40, skill: 30, load, dark: false }, ...extra });

test('combat model: a hit rate is read through how loaded he was (cb_tohit), not blamed on the weapon', () => {
  // the truth: hit class 30 against a defence of 80; unloaded he lands p0, with a full pack fewer
  const p0 = hitChance(30, 80, 0), pFull = hitChance(30, 80, -(0.9 * 100) / 4);
  assert.ok(p0 - pFull > 0.04, 'a full pack costs hits');
  const light = model([fight(0, 0, 200, p0), fight(1, 0, 200, p0)]).hitRate('basket-hilt falchion', 'npc1')!;
  const heavy = model([fight(0, 0.9, 200, pFull), fight(1, 0.9, 200, pFull)]).hitRate('basket-hilt falchion', 'npc1')!;
  assert.ok(Math.abs(light.raw - p0) < 0.01 && Math.abs(heavy.raw - pFull) < 0.01);
  // as fought the two differ; with the load taken out they agree
  assert.ok(light.raw - heavy.raw > 0.04);
  assert.ok(Math.abs(light.unloaded.value - heavy.unloaded.value) < 0.02, `${light.unloaded.value} against ${heavy.unloaded.value}`);
  assert.ok(Math.abs(heavy.unloaded.value - p0) < 0.02);
  assert.equal(heavy.unloaded.source, 'measured');
  assert.equal(Math.round(heavy.load * 10), 9);
  assert.match(heavy.unloaded.note ?? '', /bulk/);
  // too few swings, or misses never shown: nothing said
  assert.equal(model([fight(0, 0, 6, p0)]).hitRate('basket-hilt falchion', 'npc1'), null);
  assert.equal(model([fight(0, 0, 200, p0, { misses: false })]).hitRate('basket-hilt falchion', 'npc1'), null);
});

test('combat model: an estimate from replayed fights carries what they could not know', () => {
  const m = model([fight(0, 0, 100, 0.7, { limited: 'light not known' }), fight(1, 0, 100, 0.7)]);
  assert.match(m.hitRate('basket-hilt falchion', 'npc1')!.unloaded.note ?? '', /light not known/);
});

test('combat model: a weapon nothing is known of gives no numbers, never NaN', () => {
  const m = model([]);
  assert.equal(m.measuredPen('basket-hilt falchion'), null);
  assert.equal(m.blowsToKill('npc1', 'basket-hilt falchion'), null);
  const p = m.pen('basket-hilt falchion')!;
  assert.ok(Number.isFinite(p.value) && Number.isFinite(p.sd));
  assert.equal(p.source, 'appraised');
  assert.equal(m.pen('right fist')!.source, 'mudlib');
});
