import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askWhich, gotten, itemNouns, mayAnswer, nth, pluralName, sameThing, splitOrdinal, studied } from '../src/renderer/naming';
import { plural } from '../src/renderer/plural';

test('naming: plurals as the game makes them (sys/global/language.c), refused in Scar\'s logs when wrong', () => {
  for (const [one, many] of [['potato', 'potatoes'], ['berry', 'berries'], ['leaf', 'leaves'], ['tooth', 'teeth'], ['key', 'keys'], ['moss', 'mosses'], ['knife', 'knives'], ['fungus', 'fungi'], ['fish', 'fish'], ['dwarf', 'dwarves'], ['staff', 'staffs'], ['torch', 'torches']]) assert.equal(plural(one), many, one);
  assert.equal(pluralName('black raspberry'), 'black raspberries');
  assert.equal(pluralName('green leaves'), 'green leaves'); // (never "leaveses")
  assert.equal(pluralName('fungus'), 'fungi');
  assert.equal(pluralName('bunch of leaves'), 'bunches of leaves');
  assert.equal(pluralName('second berry'), 'second berry', 'an ordinal is one thing');
});

test('naming: nouns only, and what else might answer to them', () => {
  assert.deepEqual(itemNouns('crude leather vest', ['leather vest', 'leather', 'jerkin']), ['vest', 'jerkin']);
  assert.deepEqual(itemNouns('strong ale', [], ['ale']), ['ale']);
  assert.equal(itemNouns('handful of small purple berries')[0], 'berries');
  assert.deepEqual(itemNouns('flask of oil', ['flask']), ['flask', 'oil']);
  assert.deepEqual(itemNouns('iron oil-lamp'), ['oil-lamp', 'lamp']);
  assert.equal(itemNouns('touristing card marked 2 (partly solved)')[0], 'card');
  assert.equal(itemNouns('silver mermaid ring', ['me'])[0], 'ring');
  for (const n of ['little black berry', '[black raspberry] little black berry', 'three handfuls of red berries', 'huckleberry']) assert.ok(mayAnswer(n, 'berry'), n);
  assert.ok(mayAnswer('longsword', 'sword'));
  assert.ok(!mayAnswer('polished scalemail', 'sword'));
});

test('naming: reading which thing the game means', () => {
  assert.equal(studied('You study the polished scalemail carefully.\nThis armour has been polished.'), 'polished scalemail');
  assert.equal(studied('Appraise what?'), null);
  assert.equal(gotten('You get eleven little black berries from your blue glass\nherb jar.'), 'eleven little black berries');
  assert.ok(sameThing('eleven little black berries', 'little black berry'));
  assert.ok(!sameThing('little black berry', 'little blue berry'));
  assert.ok(sameThing('handful of small dark green leav', 'handful of small dark green leaves'));
  assert.deepEqual(splitOrdinal('twelfth berry'), { n: 12, rest: 'berry' });
  assert.equal(splitOrdinal('black raspberry'), null);
  assert.equal(nth(20, 'berry'), null);
});

test('naming: the player\'s example, eleven black raspberries before the blackberries, counted one by one through the pile', async () => {
  const jar = [...Array(11).fill('black raspberry'), ...Array(8).fill('blackberry')];
  const ask = async (w: string) => { const o = splitOrdinal(w)!; return jar[o.n - 1] ? `You study the ${jar[o.n - 1]} carefully.` : 'Appraise what?'; };
  assert.equal((await askWhich('berry', ask, studied, x => sameThing(x, 'blackberry')))?.word, 'twelfth berry');
  assert.equal(await askWhich('berry', ask, studied, x => sameThing(x, 'strawberry')), null, 'none of them: nothing is done');
});
