import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Library } from '../src/renderer/library';
import { Agent } from '../src/renderer/agent';
Agent.TYPING_SCALE = 0; // (typing time is tested on its own)
import { Mapper } from '../src/renderer/mapper';
import { QuestBook } from '../src/renderer/quests';
import { DEFAULT_SETTINGS, type TranscriptEntry } from '../src/shared/types';

test('library: files by domain then subject, reuses spellings, same title updates, append adds pages', () => {
  let changes = 0;
  const lib = new Library(null, () => changes++);
  const a = lib.save({ title: 'A History of Sparkle', domain: 'Sparkle', subject: 'History', pages: ['Page one.'], roomId: 'g1', roomName: 'Library' });
  assert.equal(a.id, 'sparkle/a-history-of-sparkle');
  const b = lib.save({ title: 'The Krynn Gods', domain: 'sparkle', subject: 'history', pages: ['Gods.'] });
  assert.equal(b.domain, 'Sparkle', 'domain spelt like the earlier book');
  assert.equal(b.subject, 'History');
  lib.save({ title: 'a history of sparkle', domain: 'Sparkle', pages: ['Page one, revised.'] });
  assert.equal(lib.all.length, 2, 'same title in the same domain updates the book');
  assert.deepEqual(lib.get(a.id)!.pages, ['Page one, revised.']);
  lib.save({ bookId: a.id, pages: ['Page two.'], append: true });
  assert.deepEqual(lib.get(a.id)!.pages, ['Page one, revised.', 'Page two.']);
  assert.throws(() => lib.save({ title: 'X', pages: ['t'] }), /domain/);
  assert.throws(() => lib.save({ title: 'X', domain: 'Krynn', pages: [] }), /text/);
  const tree = lib.tree();
  assert.deepEqual(tree.map(d => [d.domain, d.subjects.map(s => [s.subject, s.books.map(x => x.title)])]),
    [['Sparkle', [['History', ['a history of sparkle', 'The Krynn Gods']]]]]);
  assert.ok(changes > 0);
});

test('library: full-text search with a snippet, and rooms remapped on merge/delete', () => {
  const lib = new Library(null);
  lib.save({ title: 'Tales of the Pier', domain: 'Sparkle', subject: 'Poetry & Stories', roomId: 'g1', pages: ['Long ago a sailor lost\nhis silver key beneath\nthe third plank of the pier.'] });
  lib.save({ title: 'Guild Rules', domain: 'Sparkle', subject: 'Guilds & Clubs', pages: ['Members must pay dues.'] });
  const hits = lib.search('silver key');
  assert.equal(hits[0].book.title, 'Tales of the Pier');
  assert.match(hits[0].snippet, /silver key/);
  lib.remapRoom('g1', 'g2', 'West pier');
  assert.equal(lib.all[0].roomId, 'g2');
  assert.equal(lib.all[0].roomName, 'West pier');
  lib.remapRoom('g2', null);
  assert.equal(lib.all[0].roomId, undefined);
});

function rig(transcript: TranscriptEntry[]) {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Circulation desk', desc: 'Shelves of books.', exits: ['south'] });
  const lib = new Library(null);
  const agent = new Agent({
    config: () => DEFAULT_SETTINGS.agent, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => transcript, quests: () => new QuestBook(null), library: () => lib,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  return { agent, lib, mapper };
}

test('save_book copies the game\'s exact replies from the recording, in the order given', async () => {
  const at = new Date().toISOString();
  const e = (cmd: string, reply: string): TranscriptEntry => ({ roomId: 'x', roomName: 'x', at, by: 'claude', cmd, reply });
  const { agent, lib, mapper } = rig([e('read book', 'Chapter 1\n  The founding of Sparkle.'), e('exa shelf', 'Dusty.'), e('read page 2', 'Chapter 2\n  The great fire.')]);
  const r = await agent.handle('save_book', { title: 'Founding of Sparkle', domain: 'Sparkle', subject: 'History', commands: ['read book', 'read page 2'], summary: 'History.', keywords: ['fire'] }) as { book_id: string; pages: number };
  assert.equal(r.pages, 2);
  const b = lib.get(r.book_id)!;
  assert.deepEqual(b.pages, ['Chapter 1\n  The founding of Sparkle.', 'Chapter 2\n  The great fire.'], 'word for word, indentation kept');
  assert.equal(b.roomId, mapper.current!.id);
  assert.equal(b.source, 'read book, read page 2');
  await assert.rejects(agent.handle('save_book', { title: 'Y', domain: 'Sparkle', commands: ['read page 3'] }), /No recorded reply.*read page 3.*Recently recorded here: read book, exa shelf, read page 2/);
  const found = await agent.handle('list_books', { query: 'great fire' }) as { books: { book_id: string; matching_text: string }[] };
  assert.equal(found.books[0].book_id, r.book_id);
  assert.match(found.books[0].matching_text, /great fire/);
  const got = await agent.handle('get_book', { book_id: r.book_id }) as { text: string; walk_to_where_it_was_found: string };
  assert.match(got.text, /founding[\s\S]*great fire/);
  assert.equal(got.walk_to_where_it_was_found, 'you are here');
  const room = await agent.handle('get_room', {}) as { books_found_here: { title: string }[] };
  assert.equal(room.books_found_here[0].title, 'Founding of Sparkle');
});
