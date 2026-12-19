import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuestBook, migrateQuests, questStage, questKnowhow, stepState } from '../src/renderer/quests';
import * as fs from 'node:fs';
import { Agent } from '../src/renderer/agent';
Agent.TYPING_SCALE = 0; // (typing time is tested on its own)
import { Mapper } from '../src/renderer/mapper';
import { DEFAULT_SETTINGS } from '../src/shared/types';

const orb = { id: 'r1', name: 'Tower of Realms' };

test('a re-listing updates the same quest; hints accumulate without duplicates', () => {
  let changes = 0;
  const qb = new QuestBook(null, () => changes++);
  const a = qb.save({ zone: 'Sparkle', number: '3', status: 'unsolved', listing: '3. ???', orbRoom: orb });
  assert.ok(a.created);
  assert.equal(a.quest.id, 'sparkle-3');
  const b = qb.save({ zone: 'sparkle', number: '3', hint: 'Seek the drowned bell beneath the lake.' });
  assert.equal(b.quest.id, a.quest.id);
  assert.equal(b.created, false);
  qb.save({ zone: 'Sparkle', number: '3', hint: 'Seek the drowned bell beneath the lake.' });
  assert.equal(qb.get(a.quest.id)!.hints.length, 1);
  assert.equal(qb.get(a.quest.id)!.status, 'unsolved', 'status kept when not given');
  qb.save({ quest_id: 'sparkle-3', status: 'solved', name: 'The Drowned Bell' });
  assert.equal(qb.get(a.quest.id)!.name, 'The Drowned Bell');
  assert.ok(changes >= 4);
  assert.throws(() => qb.save({ zone: 'Sparkle', hint: 'no number or name' }), /number .* or a name/);
  assert.throws(() => qb.save({ number: '9', hint: 'no zone' }), /Which zone/);
  assert.throws(() => qb.save({ quest_id: 'q99', hint: 'x' }), /No quest/);
});

test('leads: same lead again replaces it; room lookups and remapping', () => {
  const qb = new QuestBook(null);
  const { quest } = qb.save({ zone: 'Sparkle', number: '1' });
  qb.addLead(quest.id, { kind: 'npc', text: 'The fisherman lost his bell', roomId: 'r7', roomName: 'Pier', evidence: 'old', by: 'claude' });
  qb.addLead(quest.id, { kind: 'npc', text: 'the fisherman lost his  bell', roomId: 'r7', roomName: 'Pier', evidence: 'newer', by: 'claude' });
  assert.equal(quest.leads.length, 1);
  assert.equal(quest.leads[0].evidence, 'newer');
  assert.equal(qb.forRoom('r7').length, 1);
  qb.remapRoom('r7', 'r8', 'Long Pier');
  assert.equal(quest.leads[0].roomId, 'r8');
  assert.ok(qb.removeLead(quest.id, quest.leads[0].id));
  assert.equal(quest.leads.length, 0);
});

test('search finds quests by hint words', () => {
  const qb = new QuestBook(null);
  qb.save({ zone: 'Sparkle', number: '1', hint: 'The drowned bells toll beneath the lake.' });
  qb.save({ zone: 'Sparkle', number: '2', hint: 'A goblin chief hoards a silver key.' });
  assert.equal(qb.search('bell')[0].quest.number, '1');
  assert.equal(qb.search('silver keys')[0].quest.number, '2');
  assert.equal(qb.search('dragon').length, 0);
});

test('Claude\'s quest tools: save, lead, list, and room info shows the leads', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  const qb = new QuestBook(null);
  const agent = new Agent({
    config: () => DEFAULT_SETTINGS.agent, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => qb,
    send: () => -1, ask: async () => 'skip', onState: () => {}, notice: () => {},
  });
  // put the player in a room
  mapper.feedLine('Tower of Realms'); mapper.feedLine('A round chamber with glowing orbs.'); mapper.feedLine('There is one obvious exit: down.'); mapper.feedLine('> ', true);
  const here = mapper.current;
  assert.ok(here, 'mapper knows the room');
  await agent.handle('save_quest_source', { zone: 'Sparkle', orb: 'crystal orb', usage: 'list quests / hint <n>' });
  // at the zone's orb, the zone can be left out
  const saved = await agent.handle('save_quest', { number: '5', status: 'unsolved', hint: 'Find the lost ring.' }) as { quest_id: string };
  assert.equal(saved.quest_id, 'sparkle-5');
  await agent.handle('add_quest_lead', { quest_id: saved.quest_id, kind: 'clue', text: 'A ring is mentioned here', room_id: here!.id, evidence: 'You see a ring-shaped mark.' });
  const list = await agent.handle('list_quests', { status: 'open' }) as { quests: { quest_id: string; hint: string; zone: string }[]; zones: { zone: string; usage: string; total: number }[] };
  assert.equal(list.quests[0].hint, 'Find the lost ring.');
  assert.equal(list.quests[0].zone, 'Sparkle');
  assert.deepEqual([list.zones[0].zone, list.zones[0].usage, list.zones[0].total], ['Sparkle', 'list quests / hint <n>', 1]);
  await assert.rejects(agent.handle('list_quests', { zone: 'Nowhere' }), /No zone/);
  const room = await agent.handle('get_room', {}) as { quest_leads_here: { leads: string[] }[]; quest_orb: { orb: string } };
  assert.match(room.quest_leads_here[0].leads[0], /ring is mentioned/);
  assert.equal(room.quest_orb.orb, 'crystal orb');
  assert.equal((room.quest_orb as unknown as { zone: string }).zone, 'Sparkle');
  const q = await agent.handle('get_quest', { quest_id: saved.quest_id }) as { leads: { walk: string }[]; orb_room: { id: string } };
  assert.equal(q.leads[0].walk, 'you are here');
  assert.equal(q.orb_room.id, here!.id);
  // asked again with nothing new: just "unchanged" (and the walks); fresh, a new lead or a new conversation send it all
  const again = await agent.handle('get_quest', { quest_id: saved.quest_id }) as Record<string, any>;
  assert.ok(again.unchanged && !again.leads);
  assert.equal(Object.values(again.walks)[0], 'you are here');
  assert.ok(((await agent.handle('get_quest', { quest_id: saved.quest_id, fresh: true })) as any).leads);
  assert.ok(((await agent.handle('list_quests', { status: 'open' })) as any).unchanged);
  await agent.handle('add_quest_lead', { quest_id: saved.quest_id, kind: 'npc', text: 'The jeweller knows', room_id: here!.id, evidence: 'x' });
  assert.equal(((await agent.handle('get_quest', { quest_id: saved.quest_id })) as any).leads.length, 2);
  agent.newConversation();
  assert.ok(((await agent.handle('list_quests', { status: 'open' })) as any).quests);
});

test('the same quest number in two zones is two quests', () => {
  const qb = new QuestBook(null);
  qb.saveZone({ zone: 'Sparkle', orb: 'dark crystal orb', usage: 'quests / hint <n>', roomId: 'r1', roomName: 'Tower' });
  qb.saveZone({ zone: 'Kalad', orb: 'orb', usage: 'list / hint <n>', roomId: 'r9', roomName: 'Kalad tower' });
  const a = qb.save({ zone: 'Sparkle', number: '17', hint: 'one' });
  const b = qb.save({ zone: 'Kalad', number: '17', hint: 'two' });
  assert.notEqual(a.quest.id, b.quest.id);
  assert.deepEqual([a.quest.id, b.quest.id], ['sparkle-17', 'kalad-17']);
  // at an orb, the zone comes from the orb
  const c = qb.save({ number: '17', hint: 'three', orbRoom: { id: 'r9', name: 'Kalad tower' } });
  assert.equal(c.quest.id, 'kalad-17');
  assert.equal(qb.get('kalad-17')!.hints.length, 2);
  assert.equal(qb.get('kalad-17')!.orbRoomId, 'r9');
  assert.equal(qb.label(qb.get('sparkle-17')!), 'Sparkle #17: one');
  assert.deepEqual(qb.counts('kalad'), { total: 1, solved: 0, open: 1 });
});

test('the real v1 Sparkle library migrates: zone, readable ids, nothing lost', () => {
  const v1 = JSON.parse(fs.readFileSync('test/fixtures/quests-v1.json', 'utf8'));
  const old = Object.values(v1.quests) as { number: string; name?: string; hints: unknown[]; leads: unknown[]; status: string }[];
  const d = migrateQuests(v1);
  assert.equal(d.version, 2);
  assert.deepEqual(Object.keys(d.zones), ['sparkle']);
  assert.equal(d.zones.sparkle.name, 'Sparkle');
  assert.equal(d.zones.sparkle.orb, 'dark crystal orb');
  assert.match(d.zones.sparkle.usage!, /hint quest_number/);
  const qs = Object.values(d.quests);
  assert.equal(qs.length, old.length);
  assert.ok(qs.every(q => q.zone === 'sparkle' && q.id === `sparkle-${q.number}`));
  assert.equal(qs.reduce((n, q) => n + q.hints.length, 0), old.reduce((n, q) => n + q.hints.length, 0), 'hints kept');
  assert.equal(qs.reduce((n, q) => n + q.leads.length, 0), old.reduce((n, q) => n + q.leads.length, 0), 'leads kept');
  assert.ok(qs.every(q => q.leads.every(l => l.id.startsWith(q.id + '.'))), 'lead ids follow the quest id');
  assert.equal(d.quests['sparkle-1'].name, 'Orc Figurine');
  assert.ok(!('area' in d.quests['sparkle-1']));
  assert.deepEqual(migrateQuests(d), d, 'v2 loads as is');
  const qb = new QuestBook(v1);
  assert.equal(qb.zoneAtOrb('gOXK1P1')?.name, 'Sparkle');
  assert.equal(qb.label(qb.get('sparkle-1')!), 'Sparkle #1 Orc Figurine');
});

test('quest progress and know-how: stages, step states, and a checklist that adds up', () => {
  const book = new QuestBook(null);
  const { quest: q } = book.save({ zone: 'Sparkle', number: '12', hint: 'A goblin boy sobs for his love.' });
  assert.equal(questStage(q), 0);
  const bare = questKnowhow(q);
  assert.equal(bare.score, 10, 'only the hint');
  assert.equal(bare.level, 'none');
  book.save({ quest_id: q.id, summary: 'Help the boy win Marina.' });
  book.addLead(q.id, { kind: 'npc', text: 'The boy, in a small cave.', roomId: 'r1', by: 'claude' });
  book.addLead(q.id, { kind: 'step', text: 'Step 1 (done): ask the boy for ideas, get a letter.', by: 'claude' });
  book.addLead(q.id, { kind: 'step', text: 'Step 2 (started): give the letter to Marina.', by: 'claude' });
  assert.deepEqual(q.leads.filter(l => l.kind === 'step').map(stepState), ['done', 'current']);
  assert.equal(questStage(q), 1, 'researching');
  const k = questKnowhow(q);
  assert.equal(k.score, 10 + 10 + 15 + 15 + 20);
  assert.equal(k.level, 'good');
  const guided = questKnowhow(q, { guides: 2, readings: 0, places: 0, openQuestions: 1, giverKnown: false });
  assert.equal(guided.score, 70 + 20 - 5, 'a written guide counts; an open question takes a little off');
  book.save({ quest_id: q.id, status: 'solved' });
  assert.equal(questStage(q), 3);
  assert.equal(questKnowhow(q).level, 'solved');
});
