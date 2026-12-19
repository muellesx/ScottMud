import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTime, closesAtNight, Daytime, regionOf, shopBuys, isNight } from '../src/renderer/daytime';

test('time of day from descriptions (lines seen live)', () => {
  assert.deepEqual(readTime('You are standing on Kingsroad. You are on the east side, about one third up the hill. It is night in Rohan. The dark sky above you is full of bright stars'), { word: 'night', region: 'Rohan' });
  assert.deepEqual(readTime('It is morning in Rohan. The sun has worked its way up the clear sky.'), { word: 'morning', region: 'Rohan' });
  assert.deepEqual(readTime('It is night in Pelennor. The moon tilts'), { word: 'night', region: 'Pelennor' });
  assert.deepEqual(readTime('It is afternoon in the Shire, and the smell of cakes cooking drifts from'), { word: 'afternoon', region: 'Shire' });
  assert.deepEqual(readTime('It is evening within the Stormshire Forest. The pale light'), { word: 'evening', region: 'Stormshire Forest' });
  assert.equal(readTime('It is day in this hidden forward scouting camp established'), null, 'not a region\'s name');
  assert.equal(readTime('It is closed.'), null);
});

test('shops that keep hours, by what they said', () => {
  assert.ok(closesAtNight('The shop is closed at night. Please come back in the morning.'));
  assert.ok(closesAtNight("The sign states: 'Bendars General Shop' in golden letters. Under it is written:  'Open from dawn to dusk'."));
  assert.ok(!closesAtNight('The owner of the store keeps you from going there.'));
  assert.ok(!closesAtNight('The door to the store is closed and locked.'));
  assert.ok(isNight('night') && !isNight('morning') && !isNight(null));
});

test('the time in a region goes stale', () => {
  let t = 0;
  const d = new Daytime(() => t);
  d.line('It is night in Rohan. The dark sky above you is full of bright stars.');
  assert.equal(d.now('Rohan'), 'night');
  t = 10 * 60_000; d.line('It is morning in Rohan.');
  assert.equal(d.now('Rohan'), 'morning');
  t += 31 * 60_000;
  assert.equal(d.now('Rohan'), null);
  assert.equal(d.now('Pelennor'), null);
});

test('a shop keeps the time of the street outside it', () => {
  const rooms = {
    shop: { id: 'shop', desc: "You stand in Alwine's Armoury. Here you can sell or buy all kinds of weapons and armours.", exits: { west: 'street' } },
    street: { id: 'street', desc: 'You are standing on Kingsroad. It is night in Rohan. This is an area of Edoras mainly used for shops.', exits: { east: 'shop' } },
    far: { id: 'far', desc: 'A cave.', exits: {} },
  };
  assert.equal(regionOf('shop', rooms), 'Rohan');
  assert.equal(regionOf('far', rooms), null);
});

test('what a shop buys, from its description', () => {
  assert.equal(shopBuys("You stand in Bendar's General Store. Here you can sell or buy all kind of things, except weapons and armours."), 'not weapons or armour');
  assert.equal(shopBuys("You stand in Alwine's Armoury. Here you can sell or buy all kinds of weapons and armours. Alwine, the owner, has made a poster, which you can read if you like. He can value weapons and armours if you want him to. To buy or sell items that are neither armours nor weapons, please visit Bendar's General Store. The street is to the west and the storeroom is to the east."), 'weapons and armour only', 'sending you elsewhere for other things is not what it buys');
  assert.equal(shopBuys('You are in the local shop. Here you can sell and buy stuff.'), null);
});
