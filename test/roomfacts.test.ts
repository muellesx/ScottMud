import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setFact, known, said, yes, textOf, mergeFacts, takeOldFlags, type Facts } from '../src/renderer/roomfacts';
import { Places, sellPlaces, foodPlaces, shopKnowledge, type PlaceRoom, type Reply } from '../src/renderer/places';
import { tickFacts } from '../src/renderer/roomdetails';
import { Mapper } from '../src/renderer/mapper';
import { Transcriber } from '../src/renderer/transcript';
import { DEFAULT_SETTINGS } from '../src/shared/types';

test('facts: the player\'s word stands over the game\'s and Claude\'s until the player takes it back', () => {
  const r: { facts?: Facts } = {};
  assert.equal(setFact(r, 'dark', true, 'game'), true);
  assert.equal(setFact(r, 'dark', true, 'game'), false); // (no news)
  assert.equal(setFact(r, 'dark', false, 'player'), true);
  assert.equal(setFact(r, 'dark', true, 'game'), false);
  assert.equal(known(r, 'dark'), false); assert.equal(said(r, 'dark'), false);
  assert.equal(setFact(r, 'dark', null, 'player'), true);
  assert.equal(r.facts, undefined);
  assert.equal(setFact(r, 'dark', true, 'game'), true);
  assert.equal(said(r, 'dark'), undefined); assert.equal(yes(r, 'dark'), true);
  // (the player agreeing makes it the player's)
  assert.equal(setFact(r, 'dark', true, 'player'), true); assert.equal(said(r, 'dark'), true);
});

test('facts: a map saved with the old fields is read into facts, and they go', () => {
  const r = { id: 'a', dark: false, dangerous: true, meditate: true, herbShop: true, herbIdentifier: 'human', interest: 'A riddle.' } as { facts?: Facts };
  assert.equal(takeOldFlags(r), true); assert.equal(takeOldFlags(r), false);
  assert.deepEqual(Object.keys(r).sort(), ['facts', 'id']);
  assert.equal(known(r, 'dark'), false); assert.equal(said(r, 'dangerous'), true); assert.equal(yes(r, 'meditate'), true);
  assert.equal(yes(r, 'herbs'), true); assert.equal(textOf(r, 'herbNamer'), 'human'); assert.equal(textOf(r, 'interest'), 'A riddle.');
});

test('facts: merging duplicates keeps danger, the player\'s word, and both notes', () => {
  const a: { facts?: Facts } = {}, b: { facts?: Facts } = {};
  setFact(a, 'dangerous', true, 'player'); setFact(a, 'shop', false, 'player'); setFact(a, 'interest', 'One.', 'claude'); setFact(a, 'dark', true, 'game');
  setFact(b, 'shop', true, 'game'); setFact(b, 'interest', 'Two.', 'claude'); setFact(b, 'dark', false, 'player');
  mergeFacts(a, b);
  assert.equal(yes(b, 'dangerous'), true); assert.equal(said(b, 'shop'), false); assert.equal(textOf(b, 'interest'), 'Two.; One.'); assert.equal(known(b, 'dark'), false);
});

const rig = () => {
  const rooms: Record<string, PlaceRoom> = {
    a: { id: 'a', name: 'General store', desc: 'A store.' }, b: { id: 'b', name: 'Dusty cellar', desc: 'A cellar.' },
    c: { id: 'c', name: 'The Prancing Pony Inn', desc: 'An inn.', summary: 'A menu: roast duck for sale, and ale.' },
  };
  const t: Record<string, Reply[]> = {};
  return { rooms, t, places: new Places({ rooms: () => rooms, replies: id => t[id] ?? [] }) };
};

test('places: worked out with why, looked at again when something new is seen there', () => {
  const { rooms, t, places } = rig();
  assert.equal(places.refresh(), true); assert.equal(places.refresh(), false);
  assert.deepEqual([...places.rooms('shop')], ['a']);
  assert.deepEqual(places.info(rooms.a, 'shop'), { on: true, by: 'name', why: 'General store' });
  assert.equal(places.proven(rooms.a, 'shop'), false);
  t.b = [{ cmd: 'sell all', reply: 'You sold a notched longsword.' }];
  assert.equal(places.is(rooms.b, 'shop'), true); assert.equal(places.proven(rooms.b, 'shop'), true); assert.equal(places.info(rooms.b, 'weapons').by, 'seen');
  assert.equal(places.refresh(), true); assert.ok(places.rooms('weapons').has('b'));
});

test('places: what the player says comes first, everywhere it is used', () => {
  const { rooms, t, places } = rig();
  setFact(rooms.a, 'shop', false, 'player'); setFact(rooms.b, 'shop', true, 'player'); setFact(rooms.c, 'food', false, 'player'); setFact(rooms.b, 'equipment', true, 'player');
  places.refresh();
  assert.deepEqual([...places.rooms('shop')], ['b']); assert.equal(places.is(rooms.a, 'shop'), false); assert.deepEqual([...places.rooms('food')], []);
  const list = Object.values(rooms), T = (id: string) => t[id] ?? [];
  assert.deepEqual(sellPlaces(list, T).map(x => x.roomId), ['b']); assert.deepEqual(foodPlaces(list, T), []);
  assert.deepEqual(shopKnowledge(list, T).map(x => [x.roomId, x.light]), [['b', true]]);
  setFact(rooms.a, 'shop', null, 'player'); places.refresh();
  assert.deepEqual([...places.rooms('shop')].sort(), ['a', 'b']);
});

test('mapper: facts set by hand can be undone; the game doesn\'t write over them; herb spots, exits and areas', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  m.roomSeen({ name: 'Cave', desc: 'A cave.', exits: ['north', 'crawl hole'] });
  const id = m.current!.id, r = () => m.data.rooms[id];
  m.setFact(id, 'dark', false); m.setDark(id, true);
  assert.equal(known(r(), 'dark'), false);
  assert.equal(m.undo(), true); assert.equal(known(r(), 'dark'), undefined);
  m.setHerbSpot(id, 'spot'); m.herbSearched(id, false); assert.equal(r().herbs!.spot, 'spot');
  m.setHerbSpot(id, 'none'); m.herbSearched(id, true, 'mint'); assert.equal(r().herbs!.spot, 'spot'); assert.equal(r().herbs!.by, undefined);
  assert.equal(m.setExitMark(id, 'crawl hole', 'portals', true), true); assert.deepEqual(r().portals, ['crawl hole']);
  assert.equal(m.setExitMark(id, 'north', 'portals', true), false); // (a compass way is never one)
  m.setExitMark(id, 'crawl hole', 'portals', false); assert.equal(r().portals, undefined);
  m.setPrereq(id, 'north', ['open door'], false); assert.equal(r().hidden, undefined); // (set by hand: listed or not is his to say)
  m.leaveOutOfAreas([id]); assert.equal(r().areaByPlayer, true); m.areaToClaude(id); assert.equal(r().noArea, undefined); assert.equal(r().areaByPlayer, undefined);
});

test('herb spots: a find told apart goes from its look to its name, and no find is lost or counted twice', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  m.roomSeen({ name: 'Glade', desc: 'A glade.', exits: ['north'] });
  const id = m.current!.id, look = 'brown broad-headed mushroom', tyelka = `[tyelka] ${look}`, f = () => Object.fromEntries(Object.entries(m.data.rooms[id].herbs!.found!).map(([k, v]) => [k, v.n]));
  m.herbSearched(id, true, look); m.herbSearched(id, true, look);
  assert.equal(m.herbNamed(id, look, tyelka), true); assert.deepEqual(f(), { [look]: 1, [tyelka]: 1 });
  assert.equal(m.herbNamed(id, look, tyelka), true); assert.deepEqual(f(), { [tyelka]: 2 });
  assert.equal(m.herbNamed(id, look, tyelka), false); assert.deepEqual(f(), { [tyelka]: 2 });
});

test('transcripts by room: kept up as entries come in, and read afresh when others are loaded', () => {
  const t = new Transcriber(() => '^> ', () => {});
  const e = (roomId: string, cmd: string, minor = false) => ({ roomId, roomName: '', at: '', by: 'player' as const, cmd, reply: 'x', ...(minor ? { minor: true } : {}) });
  t.load([e('a', '1'), e('b', '2'), e('a', '3', true)]);
  assert.deepEqual(t.forRoom('a').map(x => x.cmd), ['1']); assert.deepEqual(t.forRoom('a', true).map(x => x.cmd), ['1', '3']);
  t.entries.push(e('a', '4')); assert.equal(t.roomEntries('a').length, 3);
  t.load([e('a', '9')]); assert.deepEqual(t.roomEntries('a').map(x => x.cmd), ['9']); assert.deepEqual(t.forRoom('b'), []);
});

test('flags: a bank that changes coins and a deposit that keeps them are two things', () => {
  const { rooms, t, places } = rig();
  // (Minas Tirith, from Scar's logs: the Bank of Gondor, and the branch of the money-deposit service)
  t.a = [{ cmd: 'minimize coins', reply: 'You minimize your coins. You pay 139 silver and 238 copper coins and receive 9 gold, 9 silver and 7 copper coins.' }, { cmd: 'deposit all coins', reply: 'What?' }];
  t.b = [{ cmd: 'minimize coins', reply: 'What?' }, { cmd: 'deposit all coins', reply: 'The gnome says: You deposited eighteen gold coins.' }];
  assert.deepEqual([places.is(rooms.a, 'bank'), places.is(rooms.a, 'deposit')], [true, false]);
  assert.deepEqual([places.is(rooms.b, 'bank'), places.is(rooms.b, 'deposit')], [false, true]);
});

test('flags: lamps, torches and packs on a price list are equipment', () => {
  const { rooms, t, places } = rig();
  t.b = [{ cmd: 'list equipment', reply: 'A leather backpack    2 gold coins' }];
  assert.equal(places.is(rooms.b, 'equipment'), true); assert.equal(places.is(rooms.c, 'equipment'), false);
});

test('flags: ticking a trade makes a shop, unticking the last one unmakes it, and back to what was found takes the word off', () => {
  const { rooms, t, places } = rig(), b = rooms.b as unknown as import('../src/renderer/mapper').Room;
  const tick = (id: Parameters<typeof tickFacts>[2], on: boolean) => { for (const [k, v] of Object.entries(tickFacts(places, b, id, on))) setFact(b, k as 'shop', v as boolean | null, 'player'); };
  tick('herbs', true); assert.equal(places.is(rooms.b, 'shop'), false);
  tick('gems', true); assert.equal(places.is(rooms.b, 'shop'), true);
  tick('herbs', false); assert.equal(places.is(rooms.b, 'shop'), true);
  tick('gems', false); assert.equal(said(b, 'shop'), false);
  tick('herbs', true); assert.equal(said(b, 'shop'), undefined);
  t.b = [{ cmd: 'sell all', reply: 'You sold a notched longsword.' }];
  tick('weapons', false); assert.equal(places.is(rooms.b, 'weapons'), false);
  tick('weapons', true); assert.equal(b.facts?.weapons, undefined); assert.equal(places.is(rooms.b, 'weapons'), true);
});

test('flags: several facts set together are one Undo', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  m.roomSeen({ name: 'Cave', desc: 'A cave.', exits: ['north'] });
  const id = m.current!.id;
  m.setFacts(id, { gems: true, shop: true }); assert.equal(yes(m.data.rooms[id], 'shop'), true);
  m.undo(); assert.equal(m.data.rooms[id].facts, undefined);
});
