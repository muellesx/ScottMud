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
