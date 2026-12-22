import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Mapper, transitKind, berthDestination } from '../src/renderer/mapper';
import { travel, VoyageIO, boardNow, SHIP_IN, NO_TICKET } from '../src/renderer/voyage';
import { DEFAULT_SETTINGS } from '../src/shared/types';

// Rooms as Genesis sends them over GMCP (ids are global, "g" + id on the map).
const dock = { id: 'dock', short: 'Berth 4 - Kalaman', long: 'The west pier of Sparkle harbour. A sign marks this berth for Kalaman.', exits: ['north'] };
const pierN = { id: 'pierN', short: 'North pier', long: 'The north pier of Sparkle.', exits: ['south'] };
const deck = { id: 'deck', short: 'On deck', long: 'The deck of the Golden Swan.', exits: ['down'] };
const hold = { id: 'hold', short: 'The hold', long: 'Crates everywhere.', exits: ['up'] };
const kpier = { id: 'kpier', short: 'Kalaman pier', long: 'A pier in Kalaman.', exits: ['east'] };
const kst = { id: 'kst', short: 'Kalaman street', long: 'A street.', exits: ['west'] };
const b5 = { id: 'b5', short: 'Berth 5', long: 'Another berth of the harbour.', exits: ['north'] };
const b5n = { id: 'b5n', short: 'Fish market', long: 'Fish.', exits: ['south', 'east'] };

function mk() {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  const notices: string[] = [];
  m.ev = { responded: () => {}, recovered: () => {}, notice: t => notices.push(t) };
  return { m, notices };
}
/** Send a command and get a room back. */
const go = (m: Mapper, cmd: string, info: Record<string, unknown>) => { m.noteCommand(cmd); m.gmcpRoomInfo(info); m.feedLine('> ', true); };
/** Send a command the game turns down. */
const no = (m: Mapper, cmd: string, msg: string) => { m.noteCommand(cmd); m.feedLine(msg); m.feedLine('> ', true); };
/** The game says something on its own. */
const says = (m: Mapper, line: string) => m.feedLine(line);

test('berth destinations', () => {
  assert.equal(berthDestination({ name: 'Berth 4 - Kalaman', desc: '' }), 'Kalaman');
  assert.equal(berthDestination({ name: 'West pier', desc: 'Waves break here. A sign marks this berth for Kalaman. The pier continues north.' }), 'Kalaman');
  assert.equal(berthDestination({ name: 'Market square', desc: 'A busy square.' }), undefined);
});

test('transit commands', () => {
  assert.equal(transitKind('board'), 'board');
  assert.equal(transitKind('board ship'), 'board');
  assert.equal(transitKind('enter the boat'), 'board');
  assert.equal(transitKind('disembark'), 'leave');
  assert.equal(transitKind('leave ship'), 'leave');
  assert.equal(transitKind('north'), null);
  assert.equal(transitKind('enter cave'), null);
  assert.equal(transitKind('leave'), null);
});

test('zones: a ship is its own map; getting off somewhere new starts another; back at a known dock is back home', () => {
  const { m } = mk();
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  go(m, 'n', pierN); go(m, 's', dock);
  const home = m.current!.zone!;
  assert.equal(m.zone(home)!.name, 'Sparkle', 'the first land zone is named after Sparkle when the rooms say so');
  assert.equal(m.zone(home)!.kind, 'land');

  // no ship in yet: nothing recorded, and "board" isn't a refused exit
  no(m, 'board', 'There is no ship here.');
  assert.equal(m.current!.id, 'gdock');
  assert.equal(m.current!.blocked, undefined);
  assert.equal(m.current!.transit, undefined);

  says(m, 'The Golden Swan arrives and moors at the berth.');
  go(m, 'board', deck);
  const ship = m.current!.zone!;
  assert.equal(m.zone(ship)!.name, 'Ship from Sparkle to Kalaman', 'before it has been anywhere: where its berth says it goes');
  assert.notEqual(ship, home);
  assert.equal(m.zone(ship)!.kind, 'ship');
  assert.deepEqual([m.current!.x, m.current!.y, m.current!.z], [0, 0, 0], 'a new zone starts its own map');
  const d = m.data.rooms.gdock;
  assert.deepEqual(d.transit!.board.dests, ['gdeck']);
  assert.deepEqual(d.transit!.board.arrivals!.gdeck, ['The Golden Swan arrives and moors at the berth.'], 'learns what the game said just before it worked');
  assert.equal(d.hidden, undefined, 'a transit isn\'t a hidden exit');

  go(m, 'd', hold); go(m, 'u', deck);
  assert.equal(m.data.rooms.ghold.zone, ship, 'walking around a ship stays on the ship');

  // at sea: a known disembark refused keeps the game's answer
  no(m, 'disembark', 'You cannot disembark at sea.');
  says(m, 'The ship docks at Kalaman.');
  go(m, 'disembark', kpier);
  const kal = m.current!.zone!;
  assert.ok(kal !== home && kal !== ship);
  assert.equal(m.zone(kal)!.kind, 'land');
  assert.equal(m.zone(kal)!.name, 'Kalaman pier', 'placeholder name: the first room');
  go(m, 'e', kst); go(m, 'w', kpier);

  // the way back: board here (same ship, known room), get off in Sparkle
  no(m, 'board', 'The ship isn\'t here.');
  says(m, 'The Golden Swan arrives.');
  go(m, 'board', deck);
  assert.equal(m.current!.zone, ship);
  assert.equal(m.data.rooms.gkpier.transit!.board.refused, undefined, 'it worked, so the refusal is forgotten');
  says(m, 'The ship docks in Sparkle.');
  go(m, 'disembark', dock);
  assert.equal(m.current!.id, 'gdock');
  assert.equal(m.current!.zone, home, 'back on the Sparkle map at the dock');
  assert.deepEqual(m.data.rooms.gdeck.transit!.disembark.dests, ['gkpier', 'gdock'], 'a ship\'s disembark leads to every port it calls at');
  assert.deepEqual(m.data.rooms.gdeck.transit!.disembark.arrivals, { gkpier: ['The ship docks at Kalaman.'], gdock: ['The ship docks in Sparkle.'] });

  // walking never crosses zones; a route does, by ship
  assert.equal(m.pathTo('gkst'), null);
  const legs = m.route('gkst')!;
  assert.deepEqual(legs.map(l => l.kind === 'walk' ? `walk ${l.path.join(' ')}` : `${l.cmd} -> ${l.to}`), ['board -> gdeck', 'disembark -> gkpier', 'walk east']);
  assert.equal(m.route('gpierN')![0].kind, 'walk');

  assert.deepEqual(m.zones.map(z => z.name), ['Sparkle', 'Kalaman pier', 'Ship from Sparkle to Kalaman pier'], 'yours first, then land, then ships (named for their route)');
  assert.ok(m.renameZone(kal, 'Kalaman'));
  assert.equal(m.zone(kal)!.named, true);
  assert.equal(m.zone(ship)!.name, 'Ship from Sparkle to Kalaman', 'renaming a port renames the ships that call there');
  assert.ok(m.renameZone(ship, 'The Golden Swan'));
  assert.ok(m.renameZone(kal, 'Kalaman City'));
  assert.equal(m.zone(ship)!.name, 'The Golden Swan', 'a ship someone named keeps its name');
  assert.deepEqual(m.transitsOf(home).map(t => `${t.exit}->${t.zone === ship ? 'ship' : t.zone}`), ['board->ship']);
});

test('zones: getting off at a dock not mapped yet, then walking into known streets, joins the two maps', () => {
  const { m, notices } = mk();
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  go(m, 'n', pierN); go(m, 's', dock);
  const home = m.current!.zone!;
  go(m, 'board', deck);
  go(m, 'disembark', b5);
  const tmp = m.current!.zone!;
  assert.notEqual(tmp, home);
  go(m, 'n', b5n);
  assert.equal(m.current!.zone, tmp);
  // the fish market's east leads onto the north pier we already know
  go(m, 'e', pierN);
  assert.equal(m.current!.zone, home, 'the bigger map keeps its zone');
  assert.equal(m.data.rooms.gb5.zone, home);
  assert.equal(m.data.rooms.gb5n.zone, home);
  assert.equal(m.zone(tmp), undefined);
  const pn = m.data.rooms.gpierN, fm = m.data.rooms.gb5n;
  assert.deepEqual([pn.x - fm.x, pn.y - fm.y], [1, 0], 'the joined rooms sit where the step says');
  const spots = Object.values(m.data.rooms).filter(r => r.zone === home).map(r => `${r.x},${r.y},${r.z}`);
  assert.equal(new Set(spots).size, spots.length, 'no two rooms on one square');
  assert.ok(notices.some(n => /one zone now/.test(n)));
});

test('zones: maps saved before zones existed all go into one land zone', () => {
  const m = new Mapper({ version: 1, currentId: 'a', nextId: 3, rooms: {
    a: { id: 'a', name: 'Market', desc: 'Sparkle market.', exits: { east: 'b' }, x: 0, y: 0, z: 0, sig: 'x', visits: 1 },
    b: { id: 'b', name: 'Road', desc: 'A road.', exits: { west: 'a' }, x: 1, y: 0, z: 0, sig: 'y', visits: 1 },
  } }, DEFAULT_SETTINGS.mapper);
  assert.equal(m.zones.length, 1);
  assert.equal(m.data.rooms.a.zone, m.data.rooms.b.zone);
  assert.equal(m.zones[0].name, 'Sparkle');
});

test('travel: waits for the ship, boards, rides to the right port (learnt arrival line), disembarks, walks on', async () => {
  const { m } = mk();
  // build the map: Sparkle dock <-> ship <-> Kalaman, with arrival lines learnt
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  says(m, 'The Golden Swan arrives.'); go(m, 'board', deck);
  says(m, 'The ship docks at Kalaman.'); go(m, 'disembark', kpier);
  go(m, 'e', kst); go(m, 'w', kpier);
  go(m, 'board', deck);
  says(m, 'The ship docks in Sparkle.'); go(m, 'disembark', dock);
  assert.equal(m.current!.id, 'gdock');

  // a fake world: the ship arrives at Sparkle after one failed try, sails, calls at Kalaman
  const worldRooms: Record<string, Record<string, unknown>> = { gdock: dock, gdeck: deck, gkpier: kpier, gkst: kst };
  let shipAt: 'sea' | 'sparkle' | 'kalaman' = 'sea';
  const sent: string[] = [];
  const listeners = new Set<(l: string) => void>();
  const emit = (l: string) => { says(m, l); for (const f of [...listeners]) f(l); };
  const io: VoyageIO = {
    mapper: m,
    send: async cmd => {
      sent.push(cmd);
      const here = m.current!.id;
      let to: string | null = null;
      if (cmd === 'board' && here === 'gdock' && shipAt === 'sparkle') to = 'gdeck';
      if (cmd === 'disembark' && here === 'gdeck') to = shipAt === 'kalaman' ? 'gkpier' : shipAt === 'sparkle' ? 'gdock' : null;
      if (cmd === 'e' && here === 'gkpier') to = 'gkst';
      if (to) go(m, cmd, worldRooms[to]); else no(m, cmd, 'You can\'t do that now.');
      // the ship's timetable moves on after each command
      if (cmd === 'board' && to) setTimeout(() => { shipAt = 'sea'; emit('The ship sails.'); setTimeout(() => { shipAt = 'kalaman'; emit('The ship docks at Kalaman.'); }, 30); }, 10);
    },
    waitLine: (match, ms) => new Promise(res => {
      const f = (l: string) => { if (match(l)) { clearTimeout(t); listeners.delete(f); res(true); } };
      const t = setTimeout(() => { listeners.delete(f); res(false); }, Math.min(ms, 200));
      listeners.add(f);
    }),
    say: () => {},
    cancelled: () => false,
  };
  // the ship comes in shortly after the first try at the berth
  setTimeout(() => { shipAt = 'sparkle'; emit('The Golden Swan arrives.'); }, 20);
  const r = await travel(io, 'gkst');
  assert.equal(r.status, 'arrived', r.message);
  assert.equal(m.current!.id, 'gkst');
  assert.deepEqual(sent, ['buy ticket', 'board', 'buy ticket', 'board', 'disembark', 'e'], 'a ticket first each try, waited for the arrival line, boarded, got off only at Kalaman, walked');
});

test('travel: Claude-style deadline reports still waiting', async () => {
  const { m } = mk();
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  go(m, 'board', deck); go(m, 'disembark', kpier); go(m, 'board', deck); go(m, 'disembark', dock);
  const io: VoyageIO = {
    mapper: m,
    send: async cmd => no(m, cmd, 'No ship.'),
    waitLine: (_match, ms) => new Promise(res => setTimeout(() => res(false), Math.min(ms, 20))),
    say: () => {},
    cancelled: () => false,
    deadline: Date.now() + 60,
  };
  const r = await travel(io, 'gkpier');
  assert.equal(r.status, 'waiting');
  assert.match(r.message, /waiting for the ship/);
});

test('boarding: no ticket → buy one and board at once, no looking, no waiting', async () => {
  const { m } = mk();
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  go(m, 'board', deck); go(m, 'disembark', dock);
  let ticket = false;
  const sent: string[] = [];
  const io = { mapper: m, send: async (cmd: string) => {
    sent.push(cmd);
    if (cmd === 'buy ticket') { ticket = true; return 'You get a blue ticket from the massive muscular male human.'; }
    if (cmd === 'board' && ticket) { go(m, cmd, deck); return ''; }
    const msg = 'The massive muscular male human howls: You have no ticket, scarred ancient male goblin.';
    no(m, cmd, msg); return msg;
  } };
  const r = await boardNow(io, 'board');
  assert.equal(r.result, 'aboard');
  assert.deepEqual(sent, ['buy ticket', 'board'], 'the ticket first, then aboard');
  // no ship in: "What?" isn't a ticket problem, so no ticket is bought
  const sent2: string[] = [];
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  const r2 = await boardNow({ mapper: m, send: async (cmd: string) => { sent2.push(cmd); no(m, cmd, 'What?'); return 'What?'; } }, 'board ship');
  assert.equal(r2.result, 'not-in');
  assert.deepEqual(sent2, ['buy ticket', 'board ship'], 'no ship in: one ticket try, one board try, nothing more');
  assert.ok(SHIP_IN.test('A swift green ship navigates in.'));
  assert.ok(!NO_TICKET.test('The massive muscular male human howls: Buy your tickets or stay ashore!'));
});

test('boarding: no money for the fare → "no-money" at once, not "no ship in" (waiting won\'t help)', async () => {
  const { m } = mk();
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  go(m, 'board', deck); go(m, 'disembark', dock);
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  const sent: string[] = [];
  // (the refusal arriving a command late, in the board command's reply, as the game's replies sometimes do)
  const r = await boardNow({ mapper: m, send: async (cmd: string) => {
    sent.push(cmd);
    if (cmd === 'buy ticket') return '';
    const msg = 'You cannot afford the ticket.\nThe charcoal-cloaked tall male gnome blurts: You have no ticket, narrow-eyed thin-faced male human.';
    no(m, cmd, msg); return msg;
  } }, 'board ship');
  assert.equal(r.result, 'no-money');
  assert.deepEqual(sent, ['buy ticket', 'board ship'], 'no second ticket try: there is no money for it');
});

test('travel: aboard at the port we boarded at, never get off before the ship has sailed', async () => {
  const { m } = mk();
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  says(m, 'The Golden Swan arrives.'); go(m, 'board', deck);
  says(m, 'The ship docks at Kalaman.'); go(m, 'disembark', kpier);
  go(m, 'board', deck);
  says(m, 'The ship docks in Sparkle.'); go(m, 'disembark', dock);
  // now at the Sparkle dock with the ship in: board, then it lies in port a while before sailing
  let shipAt: 'sea' | 'sparkle' | 'kalaman' = 'sparkle';
  const sent: string[] = [];
  const listeners = new Set<(l: string) => void>();
  const emit = (l: string) => { says(m, l); for (const f of [...listeners]) f(l); };
  const io: VoyageIO = {
    mapper: m,
    send: async cmd => {
      sent.push(cmd);
      const here = m.current!.id;
      let to: Record<string, unknown> | null = null;
      if (cmd === 'board' && here === 'gdock' && shipAt === 'sparkle') to = deck;
      if (cmd === 'disembark' && here === 'gdeck') to = shipAt === 'kalaman' ? kpier : shipAt === 'sparkle' ? dock : null;
      if (to) go(m, cmd, to); else no(m, cmd, 'You can\'t do that now.');
      if (cmd === 'board' && to) setTimeout(() => { shipAt = 'sea'; emit('You are underway.'); setTimeout(() => { shipAt = 'kalaman'; emit('The ship docks at Kalaman.'); }, 30); }, 700);
    },
    waitLine: (match, ms) => new Promise(res => {
      const f = (l: string) => { if (match(l)) { clearTimeout(t); listeners.delete(f); res(true); } };
      const t = setTimeout(() => { listeners.delete(f); res(false); }, Math.min(ms, 150));
      listeners.add(f);
    }),
    say: () => {},
    cancelled: () => false,
  };
  const r = await travel(io, 'gkpier');
  assert.equal(r.status, 'arrived', r.message);
  assert.deepEqual(sent, ['buy ticket', 'board', 'disembark'], 'one disembark, at Kalaman: none while the ship lay in Sparkle');
});

test('routes: walking (a portal) always beats a ship, however much shorter the ship is', () => {
  const { m } = mk();
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  go(m, 'board', deck); go(m, 'disembark', kpier); go(m, 'board', deck); go(m, 'disembark', dock);
  // a long walk from the dock to the Kalaman pier through a portal: twelve rooms
  const chain = Array.from({ length: 12 }, (_, i) => ({ id: `w${i}`, short: `Path ${i}`, long: `A long path, stretch ${i}.`, exits: ['north', 'south'] }));
  let prev = 'north';
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  for (const c of chain) { go(m, prev, c); prev = 'north'; }
  go(m, 'enter portal', kpier);
  m.setCurrent('gdock');
  const legs = m.route('gkpier')!;
  assert.ok(legs.every(l => l.kind === 'walk'), `walks: ${JSON.stringify(legs.map(l => l.kind))}`);
});

test('boarding: a ticket bought earlier and still held is not bought again; "not ready" waits for the welcome', async () => {
  const { m } = mk();
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  go(m, 'board', deck); go(m, 'disembark', dock);
  const sent: string[] = [];
  let ready = false;
  const io = { mapper: m, send: async (cmd: string) => {
    sent.push(cmd);
    if (cmd === 'buy ticket') return 'You get a white ticket from the dignified majestic male human.';
    if (cmd === 'board' && ready) { go(m, cmd, deck); return 'You give your ticket to the dignified majestic male human and board the clipper ship.'; }
    const msg = 'You try and board the ship, but a ship officer sternly informs you that the ship is not ready for boarding.';
    no(m, cmd, msg); return msg;
  } };
  const r1 = await boardNow(io, 'board');
  assert.equal(r1.result, 'not-in');
  ready = true;
  const r2 = await boardNow(io, 'board');
  assert.equal(r2.result, 'aboard');
  assert.deepEqual(sent, ['buy ticket', 'board', 'board'], 'one ticket, kept for the second try');
  assert.ok(SHIP_IN.test('The dignified majestic male human says: Welcome to Genesis ShipLines! The clipper ship leaves for Kabal in 60 seconds!'));
});

test('travel: the captain\'s lines trailing the reply ("You have no ticket" after its prompt) mean buy and board this ship now, not wait for the next (Sparkle, Berth 9, 2026-12-22)', async () => {
  const { m } = mk();
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  go(m, 'board ship', deck); go(m, 'disembark', kpier); go(m, 'board ship', deck); go(m, 'disembark', dock);
  const sent: string[] = [];
  let captain = false;
  const io: VoyageIO = {
    mapper: m,
    send: async cmd => {
      sent.push(cmd);
      if (cmd === 'buy ticket') {
        if (!captain) { no(m, cmd, 'What?'); return 'What?'; }
        no(m, cmd, 'You get a blue ticket from the massive muscular male human.'); return 'You get a blue ticket from the massive muscular male human.';
      }
      if (cmd === 'board ship') {
        if (sent.includes('buy ticket') && captain && sent.filter(c => c === 'buy ticket').length >= 2) { go(m, cmd, deck); return ''; }
        // the reply ends at its prompt with the captain only just arriving; his welcome and refusal come after it
        no(m, cmd, 'A massive muscular male human arrives.');
        captain = true;
        setTimeout(() => { says(m, 'The massive muscular male human says: Welcome to Genesis ShipLines! The swift green ship leaves for Gelan in 60 seconds!'); says(m, 'The massive muscular male human says: You have no ticket, narrow-eyed thin-faced male human.'); }, 50);
        return 'A massive muscular male human arrives.';
      }
      if (cmd === 'disembark') { go(m, cmd, kpier); return ''; }
      return '';
    },
    waitLine: (_match, ms) => new Promise(res => setTimeout(() => res(false), Math.min(ms, 30))),
    say: () => {},
    cancelled: () => false,
    deadline: Date.now() + 8000,
  };
  m.gmcpRoomInfo(dock); m.feedLine('> ', true);
  const r = travel(io, 'gdeck');
  const res = await r;
  assert.equal(m.current!.id, 'gdeck', `aboard this ship (${res.message}; sent ${sent.join(', ')})`);
  assert.deepEqual(sent.slice(0, 4), ['buy ticket', 'board ship', 'buy ticket', 'board ship'], 'bought and boarded again within seconds, no wait for another ship');
});
