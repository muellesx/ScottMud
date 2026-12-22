import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseShopList, buyWord, coinsShort } from '../src/renderer/shop';

// (lines as Scar's logs have them, from a smithy's "list": lib/shop.c shop_hook_list_object)
const LIVE = [
  'An impressive axe        6 gold, 9 silver and 10 copper coins.',
  'A dwarven iron platemail 4 gold, 5 silver and 2 copper coins.',
  'A shimmering axe         4 silver coins.',
  'A pair of copper leggings3 silver and 11 copper coins.',
  'An impressive axe        6 gold, 6 silver and 4 copper coins.',
  'A sharp longsword        2 gold and 3 silver coins.',
  '> ',
].join('\n');

test('shop: a list read into wares, copies counted together at their cheapest and dearest', () => {
  const l = parseShopList(LIVE);
  assert.equal(l.truncated, false);
  assert.equal(l.empty, false);
  assert.deepEqual(l.wares.map(w => w.name), ['impressive axe', 'dwarven iron platemail', 'shimmering axe', 'pair of copper leggings', 'sharp longsword']);
  const axe = l.wares[0];
  assert.equal(axe.count, 2);
  assert.equal(axe.cc, 6 * 144 + 6 * 12 + 4);
  assert.equal(axe.maxCc, 6 * 144 + 9 * 12 + 10);
  assert.equal(l.wares[2].cc, 48);
  // (a name of 25 letters runs into its price)
  assert.equal(l.wares[3].cc, 3 * 12 + 11);
});

test('shop: a cheap thing, a truncated list, an empty store, and a reply that is no list', () => {
  const l = parseShopList('A torch                  That item wouldn\'t cost you much.\nTruncated...\n');
  assert.equal(l.wares[0].name, 'torch');
  assert.equal(l.wares[0].cc, 0);
  assert.equal(l.truncated, true);
  assert.equal(parseShopList('The store room is currently empty.').empty, true);
  const no = parseShopList('What?');
  assert.equal(no.wares.length, 0);
  assert.equal(no.empty, false);
});

test('shop: what to buy a ware by, and prices short', () => {
  assert.equal(buyWord('pair of old gloves'), 'old gloves');
  assert.equal(buyWord('sharp longsword'), 'sharp longsword');
  assert.equal(coinsShort(6 * 144 + 9 * 12 + 10), '6g 9s 10c');
  assert.equal(coinsShort(1728 + 12), '1p 1s');
  assert.equal(coinsShort(0), 'next to nothing');
});
