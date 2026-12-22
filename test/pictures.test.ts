import { test } from 'node:test';
import assert from 'node:assert/strict';
import { picturePrompt, stockPictureFor, sceneLikeness, STOCK_LIKENESS, areaPrompt, RoomPictures } from '../src/renderer/pictures';
import type { Room } from '../src/renderer/mapper';

const base: Room = { id: 'g1', name: 'Berth 4 - Kalaman', desc: 'This is the west pier of Sparkle harbour.', exits: {}, x: 0, y: 0, z: 0, sig: '', visits: 1 };

test('picture prompt: style, title and the room\'s own text only', () => {
  const r: Room = { ...base, short: 'Berth 4', notes: 'MY PRIVATE NOTE', summary: 'Quests: SECRET',
    findings: [{ item: 'sign', description: 'A sign marks this berth.', kind: 'feature', at: '' }, { item: 'clerk', description: 'npc stuff', kind: 'npc', at: '' }] };
  const p = picturePrompt(r, 'Watercolour.');
  assert.match(p, /^Watercolour\./);
  assert.match(p, /Place: Berth 4\./);
  assert.match(p, /west pier of Sparkle harbour/);
  assert.match(p, /sign: A sign marks this berth\./);
  for (const leak of ['MY PRIVATE NOTE', 'SECRET', 'npc stuff']) assert.ok(!p.includes(leak), leak);
});

test('picture prompt: a long room "name" (no short name) is used as the description', () => {
  const long = 'on Old Sparkle Road in the city of Sparkle. North is a large church. A cobbled road runs east and west through the town.';
  const p = picturePrompt({ ...base, name: long, desc: '' }, '');
  assert.ok(p.includes(long));
  assert.match(p, /painterly fantasy/, 'empty style falls back to the default');
});

test('stock pictures: a near-identical room of the same name reuses a picture; a different scene does not', () => {
  const room = (id: string, name: string, desc: string) => ({ id, name, desc, exits: {}, x: 0, y: 0, z: 0, visits: 1 }) as unknown as Room;
  const plains = (time: string, extra: string) => `On the plains of Solamnia. It is ${time}. The pale light from the two moons, Solinari and Lunitari, is shining softly onto the plains, allowing you to see your surroundings. The grassland stretches out in all directions, broken here and there by low hills and the occasional stream. ${extra}`;
  const a = room('a', 'On the plains of Solamnia', plains('evening', 'Bushes and the occasional tree grow here.'));
  const b = room('b', 'On the plains of Solamnia', plains('night', 'A few trees and plenty of grass grow here.'));
  const c = room('c', 'On the plains of Solamnia', 'A ruined watchtower of black stone rises above you, its broken battlements home to crows. A narrow stair winds up inside.');
  const d = room('d', 'A road across the plains', plains('night', 'Bushes and the occasional tree grow here.'));
  const has = new Set(['a', 'c', 'd']);
  assert.equal(stockPictureFor(b, [a, b, c, d], id => has.has(id))?.id, 'a', 'same scene at another time of day, with a bush instead of a tree');
  assert.ok(sceneLikeness(a, b) >= STOCK_LIKENESS);
  assert.equal(stockPictureFor(room('e', 'On the plains of Solamnia', c.desc + ' Something glints.'), [a], id => has.has(id)), null, 'a different scene is painted anew');
  assert.equal(stockPictureFor(b, [a, b], () => false), null, 'nothing pictured yet');
});

test('stock pictures: not shared when a sentence that differs mentions a door, stairs, a sign…', () => {
  const room = (id: string, desc: string, findings: Room['findings'] = []) => ({ id, name: 'A dark hallway', desc, exits: {}, x: 0, y: 0, z: 0, visits: 1, findings }) as unknown as Room;
  const hall = 'You are in a long dark hallway of cold grey stone. Dust lies thick on the floor and cobwebs hang from the low ceiling above you.';
  const a = room('a', hall + ' The air smells stale.');
  assert.equal(stockPictureFor(room('b', hall + ' The air smells musty.'), [a], () => true)?.id, 'a');
  assert.equal(stockPictureFor(room('c', hall + ' A heavy oak door stands to the north.'), [a], () => true), null);
  assert.equal(stockPictureFor(room('d', hall + ' The air smells stale.', [{ item: 'lever', description: 'A rusty lever.', kind: 'feature', at: '' }]), [a], () => true), null);
});

test('pictures: an area is painted from its anchor outward, and the prompt carries its look and neighbours', async () => {
  const { RoomPictures, picturePrompt } = await import('../src/renderer/pictures');
  const room = (id: string, exits: Record<string, string | null>) => ({ id, name: id, desc: `The ${id}.`, exits, zone: 'z' }) as any;
  const rooms = [room('a', { east: 'b' }), room('b', { west: 'a', east: 'c' }), room('c', { west: 'b', north: 'd' }), room('d', { south: 'c' }), room('x', {})];
  assert.deepEqual(RoomPictures.order(rooms, 'c').map(r => r.id), ['c', 'b', 'd', 'a', 'x']);
  const p = picturePrompt(rooms[1], 'Painterly.', { guide: 'Grey stone huts under a low overcast noon sky.', around: 'west: a; east: c', refs: ['a'] });
  assert.match(p, /Grey stone huts/);
  assert.match(p, /attached picture is of neighbouring places/);
  assert.match(p, /Around it .*west: a; east: c/);
});

test('pictures: first person, one step after another', async () => {
  const { picturePrompt } = await import('../src/renderer/pictures');
  const r = { id: 'b', name: 'Market square', desc: 'A busy square.', exits: {}, zone: 'z' } as any;
  const p = picturePrompt(r, 'Painterly.', { guide: 'Grey stone.', refs: ['a', 'x'], view: { from: 'Old Sparkle Road', way: 'northward', ref: true } });
  assert.match(p, /just walked northward from Old Sparkle Road/);
  assert.match(p, /first attached picture is the view from Old Sparkle Road, one step back/);
  assert.match(p, /other attached pictures/);
});

test('pictures: a view per way in (up to four), else one wide view', async () => {
  const { viewsOf, entrancesIndex, viewKey } = await import('../src/renderer/pictures');
  const room = (id: string, exits: Record<string, string>) => ({ id, name: id, desc: 'x', exits }) as any;
  const rooms = [room('hub', {}), room('a', { n: 'hub' }), room('b', { south: 'hub' }), room('c', { e: 'hub', w: 'end' }), room('d', { west: 'hub' }), room('e', { 'enter gate': 'hub' }), room('end', {})];
  const ent = entrancesIndex(rooms);
  assert.deepEqual(viewsOf(rooms[0], ent), [undefined], 'five ways in: one wide view');
  assert.deepEqual(viewsOf(rooms[6], ent), ['west']);
  assert.deepEqual(viewsOf(rooms[1], ent), [undefined], 'no known way in: a wide view');
  assert.equal(viewKey('end', 'west'), 'end|west');
});

test('pictures: batch waves go outward from the anchor, folded into at most six', async () => {
  const { waveOf, MAX_WAVES } = await import('../src/renderer/pictures');
  const chain = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, name: '', desc: 'x', exits: { e: i < 11 ? `r${i + 1}` : null, w: i > 0 ? `r${i - 1}` : null } })) as any[];
  const w = waveOf(chain, 'r0');
  assert.equal(w.get('r0'), 0);
  assert.ok(w.get('r11')! <= MAX_WAVES - 1);
  assert.ok([...w.values()].every((x, i, a) => i === 0 || x >= a[i - 1]), 'never earlier than the room before it');
  const short = waveOf(chain.slice(0, 3), 'r1');
  assert.equal(short.get('r1'), 0); assert.equal(short.get('r0'), 1); assert.equal(short.get('r2'), 1);
});

test('area picture: a typical scene of the area from its rooms\' own text (anchor first), no write-ups or notes', () => {
  const a: Room = { ...base, id: 'a', name: 'Village square', desc: 'A muddy square with a well.', summary: 'Quests: SECRET', notes: 'MY NOTE', areaId: 'a1' };
  const b: Room = { ...base, id: 'b', name: 'Lane', desc: 'A narrow lane between huts.', areaId: 'a1' };
  const p = areaPrompt('Que Shu', [b, a], 'Oil.', 'Plains village of hide huts.', a);
  assert.match(p, /^Oil\./);
  assert.match(p, /whole of Que Shu/);
  assert.match(p, /hide huts/);
  assert.ok(p.indexOf('muddy square') < p.indexOf('narrow lane'), 'anchor first');
  // a big area: every kind of place is named, and the descriptions are spread over the kinds, not the first rooms
  const many: Room[] = [
    ...Array.from({ length: 30 }, (_, i) => ({ ...base, id: `p${i}`, name: 'Pier', desc: `A long wooden pier number ${i}. ${'Gulls cry. '.repeat(20)}`, areaId: 'a1' })),
    { ...base, id: 's', name: 'Market street', desc: 'Stalls line a busy street.', areaId: 'a1' },
    { ...base, id: 't', name: 'Town gate', desc: 'A stone gate in the wall.', areaId: 'a1' },
  ];
  const q = areaPrompt('Port', many, '');
  assert.match(q, /Pier \(30\); Market street; Town gate/);
  assert.match(q, /Stalls line a busy street/);
  assert.match(q, /A stone gate in the wall/);
  assert.equal(q.match(/wooden pier/g)!.length, 1, 'one description for each kind');
  assert.match(q, /whole of Port/);
  for (const leak of ['SECRET', 'MY NOTE']) assert.ok(!p.includes(leak), leak);
});

test('area picture: painted once the last of its rooms is described, and only once', async () => {
  const el = (): any => ({ hidden: true, dataset: {}, style: {}, textContent: '', disabled: false, title: '', onclick: null, complete: false,
    classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, removeAttribute() {}, getAttribute() { return null; }, decode: async () => {} });
  const els = new Map<string, any>();
  (globalThis as any).document = { getElementById: (id: string) => els.get(id) ?? els.set(id, el()).get(id) };
  (globalThis as any).window = { setTimeout: () => 0, clearTimeout() {} };
  const rooms: Room[] = [
    { ...base, id: 'a', areaId: 'a1', explored: { status: 'described' } as any },
    { ...base, id: 'b', areaId: 'a1' },
  ];
  const sent: string[] = [];
  const mud: any = { geminiHasKey: async () => true, imageList: async () => [], imageLoad: async () => null,
    imageGenerate: async (key: string) => { sent.push(key); return { ok: true, dataUrl: 'data:x', model: 'm' }; } };
  const pics = new RoomPictures({ mud, settings: () => undefined, shown: () => null, notice() {}, rooms: () => rooms, background() {}, areaName: () => 'Que Shu' });
  await pics.areaDescribed('a1');
  assert.deepEqual(sent, [], 'a room still to describe');
  rooms[1].explored = { status: 'nothing' } as any;
  await pics.areaDescribed('a1');
  assert.deepEqual(sent, ['area:a1']);
  await pics.areaDescribed('a1');
  assert.deepEqual(sent, ['area:a1'], 'not again once it has one');
});

test('picture buttons: no paint button once the room has a picture, no area button once the area has; Delete takes the room\'s, then the area\'s', async () => {
  const el = (): any => { const e: any = { hidden: false, dataset: {}, style: {}, textContent: '', disabled: false, title: '', onclick: null, complete: false,
    classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, removeAttribute() {}, getAttribute() { return null; }, decode: async () => {} }; return e; };
  const els = new Map<string, any>();
  const $ = (id: string) => els.get(id) ?? els.set(id, el()).get(id);
  (globalThis as any).document = { getElementById: $ };
  (globalThis as any).window = { setTimeout: () => 0, clearTimeout() {} };
  const room: Room = { ...base, id: 'r', areaId: 'a1' };
  const keys = ['r', 'area:a1'];
  const deleted: string[] = [];
  const mud: any = { geminiHasKey: async () => true, imageList: async () => [...keys], imageLoad: async () => null,
    imageDelete: async (k: string) => { deleted.push(k); keys.splice(keys.indexOf(k), 1); } };
  const pics = new RoomPictures({ mud, settings: () => undefined, shown: () => room, notice() {}, rooms: () => [room], background() {}, areaName: () => 'Que Shu' });
  pics.show(room);
  await new Promise(r => setTimeout(r, 5));
  pics.show(room);
  assert.equal($('room-picture-make').hidden, true, 'the room has its picture');
  assert.equal($('room-picture-area').hidden, true, 'the area has its picture');
  assert.equal($('room-picture-del').hidden, false);
  assert.match($('room-picture-del').title, /room's picture/);
  await $('room-picture-del').onclick();
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(deleted, ['r'], 'the room\'s own first');
  assert.equal($('room-picture-make').hidden, false, 'no picture of its own now: it can be painted');
  assert.match($('room-picture-del').title, /area's picture/);
  await $('room-picture-del').onclick();
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(deleted, ['r', 'area:a1'], 'then the area\'s');
  assert.equal($('room-picture-area').hidden, false);
  assert.equal($('room-picture-del').hidden, true, 'nothing left to delete');
});
