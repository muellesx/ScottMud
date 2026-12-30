import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMenu, parseListing, joinListings, menuWords } from '../src/renderer/shop';
import { askList, listingCommand, listsKind, mergeListings, setListing, tidyCmd, workedCommand, ASKS, type Listings } from '../src/renderer/listings';

// (as the game wrote them, from Scar's transcripts)
const PUB = ['\t+--------------------------------------------+', '\t|   Drinks                                   |', '\t|   ======================================   |', '\t|   Dark Beer . . . . . . . . . . .  12 cc   |', '\t|   Red Wine. . . . . . . . . . . .  24 cc   |', '\t|   - Made with fresh grapes                 |', '\t+--------------------------------------------+'].join('\n');
const INN = ["Drinks:", '', " 1. 'A mug of good beer' .............   20 cc", " 2. 'A tall glass of ale' ................   51 cc", '', 'Snacks:', " 6. 'A bologna sandwich' ...............   40 cc"].join('\n');
const STOCK = '| Name | Category | Qty. |  P  G  S  C |\n| keen battle axe   | Axe      |    1 |  1  1 11 10 |\n| small torch | General | 2 | 0 1 3 0 |';
const EQUIP = '| Name | Category |  P  G  S  C |\n| A small torch | General | 0 1 3 0 |\n| A weather-worn leather backpack | General | 0 4 9 2 |';

test('menu: names and prices, whatever the layout', () => {
  const got = (t: string) => parseMenu(t).wares.map(w => [w.name, w.cc]);
  assert.deepEqual(got(PUB), [['dark beer', 12], ['red wine', 24]]);
  assert.deepEqual(got(INN), [['mug of good beer', 20], ['tall glass of ale', 51], ['bologna sandwich', 40]]);
  assert.deepEqual(got('   Golden Ale               ...  1 silver and 3 copper coins\n   Whiskey from Dol Amroth  ...    1 gold and 3 silver coins'), [['golden ale', 15], ['whiskey from dol amroth', 180]]);
  assert.deepEqual(got('\t|    Saddlebag . . . . . . . . . .  12 g 6 sc        |\n\t|    Ankle bells. . . . . . . . .    1g  6 sc        |'), [['saddlebag', 1800], ['ankle bells', 216]]);
  assert.deepEqual(got('  | Rack of Lamb                   |  13 sc ||\n  | Rotisserie Chicken (whole)     |  50 sc ||'), [['rack of lamb', 156], ['rotisserie chicken', 600]]);
  assert.deepEqual(got(' - brand new large torch   100cc\n - rugged leather dufflebag 600cc'), [['brand new large torch', 100], ['rugged leather dufflebag', 600]]);
  // a price a size
  assert.deepEqual(parseMenu('   ale ................ 13 /  7 cc').wares, [{ name: 'ale', count: 1, cc: 7, maxCc: 13, menu: true }]);
});

test('menu: a price in a sentence, or a fee, is no ware', () => {
  for (const t of ['The price for all hairstyles is 100 copper coins.', 'The costs range from 150cc to 650cc.', 'All drinks are only 24 silver coins!', '|     Initial fee <pay fee> ........................... 50 pc   |', 'a trip up to 1200 gold for a man-o-war-type ship.'])
    assert.deepEqual(parseMenu(t).wares, [], t);
});

test('listing: a stock list by "list", a menu by what is read, either by the other when it must', () => {
  assert.equal(parseListing('list', STOCK).wares[0].name, 'keen battle axe');
  assert.equal(parseListing('read menu', PUB).wares.length, 2);
  assert.equal(parseListing('list', PUB).wares.length, 2);
  assert.equal(parseListing('list', 'The store room is currently empty.').empty, true);
});

test('listing: several lists as one, each thing under the first that has it', () => {
  const l = joinListings([{ cmd: 'list', text: STOCK }, { cmd: 'list equipment', text: EQUIP }]);
  assert.deepEqual(l.wares.map(w => [w.name, w.list]), [['keen battle axe', 'list'], ['small torch', 'list'], ['weather-worn leather backpack', 'list equipment']]);
});

test('listing command: worked out from what has been typed there', () => {
  const es = [{ cmd: 'exa menu', reply: PUB }, { cmd: '[claude] read the menu', reply: PUB }, { cmd: 'read sign', reply: 'Keep off the grass.' }, { cmd: 'list', reply: STOCK }, { cmd: 'list equipment', reply: EQUIP }];
  assert.equal(workedCommand('drink', es), 'read menu');
  assert.equal(workedCommand('weapons', es), 'list');
  assert.equal(workedCommand('equipment', es), 'list equipment');
  assert.equal(workedCommand('herbs', es), null);
  // (a plain list without light or packs isn't where the equipment is)
  assert.equal(listsKind('equipment', 'list', '| Name | Qty | P G S C |\n| keen battle axe | 1 | 1 1 11 10 |'), false);
  assert.equal(listsKind('armour', 'list', STOCK), true); // (none in today)
  assert.equal(tidyCmd(' Read  the Menu '), 'read menu');
});

test('listing command: one that serves several flags is sent once', () => {
  assert.deepEqual(askList({ weapons: 'list', armour: 'list', equipment: 'list equipment', food: 'read menu', drink: 'read menu', gems: null, magic: '' }),
    [{ cmd: 'list', ids: ['weapons', 'armour'] }, { cmd: 'list equipment', ids: ['equipment'] }, { cmd: 'read menu', ids: ['food', 'drink'] }]);
});

test('listing command: the player\'s stands; one looked for in vain is looked for again a day later', () => {
  const r: { listings?: Listings } = {}, now = Date.parse('2026-12-30T12:00:00Z');
  assert.equal(listingCommand(r, 'food', []), null);
  setListing(r, 'food', '', 'seen', '2026-12-30T11:00:00Z');
  assert.equal(listingCommand(r, 'food', [], now), '');
  assert.equal(listingCommand(r, 'food', [], now + 86400_000), null);
  assert.equal(listingCommand(r, 'food', [{ cmd: 'read menu', reply: PUB }], now), 'read menu'); // (found since)
  setListing(r, 'food', 'read slate', 'player');
  assert.equal(setListing(r, 'food', 'read menu', 'claude'), false);
  assert.equal(listingCommand(r, 'food', []), 'read slate');
  const b: { listings?: Listings } = { listings: { food: { cmd: 'list', by: 'seen', at: '' } } };
  mergeListings(r, b);
  assert.equal(b.listings!.food!.cmd, 'read slate');
  setListing(r, 'food', null, 'player');
  assert.equal(r.listings, undefined);
});

test('listing command: only commands that look are saved by Claude', () => {
  for (const c of ['list', 'list equipment', 'read menu', "exa smith's slate"]) assert.ok(ASKS.test(c), c);
  for (const c of ['buy beer', 'sell all', 'list; sell all', 'read menu\nsell all', 'drop pack']) assert.ok(!ASKS.test(c), c);
});

test('buying off a menu: the whole name, then a word nothing else there shares', () => {
  const all = ['pint of ale', 'nice cold beer', 'elven wine', 'house wine', 'bale of hay', 'bundle of hay'];
  assert.deepEqual(menuWords('pint of ale', all), ['pint of ale', 'ale', 'pint']);
  assert.deepEqual(menuWords('nice cold beer', all), ['nice cold beer', 'beer']);
  assert.deepEqual(menuWords('elven wine', all), ['elven wine']);
  assert.ok(menuWords('bale of hay', all).includes('bale'));
});
