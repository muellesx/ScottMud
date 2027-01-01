import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isImmortal, whoParts, parseWho, whoCards, whoFiltered, whoLine } from '../src/renderer/wholist';
import { dossierFromCommand, Players } from '../src/renderer/players';

// "who f" as the game gave it (Scar's logs, 2026-12-31 and before)
const REPLY = `There are 33 players in the game, of which 8 fit your selection.
Aethelred+ the Master Tinkerer of the 2nd degree, Devoted Novitiate of Sorcery and Faithful of Mishakal, veteran, male gnome
Lord Arman Kharas, Son of Hornfel, Liege of Faerun and Keeper of the Tablets of Fate, male dwarf
Proctor Cotillion the Rope, male human
Helix* the Denizen of Sshamath and Warrior Disciple of Selvetarm, the Champion of Lolth, hero, male drow
Sensei Lunatari the Assassin of Players and Dedicated Follower of Santetra, immortal, moonchild
Honourable Nerull the Maintenance-bot for the guilds: Vampires, Fire Knives and Warlocks, Fix-it repair-bot
Chancellor Santetra*+ the Keeper of Genesis and Archwizard of Domains, female imp
Scar the Lesser Apprentice of Sorcery and Accomplished Performer, adventurer, male human


Players in the realms who are not known to you:
Allandre    Dravian+    Kilrayne    Namara*     Res*        Vivienne*
Amaru       Enabegam+   Larimar     Pilin       Saintuana+  Yeren

  * linkdead, + newbie helper available for help/questions.`;

test('who f: those he knows, by name, markers read and taken off', () => {
  const w = parseWho(REPLY)!;
  assert.equal(w.total, 33);
  assert.deepEqual(w.known.map(k => k.name), ['Aethelred', 'Arman', 'Cotillion', 'Helix', 'Lunatari', 'Nerull', 'Santetra', 'Scar']);
  assert.deepEqual(w.known.filter(k => k.linkdead).map(k => k.name), ['Helix', 'Santetra']);
  assert.equal(w.known[6].title, 'Chancellor Santetra the Keeper of Genesis and Archwizard of Domains, female imp');
  // (a list of names only, and a line that came in among the reply)
  assert.equal(parseWho('There are 20 players in the game, of which 3 fit your selection.\nOden           Yanvar+        Cotillion'), null);
  assert.equal(whoLine('The smiling thoughtful male elf leaves the ship.'), null);
  assert.equal(parseWho('What?'), null);
});

test('a card: the name, the mortal level, and each title by itself; no gender or race', () => {
  const of = (name: string, title: string) => { const w = whoParts({ name, title }); return [w.name, w.level, ...w.titles]; };
  assert.deepEqual(of('Cotillion', 'Proctor Cotillion the Rope, male human'), ['Proctor Cotillion', null, 'Rope']);
  assert.deepEqual(of('Yanvar', 'Yanvar*+ Brockhouse, the Illuminate of Mellifluous Song and Grandmaster Gardener of Gont, champion, female hobbit'), ['Yanvar Brockhouse', 'champion', 'Illuminate of Mellifluous Song', 'Grandmaster Gardener of Gont']);
  assert.deepEqual(of('Seta', 'Seta the Master Tinkerer of the 5th degree, Devoted Novitiate of Sorcery, Bard of Renown and Famed Gardener of Gont, great adventurer, male gnome'),
    ['Seta', 'great adventurer', 'Master Tinkerer of the 5th degree', 'Devoted Novitiate of Sorcery', 'Bard of Renown', 'Famed Gardener of Gont']);
  assert.deepEqual(of('Drorik', 'Drorik of the Noldor of Imladris, the Enchantress of Ansalon, Aspirant of High Sorcery and Apprentice Minstrel, expert, female elf'),
    ['Drorik', 'expert', 'Of the Noldor of Imladris', 'Enchantress of Ansalon', 'Aspirant of High Sorcery', 'Apprentice Minstrel']);
  assert.deepEqual(of('Helix', 'Helix the Denizen of Sshamath, Extremely Well-Rounded Specialist and Free Agent of the Mercenary Guild and Learned Cabinboy of the High Seas, hero, male drow'),
    ['Helix', 'hero', 'Denizen of Sshamath', 'Extremely Well-Rounded Specialist and Free Agent of the Mercenary Guild', 'Learned Cabinboy of the High Seas']);
  assert.deepEqual(of('Alkor', 'Alkor the Beginner, male elf'), ['Alkor', 'beginner']);
  // (wizards)
  assert.deepEqual(of('Arman', 'Lord Arman Kharas, Son of Hornfel, Liege of Faerun and Keeper of the Tablets of Fate, male dwarf'), ['Lord Arman Kharas', null, 'Son of Hornfel', 'Liege of Faerun', 'Keeper of the Tablets of Fate']);
  assert.deepEqual(of('Cherek', 'Lady Cherek Whiteguard, The Liege of Web and Promotion, female human'), ['Lady Cherek Whiteguard', null, 'Liege of Web and Promotion']);
  assert.deepEqual(of('Nerull', 'Honourable Nerull the Maintenance-bot for the guilds: Vampires, Fire Knives and Warlocks, Fix-it repair-bot'), ['Honourable Nerull', null, 'Maintenance-bot for the guilds: Vampires, Fire Knives and Warlocks']);
  assert.deepEqual(of('Lunatari', 'Sensei Lunatari the Assassin of Players and Dedicated Follower of Santetra, immortal, moonchild'), ['Sensei Lunatari', 'immortal', 'Assassin of Players', 'Dedicated Follower of Santetra']);
});

test('the cards: only those in the game now, his own first; those met only by the list get a file', () => {
  const P = new Players(null);
  P.self = () => 'scar';
  P.tell('Oden', 'hello', true); P.whoKnows([{ name: 'Helix', title: 'Helix the Denizen of Sshamath, hero, male drow' }]);
  const w = parseWho(REPLY)!, on = P.whoKnows(w.known);
  assert.ok(!P.all.some(p => p.name === 'Scar')); // (his own entry comes from Players.own alone)
  assert.equal(P.find('Nerull')?.status, 'player');
  const cards = whoCards(P, { total: w.total, online: new Map(on.map(p => [p.id, { linkdead: p.name === 'Helix' }])) });
  assert.deepEqual(cards.map(c => c.p.name), ['Aethelred', 'Arman', 'Cotillion', 'Helix', 'Lunatari', 'Nerull', 'Santetra']);
  assert.deepEqual(whoCards(P, null), []);
  // (himself: before them all, so at the head of the mortals)
  P.own({ name: 'Scar', title: 'Scar the Chorister, adventurer', adjectives: 'narrow-eyed thin-faced', gender: 'male', race: 'human' });
  const all = whoCards(P, { total: w.total, online: new Map(P.whoKnows(w.known).map(p => [p.id, { linkdead: false }])) });
  assert.equal(all[0].p.name, 'Scar');
  assert.equal(all.filter(c => !isImmortal(c.p))[0].p.name, 'Scar');
  // (linkdead or not, it's the same title)
  P.setTitle(P.find('Oden')!, 'Oden* the Adept, male elf', 'who'); P.setTitle(P.find('Oden')!, 'Oden the Adept, male elf', 'who');
  assert.equal(P.find('Oden')!.notes.filter(n => n.kind === 'event').length, 0);
});

test('immortals and mortals, by the title line', () => {
  const w = parseWho(REPLY)!;
  assert.deepEqual(w.known.filter(isImmortal).map(k => k.name), ['Arman', 'Cotillion', 'Lunatari', 'Nerull', 'Santetra']);
  assert.ok(isImmortal({ name: 'Zed', title: 'Zed the Wanderer of Worlds, immortal, elf' }));
  assert.ok(!isImmortal({ name: 'Armageddon' }));
});

test('his own entry: a player like the others, from "exa me"', () => {
  const P = new Players(null), me = { name: 'Scar', title: 'Scar the Lesser Apprentice of Sorcery and Chorister, adventurer', adjectives: 'narrow-eyed thin-faced', gender: 'male', race: 'human' };
  const exa = ['You are a narrow-eyed thin-faced male human, presenting yourself as:', 'Scar the Lesser Apprentice of Sorcery and Chorister, adventurer, male human.', 'You have scars on your left leg and nose.',
    'You are wearing a bone flute and an ancient steel helm.', 'The salt marauder arrives.', 'You are riding a swift chestnut horse.', 'You are very tall and lean for a human.', 'You look like the image of perfection.', 'You are gagging.', '>'];
  const p = P.own(me, { lines: exa, roomId: 'r1' })!;
  assert.equal(P.find('Scar'), p); assert.equal(P.find('narrow-eyed thin-faced male human'), p);
  assert.equal(p.status, 'player'); assert.equal(p.title, `${me.title}, male human`);
  assert.deepEqual(p.looks[0].possessions, ['You are wearing a bone flute and an ancient steel helm.']);
  assert.ok(!/marauder/.test(p.looks[0].text) && /scars on your left leg/.test(p.looks[0].text));
  // (gagging or riding is no new look; other gear is)
  P.own(me, { lines: exa.filter(l => !/gagging|riding/.test(l)) }); assert.equal(p.looks.length, 1);
  P.own(me, { lines: exa.map(l => l.replace('an ancient steel helm', 'a straw hat')) }); assert.equal(p.looks.length, 2);
  // ("exa me" typed: no note that he was mentioned in it)
  dossierFromCommand(P, 'exa me', exa.join('\n'), 'r1', 'player', 'here'); assert.equal(p.notes.length, 0);
  P.own({ ...me, title: 'Scar the Lesser Apprentice of Sorcery and Accomplished Performer, adventurer' });
  assert.match(p.notes[0].text, /^Title changed:.*Accomplished Performer/);
  assert.equal(P.all.length, 1);
});

test('the buttons: offline, immortals, unknown, each adding its own when pushed in', () => {
  const P = new Players(null); P.self = () => 'scar';
  P.whoKnows([{ name: 'Oden', title: 'Oden the Adept, male elf' }]);
  const w = parseWho(REPLY)!;
  assert.deepEqual(w.unknown.map(u => u.name), ['Allandre', 'Dravian', 'Kilrayne', 'Namara', 'Res', 'Vivienne', 'Amaru', 'Enabegam', 'Larimar', 'Pilin', 'Saintuana', 'Yeren']);
  const now = { total: w.total, unknown: w.unknown, online: new Map(P.whoKnows(w.known).map(p => [p.id, { linkdead: false }])) };
  P.data.who.Zed = '2026-12-01T00:00:00Z';
  const of = (offline: boolean, immortals: boolean, unknown: boolean) => { const r = whoFiltered(P, now, { offline, immortals, unknown }); return [r.cards.map(c => c.p.name + (c.offline ? '-' : '')).join(' '), r.names.length, r.names.filter(n => n.offline).map(n => n.name).join(' ')]; };
  assert.deepEqual(of(false, false, false), ['Aethelred Helix', 0, '']);
  assert.deepEqual(of(false, true, false), ['Aethelred Arman Cotillion Helix Lunatari Nerull Santetra', 0, '']);
  assert.deepEqual(of(false, false, true), ['Aethelred Helix', 12, '']);
  assert.deepEqual(of(true, false, false), ['Aethelred Helix Oden-', 0, '']);
  assert.deepEqual(of(true, false, true), ['Aethelred Helix Oden-', 13, 'Zed']);
});
