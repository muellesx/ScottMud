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

import { parseSaddlebag } from '../src/renderer/steed';
test('steed: "hpack" read, the table and the empty bag (2026-12-25)', () => {
  const table = `+-----------------------------------------------------------------------+
|                 Name                               | Category  | Qty. |
|                                                    |           |      |
| augmented mail hauberk                             | Torso     |    2 |
| curved scimitar                                    | Sword     |    1 |
+-----------------------------------------------------------------------+
> `;
  assert.deepEqual(parseSaddlebag(table), { bag: undefined, contents: [{ name: 'augmented mail hauberk', count: 2 }, { name: 'curved scimitar', count: 1 }] });
  assert.deepEqual(parseSaddlebag('  The leather saddlebag (open) is empty.\n> '), { bag: 'leather saddlebag', contents: [] });
  assert.equal(parseSaddlebag('What?'), null);
});

import { steedNeedLine, steedNeedFill } from '../src/renderer/steed';
test('steed: "hglance" levels (2026-12-25): its needs and how far gone', () => {
  assert.deepEqual(steedNeedLine('Your steed is very thirsty.'), { need: 'thirsty', word: 'very thirsty' });
  assert.deepEqual(steedNeedLine('> Your steed is hungry.'), { need: 'hungry', word: 'hungry' });
  assert.deepEqual(steedNeedLine('Your steed is not tired.'), { need: 'tired', word: 'not tired' });
  assert.deepEqual(steedNeedLine('Your steed is extremely tired.'), { need: 'tired', word: 'extremely tired' });
  assert.equal(steedNeedLine('Your steed is a haughty sorrel horse.'), null);
  const f = ['not thirsty', 'a bit thirsty', 'thirsty', 'very thirsty', 'extremely thirsty'].map(steedNeedFill);
  assert.ok(f.every((x, i) => i === 0 || x < f[i - 1]), 'each worse than the one before');
  assert.equal(f[0], 1);
});
