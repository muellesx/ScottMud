import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LASTING_EATEN, pickHerb, type HerbChoice } from '../src/renderer/autoherb';
import { vitalFill } from '../src/renderer/vitals';

const h = (name: string, section: string, type: string, str: string, count = 5): HerbChoice => ({ name, count, jar: { section, type, str } });
const HAVE = [h('white hallow', 'restore', 'health', 'maj'), h('three-leaf clover', 'restore', 'health', 'min', 47), h('ginseng', 'restore', 'mana', 'maj'), h('saskatoon', 'restore', 'fatigue', 'min', 27), h('chicory', 'restore', 'fatigue', 'norm'),
  h('cladina', 'enhance', 'con', 'norm'), h('astaldo', 'enhance', 'dis', 'norm'), h('nightshade', 'poison', 'health', 'maj'), h('beaked sedge', 'harmful', 'health', 'neg'), { name: 'skunk berries', count: 21, jar: { section: 'special', type: '', str: '' } }, { name: 'unknown leaf', count: 3 }];
const pick = (f: object, fight = false, raised: string[] = []) => pickHerb(HAVE, f, fight, new Set(raised), new Set(), true)?.name ?? null;

test('auto-herb: what is furthest down, a strong herb for much and a weak one for little', () => {
  assert.equal(pick({ health: 0.4, mana: 0.9, fatigue: 0.9 }), 'white hallow');
  assert.equal(pick({ health: 0.93, mana: 1, fatigue: 1 }), 'three-leaf clover');
  assert.equal(pick({ health: 1, mana: 0.9, fatigue: 1 }), 'ginseng');
  assert.equal(pick({ health: 1, mana: 1, fatigue: 0.5 }), 'chicory');
  assert.equal(pick({ health: 1, mana: 1, fatigue: 0.95 }), 'saskatoon');
});
test('auto-herb: all full, a stat in a fight only, not one still raised; never a poison, a harmful or an unlisted herb', () => {
  const full = { health: 1, mana: 1, fatigue: 1 };
  assert.equal(pick(full), null);
  assert.equal(pick({}), null);
  assert.equal(pick(full, true), 'cladina');
  assert.equal(pick(full, true, ['con']), 'astaldo');
  assert.equal(pick(full, true, ['con', 'dis']), null);
  assert.equal(pickHerb(HAVE.slice(7), { health: 0.1 }, true, new Set(), new Set(), true), null);
  assert.equal(pickHerb([h('three-leaf clover', 'restore', 'health', 'min', 0)], { health: 0.1 }, true, new Set()), null);
});
test('auto-herb: the words the game gives, as how full he is', () => {
  assert.equal(vitalFill('health', 'feeling very well'), 1);
  assert.equal(vitalFill('fatigue', 'extremely alert'), 1);
  assert.equal(vitalFill('mana', 'in full vigour'), 1);
  assert.ok(vitalFill('health', 'hurt')! < 0.75);
  assert.equal(vitalFill('health', ''), null);
  assert.equal(pick({ health: null, mana: null, fatigue: null }), null);
});
test('auto-herb: a skunk berry whenever its effect is over, but a herb that heals at once first when he is badly hurt', () => {
  const now = (health: number, lasting = false, herbs = HAVE) => pickHerb(herbs, { health, mana: 0.2, fatigue: 1 }, true, new Set(), new Set(), lasting)?.name;
  assert.equal(now(1), 'skunk berries');
  assert.equal(now(6 / 14), 'skunk berries'); // (very hurt)
  assert.equal(now(5 / 14), 'white hallow'); // (in a bad shape: health, though his mana is lower)
  assert.equal(now(5 / 14, false, HAVE.filter(x => x.name === 'skunk berries')), 'skunk berries'); // (nothing else that heals)
  assert.equal(now(1 / 14, false, HAVE.filter(x => x.name !== 'white hallow').map(x => x.jar?.type === 'health' ? { ...x, jar: { ...x.jar, str: 'min' } } : x)), 'skunk berries'); // (only minor ones: the berry gives more)
  assert.equal(now(6 / 14, true), 'white hallow');
  assert.ok(LASTING_EATEN.test('You eat a handful of small purple berries.'));
});
