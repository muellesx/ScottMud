import { test } from 'node:test';
import assert from 'node:assert/strict';
import { herbSurvey, needsHerbCheck, SURVEY_REACH, type SurveyGame } from '../src/renderer/herbsurvey';
import { herbsOnlyPossible, searchesAllHerbs } from '../src/renderer/herbs';
import type { Room } from '../src/renderer/mapper';

const room = (id: string, more: Partial<Room> = {}) => ({ id, name: id, desc: '', exits: {}, x: 0, y: 0, z: 0, zone: 'z1', sig: '', visits: 1, ...more }) as Room;
/** Rooms in a row, one step apart; `grows` says what a search in each shows (undefined: no answer). */
function row(rooms: Room[], grows: (r: Room) => boolean | undefined, at = 0) {
  const log: string[] = [];
  const state = { at, halt: null as string | null };
  const game: SurveyGame = {
    nearest: want => rooms.map((r, i) => ({ room: r, path: Array(Math.abs(i - state.at)).fill('e') as string[] })).filter(x => want(x.room)).sort((a, b) => a.path.length - b.path.length)[0],
    walk: async to => { state.at = rooms.indexOf(to.room); log.push(`walk ${to.room.id}`); return 'there'; },
    search: async r => { log.push(`search ${r.id}`); const g = grows(r); if (g !== undefined) r.herbs = g ? { spot: 'spot', found: { 'red berry': { n: 1, last: '' } } } : { spot: 'none' }; },
    halt: () => state.halt, hereId: () => rooms[state.at]?.id,
  };
  return { game, log, state };
}

test('each room never searched is searched once, nearest first, and the spots counted', async () => {
  const rooms = [room('a'), room('b', { herbs: { spot: 'none' } }), room('c'), room('d', { facts: { dangerous: { v: true, by: 'player' } } }), room('e'), room('other', { zone: 'z2' })];
  const { game, log } = row(rooms, r => r.id !== 'c');
  const r = await herbSurvey(game, 'z1', null);
  assert.deepEqual(log, ['search a', 'walk c', 'search c', 'walk e', 'search e']);
  assert.equal(r.checked, 3);
  assert.deepEqual(r.spots.map(x => x.id), ['a', 'e']);
  assert.ok(!needsHerbCheck(rooms[3]) && !needsHerbCheck(rooms[1]));
});

test('only the rooms selected, however far', async () => {
  const rooms = Array.from({ length: SURVEY_REACH + 5 }, (_, i) => room(`r${i}`));
  const last = rooms[rooms.length - 1].id;
  const { game, log } = row(rooms, () => false);
  await herbSurvey(game, 'z1', new Set(['r2', last]));
  assert.deepEqual(log.filter(l => l.startsWith('search')), ['search r2', `search ${last}`]);
});

test('a room that can\'t be reached is passed over; three in a row stop it', async () => {
  const { game } = row([room('a'), room('b'), room('c')], () => true, 0);
  const walk = game.walk;
  game.walk = async to => to.room.id === 'b' ? 'refused' : walk(to);
  const r = await herbSurvey(game, 'z1', null);
  assert.deepEqual([r.checked, r.skipped.map(x => x.id)], [2, ['b']]);
  const bad = row(['a', 'b', 'c', 'd', 'e', 'f'].map(i => room(i)), () => undefined);
  const s = await herbSurvey(bad.game, 'z1', null);
  assert.equal(bad.log.filter(l => l.startsWith('search')).length, 3);
  assert.equal(s.checked, 0);
  assert.match(s.ended, /no answer/);
});

test('it stops for a fight, a click, or the player walking off', async () => {
  const a = row([room('a'), room('b'), room('c')], () => true);
  const search = a.game.search;
  a.game.search = async r => { await search(r); if (r.id === 'b') a.state.halt = 'a fight'; };
  const r = await herbSurvey(a.game, 'z1', null);
  assert.deepEqual([r.checked, r.ended], [2, 'a fight']);
  const b = row([room('a'), room('b'), room('c')], () => true);
  const s2 = b.game.search;
  b.game.search = async x => { await s2(x); b.state.at = 2; };
  assert.equal((await herbSurvey(b.game, 'z1', null)).ended, 'you took over');
});

test('a room where nothing was ever found is only a possible herb spot', async () => {
  const { game } = row([room('a'), room('b')], () => true);
  const search = game.search;
  game.search = async r => { if (r.id === 'b') r.herbs = { spot: 'spot', count: 1 }; else await search(r); };
  const r = await herbSurvey(game, 'z1', null);
  assert.deepEqual([r.checked, r.spots.map(x => x.id), r.possible.map(x => x.id)], [2, ['a'], ['b']]);
  assert.ok(!herbsOnlyPossible({ herbs: { spot: 'spot', by: 'player' } }), 'the player\'s word is enough');
  assert.ok(!herbsOnlyPossible({ herbs: { spot: 'none' } }) && !herbsOnlyPossible({}));
});

test('only a search for any herb can say a room has none', () => {
  for (const c of ['search here for herbs', 'Search for herbs', 'sh']) assert.ok(searchesAllHerbs(c, ['sh']), c);
  for (const c of ['search here for vallenwood blossom', 'search here for herb', 'search here', 'sh']) assert.ok(!searchesAllHerbs(c), c);
});
