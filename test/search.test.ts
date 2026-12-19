import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Mapper } from '../src/renderer/mapper';
import { MapSearch, terms } from '../src/renderer/search';
import { Transcriber, isEvidenceCommand, isEmptyReply } from '../src/renderer/transcript';
import { DEFAULT_SETTINGS, TranscriptEntry } from '../src/shared/types';

function world() {
  const m = new Mapper(null, DEFAULT_SETTINGS.mapper);
  m.roomSeen({ name: 'A dusty chapel', desc: 'Pale light falls onto a stone altar. A faded tapestry covers the north wall.', exits: ['east'] });
  const chapel = m.current!;
  m.addFinding(chapel.id, { item: 'small silver key', description: 'Hidden under the altar cloth.', kind: 'item', revealedBy: 'search altar' });
  m.addFinding(chapel.id, { item: 'runes', description: 'They read: "Seek behind the weave."', kind: 'feature' });
  m.roomSeen({ name: 'The town square', desc: 'A busy square with a fountain.', exits: ['west', 'east'] }, 'east');
  const square = m.current!;
  m.roomSeen({ name: 'The market', desc: 'Stalls selling fish and fine cloth. A locksmith sells keys of every size.', exits: ['west'] }, 'east');
  const market = m.current!;
  m.data.rooms[market.id].notes = 'The old woman here wants her lost ring back.';
  const transcripts: TranscriptEntry[] = [
    { roomId: square.id, roomName: square.name, at: '', by: 'player', cmd: 'ask crier task', reply: 'The crier says: Find the brass bell that was stolen from the tower, and bring it to me.' },
    { roomId: chapel.id, roomName: chapel.name, at: '', by: 'claude', cmd: 'exa pew', reply: 'Someone has carved the letters "M + J" into the armrest.' },
  ];
  return { m, chapel, square, market, s: new MapSearch(() => m.data, () => transcripts) };
}

test('terms: lowercase, stop words out, light stemming', () => {
  assert.deepEqual(terms('The Keys were CARVED into stones'), ['key', 'carv', 'stone']);
  assert.deepEqual(terms('carved'), terms('carving'));
});

test('search: a finding ranks its room first, plurals match', () => {
  const { s, chapel, market } = world();
  const hits = s.search('silver key');
  assert.equal(hits[0].roomId, chapel.id);
  assert.match(hits[0].matches[0].snippet, /silver key/);
  assert.ok(hits.some(h => h.roomId === market.id), '"keys" in the market also matches');
  assert.equal(s.search('keys')[0].roomId === chapel.id || s.search('keys')[0].roomId === market.id, true);
});

test('search: recorded game text and notes are searchable', () => {
  const { s, square, market, chapel } = world();
  assert.equal(s.search('stolen bell')[0].roomId, square.id);
  assert.equal(s.search('stolen bell')[0].matches[0].label, '> ask crier task');
  assert.equal(s.search('lost ring')[0].roomId, market.id);
  assert.equal(s.search('M + J armrest')[0].roomId, chapel.id);
});

test('search: "phrases" must match exactly, -words exclude', () => {
  const { s, chapel, market } = world();
  assert.deepEqual(s.search('"behind the weave"').map(h => h.roomId), [chapel.id]);
  assert.deepEqual(s.search('"weave behind"'), []);
  assert.ok(!s.search('cloth -altar').some(h => h.roomId === chapel.id));
  assert.ok(s.search('cloth -altar').some(h => h.roomId === market.id));
});

test('search: index refreshes after invalidate', () => {
  const { s, m, square } = world();
  assert.deepEqual(s.search('gargoyle'), []);
  m.addFinding(square.id, { item: 'gargoyle', description: 'A stone gargoyle on the fountain.', kind: 'feature' });
  s.invalidate();
  assert.equal(s.search('gargoyle')[0].roomId, square.id);
});

test('evidence filter', () => {
  for (const c of ['exa altar', 'read sign', 'search here', 'ask carlsan task', 'push stone', 'look at tapestry', 'smell'])
    assert.ok(isEvidenceCommand(c), c);
  for (const c of ['n', 'look', 'say hi', 'tell bob x', 'kill rat', 'score', 'i', '/find x', 'enter'])
    assert.ok(!isEvidenceCommand(c), c);
  assert.ok(!isEvidenceCommand('climb tree', ['climb tree']), 'a listed exit is movement');
  assert.ok(isEmptyReply('You find no incense.'));
  assert.ok(isEmptyReply('What ?'));
  assert.ok(isEmptyReply('You bow.'));
  assert.ok(!isEmptyReply('You find a small silver key!'));
  assert.ok(!isEmptyReply('The runes read: "Seek behind the weave."'));
});

test('transcriber: records replies per room, waits for delayed search results, skips noise', async () => {
  const saved: TranscriptEntry[] = [];
  const t = new Transcriber(() => DEFAULT_SETTINGS.mapper.promptRegex, e => saved.push(e));
  const room = { id: 'r1', name: 'Chapel' };
  t.sent(1, 'exa altar', 'claude', room, []);
  t.line('A block of grey stone.', false); t.line('Runes are carved on it.', false); t.closed(1);
  t.sent(2, 'n', 'player', room, ['north']);
  t.line('Somewhere else.', false); t.closed(2);
  t.sent(3, 'exa incense', 'player', room, []);
  t.line('You find no incense.', false); t.closed(3);
  t.sent(4, 'search altar', 'player', room, []);
  t.line('You start to search altar.', false); t.closed(4);
  t.line('> A seagull cries.', false);
  t.line('You find a small silver key hidden under the cloth!', false);
  assert.deepEqual(saved.filter(e => !e.minor).map(e => [e.cmd, e.by, e.reply]), [
    ['exa altar', 'claude', 'A block of grey stone.\nRunes are carved on it.'],
    ['search altar', 'player', 'You start to search altar.\nA seagull cries.\nYou find a small silver key hidden under the cloth!'],
  ]);
  // "You find no incense." is kept for the room's full game text, but marked minor (not evidence); the move isn't kept
  assert.deepEqual(saved.filter(e => e.minor).map(e => e.cmd), ['exa incense']);
  assert.equal(t.forRoom('r1').length, 2);
  assert.equal(t.forRoom('r1', true).length, 3);
});

import { QuestBook as QB } from '../src/renderer/quests';
test('quest stand-in names: given once to quests without a name, used as the title; a real name wins', () => {
  const qb = new QB(null);
  qb.save({ zone: 'Sparkle', number: '12', hint: 'You reach out and place your hands on the black orb… an adolescent goblin boy sobs sadly.' });
  qb.save({ zone: 'Sparkle', number: '1', name: 'Orc Figurine' });
  assert.equal(qb.applyAliases({ 'sparkle-12': 'Goblin Boy\'s Love Letter', 'sparkle-1': 'Should not apply' }), 1);
  assert.equal(qb.title(qb.get('sparkle-12')!), 'Goblin Boy\'s Love Letter');
  assert.equal(qb.label(qb.get('sparkle-12')!), 'Sparkle #12 Goblin Boy\'s Love Letter');
  assert.equal(qb.title(qb.get('sparkle-1')!), 'Orc Figurine');
  assert.equal(qb.applyAliases({ 'sparkle-12': 'Other' }), 0, 'never overwrites');
  qb.save({ quest_id: 'sparkle-12', name: 'Love Letters' });
  assert.equal(qb.title(qb.get('sparkle-12')!), 'Love Letters');
  assert.equal(qb.search('love letter')[0].quest.id, 'sparkle-12');
});
