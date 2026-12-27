import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpellbook, memorisedLine, memoriseRefusal, spellWord, memorisedIn } from '../src/renderer/spellbook';

// "read spellbook", as the game drew it (logs/2026-12-27-16-15-45.log)
const BOOK = `	                     ~~**~~  Scribed Spells  ~~**~~                    
	 ||||                              :                               |||| 
	 ||||   Spell:                     :    Description:               |||| 
	 ||||                              :                               |||| 
	 ||||   CANTRIPS:                  :    * 2 can be memorised *     |||| 
	 ||||   kampiunarcanis *           :    Read magic                 |||| 
	 ||||   suacovisp *                :    Wind whisper               |||| 
	 ||||   ................           :    ................           |||| 
	 ||||   riyitchikohk               :    Fool's curse               |||| 
	 ||||                              :                               |||| 
	 ||||   MINOR SPELLS:              :    * 1 can be memorised *     |||| 
	 ||||                              :                               |||| 
	 ||||                              :                               |||| 
	 ||||                              :                               |||| 
	 ||||_____________________________ : ______________________________|||| `;

test('spellbook: chapters, their limits, and which spells are memorised', () => {
  const b = parseSpellbook(BOOK, 'T')!;
  assert.deepEqual(b.chapters.map(c => [c.name, c.max, memorisedIn(c)]), [['cantrips', 2, 2], ['minor spells', 1, 0]]);
  assert.deepEqual(b.chapters[0].spells, [
    { name: 'kampiunarcanis', desc: 'Read magic', memorised: true },
    { name: 'suacovisp', desc: 'Wind whisper', memorised: true },
    { name: 'riyitchikohk', desc: "Fool's curse", memorised: false },
  ]);
  assert.equal(parseSpellbook('You open your spellbook.'), null);
});

test('spellbook: memorising, and its refusals said plainly', () => {
  assert.equal(memorisedLine('You memorise the spell suacovisp.'), 'suacovisp');
  assert.equal(memorisedLine('You memorise nothing.'), null);
  assert.match(memoriseRefusal('You already have memorised the maximum number of cantrips.\nUnmemorise a cantrip if you wish to memorise riyitchikohk.')!, /cantrip slot is taken/);
  assert.match(memoriseRefusal("That spell doesn't seem to be in your spellbook to memorise.")!, /one-word name/);
  assert.equal(spellWord('Suaco Visp'), 'suacovisp');
});

test('spellbook: what a spell is cast at, from its "Target:" line', async () => {
  const { targetKind, objectSlot } = await import('../src/renderer/spellbook');
  assert.equal(targetKind('Enemy'), 'living');
  assert.equal(targetKind('One object'), 'object');
  assert.equal(targetKind('Weapon'), 'object');
  assert.equal(targetKind('Self'), 'self');
  assert.equal(targetKind(undefined), undefined);
  assert.equal(objectSlot('Weapon held'), 'weapon');
  assert.equal(objectSlot('Item'), undefined);
});
