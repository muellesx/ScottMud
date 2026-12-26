import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickWord } from '../src/renderer/pickword';

test('picking one of the room\'s living: an ordinal over every one its words fit (Scar\'s log, 2026-12-22)', () => {
  const room = new Map([['gullible chubby male aghar', 1], ['gullible chubby female aghar', 1], ['scared sickly female aghar', 1]]);
  assert.equal(pickWord('gullible chubby male aghar', 1, room), 'first gullible aghar');
  assert.equal(pickWord('gullible chubby female aghar', 1, room), 'second gullible aghar');
  assert.equal(pickWord('scared sickly female aghar', 1, room), 'scared aghar');
  // (copies of one description, with another that answers to the same words before them)
  const orcs = new Map([['thin dirty orc', 1], ['thin grey orc', 2]]);
  assert.equal(pickWord('thin grey orc', 2, orcs), 'third thin orc');
  // (a learnt word, unless something else here answers to it)
  assert.equal(pickWord('scared sickly female aghar', 1, room, 'sickly aghar'), 'sickly aghar');
  assert.equal(pickWord('scared sickly female aghar', 1, room, 'aghar'), 'scared aghar');
  assert.equal(pickWord('kobold', 1, new Map([['kobold', 1]])), 'kobold');
});

test('pickWord: what someone "of" somewhere is called comes before the "of" (the game knows him as a guardsman)', () => {
  const here = new Map([['elite guardsman of kabal', 6], ['watchful male human', 1], ['gatekeeper', 1]]);
  assert.equal(pickWord('elite guardsman of kabal', 2, here), 'second elite guardsman');
  assert.equal(pickWord('gatekeeper', 1, here), 'gatekeeper');
});
