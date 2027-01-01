import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseShopList, coinsShort, saidLimit, shopLimit, bulkOf } from '../src/renderer/shop';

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

test('shop: prices short', () => {
  assert.equal(coinsShort(6 * 144 + 9 * 12 + 10), '6g 9s 10c');
  assert.equal(coinsShort(1728 + 12), '1p 1s');
  assert.equal(coinsShort(0), 'next to nothing');
});

// (the shops' own lists, as Scar's transcripts have them)
test('shop: a boxed table with name, category, quantity and the four coins (Green Oaks)', () => {
  const t = [
    '+--------------------------------------------------------------------------+',
    '|                 Name                     | Category | Qty. |  P  G  S  C |',
    '|                                          |          |      |             |',
    '| heavy steel bardiche                     | Axe      |    1 |  0  9  1 10 |',
    '| old rusty sword                          | Sword    |    4 |  0  0 11 10 |',
    '| pair of steel bracers                    | Arms     |    2 |  0 11  6  5 |',
    '| long bastard sword                       | Sword    |    1 |  1  2  6  7 |',
    '+--------------------------------------------------------------------------+',
  ].join('\n');
  const l = parseShopList(t);
  assert.deepEqual(l.wares.map(w => [w.name, w.count, w.category]), [['heavy steel bardiche', 1, 'Axe'], ['old rusty sword', 4, 'Sword'], ['pair of steel bracers', 2, 'Arms'], ['long bastard sword', 1, 'Sword']]);
  assert.equal(l.wares[0].cc, 9 * 144 + 12 + 10);
  assert.equal(l.wares[3].cc, 1728 + 2 * 144 + 6 * 12 + 7);
});

test('shop: the gem table, short-coin lines, a gem stock list and a stall', () => {
  const gems = parseShopList('+----+\n| Qty |           Gem Name             |     P   G  S  C    |\n|     |                                |                    |\n|   1 | blue topaz                     |      0  7  2  4    |\n|  13 | golden pyrite                  |      0  0  2  2    |');
  assert.deepEqual(gems.wares.map(w => [w.name, w.count, w.cc]), [['blue topaz', 1, 7 * 144 + 2 * 12 + 4], ['golden pyrite', 13, 26]]);
  const short = parseShopList('A black halberd                      1 pc  9 gc  8 sc 10 cc\nA short broad cutlass                2 pc       11 sc  6 cc\nA short broad cutlass                1 pc 11 gc  5 sc  7 cc\nA stout black haversack (open)       1 pc  4 gc  2 sc  3 cc');
  assert.deepEqual(short.wares.map(w => [w.name, w.count]), [['black halberd', 1], ['short broad cutlass', 2], ['stout black haversack', 1]]);
  assert.equal(short.wares[1].cc, 1728 + 11 * 144 + 5 * 12 + 7);
  assert.equal(short.wares[1].maxCc, 2 * 1728 + 11 * 12 + 6);
  const stock = parseShopList('Spinels         (in stock:    2 ) -  1 pc  1 gc  3 sc 10 cc\nPyrites         (in stock:    4 ) -              2 sc  1 cc');
  assert.deepEqual(stock.wares.map(w => [w.name, w.count, w.cc]), [['spinels', 2, 1728 + 144 + 36 + 10], ['pyrites', 4, 25]]);
  const stall = parseShopList('For sale at the pillory store:\n   squashy tomato, 3 cc.');
  assert.deepEqual(stall.wares.map(w => [w.name, w.cc]), [['squashy tomato', 3]]);
  // (not a list: a library's answer, someone's compare)
  assert.equal(parseShopList('List what? <list chapters> perhaps?').wares.length, 0);
  assert.equal(parseShopList('Falawas is stronger than you.\nFalawas is more agile than you.').wares.length, 0);
});

test('shop: a herbalist, a food seller, and tables without a coin header', () => {
  assert.deepEqual(parseShopList('The herbalist says: I have:\n  499 labrador teas for 42 coppers each.\n  359 ronwathes for 56 coppers each.').wares.map(w => [w.name, w.count, w.cc]), [['labrador teas', 499, 42], ['ronwathes', 359, 56]]);
  assert.deepEqual(parseShopList('I have the following for sale:\n     Round of Cheese  210 coppers\n     Dried Fruit      10 coppers').wares.map(w => [w.name, w.cc]), [['round of cheese', 210], ['dried fruit', 10]]);
  const ariel = parseShopList('---------\n| 95  | adildra                        |   0 pc |   0 gc |   2 sc |   2 cc |\n| 276 | adillyp weed                   |   0 pc |   1 gc |   2 sc |   7 cc |');
  assert.deepEqual(ariel.wares.map(w => [w.name, w.count, w.cc]), [['adildra', 95, 26], ['adillyp weed', 276, 144 + 24 + 7]]);
  const hash = parseShopList('+----+\n| # |                      Item Name                     |     Item Price    |\n+----+\n| 1 | A heavy leather backpack (open)....................| 0 P  5 G 11 S  4 C|');
  assert.deepEqual(hash.wares.map(w => [w.name, w.count, w.cc]), [['heavy leather backpack', 1, 5 * 144 + 11 * 12 + 4]]);
});

test('shop panel: by price, cheapest first; weapons by hit/pen, armour by AC, best first, the unmeasured last', async () => {
  const { sortWares } = await import('../src/renderer/shopview');
  const w = (name: string, cc: number, category?: string) => ({ name, count: 1, cc, maxCc: cc, category });
  const wares = [w('sharp longsword', 900), w('rusty dagger', 120), w('chainmail', 1500), w('leather helm', 300), w('torch', 10), w('odd blade', 500), w('iron axe', 700, 'Axe')];
  const nums: Record<string, import('../src/renderer/shopview').WareNumbers> = {
    'sharp longsword': { kind: 'weapon', hit: 30, pen: 28 }, 'rusty dagger': { kind: 'weapon', hit: 12, pen: 10 },
    chainmail: { kind: 'armour', ac: 25 }, 'leather helm': { kind: 'armour', ac: 8 }, torch: { kind: 'other' },
    'odd blade': { kind: null }, 'iron axe': { kind: 'weapon' },
  };
  const names = (s: 'hitpen' | 'ac' | 'price') => sortWares(wares, s, x => nums[x.name]).map(x => x.name);
  assert.deepEqual(names('hitpen'), ['sharp longsword', 'rusty dagger', 'torch', 'leather helm', 'odd blade', 'iron axe', 'chainmail']);
  assert.deepEqual(names('ac'), ['chainmail', 'leather helm', 'torch', 'rusty dagger', 'odd blade', 'iron axe', 'sharp longsword']);
  assert.deepEqual(names('price'), ['torch', 'rusty dagger', 'leather helm', 'odd blade', 'iron axe', 'sharp longsword', 'chainmail']);
});

test('shop panel: a ware not in the Codex is told weapon or armour by its name or the shop\'s category', async () => {
  const { wareNumbers } = await import('../src/renderer/shopview');
  const w = (name: string, category?: string) => ({ name, count: 1, cc: 1, maxCc: 1, category });
  assert.equal(wareNumbers(undefined, w('impressive axe')).kind, 'weapon');
  assert.equal(wareNumbers(undefined, w('dwarven iron platemail')).kind, 'armour');
  assert.equal(wareNumbers(undefined, w('pair of copper leggings')).kind, 'armour');
  assert.equal(wareNumbers(undefined, w('thing', 'Helmet')).kind, 'armour');
  assert.equal(wareNumbers(undefined, w('oil flask', 'Light')).kind, 'other');
  assert.equal(wareNumbers(undefined, w('odd trinket')).kind, null);
});

test('shop: how many it sells at a time, by its own words (Scar\'s logs), and what a bulk buy asks for', () => {
  assert.equal(saidLimit('You cannot buy more than 6 items at a time!'), 6);
  assert.equal(saidLimit('The staff is good but can only fix a maximum of 10 items at a time.'), 10);
  assert.equal(saidLimit("You can only order a maximum\nof 10 items at a time since Tika isn't strong enough\nto carry more."), 10);
  assert.equal(saidLimit("You can't buy more than 20 at a time."), 20);
  assert.equal(saidLimit("You haven't got enough money to pay the price."), null);
  assert.equal(saidLimit('You order six onion soups and pay 1 gold coin.'), null);
  const said = [{ cmd: 'buy 10 oats', reply: 'You cannot buy more than 6 items at a time!' }, { cmd: 'buy 6 oats', reply: 'You order six creamed oatses and pay 1 gold coin.' }];
  assert.equal(shopLimit(said), 6);
  assert.deepEqual([bulkOf(undefined, null), bulkOf(undefined, 6), bulkOf(undefined, 20), bulkOf(15, 20), bulkOf(15, 6), bulkOf(4, null)], [10, 6, 10, 15, 6, 4]);
});
