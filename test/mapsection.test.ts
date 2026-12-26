import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sectionId, sectionTitle } from '../src/shared/mapsection';

test('mapsection: the same art is the same section, and its banner names it', () => {
  const art = '\n                   =============\n                   GONT LOWLANDS\n                   =============\n\n                        o\n';
  assert.equal(sectionId(art), sectionId(String(art)));
  assert.notEqual(sectionId(art), sectionId(art + ' '));
  assert.equal(sectionTitle(art), 'Gont Lowlands');
  assert.equal(sectionTitle('        ====================\n        MOUNTAIN PATH, SOUTH\n        ====================\n'), 'Mountain Path, South');
  assert.equal(sectionTitle('  o - o\n  |   |\n'), undefined);
  assert.equal(sectionTitle('=====\n| | | Shops\n=====\n'), undefined, 'map lines are no name');
});

test('mapsection: a one-line banner names its art too', () => {
  assert.equal(sectionTitle('\n                  -= PLAINS OF ABANASINIA =-\n\n   o-o\n'), 'Plains of Abanasinia');
});

test('mapsection: a sign drawn as a slanted box, and a name alone on the top line, name their art (Athas)', () => {
  assert.equal(sectionTitle('. . . ./\\/\\  ______________________________\n.   o-o /\\/\\.\\/\\ / Wilderness Southwest of Tyr /\n. o\'/\\ `o ~~~~~~~~~~~~~~~~~~~~~~ \n'), 'Wilderness Southwest of Tyr');
  assert.equal(sectionTitle('\n           Great Salt Flat\n\n            o - o - o - o\n            |   |   |   |\n'), 'Great Salt Flat');
  assert.equal(sectionTitle('  o - o\n  |   |\n\n  o\n'), undefined, 'map lines are no name');
});
