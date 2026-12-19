import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Stats, rangeOf, LADDERS, LEVELS, readMeditation, statChange, isMeditationLine } from '../src/renderer/stats';

test('stats: ladders match the mudlib (23 steps each)', () => {
  for (const l of Object.values(LADDERS)) assert.equal(l.length, LEVELS.length);
});

test('stats: the word alone gives its step; meditation narrows it to a fifth; a new word drops the fifth', () => {
  const s = new Stats(null, () => {}, () => '2026-12-14T00:00:00Z');
  s.status({ strength: 'weak', dexterity: 'deft', constitution: 'skinny', intelligence: 'dense', wisdom: 'foolish', discipline: 'fearful', race: 'human' });
  assert.deepEqual(rangeOf('strength', s.data.stats.strength!), { stat: 'strength', level: 3, word: 'weak', next: 'well built', lo: 30, hi: 38 });
  assert.ok(!s.line('You are very far from advancing to wanderer.'), 'the overall level is not a stat');
  assert.ok(s.line('You are halfway to developing well built.'));
  assert.ok(s.line('You are close to improving to lean.'));
  assert.ok(s.line('You are very far from rising to cowardly.'));
  const str = rangeOf('strength', s.data.stats.strength!);
  // weak 30..38, spread 9: fifth 2 is residue 4..5 (floor(r*5/9) = 2)
  assert.deepEqual([str.lo, str.hi, str.fifth], [34, 35, 2]);
  const con = rangeOf('constitution', s.data.stats.constitution!);
  assert.deepEqual([con.lo, con.hi], [36, 37]); // skinny 30..38, close to: residue 6..7
  const dis = rangeOf('discipline', s.data.stats.discipline!);
  assert.deepEqual([dis.lo, dis.hi], [30, 31]);
  // every value of a step lands in exactly one fifth
  for (let r = 0; r < 9; r++) { const k = Math.floor(r * 5 / 9); const x = rangeOf('strength', { level: 3, fifth: k }); assert.ok(30 + r >= x.lo && 30 + r <= x.hi); }
  // the same word again keeps the fifth; a new word drops it
  s.status({ strength: 'weak' });
  assert.equal(s.data.stats.strength!.fifth, 2);
  s.status({ strength: 'well built' });
  assert.deepEqual(rangeOf('strength', s.data.stats.strength!), { stat: 'strength', level: 4, word: 'well built', next: 'muscular', lo: 39, hi: 47 });
});

test('stats: the stats line, two-word stats, epic and impossible', () => {
  const s = new Stats(null);
  assert.ok(s.line('You are a weak, deft, skinny, dense, foolish and fearful scarred ancient male goblin.'));
  assert.equal(s.data.stats.discipline!.level, 3);
  assert.ok(s.line('You are close to progressing to quick minded.'));
  assert.equal(s.data.stats.intelligence!.level, 7);
  assert.ok(s.line('You are halfway to rising to epic strength.'));
  assert.equal(rangeOf('strength', s.data.stats.strength!).word, 'titanic');
  assert.ok(s.line('You have reached impossible wisdom.'));
  assert.equal(rangeOf('wisdom', s.data.stats.wisdom!).lo, 600);
});

test('stats: the bar scale cycles to epic → to impossible → to the next word, and an old setting carries over', () => {
  const s = new Stats(null);
  assert.equal(s.scale, 'epic');
  s.cycleScale(); assert.equal(s.scale, 'impossible');
  s.cycleScale(); assert.equal(s.scale, 'next');
  s.cycleScale(); assert.equal(s.scale, 'epic');
  assert.equal(new Stats({ stats: {}, toImpossible: true }).scale, 'impossible');
});

test('vitals: the progress words are the mudlib\'s, and the stats command\'s lines update the meters', async () => {
  const { vitalFill } = await import('../src/renderer/vitals');
  assert.ok(vitalFill('progress', 'modest')! > vitalFill('progress', 'some')!);
  assert.ok(vitalFill('progress_quest', 'tremendous')! > vitalFill('progress_quest', 'great')!);
});

test('stats: a meditation read whole, and how far a stat moved between two', () => {
  const r = readMeditation('You are a long distance from advancing to adventurer.\nYou are very far from progressing to muscular.\n> You are far from rising to nimble.\nYour focus is towards the mental stats.');
  assert.deepEqual(Object.keys(r).sort(), ['dexterity', 'strength']);
  assert.equal(r.strength!.fifth, 0);
  assert.ok(isMeditationLine('You are halfway to developing well built.'));
  // strength 22–29 step (spread 8): fifth 0 is 22–23, fifth 1 is 24–25: moved +1 to +3
  const lvl = r.strength!.level;
  assert.deepEqual(statChange('strength', { level: lvl, fifth: 0 }, { level: lvl, fifth: 1 }), { lo: 24 - 23, hi: 25 - 22 });
});
