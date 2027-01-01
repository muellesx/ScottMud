import { test } from 'node:test';
import assert from 'node:assert/strict';
import { steedWatchLine, steedWatchEntered, steedWatchTick, steedWatchClosed, steedStabled, type SteedWatch } from '../src/renderer/steed';
import { Visit } from '../src/renderer/discovery';

const H = 'swift chestnut horse';
const line = (s: SteedWatch, t: string, room = 'a', now = 0) => steedWatchLine(s, H, t, room, now);

test('steed: led, it comes galloping in after every room; a room with no such line is the steed left behind', () => {
  let s = line({ how: 'unknown' }, 'You start leading the swift chestnut horse.');
  let e = steedWatchEntered(s, 'a', 'b', 1000); s = e.state;
  assert.equal(e.event, undefined);
  s = line(s, 'A swift chestnut horse comes galloping in from the south.');
  assert.deepEqual(s, { how: 'leading' });
  e = steedWatchEntered(s, 'b', 'hall', 2000); s = e.state; // (it doesn't follow into the hall: nothing says so)
  e = steedWatchEntered(s, 'hall', 'b', 3000);
  assert.equal(e.event, 'behind'); assert.deepEqual(e.state, { how: 'left', roomId: 'b', behind: true });
  // back in its room, and led again
  s = steedWatchEntered(e.state, 'c', 'b', 4000).state; assert.equal(s.how, 'standing');
  assert.equal(line(s, 'You start leading the swift chestnut horse.').how, 'leading');
});

test('steed: standing still in a room he led it into, five seconds without it is enough', () => {
  const s = steedWatchEntered({ how: 'leading' }, 'a', 'b', 1000).state;
  assert.equal(steedWatchTick(s, 3000).event, undefined);
  const t = steedWatchTick(s, 6500);
  assert.equal(t.event, 'behind'); assert.equal(t.state.roomId, 'a');
});

test('steed: made to dismount and lead it on the way in, or carried off by a spell: owed in the new room all the same', () => {
  // the room is known first, then "You dismount… You start leading…", and it never arrives
  let s = steedWatchEntered({ how: 'riding' }, 'street', 'hall', 1000).state;
  s = line(s, 'You dismount the swift chestnut horse.', 'hall', 1100);
  s = line(s, 'You start leading the swift chestnut horse.', 'hall', 1100);
  assert.deepEqual(s.owed, { from: 'street', at: 1000 });
  assert.equal(steedWatchEntered(s, 'hall', 'street', 9000).state.roomId, 'street');
  // the lines first, then the room (the statues of Cadu)
  s = line(line({ how: 'riding' }, 'You dismount the swift chestnut horse.', 'square'), 'You start leading the swift chestnut horse.', 'square');
  s = steedWatchEntered(s, 'square', 'castle', 1000).state;
  assert.deepEqual(steedWatchTick(s, 7000).state, { how: 'left', roomId: 'square', behind: true });
});

test('steed: ridden it goes where he goes; dismounted and walked away from, it stands there', () => {
  let s = line({ how: 'unknown' }, 'You mount the swift chestnut horse.');
  assert.equal(steedWatchEntered(s, 'a', 'b', 0).event, undefined);
  s = line(s, 'You dismount the swift chestnut horse.', 'b', 60_000);
  const e = steedWatchEntered(s, 'b', 'c', 61_000);
  assert.equal(e.event, 'walked'); assert.deepEqual(e.state, { how: 'left', roomId: 'b' });
  assert.equal(line(e.state, 'A swift chestnut horse with you riding on her.').how, 'riding');
});

test('a visit: each command once, and all of it under one budget', () => {
  const v = new Visit('r', 3);
  assert.deepEqual([v.take('list'), v.take('list'), v.take('compare stats with thing'), v.take('exa orc'), v.take('exa rat')], [true, false, true, true, false]);
  assert.equal(v.left, 0);
});

test('steed: quit in the saddle or leading it, it stays in that room, and is his again when he mounts there (2026-12-30)', () => {
  const left: SteedWatch = { how: 'left', roomId: 'plain' };
  assert.deepEqual(steedWatchClosed({ how: 'riding' }, 'plain'), left);
  // (the game's quit has him dismount first)
  assert.deepEqual(steedWatchClosed(line({ how: 'riding' }, 'You dismount the swift chestnut horse.', 'plain'), 'plain'), left);
  assert.deepEqual(steedWatchClosed({ how: 'leading' }, 'plain'), left);
  // walked in ahead of it and gone before it came: it's in the room before
  assert.deepEqual(steedWatchClosed({ how: 'leading', owed: { from: 'road', at: 0 } }, 'plain'), { how: 'left', roomId: 'road' });
  // already left elsewhere, or never known: as it was
  assert.deepEqual(steedWatchClosed({ how: 'left', roomId: 'barn', behind: true }, 'plain'), { how: 'left', roomId: 'barn', behind: true });
  assert.deepEqual(steedWatchClosed({ how: 'unknown' }, 'plain'), { how: 'unknown' });
  // logged in elsewhere, walking about: still there; walked back and mounted: his
  let s = steedWatchEntered(left, undefined, 'inn', 1).state; assert.deepEqual(s, left);
  s = steedWatchEntered(s, 'inn', 'plain', 2).state; assert.equal(s.how, 'standing');
  assert.equal(line(s, 'You mount the swift chestnut horse.', 'plain').how, 'riding');
});
test('steed: given back at the stable it is not one left somewhere', () => {
  assert.ok(steedStabled('The tall male human says to you: Let me relieve you of your steed.'));
  assert.ok(!steedStabled("The tall male human says to you: You'll need to dismount first."));
});

test('steed: ridden up to a gate at speed, the new room told of just after "You start leading": no alarm (2026-12-31)', () => {
  let s: SteedWatch = { how: 'riding' };
  s = steedWatchEntered(s, 'farmland', 'grass', 1000).state;
  s = line(s, 'You dismount the swift chestnut horse.', 'grass', 1430);
  s = line(s, 'You start leading the swift chestnut horse.', 'grass', 1431);
  const e = steedWatchEntered(s, 'grass', 'gate', 1433);
  assert.equal(e.event, undefined);
  s = line(e.state, 'A swift chestnut horse comes galloping in from the south.', 'gate', 1435);
  assert.deepEqual(s, { how: 'leading' });
  assert.equal(steedWatchTick(s, 9000).event, undefined);
  // the same, and it really doesn't come: said five seconds on, and the room it was last in named
  const t = steedWatchTick(e.state, 7000);
  assert.equal(t.event, 'behind'); assert.equal(t.state.roomId, 'grass');
});
