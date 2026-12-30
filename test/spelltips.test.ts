import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copiedLine, spellEffectOf, readScroll, spellRow, spellSlots, spellTip } from '../src/renderer/spelltips';
import { spellDrawing } from '../src/renderer/spellicons';

// "help sohm …", as the game drew them (Scar's logs, 2026-12-27 and -29)
const SPRAY = `You flip through your spellbook and read the notes pertaining to Bakmadaingis.
          _______________________________________________   _____
      .-/|      ~~**~~      ~~**~~      ~~**~~           \\ /      /
      ||||      Bakmada Ingis - Prismatic Spray           :       |
      ||||                                                :       |
      ||||  Primary Element:    Water                     :       |
      ||||  Primary Skill:      Illusion                  :     |
      ||||  Components:         None                      :      |
      ||||  Spell Type:         At will                   :       |
      ||||  Target:             Enemy                     :      |
      ||||  Cast time:          4 seconds                 :      |
      ||||  Cooldown:           11 seconds                :      |
      ||||                                                :      |
      ||||  Description:                                  :       |
      ||||                                                :       |
      ||||  From the hand of the caster a beam of multi-  :      |
      ||||  coloured light sprays towards the target.     :      |
      ||||                                                :       |
      ||||  This spell is quick to cast.                  :       |
      ||||_______________________________________________ : _____|`;
const CURSE = SPRAY.replace('None     ', 'glass of water').replace('Enemy', 'Object').replace(/\n.*Cooldown.*/, '');

test('a scroll read for the bar', () => {
  const s = readScroll(SPRAY)!;
  assert.deepEqual([s.element, s.type, s.target, s.castS, s.coolS, s.components], ['Water', 'At will', 'Enemy', 4, 11, []]);
  assert.equal(s.text, 'From the hand of the caster a beam of multi-coloured light sprays towards the target.');
  assert.deepEqual(readScroll(CURSE)!.components, ['glass of water']);
  assert.equal(readScroll("You can't seem to find any notes on that topic within your spellbook."), null);
});

test('what the mouse over a spell says', () => {
  const spell = { name: 'bakmadaingis', desc: 'Prismatic spray - a damaging beam of multicoloured light', components: [] };
  const base = { desc: 'Prismatic spray', spell, scroll: readScroll(SPRAY) };
  assert.equal(spellTip({ ...base, blows: [] }), 'Prismatic spray: a damaging beam of multicoloured light.\nAt an enemy · 4 s to cast · ready again after 11 s\nSeen: nothing yet.');
  assert.match(spellTip({ ...base, blows: [{ element: 'other', n: 12, dmg: 8.4 }], cooldownMs: 13_200 }), /ready again after 13 s\nSeen: takes about 8% of a foe's health \(landed 12 times\)$/);
  assert.match(spellTip({ ...base, blows: [{ element: 'water', n: 1, dmg: null }] }), /Seen: water: takes an amount not measured yet \(landed 1 time\)$/);
  // (not memorised, nothing known but its name in the book and its runes)
  assert.equal(spellTip({ desc: 'Wind whisper', what: 'divination spell that allows you to send a message', scroll: null, blows: [] }), 'Wind whisper: divination spell that allows you to send a message.\nSeen: nothing yet.');
  assert.match(spellTip({ desc: "Fool's curse", scroll: readScroll(CURSE), blows: [] }), /\nAt: object · 4 s to cast · takes glass of water\n/);
  assert.match(spellTip({ desc: 'Read magic', scroll: null, blows: [], seen: { casts: 2, lines: { 'You feel mentally ready.': 2 } } }), /Seen: "You feel mentally ready\."$/);
});

test("the game's lines of what a spell did, and a spell copied", () => {
  assert.equal(spellEffectOf('> You feel mentally ready to decypher runes of magic, and open your eyes.'), 'You feel mentally ready to decypher runes of magic, and open your eyes.');
  assert.equal(spellEffectOf('You close your eyes and slow your breathing, preparing yourself.'), null);
  assert.equal(spellEffectOf('You feel ready again to invoke the powers of bakmadaingis.'), null);
  assert.equal(spellEffectOf('The wizard leaves boarding the ship.'), null);
  assert.deepEqual(copiedLine("You read through the silver-trimmed tome, deciphering that the runes describe a divination spell that allows you to send a message using air magic to another person in the realms. Once comprehended, you swiftly copy the spell 'Suaco Visp' in to your spellbook."),
    { name: 'suacovisp', what: 'divination spell that allows you to send a message using air magic to another person in the realms' });
  assert.deepEqual(copiedLine("…the tiny runes describe a minor illusion spell. Once comprehended, you swiftly copy the spell 'Bakmada Ingis' in to your spellbook."), { name: 'bakmadaingis', what: undefined });
});

test('his spells across the top row', () => {
  const N = null, no = () => false;
  // his bar of 2026-12-29: the Academy's spells and stance gone, Herb run moved under where it was
  const was = ['stance:afocus', 'spell:cheiropoto', 'spell:hydrokine', 'spell:lithodermu', N, N, N, N, N, 'job:herbrun', 'item:lamp', 'mode:autoeat', N, 'mode:grind', 'mode:explore', N, N, N, N, 'job:hint'];
  const spells = ['spell:a', 'spell:b', 'spell:c'];
  const now = spellRow(was, 10, spells, no);
  assert.deepEqual(now, [...spells, N, N, N, N, N, N, N, 'item:lamp', 'mode:autoeat', N, 'mode:grind', 'mode:explore', N, N, N, 'job:herbrun', 'job:hint']);
  assert.deepEqual(spellRow(now, 10, spells, no), now, 'settled');
  // (dragged about in the row: his order kept, a new one after; a stance he still has kept, below)
  const moved = [...now]; [moved[0], moved[2]] = [moved[2], moved[0]];
  assert.deepEqual(spellRow(moved, 10, [...spells, 'spell:d'], no).slice(0, 5), ['spell:c', 'spell:b', 'spell:a', 'spell:d', N]);
  assert.equal(spellRow(['stance:afocus', N, N, N], 2, ['spell:a'], () => true)[2], 'stance:afocus');
  // (more than the row holds go on below; no spells known: nothing touched; no room: nothing twice)
  assert.deepEqual(spellRow([N, N, 'x', N], 2, spells, no), ['spell:a', 'spell:b', 'x', 'spell:c']);
  assert.equal(spellRow(was, 10, [], no), was);
  // (the bottom full: what else was up there takes what the spells leave)
  assert.deepEqual(spellRow(['x', 'y', 'z', 'w'], 2, ['spell:a'], no), ['spell:a', 'x', 'z', 'w']);
  const full = spellRow(['x', N, 'z', 'w'], 2, ['spell:a'], no);
  assert.deepEqual(spellRow(full, 2, ['spell:a'], no), full);
});

test('each of his spells has its own drawing', () => {
  const his = ['Read magic - a cantrip to assist understanding magical runes', 'Wind whisper - send a message across the winds', "Fool's curse - a simple illusionary curse placed on an item", 'Prismatic spray - a damaging beam of multicoloured light', 'The empowering strength of the egg'];
  const d = his.map(spellDrawing);
  assert.ok(d.every(x => x?.startsWith('<svg')));
  assert.equal(new Set(d).size, his.length);
  assert.equal(spellDrawing('Hurl icicles at your enemy'), null);
});

test('his spells go in any slot he wants, once put on the bar', () => {
  const N = null, no = () => false, spells = ['spell:a', 'spell:b'];
  const first = spellSlots(['x', N, N, N, N, N], 3, spells, no, null);
  assert.deepEqual(first, { slots: ['spell:a', 'spell:b', N, 'x', N, N], placed: spells });
  // (one moved to the bottom row, something else put in the top one, one taken off: all left as he has them)
  const his = ['x', N, 'spell:b', N, N, N];
  assert.deepEqual(spellSlots(his, 3, spells, no, spells), { slots: his, placed: spells });
  const low = [N, 'x', N, N, 'spell:b', 'spell:a'];
  assert.deepEqual(spellSlots(low, 3, spells, no, spells).slots, low);
  // (a new one in the first free slot; one gone off the bar, and put on again if he gets it back; none known: untouched)
  assert.deepEqual(spellSlots(low, 3, [...spells, 'spell:c'], no, spells), { slots: ['spell:c', 'x', N, N, 'spell:b', 'spell:a'], placed: [...spells, 'spell:c'] });
  assert.deepEqual(spellSlots(low, 3, ['spell:a'], no, spells), { slots: [N, 'x', N, N, N, 'spell:a'], placed: ['spell:a'] });
  assert.deepEqual(spellSlots(low, 3, [], no, spells).slots, low);
  // (no room: waits for a slot)
  assert.deepEqual(spellSlots(['x', 'y'], 1, ['spell:a'], no, []), { slots: ['x', 'y'], placed: [] });
});
