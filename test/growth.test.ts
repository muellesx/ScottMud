import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuestBook } from '../src/renderer/quests';
import { GrowthWatch } from '../src/renderer/growth';

test('blocked quests: flagged to look at again when Scar grows, trains, gets the item, or the quest it waits on is solved', () => {
  const book = new QuestBook(null);
  const lift = book.save({ zone: 'Sparkle', number: '1', name: 'Boulder' }).quest;
  const climb = book.save({ zone: 'Sparkle', number: '2', name: 'Cliff' }).quest;
  const rope = book.save({ zone: 'Sparkle', number: '3', name: 'Well' }).quest;
  const after = book.save({ zone: 'Sparkle', number: '4', name: 'Sequel' }).quest;
  const notes: string[] = [];
  const g = new GrowthWatch(() => book, why => notes.push(why));
  g.onStatus({ strength: 'weak', level: 'apprentice', race: 'human' });
  assert.equal(notes.length, 0, 'the first status is just remembered');
  book.block(lift.id, { kind: 'stat', what: 'strength', reason: 'Too weak to lift the boulder.', baseline: g.baseline('stat', 'strength'), by: 'claude' });
  book.block(climb.id, { kind: 'skill', what: 'climb', reason: 'Can\'t climb the cliff.', by: 'claude' });
  book.block(rope.id, { kind: 'item', what: 'rope', reason: 'Needs a rope.', by: 'player' });
  book.block(after.id, { kind: 'quest', what: rope.id, reason: 'Comes after the well quest.', by: 'claude' });
  assert.equal(lift.blocked![0].baseline, 'weak');
  assert.ok(book.isBlocked(lift) && !book.needsRecheck(lift));

  g.onStatus({ dexterity: 'deft' });
  assert.ok(!book.needsRecheck(lift), 'another stat');
  g.onStatus({ strength: 'feeble' });
  assert.ok(book.needsRecheck(lift));
  assert.match(lift.blocked![0].recheck!.why, /strength changed: weak → feeble/);
  book.stillBlocked(lift.id, undefined, 'feeble');
  assert.ok(book.isBlocked(lift) && !book.needsRecheck(lift));
  assert.equal(lift.blocked![0].baseline, 'feeble');

  g.onCommand('learn climb'); g.onLine('You learn a bit more about climbing.');
  assert.ok(book.needsRecheck(climb));
  g.onLine('You buy a sturdy rope.');
  assert.ok(book.needsRecheck(rope));
  book.unblock(rope.id);
  assert.ok(!book.isBlocked(rope));
  book.onRecheck = why => notes.push(why);
  book.save({ quest_id: rope.id, status: 'solved' });
  assert.ok(book.needsRecheck(after), 'the quest it waited on is solved');
  assert.equal(notes.length, 4);
});

test('a refused lesson flags nothing', () => {
  const book = new QuestBook(null);
  const q = book.save({ zone: 'Sparkle', number: '1', name: 'Cliff' }).quest;
  book.block(q.id, { kind: 'skill', what: 'climb', reason: 'Can\'t climb.', by: 'claude' });
  const g = new GrowthWatch(() => book, () => {});
  g.onCommand('learn climb'); g.onLine('You cannot learn that here.');
  assert.ok(!book.needsRecheck(q));
});
