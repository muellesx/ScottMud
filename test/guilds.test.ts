import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Guilds, KNOWN, titleParts } from '../src/renderer/guilds';

// (title lines from Scar's logs, 2026-12)
const G = new Guilds(null);
const of = (name: string, rest: string) => {
  const r = G.of({ name, title: `${name} ${rest}` })!;
  return [...(['racial', 'occupational', 'layman', 'craft'] as const).map(k => r.by[k]?.guild?.id ?? (r.by[k] ? `? ${r.by[k]!.title}` : null)), ...r.loose.map(x => `${x.title}: ${x.slots.join('/')}`)];
};

test('a title line: one title from each guild, in the game\'s order', () => {
  assert.deepEqual(of('Spundungus', 'of the Hunterborn Tribe, the Infamous Death Master of the Army of Darkness, Scarred Berserker of Cirath and Mythical Blacksmith, champion, male ogre'), ['hunterborn', 'army-of-darkness', 'cirath', 'blacksmiths']);
  assert.deepEqual(of('Spundungus', 'the Versatile Soldier of Fortune and Free Agent of the Mercenary Guild and Honored Precentor of the Canticles, champion, male human'), [null, 'mercenaries', 'minstrels', null]);
  assert.deepEqual(of('Dhez', 'the Denizen of Ched Nasad, Abjurer of Ansalon, Aspirant of High Sorcery and Apprentice Scholar of Polyphony, myth, male drow'), ['drow-cities', 'high-magic', 'minstrels', null]);
  assert.deepEqual(of('Bearhold', 'of the Bone Smasher, Merciless General of the Red Fang, the Lieutenant of the Army of Angmar and Legendary Pirate Lord of the High Seas, Subjugator for the Green Dragonarmy, myth, male goblin'), ['red-fang', 'angmar', 'pirates', null]);
  // (a racial title with no guild known to it, its own "the" before it)
  assert.deepEqual(of('Alorrana', 'the Savage Warrior of Barad-dur, the Lieutenant of the Army of Angmar and Legendary Pirate Lady of the High Seas, myth, female orc'), ['? Savage Warrior of Barad-dur', 'angmar', 'pirates', null]);
  assert.deepEqual(of('Seta', 'the Master Tinkerer of the 5th degree, Conjurer of Ansalon, Aspirant of High Sorcery, Bard of Renown and Famed Gardener of Gont, veteran, male gnome'), ['inventors', 'high-magic', 'minstrels', 'gardeners']);
  assert.deepEqual(of('Yanvar', 'Brockhouse, the Illuminate of Mellifluous Song and Grandmaster Gardener of Gont, champion, female hobbit'), ['hobbits', null, 'minstrels', 'gardeners']);
  assert.deepEqual(of('Scar', 'the Lesser Apprentice of Sorcery and Chorister, adventurer, male human'), [null, 'high-magic', 'minstrels', null]);
  assert.deepEqual(of('Helix', 'the Denizen of Sshamath and Warrior Disciple of Selvetarm, the Champion of Lolth, hero, male drow'), ['drow-cities', null, 'drow-gods', null]);
  assert.deepEqual(of('Alkor', 'the Beginner, male elf'), [null, null, null, null]);
});

test('a guild not known yet: its kind by where the title stands', () => {
  assert.deepEqual(of('Idi', 'the Gnome Mate and Untalented Initiate and Free Agent of the Mercenary Guild, beginner, female gnome'), ['? Gnome Mate', 'mercenaries', null, null]);
  assert.deepEqual(of('Helix', 'of the Noldor of Imladris, the Rising Swordsman, hero, male elf'), ['noldor', null, null, null, 'Rising Swordsman: occupational/layman/craft']);
  assert.deepEqual(of('Zed', 'the Devoted Novitiate of Sorcery, Keeper of Odd Things and Famed Gardener of Gont, hero, male elf'), [null, 'high-magic', '? Keeper of Odd Things', 'gardeners']);
});

test('no mortal player\'s title line', () => {
  for (const [n, t] of [['Arman', 'Lord Arman Kharas, Son of Hornfel, Liege of Faerun, male dwarf'], ['Alion', 'Alion son of Oin, bartender in the Rockfriend guild, veteran, male dwarf'], ['Dato', 'Dato ini Hayz, the expert barber of Fort Sybarus, sybarite expert, male gnome'],
    ['Lunatari', 'Sensei Lunatari the Assassin of Players and Dedicated Follower of Santetra, immortal, moonchild']]) assert.equal(titleParts(n, t), null, n);
});

test('titles seen, and one placed: every title that ends so is that guild\'s', () => {
  const g = new Guilds(null, undefined, () => '2026-12-31T00:00:00Z');
  g.saw('Helix', 'Helix the Denizen of Sshamath and Novice Raider of Shadows, hero, male drow');
  g.saw('Helix', 'Helix the Denizen of Sshamath and Initiate Raider of Shadows, hero, male drow');
  assert.deepEqual(g.unplaced().map(x => x.title), ['Novice Raider of Shadows', 'Initiate Raider of Shadows']);
  assert.throws(() => g.place('Raider of Shadows', 'Raiders of Shadows', 'player'), /kind/);
  const r = g.place('Raider of Shadows', 'Raiders of Shadows', 'player', 'layman');
  assert.equal(g.unplaced().length, 0); assert.equal(g.titlesOf(r).length, 2);
  assert.equal(new Guilds(JSON.parse(JSON.stringify(g.data))).of({ name: 'Helix', title: 'Helix the Denizen of Sshamath and Initiate Raider of Shadows, hero, male drow' })!.by.layman!.guild!.name, 'Raiders of Shadows');
  assert.equal(new Set(KNOWN.map(x => x.id)).size, KNOWN.length);
});
