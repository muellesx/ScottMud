import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionEvents, sessionStart } from '../src/main/replaysource';

const IAC = 255, SB = 250, SE = 240, GA = 249, GMCP = 201;
const gmcp = (s: string) => Buffer.concat([Buffer.from([IAC, SB, GMCP]), Buffer.from(s), Buffer.from([IAC, SE])]);
const ga = Buffer.from([IAC, GA]);
const txt = (s: string) => Buffer.from(s.replace(/\n/g, '\r\n'));

test('replay source: a session log read back in the order and at the times the game sent it', () => {
  const start = sessionStart('2026-12-19-00-11-37');
  assert.equal(new Date(start).toISOString(), '2026-12-19T00:11:37.000Z');
  // the game: a room, a prompt; (he types "kill orc"); a health reading just before the blow; a prompt; then a
  // stretch with no reading; then another with one
  const raw = Buffer.concat([
    gmcp('room.info { "id": "r1" }'), txt('A camp.\n> '), ga,
    gmcp('char.vitals { "health": "feeling well" }'), txt('The orc bruises your body.\n\x1b[31mYou cut the orc.\x1b[0m\n> '), ga,
    txt('The orc is hurt.\n> '), ga,
    gmcp('char.vitals { "fatigue": "alert" }'), txt('You cut the orc again.\n> '), ga,
  ]);
  const gmcpLog = ['2026-12-19T00:11:40.000Z room.info { "id": "r1" }', '2026-12-19T00:11:50.000Z char.vitals { "health": "feeling well" }', '2026-12-19T00:12:10.000Z char.vitals { "fatigue": "alert" }', ''].join('\n');
  const textLog = 'A camp.\n> \n>>> kill orc\nThe orc bruises your body.\nYou cut the orc.\n> The orc is hurt.\n> \n>>> health orc\nYou cut the orc again.\n> ';
  const r = sessionEvents(raw, gmcpLog, textLog, start);
  assert.equal(r.misaligned, 0); assert.equal(r.gmcp, 3); assert.equal(r.gmcpTimed, 3); assert.equal(r.sent, 2);
  const flat = r.events.map(e => (e.ev.type === 'text' ? `text:${e.ev.text.split('\n')[0].replace(/\x1b\[[0-9;]*m/g, '')}` : e.ev.type === 'gmcp' ? `gmcp:${e.ev.pkg}` : e.ev.type === 'sent' ? `sent:${e.ev.line}` : e.ev.type));
  assert.deepEqual(flat, [
    'gmcp:room.info', 'text:A camp.', 'prompt',
    'sent:kill orc',                       // after the prompt it was typed at, before what the game sent next
    'gmcp:char.vitals', 'text:The orc bruises your body.', 'prompt',
    'text:The orc is hurt.', 'prompt',
    'sent:health orc',
    'gmcp:char.vitals', 'text:You cut the orc again.', 'prompt',
  ]);
  const at = (k: number) => new Date(r.events[k].t).toISOString().slice(11, 19);
  assert.equal(at(0), '00:11:40'); assert.equal(at(1), '00:11:40', 'text takes the time of the reading it came with');
  assert.equal(at(4), '00:11:50'); assert.equal(at(5), '00:11:50');
  assert.equal(at(7), '00:12:00', 'a stretch with no reading: evenly between its neighbours');
  assert.equal(at(10), '00:12:10');
  for (let k = 1; k < r.events.length; k++) assert.ok(r.events[k].t >= r.events[k - 1].t, 'time never runs back');
  // colours survive in the text the window gets
  assert.ok(r.events.some(e => e.ev.type === 'text' && e.ev.text.includes('\x1b[31m')));
});

test('replay source: game text that looks like a logged command is not taken for one', () => {
  const raw = Buffer.concat([txt('A sign reads:\n>>> keep out\nYou nod.\n> '), ga]);
  const r = sessionEvents(raw, '', 'A sign reads:\n>>> keep out\nYou nod.\n> \n>>> north\n', Date.UTC(2026, 0, 1));
  assert.equal(r.sent, 1);
  assert.deepEqual(r.events.filter(e => e.ev.type === 'sent').map(e => (e.ev as { line: string }).line), ['north']);
  assert.equal(r.misaligned, 0);
});

test('replay source: a GMCP log that does not match the raw file leaves times estimated, and says so', () => {
  const raw = Buffer.concat([gmcp('room.info { "id": "r1" }'), txt('A camp.\n> '), ga]);
  const r = sessionEvents(raw, '', 'A camp.\n> ', Date.UTC(2026, 0, 1));
  assert.equal(r.gmcp, 1); assert.equal(r.gmcpTimed, 0);
  assert.ok(r.events.every(e => e.t === Date.UTC(2026, 0, 1)));
});
