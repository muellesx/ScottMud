import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ShipWatch } from '../src/renderer/ships';

test('ship watch: in from the room contents, gone when it moves away, in again when it navigates in; docked aboard', () => {
  const w = new ShipWatch();
  w.line('There are two obvious exits: north and board ship.');
  assert.equal(w.line('A large merchant ship and Genesis ShipLines sign.'), 'in');
  assert.ok(w.shipIn && w.shiplineSign);
  assert.equal(w.line('The large merchant ship starts moving away.'), 'gone');
  assert.equal(w.shipIn, false);
  w.line('There is one obvious exit: north.');
  assert.equal(w.line('Genesis ShipLines sign.'), null);
  assert.ok(!w.shipIn && w.shiplineSign, 'just the sign: a dock with no ship in');
  assert.equal(w.line('A swift green ship navigates in.'), 'in');
  assert.ok(w.shipIn);
  assert.equal(w.line('The massive muscular male human howls: Last Call from Genesis ShipLines! The swift green ship leaves for Gelan in 20 seconds!'), null, 'already in');
  assert.equal(w.line('The ship sways slightly in the wind.'), null);
  assert.equal(w.line('The massive muscular male human shouts: We have arrived at Gelan! Disembark!'), 'docked');
  assert.equal(w.line('The crew throws the anchor! Splash!'), 'docked');
  assert.equal(w.line('The massive muscular male human shouts: Next stop is Sparkle!'), null);
});
