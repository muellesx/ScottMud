import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Players, PlayerWatcher, playerLike, descKey, possessionsIn, examSigns } from '../src/renderer/players';

function rig() {
  const P = new Players(null);
  P.self = () => 'scar';
  let room = 'r1';
  const w = new PlayerWatcher(() => P, () => room);
  const feed = (...lines: string[]) => { for (const l of lines) w.line(l, false, false); w.line('> ', false, true); };
  const roomText = (...contents: string[]) => { for (const l of contents) w.line(l, true, false); w.line('> ', false, true); };
  return { P, w, feed, roomText, go: (r: string) => { room = r; } };
}

test('player-like descriptions', () => {
  assert.ok(playerLike('A cheery leather-skinned male half-elf.'));
  assert.ok(playerLike('weather-beaten rugged male elf'));
  assert.ok(!playerLike('A gray hairy rat.'));
  assert.ok(!playerLike('A bulletin board.'));
  assert.equal(descKey('> The weather-beaten rugged male elf.'), 'weather-beaten rugged male elf');
});

test('dossier: seen in a room by description, then introduced, then examined (appearance and possessions, with history)', () => {
  const { P, feed, roomText, go } = rig();
  roomText('A bulletin board.', 'A long-bearded muscular male elf and a gray hairy rat.');
  assert.equal(P.tracked.length, 1);
  const p = P.tracked[0];
  assert.equal(P.label(p), 'long-bearded muscular male elf', 'the description stands in for a name');
  assert.equal(p.status, 'suspected');

  feed('The long-bearded muscular male elf introduces himself as:', 'Volin the Untalented Initiate and Free Agent of the Mercenary Guild, beginner, male elf.');
  assert.equal(p.name, 'Volin');
  assert.equal(P.label(p), 'Volin');
  assert.match(p.title!, /Mercenary Guild, beginner, male elf$/);
  assert.ok(p.notes.some(n => n.kind === 'event' && /Introduced/.test(n.text)));

  P.examined('volin', 'Volin the Untalented Initiate and Free Agent of the Mercenary Guild, beginner, male elf.\nHe is very short and very fat for an elf.\nHe is wielding a steel longsword in his right hand.\nHe is wearing a leather jerkin.', 'r1');
  assert.equal(p.looks.length, 1);
  assert.deepEqual(p.looks[0].possessions, ['He is wielding a steel longsword in his right hand.', 'He is wearing a leather jerkin.']);
  // the same again, only his mood changed: no new look
  P.examined('volin', 'Volin the Untalented Initiate and Free Agent of the Mercenary Guild, beginner, male elf.\nHe is very short and very fat for an elf.\nHe is wielding a steel longsword in his right hand.\nHe is wearing a leather jerkin.\nHe is smiling.', 'r1');
  assert.equal(p.looks.length, 1);
  // new gear: a new look, the old one kept
  go('r2');
  P.examined('volin', 'Volin the Untalented Initiate and Free Agent of the Mercenary Guild, beginner, male elf.\nHe is very short and very fat for an elf.\nHe is wielding a black axe in both hands.', 'r2');
  assert.equal(p.looks.length, 2);
  assert.deepEqual(p.looks[1].possessions, ['He is wielding a black axe in both hands.']);

  feed('Volin leaves north.');
  assert.equal(p.sightings.at(-1)!.how, 'left');
});

test('dossier: examining an unintroduced player files them; an NPC\'s written-out description doesn\'t', () => {
  const { P } = rig();
  assert.ok(P.examined('elf', 'He is a weather-beaten rugged male elf.\nHe is very short and very fat for an elf.\nHe looks handsome.', 'r1'));
  assert.equal(P.find('weather-beaten rugged male elf')!.looks.length, 1);
  assert.equal(P.examined('elf', 'This beautiful looking elf is the real estate agent of Genesis.\nShe is very short and very fat for an elf.', 'r1'), undefined);
  assert.equal(P.all.length, 1);
});

test('dossier: who confirms players; tells are interactions; your own name is never filed', () => {
  const { P, feed } = rig();
  feed('The ageless pointy-eared male elf introduces himself as:', 'Helix the Resourceful Professional and Free Agent of the Mercenary Guild, hero, male elf.');
  const helix = P.find('Helix')!;
  assert.equal(helix.status, 'likely', 'a player-shaped description and a player\'s title: likely, not certain (some NPCs have titles)');
  assert.equal(helix.statusWhy, 'player\'s title');
  feed('The bony wizened male elf introduces himself as:', 'Erathil the Sage.');
  assert.equal(P.find('Erathil')!.status, 'suspected', 'no player title: not settled');
  feed('There are 49 players in the game, of which 3 fit your selection.', 'Proctor Cotillion the Rope, male human', 'Scar the Apprentice, male goblin', '',
    'Players in the realms who are not known to you:', 'Aamon          Chanele        Helix          Nalfein        Wolverine+', 'Annika*        Dar            Kavalah        Odinson        Yanvar+');
  assert.equal(helix.status, 'player');
  assert.ok(P.data.who.Odinson && P.data.who.Wolverine);
  assert.equal(P.data.who.Scar, undefined);
  assert.equal(P.find('Scar'), undefined);

  feed('Helix chirps: Ok if you sign my book?');
  assert.deepEqual(helix.heard!.map(h => h.text), ['Helix chirps: Ok if you sign my book?'], 'speech goes to what they were heard saying');
  feed('Odinson tells you: Want to group up for the orc caves?');
  const o = P.find('Odinson')!;
  assert.equal(o.status, 'player');
  assert.match(o.notes[0].text, /Odinson told you: Want to group up/);
  feed('You tell Odinson: Sure, meet at the gate.');
  assert.equal(o.notes.length, 2);
});

test('dossier: an NPC introducing itself isn\'t filed; marking someone not a player sticks', () => {
  const { P, feed, roomText } = rig();
  feed('The adolescent goblin girl introduces herself as:', 'Marina the Apprentice, female goblin.');
  assert.equal(P.all.length, 0, 'not a player-shaped description, not in who');
  roomText('A slender beautiful female elf.');
  const agent = P.tracked[0];
  P.update(agent.id, { status: 'npc' }, 'player');
  roomText('A slender beautiful female elf.');
  assert.equal(P.tracked.length, 0);
  feed('There are 3 players in the game.', '', 'Players in the realms who are not known to you:', 'Bob');
  assert.equal(P.find('slender beautiful female elf')!.status, 'npc');
});

test('dossier: names in things read become notes; notes and merges', () => {
  const { P, feed } = rig();
  feed('The stocky grim male human introduces himself as:', 'Raxton the Bold, veteran, male human.');
  assert.deepEqual(P.mentionsIn('The book is old.\nRaxton says: sign it please', 'x', 'r1'), [], 'someone talking while you read isn\'t in the document');
  const hits = P.mentionsIn('1: Selling iron ore cheap   (Raxton)\n2: Beware the drow   (Kern)', '"exa board" in Boar\'s Head', 'r1');
  assert.deepEqual(hits.map(h => h.name), ['Raxton']);
  assert.equal(P.find('Raxton')!.notes.filter(n => n.kind === 'document').length, 1);
  P.mentionsIn('1: Selling iron ore cheap   (Raxton)', '"exa board" in Boar\'s Head', 'r1');
  assert.equal(P.find('Raxton')!.notes.filter(n => n.kind === 'document').length, 1, 'the same mention isn\'t added twice');

  const q = P.note('quiet slight male elf', 'Gave me a healing potion when I was nearly dead.', 'interaction', 'claude');
  assert.equal(q.status, 'suspected');
  // later we learn who that was
  const m = P.update(q.id, { name: 'Raxton' }, 'player');
  assert.equal(m, P.find('Raxton'));
  assert.ok(m.descs.includes('quiet slight male elf'));
  assert.ok(m.notes.some(n => /healing potion/.test(n.text)));
  assert.equal(P.all.length, 1);
});

test('possessions', () => {
  assert.deepEqual(possessionsIn('He is tall.\nHe is wearing a cloak, a helm.\nShe is holding a torch.\nHe looks fine.'), ['He is wearing a cloak, a helm.', 'She is holding a torch.']);
});

test('linking identified players in game text by name and description', async () => {
  const { PlayerLinker } = await import('../src/renderer/players');
  const { P, feed, roomText } = rig();
  feed('The ageless pointy-eared male elf introduces himself as:', 'Helix the Resourceful Professional and Free Agent of the Mercenary Guild, hero, male elf.');
  roomText('A slender beautiful female elf.'); // suspected only: not linked
  const L = new PlayerLinker(() => P);
  const id = P.find('Helix')!.id;
  const t = 'Helix smiles. An ageless pointy-eared male elf waves. The slender beautiful female elf frowns. The helix spins in darkness.';
  const spans = L.find(t);
  assert.deepEqual(spans.map(s => t.slice(s.start, s.end)), ['Helix', 'ageless pointy-eared male elf']);
  assert.ok(spans.every(s => s.id === id));
  assert.deepEqual(new PlayerLinker(() => P).find('Scar arrives.'), []);
  feed('There are 3 players in the game.', '', 'Players in the realms who are not known to you:', 'Bob');
  P.update(P.find('slender beautiful female elf')!.id, { status: 'player' }, 'player');
  assert.equal(L.find(t).length, 2, 'cached until told the dossier changed');
  L.dirty();
  assert.equal(L.find(t).length, 3);
});

// examine replies from the session logs
const SAURIAN = `He is a lithe brown-eyed male saurian.
He has scars on his left leg, nose, left arm, right arm, left hand, right hand, forehead, left cheek and right cheek.
He is a Grandmaster Gardener of Gont.
He has the air of one who is experienced in many things.
His hands have devastating claws.
He has sparkling amber brown eyes.
He is wailing in agony.
He is short and of normal width for a saurian.
He looks like the image of perfection.
He seems to be feeling very well.
He is the brother of Rime.
He is wearing a golden scabbard.`;
const CAPTAIN = `He is a weather-beaten rugged male elf.
He is very short and very fat for an elf.
He looks handsome.
He seems to be feeling very well.
He is smiling happily.`;

test('examine signs: a character\'s examine scores high, a ship captain\'s nothing', () => {
  const kinds = examSigns(SAURIAN).map(x => x.kind);
  for (const k of ['scars', 'experience', 'eyes or hair', 'family', 'details']) assert.ok(kinds.includes(k), k);
  assert.deepEqual(examSigns(CAPTAIN), []);
  assert.deepEqual(examSigns('He is a young male human.\nHe is wearing a newbie pin.\nHe looks fine.').map(x => x.kind), ['newbie pin']);
});

test('likely players: examining them, a changed description, and talking with you', () => {
  const { P, feed, roomText } = rig();
  roomText('A lithe brown-eyed male saurian.', 'A weather-beaten rugged male elf.');
  P.examined('saurian', SAURIAN, 'r1');
  const s = P.find('lithe brown-eyed male saurian')!;
  assert.equal(s.status, 'likely');
  assert.ok(P.confidence(s) >= 90);
  P.examined('elf', CAPTAIN, 'r1');
  const cap = P.find('weather-beaten rugged male elf')!;
  assert.equal(cap.status, 'suspected');
  assert.equal(P.confidence(cap), 20);

  // a guild-changed description isn't filed when seen, but an examine that shows a character is
  assert.ok(P.examined('dwarf', 'He is a grim tattooed dwarven warrior of the Axe.\nHe has scars on his nose.\nHe has the air of one who has seen many battles.', 'r1'));
  assert.equal(P.find('grim tattooed dwarven warrior of the axe')!.status, 'likely');
  // and introduced: "presenting himself as" gives the name too
  P.examined('elf', 'He is a quiet slender male elf, presenting himself as:\nTarn the Wanderer, champion, male elf.\nHe has scars on his left cheek.\nHe has the air of one who is experienced.', 'r1');
  assert.equal(P.find('Tarn')?.status, 'likely');

  // the captain's patter, over and over, pulls him down; someone answering you pushes them up
  for (let i = 0; i < 3; i++) feed('The weather-beaten rugged male elf howls: Welcome to Genesis ShipLines!');
  assert.ok(P.confidence(cap) < 20);
  roomText('A cheery leather-skinned male half-elf.');
  const h = P.find('cheery leather-skinned male half-elf')!;
  feed('You say: hullo');
  feed('The cheery leather-skinned male half-elf chirps: Hello, Scar.');
  assert.equal(h.status, 'suspected', 'a polite NPC greets you by name too');
  feed('You say: going to the orc caves?');
  feed('The cheery leather-skinned male half-elf says: yes, want to come');
  feed('You say: when?');
  feed('The cheery leather-skinned male half-elf says: now lol');
  feed('The cheery leather-skinned male half-elf murmurs: And lead a life of woe, but not forsake');
  assert.equal(h.status, 'likely', P.confidence(h) + ' ' + JSON.stringify(h.signs));
  assert.deepEqual(h.signs!.map(x => x.kind).sort(), ['answered you', 'answered you', 'talks like a person', 'talks like a person', 'used your name'], 'the third answer and the verse don\'t add more');
  // an NPC answering in tidy sentences stays suspected
  roomText('A plump red-faced male hobbit.');
  feed('You say: hello');
  feed('The plump red-faced male hobbit howls: Welcome to the McCroissant bakery!');
  assert.equal(P.find('plump red-faced male hobbit')!.status, 'suspected');
});

test('identity: gender, race and level from how they introduced themselves, else from their look', async () => {
  const { identity } = await import('../src/renderer/players');
  const base = { id: 'p1', descs: ['stocky thoughtful female hobbit'], status: 'player', looks: [], notes: [], sightings: [], firstSeen: '', lastSeen: '' } as any;
  assert.deepEqual(identity({ ...base, title: 'Yanvar Brockhouse, the Illuminate of Mellifluous Song and Grandmaster Gardener of Gont, champion, female hobbit' }), { gender: 'female', race: 'hobbit', level: 'champion' });
  assert.deepEqual(identity({ ...base, title: 'Volin the Untalented Initiate, beginner, male half-elf' }), { gender: 'male', race: 'half-elf', level: 'beginner' });
  assert.deepEqual(identity(base), { gender: 'female', race: 'hobbit' });
});

test('the who list keeps a known player\'s whole title, and a changed one is noted', () => {
  const P = new Players(null);
  const p = P.tell('Santetra', 'hi', true) as unknown; void p;
  const w = new PlayerWatcher(() => P, () => undefined);
  for (const l of ['There are 49 players in the game, of which 3 fit your selection.', 'Chancellor Santetra+ the Keeper of Genesis and Archwizard of Domains, female imp']) w.line(l, false, false);
  const s = P.find('Santetra')!;
  assert.equal(s.title, 'Chancellor Santetra the Keeper of Genesis and Archwizard of Domains, female imp');
  assert.equal(s.titleFrom, 'who');
  P.whoTitle('Santetra', 'Chancellor Santetra the Keeper of Genesis, female imp');
  assert.ok(s.notes.some(n => n.text.startsWith('Title changed')));
});

const LUNATARI = `Lunatari is a pale shadowy moonchild wizard, presenting himself as:
Sensei Lunatari the Assassin of Players and Dedicated Follower of Santetra, immortal, moonchild.
He has scars on his left leg, nose, forehead, left cheek and right cheek.
He has pale skin.
He has intense ember red eyes.`;
test('a wizard examined, by name and with no gender (2026-12-16: Lunatari, lost in the rebuild of the 19th)', () => {
  const P = new Players(null), p = P.examined('lunatari', LUNATARI, 'r1')!;
  assert.equal(p.name, 'Lunatari'); assert.equal(p.status, 'player');
  assert.deepEqual(p.descs, ['pale shadowy moonchild wizard']);
  assert.equal(p.title, 'Sensei Lunatari the Assassin of Players and Dedicated Follower of Santetra, immortal, moonchild');
  assert.equal(p.looks.length, 1);
  // (an NPC that presents itself the same way still gets no entry)
  assert.equal(P.examined('nygel', "Nygel is an entertaining dark-eyed human, presenting himself as:\nNygel icu Atrei, the Mummer of Sybarus, Sybarite, male human.\nHe has scars on his nose.\nHe has the air of one who is experienced in many things."), undefined);
});

test('put back from an older Codex: what is missing, once', () => {
  const P = new Players(null); P.whoKnows([{ name: 'Lunatari', title: 'Sensei Lunatari the Assassin of Players, immortal, moonchild' }]);
  const was = { descs: ['pale shadowy moonchild wizard'], looks: [{ at: '2026-12-16T18:23:47.813Z', text: LUNATARI, possessions: [] }], notes: [{ at: '2026-12-16T17:49:34.764Z', kind: 'interaction' as const, text: 'Asked whether Scar was a bot.', by: 'claude' as const }] };
  const p = P.restore('Lunatari', was); P.restore('Lunatari', was);
  assert.equal(P.all.length, 1); assert.equal(p.looks.length, 1); assert.equal(p.notes.length, 1); assert.equal(p.firstSeen, '2026-12-16T17:49:34.764Z');
});
