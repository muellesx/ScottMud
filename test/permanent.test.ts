import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyPermanent, loginInventory, permanentWhy, refusedItem, noteRefusal, mark, sameItem } from '../src/renderer/permanent';

test('permanent: back at every login, never bought or looted', () => {
  const p = emptyPermanent();
  const inv = (...names: [string, string][]) => loginInventory(p, names.map(([name, category]) => ({ name, category })));
  inv(['bone flute', 'clothes'], ['magic map', 'other'], ['cutlass', 'wielded'], ['onion', 'food']);
  inv(['bone flute', 'clothes'], ['glowing magic map', 'other'], ['cutlass', 'wielded'], ['onion', 'food']);
  assert.equal(permanentWhy(p, 'bone flute', 'clothes', false), null, 'two logins is too few');
  inv(['bone flute', 'clothes'], ['glowing magic map', 'other'], ['onion', 'food']);
  inv(['bone flute', 'clothes'], ['magic map', 'other'], ['cutlass', 'wielded'], ['onion', 'food']);
  assert.equal(permanentWhy(p, 'bone flute', 'clothes', false), 'every login');
  assert.equal(permanentWhy(p, 'glowing magic map', 'other', false), 'every login', 'named with or without its adjective');
  assert.equal(permanentWhy(p, 'cutlass', 'wielded', false), null, 'missing at a login');
  assert.equal(permanentWhy(p, 'onion', 'food', false), null, 'food never');
  assert.equal(permanentWhy(p, 'bone flute', 'clothes', true), null, 'bought, looted or picked up: recoverable, not permanent');
  mark(p, 'bone flute', false);
  assert.equal(permanentWhy(p, 'bone flute', 'clothes', false), null, 'the player\'s word wins');
  mark(p, 'cutlass', true);
  assert.equal(permanentWhy(p, 'cutlass', 'wielded', true), 'yours');
});

test('permanent: the game refusing to let it go', () => {
  assert.equal(refusedItem('You cannot drop the bone flute.'), 'bone flute');
  assert.equal(refusedItem("You can't sell your magic map."), 'magic map');
  assert.equal(refusedItem('The magic map refuses to leave you.'), 'magic map');
  assert.equal(refusedItem('The bone flute cannot be dropped.'), 'bone flute');
  assert.equal(refusedItem('You drop the bone flute.'), null);
  const p = emptyPermanent();
  noteRefusal(p, 'Bone flute');
  assert.equal(permanentWhy(p, 'bone flute', 'clothes', true), 'refused');
  assert.ok(sameItem('glowing magic map', 'magic map') && !sameItem('map', 'magic map x'));
});

test('quest items: handed over by an NPC, or named by an unsolved quest', async () => {
  const { questWhy, markQuest } = await import('../src/renderer/permanent');
  const p = emptyPermanent();
  const texts = [{ quest: "Carlsan's final task", text: "Carlsan gave a checklist of three questmasters; get each to check their part." }];
  assert.deepEqual(questWhy(p, 'iron ring', ['old fortune teller'], false, texts), { why: 'given', quest: 'old fortune teller' });
  assert.deepEqual(questWhy(p, 'checklist', [], false, texts), { why: 'named', quest: "Carlsan's final task" });
  assert.equal(questWhy(p, 'checklist', [], true, texts), null, 'bought: not a quest item by name alone');
  assert.equal(questWhy(p, 'list', [], false, texts), null, 'whole names only');
  assert.equal(questWhy(p, 'steel sword', [], false, texts), null);
  markQuest(p, 'steel sword', true);
  assert.deepEqual(questWhy(p, 'steel sword', [], false, texts), { why: 'yours' });
  markQuest(p, 'iron ring', false);
  assert.equal(questWhy(p, 'iron ring', ['old fortune teller'], false, texts), null);
});
