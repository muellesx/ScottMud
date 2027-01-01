import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alikeFaces, described, newFace, portraitPrompt, selfPerson, type Face } from '../src/renderer/playerpicture';
import { whoParts } from '../src/renderer/wholist';
import { Players, type Person } from '../src/renderer/players';

const of = (x: Partial<Person>): Person => ({ id: 'p1', descs: [], status: 'player', looks: [], notes: [], sightings: [], firstSeen: '', lastSeen: '', ...x });

test('never examined (Spundungus, 2026-12-31): the race he is now, his titles, and the weapon he was seen with', () => {
  const p = of({ name: 'Spundungus', descs: ['mysterious ageless male human'], title: 'Spundungus of the Hunterborn Tribe, the Infamous Death Master of the Army of Darkness, champion, male ogre',
    notes: [{ at: '', kind: 'document', by: 'auto', text: 'Spundungus lunges suddenly at the raging avenger with feeble precision, slashing it with his mithril crescent-moon axe! The latter appears amused.' }] });
  assert.ok(described(p));
  const q = portraitPrompt(p);
  assert.match(q, /Adventurer: mysterious ageless male ogre\. They are unmistakably an ogre/);
  assert.match(q, /Army of Darkness/);
  assert.match(q, /They fight with: mithril crescent-moon axe\./);
  assert.doesNotMatch(q, /human|travelling clothes/);
});

test('a portrait from an examine: what they look like, and exactly their gear; an examine that found no one is not one', () => {
  const look = { at: '', text: 'She is a stocky thoughtful female hobbit.\nShe is wearing a red cloak.', possessions: ['She is wearing a red cloak.'] };
  const q = portraitPrompt(of({ name: 'Yanvar', descs: ['stocky thoughtful female hobbit'], looks: [look, { at: '', text: 'You find no yanvar.', possessions: [] }] }));
  assert.match(q, /above all else to be seen in the picture: stocky thoughtful\./);
  assert.match(q, /waist up: She is wearing a red cloak\./);
});

test('someone known only by their title line: not painted unasked; asked, from their titles, gender and race', () => {
  const p = of({ name: 'Arman', title: 'Lord Arman Kharas, Son of Hornfel, Liege of Faerun and Keeper of the Tablets of Fate, male dwarf' });
  assert.ok(!described(p));
  assert.match(portraitPrompt(p), /Adventurer: male dwarf\. They are unmistakably a dwarf[\s\S]*Son of Hornfel/);
  assert.match(portraitPrompt(of({ name: 'Armageddon' })), /Adventurer: Armageddon\./);
});

test('the face: no two players alike, and the same again for the same player', () => {
  const all: Face[] = [];
  for (let i = 1; i <= 200; i++) { const f = newFace(`p${i}`, all); assert.ok(all.every(x => alikeFaces(f, x) <= 3), `p${i}`); all.push(f); }
  assert.ok(all.slice(0, 40).every((f, i) => all.slice(0, i).every(x => alikeFaces(f, x) <= 2)));
  assert.deepEqual(newFace('p7', []), newFace('p7', []));
  const P = new Players(null); P.tell('Oden', 'hello', true);
  const o = P.find('Oden')!, f = P.faceOf(o, newFace);
  assert.equal(P.faceOf(o, () => { throw new Error('given twice'); }), f);
});

test('the face: what the game says comes first, and nothing is invented over it', () => {
  const face = newFace('p1', []);
  const look = { at: '', possessions: [], text: 'She is a slight sleepy-eyed female elf.\nShe has scars on her left leg, right arm, forehead and left cheek.\nShe has pale skin.\nHer hair is long, black and frizzy.\nShe has bloodshot grey eyes.\nShe is tall and skinny for an elf.\nShe seems to be feeling very well.\nShe has traversed a decent amount of the donut.\nShe is wearing a striped grey wool scarf.' };
  const q = portraitPrompt(of({ name: 'Drorik', descs: ['slight sleepy-eyed female elf'], title: 'Drorik the Enchantress of Ansalon, expert, female elf', looks: [look] }), face);
  assert.match(q, /seen in the picture: slight sleepy-eyed\..*Scars on the forehead, left cheek\. She has pale skin\. Her hair is long, black and frizzy\. She has bloodshot grey eyes\./);
  assert.ok(![face.hair, face.brow, face.mark, face.beard].some(x => q.includes(x)));
  assert.ok(q.includes(face.face));
  assert.doesNotMatch(q, /donut|feeling very well|left leg/);
  // (nothing said of his face: five of his own; an elf has no beard)
  const bare = portraitPrompt(of({ name: 'Zed', descs: ['mysterious ageless male elf'], title: 'Zed the Wanderer, male elf' }), face);
  assert.ok([face.face, face.nose, face.brow, face.hair, face.mark].every(x => bare.includes(x)) && !bare.includes(face.beard));
  assert.match(bare, /from the waist up/);
});

test('Scar himself: his card, and his portrait from what the game says of him, with his own face', () => {
  const me = selfPerson({ name: 'Scar', title: 'Scar the Lesser Apprentice of Sorcery and Chorister, adventurer', adjectives: 'narrow-eyed thin-faced', gender: 'male', race: 'human', build: 'very tall and lean', scars: 'left leg, nose, left arm, left hand, forehead, left cheek and right cheek' },
    [{ place: 'head', name: 'ancient steel helm' }, { place: 'right hand', name: 'black longsword' }]);
  const w = whoParts(me);
  assert.deepEqual([w.name, w.level, ...w.titles], ['Scar', 'adventurer', 'Lesser Apprentice of Sorcery', 'Chorister']);
  const face = newFace('scar', []), q = portraitPrompt(me, face, true);
  assert.match(q, /from the waist up[\s\S]*Adventurer: narrow-eyed thin-faced male human\.[\s\S]*picture given is this same person[\s\S]*narrow-eyed thin-faced\. Scars on the nose, forehead, left cheek, right cheek\./);
  assert.match(q, /wearing an ancient steel helm\. He is wielding a black longsword in his right hand\./);
  assert.ok(!Object.values(face).some(x => q.includes(x)));
  assert.ok(portraitPrompt(me, face).includes(face.nose)); // (no picture of him yet: features of his own)
});
