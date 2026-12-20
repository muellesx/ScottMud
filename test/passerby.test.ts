import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPasserBy, movedLine } from '../src/renderer/passerby';

test('passer-by: comings and goings, not descriptions that say "leaves"', () => {
  for (const l of ['The lithe brown-eyed male saurian leaves north.', 'A gray hairy rat arrives.', 'The alert brigand arrives from the west.', 'Gelan leaves through the door.', 'The dangerous-looking brigand panics and flees.', 'A large cheerful man has left.'])
    assert.ok(isPasserBy(l), l);
  for (const l of [
    'A bunch of fresh rushwash! This herb is highly prized in all the islands of the Archipelago. The dry leaves are used to brew a delicious tea.',
    'This is one of the illegal Angurth leaves, used to produce addictive and dangerous drugs.',
    'This is a handful of mint leaves.',
    'up and leave the carpet.',
    '|    1 | [rushwash] bunch of leaves                                |  Herb  |',
    'You leave north.',
    'The guard says: Nobody leaves:',
  ]) assert.ok(!isPasserBy(l), l);
});

test('passer-by: a mob moving in its own words (std/living/move.c m_in/m_out)', () => {
  assert.deepEqual(movedLine('The grouchy dark-eyed orc lopes southeast.'), { who: 'The grouchy dark-eyed orc', dir: 'out' });
  assert.deepEqual(movedLine('The friendly muscular female elf leaves north.'), { who: 'The friendly muscular female elf', dir: 'out' });
  assert.deepEqual(movedLine('A friendly muscular female elf arrives from the west.'), { who: 'A friendly muscular female elf', dir: 'in' });
  assert.deepEqual(movedLine('A huge troll stomps in from the south.'), { who: 'A huge troll', dir: 'in' });
  assert.deepEqual(movedLine('The famous orc sneaks sneaking north.')?.dir, 'out');
  assert.equal(movedLine('The angry red-eyed orc looks north.'), null);
  assert.equal(movedLine('The grouchy dark-eyed orc growls dangerously.'), null);
  assert.equal(movedLine('You leave north.'), null);
  assert.ok(isPasserBy('The grouchy dark-eyed orc lopes southeast.'));
});
