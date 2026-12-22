import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Transcriber } from '../src/renderer/transcript';
import type { TranscriptEntry } from '../src/shared/types';

const room = { id: 'r1', name: 'Old Sparkle Road' };

test('an NPC\'s late answer is kept with Claude\'s question', async () => {
  const saved: TranscriptEntry[] = [];
  const t = new Transcriber(() => '^(?:> ?)+', e => saved.push(e));
  t.sent(1, 'ask man about church', 'claude', room, []);
  t.line('You ask the old man about the church.', false);
  t.closed(1);
  t.line('The old man tells you: It was built by the first settlers.', false);
  t.line('The old man tells you: Ask the priest about the bells.', false);
  assert.equal(saved.length, 0, 'still listening');
  await new Promise(r => setTimeout(r, 3300));
  assert.equal(saved.length, 1);
  assert.match(saved[0].reply, /first settlers[\s\S]*priest about the bells/);
});

test('the next command ends the conversation; the player\'s own "say" is not recorded', () => {
  const saved: TranscriptEntry[] = [];
  const t = new Transcriber(() => '^(?:> ?)+', e => saved.push(e));
  t.sent(1, 'say hello there', 'claude', room, []);
  t.line('You say: hello there', false);
  t.line('The innkeeper says to you: Welcome, traveller!', false);
  t.closed(1);
  t.sent(2, 'say hi bob', 'player', room, []);
  assert.equal(saved.length, 1, 'Claude\'s say finished when the next command went out');
  assert.match(saved[0].reply, /Welcome, traveller/);
  t.line('You say: hi bob', false);
  t.closed(2);
  assert.equal(saved.length, 1, 'player chat is not kept');
});

test('a list stopped at "-- More --" and finished by "a" (all the rest) is one reply (std/player/more.c)', () => {
  const saved: TranscriptEntry[] = [];
  const t = new Transcriber(() => '^(?:> ?)+', e => saved.push(e));
  const room = { id: 'gshop', name: "Ariel's Herb Shop" };
  t.sent(1, 'list', 'player', room, []);
  t.line('| 95  | adildra                        |   0 pc |   0 gc |   2 sc |   2 cc |', false);
  t.line('-- More -- 30/243 -- (<cr> t b r n a <num> q x !<cmd> h ?) -- ', true);
  t.closed(1);
  t.sent(2, 'a', 'player', room, []);
  t.line('| 600 | black potato                   |   0 pc |   0 gc |   6 sc |   0 cc |', false);
  t.line('> ', true);
  t.closed(2);
  const e = saved.find(x => x.cmd === 'list');
  assert.ok(e, 'the list is kept');
  assert.match(e!.reply, /adildra[\s\S]*black potato/);
  assert.doesNotMatch(e!.reply, /-- More --/);
  assert.ok(!saved.some(x => x.cmd === 'a'), '"a" is no command of its own');
});
