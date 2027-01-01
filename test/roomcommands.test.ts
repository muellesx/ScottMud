import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomCommands, setCommand, mergeCommands, verbSpread, roomVerb, whenText, holds, settle, type CommandRoom } from '../src/renderer/roomcommands';

const room = (more: Partial<CommandRoom> = {}): CommandRoom => ({ exits: { north: 'a' }, ...more });
const e = (cmd: string, reply: string, at = '2026-12-30T10:00:00Z') => ({ cmd, reply, at, roomId: 'r' });
const names = (r: CommandRoom, es: ReturnType<typeof e>[], ctx = {}) => roomCommands(r, es, ctx).map(c => c.cmd);

test('commands: what has worked in the room, not what every player has everywhere or a way to walk', () => {
  const es = [e('start here', 'This is now your starting location.'), e('look', 'A room.'), e('north', 'You walk north.'), e('exa sign', 'A sign.'), e('[claude] Deposit  coins', 'You deposited 3 gold coins.'), e('polish lamp', 'It gleams.'), e('fly', 'What?'), e('pull lever', 'You find no lever.')];
  assert.deepEqual(names(room(), es), ['deposit coins', 'polish lamp', 'start here']);
});

test('commands: a verb that works wherever Scar goes is his own; a shop\'s is the room\'s however many shops there are', () => {
  const all = [...Array(30)].flatMap((_, i) => [{ cmd: 'ha', reply: 'You howl.', roomId: `r${i}` }, { cmd: 'list', reply: 'A sword 3 gold coins.', roomId: `r${i}` }]);
  const spread = verbSpread(all);
  assert.equal(roomVerb('ha', spread), false);
  assert.equal(roomVerb('list', spread), true);
  assert.equal(roomVerb('hdrink', new Map()), false);
  assert.deepEqual(names(room(), [e('ha', 'You howl.'), e('list', 'A sword 3 gold coins.')], { spread }), ['list']);
  assert.deepEqual(names(room(), [e('k orc', 'You attack.'), e('list', 'x')], { aliases: ['k'] }), ['list']);
});

test('commands: a verb typed many ways is one command', () => {
  const c = roomCommands(room(), [e('buy beer', 'You pay.'), e('buy 10 ale', 'You pay.'), e('buy mead', 'You pay.', '2026-12-31T10:00:00Z'), e('buy wine', 'No wine in stock.')]);
  assert.equal(c.length, 1);
  assert.equal(c[0].cmd, 'buy …'); assert.equal(c[0].worked, 3);
  assert.deepEqual(c[0].forms, ['buy beer', 'buy 10 ale', 'buy mead']);
  assert.equal(c[0].last?.at, '2026-12-31T10:00:00Z');
});

test('commands: dependent ones, each on something that can be checked: a ship, the captain, an exit refusing', () => {
  const pier = room({ transit: { 'board ship': { arrivals: { x: ['The cold hardened male human says: Welcome to Genesis ShipLines! The trawler leaves for Last in 60 seconds!'] } } }, fallback: { east: ['knock gate'] }, prereq: { north: ['open door'] } });
  const c = roomCommands(pier, [e('buy ticket', 'You get a torn ticket.'), e('buy ticket', 'What?'), e('board ship', 'You board.'), e('ring bell', 'Ding.'), e('ring bell', 'What?')]);
  const by = Object.fromEntries(c.map(x => [x.cmd, x]));
  assert.deepEqual(by['buy ticket'].when, { on: 'present', what: 'cold hardened male human' });
  assert.deepEqual(by['board ship'].when, { on: 'ship' }); assert.equal(by['board ship'].source, 'exit'); assert.equal(by['board ship'].worked, 1);
  assert.deepEqual(by['knock gate'].when, { on: 'refused', exit: 'east' });
  assert.equal(by['open door'].when, undefined);
  // (worked and unknown, with nothing to say why: no condition is made up for it)
  assert.equal(by['ring bell'].when, undefined); assert.equal(by['ring bell'].unsettled, true);
  assert.equal(whenText(by['buy ticket']), 'While the cold hardened male human is here');
  assert.match(whenText(by['ring bell']), /isn't worked out/);
  // a pier whose captain hasn't been heard: the ship itself
  assert.deepEqual(roomCommands(room({ transit: { board: {} } }), [e('buy ticket', 'You get a ticket.')]).find(x => x.cmd === 'buy ticket')!.when, { on: 'ship' });
});

test('conditions: told from how the room stands, or not at all where it can\'t be', () => {
  const s = (o: Partial<Record<'present' | 'ship' | 'night' | 'refused' | 'holding', boolean>>) => ({ present: () => o.present, shipIn: () => o.ship, night: () => o.night, refused: () => o.refused, holding: () => o.holding });
  assert.equal(holds(undefined, s({})), true);
  assert.equal(holds({ on: 'present', what: 'captain' }, s({ present: false })), false);
  assert.equal(holds({ on: 'ship' }, s({ ship: true })), true);
  assert.equal(holds({ on: 'day' }, s({ night: true })), false);
  assert.equal(holds({ on: 'night' }, s({})), undefined);
  assert.equal(holds({ on: 'refused', exit: 'east' }, s({ refused: true })), true);
});

test('commands: listing commands come first, with what they list', () => {
  const c = roomCommands(room(), [e('read menu', 'Ale ... 12 cc'), e('start here', 'Done.')], { listings: [{ cmd: 'read menu', ids: ['food', 'drink'] }] });
  assert.deepEqual(c.map(x => [x.cmd, x.source, x.lists ?? null, x.worked]), [['read menu', 'listing', ['food', 'drink'], 1], ['start here', 'seen', null, 1]]);
});

test('commands: the player\'s word: added by hand, what it depends on, none of the room\'s; Claude\'s gives way to it', () => {
  const r = room();
  assert.equal(setCommand(r, ' Knock  Gate ', { when: { on: 'present', what: 'The Sleepy Guard' }, result: { is: 'opens', exit: 'east' } }, 'player'), true);
  assert.equal(setCommand(r, 'knock gate', { when: { on: 'day' } }, 'claude'), false);
  let c = roomCommands(r, []);
  assert.deepEqual([c[0].cmd, c[0].source, c[0].when, c[0].result], ['knock gate', 'player', { on: 'present', what: 'sleepy guard' }, { is: 'opens', exit: 'east' }]);
  // (static again, the note kept)
  setCommand(r, 'knock gate', { when: null }, 'player');
  assert.equal(roomCommands(r, [])[0].when, undefined);
  // one seen to work, said to be none of the room's
  setCommand(r, 'polish lamp', { off: true }, 'player');
  assert.deepEqual(names(r, [e('polish lamp', 'It gleams.')]), ['knock gate']);
  setCommand(r, 'polish lamp', null, 'player');
  assert.deepEqual(names(r, [e('polish lamp', 'It gleams.')]), ['knock gate', 'polish lamp']);
  // Claude's note on one seen
  assert.equal(setCommand(r, 'polish lamp', { when: { on: 'night' } }, 'claude'), true);
  c = roomCommands(r, [e('polish lamp', 'It gleams.')]);
  assert.deepEqual([c[1].source, c[1].when, c[1].worked], ['claude', { on: 'night' }, 1]);
  const b = room({ commands: [{ cmd: 'knock gate', by: 'claude', at: '' }] });
  mergeCommands(r, b);
  assert.equal(b.commands!.find(x => x.cmd === 'knock gate')!.by, 'player');
  assert.equal(b.commands!.length, 2);
  setCommand(r, 'knock gate', null, 'player'); setCommand(r, 'polish lamp', null, 'claude');
  assert.equal(r.commands, undefined);
});

test('commands: one said to always work is settled, whatever was seen', () => {
  const r = room();
  setCommand(r, 'ring bell', { when: null }, 'player');
  const c = roomCommands(r, [e('ring bell', 'Ding.'), e('ring bell', 'What?')])[0];
  assert.equal(c.unsettled, undefined); assert.equal(c.when, undefined);
});

test('commands: one that only sometimes works is settled from the times themselves, or left unsettled', () => {
  const t = (ok: boolean, here?: string[], at?: string) => ({ ok, here, at });
  // the one there each time it worked and never when it didn't
  assert.deepEqual(settle([t(true, ['old ferryman', 'grey cat']), t(true, ['old ferryman']), t(false, ['grey cat'])]), { when: { on: 'present', what: 'old ferryman' }, from: { worked: 2, failed: 1 } });
  assert.deepEqual(settle([t(true, ['(ship)']), t(true, ['(ship)', 'gull']), t(false, [])])!.when, { on: 'ship' });
  // two it could be, or too few times: nothing made up
  assert.equal(settle([t(true, ['a', 'b']), t(true, ['a', 'b']), t(false, [])]), null);
  assert.equal(settle([t(true, ['a']), t(false, [])]), null);
  assert.equal(settle([t(true), t(true), t(false)]), null);
  // the hour
  const night = (at: string) => at.startsWith('N');
  assert.deepEqual(settle([t(true, undefined, 'D1'), t(true, undefined, 'D2'), t(false, undefined, 'N1')], night)!.when, { on: 'day' });
  assert.equal(settle([t(true, undefined, 'D1'), t(true, undefined, 'N2'), t(false, undefined, 'N1')], night), null);
  // through roomCommands, and in words
  const r: CommandRoom = { exits: {} };
  const c = roomCommands(r, [{ cmd: 'ring bell', reply: 'Ding.', here: ['bell-ringer'] }, { cmd: 'ring bell', reply: 'Ding.', here: ['bell-ringer'] }, { cmd: 'ring bell', reply: 'What?', here: [] }], { spread: new Map([['ring', 1]]) })[0];
  assert.deepEqual(c.when, { on: 'present', what: 'bell-ringer' }); assert.equal(c.unsettled, undefined);
  assert.match(whenText(c), /^While the bell-ringer is here \(worked out from 2 times it worked and 1 it didn't\)$/);
});

test('Must Hold: worked out from the game naming the key it used, by its Codex name; refused without it, not known yet (Scar\'s logs)', () => {
  const used = { cmd: 'start here', reply: 'You notice that the small wooden key crumbles to dust in your hand. Suddenly you are confident that you will start here the next time you enter the game.' }, no = { cmd: 'start here', reply: "You don't have the key you need!" };
  const get = (es: { cmd: string; reply: string }[], object?: (n: string) => string | undefined, r: Parameters<typeof roomCommands>[0] = { exits: {} }) => roomCommands(r, es, { object }).find(c => c.cmd === 'start here')!;
  assert.deepEqual(get([used, no], n => (n === 'small wooden key' ? 'wooden key' : undefined)).when, { on: 'holding', what: 'wooden key' });
  assert.equal(whenText(get([used])), 'Must Hold: small wooden key');
  assert.deepEqual([get([no]).when, get([no]).unsettled], [undefined, true]);
  const r: CommandRoom = { exits: {} }; setCommand(r, 'start here', { when: { on: 'holding', what: 'The Wooden Key' } }, 'player');
  assert.deepEqual(get([no], undefined, r).when, { on: 'holding', what: 'wooden key' });
});
