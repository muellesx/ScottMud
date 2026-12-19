import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isChatPassthrough, isChatPassthroughSoFar } from '../src/shared/types';

test('chat lines that are game commands go to the game', () => {
  for (const t of ['n', 'S', ' ne ', 'u', 'd', 'kill orc', 'kill  big orc', 'KILL dwarf']) assert.ok(isChatPassthrough(t), t);
  for (const t of ['north of here?', 'kill', 'killing', 'what is n', 'nw please', 'describe this room', 'n\ns']) assert.ok(!isChatPassthrough(t), t);
  assert.ok(isChatPassthrough('look', ['look', 'l']));
  assert.ok(!isChatPassthrough('n', ['look']));
  assert.ok(isChatPassthrough('get all from corpse', ['get * from *']));
  assert.ok(!isChatPassthrough('a.b', ['a.c']), 'pattern punctuation is literal');
});

test('a game command is recognised while still being typed (wildcard patterns only)', () => {
  for (const t of ['kill o', 'kill orc', 'Kill big']) assert.ok(isChatPassthroughSoFar(t), t);
  for (const t of ['n', 'ne', 'kill', 'kill ', 'killing', ' kill orc', 'now what']) assert.ok(!isChatPassthroughSoFar(t), t);
});

test('a sentence typed at the game prompt is meant for Claude', async () => {
  const { meantForClaude } = await import('../src/shared/types');
  for (const t of ['what should I do next', 'is this sword better than mine?', "I'm lost, where is the bank", 'how do I get to Kalaman',
    'can you find the way to the docks', 'Claude, go sell the loot', 'maybe buy a lamp first', 'the orc keeps killing me',
    'should I wear the new helm?', 'any idea where the guild is',
    'after resting, take me back to to green oaks to buy food', 'take me to the sparkle church', 'starting here, follow the road to the ne and describe this whole area',
    'explore this town - do not leave the gates', 'once he is healed head back to the orc fort', 'go to the fortress', 'go back to the fortress', 'head over to sparkle', 'explore this town', 'find the adventurers guild']) assert.ok(meantForClaude(t), t);
  for (const t of ['n', 'look', 'get all', 'get sword from corpse', 'say what should I do next', "'is anyone here", 'ask guard about the bridge?',
    'tell yanvar how are you', 'give 10 copper coins to yanvar', 'put all in backpack', 'smile happily at yanvar', 'who', 'n;n;e',
    '\\what is this thing', '/codex', 'exa sword', 'kill the big orc', 'help', 'sell all but sword', 'keep all swords here', 'get all from corpse', 'put all herbs in jar', 'buy 10 cups of creamed oats', 'follow me',
    'say take me with you, friend', 'kill orc', 'show brush to carlsan', 'search for herbs', 'go north', 'go out', 'look at the sign']) assert.ok(!meantForClaude(t), t);
});

test('redirect: by what the game understands (mudlib commands, verbs it acted on, ones it said "What?" to)', async () => {
  const { meantForClaude } = await import('../src/shared/types');
  const learnt: Record<string, 'game' | 'rejected'> = { buy: 'game', pull: 'game', climb: 'game', dig: 'rejected' };
  const know = (v: string) => learnt[v];
  // commands the game knows, in their own forms
  for (const t of ['buy ticket to sparkle', 'pull the old lever', 'climb the old oak tree', 'introduce me to yanvar', 'put all herbs in jar', 'get sword from the backpack', 'kill the big ugly orc'])
    assert.ok(!meantForClaude(t, know), t);
  // a verb never seen, written like a command
  for (const t of ['knock on door', 'polish the brass bell']) assert.ok(!meantForClaude(t, know), t);
  // English, whatever the first word
  for (const t of ['dig a hole for me', 'polish this until it shines', 'go to the fortress', 'kill the orc, then rest a bit', 'buy all the food you can carry for the long road home'])
    assert.ok(meantForClaude(t, know), t);
});
