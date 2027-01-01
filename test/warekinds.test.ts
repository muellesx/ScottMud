import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinListings } from '../src/renderer/shop';
import { lodging } from '../src/renderer/places';
import { wareKinds, wareTabs, kindLabel, herbTest } from '../src/renderer/warekinds';
import type { SaleId } from '../src/renderer/roomfacts';

const tabs = (cmd: string, text: string, ids: SaleId[]) => { const l = joinListings([{ cmd, text }]); return wareTabs(l.wares, wareKinds(l.wares, () => ids)).map(t => [kindLabel(t.kind), t.wares.map(w => w.name)]); };

test('shop tabs: a menu by its own headings, each tab cheapest first (the Silver Swan)', () => {
  assert.deepEqual(tabs('read menu', 'The pricelist reads:\n\nDRINKS:\n   Rimmon Cognac         ...    8 sc  4 cc\n   Spring Water          ...          9 cc\n\nHOT MEALS:\n   Filet of Venison      ...    3 gc\n   Creamed Oats          ...         10 cc\n\nROOMS:\n   Key for a room        ...    1 gc\n', ['food', 'drink']),
    [['Food', ['creamed oats', 'filet of venison']], ['Drink', ['spring water', 'rimmon cognac']], ['Lodging', ['key for a room']]]);
});
test('shop tabs: no headings, by name, and a name that doesn\'t say by what stands beside it (the Inn of the Last Home)', () => {
  assert.deepEqual(tabs('read menu', '   Small Beer      12 cc\n   Last Fizz       72 cc\n   An Apple        25 cc\n   Squirrel Surprise   80 cc\n\n   Rent a room for the night   1 gc\n', ['food', 'drink']),
    [['Food', ['apple', 'squirrel surprise']], ['Drink', ['small beer', 'last fizz']], ['Lodging', ['rent a room for the night']]]);
});
test('shop tabs: a stock list by the shop\'s kinds and names; one kind makes one tab; what nothing tells is Other', () => {
  const w = (name: string, cc: number, category?: string) => ({ name, count: 1, cc, maxCc: cc, category });
  const t = (ws: ReturnType<typeof w>[], ids: SaleId[]) => wareTabs(ws, wareKinds(ws, () => ids)).map(x => [x.kind, x.wares.map(y => y.name)]);
  assert.deepEqual(t([w('sharp longsword', 900), w('odd medicine stick', 5, 'Polearm'), w('chainmail', 50), w('silk purse', 9)], ['weapons', 'armour']), [['weapons', ['odd medicine stick', 'sharp longsword']], ['armour', ['chainmail']], ['equipment', ['silk purse']]]);
  assert.deepEqual(t([w('angurth', 144), w('adildra', 26)], ['herbs']), [['herbs', ['adildra', 'angurth']]]);
});
test('lodging: what it costs, where that\'s said', () => {
  const r = { id: 'r', name: 'An inn.', exits: {} } as Parameters<typeof lodging>[0], cc = (cmd: string, reply: string) => lodging(r, [{ cmd, reply }])?.cc;
  assert.equal(cc('buy room', 'You order a single room to spend the night in Edoras and pay 1 gold coin.'), 144);
  assert.equal(cc('buy key', 'You pay 12 silver coins and order yourself wooden key.'), 144);
  assert.equal(cc('read sign', '| are available for sale for 40cc if |\n| you <buy key>. |'), 40);
  assert.equal(cc('ask human menu', 'If you want to spend the night, you will have to buy a key.'), undefined);
});

test('shop tabs: a herbalist\'s potatoes and tea are herbs; a scabbard is no weapon; compound names', () => {
  const w = (name: string, cc = 1) => ({ name, count: 1, cc, maxCc: cc });
  const isHerb = herbTest(['darfern', 'poison ivy', 'ranindir', 'veronica']);
  const kinds = (ws: ReturnType<typeof w>[], ids: SaleId[]) => Object.fromEntries(wareKinds(ws, () => ids, undefined, isHerb));
  assert.deepEqual(kinds(['darferns', 'poison ivies', 'ranindir', 'veronicas', 'black potato', 'labrador tea', 'herb jar'].map(n => w(n)), ['food', 'drink']),
    { darferns: 'herbs', 'poison ivies': 'herbs', ranindir: 'herbs', veronicas: 'herbs', 'black potato': 'herbs', 'labrador tea': 'herbs', 'herb jar': 'equipment' });
  assert.deepEqual(kinds(['sword scabbard', 'shiny elven battleaxe', 'royal cloak', 'gold ring with an onyx', 'lump of coal'].map(n => w(n)), ['weapons', 'armour']),
    { 'sword scabbard': 'equipment', 'shiny elven battleaxe': 'weapons', 'royal cloak': 'armour', 'gold ring with an onyx': 'armour', 'lump of coal': 'other' });
});
