import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Links, passages } from '../src/renderer/links';
import { Correlator } from '../src/renderer/correlate';
import { Library } from '../src/renderer/library';
import { QuestBook } from '../src/renderer/quests';
import { Mapper } from '../src/renderer/mapper';
import { Agent } from '../src/renderer/agent';
Agent.TYPING_SCALE = 0; // (typing time is tested on its own)
import { DEFAULT_SETTINGS } from '../src/shared/types';

test('passages: paragraphs by blank lines, or by short sentence-ending lines and headings when the blanks were lost', () => {
  const lib = new Library(null);
  const a = lib.save({ title: 'A', domain: 'Sparkle', pages: ['First para line one\nline two.\n\nSecond para.'] });
  assert.deepEqual(passages(a).map(p => p.text), ['First para line one\nline two.', 'Second para.']);
  const wide = 'x'.repeat(70);
  const b = lib.save({ title: 'B', domain: 'Sparkle', pages: [`${wide}\n${wide}\nShort end.\n* Food\n------\n${wide}\nmore text here.\n`, 'Page two.'] });
  const ps = passages(b);
  assert.equal(ps[0].text, `${wide}\n${wide}\nShort end.`);
  assert.match(ps[1].text, /^\* Food\n------/);
  assert.equal(ps.at(-1)!.page, 2);
  assert.equal(ps.at(-1)!.ref, `passage:${b.id}#${ps.length}`);
});

test('links: one link per pair and kind, confirming a suggestion upgrades it, both sides see it, a book sees its passages\' links', () => {
  const lk = new Links(null);
  const s = lk.add({ a: 'passage:sparkle/ducks#1', b: 'quest:sparkle-2', kind: 'related', status: 'suggested', by: 'auto', shared: ['duck'] });
  assert.equal(lk.suggested.length, 1);
  const c = lk.add({ a: 'quest:sparkle-2', b: 'passage:sparkle/ducks#1', kind: 'hint_for', evidence: 'Sacrifice a duck at the shrine.' });
  assert.equal(c.id, s.id);
  assert.equal(c.status, 'confirmed');
  assert.equal(lk.all.length, 1);
  assert.equal(lk.forRef('book:sparkle/ducks').length, 1, 'the book gathers its passages\' links');
  assert.equal(lk.other(c, 'book:sparkle/ducks'), 'quest:sparkle-2');
  // a later suggestion never downgrades it
  lk.add({ a: 'passage:sparkle/ducks#1', b: 'quest:sparkle-2', kind: 'hint_for', status: 'suggested', by: 'auto' });
  assert.equal(lk.get(c.id)!.status, 'confirmed');
  lk.remapRoom('r1', 'r2');
  const q = lk.ask('What do the letters V and M mean?', ['room:r1']);
  lk.remapRoom('r1', 'r2');
  assert.deepEqual(lk.question(q.id)!.about, ['room:r2']);
  assert.equal(lk.ask('what do the letters V and M mean?').id, q.id, 'the same open question isn\'t added twice');
});

function world() {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'An orc family\'s home', desc: 'A dirty home with a rotting table.', exits: ['west'] });
  const home = mapper.current!;
  mapper.addFinding(home.id, { item: 'upset orc', kind: 'npc', description: 'Have you seen my figurine?! I lost it in the fortress when I was cleaning at the Belching Orc Bar.' });
  mapper.setSummary(home.id, 'An upset orc lost her figurine at the Belching Orc Bar.');
  const quests = new QuestBook(null);
  quests.save({ zone: 'Sparkle', number: '1', name: 'Orc Figurine', hint: 'An orc mother has lost her precious figurine somewhere in the fortress.' });
  quests.save({ zone: 'Sparkle', number: '2', name: 'Duck Sacrifice', hint: 'Bring a duck to the shrine.' });
  // a realistic amount of ordinary stuff, so rare words are rare
  const filler = ['road', 'forest', 'shop', 'square', 'bridge', 'river', 'hill', 'gate', 'tower', 'field', 'path', 'wall'];
  for (let i = 0; i < 1500; i++) {
    const w = filler[i % filler.length], v = filler[(i * 7) % filler.length];
    mapper.data.rooms[`f${i}`] = { id: `f${i}`, name: `A ${w}`, desc: `A quiet ${w} near the ${v}.`, exits: {}, x: 100 + i, y: 100, z: 0, sig: `f${i}`, visits: 1, summary: `Just a ${w} by the ${v}. Nothing here.` };
  }
  const library = new Library(null);
  const links = new Links(null);
  const cor = new Correlator({ map: () => mapper.data, quests: () => quests, library: () => library, links: () => links });
  return { mapper, quests, library, links, cor, home };
}

test('correlator: finds the book passage, quest and room that share names; ignores pairs already decided', () => {
  const { library, links, cor, home } = world();
  const b = library.save({ title: 'Orc Lore', domain: 'Sparkle', keywords: ['Belching Orc Bar', 'figurine'], pages: ['The orcs of the fortress drink at the Belching Orc Bar.\n\nEvery orc mother keeps a carved figurine of her children; losing one is a great shame.'] });
  cor.invalidate();
  const s = cor.suggest(`book:${b.id}`);
  const refs = s.map(x => x.ref);
  assert.ok(refs.includes('quest:sparkle-1'), JSON.stringify(s));
  assert.ok(refs.includes(`room:${home.id}`));
  assert.ok(!refs.includes('quest:sparkle-2'));
  assert.ok(s.every(x => x.from?.startsWith(`passage:${b.id}#`)));
  links.add({ a: s[0].from!, b: s[0].ref, kind: 'related', status: 'dismissed', by: 'player' });
  cor.invalidate();
  assert.ok(!cor.suggest(`book:${b.id}`).some(x => x.ref === s[0].ref), 'dismissed: not suggested again');
  assert.equal(cor.title('quest:sparkle-1'), 'Sparkle #1 Orc Figurine');
  assert.ok(cor.exists(`passage:${b.id}#2`));
  assert.ok(!cor.exists(`passage:${b.id}#9`));
});

test('Claude\'s tools: save_book offers connections; link with evidence; find_connections; open questions answered by a passage', async () => {
  const { mapper, quests, library, links, cor, home } = world();
  const agent = new Agent({
    config: () => DEFAULT_SETTINGS.agent, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests, library: () => library, links: () => links, correlator: () => cor,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  const saved = await agent.handle('save_book', { title: 'Orc Lore', domain: 'Sparkle', keywords: ['Belching Orc Bar', 'figurine'], text: 'The orcs of the fortress drink at the Belching Orc Bar.\n\nEvery orc mother keeps a carved figurine of her children; losing one is a great shame.' }) as any;
  assert.ok(saved.passages >= 2);
  const offer = saved.possible_connections.items as any[];
  assert.ok(offer.some(i => i.to.ref === 'quest:sparkle-1'));
  assert.equal(links.suggested.length, offer.length, 'kept as suggestions');
  const ls = await agent.handle('list_suggestions', {}) as any;
  assert.equal(ls.total, offer.length);
  assert.ok(ls.suggestions.some((x: any) => x.a.text?.includes('figurine') || x.b.text?.includes('figurine')));
  const q1 = offer.find(i => i.to.ref === 'quest:sparkle-1');
  await assert.rejects(agent.handle('link', { from: q1.from.ref, to: 'quest:sparkle-1', kind: 'hint_for' }), /evidence/);
  await agent.handle('link', { from: q1.from.ref, to: 'quest:sparkle-1', kind: 'hint_for', evidence: 'Every orc mother keeps a carved figurine' });
  assert.equal(links.get(q1.link_id)!.status, 'confirmed');
  for (const i of offer.filter(i => i !== q1)) await agent.handle('update_link', { link_id: i.link_id, status: 'dismissed' });
  assert.equal(links.suggested.length, 0);
  const quest = await agent.handle('get_quest', { quest_id: 'sparkle-1' }) as any;
  assert.equal(quest.connections.links[0].kind, 'hint_for');
  assert.match(quest.connections.links[0].with.title, /Orc Lore §/);
  const book = await agent.handle('get_book', { book_id: saved.book_id }) as any;
  assert.equal(book.connections.links[0].with.ref, 'quest:sparkle-1');
  const q = await agent.handle('add_question', { question: 'Where is the Belching Orc Bar?' }) as any;
  assert.deepEqual(q.about, ['An orc family\'s home']);
  const fc = await agent.handle('find_connections', { room_id: home.id }) as any;
  assert.equal(fc.open_questions[0].question, 'Where is the Belching Orc Bar?');
  await agent.handle('answer_question', { question_id: q.question_id, answer: 'In the orc fortress.', source: `passage:${saved.book_id}#1`, evidence: 'The orcs of the fortress drink at the Belching Orc Bar.' });
  assert.equal(links.question(q.question_id)!.status, 'answered');
  assert.equal(links.forRef(q.question_id)[0].kind, 'answers');
  const nm = await agent.handle('find_name', { name: 'Belching Orc Bar' }) as any;
  assert.ok(nm.total >= 2);
  await assert.rejects(agent.handle('link', { from: 'quest:nope', to: 'quest:sparkle-1', kind: 'related' }), /Nothing called/);
});

test('quest leads that point at a room are kept as links: added once, updated with the leads, dropped with them', () => {
  const { quests, links, home } = world();
  quests.addLead('sparkle-1', { kind: 'npc', text: 'The upset orc lost her figurine.', roomId: home.id, roomName: 'home', evidence: 'Have you seen my figurine?!', source: 'ask orc help', by: 'claude' });
  quests.addLead('sparkle-1', { kind: 'clue', text: 'no room for this one', by: 'claude' });
  assert.equal(links.syncLeads(quests.all), 1);
  const l = links.forRef('quest:sparkle-1')[0];
  assert.deepEqual([l.a, l.b, l.kind, l.status, l.evidence], [`room:${home.id}`, 'quest:sparkle-1', 'hint_for', 'confirmed', 'Have you seen my figurine?!']);
  assert.equal(links.syncLeads(quests.all), 0, 'not twice');
  quests.removeLead('sparkle-1', quests.get('sparkle-1')!.leads[0].id);
  links.syncLeads(quests.all);
  assert.equal(links.forRef('quest:sparkle-1').length, 0, 'gone with its lead');
});

test('correlator: kept up to date by what changed, it answers exactly as one built afresh (texts edited, a name added and dropped, a room gone)', () => {
  const w = world();
  const fresh = () => new Correlator({ map: () => w.mapper.data, quests: () => w.quests, library: () => w.library, links: () => w.links });
  const refs = () => [`room:${w.home.id}`, 'quest:sparkle-1', 'quest:sparkle-2', ...w.library.all.map(b => `book:${b.id}`)];
  const same = (why: string) => {
    w.cor.invalidate();
    const f = fresh();
    for (const r of refs()) assert.deepEqual(w.cor.suggest(r), f.suggest(r), `${why}: ${r}`);
    for (const r of refs()) assert.deepEqual(w.cor.namesIn(r).sort(), f.namesIn(r).sort(), `${why}: names in ${r}`);
    assert.deepEqual(w.cor.name('belching orc bar'), f.name('belching orc bar'), why);
  };
  same('at first');
  const b = w.library.save({ title: 'Orc Lore', domain: 'Sparkle', keywords: ['Belching Orc Bar', 'figurine'], pages: ['The orcs of the fortress drink at the Belching Orc Bar.\n\nEvery orc mother keeps a carved figurine of her children; losing one is a great shame.'] });
  same('a book added (new names)');
  w.quests.save({ zone: 'Sparkle', number: '2', name: 'Duck Sacrifice', hint: 'The orc mother at the Belching Orc Bar wants a duck for her figurine shrine.' });
  same('a quest\'s text edited');
  w.mapper.addFinding(w.home.id, { item: 'carved figurine shelf', kind: 'feature', description: 'An empty shelf where a figurine stood.' });
  same('a finding added (a new name, mentioned in old texts too)');
  w.library.remove(b.id);
  delete w.mapper.data.rooms.f3;
  same('a book and a room gone');
});
