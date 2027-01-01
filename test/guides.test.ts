import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Guides, type GuideData, type Guide } from '../src/renderer/guides';
import { Agent } from '../src/renderer/agent';
Agent.TYPING_SCALE = 0;
import { Mapper } from '../src/renderer/mapper';
import { QuestBook } from '../src/renderer/quests';
import { DEFAULT_SETTINGS } from '../src/shared/types';

const APPLE = '     APPLE QUEST\n     (Thera - Questmaster)\n <*> ask thera task,\n  <*> (Farm House) 2w, climb\n      ladder, pick apple';
const entry = (id: string, title: string, zones: string[], text: string, quests: Guide['quests']): Guide => ({ id, title, page: id.split('/')[0], zones, url: 'https://example.com', text, quests });
const data: GuideData = { version: 1, site: 'Guide', url: '', fetchedAt: '', pages: [{ id: 'maps', url: '', text: 'Maps' }], entries: [
  entry('ansalon/apple-quest', 'APPLE QUEST', ['Ansalon', 'Krynn'], 'APPLE QUEST\n(Tarshir)\npush ladder west, pick apple', [{ id: 'krynn-9' }]),
  entry('earthsea/apple-quest', 'APPLE QUEST', ['Earthsea'], APPLE, [{ id: 'earthsea-10', likely: true }]),
  entry('earthsea/thera-apples', 'THERA', ['Earthsea'], 'THERA\ngive pie to thera', [{ id: 'earthsea-10' }]),
] };

test('guides: by quest (certain first), by words and by zone; an absent or other store is empty', () => {
  const G = new Guides(data);
  assert.deepEqual(G.forQuest('earthsea-10').map(x => [x.guide.id, x.likely]), [['earthsea/thera-apples', false], ['earthsea/apple-quest', true]]);
  assert.deepEqual(G.forQuest('krynn-1'), []);
  assert.equal(G.search('apple thera')[0].id, 'earthsea/apple-quest');
  assert.deepEqual(G.search('apples', 'krynn').map(g => g.id), ['ansalon/apple-quest']);
  assert.equal(G.search('', 'Earthsea').length, 2);
  assert.deepEqual(G.search('zebra'), []);
  assert.equal(new Guides(null).all.length, 0);
  assert.equal(new Guides({ version: 2, entries: [] }).data, null);
});

test('guides: Claude finds a quest\'s guide and ScottMud posts its exact text', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'A house', desc: 'A house.', exits: ['south'] });
  const quests = new QuestBook(null);
  quests.save({ zone: 'Earthsea', number: '10', alias: 'The Bad Apple', hint: 'an apple' });
  const posted: Guide[] = [], sent: string[] = [];
  const rig = (raw: unknown) => new Agent({
    config: () => DEFAULT_SETTINGS.agent, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests, guides: () => new Guides(raw), postGuide: g => posted.push(g),
    send: (c: string) => { sent.push(c); return -1; }, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  const agent = rig(data);
  const q = await agent.handle('get_quest', { quest_id: 'earthsea-10' }) as { guides: unknown };
  assert.deepEqual(q.guides, [{ guide_id: 'earthsea/thera-apples', title: 'THERA', match: 'certain' }, { guide_id: 'earthsea/apple-quest', title: 'APPLE QUEST', match: 'likely' }]);
  const f = await agent.handle('find_guides', { query: 'apple', zone: 'earthsea' }) as { guides: { guide_id: string; quests: { quest: string }[] }[] };
  assert.equal(f.guides[0].guide_id, 'earthsea/apple-quest');
  assert.match(f.guides[0].quests[0].quest, /Bad Apple/);
  const r = await agent.handle('post_guide', { guide_id: 'earthsea/apple-quest' }) as { text: string };
  assert.equal(posted.length, 1);
  assert.equal(posted[0].text, APPLE, 'word for word, its line breaks and spaces kept');
  assert.equal(r.text, APPLE);
  assert.deepEqual(sent, [], 'nothing goes to the game');
  await assert.rejects(async () => agent.handle('post_guide', { guide_id: 'nope' }), /find_guides/);
  await assert.rejects(async () => rig(null).handle('find_guides', {}), /No quest guides/);
});
