import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseHeal, harmAhead, HealRates, type HealFacts } from '../src/renderer/healing';
import { songBegun, songHealed, isHealing } from '../src/renderer/minstrel';

const heal = { gain: 0.13, secs: 7, mana: 0.09 };
const marauder = { left: 1, killS: 66, harm: 0.0048 };
const facts = (x: Partial<HealFacts>): HealFacts => ({ health: 1, mana: 1, foes: [marauder], heal, attackS: 5.5, ...x });

test('healing: not while his health covers the fight, nor for the health\'s own sake', () => {
  assert.equal(chooseHeal(facts({})).need, 0);
  // hurt, but the foe is nearly dead: finish it
  assert.equal(chooseHeal(facts({ health: 0.35, foes: [{ ...marauder, left: 0.1 }] })).heal, false);
});
test('healing: needed, it waits until another attack first would be a danger', () => {
  const early = chooseHeal(facts({ health: 0.55 })), late = chooseHeal(facts({ health: 0.33 }));
  assert.ok(early.need > 0 && !early.heal);
  assert.ok(late.heal);
});
test('healing: no use against harm faster than it gives back, nor without the mana', () => {
  const c = chooseHeal(facts({ health: 0.4, foes: [{ left: 1, killS: 100, harm: 0.022 }] }));
  assert.ok(!c.heal && c.losing);
  assert.equal(chooseHeal(facts({ health: 0.3, mana: 0.05 })).heal, false);
});
test('healing: sooner when his mana is being drained', () => {
  const f = { health: 0.55, mana: 0.3 };
  assert.equal(chooseHeal(facts(f)).heal, false);
  assert.equal(chooseHeal(facts({ ...f, drain: 0.005 })).heal, true);
});
test('healing: foes one after another each do harm until their turn comes', () => {
  assert.ok(Math.abs(harmAhead([marauder, marauder]) - 3 * harmAhead([marauder])) < 1e-9);
});
test('healing: what it goes by is learnt, this fight most of all', () => {
  const R = new HealRates();
  assert.ok(Math.abs(R.of('orc').killS - 60) < 1e-6);
  for (let i = 0; i < 6; i++) R.add('guard', { secs: 60, attackS: 60, took: 1, lost: 0.8 });
  assert.ok(R.of('guard').harm > 0.011);
  assert.ok(R.of('orc', { secs: 30, attackS: 30, took: 0.2, lost: 0.6 }).harm > 0.01);
  R.healed(0.2, 8);
  assert.ok(R.heal.gain > 0.13 && R.heal.gain < 0.2);
});
test('Soothe: begun and done, in the game\'s words', () => {
  assert.equal(songBegun('You begin performing a soothing melody.'), 'soothe');
  assert.ok(songHealed('> The melodious tune rushes over your body, somewhat healing your wounds.'));
  assert.ok(songHealed('The melodious tune rushes over your body, healing your wounds.'));
  assert.ok(isHealing({ about: { soothe: 'soothe  a sweet and soothing tune of healing (vocal, instrument)' } } as never, 'soothe'));
  assert.ok(!isHealing({ about: { vibrato: 'a harmful blast of discordant sound' } } as never, 'vibrato'));
});
