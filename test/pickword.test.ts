import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickWord } from '../src/renderer/pickword';

test('picking one of the room\'s living: an ordinal over every one its words fit (Scar\'s log, 2026-12-22)', () => {
  const room = new Map([['gullible chubby male aghar', 1], ['gullible chubby female aghar', 1], ['scared sickly female aghar', 1]]);
  assert.equal(pickWord('gullible chubby male aghar', 1, room), 'first aghar');
  assert.equal(pickWord('gullible chubby female aghar', 1, room), 'second aghar');
  assert.equal(pickWord('scared sickly female aghar', 1, room), 'third aghar');
  const orcs = new Map([['thin dirty orc', 1], ['thin grey orc', 2]]);
  assert.equal(pickWord('thin grey orc', 2, orcs), 'third orc');
  assert.equal(pickWord('kobold', 1, new Map([['kobold', 1], ['thin orc', 1]])), 'kobold');
  // (a noun that isn't the description's own: the cityguards are humans to the game, and so is the traveller)
  const gate = new Map([['wandering male human', 1], ['strong cityguard', 2]]);
  const nouns = (d: string) => (d === 'strong cityguard' ? ['human'] : [d.split(' ').pop()!]);
  assert.equal(pickWord('strong cityguard', 2, gate, nouns), 'third human');
});

test('pickWord: what someone "of" somewhere is called comes before the "of" (the game knows him as a guardsman)', () => {
  const here = new Map([['elite guardsman of kabal', 6], ['watchful male human', 1], ['gatekeeper', 1]]);
  assert.equal(pickWord('elite guardsman of kabal', 2, here), 'second guardsman');
  assert.equal(pickWord('gatekeeper', 1, here), 'gatekeeper');
});
