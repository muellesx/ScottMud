import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movedLine } from '../src/renderer/passerby';
import { splitContents } from '../src/renderer/players';

test('steed (2026-12-25): its arrival is a movement, not someone in the room; ridden, the room lists it plainly', () => {
  assert.deepEqual(movedLine('A haughty sorrel horse comes galloping in from below.'), { who: 'A haughty sorrel horse', dir: 'in' });
  assert.deepEqual(movedLine('A haughty sorrel horse comes galloping in from the north.'), { who: 'A haughty sorrel horse', dir: 'in' });
  assert.deepEqual(movedLine('A haughty sorrel horse comes galloping in.'), { who: 'A haughty sorrel horse', dir: 'in' });
  assert.deepEqual(movedLine('A goblin arrives from the west.'), { who: 'A goblin', dir: 'in' });
  assert.equal(movedLine('A haughty sorrel horse and a feral dirty orc.'), null);
  assert.deepEqual(splitContents('A haughty sorrel horse with you riding on her and a grouchy dirty male orc.'), ['A haughty sorrel horse', 'a grouchy dirty male orc']);
  assert.deepEqual(splitContents('A haughty sorrel horse with you riding on her, a fierce broad-shouldered guard and a proud old guard.'), ['A haughty sorrel horse', 'a fierce broad-shouldered guard', 'a proud old guard']);
});
