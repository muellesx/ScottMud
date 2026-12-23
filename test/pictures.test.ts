import { test } from 'node:test';
import assert from 'node:assert/strict';
import { picturePrompt, areaPrompt, RoomPictures } from '../src/renderer/pictures';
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

test('room picture: its area\'s look and picture to match, what\'s around it, one wide eye-level view', () => {
  const r = { id: 'b', name: 'Market square', desc: 'A busy square.', exits: {}, zone: 'z' } as any;
  const p = picturePrompt(r, 'Painterly.', { guide: 'Grey stone huts under a low overcast noon sky.', around: 'west: a; east: c', areaRef: true });
  assert.match(p, /Grey stone huts/);
  assert.match(p, /attached picture is of the whole area this place is in/);
  assert.match(p, /Around it .*west: a; east: c/);
  assert.match(p, /from the middle of this place/);
  assert.doesNotMatch(picturePrompt(r, ''), /attached picture/, 'no area picture: nothing attached');
});

test('room picture: painted only when asked, with its area\'s picture attached; its old views pruned to the one it keeps', async () => {
  const el = (): any => ({ hidden: true, dataset: {}, style: {}, textContent: '', disabled: false, title: '', onclick: null, complete: false,
    classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, removeAttribute() {}, getAttribute() { return null; }, decode: async () => {} });
  const els = new Map<string, any>();
  (globalThis as any).document = { getElementById: (id: string) => els.get(id) ?? els.set(id, el()).get(id) };
  (globalThis as any).window = { setTimeout: () => 0, clearTimeout() {} };
  // (its picture switched on: painting it is painting it again. Switched off, it would be switched back on instead)
  const store = new Map<string, string>([['roomPicsOn', '["r"]']]);
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
  const room: Room = { ...base, id: 'r', areaId: 'a1', exits: { north: 'n' } };
  const keys = ['r|north', 'r|south', 'area:a1', 'obj:a lamp', 'gone|west'];
  const sent: { key: string; refs?: string[] }[] = [], deleted: string[] = [];
  const mud: any = { geminiHasKey: async () => true, imageList: async () => [...keys], imageLoad: async () => null,
    imageGenerate: async (key: string, _p: string, _m: string, _a: unknown, refs?: string[]) => { sent.push({ key, refs }); return { ok: true, dataUrl: 'data:x', model: 'm' }; },
    imageDelete: async (k: string) => { deleted.push(k); } };
  const pics = new RoomPictures({ mud, settings: () => undefined, shown: () => null, notice() {}, rooms: () => [room], background() {}, areaName: id => (id === 'a1' ? 'Que Shu' : null) });
  assert.equal(await pics.prune(), 2, 'a room keeps one picture (its first old view); a room gone loses its own; other kinds are left');
  assert.deepEqual(deleted.sort(), ['gone|west', 'r|south']);
  assert.equal(await pics.make(room, true), true);
  assert.deepEqual(sent, [{ key: 'r', refs: ['area:a1'] }], 'its own key, its area\'s picture attached');
  await new Promise(r => setTimeout(r, 5));
  assert.ok(deleted.includes('r|north'), 'its old view goes once it has its own picture');
  assert.ok(!deleted.includes('obj:a lamp') && !deleted.includes('area:a1'));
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
  const store = new Map<string, string>([['roomPicsOn', '["r"]']]); // (the room's own picture switched on)
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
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

test('room pictures switched off: kept, not shown; "paint this room" switches it back on without painting', async () => {
  const el = (): any => { const e: any = { hidden: false, dataset: {}, style: {}, textContent: '', disabled: false, title: '', onclick: null, complete: false,
    classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, removeAttribute() {}, getAttribute() { return null; }, decode: async () => {} }; return e; };
  const els = new Map<string, any>();
  const $ = (id: string) => els.get(id) ?? els.set(id, el()).get(id);
  (globalThis as any).document = { getElementById: $ };
  (globalThis as any).window = { setTimeout: () => 0, clearTimeout() {} };
  const store = new Map<string, string>(); // (nothing switched on: every room's own picture off)
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
  const room: Room = { ...base, id: 'r', areaId: 'a1' };
  const keys = ['r', 'area:a1'];
  const loaded: string[] = [], painted: string[] = [], deleted: string[] = [];
  const mud: any = { geminiHasKey: async () => true, imageList: async () => [...keys], imageLoad: async (k: string) => { loaded.push(k); return null; },
    imageGenerate: async (k: string) => { painted.push(k); return { ok: false, error: 'x' }; }, imageDelete: async (k: string) => { deleted.push(k); } };
  const pics = new RoomPictures({ mud, settings: () => undefined, shown: () => room, notice() {}, rooms: () => [room], background() {}, areaName: () => 'Que Shu' });
  pics.show(room);
  await new Promise(r => setTimeout(r, 5));
  pics.show(room);
  assert.ok(!loaded.includes('r'), 'its own picture not loaded: switched off');
  assert.equal($('room-picture-make').hidden, false, 'the paint button shows');
  assert.match($('room-picture-make').title, /again/);
  assert.match($('room-picture-del').title, /area's picture/, 'Delete would take the area\'s, never the switched-off one');
  await pics.prune();
  assert.deepEqual(deleted, [], 'a switched-off picture is never pruned');
  await $('room-picture-make').onclick();
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(painted, [], 'nothing painted: switched back on');
  assert.deepEqual(JSON.parse(store.get('roomPicsOn')!), ['r']);
  assert.ok(loaded.includes('r'), 'its own picture shown now');
  assert.equal($('room-picture-make').hidden, true);
});
