import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HealthGauge, healthBand } from '../src/renderer/healthgauge';
import { blowShare } from '../src/renderer/combatlog';
import { Encounter } from '../src/renderer/combat';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

test('blowShare: his blows and blows on him, as the middle of their band of maximum hit points', () => {
  assert.deepEqual(blowShare('You cut the grey wolf\'s body with your black steel longsword.'), { dir: 'out', who: 'the grey wolf', pct: 14.5 });
  assert.deepEqual(blowShare('The grey wolf jabs your body with his fangs.'), { dir: 'in', who: 'The grey wolf', pct: 7.5 });
  assert.equal(blowShare('The evil male orc batters your head with his heavy mace.')?.pct, 4);
  assert.equal(blowShare('The troll wounds your body very seriously with its claws.')?.pct, 75);
  assert.equal(blowShare('You swing at the grey wolf\'s body with your longsword, but he dodges your attack.'), null);
});

test('healthBand: each word is a fifteenth of maximum hit points (get_num_desc)', () => {
  assert.deepEqual(healthBand('feeling very well'), [14 / 15, 1]);
  assert.deepEqual(healthBand("at death's door"), [0, 1 / 15]);
});

test('a foe: blows come off an estimate (yellow) until "health" confirms it, kept within the word', () => {
  const g = new HealthGauge();
  g.hit(14.5); g.hit(7.5);
  near(g.shown, 1); near(g.est, 0.78); assert.ok(g.pending);
  g.confirm('aching'); // [9/15, 10/15): the estimate is above it, so the top of its band
  assert.ok(!g.pending); assert.ok(g.shown < 10 / 15 && g.shown > 0.66);
  g.hit(4); assert.ok(g.pending);
  g.confirm('aching'); // the same word: the estimate stands
  assert.ok(!g.pending); assert.ok(g.shown < 0.63 && g.shown >= 9 / 15);
});

test('Scar: his word comes before the blow, so a blow never takes him below the word he has', () => {
  const g = new HealthGauge(true);
  g.confirm('feeling very well'); near(g.shown, 1);
  g.hit(1); near(g.est, 0.99); assert.ok(g.pending);
  g.confirm('feeling well'); // a stab took him into the next word: then its line
  g.hit(14.5);
  assert.ok(g.est >= 13 / 15 - 1e-9, 'not below "feeling well"');
});

test('the encounter: his blows land on the foe he names', () => {
  const e = new Encounter();
  e.onLine('You attack the grey wolf.');
  e.onLine('You cut the grey wolf\'s body with your black steel longsword.');
  const f = e.list[0];
  near(f.gauge!.est, 1 - 0.145); near(f.gauge!.shown, 1);
  assert.ok(e.health('grey wolf', 'The grey wolf is slightly hurt.'));
  assert.ok(!f.gauge!.pending);
  assert.ok(f.gauge!.shown < 12 / 15 && f.gauge!.shown > 0.79); // "slightly hurt" is [11/15, 12/15): 0.855 is above it, so the top of it
});

test('the health word is asked for once each time the estimate crosses into a lower word', () => {
  const g = new HealthGauge();
  g.hit(4); assert.equal(g.shouldAsk(), false, 'still "feeling very well" (above 14/15)');
  g.hit(4); assert.equal(g.shouldAsk(), true, 'into "feeling well"');
  assert.equal(g.shouldAsk(), false, 'asked already');
  g.hit(1); assert.equal(g.shouldAsk(), false, 'same word');
  g.confirm('feeling well');
  g.hit(14.5); assert.equal(g.shouldAsk(), true, 'a cut takes it two words down');
  g.confirm('feeling very well'); // (it was healthier than thought)
  assert.equal(g.shouldAsk(), false);
});
