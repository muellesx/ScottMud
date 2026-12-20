import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPasserBy } from '../src/renderer/passerby';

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
