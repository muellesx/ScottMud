import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replaySession, withoutDuplicates, rawLines } from '../src/renderer/logreplay';

const IAC = 255, SB = 250, SE = 240, GA = 249;
const enc = (s: string) => [...Buffer.from(s, 'utf8')];
const gmcp = (msg: string) => [IAC, SB, 201, ...enc(msg), IAC, SE];

test('log replay: each command lands in the room the game showed before it; moves and passwords are skipped', () => {
  const raw = new Uint8Array([
    ...gmcp('room.info { "id": "A1", "short": "Hall" }'), ...enc('Hall.\r\nThere is one obvious exit: north.\r\n> '), IAC, GA,
    ...enc('A dusty old table.\r\n> '), IAC, GA,
    ...enc('You find no rope.\r\n> '), IAC, GA,
    ...gmcp('room.info { "id": "B2", "short": "Yard" }'), ...enc('Yard.\r\nThere is one obvious exit: south.\r\n> '), IAC, GA,
    ...enc('You start to search.\r\nYour search reveals nothing special.\r\n> '), IAC, GA,
  ]);
  const log = ['### connected', '>>> ********', 'Hall.', 'There is one obvious exit: north.', '> ', '>>> exa table', 'A dusty old table.', '> ',
    '>>> exa rope', 'You find no rope.', '> ', '>>> north', 'Yard.', 'There is one obvious exit: south.', '> ',
    '>>> search here', 'You start to search.', 'Your search reveals nothing special.', '> '].join('\n');
  const times = ['2026-12-01T10:00:00.000Z room.info {}', '2026-12-01T10:01:00.000Z room.info {}'].join('\n');
  const exits: Record<string, string[]> = { gA1: ['north'], gB2: ['south'] };
  const got = replaySession({ raw, log, gmcp: times }, id => exits[id] ?? [], id => id);
  assert.deepEqual(got.map(e => [e.roomId, e.cmd, !!e.minor]), [['gA1', 'exa table', false], ['gA1', 'exa rope', true], ['gB2', 'search here', false]]);
  assert.equal(got[2].reply, 'You start to search.\nYour search reveals nothing special.');
  assert.equal(got[2].at, '2026-12-01T10:01:00.000Z');
  assert.ok(got.every(e => e.fromLog && e.by === 'unknown'));
  assert.equal(rawLines(raw, []).find(l => l.text.includes('Yard.'))?.room, 'gB2');
});

test('log replay: entries already recorded live are not added twice (one recorded entry covers one)', () => {
  const e = (cmd: string, at: string, reply = 'A dusty old table.') => ({ roomId: 'gA1', roomName: 'Hall', at, by: 'unknown' as const, cmd, reply });
  const have = [{ ...e('exa table', '2026-12-01T10:00:30.000Z'), by: 'claude' as const }];
  const found = [e('exa table', '2026-12-01T10:00:00.000Z'), e('exa table', '2026-12-01T10:05:00.000Z'), e('exa chair', '2026-12-01T10:00:00.000Z', 'Wobbly.')];
  assert.deepEqual(withoutDuplicates(found, have).map(x => [x.cmd, x.at]), [['exa table', '2026-12-01T10:05:00.000Z'], ['exa chair', '2026-12-01T10:00:00.000Z']]);
});
