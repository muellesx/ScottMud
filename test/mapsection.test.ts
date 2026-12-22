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
