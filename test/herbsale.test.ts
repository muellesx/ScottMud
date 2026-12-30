import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readHerbSale } from '../src/renderer/herbsale';
import { parseShopList } from '../src/renderer/shop';
import { isPasserBy } from '../src/renderer/passerby';
import { Finances } from '../src/renderer/finances';

// (Scar's log of 2026-12-30, the herbalist by Michel Delving)
const HOBBIT = 'The wizened elderly female hobbit chatters: I shall pay you handsomely for these herbs.\nThe wizened elderly female hobbit places three snow-white mushrooms in a pouch.\nThe wizened elderly female hobbit hands you five silver and a copper coins and completes the transaction.\n> ';

test('a herb sale in a herbalist\'s own words: how many, for how much', () => {
  assert.deepEqual(readHerbSale(HOBBIT, 3), { sold: true, all: true, count: 3, cc: 61 });
  assert.equal(readHerbSale(HOBBIT, 5).all, false);
});

test('a herb sale as most shops say it, and a refusal', () => {
  assert.deepEqual(readHerbSale('You got 16 gold and 8 silver coins.\nYou sold four bits of strange moss.\n> ', 4), { sold: true, all: true, count: 4, cc: 16 * 144 + 96 });
  assert.deepEqual(readHerbSale('You got 7 silver and 11 copper coins.\nYou sold five bunch of\nleaves.\n', 6), { sold: true, all: false, count: 5, cc: 95 });
  assert.deepEqual(readHerbSale('You got 2 gold coins.\nYou sold many green leaves.', 40), { sold: true, all: true, cc: 288 });
  assert.deepEqual(readHerbSale('You got 2 silver coins.\nYou sold a green leaf.\nYou got 2 silver coins.\nYou sold a green leaf.', 2), { sold: true, all: true, count: 2, cc: 48 });
  assert.deepEqual(readHerbSale('I don\'t want many pieces of white bark.\n> ', 20), { sold: false, all: false });
});

test('a herbalist\'s table of two herbs a line', () => {
  const l = parseShopList(['The wizened elderly female hobbit goes hmmmm.', 'The wizened elderly female hobbit chatters: These are the herbs I have in stock at the moment.', '',
    ' Qty   Herb Name          PC GC SC CC | Qty    Herb Name          PC GC SC CC', '-----------------------------------------------------------------------------',
    '    1  adildra             0  0  2  2 |   215  adillyp weed        0  1  2  7 ', '  250  beatha              1  3  4  7 |     2  bee balm            0  5  8  9 ', '    9  sumac               0  1  6  0 |', '> '].join('\n'));
  assert.deepEqual(l.wares.map(w => [w.name, w.count, w.cc]), [['adildra', 1, 26], ['adillyp weed', 215, 175], ['beatha', 250, 1728 + 3 * 144 + 55], ['bee balm', 2, 5 * 144 + 105], ['sumac', 9, 216]]);
  assert.equal(parseShopList('List what? <list chapters> perhaps?').wares.length, 0);
});

test('coins a herbalist hands over are counted', () => {
  const f = new Finances(null);
  for (const l of HOBBIT.split('\n')) f.line(l);
  assert.deepEqual([f.data.held.coins.silver, f.data.held.coins.copper], [5, 1]);
});

test('a herbalist putting leaves away isn\'t someone leaving', () => {
  assert.equal(isPasserBy('The wizened elderly female hobbit places ten green leaves in a pouch.'), false);
  assert.equal(isPasserBy('The wizened elderly female hobbit hands you five silver and a copper coins and completes the transaction.'), false);
  assert.equal(isPasserBy('The wizened elderly female hobbit leaves north.'), true);
});
