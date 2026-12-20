import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderWords, learnWords, emptyLearnt } from '../src/renderer/itemwords';

test('item words: what worked is tried first next time, and the dropped adjectives are skipped on other items', () => {
  const l = emptyLearnt();
  const lamp = ['terra cotta oil-lamp', 'cotta oil-lamp', 'oil-lamp'];
  assert.deepEqual(orderWords(lamp[0], lamp, l), lamp);
  assert.ok(learnWords(lamp[0], ['terra cotta oil-lamp', 'cotta oil-lamp'], 'oil-lamp', l));
  assert.deepEqual(l.notAdj, ['terra', 'cotta']);
  assert.equal(orderWords(lamp[0], lamp, l)[0], 'oil-lamp');
  // another terra cotta thing: straight to the forms without those words
  const jug = ['terra cotta water jug', 'water jug', 'jug'];
  assert.deepEqual(orderWords(jug[0], jug, l), ['water jug', 'jug', 'terra cotta water jug']);
  // "X of Y" failures teach no adjectives
  assert.ok(learnWords('bowl of onion soup', ['bowl of onion soup'], 'onion soup', l));
  assert.deepEqual(l.notAdj, ['terra', 'cotta']);
  // first try worked: nothing new
  assert.ok(!learnWords('long sword', [], 'long sword', l));
  // a whole description dropped (a person taken for a thing): nothing learnt about adjectives
  const before = [...l.notAdj];
  learnWords('old male human sitting on the bench', ['old male human sitting on the bench'], 'bench', l);
  assert.deepEqual(l.notAdj, before);
});

import { itemNoun, itemNounAdj } from '../src/renderer/itemwords';
test('an item\'s simplest noun', () => {
  assert.equal(itemNoun('a helm with two short straight orange horns'), 'helm');
  assert.equal(itemNoun('suit of hardened leather armour'), 'armour');
  assert.equal(itemNoun('three suits of hardened leather armour'), 'armour');
  assert.equal(itemNoun('a pair of soft leather boots'), 'boots');
  assert.equal(itemNoun('black partisan'), 'partisan');
  assert.equal(itemNoun('stout black haversack (open)'), 'haversack');
  assert.equal(itemNoun('staff of the Medusa'), 'staff');
  assert.equal(itemNoun('bowl of onion soup'), 'soup');
  assert.equal(itemNounAdj('a helm with two short straight orange horns'), 'helm');
  assert.equal(itemNounAdj('suit of hardened leather armour'), 'leather armour');
  assert.equal(itemNounAdj('black partisan'), 'black partisan');
});
