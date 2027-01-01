import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Mapper, MoveOutcome, parseExitList, describePath, specialExitFor, PASSING_REFUSAL, compact } from '../src/renderer/mapper';
import { linkMatchesExit } from "../src/renderer/mapper";
import { DEFAULT_SETTINGS } from '../src/shared/types';

/** Game reply showing a room, ending with a prompt (as Genesis does). */
const room = (m: Mapper, name: string, exits: string, opts: { wrapAt?: number; desc?: string } = {}) => {
  m.feedLine(name + '.');
  m.feedLine(opts.desc ?? `The description of ${name}.`);
  if (opts.wrapAt) { m.feedLine(exits.slice(0, opts.wrapAt)); m.feedLine(exits.slice(opts.wrapAt)); } else m.feedLine(exits);
  m.feedLine('> ', true);
};
const reply = (m: Mapper, ...lines: string[]) => { for (const l of lines) m.feedLine(l); m.feedLine('> ', true); };

function mk() {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  const log: [number, string, MoveOutcome, string][] = [];
  const recovered: number[] = [];
  m.ev = { responded: (id, c, o, msg) => log.push([id, c, o, msg]), recovered: id => recovered.push(id), notice: () => {} };
  return { m, log, recovered };
}

test('parseExitList', () => {
  assert.deepEqual(parseExitList('north, south and east'), ['north', 'south', 'east']);
  assert.deepEqual(parseExitList('west'), ['west']);
});

test('builds linked rooms from text with wrapped exits and loop closing', () => {
  const { m } = mk();
  room(m, 'Square', 'There are two obvious exits: north and east.');
  const sq = m.current!;
  assert.deepEqual(Object.keys(sq.exits), ['north', 'east']);
  m.noteCommand('n');
  room(m, 'Road', 'There are two obvious exits: south and east.');
  const road = m.current!;
  assert.equal(road.y, -1);
  assert.equal(sq.exits.north, road.id);
  assert.equal(road.exits.south, sq.id);
  m.noteCommand('e');
  const ex = 'There are three obvious exits: west, south and northeast.';
  room(m, 'Woods', ex, { wrapAt: ex.indexOf('northeast') });
  const woods = m.current!;
  assert.deepEqual(Object.keys(woods.exits), ['west', 'south', 'northeast']);
  m.noteCommand('s');
  room(m, 'Market', 'There are two obvious exits: north and west.');
  m.noteCommand('w');
  room(m, 'Square', 'There are two obvious exits: north and east.', { desc: 'The description of Square.' });
  assert.equal(m.current!.id, sq.id, 'loop closes back to the original square');
  assert.equal(Object.keys(m.data.rooms).length, 4);
  assert.equal(m.pathTo(woods.id)!.length, 2);
});

test('THE BUG: a move refused with an unknown message does not create a room', () => {
  const { m, log } = mk();
  room(m, 'Square', 'There are two obvious exits: north and east.');
  const sq = m.current!;
  const id = m.noteCommand('north');
  reply(m, 'The guard steps in front of you and says: Nobody leaves town tonight.');
  assert.equal(m.current!.id, sq.id);
  assert.equal(Object.keys(m.data.rooms).length, 1);
  assert.deepEqual(log.at(-1), [id, 'north', 'refused', 'The guard steps in front of you and says: Nobody leaves town tonight.']);
  assert.match(sq.blocked!.north, /guard/);
  // The old code then attached the next room shown to the stale "north". Now: look shows the same room.
  m.noteCommand('look');
  room(m, 'Square', 'There are two obvious exits: north and east.');
  assert.equal(Object.keys(m.data.rooms).length, 1);
  // And a real move east is placed east, not north.
  m.noteCommand('e');
  room(m, 'Market', 'The only obvious exit is west.');
  assert.equal(m.current!.x, 1); assert.equal(m.current!.y, 0);
  assert.equal(sq.exits.east, m.current!.id);
  assert.equal(sq.exits.north, null);
});

test('refused exit is cleared once it works (door unlocked)', () => {
  const { m } = mk();
  room(m, 'Woods', 'There are two obvious exits: west and enter.');
  const woods = m.current!;
  m.noteCommand('enter'); reply(m, 'The door of the hut is locked.');
  assert.ok(woods.blocked?.enter);
  m.noteCommand('unlock door'); reply(m, 'You unlock the door.');
  m.noteCommand('enter'); room(m, 'Hut', 'The only obvious exit is out.');
  assert.equal(woods.blocked, undefined);
  assert.equal(woods.exits.enter, m.current!.id);
  assert.equal(m.current!.exits.out, woods.id);
});

test('several queued commands are matched to their own replies', () => {
  const { m } = mk();
  room(m, 'A', 'There are two obvious exits: north and east.');
  const a = m.current!;
  m.noteCommand('n'); m.noteCommand('e'); m.noteCommand('e');
  reply(m, 'A huge boulder blocks the way north.');       // n refused
  room(m, 'B', 'There are two obvious exits: west and east.'); // first e
  room(m, 'C', 'The only obvious exit is west.');           // second e
  const b = Object.values(m.data.rooms).find(r => r.name === 'B')!;
  assert.equal(a.exits.east, b.id);
  assert.equal(b.x, 1);
  assert.equal(m.current!.name, 'C');
  assert.equal(m.current!.x, 2);
  assert.ok(a.blocked?.north);
});

test('prompt merged onto the next line still ends the previous reply', () => {
  const { m } = mk();
  room(m, 'A', 'The only obvious exit is north.');
  m.noteCommand('n');
  m.feedLine('B.'); m.feedLine('Desc.'); m.feedLine('The only obvious exit is south.');
  m.noteCommand('s'); // sent before the prompt arrived
  m.feedLine('> A.'); m.feedLine('The description of A.'); m.feedLine('The only obvious exit is north.');
  m.feedLine('> ', true);
  assert.equal(m.current!.name, 'A');
  assert.equal(Object.keys(m.data.rooms).length, 2);
});

test('a late room after a stray prompt is recovered', () => {
  const { m, log, recovered } = mk();
  room(m, 'A', 'The only obvious exit is north.');
  const a = m.current!;
  const id = m.noteCommand('n');
  reply(m, 'A seagull cries overhead.'); // unsolicited chatter + prompt closes "n" too early
  assert.equal(log.at(-1)![2], 'refused');
  room(m, 'B', 'The only obvious exit is south.'); // the real reply
  assert.equal(m.current!.name, 'B');
  assert.equal(a.exits.north, m.current!.id);
  assert.equal(a.blocked, undefined);
  assert.deepEqual(recovered, [id]);
});

test('a move that shows the same room again is not a new room', () => {
  const { m, log } = mk();
  room(m, 'Maze', 'There are two obvious exits: north and south.', { desc: 'Twisty passages.' });
  m.noteCommand('n');
  room(m, 'Maze', 'There are two obvious exits: north and south.', { desc: 'Twisty passages.' });
  assert.equal(Object.keys(m.data.rooms).length, 1);
  assert.equal(log.at(-1)![2], 'same-room');
});

test('identical-looking rooms reached by moving are kept apart', () => {
  const { m } = mk();
  room(m, 'Road', 'There are two obvious exits: north and south.', { desc: 'A road.' });
  m.noteCommand('n');
  room(m, 'Road', 'There are two obvious exits: north and south.', { desc: 'A road heading north.' });
  assert.equal(Object.keys(m.data.rooms).length, 2);
});

test('non-standard exits count as moves', () => {
  const { m } = mk();
  room(m, 'Hill', 'There are two obvious exits: southeast and climb.');
  const hill = m.current!;
  m.noteCommand('climb'); reply(m, 'You slip back down.');
  assert.ok(hill.blocked?.climb);
  m.noteCommand('climb'); room(m, 'Oak', 'The only obvious exit is down.');
  assert.equal(hill.exits.climb, m.current!.id);
});

test('pathTo avoids refused exits when there is another way', () => {
  const { m } = mk();
  room(m, 'A', 'There are two obvious exits: north and east.');
  const a = m.current!;
  m.noteCommand('n'); room(m, 'B', 'There are two obvious exits: south and east.');
  const b = m.current!;
  m.noteCommand('e'); room(m, 'C', 'There are two obvious exits: west and south.');
  const c = m.current!;
  m.noteCommand('s'); room(m, 'D', 'There are two obvious exits: north and west.');
  m.noteCommand('w'); room(m, 'A', 'There are two obvious exits: north and east.', { desc: 'The description of A.' });
  assert.equal(m.current!.id, a.id);
  assert.deepEqual(m.pathTo(c.id), ['north', 'east']);
  b.blocked = { east: 'locked' };
  assert.deepEqual(m.pathTo(c.id), ['east', 'north']);
});

test('undo, merge and link', () => {
  const { m } = mk();
  room(m, 'A', 'The only obvious exit is north.');
  const a = m.current!;
  m.noteCommand('n'); room(m, 'B', 'The only obvious exit is south.');
  assert.equal(Object.keys(m.data.rooms).length, 2);
  assert.ok(m.undo());
  assert.equal(Object.keys(m.data.rooms).length, 1);
  assert.equal(m.current!.id, a.id);
  m.noteCommand('n'); room(m, 'B', 'The only obvious exit is south.');
  const b = m.current!;
  // a stray duplicate of B
  m.roomSeen({ name: 'B2', desc: 'x', exits: ['south'] });
  const dup = m.current!;
  assert.ok(m.merge(dup.id, b.id));
  assert.equal(m.current!.id, b.id);
  assert.equal(m.data.rooms[dup.id], undefined);
  assert.ok(m.link(a.id, 'east', b.id));
  assert.equal(m.data.rooms[a.id].exits.east, b.id);
});

test('without prompts, a known failure message ends the move', () => {
  const { m, log } = mk();
  m.roomSeen({ name: 'A', desc: 'd', exits: ['north'] });
  m.noteCommand('w');
  m.feedLine('What ?');
  assert.equal(log.at(-1)![2], 'refused');
});

test('GMCP Room.Info', () => {
  const { m } = mk();
  m.gmcpRoomInfo({ num: 1, name: 'A', exits: { north: 2 } });
  m.noteCommand('north');
  m.gmcpRoomInfo({ num: 2, name: 'B', exits: { south: 1 } });
  m.feedLine('> ', true);
  assert.equal(m.current!.id, 'g2');
  assert.equal(m.current!.y, -1);
  assert.deepEqual(m.pathTo('g1'), ['south']);
  m.noteCommand('north'); reply(m, 'There is no obvious exit north.');
  assert.equal(m.current!.id, 'g2');
  room(m, 'Ignored', 'The only obvious exit is up.');
  assert.equal(m.current!.id, 'g2', 'text parsing disabled once GMCP rooms seen');
});

test('describePath', () => {
  assert.equal(describePath(['north', 'north', 'east', 'enter']), '2n e enter');
});

// ---------------------------------------------------------------- layout


/** Every link whose exit is a compass direction points that way, and no two rooms share a square. */
function checkLayout(m: Mapper) {
  const rooms = Object.values(m.data.rooms);
  const cells = new Set(rooms.map(r => `${r.x},${r.y},${r.z}`));
  assert.equal(cells.size, rooms.length, 'rooms overlap');
  const bad: string[] = [];
  for (const r of rooms) for (const [ex, to] of Object.entries(r.exits)) {
    const t = to && m.data.rooms[to];
    if (t && ['north', 'south', 'east', 'west', 'northeast', 'northwest', 'southeast', 'southwest'].includes(ex) && !linkMatchesExit(r, t, ex)) bad.push(`${r.name} ${ex}-> ${t.name}`);
  }
  return bad;
}

test('the square a move should land on is taken: space is opened instead of a random spot', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  const see = (name: string, exits: string[], dir: string | null = null) => m.roomSeen({ name, desc: name, exits }, dir);
  see('A', ['north', 'west']);
  see('W', ['east', 'north'], 'west');
  see('WN', ['south', 'east'], 'north');
  see('B', ['west'], 'east');                 // B lands at (0,-1): directly north of A, but not A's north room
  const b = m.current!;
  assert.deepEqual([b.x, b.y], [0, -1]);
  see('WN', ['south', 'east'], 'west');
  see('W', ['east', 'north'], 'south');
  see('A', ['north', 'west'], 'east');
  const a = m.current!;
  see('N', ['south'], 'north');               // A's real north room: its square is taken by B
  const n = m.current!;
  assert.deepEqual([n.x, n.y], [0, -1], 'new room goes right where north points');
  assert.equal(b.y, -2, 'B moved up a row to make space');
  assert.deepEqual(checkLayout(m), [], 'all links still point the way their exits say');
  assert.equal(a.exits.north, n.id);
});

test('a long road come round onto a mapped town: the new room takes a free square, the town is not split', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  const see = (name: string, exits: string[], dir: string | null = null) => m.roomSeen({ name, desc: name, exits }, dir);
  // a town: a row T0-T1-T2, west to east
  see('T0', ['east', 'north']);
  see('T1', ['west', 'east'], 'east');
  see('T2', ['west'], 'east');
  const t0 = Object.values(m.data.rooms).find(r => r.name === 'T0')!;
  const t1 = Object.values(m.data.rooms).find(r => r.name === 'T1')!, t2 = m.current!;
  const before = [t0.x, t0.y, t1.x, t1.y, t2.x, t2.y];
  // a long road out of T0 north, round to the east and back south: its last step lands on T1's square
  see('T2', ['west'], null);
  see('T1', ['west', 'east'], 'west'); see('T0', ['east', 'north'], 'west');
  see('R1', ['south', 'north'], 'north'); see('R2', ['south', 'north'], 'north'); see('R3', ['south', 'north'], 'north');
  see('R4', ['south', 'east'], 'north'); see('R5', ['west', 'south'], 'east');
  see('R6', ['north', 'south'], 'south'); see('R7', ['north', 'south'], 'south'); see('R8', ['north', 'south'], 'south');
  assert.deepEqual([m.current!.x, m.current!.y], [t1.x, t1.y - 1]);
  see('R9', ['north', 'south'], 'south'); // T1's square, nine steps from it the other way round
  const r10 = m.current!;
  assert.deepEqual([t0.x, t0.y, t1.x, t1.y, t2.x, t2.y], before, 'the town stays where it was');
  assert.equal(r10.exits.north !== undefined, true);
  assert.notDeepEqual([r10.x, r10.y], [t1.x, t1.y]);
  assert.equal(Object.values(m.data.rooms).length, new Set(Object.values(m.data.rooms).map(r => `${r.x},${r.y},${r.z}`)).size, 'no two rooms on one square');
});

test('logging in to a room not on the map: it starts a map of its own, which joins the right map when walked into', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  const see = (name: string, exits: string[], dir: string | null = null) => m.roomSeen({ name, desc: name, exits }, dir);
  // a big map (Newports, say) and the login statue room on another (Sparkle)
  see('This is the statue room', ['south']);
  const home = m.current!.zone;
  m.newZone('Newports', 'land');
  see('S1', ['east']); const s1 = m.current!; // (no move: same zone as the statue here; put on its own below)
  s1.zone = Object.keys(m.data.zones!).find(z => z !== home)!;
  see('S2', ['west', 'east'], 'east'); see('S3', ['west', 'east'], 'east');
  const newports = s1.zone;
  // log in: the statue room for an instant, then a room not on the map
  m.loggedIn();
  see('This is the statue room', ['south']);
  see('Trail', ['west', 'east']);
  const trail = m.current!;
  assert.notEqual(trail.zone, home, 'not filed with the statue room');
  assert.notEqual(trail.zone, newports, 'nor (yet) anywhere else');
  // walk east from the trail onto the far end of the road: joins up with that map, which stays put
  const at = [s1.x, s1.y];
  see('S1', ['east'], 'east');
  assert.equal(m.data.rooms[trail.id].zone, newports);
  assert.deepEqual([s1.x, s1.y], at);
  assert.equal(m.data.rooms[Object.values(m.data.rooms).find(r => r.name === 'This is the statue room')!.id].zone, home);
});

test('Arrange untangles a scrambled map and keeps the anchor in place', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  const see = (name: string, exits: string[], dir: string | null = null) => m.roomSeen({ name, desc: name, exits }, dir);
  // a 3x3 block walked in a snake, plus a side branch
  see('c00', ['east', 'south']);
  see('c10', ['west', 'east', 'south'], 'east');
  see('c20', ['west', 'south'], 'east');
  see('c21', ['north', 'west'], 'south');
  see('c11', ['east', 'west', 'north', 'south'], 'west');
  see('c01', ['east', 'north', 'south'], 'west');
  see('c02', ['north', 'east'], 'south');
  see('c12', ['west', 'north', 'enter'], 'east');
  see('hut', ['out'], 'enter');
  const anchor = m.data.rooms[Object.keys(m.data.rooms)[0]];
  const before = [anchor.x, anchor.y];
  // scramble everything
  let i = 0;
  for (const r of Object.values(m.data.rooms)) { r.x = (i * 7) % 11; r.y = (i * 5) % 13 - 6; i++; }
  anchor.x = before[0]; anchor.y = before[1];
  assert.ok(checkLayout(m).length > 0);
  m.arrange(anchor.id);
  assert.deepEqual(checkLayout(m), []);
  assert.deepEqual([anchor.x, anchor.y], before);
  const c11 = Object.values(m.data.rooms).find(r => r.name === 'c11')!;
  assert.deepEqual([c11.x - anchor.x, c11.y - anchor.y], [1, 1], 'compact: empty rows/columns squeezed out');
  assert.ok(m.undo());
});

test('Arrange copes with areas that cannot be a grid', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  const see = (name: string, exits: string[], dir: string | null = null) => m.roomSeen({ name, desc: name, exits }, dir);
  // going east three times and north once lands back at the start: impossible on a grid
  see('S', ['east', 'south']);
  see('E1', ['west', 'east'], 'east');
  see('E2', ['west', 'east'], 'east');
  see('E3', ['west', 'north'], 'east');
  const e3 = m.current!;
  const s0 = Object.values(m.data.rooms).find(r => r.name === 'S')!;
  m.link(e3.id, 'north', s0.id);
  m.arrange(s0.id);
  const rooms = Object.values(m.data.rooms);
  assert.equal(new Set(rooms.map(r => `${r.x},${r.y}`)).size, rooms.length, 'no overlaps');
});

test('moveRoom refuses taken squares', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  m.roomSeen({ name: 'A', desc: 'a', exits: ['north'] });
  const a = m.current!;
  m.roomSeen({ name: 'B', desc: 'b', exits: ['south'] }, 'north');
  assert.equal(m.moveRoom(a.id, 0, -1), false);
  assert.equal(m.moveRoom(a.id, 3, 3), true);
  assert.deepEqual([a.x, a.y], [3, 3]);
});

test('a room whose exits changed (passage opened) is still the same room', () => {
  const { m } = mk();
  room(m, 'Chapel', 'The only obvious exit is east.', { desc: 'An old chapel.' });
  const ch = m.current!;
  m.noteCommand('push stone'); reply(m, 'A narrow opening appears in the north wall!');
  m.noteCommand('look'); room(m, 'Chapel', 'There are two obvious exits: east and north.', { desc: 'An old chapel.' });
  assert.equal(m.current!.id, ch.id);
  assert.equal(Object.keys(m.data.rooms).length, 1);
  assert.deepEqual(Object.keys(ch.exits).sort(), ['east', 'north']);
});

// ---------------------------------------------------------------- Genesis GMCP + exploration status

import { exploreStatus } from '../src/renderer/mapper';

const church = {
  y: 28, short: 'Sparkle church', id: 'X4MWZ.', exits: ['south'], zoomy: 18, zoomx: 12, doors: [], x: 38,
  long: 'You are in the local village church. A large black stone covers the center of the floor. The air is vaguely fogged by burning incense and a feeling of tranquility comes over you. You feel at ease, as if this place offers you sanctuary from all the cares of the world.\nThere is one obvious exit: south.\n',
};

test('Genesis Room.Info: short is the name, long is the description (without the exits line)', () => {
  const { m } = mk();
  m.gmcpRoomInfo(church);
  const r = m.current!;
  assert.equal(r.id, 'gX4MWZ.');
  assert.equal(r.name, 'Sparkle church');
  assert.match(r.desc, /^You are in the local village church\. .* cares of the world\.$/);
  assert.doesNotMatch(r.desc, /obvious exit/);
  assert.deepEqual([r.x, r.y], [0, 0], 'x/y are positions on the game\'s ASCII map, not grid coordinates');
});

test('exploration status: none → partial → described, and it stays described when the room reads differently later', () => {
  const { m } = mk();
  m.gmcpRoomInfo(church);
  const r = m.current!;
  assert.equal(exploreStatus(r), 'none');
  m.addFinding(r.id, { item: 'black stone', description: 'warm', kind: 'feature' });
  assert.equal(exploreStatus(r), 'partial');
  m.setSummary(r.id, 'A church.');
  assert.equal(exploreStatus(r), 'described');
  assert.equal(r.explored!.by, 'claude');
  m.gmcpRoomInfo({ ...church, exits: ['south', 'down'] }); // night, or a trapdoor: not a "changed" room any more
  assert.equal(exploreStatus(r), 'described');
  m.markExplored(r.id, null);
  assert.equal(exploreStatus(r), 'partial');
  m.markExplored(r.id, 'nothing');
  assert.equal(exploreStatus(r), 'nothing');
});

test('a write-up saved while the description was missing fills it in later instead of going stale', () => {
  const { m } = mk();
  m.gmcpRoomInfo({ ...church, long: '' });
  const r = m.current!;
  m.setSummary(r.id, 'A church.');
  m.gmcpRoomInfo(church);
  assert.equal(exploreStatus(r), 'described');
  assert.match(r.explored!.desc, /village church/);
});

test('rooms written up before status existed count as described', () => {
  const { m } = mk();
  m.gmcpRoomInfo(church);
  m.current!.summary = 'old write-up';
  const m2 = new Mapper(JSON.parse(JSON.stringify(m.data)), DEFAULT_SETTINGS.mapper);
  assert.equal(exploreStatus(m2.current!), 'described');
});

test('nearest: closest undescribed rooms with paths, skipping refused exits', () => {
  const { m } = mk();
  room(m, 'A', 'There are two obvious exits: north and east.');
  m.noteCommand('n'); room(m, 'B', 'There are two obvious exits: south and north.');
  m.noteCommand('n'); room(m, 'C', 'The only obvious exit is south.');
  m.noteCommand('s'); room(m, 'B', 'There are two obvious exits: south and north.', { desc: 'The description of B.' });
  m.noteCommand('s'); room(m, 'A', 'There are two obvious exits: north and east.', { desc: 'The description of A.' });
  const b = Object.values(m.data.rooms).find(r => r.name === 'B')!;
  m.setSummary(b.id, 'done');
  const near = m.nearest(r => exploreStatus(r) !== 'described');
  assert.deepEqual(near.map(n => [n.room.name, n.path.join(' ')]), [['C', 'north north']]);
  m.current!.blocked = { north: 'locked' };
  assert.deepEqual(m.nearest(() => true), []);
});

test('a described room stays described whatever it reads like later (day and night, weather, a rewrite)', () => {
  const { m } = mk();
  const base = 'Among the ancient structures of the Old City. %W Birds flutter on the church roof. The great Library is just to the south.';
  m.gmcpRoomInfo({ id: 'R1', short: 'Old Sparkle Road', exits: ['north', 'south'], long: base.replace('%W', 'High windswept clouds hover over the city.') });
  const r = m.current!;
  m.setSummary(r.id, 'done');
  m.gmcpRoomInfo({ id: 'R1', short: 'Old Sparkle Road', exits: ['north', 'south'], long: 'Night covers the Old City. Torches flicker. The Library is a dark shape to the south.' });
  assert.equal(exploreStatus(r), 'described');
});

test('after a reload, a GMCP-built map ignores room text (a ship arriving is not a new room)', async () => {
  const { m } = mk();
  m.gmcpRoomInfo(church);
  const before = Object.keys(m.data.rooms).length;
  const m2 = new Mapper(JSON.parse(JSON.stringify(m.data)), DEFAULT_SETTINGS.mapper);
  m2.gmcpAvailable = true;
  m2.noteCommand('l');
  reply(m2, 'A rough merchant ship navigates in.', 'A cheery half-elf arrives.', 'This is the west pier of Sparkle harbour.',
    'There are three obvious exits: north, south and west.');
  await new Promise(r => setTimeout(r, 500));
  assert.equal(Object.keys(m2.data.rooms).length, before);
  assert.equal(m2.current!.id, m.current!.id);
});

test('a saved short description is kept, searchable, survives a merge and a revisit', () => {
  const { m } = mk();
  m.gmcpRoomInfo(church);
  const id = m.current!.id;
  m.setShort(id, 'Sparkle church');
  assert.equal(m.findRooms('sparkle church')[0].id, id);
  m.gmcpRoomInfo(church);
  assert.equal(m.data.rooms[id].short, 'Sparkle church');
});

test('a hidden exit found later does not make a described room "changed"', () => {
  const { m } = mk();
  room(m, 'A', 'The only obvious exit is north.');
  const a = m.current!;
  m.setSummary(a.id, 'done');
  m.noteCommand('e'); room(m, 'C', 'The only obvious exit is west.');
  assert.ok(a.hidden?.includes('east'));
  assert.equal(exploreStatus(a), 'described');
});

test('moveRooms: a group moves together, refuses to land on other rooms, and undoes in one step', () => {
  const { m } = mk();
  room(m, 'A', 'There are two obvious exits: north and east.');
  m.noteCommand('n'); room(m, 'B', 'There are two obvious exits: south and north.');
  m.noteCommand('n'); room(m, 'C', 'The only obvious exit is south.');
  const byName = (n: string) => Object.values(m.data.rooms).find(r => r.name === n)!;
  const a = byName('A'), b = byName('B'), c = byName('C');
  const at = (r: typeof a) => [r.x, r.y];
  const a0 = at(a), b0 = at(b), c0 = at(c);
  assert.ok(m.moveRooms([b.id, c.id], 3, 0));
  assert.deepEqual(at(b), [b0[0] + 3, b0[1]]);
  assert.deepEqual(at(c), [c0[0] + 3, c0[1]]);
  assert.deepEqual(at(a), a0, 'rooms outside the group stay put');
  // moving onto A (outside the group) is refused, and nothing moves
  const bNow = at(b), cNow = at(c);
  assert.equal(m.moveRooms([b.id, c.id], a.x - b.x, a.y - b.y), false);
  assert.deepEqual([at(b), at(c)], [bNow, cNow]);
  // shifting the group onto its own squares is fine (B takes C's old square)
  assert.ok(m.moveRooms([b.id, c.id], c.x - b.x, c.y - b.y));
  m.undo(); // undo restores the map from a snapshot: look the rooms up again
  assert.deepEqual([at(byName('B')), at(byName('C'))], [bNow, cNow], 'one undo reverts the whole group move');
});

test('"enter waterfall" (not a listed exit) that leads somewhere is linked as a hidden exit; a failed try records nothing', () => {
  const { m } = mk();
  room(m, 'Falls', 'The only obvious exit is south.');
  const falls = m.current!;
  m.noteCommand('enter bushes'); reply(m, 'You push into the bushes but find nothing.');
  assert.equal(m.current!.id, falls.id);
  assert.equal(falls.blocked, undefined, 'a try that goes nowhere is not a refused exit');
  assert.equal(falls.probed, undefined);
  m.noteCommand('enter waterfall'); room(m, 'Cave behind the falls', 'The only obvious exit is out.');
  const cave = m.current!;
  assert.notEqual(cave.id, falls.id);
  assert.equal(falls.exits['enter waterfall'], cave.id, 'linked from the falls');
  assert.ok(falls.hidden?.includes('enter waterfall'));
  // the game resending the falls' exit list keeps the hidden exit, and walking it again reuses the cave
  m.noteCommand('out'); room(m, 'Falls', 'The only obvious exit is south.');
  assert.equal(m.current!.id, falls.id);
  assert.equal(m.data.rooms[falls.id].exits['enter waterfall'], cave.id);
  m.noteCommand('enter waterfall'); room(m, 'Cave behind the falls', 'The only obvious exit is out.');
  assert.equal(m.current!.id, cave.id);
  assert.deepEqual(m.pathTo(falls.id), ['out']);
});

test('"go north" is treated as plain north', () => {
  const { m } = mk();
  room(m, 'A', 'The only obvious exit is north.');
  const a = m.current!;
  m.noteCommand('go north'); room(m, 'B', 'The only obvious exit is south.');
  assert.ok(a.exits.north);
  assert.equal(a.exits['go north'], undefined);
});

test('"climb up" puts the new room on the level above; Raise/Lower moves rooms between levels', () => {
  const { m } = mk();
  room(m, 'Foot of the cliff', 'The only obvious exit is south.');
  const foot = m.current!;
  m.noteCommand('climb up'); room(m, 'Ledge', 'The only obvious exit is down.');
  const ledge = m.current!;
  assert.deepEqual([ledge.x, ledge.y, ledge.z], [foot.x, foot.y, foot.z + 1]);
  assert.equal(foot.exits['climb up'], ledge.id);
  // move it back down a level: refused while the foot of the cliff is in the way, fine once it's moved aside
  assert.equal(m.moveRooms([ledge.id], 0, 0, -1), false);
  assert.equal(m.moveRooms([ledge.id], 1, 0, -1), true);
  assert.equal(m.data.rooms[ledge.id].z, foot.z);
});

test('a plain direction stands for the special exit that goes that way ("u" -> "climb up")', () => {
  const { m } = mk();
  room(m, 'Foot of the cliff', 'The only obvious exit is south.');
  const foot = m.current!;
  m.noteCommand('climb up'); room(m, 'Ledge', 'The only obvious exit is down.');
  const rooms = m.data.rooms;
  assert.equal(specialExitFor(foot, 'u', rooms), 'climb up', 'by the word in it');
  assert.equal(specialExitFor(foot, 'up', rooms), 'climb up');
  assert.equal(specialExitFor(foot, 's', rooms), null, 'a real exit is never replaced');
  assert.equal(specialExitFor(foot, 'n', rooms), null);
  assert.equal(specialExitFor(m.current!, 'd', rooms), null, 'the ledge has a real "down"');
  // no direction word: matched by where its room sits on the map
  foot.exits['squeeze through crack'] = foot.exits['climb up'];
  delete foot.exits['climb up'];
  assert.equal(specialExitFor(foot, 'u', rooms), 'squeeze through crack');
  // two candidates the same way: ambiguous, leave it alone
  foot.exits['climb rope'] = foot.exits['squeeze through crack'];
  assert.equal(specialExitFor(foot, 'u', rooms), null);
});

test('merge: the first room goes into the second, which keeps its place; findings and write-up carry over', () => {
  const { m } = mk();
  room(m, 'Hall', 'The only obvious exit is north.');
  const hall = m.current!;
  m.noteCommand('north'); room(m, 'Yard', 'The only obvious exit is south.');
  const yard = m.current!;
  const dup = { ...yard, id: 'r999', x: 7, y: 7, exits: {}, findings: [{ kind: 'item', item: 'well', description: 'A deep well.', at: '' }], summary: 'A yard with a well.' } as typeof yard;
  m.data.rooms[dup.id] = dup;
  const [x, y] = [yard.x, yard.y];
  assert.ok(m.merge(dup.id, yard.id));
  assert.equal(m.data.rooms[dup.id], undefined);
  assert.deepEqual([m.data.rooms[yard.id].x, m.data.rooms[yard.id].y], [x, y]);
  assert.equal(m.data.rooms[yard.id].findings?.[0].item, 'well');
  assert.equal(m.data.rooms[yard.id].summary, 'A yard with a well.');
  assert.equal(hall.exits.north, yard.id);
});

test('locate: puts you in the room the game last named over GMCP, even after moving with Mapping off', () => {
  const { m } = mk();
  m.gmcpRoomInfo({ num: 1, name: 'A', exits: { north: 2 } });
  m.noteCommand('north'); m.gmcpRoomInfo({ num: 2, name: 'B', exits: { south: 1 } }); m.feedLine('> ', true);
  assert.equal(m.current!.id, 'g2');
  m.enabled = false;
  m.noteCommand('south'); m.gmcpRoomInfo({ num: 1, name: 'A', exits: { north: 2 } }); m.feedLine('> ', true);
  assert.equal(m.current!.id, 'g2', 'mapping off: the map lost track');
  m.enabled = true;
  assert.equal(m.locate()?.id, 'g1');
  assert.equal(m.current!.id, 'g1');
  m.gmcpRoomInfo({ num: 99, name: 'Far away', exits: {} });
  m.lastGmcpId = 'g12345';
  assert.equal(m.locate(), null, 'a room not on the map');
});

test('deleteRooms: removes a group, unlinks exits into it, and one Undo brings them all back', () => {
  const { m } = mk();
  room(m, 'A', 'The only obvious exit is north.');
  const a = m.current!;
  m.noteCommand('north'); room(m, 'B', 'There are two obvious exits: north and south.');
  const b = m.current!;
  m.noteCommand('north'); room(m, 'C', 'The only obvious exit is south.');
  const c = m.current!;
  m.deleteRooms([b.id, c.id]);
  assert.equal(Object.keys(m.data.rooms).length, 1);
  assert.equal(m.data.rooms[a.id].exits.north, null);
  assert.equal(m.data.currentId, null);
  assert.ok(m.undo());
  assert.equal(Object.keys(m.data.rooms).length, 3);
  assert.equal(m.data.rooms[a.id].exits.north, b.id);
});

test('removeExit deletes a false exit and the way back; one undo restores both', () => {
  const { m } = mk();
  room(m, 'Bridge', 'There are two obvious exits: north and south.');
  const bridge = m.current!;
  m.noteCommand('s');
  room(m, 'Bank', 'There is one obvious exit: north.');
  const bank = m.current!;
  assert.equal(bridge.exits.south, bank.id);
  const r = m.removeExit(bridge.id, 's');
  assert.deepEqual(r, { back: { roomId: bank.id, dir: 'north' } });
  assert.ok(!('south' in m.data.rooms[bridge.id].exits));
  assert.ok(!('north' in m.data.rooms[bank.id].exits));
  assert.ok('north' in m.data.rooms[bridge.id].exits, 'other exits stay');
  assert.equal(m.removeExit(bridge.id, 'south'), null, 'already gone');
  m.undo();
  assert.equal(m.data.rooms[bridge.id].exits.south, bank.id);
  assert.equal(m.data.rooms[bank.id].exits.north, bridge.id);
  // an unexplored stub: just that exit
  assert.deepEqual(m.removeExit(bridge.id, 'north'), { back: undefined });
  // the game still lists it: coming back doesn't bring the deleted exit back
  m.removeExit(bridge.id, 'south');
  m.noteCommand('look');
  room(m, 'Bridge', 'There are two obvious exits: north and south.');
  assert.equal(m.current!.id, bridge.id);
  assert.deepEqual(Object.keys(m.current!.exits), []);
});

test('interiors: a smial folded into a sub-map on its first room; out again is the same outdoor map, routes walk through the door', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Hillside lane', desc: 'A lane under the hill. A round green door leads into a smial.', exits: ['east', 'west'] });
  const lane = m.current!;
  const land = lane.zone!;
  m.roomSeen({ name: 'Smial entrance hall', desc: 'A round hall.', exits: ['out', 'north'] }, 'enter smial');
  const hall = m.current!;
  assert.equal(hall.zone, land, 'the mapper alone never makes a sub-map (Claude does, while exploring)');
  m.makeInterior([hall.id]);
  const inner = m.zone(m.data.rooms[hall.id].zone)!;
  assert.equal(inner.kind, 'interior');
  assert.equal(inner.parent, land);
  assert.equal(lane.exits['enter smial'], hall.id);
  assert.equal(lane.transit, undefined, 'a door, not a ship crossing');
  m.roomSeen({ name: 'Pantry', desc: 'Shelves of food.', exits: ['south'] }, 'north');
  assert.equal(m.current!.zone, inner.id, 'rooms further in stay inside');
  m.roomSeen({ name: 'Smial entrance hall', desc: 'A round hall.', exits: ['out', 'north'] }, 'south');
  m.roomSeen({ name: 'Hillside lane', desc: 'A lane under the hill. A round green door leads into a smial.', exits: ['east', 'west'] }, 'out');
  assert.equal(m.current!.id, lane.id, 'back outside: the known lane');
  assert.equal(m.zone(lane.zone)!.kind, 'land', 'the outdoor map is not merged into the inside');
  assert.equal(m.data.rooms[hall.id].zone, inner.id);
  assert.deepEqual(m.pathTo(m.data.rooms[hall.id].exits.north!), ['enter smial', 'north'], 'routes go through the door');
  assert.deepEqual(m.doorsOf(inner.id).map(d => [d.exit, d.inward]).sort(), [['enter smial', true], ['out', false]]);
  // put it back into the outdoor map, and split it off again
  assert.ok(m.dissolveInterior(inner.id));
  assert.equal(m.data.rooms[hall.id].zone, land);
  assert.ok(!m.data.rooms[hall.id] || !Object.values(m.data.rooms).some(r => r.id !== hall.id && r.zone === land && r.x === m.data.rooms[hall.id].x && r.y === m.data.rooms[hall.id].y && r.z === m.data.rooms[hall.id].z), 'moved clear of the lane');
});

test('interiors: an existing tower is made a sub-map from its ground floor; its floors come along, the camp outside doesn\'t', () => {
  const { m } = mk();
  // camp: path - yard - path, with a tower entered from the yard; the tower has three floors
  m.roomSeen({ name: 'West path', desc: 'A dirty path.', exits: ['east'] });
  const west = m.current!;
  m.roomSeen({ name: 'Camp yard', desc: 'A muddy yard. A watchtower stands here.', exits: ['east', 'west', 'tower'] }, 'east');
  const yard = m.current!;
  m.roomSeen({ name: 'East path', desc: 'Another dirty path.', exits: ['west'] }, 'east');
  m.roomSeen({ name: 'Camp yard', desc: 'A muddy yard. A watchtower stands here.', exits: ['east', 'west', 'tower'] }, 'west');
  m.roomSeen({ name: 'Base of watchtower', desc: 'The bottom of the tower.', exits: ['out', 'up'] }, 'tower');
  const base = m.current!;
  assert.equal(base.zone, yard.zone, '"tower" isn\'t an enter command: it lands on the camp map, as the orc camp did');
  m.roomSeen({ name: 'Lower level of watchtower', desc: 'Arrow slits.', exits: ['up', 'down'] }, 'up');
  m.roomSeen({ name: 'Top level of watchtower', desc: 'Windy.', exits: ['down'] }, 'up');
  const top = m.current!;
  m.roomSeen({ name: 'Lower level of watchtower', desc: 'Arrow slits.', exits: ['up', 'down'] }, 'down');
  m.roomSeen({ name: 'Base of watchtower', desc: 'The bottom of the tower.', exits: ['out', 'up'] }, 'down');
  m.roomSeen({ name: 'Camp yard', desc: 'A muddy yard. A watchtower stands here.', exits: ['east', 'west', 'tower'] }, 'out');
  assert.equal(m.current!.id, yard.id);
  assert.equal(m.data.rooms[base.id].exits.out, yard.id);
  const r = m.makeInterior([base.id], 'Watchtower');
  assert.ok(!('problem' in r), JSON.stringify(r));
  if ('problem' in r) return;
  assert.equal(r.rooms, 3);
  assert.equal(m.data.rooms[top.id].zone, r.zone.id);
  assert.equal(m.data.rooms[yard.id].zone, west.zone);
  assert.equal(r.zone.parent, west.zone);
  m.undo();
  assert.equal(m.data.rooms[top.id].zone, west.zone, 'undo puts it back');
  // starting from a middle floor, down the stairs and out through the base would swallow the camp: refused
  const lower = Object.values(m.data.rooms).find(x => x.name.startsWith('Lower level'))!;
  const bad = m.makeInterior([lower.id]);
  assert.ok('problem' in bad, JSON.stringify(bad));
});

test('sub-map tile placement is judged from the first room inside: its way back out, the entry direction, else a free square by the door', () => {
  // entered southward, and the first room lists north: the tile sits south of the door
  {
    const { m } = mk();
    m.roomSeen({ name: 'Hillside lane', desc: 'A lane.', exits: ['east', 'south'] });
    const lane = m.current!;
    m.roomSeen({ name: 'Smial hall', desc: 'A round hall.', exits: ['north', 'west'] }, 'south');
    const r = m.makeInterior([m.current!.id]);
    if ('problem' in r) throw new Error(r.problem);
    assert.deepEqual(m.subTile(r.zone.id), { x: lane.x, y: lane.y + 1, z: lane.z });
    assert.equal(r.zone.atGuess, undefined, 'sure: the room lists the way back');
  }
  // "enter smial": a free square beside the door, a guess until the way out is walked; walking
  // "northeast" out of it settles the tile southwest of the door
  {
    const { m } = mk();
    m.roomSeen({ name: 'Hillside lane', desc: 'A lane.', exits: ['east'] });
    const lane = m.current!;
    m.roomSeen({ name: 'Lane end', desc: 'The lane ends.', exits: ['west'] }, 'east');
    m.roomSeen({ name: 'Hillside lane', desc: 'A lane.', exits: ['east'] }, 'west');
    m.roomSeen({ name: 'Smial hall', desc: 'A round hall.', exits: ['northeast'] }, 'enter smial');
    const hall = m.current!;
    const r = m.makeInterior([hall.id]);
    if ('problem' in r) throw new Error(r.problem);
    const guess = m.subTile(r.zone.id)!;
    assert.equal(r.zone.atGuess, true);
    assert.ok(!(guess.x === lane.x + 1 && guess.y === lane.y), 'not on the room east of the door');
    assert.equal(Math.max(Math.abs(guess.x - lane.x), Math.abs(guess.y - lane.y)), 1, 'right beside the door');
    m.roomSeen({ name: 'Hillside lane', desc: 'A lane.', exits: ['east'] }, 'northeast');
    assert.equal(m.current!.id, lane.id);
    assert.deepEqual(m.subTile(r.zone.id), { x: lane.x - 1, y: lane.y + 1, z: lane.z }, 'settled opposite the way out');
    assert.equal(m.zone(r.zone.id)!.atGuess, undefined);
  }
  // entered east, but the square east of the door is taken by another room: the nearest free square
  {
    const { m } = mk();
    m.roomSeen({ name: 'Square', desc: 'A square.', exits: ['north', 'east'] });
    const sq = m.current!;
    m.roomSeen({ name: 'Market', desc: 'Stalls.', exits: ['south', 'east'] }, 'north');
    m.roomSeen({ name: 'Shop', desc: 'Inside a shop.', exits: ['west', 'south'] }, 'east'); // squeezed onto the square's northeast
    m.roomSeen({ name: 'Tannery', desc: 'Inside the tannery.', exits: ['north', 'west'] }, 'south'); // east of the square
    const tannery = m.current!;
    const before = Object.values(m.data.rooms).filter(r => r.zone === sq.zone).map(r => `${r.x},${r.y}`);
    const r = m.makeInterior([tannery.id]);
    if ('problem' in r) throw new Error(r.problem);
    const at = m.subTile(r.zone.id)!;
    assert.ok(!before.filter(k => k !== `${tannery.x},${tannery.y}`).includes(`${at.x},${at.y}`), 'never on a room');
  }
});

test('sub-maps in general: any stretch reached by a direction folds into one tile where it was; no "in" for it', () => {
  const { m } = mk();
  // a road running east into a three-room grove
  m.roomSeen({ name: 'Road', desc: 'A road.', exits: ['east'] });
  const road = m.current!;
  m.roomSeen({ name: 'Grove edge', desc: 'Trees begin.', exits: ['west', 'east'] }, 'east');
  const edge = m.current!;
  m.roomSeen({ name: 'Grove middle', desc: 'Deep in the trees.', exits: ['west', 'east'] }, 'east');
  const mid = m.current!;
  m.roomSeen({ name: 'Grove end', desc: 'The trees thin.', exits: ['west'] }, 'east');
  const end = m.current!;
  const r = m.makeInterior([edge.id, mid.id, end.id], 'The grove');
  assert.ok(!('problem' in r));
  if ('problem' in r) return;
  assert.deepEqual(m.subTile(r.zone.id), { x: mid.x, y: mid.y, z: mid.z }, 'the tile sits where the middle of the chunk was');
  assert.deepEqual(m.subMapsOf(road.zone).map(z => z.name), ['The grove']);
  assert.deepEqual(m.pathTo(road.id), ['west', 'west', 'west'], 'routes walk straight through');
  // the tile can be moved, but not onto a room
  assert.equal(m.moveSubTile(r.zone.id, road.x, road.y), false);
  assert.ok(m.moveSubTile(r.zone.id, road.x + 1, road.y + 2));
  assert.deepEqual(m.subTile(r.zone.id), { x: road.x + 1, y: road.y + 2, z: road.z });
  // a new room found on the outer map isn't put on the tile's square
  m.roomSeen({ name: 'Road', desc: 'A road.', exits: ['east', 'south'] }, 'west');
  m.roomSeen({ name: 'Ditch', desc: 'Muddy.', exits: ['north', 'south'] }, 'south');
  m.roomSeen({ name: 'Field', desc: 'Open.', exits: ['north'] }, 'south');
  assert.ok(!(m.current!.x === road.x + 1 && m.current!.y === road.y + 2) || m.current!.zone !== road.zone);
});

test('a room walked into by a direction that only lists "out": out is the way back, the opposite way', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Street', desc: 'A street.', exits: ['north', 'south'] });
  const street = m.current!;
  m.roomSeen({ name: 'Bakery', desc: 'Inside a warm bakery.', exits: ['out'] }, 'south');
  const bakery = m.current!;
  assert.equal(bakery.exits.out, street.id, 'linked back at once, so the way back is known');
  assert.deepEqual(bakery.implied, { out: 'north' });
  assert.equal(specialExitFor(bakery, 'n', m.data.rooms), 'out', 'typing north there sends "out"');
  assert.equal(specialExitFor(bakery, 's', m.data.rooms), null);
  assert.deepEqual(m.pathTo(street.id), ['out']);
  // a room that lists the real way back keeps it, and "out" stays a plain exit
  m.roomSeen({ name: 'Street', desc: 'A street.', exits: ['north', 'south'] }, 'out');
  m.roomSeen({ name: 'Porch', desc: 'A porch.', exits: ['south', 'out'] }, 'north');
  assert.equal(m.current!.implied, undefined);
  // maps saved before this learn it on load
  const saved = JSON.parse(JSON.stringify(m.data));
  delete saved.rooms[bakery.id].implied; saved.rooms[bakery.id].exits.out = null;
  const again = new Mapper(saved, DEFAULT_SETTINGS.mapper);
  assert.deepEqual(again.data.rooms[bakery.id].implied, { out: 'north' });
  assert.equal(again.data.rooms[bakery.id].exits.out, street.id);
});

test('the direction of the line to a sub-map\'s tile stands for its door command ("enter smial")', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Hillside lane', desc: 'A lane.', exits: ['east', 'west'] });
  const lane = m.current!;
  m.roomSeen({ name: 'Smial hall', desc: 'A round hall.', exits: ['out'] }, 'enter smial');
  const r = m.makeInterior([m.current!.id]);
  if ('problem' in r) throw new Error(r.problem);
  m.roomSeen({ name: 'Hillside lane', desc: 'A lane.', exits: ['east', 'west'] }, 'out');
  const at = m.subTile(r.zone.id)!;
  const dir = ({ '0,1': 's', '0,-1': 'n', '1,1': 'se', '-1,1': 'sw', '1,-1': 'ne', '-1,-1': 'nw' } as Record<string, string>)[`${at.x - lane.x},${at.y - lane.y}`];
  assert.ok(dir, `the tile sits beside the door at ${at.x - lane.x},${at.y - lane.y} (not east or west: those are real exits)`);
  assert.equal(m.exitTowardTile(m.current, dir), 'enter smial');
  assert.equal(m.exitTowardTile(m.current, 'e'), null, 'a real exit is never replaced');
  // dragged elsewhere: the direction follows the tile
  assert.ok(m.moveSubTile(r.zone.id, lane.x - 1, lane.y + 2));
  assert.equal(m.exitTowardTile(m.current, 'sw'), 'enter smial');
  assert.equal(m.exitTowardTile(m.current, dir === 'sw' ? 'n' : dir), null);
});

test('inside a sub-map, the way out has a direction: its own, else back toward the door from the tile', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Hillside lane', desc: 'A lane.', exits: ['east', 'west'] });
  const lane = m.current!;
  m.roomSeen({ name: 'Smial hall', desc: 'A round hall.', exits: ['out', 'down'] }, 'enter smial');
  const hall = m.current!;
  const r = m.makeInterior([hall.id]);
  if ('problem' in r) throw new Error(r.problem);
  m.roomSeen({ name: 'Hillside lane', desc: 'A lane.', exits: ['east', 'west'] }, 'out');
  const at = m.subTile(r.zone.id)!;
  const back = m.outDirection(m.data.rooms[hall.id], 'out')!;
  assert.deepEqual(back, [Math.sign(lane.x - at.x), Math.sign(lane.y - at.y)], 'from the tile toward the door');
  const name = ({ '0,-1': 'n', '0,1': 's', '1,0': 'e', '-1,0': 'w', '1,1': 'se', '-1,1': 'sw', '1,-1': 'ne', '-1,-1': 'nw' } as Record<string, string>)[back.join(',')];
  assert.equal(m.exitOutToward(m.data.rooms[hall.id], name), 'out', 'typing it sends "out"');
  assert.equal(m.outDirection(m.data.rooms[hall.id], 'down'), null, 'down stays inside');
  // a real direction out is just that
  const { m: m2 } = mk();
  m2.roomSeen({ name: 'Street', desc: 'A street.', exits: ['west'] });
  m2.roomSeen({ name: 'Mathom-house', desc: 'Inside the museum.', exits: ['east'] }, 'west');
  const mh = m2.current!;
  const r2 = m2.makeInterior([mh.id]);
  if ('problem' in r2) throw new Error(r2.problem);
  m2.roomSeen({ name: 'Street', desc: 'A street.', exits: ['west'] }, 'east');
  assert.deepEqual(m2.outDirection(m2.data.rooms[mh.id], 'east'), [1, 0]);
});

test('a way out whose natural direction is one of the room\'s own exits turns to the nearest free direction', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Hillside lane', desc: 'A lane.', exits: ['east', 'west'] });
  const lane = m.current!;
  m.roomSeen({ name: 'Smial hall', desc: 'A round hall.', exits: ['out', 'north', 'south', 'east', 'west'] }, 'enter smial');
  const hall = m.current!;
  const r = m.makeInterior([hall.id]);
  if ('problem' in r) throw new Error(r.problem);
  m.roomSeen({ name: 'Hillside lane', desc: 'A lane.', exits: ['east', 'west'] }, 'out');
  const H = m.data.rooms[hall.id];
  const w = m.outDirection(H, 'out')!;
  assert.ok(w[0] !== 0 && w[1] !== 0, `a diagonal: the four straight ways are the hall's own exits (${w})`);
  const at = m.subTile(r.zone.id)!;
  const want = [Math.sign(lane.x - at.x), Math.sign(lane.y - at.y)];
  assert.ok(Math.abs(w[0] - want[0]) + Math.abs(w[1] - want[1]) <= 1, `next to the natural way ${want}: ${w}`);
  const name = ({ '1,1': 'se', '-1,1': 'sw', '1,-1': 'ne', '-1,-1': 'nw' } as Record<string, string>)[w.join(',')];
  assert.equal(m.exitOutToward(H, name), 'out');
});

test('a portal ("enter light") into another land zone\'s known room links the two maps but never merges them', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Welcome to Genesis', desc: 'The start.', exits: ['down'] });
  const welcome = m.current!;
  const home = welcome.zone!;
  m.roomSeen({ name: 'Harbour', desc: 'A harbour far away.', exits: ['north'] }, 'board ship'); // somewhere else entirely (a new land via a ship)
  m.roomSeen({ name: 'Harbour', desc: 'A harbour far away.', exits: ['north'] }, 'disembark');
  const away = m.current!.zone!;
  assert.notEqual(away, home);
  m.roomSeen({ name: 'Hobbit-hole', desc: 'A light glows here.', exits: ['south', 'enter light'] }, 'north');
  const hole = m.current!;
  m.roomSeen({ name: 'Welcome to Genesis', desc: 'The start.', exits: ['down'] }, 'enter light');
  assert.equal(m.current!.id, welcome.id);
  assert.ok(m.zone(away), 'the far zone still exists');
  assert.equal(m.data.rooms[hole.id].zone, away, 'its rooms stay on their own map');
  assert.equal(m.data.rooms[hole.id].exits['enter light'], welcome.id, 'linked, so routes go through');
});

test('exits that open only after an action are learnt (pull book / push wall), and nothing is learnt from probing', () => {
  const { m } = mk();
  room(m, 'Corridor', 'There is one obvious exit: east.');
  m.noteCommand('e');
  room(m, 'Library', 'There is one obvious exit: west.');
  const lib = m.current!;
  m.noteCommand('exa shelves');
  reply(m, 'Rows of old books. One leather-bound book sticks out.');
  m.noteCommand('pull leather-bound book');
  reply(m, 'You pull the book. A section of the wall slides away!');
  m.noteCommand('e');
  room(m, 'Hidden study', 'There is one obvious exit: north.');
  const study = m.current!;
  assert.deepEqual(m.data.rooms[lib.id].prereq, { east: ['pull leather-bound book'] });
  assert.deepEqual(m.prereqFor(m.data.rooms[lib.id], 'e'), ['pull leather-bound book']);
  assert.deepEqual(m.prereqFor(m.data.rooms[lib.id], 'w'), [], 'the ordinary way is untouched');
  // the way back out: "push wall", then west
  m.noteCommand('push wall');
  reply(m, 'The wall swings open.');
  m.noteCommand('w');
  room(m, 'Library', 'There is one obvious exit: west.');
  assert.equal(m.current!.id, lib.id);
  assert.deepEqual(m.data.rooms[study.id].prereq, { west: ['push wall'] });
  assert.ok(m.data.rooms[lib.id].exits.east, 'the hidden way stays on the map although the room never lists it');
  // an action, then probing several directions until one works: not learnt
  m.noteCommand('w');
  room(m, 'Corridor', 'There is one obvious exit: east.');
  m.noteCommand('pull lever');
  reply(m, 'Nothing happens.');
  m.noteCommand('n');
  reply(m, 'There is no obvious exit north.');
  m.noteCommand('s');
  room(m, 'Cellar', 'There is one obvious exit: north.');
  assert.equal(m.data.rooms[Object.values(m.data.rooms).find(r => r.name.startsWith('Corridor'))!.id].prereq, undefined);
  // set and cleared by hand
  assert.ok(m.setPrereq(lib.id, 'east', []));
  assert.equal(m.data.rooms[lib.id].prereq, undefined);
});

test('moving rooms carries sub-map tiles with them, and refuses if a tile would land on a room', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Lane', desc: 'A lane.', exits: ['east'] });
  const lane = m.current!;
  m.roomSeen({ name: 'Smial hall', desc: 'A round hall.', exits: ['west'] }, 'east');
  const r = m.makeInterior([m.current!.id]);
  if ('problem' in r) throw new Error(r.problem);
  m.roomSeen({ name: 'Lane', desc: 'A lane.', exits: ['east'] }, 'west');
  m.roomSeen({ name: 'Far field', desc: 'Far away.', exits: [] }, null);
  const at = m.subTile(r.zone.id)!;
  assert.ok(m.moveRooms([lane.id], 0, 3, 0, [r.zone.id]));
  assert.deepEqual([m.data.rooms[lane.id].x, m.data.rooms[lane.id].y], [lane.x, lane.y]);
  assert.deepEqual(m.subTile(r.zone.id), { x: at.x, y: at.y + 3, z: at.z }, 'the tile came along');
  // a tile can't land on a room that stays put
  const other = Object.values(m.data.rooms).find(x => x.zone === lane.zone && x.id !== lane.id)!;
  const t2 = m.subTile(r.zone.id)!;
  assert.equal(m.moveRooms([], other.x - t2.x, other.y - t2.y, 0, [r.zone.id]), false);
});

test('Arrange lays out sub-map tiles with the rooms: beside their door, the way the door goes, never on a room', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Lane west', desc: 'West end.', exits: ['east'] });
  m.roomSeen({ name: 'Lane middle', desc: 'Middle.', exits: ['west', 'east', 'south'] }, 'east');
  const mid = m.current!;
  m.roomSeen({ name: 'Smial hall', desc: 'A round hall.', exits: ['north'] }, 'south');
  const r = m.makeInterior([m.current!.id]);
  if ('problem' in r) throw new Error(r.problem);
  m.roomSeen({ name: 'Lane middle', desc: 'Middle.', exits: ['west', 'east', 'south'] }, 'north');
  m.roomSeen({ name: 'Lane east', desc: 'East end.', exits: ['west'] }, 'east');
  // scramble: drag the lane rooms around and the tile far away
  m.moveRoom(mid.id, mid.x + 5, mid.y + 7);
  m.moveSubTile(r.zone.id, 20, 20);
  m.arrange(mid.id);
  const M = m.data.rooms[mid.id];
  assert.deepEqual(m.subTile(r.zone.id), { x: M.x, y: M.y + 1, z: M.z }, 'south of its door');
  const lane = Object.values(m.data.rooms).filter(x => x.zone === mid.zone);
  assert.ok(!lane.some(x => x.x === M.x && x.y === M.y + 1 && x.z === M.z), 'not on a room');
});

test('in a crowded camp (every square round the door taken), a tent\'s tile goes straight below: down goes in, up comes out', () => {
  const { m } = mk();
  // a 3x3 camp, every room joined to its neighbours: the middle room has rooms all round it
  const names = [['NW', 'N', 'NE'], ['W', 'C', 'E'], ['SW', 'S', 'SE']];
  const dirs: Record<string, [number, number]> = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0], northeast: [1, -1], northwest: [-1, -1], southeast: [1, 1], southwest: [-1, 1] };
  const exitsAt = (x: number, y: number) => Object.entries(dirs).filter(([, [dx, dy]]) => names[y + dy]?.[x + dx]).map(([d]) => d);
  // walk a snake through the camp so every room gets its square
  const path: [number, number, string | null][] = [[0, 0, null], [1, 0, 'east'], [2, 0, 'east'], [2, 1, 'south'], [1, 1, 'west'], [0, 1, 'west'], [0, 2, 'south'], [1, 2, 'east'], [2, 2, 'east']];
  for (const [x, y, d] of path) m.roomSeen({ name: `Camp ${names[y][x]}`, desc: `Tents all round (${names[y][x]}).`, exits: [...exitsAt(x, y), ...(names[y][x] === 'C' ? ['enter tent'] : [])] }, d);
  for (const [x, y, d] of [[1, 2, 'west'], [1, 1, 'north']] as const) m.roomSeen({ name: `Camp ${names[y][x]}`, desc: `Tents all round (${names[y][x]}).`, exits: [...exitsAt(x, y), ...(names[y][x] === 'C' ? ['enter tent'] : [])] }, d);
  const c = m.current!;
  assert.equal(c.name, 'Camp C');
  m.roomSeen({ name: 'Inside the tent', desc: 'A musty tent.', exits: ['out'] }, 'enter tent');
  const tent = m.current!;
  const r = m.makeInterior([tent.id], 'Tent');
  if ('problem' in r) throw new Error(r.problem);
  assert.deepEqual(m.subTile(r.zone.id), { x: c.x, y: c.y, z: c.z - 1 }, 'straight below the door');
  assert.equal(m.exitTowardTile(m.data.rooms[c.id], 'd'), 'enter tent', 'down goes in');
  m.roomSeen({ name: 'Camp C', desc: 'Tents all round (C).', exits: [...exitsAt(1, 1), 'enter tent'] }, 'out');
  assert.equal(m.current!.id, c.id);
  assert.ok(m.outIsUp(m.data.rooms[tent.id], 'out'));
  assert.equal(m.exitOutToward(m.data.rooms[tent.id], 'u'), 'out', 'up comes out');
});

test('mapping on a sub-map: new rooms walked into stay on it, open air or not, until he walks out onto a room already on the outer map', () => {
  const { m } = mk();
  m.roomSeen({ name: 'a light path east of a cottage', desc: 'A path.', exits: ['west'] });
  const front = m.current!;
  m.roomSeen({ name: 'A large kitchen', desc: 'Pots and pans.', exits: ['east', 'north'] }, 'west');
  const kitchen = m.current!;
  const r = m.makeInterior([kitchen.id], 'Cottage');
  if ('problem' in r) throw new Error(r.problem);
  m.roomSeen({ name: 'The main room', desc: 'A cosy room.', exits: ['south', 'west'] }, 'north');
  assert.equal(m.current!.zone, r.zone.id, 'still inside');
  m.roomSeen({ name: 'a light path outside a cottage', desc: 'Trees all round.', exits: ['east', 'south'] }, 'west');
  const back = m.current!;
  assert.equal(back.zone, r.zone.id, 'a new room, however open-air its name: still the sub-map');
  m.roomSeen({ name: 'a path along the river', desc: 'The river.', exits: ['north'] }, 'south');
  assert.equal(m.current!.zone, r.zone.id, 'and on from there');
  // the right-click / Claude fix, when it really was the outside
  const res = m.moveToOuterMap([back.id, m.current!.id]);
  assert.ok(!('problem' in res));
  assert.equal(m.data.rooms[back.id].zone, front.zone);
});

test('a gate that is refused by night and knocked through: learnt as a fallback (not a prerequisite, not a blocked exit)', () => {
  const { m } = mk();
  room(m, 'West road', 'There is one obvious exit: east.');
  m.noteCommand('e');
  room(m, 'Outside the West Gate', 'There are two obvious exits: east and west.');
  const gate = m.current!;
  m.noteCommand('e');
  reply(m, 'The gate is closed for the night. Perhaps you should knock.');
  assert.equal(m.current!.id, gate.id, 'refused');
  m.noteCommand('knock');
  room(m, 'Inside the West Gate', 'There is one obvious exit: west.');
  const inside = m.current!;
  const G = m.data.rooms[gate.id];
  assert.equal(G.exits.east, inside.id, 'the knock counts as the move east');
  assert.deepEqual(G.fallback, { east: ['knock'] });
  assert.equal(G.prereq, undefined, 'by day you just walk: no knock first');
  assert.equal(G.blocked?.east, undefined, 'not a blocked exit');
  assert.deepEqual(m.fallbackFor(G, 'e'), ['knock']);
  // by day: west and back east, no knock needed
  m.noteCommand('w');
  room(m, 'Outside the West Gate', 'There are two obvious exits: east and west.');
  m.noteCommand('e');
  room(m, 'Inside the West Gate', 'There is one obvious exit: west.');
  assert.equal(m.current!.id, inside.id);
});

test('continents: two harbours of Middle Earth are separate maps ("Middle Earth (Pelargir)") until a walk joins them; ships keep their ports\' names', () => {
  const { m } = mk();
  // Sparkle, and a ship to Grey Havens
  m.roomSeen({ name: 'Sparkle pier', desc: 'The pier.', exits: ['board', 'north'] });
  const sparkle = m.current!.zone!;
  m.renameZone(sparkle, 'Sparkle');
  m.roomSeen({ name: 'Deck of the elegant ship', desc: 'A deck.', exits: ['disembark'] }, 'board');
  const ship1 = m.current!.zone!;
  m.roomSeen({ name: 'Grey Havens harbour', desc: 'Harbour.', exits: ['east', 'board'] }, 'disembark');
  const gh = m.current!.zone!;
  m.renameZone(gh, 'Grey Havens');
  m.setContinent(gh, 'Middle Earth');
  assert.equal(m.zoneTitle(gh), 'Middle Earth', 'the only piece: just the continent');
  assert.equal(m.shipName(m.zone(ship1)!), 'Ship from Sparkle to Grey Havens');
  // the east road from Grey Havens, going a long way east
  m.roomSeen({ name: 'East road', desc: 'A road east.', exits: ['west', 'east'] }, 'east');
  const road = m.current!;
  // ... meanwhile Pelargir, by another ship from Sparkle
  m.roomSeen({ name: 'Sparkle pier', desc: 'The pier.', exits: ['board', 'north'] }, null);
  m.setCurrent(Object.values(m.data.rooms).find(r => r.name === 'Sparkle pier')!.id);
  m.roomSeen({ name: 'Deck of a black ship', desc: 'Another deck.', exits: ['disembark'] }, 'board');
  const ship2 = m.current!.zone!;
  m.roomSeen({ name: 'Pelargir quay', desc: 'Quay.', exits: ['board', 'west'] }, 'disembark');
  const pel = m.current!.zone!;
  assert.notEqual(pel, gh);
  m.renameZone(pel, 'Pelargir');
  m.setContinent(pel, 'middle earth'); // spelled as already on the map
  assert.equal(m.zone(pel)!.continent, 'Middle Earth');
  assert.equal(m.zoneTitle(pel), 'Middle Earth (Pelargir)');
  assert.equal(m.zoneTitle(gh), 'Middle Earth (Grey Havens)');
  assert.equal(m.shipName(m.zone(ship2)!), 'Ship from Sparkle to Pelargir');
  // walking west from Pelargir reaches the east road: one map
  m.roomSeen({ name: 'East road', desc: 'A road east.', exits: ['west', 'east'] }, 'west');
  assert.equal(m.current!.id, road.id);
  const joined = m.zone(m.current!.zone)!;
  assert.equal(Object.values(m.data.zones!).filter(z => z.kind === 'land' && z.continent === 'Middle Earth').length, 1);
  assert.equal(m.zoneTitle(joined), 'Middle Earth');
  assert.equal(m.shipName(m.zone(ship1)!), 'Ship from Sparkle to Grey Havens', 'each ship keeps the name of where it calls');
  assert.equal(m.shipName(m.zone(ship2)!), 'Ship from Sparkle to Pelargir');
});

test('a special exit the game answers "What?" (the light you only see when dead) is taken off the map for good', () => {
  const { m } = mk();
  room(m, 'Meadow', 'There is one obvious exit: north.');
  m.noteCommand('n');
  room(m, 'Abandoned hobbit-hole', 'There is one obvious exit: south.');
  const hole = m.current!;
  m.link(hole.id, 'enter light', Object.values(m.data.rooms).find(r => r.name === 'Meadow')!.id); // recorded while dead
  m.noteCommand('enter light');
  reply(m, 'What?');
  assert.ok(!('enter light' in m.data.rooms[hole.id].exits));
  assert.ok(m.data.rooms[hole.id].removed?.includes('enter light'));
  // a direction that's refused is still just refused (a locked door)
  m.noteCommand('s');
  room(m, 'Meadow', 'There is one obvious exit: north.');
  m.noteCommand('n');
  reply(m, 'The door is locked.');
  assert.ok('north' in m.current!.exits);
});

test('walking, even through an exit that refused us once, is preferred over a ship (not taking a ship always comes first)', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Pier', desc: 'A pier.', exits: ['board', 'west'] });
  const pier = m.current!;
  m.roomSeen({ name: 'Church', desc: 'The church.', exits: ['east'] }, 'west');
  const church = m.current!;
  m.roomSeen({ name: 'Pier', desc: 'A pier.', exits: ['board', 'west'] }, 'east');
  m.roomSeen({ name: 'Deck', desc: 'A deck.', exits: ['disembark'] }, 'board');
  m.roomSeen({ name: 'Far harbour', desc: 'Far away.', exits: ['board', 'north'] }, 'disembark');
  const far = m.current!;
  m.roomSeen({ name: 'Deck', desc: 'A deck.', exits: ['disembark'] }, 'board');
  m.roomSeen({ name: 'Pier', desc: 'A pier.', exits: ['board', 'west'] }, 'disembark');
  assert.equal(m.current!.id, pier.id);
  // a portal from the far harbour straight to the church, which refuses us
  m.link(far.id, 'enter light', church.id);
  m.data.rooms[far.id].blocked = { 'enter light': 'Nothing happens.' };
  m.setCurrent(far.id);
  assert.deepEqual(m.pathTo(church.id), ['enter light'], 'on foot, through the exit that refused us once');
  assert.ok(m.route(church.id)?.every(l => l.kind === 'walk'), 'no ship');
  // a refusal about Scar himself (worn out) never marks the exit at all
  m.data.rooms[far.id].blocked = { 'enter light': 'You are too tired to move in that direction.' };
  assert.ok(PASSING_REFUSAL.test(m.data.rooms[far.id].blocked!['enter light']));
});

test('sub-maps: folding a block that holds sub-maps makes them sub-sub-maps', () => {
  const { m } = mk();
  m.roomSeen({ name: 'West street', desc: 'A street.', exits: ['east'] });
  const west = m.current!;
  m.roomSeen({ name: 'Market square', desc: 'A busy square. A shop stands here.', exits: ['west', 'east'] }, 'east');
  const square = m.current!;
  const land = square.zone!;
  m.roomSeen({ name: 'Shop', desc: 'A shop.', exits: ['out'] }, 'enter shop');
  const shopZone = (m.makeInterior([m.current!.id]) as { zone: { id: string } }).zone.id;
  m.roomSeen({ name: 'Market square', desc: 'A busy square. A shop stands here.', exits: ['west', 'east'] }, 'out');
  m.roomSeen({ name: 'East street', desc: 'A street. A hut stands here.', exits: ['west'] }, 'east');
  const east = m.current!;
  m.roomSeen({ name: 'Hut', desc: 'A hut.', exits: ['out'] }, 'enter hut');
  const hutZone = (m.makeInterior([m.current!.id]) as { zone: { id: string } }).zone.id;
  // fold the square: its shop comes along; the hut's tile is picked with it though its door is outside
  const r = m.makeInterior([square.id], 'Market', [hutZone]);
  assert.ok(!('problem' in r));
  const market = (r as { zone: { id: string } }).zone.id;
  assert.equal(m.zone(shopZone)!.parent, market, 'the shop, whose door is inside, comes along');
  assert.equal(m.zone(hutZone)!.parent, market, 'the chosen hut comes along');
  assert.equal((r as { subMaps: number }).subMaps, 2);
  assert.equal(m.data.rooms[west.id].zone, land);
  assert.equal(m.data.rooms[east.id].zone, land);
  // unfolding the market puts them back
  assert.ok(m.dissolveInterior(market));
  assert.equal(m.zone(shopZone)!.parent, land);
  assert.equal(m.zone(hutZone)!.parent, land);
});

test('a deleted exit that the game lists and you walk through comes back solid, both ways', () => {
  const { m } = mk();
  m.roomSeen({ name: 'North road', desc: 'A road.', exits: ['south'] });
  const a = m.current!;
  m.roomSeen({ name: 'South road', desc: 'Another road.', exits: ['north'] }, 'south');
  const b = m.current!;
  m.removeExit(a.id, 'south');
  assert.ok(a.removed?.includes('south') && b.removed?.includes('north'));
  m.roomSeen({ name: 'North road', desc: 'A road.', exits: ['south'] }, 'look');
  m.noteCommand('look');
  // walk it anyway: it's real
  m.roomSeen({ name: 'North road', desc: 'A road.', exits: ['south'] });
  m.roomSeen({ name: 'South road', desc: 'Another road.', exits: ['north'] }, 'south');
  assert.equal(m.current!.id, b.id);
  assert.equal(a.exits.south, b.id);
  assert.equal(b.exits.north, a.id);
  assert.ok(!a.removed && !b.removed, 'no longer deleted');
  assert.ok(!a.hidden?.includes('south'), 'listed by the game: solid, not dotted');
  assert.ok(!b.hidden?.includes('north'));
});

test('arrange: a sub-map moved down a level stays down, straight below its door', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Lane', desc: 'A lane.', exits: ['east'] });
  m.roomSeen({ name: 'Yard', desc: 'A yard with a shed.', exits: ['west'] }, 'east');
  const yard = m.current!;
  m.roomSeen({ name: 'Shed', desc: 'A shed.', exits: ['out'] }, 'enter shed');
  const shed = (m.makeInterior([m.current!.id]) as { zone: { id: string } }).zone.id;
  const at = m.subTile(shed)!;
  assert.equal(at.z, yard.z);
  assert.ok(m.moveRooms([], 0, 0, -1, [shed]));
  m.arrange(yard.id);
  const now = m.subTile(shed)!;
  assert.deepEqual([now.x, now.y, now.z], [yard.x, yard.y, yard.z - 1], 'straight below the door, on the level it was put on');
  assert.equal(m.exitTowardTile(yard, 'down'), 'enter shed', 'typing d at the door goes in');
  // and up a level: straight above
  assert.ok(m.moveRooms([], 0, 0, 2, [shed]));
  m.arrange(yard.id);
  const up = m.subTile(shed)!;
  assert.deepEqual([up.x, up.y, up.z], [yard.x, yard.y, yard.z + 1]);
  assert.equal(m.exitTowardTile(yard, 'up'), 'enter shed');
});

test('arrange: a locked block keeps its own layout, moved only as a whole', () => {
  const { m } = mk();
  // a row of four rooms going east
  m.roomSeen({ name: 'A', desc: 'Room a.', exits: ['east'] });
  const a = m.current!;
  m.roomSeen({ name: 'B', desc: 'Room b.', exits: ['west', 'east'] }, 'east');
  const b = m.current!;
  m.roomSeen({ name: 'C', desc: 'Room c.', exits: ['west', 'east'] }, 'east');
  const c = m.current!;
  m.roomSeen({ name: 'D', desc: 'Room d.', exits: ['west'] }, 'east');
  const d = m.current!;
  // hand-tidied: C and D put somewhere their exits don't say (Arrange would pull them back in line)
  assert.ok(m.moveRooms([d.id], -1, 2)); // D now sits two squares below C, not east of it
  const rel = (x: typeof c) => [x.x - c.x, x.y - c.y, x.z - c.z];
  const before = rel(d);
  m.lockRooms([c.id, d.id]);
  m.arrange(a.id);
  assert.deepEqual(rel(d), before, 'C and D keep their layout');
  assert.deepEqual([b.x - a.x, b.y - a.y], [1, 0], 'the rest is still arranged');
  // unlocked: Arrange lines them up again
  m.unlockRooms([c.id]);
  assert.equal(d.lock, undefined);
  m.arrange(a.id);
  assert.deepEqual([c.x - b.x, c.y - b.y, d.x - c.x, d.y - c.y], [1, 0, 1, 0]);
});

test('arrange: a big map already laid out well is only tidied, never swung round (locked blocks or not)', () => {
  const { m } = mk();
  // a 6x6 grid walked row by row (every room links east and south), laid out right as it was walked
  const ids: string[][] = [];
  for (let y = 0; y < 6; y++) {
    ids.push([]);
    for (let x = 0; x < 6; x++) {
      const exits = [x < 5 && 'east', x > 0 && 'west', y < 5 && 'south', y > 0 && 'north'].filter(Boolean) as string[];
      m.roomSeen({ name: `r${x}${y}`, desc: `Room ${x} ${y}.`, exits }, null);
      const r = m.current!;
      r.x = x * 2; r.y = y * 2; // (spread out by hand: long links, but every one the right way)
      ids[y].push(r.id);
    }
  }
  for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
    if (x < 5) m.link(ids[y][x], 'east', ids[y][x + 1]);
    if (y < 5) m.link(ids[y][x], 'south', ids[y + 1][x]);
  }
  m.lockRooms([ids[0][0], ids[0][1]]);
  const R = m.data.rooms;
  m.arrange(ids[3][3]);
  for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
    const r = R[ids[y][x]];
    if (x < 5) assert.ok(R[ids[y][x + 1]].x > r.x && R[ids[y][x + 1]].y === r.y, `east of r${x}${y} still east`);
    if (y < 5) assert.ok(R[ids[y + 1][x]].y > r.y && R[ids[y + 1][x]].x === r.x, `south of r${x}${y} still south`);
  }
});

test('arrange: never moves a room to another level', () => {
  const { m } = mk();
  m.roomSeen({ name: 'A', desc: 'Room a.', exits: ['east'] });
  const a = m.current!;
  m.roomSeen({ name: 'B', desc: 'Room b.', exits: ['west', 'east', 'up'] }, 'east');
  const b = m.current!;
  m.roomSeen({ name: 'C', desc: 'Room c.', exits: ['west'] }, 'east');
  const c = m.current!;
  m.roomSeen({ name: 'B', desc: 'Room b.', exits: ['west', 'east', 'up'] }, 'west');
  m.roomSeen({ name: 'Loft', desc: 'A loft.', exits: ['down'] }, 'up');
  const loft = m.current!;
  // put C a level down and the loft two levels up, by hand
  assert.ok(m.moveRooms([c.id], 0, 0, -1));
  assert.ok(m.moveRooms([loft.id], 0, 0, 1));
  const levels = () => [a.z, b.z, c.z, loft.z];
  const before = levels();
  m.arrange(a.id);
  assert.deepEqual(levels(), before, 'every room keeps its level');
  assert.deepEqual([c.x - b.x, c.y - b.y], [1, 0], 'C is still east of B, on its own level');
  assert.deepEqual([loft.x - b.x, loft.y - b.y], [0, 0], 'the loft is still right above B');
});

test('a stretch reached only from another level (a valley slid down into) folds into a tile beside its door, on the door\'s level', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Road', desc: 'A winding road above a valley.', exits: ['west'] });
  const road = m.current!;
  m.roomSeen({ name: 'Valley west', desc: 'A dry prairie.', exits: ['east'] }, 'slide down ridge');
  const a = m.current!;
  m.roomSeen({ name: 'Valley east', desc: 'More prairie.', exits: ['west'] }, 'east');
  const b = m.current!;
  assert.notEqual(a.z, road.z, 'the valley lies a level down');
  const r = m.makeInterior([a.id, b.id], 'Hidden valley');
  assert.ok(!('problem' in r));
  if ('problem' in r) return;
  const at = m.subTile(r.zone.id)!;
  assert.equal(at.z, road.z, 'the tile is on the road\'s level, where the player looks');
  assert.ok(Math.max(Math.abs(at.x - road.x), Math.abs(at.y - road.y)) <= 1, 'right beside the road room');
});

test('areas: named parts of a zone, a room in one at most, kept to its zone', async () => {
  const { Mapper, emptyMap } = await import('../src/renderer/mapper');
  const d = emptyMap();
  d.zones = { z1: { id: 'z1', name: 'Eriador', kind: 'land' }, z2: { id: 'z2', name: 'Ship', kind: 'ship' } } as any;
  for (const [id, zone] of [['1', 'z1'], ['2', 'z1'], ['3', 'z1'], ['4', 'z2']]) d.rooms[id] = { id, name: id, desc: '', exits: {}, x: 0, y: 0, z: 0, zone, visits: 1, sig: id } as any;
  const m = new Mapper(d, DEFAULT_SETTINGS.mapper);
  const camp = m.createArea('z1', 'Orc camp');
  assert.equal(m.createArea('z1', 'orc camp').id, camp.id, 'same name, same area');
  assert.equal(m.assignArea(['1', '2'], camp.id), 2);
  assert.throws(() => m.assignArea(['4'], camp.id), /not in the zone/);
  const road = m.createArea('z1', 'Orc road');
  m.assignArea(['2'], road.id);
  assert.deepEqual(m.areaRooms(camp.id).map(r => r.id), ['1']);
  m.data.rooms['1'].zone = 'z2'; // (moved to another zone: the area follows its rooms)
  m.repairAreas();
  assert.equal(m.area(camp.id)!.zone, 'z2');
  m.deleteArea(road.id);
  assert.equal(m.data.rooms['2'].areaId, undefined);
});

test('areas: a building entered from a room of an area is part of it', async () => {
  const { Mapper, emptyMap } = await import('../src/renderer/mapper');
  const d = emptyMap();
  d.zones = { z1: { id: 'z1', name: 'Sparkle', kind: 'land' }, z2: { id: 'z2', name: 'bank', kind: 'interior', parent: 'z1' }, z3: { id: 'z3', name: 'vault', kind: 'interior', parent: 'z2' } } as any;
  const room = (id: string, zone: string, exits: Record<string, string>) => ({ id, name: id, desc: '', exits, x: 0, y: 0, z: 0, zone, visits: 1, sig: id }) as any;
  d.rooms = { s: room('s', 'z1', { enter: 'b' }), b: room('b', 'z2', { out: 's', down: 'v' }), v: room('v', 'z3', { up: 'b' }) };
  const m = new Mapper(d, DEFAULT_SETTINGS.mapper);
  const a = m.createArea('z1', 'Sparkle');
  m.assignArea(['s'], a.id);
  assert.equal(m.areaOf(m.data.rooms['b'])?.name, 'Sparkle');
  assert.equal(m.areaOf(m.data.rooms['v'])?.name, 'Sparkle', 'a sub-map inside a building takes its area too');
  assert.deepEqual(m.areaSubmaps(a.id).map(z => z.name).sort(), ['bank', 'vault']);
});

test('areas: rooms the player places by hand stay as the player set them', async () => {
  const { Mapper, emptyMap } = await import('../src/renderer/mapper');
  const d = emptyMap();
  d.zones = { z1: { id: 'z1', name: 'Sparkle', kind: 'land' } } as any;
  for (const id of ['1', '2']) d.rooms[id] = { id, name: id, desc: '', exits: {}, x: 0, y: 0, z: 0, zone: 'z1', visits: 1, sig: id } as any;
  const m = new Mapper(d, DEFAULT_SETTINGS.mapper);
  const town = m.createArea('z1', 'Sparkle'), road = m.createArea('z1', 'Road');
  m.assignArea(['1'], town.id);            // the player
  m.leaveOutOfAreas(['2']);                // the player
  assert.equal(m.assignArea(['1', '2'], road.id, 'claude'), 0, 'Claude moves neither');
  assert.equal(m.leaveOutOfAreas(['1'], 'claude'), 0);
  assert.equal(m.data.rooms['1'].areaId, town.id);
  assert.equal(m.data.rooms['2'].areaId, undefined);
});

test('stretches: the rooms between areas, split where the player cuts them', async () => {
  const { Mapper, emptyMap } = await import('../src/renderer/mapper');
  const d = emptyMap();
  d.zones = { z1: { id: 'z1', name: 'Eriador', kind: 'land' } } as any;
  const room = (id: string, exits: Record<string, string>) => ({ id, name: 'Road', desc: 'x', exits, x: 0, y: 0, z: 0, zone: 'z1', visits: 1, sig: id }) as any;
  d.rooms = { t: room('t', { e: 'a' }), a: room('a', { w: 't', e: 'b' }), b: room('b', { w: 'a', e: 'c' }), c: room('c', { w: 'b', e: 'v' }), v: room('v', { w: 'c' }) };
  const m = new Mapper(d, DEFAULT_SETTINGS.mapper);
  const town = m.createArea('z1', 'Bree'), camp = m.createArea('z1', 'Orc camp');
  m.assignArea(['t'], town.id); m.assignArea(['v'], camp.id);
  const st = m.stretchOf('a')!;
  assert.deepEqual([...st.rooms].sort(), ['a', 'b', 'c']);
  assert.match(m.stretchName(st), /between (Bree and Orc camp|Orc camp and Bree)/);
  m.setStretchCut('b', 'e');
  assert.deepEqual([...m.stretchOf('a')!.rooms].sort(), ['a', 'b']);
  assert.deepEqual(m.stretchOf('c')!.rooms, ['c']);
  m.setStretchCut('b', null);
  assert.equal(m.stretchOf('c')!.rooms.length, 3);
});

test('portal: a command that isn\'t a move, then Scar is elsewhere seconds later (Cadu\'s statues: "move me")', () => {
  const { m, notices } = mk() as ReturnType<typeof mk> & { notices?: string[] };
  void notices;
  m.gmcpRoomInfo({ id: 'sq1', short: 'Town square', long: 'The square.', exits: ['north', 'south'] });
  m.noteCommand('north');
  m.gmcpRoomInfo({ id: 'sq2', short: 'Town square', long: 'Three statues.', exits: ['south'] });
  m.feedLine('> ', true);
  const square = m.current!;
  // the spell: its reply ends at once, the arrival comes a few seconds later, in a room GMCP sends blank
  m.noteCommand('move me');
  m.feedLine('As you call upon the statues, one of them comes alive and casts a mighty spell of transportation on you.');
  m.feedLine('> ', true);
  m.gmcpRoomInfo({ id: 'TDK1O0', doors: [], exits: [], short: '', long: '\n' });
  const castle = m.current!;
  assert.equal(castle.id, 'gTDK1O0');
  assert.equal(m.data.rooms[square.id].exits['move me'], 'gTDK1O0', 'the command is kept as the way there');
  assert.ok(m.data.rooms[square.id].hidden?.includes('move me'), 'kept although the game never lists it');
  assert.ok(castle.x < Math.min(square.x, 0) && castle.y < square.y, 'off to the northwest, out of the way');
  // looking: the text fills in the blank room
  m.noteCommand('l');
  m.feedLine('You find yourself standing inside a small room in a rather large stone building. The walls are shimmering in a faint blue color.');
  m.feedLine('There are two obvious exits: north and west.');
  m.feedLine('> ', true);
  assert.match(m.current!.desc, /small room in a rather large stone building/);
  assert.deepEqual(Object.keys(m.current!.exits).sort(), ['north', 'west']);
  m.data.currentId = square.id;
  assert.deepEqual(m.pathTo(castle.id), ['move me'], 'routes take it');
});

test('portal: not when fleeing or following after a fight, nor after walking on', () => {
  const { m } = mk();
  m.gmcpRoomInfo({ id: 'a', short: 'A', long: 'a.', exits: ['north'] });
  m.noteCommand('kill orc');
  m.feedLine('> ', true);
  m.gmcpRoomInfo({ id: 'b', short: 'B', long: 'b.', exits: ['south'] });
  assert.equal(m.data.rooms.ga.exits['kill orc'], undefined);
  m.noteCommand('pull lever');
  m.feedLine('> ', true);
  m.noteCommand('south');
  m.gmcpRoomInfo({ id: 'a', short: 'A', long: 'a.', exits: ['north'] });
  m.feedLine('> ', true);
  m.gmcpRoomInfo({ id: 'c', short: 'C', long: 'c.', exits: [] });
  assert.equal(m.data.rooms.gb.exits['pull lever'], undefined);
  assert.equal(m.data.rooms.ga.exits['pull lever'], undefined);
});

test('portal: an action whose own reply shows another room ("slide down pole") is kept as the way there', () => {
  const { m } = mk();
  m.gmcpRoomInfo({ id: 'n1', short: 'North of town', long: 'A field.', exits: ['south'] });
  m.gmcpRoomInfo({ id: 'c1', short: '', long: '', exits: [] });
  m.noteCommand('slide down pole');
  m.gmcpRoomInfo({ id: 'n1', short: 'North of town', long: 'A field.', exits: ['south'] });
  m.feedLine('> ', true);
  assert.equal(m.current!.id, 'gn1');
  assert.equal(m.data.rooms.gc1.exits['slide down pole'], 'gn1');
});

test('portal: marked as one (drawn as a portal at both ends, not a line)', () => {
  const { m } = mk();
  m.gmcpRoomInfo({ id: 'a', short: 'A', long: 'a.', exits: [] });
  m.noteCommand('move me');
  m.feedLine('> ', true);
  m.gmcpRoomInfo({ id: 'b', short: 'B', long: 'b.', exits: [] });
  assert.deepEqual(m.data.rooms.ga.portals, ['move me']);
  m.gmcpRoomInfo({ id: 'c', short: 'C', long: 'c.', exits: [] });
  assert.ok(m.addPortal('gc', 'step into mirror', 'ga'));
  assert.deepEqual(m.data.rooms.gc.portals, ['step into mirror']);
});

test('portal: not an action that puts him in the very next room ("open door" into a cottage): a way, drawn as a line', () => {
  const { m } = mk();
  m.gmcpRoomInfo({ id: 'p', short: 'Before a quaint stone cottage', long: 'You stand outside a cottage.', exits: ['northeast'] });
  m.noteCommand('open door');
  m.gmcpRoomInfo({ id: 'in', short: 'A small cosy room inside the cottage', long: 'A cosy room.', exits: ['out'] });
  m.feedLine('> ', true);
  const p = m.data.rooms.gp, inside = m.data.rooms.gin;
  assert.equal(p.exits['open door'], 'gin');
  assert.ok(m.nextTo(p, inside), `placed beside it: ${p.x},${p.y} / ${inside.x},${inside.y}`);
  assert.equal(p.portals, undefined);
  // (one already marked by hand, or by the older rule: made an ordinary way again)
  assert.ok(m.addPortal('gp', 'open door', 'gin'));
  assert.ok(m.unmarkPortal('gp', 'open door'));
  assert.equal(p.portals, undefined);
  assert.equal(p.exits['open door'], 'gin');
});

test('an up/down command that lands somewhere else (Cadu\'s castle pole): moved beside the map once it joins it, and a portal', () => {
  const { m } = mk();
  // the town: an alley, and the castle's pole room off to the west (on the same level)
  m.gmcpRoomInfo({ id: 'alley', short: 'Small alley', long: 'An alley.', exits: ['northwest', 'south'] });
  m.gmcpRoomInfo({ id: 'pole', short: 'Castle', long: 'A sliding pole.', exits: ['west'] });
  m.data.rooms.gpole.x = -6; m.data.rooms.gpole.y = -4; m.data.rooms.gpole.z = 0;
  const alley = m.data.rooms.galley;
  m.data.currentId = 'gpole';
  m.noteCommand('slide down');
  m.gmcpRoomInfo({ id: 'stable', short: 'The stable', long: 'An old stable.', exits: ['out'] });
  m.feedLine('> ', true);
  assert.equal(m.current!.z, -1, 'a level down, for now');
  m.noteCommand('out');
  m.gmcpRoomInfo({ id: 'yard', short: 'The castle yard', long: 'A yard.', exits: ['southeast', 'in'] });
  m.feedLine('> ', true);
  m.noteCommand('southeast');
  m.gmcpRoomInfo({ id: 'alley', short: 'Small alley', long: 'An alley.', exits: ['northwest', 'south'] });
  m.feedLine('> ', true);
  const yard = m.data.rooms.gyard, stable = m.data.rooms.gstable;
  assert.deepEqual([yard.x, yard.y, yard.z], [alley.x - 1, alley.y - 1, alley.z], 'the yard beside the alley, on its level');
  assert.equal(stable.z, alley.z, 'the stable came up with it');
  assert.deepEqual(m.data.rooms.gpole.portals, ['slide down']);
});

test('a real way down ("climb down" a ladder) stays a level down', () => {
  const { m } = mk();
  m.gmcpRoomInfo({ id: 'top', short: 'Top', long: 'A ladder.', exits: ['north'] });
  m.noteCommand('climb down');
  m.gmcpRoomInfo({ id: 'cellar', short: 'Cellar', long: 'A cellar.', exits: ['east'] });
  m.feedLine('> ', true);
  m.noteCommand('east');
  m.gmcpRoomInfo({ id: 'cellar2', short: 'Cellar 2', long: 'More cellar.', exits: ['west'] });
  m.feedLine('> ', true);
  assert.equal(m.data.rooms.gcellar.z, -1);
  assert.equal(m.data.rooms.gtop.portals, undefined);
});

test('a spell\'s blank in-between room: the text after it finds the room already mapped, and next time it goes straight there', () => {
  const { m } = mk();
  m.gmcpRoomInfo({ id: 'floor', short: 'First floor of the Castle', long: 'You are standing in a damp room with stone walls. To the northeast is the entrance.', exits: ['northeast', 'south'] });
  m.gmcpRoomInfo({ id: 'sq', short: 'Town square', long: 'Three statues stand here.', exits: ['north'] });
  m.noteCommand('move me');
  m.feedLine('As you call upon the statues, one of them comes alive.');
  m.feedLine('> ', true);
  m.gmcpRoomInfo({ id: 'TDK1O0', exits: [], short: '', long: '\n' });
  assert.equal(m.current!.id, 'gTDK1O0');
  assert.equal(m.current!.desc, '', 'not filled with the square\'s text');
  m.noteCommand('l');
  m.feedLine('You are standing in a damp room with stone walls. To the northeast is the entrance.');
  m.feedLine('There are two obvious exits: northeast and south.');
  m.feedLine('> ', true);
  assert.equal(m.current!.id, 'gfloor', 'he is in the castle room already on the map');
  assert.equal(m.data.rooms.gTDK1O0, undefined, 'the in-between room is gone');
  assert.equal(m.data.rooms.gsq.exits['move me'], 'gfloor');
  // next time: straight there
  m.data.currentId = 'gsq';
  m.noteCommand('move me');
  m.feedLine('> ', true);
  m.gmcpRoomInfo({ id: 'TDK1O0', exits: [], short: '', long: '\n' });
  assert.equal(m.current!.id, 'gfloor');
  assert.equal(m.data.rooms.gTDK1O0, undefined);
});

test('a portal that led somewhere before, landing in a blank room never seen: it went there again', () => {
  const { m } = mk();
  m.gmcpRoomInfo({ id: 'floor', short: 'First floor', long: 'A damp room.', exits: ['south'] });
  m.gmcpRoomInfo({ id: 'sq', short: 'Town square', long: 'Statues.', exits: ['north'] });
  assert.ok(m.addPortal('gsq', 'move me', 'gfloor'));
  m.noteCommand('move me');
  m.feedLine('> ', true);
  m.gmcpRoomInfo({ id: 'XYZ', exits: [], short: '', long: '' });
  assert.equal(m.current!.id, 'gfloor');
  assert.equal(m.data.rooms.gXYZ, undefined);
  assert.equal(m.data.rooms.gsq.exits['move me'], 'gfloor');
});

test('a reply matched to the wrong command (a prompt lost) is set right by the exits, not mapped as a new way', () => {
  const { m } = mk();
  const R = (id: number, exits: string[]) => m.gmcpRoomInfo({ id: String(id), short: `Main Street ${id}`, long: `Main Street, part ${id}.`, exits });
  R(1, ['north', 'east', 'southwest']);
  m.noteCommand('southwest'); R(2, ['northeast', 'southeast', 'southwest']); m.feedLine('> ', true);
  m.noteCommand('northeast'); R(1, ['north', 'east', 'southwest']); m.feedLine('> ', true);
  // the game answered a stray command with no prompt of its own: "s" still waits when "n" is sent
  m.noteCommand('ne'); m.noteCommand('n');
  R(3, ['north', 'south', 'west']); m.feedLine('> ', true); m.feedLine('> ', true);
  assert.equal(m.data.rooms.g1.exits.north, 'g3', 'the step was north');
  assert.equal(m.data.rooms.g1.exits.northeast, undefined, 'no made-up northeast');
  assert.equal(m.data.rooms.g1.hidden, undefined);
  // back down, wrongly put down to "ne" with nothing else waiting: the known way (south of 3 leads to 1) explains it
  m.noteCommand('s'); R(1, ['north', 'east', 'southwest']); m.feedLine('> ', true);
  m.noteCommand('north'); R(3, ['north', 'south', 'west']); m.feedLine('> ', true);
  m.noteCommand('northeast'); m.feedLine('> ', true); // ("What?" with its prompt: no move)
  m.noteCommand('northeast'); R(1, ['north', 'east', 'southwest']); m.feedLine('> ', true);
  assert.equal(m.data.rooms.g3.exits.northeast, 'g1', 'an unlisted way whose room lists no way back, but nothing known leads there either: kept as hidden');
});

// ---- Arrange, rule 1: never two things on one square, the rest of the map included
const noStacking = (m: Mapper) => {
  const keys = Object.values(m.data.rooms).map(r => `${r.zone}|${r.x},${r.y},${r.z}`);
  for (const z of Object.values(m.data.zones ?? {})) if (z.kind === 'interior' && z.at) keys.push(`${z.parent}|${z.at.x},${z.at.y},${z.at.z}`);
  assert.equal(keys.length - new Set(keys).size, 0, 'nothing shares a square');
};

test('arrange: makes way for a room it isn\'t arranging, instead of landing on it', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Road one', desc: 'Road 1.', exits: ['east'] });
  const a = m.current!;
  m.roomSeen({ name: 'Road two', desc: 'Road 2.', exits: ['west', 'east'] }, 'east');
  const b = m.current!;
  m.roomSeen({ name: 'Road three', desc: 'Road 3.', exits: ['west'] }, 'east');
  const c = m.current!;
  assert.ok(m.moveRooms([c.id], 5, 0)); // a stretched link: Arrange pulls Road three in
  // a room of the same map, not linked to the road, on the square Road three would want
  const lone = { ...a, id: 'lone', name: 'Lonely field', exits: {}, x: b.x + 1, y: b.y, z: b.z, sig: 'lone', visits: 1 };
  m.data.rooms.lone = lone;
  m.arrange(a.id);
  assert.deepEqual([lone.x, lone.y], [b.x + 1, b.y], 'the room not being arranged stays put');
  assert.deepEqual([a.x, a.y, b.x - a.x, b.y - a.y], [0, 0, 1, 0], 'the anchor stays, its neighbour lines up');
  assert.ok(c.x > b.x, 'Road three still lies east of Road two');
  noStacking(m);
});

test('arrange: a locked block that would land on another room moves aside whole', () => {
  const { m } = mk();
  m.roomSeen({ name: 'A', desc: 'Room a.', exits: ['east'] });
  const a = m.current!;
  m.roomSeen({ name: 'B', desc: 'Room b.', exits: ['west', 'east'] }, 'east');
  const b = m.current!;
  m.roomSeen({ name: 'C', desc: 'Room c.', exits: ['west', 'east'] }, 'east');
  const c = m.current!;
  m.roomSeen({ name: 'D', desc: 'Room d.', exits: ['west'] }, 'east');
  const d = m.current!;
  assert.ok(m.moveRooms([c.id, d.id], 4, 0));
  m.lockRooms([c.id, d.id]);
  const shape = () => [d.x - c.x, d.y - c.y];
  const before = shape();
  m.data.rooms.lone = { ...a, id: 'lone', name: 'In the way', exits: {}, x: b.x + 1, y: b.y, z: b.z, sig: 'lone', visits: 1 };
  m.arrange(a.id);
  assert.deepEqual(shape(), before, 'the block keeps its shape');
  noStacking(m);
});

test('arrange: never puts a room on a sub-map tile that isn\'t part of it', () => {
  const { m } = mk();
  m.roomSeen({ name: 'A', desc: 'Room a.', exits: ['east'] });
  const a = m.current!;
  m.roomSeen({ name: 'B', desc: 'Room b.', exits: ['west'] }, 'east');
  const b = m.current!;
  assert.ok(m.moveRooms([b.id], 3, 0));
  // a sub-map of this map, its door elsewhere (not linked to A and B), its tile right where B belongs
  m.data.zones ??= {};
  m.data.zones.zt = { id: 'zt', name: 'Hut', kind: 'interior', parent: a.zone, at: { x: a.x + 1, y: a.y, z: a.z } } as never;
  m.arrange(a.id);
  assert.deepEqual(m.data.zones.zt.at, { x: a.x + 1, y: a.y, z: a.z }, 'the tile stays');
  noStacking(m);
});

// ---- Arrange's compaction: long roads pulled together where nothing needs the gap
type P = [number, number, number];
const ladder = () => {
  // two parallel roads going north, both stretched over six rows, joined east-west at both ends
  const pos = new Map<string, P>([['a1', [0, 0, 0]], ['a2', [0, -6, 0]], ['b1', [1, 0, 0]], ['b2', [1, -6, 0]], ['a3', [0, -7, 0]]]);
  const adj = new Map<string, { id: string; v: P | null }[]>();
  const link = (a: string, b: string, v: P) => { for (const [x, y, w] of [[a, b, v], [b, a, v.map(c => -c) as P]] as const) { if (!adj.has(x)) adj.set(x, []); adj.get(x)!.push({ id: y, v: w }); } };
  link('a1', 'a2', [0, -1, 0]); link('b1', 'b2', [0, -1, 0]); link('a1', 'b1', [1, 0, 0]); link('a2', 'b2', [1, 0, 0]); link('a2', 'a3', [0, -1, 0]);
  return { pos, adj };
};

test('compaction: parallel roads stretched over rows used elsewhere close up together, the anchor staying', () => {
  const { pos, adj } = ladder();
  compact(pos, adj, 1, 'a1', [[5, -3, 0]], () => undefined); // something else on the map in those rows
  assert.deepEqual([pos.get('a1'), pos.get('a2'), pos.get('b2'), pos.get('a3')], [[0, 0, 0], [0, -1, 0], [1, -1, 0], [0, -2, 0]]);
});

test('compaction: never slides a room past or onto anything else in its column', () => {
  const { pos, adj } = ladder();
  compact(pos, adj, 1, 'a1', [[1, -3, 0]], () => undefined); // a room not being arranged, in road b's column
  assert.deepEqual([pos.get('a2'), pos.get('b2')], [[0, -4, 0], [1, -4, 0]], 'it stops just past it, both roads level');
});

test('compaction: a link already pointing the wrong way, or one that would turn round, is left alone', () => {
  const { pos, adj } = ladder();
  pos.set('b2', [1, 2, 0]); // b's "north" road drawn going south
  compact(pos, adj, 1, 'a1', [], () => undefined);
  for (const [, p] of pos) assert.ok(Number.isInteger(p[1]));
  assert.ok(pos.get('a2')![1] < 0 && pos.get('a3')![1] < pos.get('a2')![1], 'north stays north');
});

test('herb searches: a spot, its finds counted, and "nothing special" never undoes a find', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  m.data.rooms.r1 = { id: 'r1', name: 'Meadow', desc: '', exits: {}, x: 0, y: 0, z: 0 } as any;
  m.herbSearched('r1', false);
  assert.equal(m.data.rooms.r1.herbs?.spot, 'none');
  m.herbSearched('r1', true, 'frosty red berry');
  m.herbSearched('r1', true, 'frosty red berry');
  m.herbSearched('r1', false);
  assert.equal(m.data.rooms.r1.herbs?.spot, 'spot');
  assert.equal(m.data.rooms.r1.herbs?.found?.['frosty red berry'].n, 2);
});

test('herb spots: amber after a find, red once searched out, green again after the wait; a quick reset shortens it', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  m.data.rooms.r1 = { id: 'r1', name: 'Moor', desc: '', exits: {}, x: 0, y: 0, z: 0 } as any;
  const t = Date.parse('2026-12-19T10:00:00Z'), r = () => m.data.rooms.r1;
  m.herbSearched('r1', true, 'frosty red berry', t);
  assert.equal(m.herbState(r(), t + 1000).state, 'picked');
  m.herbSearched('r1', true, undefined, t + 2000);
  assert.equal(m.herbState(r(), t + 3000).state, 'spent');
  assert.equal(m.herbState(r(), t + 3 * 3600_000 + 3000).state, 'fresh');
  // two finds and a miss (count 5), then a find 40 minutes on: it reset by then
  m.herbSearched('r1', true, 'orange berry', t + 10_000);
  m.herbSearched('r1', true, undefined, t + 11_000);
  m.herbImpossible = c => c >= 4; // (as the app says for a low herbalism)
  m.herbSearched('r1', true, 'orange berry', t + 11_000 + 40 * 60_000);
  assert.equal(m.herbWait(), 40 * 60_000);
});

test('herb reset wait: a lucky late find teaches nothing; never under the soonest a room resets (std/object.c)', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  m.data.rooms.r1 = { id: 'r1', name: 'Path', desc: '', exits: {}, x: 0, y: 0, z: 0 } as any;
  const t = Date.parse('2026-12-22T21:47:00Z');
  // two finds, then a third 15 s on (what taught a 15 s wait): his odds weren't nil, so it's luck, not a reset
  m.herbImpossible = () => false;
  m.herbSearched('r1', true, 'yellow fruit', t);
  m.herbSearched('r1', true, 'yellow fruit', t + 10_000);
  m.herbSearched('r1', true, 'yellow fruit', t + 25_000);
  assert.equal(m.herbWait(), 3 * 3600_000);
  assert.equal(m.data.rooms.r1.herbs?.count, 6, 'the count goes on');
  // even where his odds were nil: not under 22.5 min
  m.herbImpossible = () => true;
  m.herbSearched('r1', true, 'yellow fruit', t + 40_000);
  assert.equal(m.herbWait(), 3 * 3600_000);
  // and a wait learnt wrongly before is ignored
  m.data.herbResetSeen = 14_859;
  assert.equal(m.herbWait(), 3 * 3600_000);
  assert.equal(m.herbState(m.data.rooms.r1, t + 60_000).state, 'spent');
});

test('a flee: the arrival put down to a step he had queued is set right, linked only by the way it can have been', () => {
  const { m } = mk();
  let fight = false;
  m.inFight = () => fight;
  m.gmcpRoomInfo({ num: 1, name: 'Foothills A', long: 'A.', exits: ['west', 'east', 'south'], x: 44, y: 1 });
  fight = true;
  // he queues "s" mid-fight (refused: "You are too busy"), then panics and runs east
  m.noteCommand('s');
  m.gmcpRoomInfo({ num: 2, name: 'Foothills E', long: 'E.', exits: ['west', 'north'], x: 48, y: 1 }); // (east, by Genesis's grid; "north" back would fit south too)
  const r1 = m.data.rooms['g1'];
  assert.equal(r1.exits.south, 'g2'); // (taken for the step, as before)
  const d = m.fled();
  assert.equal(d, 'east');
  assert.equal(m.data.rooms['g1'].exits.south, null);
  assert.equal(m.data.rooms['g1'].exits.east, 'g2');
  assert.equal(m.current?.id, 'g2');
  const a = m.data.rooms['g1'], e = m.data.rooms['g2'];
  assert.deepEqual([e.x - a.x, e.y - a.y], [1, 0]);
});

test('a flee with no grid: linked only when one unlinked exit fits; else not linked', () => {
  const { m } = mk();
  let fight = false;
  m.inFight = () => fight;
  m.gmcpRoomInfo({ num: 1, name: 'A', long: 'A.', exits: ['east', 'south'] });
  fight = true;
  m.noteCommand('s');
  m.gmcpRoomInfo({ num: 2, name: 'E', long: 'E.', exits: ['west'] });
  assert.equal(m.fled(), 'east');
  assert.equal(m.data.rooms['g1'].exits.east, 'g2');
  assert.equal(m.data.rooms['g1'].exits.south, null);
  m.gmcpRoomInfo({ num: 3, name: 'F', long: 'F.', exits: ['east', 'west', 'north', 'south'] });
  assert.equal(m.fled(), null);
  assert.ok(!Object.values(m.data.rooms['g2'].exits).includes('g3'));
});

test('fixGridLinks: a link the game\'s grid and the room back say goes another way is unlinked; a cross-area one is left', () => {
  const { m } = mk();
  const d = (m as unknown as { data: { rooms: Record<string, unknown> } }).data;
  d.rooms = {
    a: { id: 'a', name: 'Corner', desc: '', exits: { north: 'b', northwest: 'b' }, x: 0, y: 0, z: 0, gxy: [20, 21], visits: 1 },
    b: { id: 'b', name: 'Westend', desc: '', exits: { southeast: 'a' }, x: -1, y: -1, z: 0, gxy: [16, 19], visits: 1 },
    // (two areas' grids side by side: no back link the grid's way, so not judged)
    c: { id: 'c', name: 'Road', desc: '', exits: { east: 'e' }, x: 0, y: 5, z: 0, gxy: [30, 3], visits: 1 },
    e: { id: 'e', name: 'Plain', desc: '', exits: { west: 'c' }, x: 1, y: 5, z: 0, gxy: [2, 3], visits: 1 },
  };
  assert.equal(m.fixGridLinks(), 1);
  const r = d.rooms as Record<string, { exits: Record<string, string | null> }>;
  assert.equal(r.a.exits.north, null);
  assert.equal(r.a.exits.northwest, 'b');
  assert.equal(r.c.exits.east, 'e');
});

test('a room walked into goes in its map section\'s area (GMCP room.map), over the player\'s own; a banner names it', () => {
  const { m } = mk();
  const walk = (num: number, name: string, exits: Record<string, number>, x: number, dir?: string) => {
    if (dir) m.noteCommand(dir);
    m.gmcpRoomInfo({ num, short: name, long: `The ${name}.`, exits, x, y: 0 });
  };
  const plainArt = '\n  o-o-o\n';
  m.gmcpRoomMap({ map: plainArt });
  walk(1, 'Square', { east: 2 }, 0);
  walk(2, 'Street', { west: 1, east: 3 }, 1, 'e');
  const town = m.current!.areaId!;
  assert.ok(town, 'an area for the section');
  assert.equal(m.data.rooms.g1.areaId, town);
  // the player renames it and puts a room of it in another area of their own: the section's area wins on walking in
  m.renameArea(town, 'My town');
  const mine = m.createArea(m.current!.zone!, 'Elsewhere');
  m.assignArea(['g1'], mine.id, 'player');
  walk(1, 'Square', { east: 2 }, 0, 'w');
  assert.equal(m.data.rooms.g1.areaId, town, 'back in the section\'s area');
  assert.ok(!m.data.rooms.g1.areaByPlayer);
  assert.equal(m.area(town)!.name, 'My town', 'no banner: the name is kept');
  // a map with a banner: its own area, named by it
  m.gmcpRoomMap({ map: '\n   -= PLAINS OF ABANASINIA =-\n  o-o\n' });
  walk(3, 'Plain', { west: 2 }, 5, 'e');
  walk(3, 'Plain', { west: 2 }, 5); // (already there)
  walk(3, 'Plain', { west: 2 }, 5);
  assert.equal(m.area(m.current!.areaId)!.name, 'Plains of Abanasinia');
  assert.notEqual(m.current!.areaId, town);
});

test('typed ahead: a slow reply is waited for while more commands queue behind it, so every step is filed under its own command', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { m } = mk();
  const R = (num: number, exits: Record<string, number>) => m.gmcpRoomInfo({ num, name: `R${num}`, exits });
  // (rooms open every way: a step filed a command late looks as plausible as the right one)
  R(1, { north: 2, east: 5 }); m.feedLine('> ', true);
  // three steps sent at once: north, east, east
  m.noteCommand('north'); m.noteCommand('east'); m.noteCommand('east');
  // the first answer is slow: 6 s with nothing (past the 4 s a lone command is given)
  t.mock.timers.tick(6000);
  R(2, { south: 1, east: 3, west: 6 }); m.feedLine('> ', true);
  R(3, { west: 2, east: 4, south: 7 }); m.feedLine('> ', true);
  R(4, { west: 3, south: 8 }); m.feedLine('> ', true);
  const rooms = m.data.rooms;
  assert.equal(rooms.g1.exits.north, 'g2');
  assert.equal(rooms.g2.exits.east, 'g3', 'the second step filed as east, not slid onto the first');
  assert.equal(rooms.g3.exits.east, 'g4');
  assert.ok(!rooms.g1.blocked?.north, 'the slow step not taken for a refusal');
  t.mock.timers.reset();
});

test('undo keeps only what each change altered, and goes back step by step to exactly the map before it', () => {
  const { m } = mk();
  const states: string[] = [];
  // (as JSON with keys in order: what's in the map, not the order its keys were put back in)
  const canon = (v: unknown): unknown => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon((v as Record<string, unknown>)[k])])) : Array.isArray(v) ? v.map(canon) : v;
  const json = () => JSON.stringify(canon(m.data));
  const keep = () => states.push(json());
  room(m, 'A', 'There are two obvious exits: north and east.');
  keep(); m.noteCommand('n'); room(m, 'B', 'There are two obvious exits: south and east.');
  keep(); m.noteCommand('e'); room(m, 'C', 'There are two obvious exits: west and south.');
  keep(); m.noteCommand('s'); room(m, 'D', 'There are two obvious exits: north and west.');
  keep(); m.noteCommand('w'); room(m, 'A', 'There are two obvious exits: north and east.');
  const undoBack = (m as unknown as { undoBack: { rooms: Map<string, unknown> }[] }).undoBack;
  assert.ok(undoBack.every(b => b.rooms.size <= 3), 'a step records the rooms it touched, not the whole map');
  // (each undo goes back one snapshot: a step may take more than one, so walk back until each earlier map turns up)
  for (const want of states.reverse()) {
    let ok = false;
    for (let i = 0; i < 4 && !ok; i++) { assert.ok(m.undo()); ok = json() === want; }
    assert.ok(ok, 'the map as it was');
  }
});

test('typed ahead: the dot goes where his steps lead at once, and the game catching up never moves it', () => {
  const { m } = mk();
  const seen: (string | null)[] = [];
  room(m, 'Square', 'There are two obvious exits: north and east.');
  const sq = m.current!.id;
  m.noteCommand('n'); room(m, 'Road', 'There are two obvious exits: south and north.');
  const road = m.current!.id;
  m.noteCommand('s'); room(m, 'Square', 'There are two obvious exits: north and east.');
  assert.equal(m.lead.ahead, false);
  assert.equal(m.stepRefusal('w'), null, 'caught up: any step goes, known or not');
  m.onLead = () => seen.push(m.lead.room);
  m.noteCommand('n');
  assert.equal(m.lead.room, road); assert.equal(m.current!.id, sq);
  assert.equal(m.stepRefusal('s'), null, 'back south from the road: known');
  assert.match(m.stepRefusal('n') ?? '', /no way north/);
  assert.equal(m.stepRefusal('look'), null, 'not a move');
  m.noteCommand('s'); m.noteCommand('n');
  room(m, 'Road', 'There are two obvious exits: south and north.');
  room(m, 'Square', 'There are two obvious exits: north and east.');
  assert.equal(m.lead.room, road, 'the game is a room behind; the dot stays');
  room(m, 'Road', 'There are two obvious exits: south and north.');
  assert.equal(m.lead.ahead, false);
  assert.deepEqual(seen.filter((x, i) => x !== seen[i - 1]), [road, sq, road], 'moved by the three steps, and by nothing else');
  // caught up, a step off the map: the dot waits for the game to say where it went
  m.noteCommand('n');
  assert.equal(m.lead.room, road);
  assert.match(m.stepRefusal('s') ?? '', /has to say/);
  room(m, 'Hill', 'There is one obvious exit: south.');
  assert.equal(m.lead.room, m.current!.id);
});

test('typed ahead: turned back at a step, the dot waits for the rest of the answers and goes back once', () => {
  const { m } = mk();
  const info = (id: string, exits: string[]) => { m.gmcpRoomInfo({ id, short: `Room ${id}`, long: `The description of ${id}.`, exits, doors: [] }); m.feedLine('> ', true); };
  info('A', ['north']); m.noteCommand('n'); info('B', ['south', 'north']); m.noteCommand('n'); info('C', ['south']);
  m.noteCommand('s'); info('B', ['south', 'north']); m.noteCommand('s'); info('A', ['north']);
  const seen: (string | null)[] = [m.lead.room];
  m.onLead = () => { if (m.lead.room !== seen.at(-1)) seen.push(m.lead.room); };
  m.noteCommand('n'); m.noteCommand('n');
  m.feedLine('You are too tired to move in that direction.'); m.feedLine('> ', true);
  assert.equal(m.lead.room, 'gC', 'one answer still to come');
  assert.match(m.stepRefusal('s') ?? '', /turned him back/);
  m.feedLine('You are too tired to move in that direction.'); m.feedLine('> ', true);
  assert.equal(m.lead.room, 'gA');
  assert.equal(m.lead.ahead, false);
  assert.deepEqual(seen, ['gA', 'gB', 'gC', 'gA']);
  m.noteCommand('n');
  assert.equal(m.lead.room, 'gA', 'too tired a moment ago: the next step waits for the game, not there and back again');
  info('B', ['south', 'north']);
  assert.equal(m.lead.room, 'gB');
});

test('the dot follows Scar when he is taken somewhere with no step of his', () => {
  const { m } = mk();
  const info = (id: string) => m.gmcpRoomInfo({ id, short: `Room ${id}`, long: `The description of ${id}.`, exits: ['north'], doors: [] });
  info('A'); assert.equal(m.lead.room, 'gA');
  info('B'); assert.equal(m.lead.room, 'gB');
  m.data.currentId = 'gA'; // (the map walked offline)
  assert.equal(m.lead.room, 'gA');
});

test('a gate that needs knocking on: the dot waits at it, and typed ahead it is refused', () => {
  const { m } = mk();
  const info = (id: string, exits: string[]) => { m.gmcpRoomInfo({ id, short: `Room ${id}`, long: `The description of ${id}.`, exits, doors: [] }); m.feedLine('> ', true); };
  info('A', ['north']); m.noteCommand('n'); info('B', ['south', 'north']); m.noteCommand('n'); info('C', ['south']);
  m.noteCommand('s'); info('B', ['south', 'north']);
  m.setFallback('gB', 'north', ['knock']);
  assert.equal(m.stepRefusal('n'), null, 'caught up: it goes');
  m.noteCommand('n');
  assert.equal(m.lead.room, 'gB', 'not through until the game says so');
  info('C', ['south']);
  assert.equal(m.lead.room, 'gC');
  m.noteCommand('s'); assert.match(m.stepRefusal('n') ?? '', /knock/);
});

test('through a portal into a room on another of the game\'s maps: it goes with that map\'s rooms, not into the zone he came from', () => {
  const { m } = mk();
  const solace = '\n   -= SOLACE =-\n  o-o\n', faerie = '\n   -= FAERIE =-\n  o\n';
  m.gmcpRoomMap({ map: solace });
  m.gmcpRoomInfo({ id: 'walk1', short: 'At a wooden bridge-walk', long: 'High in the trees.', exits: ['south'], x: 5, y: 5 });
  const walk = m.current!;
  // the glade, on Faerie's map and in a zone of its own
  m.gmcpRoomMap({ map: faerie });
  m.noteCommand('pray');
  m.gmcpRoomInfo({ id: 'glade', short: 'A quiet glade', long: 'Off the Trade Road.', exits: ['west'], x: 1, y: 1 });
  const glade = m.current!;
  glade.zone = m.newZone('Trade Road', 'land').id;
  m.noteCommand('enter portal');
  m.gmcpRoomMap({ map: solace });
  m.gmcpRoomInfo({ id: 'house', short: 'A house with an air of enchantment', long: 'A portal shimmers.', exits: ['east'], x: 2, y: 5 });
  const house = m.current!;
  assert.equal(house.id, 'ghouse');
  assert.equal(house.zone, walk.zone, 'filed with the Solace rooms');
  assert.notEqual(house.zone, glade.zone);
  assert.equal(house.z, walk.z);
});

test('typed ahead: a step through a door not just walked through, or one the map has no way for, is refused (dropped); caught up, any step goes', () => {
  const { m } = mk();
  const info = (id: string, short: string, exits: string[], doors: string[] = []) => { m.gmcpRoomInfo({ id, short, long: `The description of ${short}.`, exits, doors }); m.feedLine('> ', true); };
  info('A', 'Yard', ['north']);
  m.noteCommand('n'); info('B', 'Hall', ['south', 'east'], ['e', 'east']);
  m.noteCommand('e'); info('C', 'Study', ['west']);
  m.noteCommand('w'); info('B', 'Hall', ['south', 'east'], ['e', 'east']);
  m.noteCommand('s'); info('A', 'Yard', ['north']);
  assert.deepEqual(m.data.rooms['gB'].doors, ['east']);
  assert.equal(m.stepRefusal('e'), null, 'caught up: the game decides');
  (m as unknown as { throughDoor: Map<string, number> }).throughDoor.clear(); // (as if he'd been through it a while ago)
  m.noteCommand('n'); // typed ahead: he'll be in the hall
  assert.match(m.stepRefusal('e') ?? '', /door east/);
  assert.match(m.stepRefusal('w') ?? '', /no way west/);
  assert.equal(m.stepRefusal('s'), null, 'back south: known, no door');
  assert.equal(m.stepRefusal('look'), null, 'not a move');
});

test('typed ahead: the room he is in, sent again by the game, answers no step (the map stays on where he will be)', () => {
  const { m } = mk();
  const info = (id: string, short: string, exits: string[]) => { m.gmcpRoomInfo({ id, short, long: `The description of ${short}.`, exits, doors: [] }); m.feedLine('> ', true); };
  info('A', 'Yard', ['north']);
  m.noteCommand('n'); info('B', 'Hall', ['south', 'north']);
  m.noteCommand('n'); info('C', 'Attic', ['south']);
  m.noteCommand('s'); info('B', 'Hall', ['south', 'north']);
  m.noteCommand('s'); info('A', 'Yard', ['north']);
  m.noteCommand('n'); m.noteCommand('n');
  assert.equal(m.lead.room, 'gC');
  m.gmcpRoomInfo({ id: 'A', short: 'Yard', long: 'The description of Yard.', exits: ['north'], doors: [] }); // (the yard again: no move)
  assert.equal(m.lead.room, 'gC', 'still two steps to the attic');
  assert.equal(m.data.currentId, 'gA');
  m.gmcpRoomInfo({ id: 'B', short: 'Hall', long: 'The description of Hall.', exits: ['south', 'north'], doors: [] }); m.feedLine('> ', true);
  assert.equal(m.lead.room, 'gC');
});

test('an exit is marked blocked only when the answer reads as the game turning him back', async () => {
  const { isRefusal, roomSentences } = await import('../src/renderer/mapper');
  const rooms = roomSentences([{ name: 'Crossroads', desc: 'Crossroads. It is afternoon. This is a crossroads where the roads from Solace and Haven meet.' }]);
  for (const m of ['The river is much too rapid to cross right here.', 'Tree branches reach out and grab you, stopping you from travelling deeper into the forest!', 'This will open in the future.', 'Only smiths are allowed to go there.', 'The stone giant is in the way!'])
    assert.equal(isRefusal(m, () => rooms), true, m);
  for (const m of ['(no response)', 'What?', 'Enter what?', 'There is no obvious exit east.', 'You store two iron morningstars in the stout black haversack (open).',
    'You are physically hurt and mentally in full vigour. The grey wolf is slightly hurt.', 'You feel calm again. You cut the drawling female gibberer\'s head with your black steel longsword.',
    'You are on the pier south of Cadu. To the east the pier continues towards land.', 'This is a crossroads where the roads from Solace and Haven meet. A sign stands here.'])
    assert.equal(isRefusal(m, () => rooms), false, m);
});

// The Caravan Gate of Kabal, as the game sent it (2026-12-29): the map knew only "climb gate" (from nights it was shut),
// and "north" was turned into that with the gate standing open.
const gate = (state: string) => ({ id: 'in', short: 'The Caravan Gate', x: 20, y: 6, exits: ['east', 'south', 'west', 'in'], doors: ['n', 'north'],
  long: `This is where Caravan Street leads through the massive steel doors.\nThere is a gatehouse here.\nThere is ${state} pair of massive steel doors leading north.\nThere are four obvious exits: east, south, west and in.\n` });
const outside = (state: string) => ({ id: 'out', short: 'Outside the Caravan Gate', x: 20, y: 5, exits: ['northeast'], doors: ['s', 'south'],
  long: `You now stand just outside the Caravan Gate.\nThere is ${state} pair of massive steel doors leading south.\nThere is one obvious exit: northeast.\n` });
const atGate = () => {
  const x = mk(); x.m.gmcpAvailable = true;
  x.m.gmcpRoomInfo(gate('a closed')); reply(x.m);
  x.m.noteCommand('climb gate'); x.m.gmcpRoomInfo(outside('a closed')); reply(x.m);
  assert.equal(x.m.data.rooms.gin.exits['climb gate'], 'gout', 'the way over it is on the map');
  const { gin, gout } = x.m.data.rooms; Object.assign(gout, { x: gin.x, y: gin.y - 1, z: gin.z }); // (as on his map)
  return x;
};

test('a gate is walked through when it stands open, and climbed when it is shut', () => {
  const { m } = atGate(), inn = m.data.rooms.gin;
  m.noteCommand('climb gate'); m.gmcpRoomInfo(gate('an open')); reply(m);
  assert.equal(m.current!.id, 'gin');
  assert.equal(m.exitMeant(inn, 'n'), null, 'open: north goes as typed');
  assert.equal(m.exitMeant(inn, 'climb gate'), 'north', 'and a route over it goes through it');
  assert.equal(m.exitMeant(inn, 'n', true), 'climb gate', 'offline, the way the map knows');
  reply(m, 'There is a closed pair of massive steel doors leading north.');
  assert.equal(m.exitMeant(inn, 'n'), 'climb gate', 'shut since, by a look: over it');
  reply(m, 'There is an open pair of massive steel doors leading north.');
  m.noteCommand('north'); m.gmcpRoomInfo(outside('an open')); reply(m);
  assert.equal(m.current!.id, 'gout'); assert.equal(inn.exits.north, 'gout', 'north is on the map now');
  m.noteCommand('south'); m.gmcpRoomInfo(gate('a closed')); reply(m);
  assert.equal(m.exitMeant(inn, 'north'), 'climb gate', 'and still climbed when shut, with both on the map');
  assert.equal(m.exitMeant(inn, 'climb gate'), null);
});

test('a gate that turns out open or shut after all: the other way is tried, and neither is marked refused', () => {
  const { m, log } = atGate(), inn = m.data.rooms.gin;
  m.noteCommand('climb gate'); m.gmcpRoomInfo(gate('a closed')); reply(m);
  m.noteCommand('climb gate'); reply(m, 'But the gate is open! It would look kind of stupid to climb it now.');
  const [, cmd, outcome, msg] = log.at(-1)!;
  assert.equal(outcome, 'refused');
  assert.equal(m.doorInstead(inn, cmd, msg), 'north'); assert.equal(inn.blocked, undefined);
  assert.equal(m.exitMeant(inn, 'n'), null, 'known open from then on');
  assert.equal(m.doorInstead(inn, 'north', 'The Caravan Gate is closed!'), 'climb gate');
  m.data.rooms.gout.x += 5; assert.equal(m.doorInstead(inn, 'north', 'The Caravan Gate is closed!'), 'climb gate', 'wherever the map has the far side'); m.data.rooms.gout.x -= 5;
  assert.equal(m.doorInstead(inn, 'north', 'You are too tired to move in that direction.'), null, 'only for the door');
  assert.equal(m.doorInstead(inn, 'east', 'The shop is closed!'), null, 'no way over it: nothing tried');
});

/** A 7 by 6 plain on the game's grid (4 by 2 a step), every room linked to its eight neighbours; "x,y" names each. */
function plain() {
  const { m } = mk();
  const D: Record<string, [number, number]> = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0], northeast: [1, -1], northwest: [-1, -1], southeast: [1, 1], southwest: [-1, 1] };
  const id = (x: number, y: number) => `g${x},${y}`;
  const ways = (x: number, y: number) => Object.entries(D).filter(([, [dx, dy]]) => x + dx >= 0 && x + dx < 7 && y + dy >= 0 && y + dy < 6);
  const zone = 'z1';
  const rooms = Object.fromEntries(Array.from({ length: 42 }, (_, i) => [i % 7, Math.floor(i / 7)]).map(([x, y]) => [id(x, y), {
    id: id(x, y), name: `Plain ${x},${y}`, desc: '', x, y, z: 0, zone, visits: 1, sig: '', gxy: [1 + x * 4, 1 + y * 2] as [number, number], sec: 's1',
    exits: Object.fromEntries(ways(x, y).map(([e, [dx, dy]]) => [e, id(x + dx, y + dy)])),
  }]));
  m.data = { ...m.data, rooms, currentId: id(3, 2), zones: { z1: { id: zone, name: 'Plain', kind: 'land' } } } as typeof m.data;
  (m as unknown as { curSec: string }).curSec = 's1';
  const walk = (cmd: string, x: number, y: number) => { m.noteCommand(cmd); m.gmcpRoomInfo({ id: `${x},${y}`, short: `Plain ${x},${y}`, long: 'Grass.', exits: ways(x, y).map(([e]) => e), x: 1 + x * 4, y: 1 + y * 2 }); m.feedLine('> ', true); };
  const at = (x: number, y: number) => { const r = m.data.rooms[id(x, y)]; return [r.x, r.y]; };
  const wrong = () => Object.values(m.data.rooms).filter(r => r.id !== id(r.x, r.y)).map(r => r.id);
  return { m, id, walk, at, wrong };
}

test('a room deleted and walked back into takes its own square; only the room put there moves', () => {
  const { m, id, walk, at, wrong } = plain();
  m.deleteRoom(id(3, 3));
  assert.ok(m.moveRoom(id(3, 4), 3, 3), 'the room south of it, moved up into the gap');
  walk('s', 3, 3);
  assert.equal(m.current!.id, id(3, 3));
  assert.deepEqual(at(3, 3), [3, 3]);
  assert.deepEqual(at(3, 4), [3, 4], 'back to its own square');
  assert.deepEqual(wrong(), [], 'nothing else moved');
  assert.ok(m.undo());
  assert.deepEqual(at(3, 4), [3, 3], 'one Undo puts it back');
});

test('a room that belongs where it is, or is locked, stays: the new one goes beside it', () => {
  const { m, id, walk, wrong } = plain();
  m.deleteRoom(id(3, 3));
  m.moveRoom(id(3, 4), 3, 3);
  m.data.rooms[id(3, 4)].lock = 'l1';
  walk('s', 3, 3);
  assert.deepEqual(wrong().sort(), [id(3, 3), id(3, 4)]);
  const r = m.current!;
  assert.ok(!Object.values(m.data.rooms).some(o => o.id !== r.id && o.x === r.x && o.y === r.y), 'on a square of its own');
});

test('space opened for a new room never pushes rooms onto ones they are not joined to', () => {
  const { m } = mk();
  room(m, 'Square', 'There are two obvious exits: east and south.');
  m.noteCommand('e'); room(m, 'Road', 'There are two obvious exits: west and south.');
  m.noteCommand('s'); room(m, 'Field', 'There are two obvious exits: north and west.');
  const sq = Object.values(m.data.rooms).find(r => r.name.startsWith('Square'))!, field = m.current!;
  assert.ok(m.moveRoom(field.id, sq.x, sq.y + 1)); // on the square a new room south of Square would take
  m.data.rooms.lone = { ...field, id: 'lone', name: 'Lone', sig: 'lone', exits: {}, x: sq.x, y: sq.y + 2 }; // joined to nothing, next in the row
  m.setCurrent(sq.id);
  m.noteCommand('s'); room(m, 'Lane', 'There is one obvious exit: north.');
  const seen = new Set(Object.values(m.data.rooms).map(r => `${r.x},${r.y}`));
  assert.equal(seen.size, Object.keys(m.data.rooms).length, 'no two rooms on one square');
});

test('every exit has a map direction beside its command: its own, learnt, from where it leads, or as the player sets it', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Street', desc: 'A street.', exits: ['north', 'south', 'climb up', 'enter hut'] });
  const street = m.current!;
  assert.equal(m.exitWay(street, 'north'), 'north');
  assert.equal(m.exitWay(street, 'climb up'), 'up');
  assert.equal(m.exitWay(street, 'enter hut'), 'east', 'nobody has been: a free way');
  // set by hand: typing it sends the command, and the room found there is placed that way
  assert.equal(m.setExitWay(street.id, 'enter hut', 'east'), true);
  assert.equal(m.setExitWay(street.id, 'enter hut', 'sideways'), false);
  assert.equal(specialExitFor(street, 'e', m.data.rooms), 'enter hut');
  m.roomSeen({ name: 'Hut', desc: 'A hut.', exits: ['leave hut'] }, 'enter hut');
  const hut = m.current!;
  if (hut.zone === street.zone) assert.deepEqual([hut.x - street.x, hut.y - street.y, hut.z - street.z], [1, 0, 0]);
  // one with a direction in its words goes only the way it's set
  m.setExitWay(street.id, 'climb up', 'west');
  assert.equal(specialExitFor(street, 'up', m.data.rooms), null);
  assert.equal(specialExitFor(street, 'w', m.data.rooms), 'climb up');
  // taken back, one Undo each
  m.setExitWay(street.id, 'climb up', null);
  assert.equal(m.exitWay(street, 'climb up'), 'up'); assert.deepEqual(street.wayByPlayer, ['enter hut']);
  m.undo();
  assert.equal(m.exitWay(m.data.rooms[street.id], 'climb up'), 'west');
});

test('an exit nothing tells the direction of is given a free one, and the room found there is put that way', () => {
  const { m } = mk();
  m.roomSeen({ name: 'On the deck', desc: 'A deck.', exits: ['east', 'cabin', 'fore', 'disembark'] });
  const deck = m.current!;
  deck.transit = { disembark: { dests: [], arrivals: {} } } as never;
  assert.deepEqual(['cabin', 'fore', 'disembark'].map(e => m.exitWay(deck, e)), ['west', 'south', null], 'each its own; a ship none');
  assert.equal(m.exitMeant(deck, 'w'), 'cabin');
  assert.equal(m.exitMeant(deck, 'e'), null, 'the room has that one itself');
  assert.equal(m.exitMeant(deck, 'n'), null);
  assert.equal(m.exitMeant(deck, 'look'), null);
  m.roomSeen({ name: 'Cabin', desc: 'A snug cabin.', exits: ['out'] }, 'cabin');
  const cabin = m.current!;
  assert.deepEqual([cabin.x - deck.x, cabin.y - deck.y, cabin.zone === deck.zone], [-1, 0, true]);
  assert.equal(m.exitWay(deck, 'cabin'), 'west', 'the same once he has been');
  assert.equal(m.exitWay(cabin, 'out'), 'east');
  assert.equal(m.exitWay(deck, 'fore'), 'south', 'and the other keeps its own');
});

test('a room left by "deck" is where "cabin" leads: linked on loading, and the way the map draws it works', () => {
  const { m } = mk();
  m.roomSeen({ name: 'On the deck', desc: 'A deck.', exits: ['cabin', 'hatch'] });
  const deck = m.current!;
  m.roomSeen({ name: "The captain's cabin", desc: 'Rather plain.', exits: ['deck'] }, 'cabin');
  const cabin = m.current!;
  assert.equal(cabin.exits.deck, deck.id, 'the way back, by the name');
  const saved = JSON.parse(JSON.stringify(m.data));
  saved.rooms[deck.id].exits.cabin = null; saved.rooms[cabin.id].x = deck.x - 1; saved.rooms[cabin.id].y = deck.y - 1;
  const again = new Mapper(saved, DEFAULT_SETTINGS.mapper), d2 = again.data.rooms[deck.id];
  assert.equal(d2.exits.cabin, cabin.id);
  assert.equal(d2.exits.hatch, null);
  assert.equal(again.exitWay(d2, 'cabin'), 'northwest');
  assert.equal(again.exitMeant(d2, 'nw'), 'cabin');
});

test('a way "out" the player set is not relearnt by walking in', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Street', desc: 'A street.', exits: ['north', 'south'] });
  m.roomSeen({ name: 'Bakery', desc: 'Inside a warm bakery.', exits: ['out'] }, 'south');
  const bakery = m.current!;
  m.setExitWay(bakery.id, 'out', 'up');
  m.roomSeen({ name: 'Street', desc: 'A street.', exits: ['north', 'south'] }, 'out');
  m.roomSeen({ name: 'Bakery', desc: 'Inside a warm bakery.', exits: ['out'] }, 'south');
  assert.equal(m.exitWay(m.data.rooms[bakery.id], 'out'), 'up');
});

test('a command deleted from a room is off its list and off the exits that send it; one Undo brings it back', () => {
  const { m } = mk();
  m.roomSeen({ name: 'Gate', desc: 'A gate.', exits: ['east'] });
  const id = m.current!.id, r = () => m.data.rooms[id];
  m.setPrereq(id, 'east', ['open lock', 'knock gate'], false); m.setFallback(id, 'east', ['knock gate']);
  m.removeCommand(id, 'knock gate', true);
  assert.deepEqual(r().prereq, { east: ['open lock'] }); assert.equal(r().fallback, undefined);
  assert.equal(r().commands![0].off, true);
  m.undo();
  assert.deepEqual(r().prereq, { east: ['open lock', 'knock gate'] }); assert.deepEqual(r().fallback, { east: ['knock gate'] }); assert.equal(r().commands, undefined);
  // one added by hand and never tried: simply gone; and put in other words
  m.setCommand(id, 'strat here', { result: { is: 'starts' } });
  assert.equal(m.renameCommand(id, 'strat here', 'start here'), true);
  assert.deepEqual([r().commands!.length, r().commands![0].cmd, r().commands![0].result], [1, 'start here', { is: 'starts' }]);
  m.removeCommand(id, 'start here', false);
  assert.equal(r().commands, undefined);
});

test('bulk buy: a shop\'s own number, set, undone and cleared', () => {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  m.roomSeen({ name: 'Inn', desc: 'An inn.', exits: ['east'] });
  const id = m.current!.id, n = () => m.data.rooms[id].bulkBuy;
  assert.equal(m.setBulkBuy(id, 6), true); assert.equal(n(), 6);
  assert.equal(m.setBulkBuy(id, 0), false); assert.equal(m.setBulkBuy(id, 500), false); assert.equal(n(), 6);
  m.undo(); assert.equal(n(), undefined);
  m.setBulkBuy(id, 8); m.setBulkBuy(id, null); assert.equal(n(), undefined);
});
