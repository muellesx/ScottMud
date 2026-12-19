import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDetritus } from '../src/renderer/detritus';

test('detritus: bones, rocks and broken leavings, unless something marks them out or a quest wants them', () => {
  for (const x of ['three orc thighbones', 'an orc skull', 'four orc jaws', 'a small grey rock', 'a broken thin shortsword', 'some rags']) assert.ok(isDetritus(x), x);
  for (const x of ['a smelly fur', 'a carved bone', 'a glowing stone', 'a short broad cutlass', 'a black diamond']) assert.ok(!isDetritus(x), x);
  assert.ok(!isDetritus('a dragon bone'), 'marked out');
  assert.ok(!isDetritus('an old bone', n => n.includes('old bone')), 'a quest wants it');
});
