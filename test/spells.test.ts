import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpellList, parseSpellHelp, learnedLine, isCombatSpell, isComponent, specialLine } from '../src/renderer/spells';

const LIST = `hydrokine       Hurl icicles at your enemy (tooth, frosty raspberry)
numastomo       Communicate with fellow Academics (silver coin)
petifrago       Shatter component gems
pyrofosti       Illuminate your surroundings (quartz shard, eye)`;

const HELP = `   | Primary Element:    Water      (min: superior amateur)          |
   | Primary Skill:      Abjuration (min: superior amateur)          |
   | Components:         Raspberry (herb) and Tooth (leftover)       |
   | Spell Type:         Instant                                     |
   | Target:             Enemy                                       |`;

test('spells: the list, as Scar\'s logs show it', () => {
  const l = parseSpellList(LIST)!;
  assert.equal(l.length, 4);
  assert.deepEqual(l[0], { name: 'hydrokine', desc: 'Hurl icicles at your enemy', components: ['tooth', 'frosty raspberry'] });
  assert.deepEqual(l[2].components, []);
  assert.equal(parseSpellList('What?'), null);
});

test('spells: the help scroll, and which are for fighting', () => {
  const h = parseSpellHelp(HELP)!;
  assert.equal(h.type, 'Instant');
  assert.equal(h.target, 'Enemy');
  assert.deepEqual(h.kinds, { raspberry: 'herb', tooth: 'leftover' });
  const [hy, nu] = parseSpellList(LIST)!;
  assert.ok(isCombatSpell({ ...hy, ...h }));
  assert.ok(isCombatSpell(hy));
  assert.ok(!isCombatSpell(nu));
  assert.deepEqual(learnedLine('You have learned the hydrokine spell. See <help academic hydrokine> for more information.'), { name: 'hydrokine', help: 'academic hydrokine' });
});

test('spells: components found by name, plural, or an herb\'s true name', () => {
  assert.ok(isComponent('tooth', 'orc tooth'));
  assert.ok(isComponent('tooth', 'seven orc teeth'));
  assert.ok(isComponent('frosty raspberry', '[frosty raspberry] frosty red berry'));
  assert.ok(isComponent('frosty raspberry', 'frosty red berry', 'frosty raspberry'));
  assert.ok(!isComponent('frosty raspberry', 'frosty red berry'));
  assert.ok(isComponent('eye', 'orc eye'));
  assert.ok(!isComponent('eye', 'eye patch'));
  assert.ok(isComponent('quartz shard', 'quartz shard'));
});

test('spells: a scroll that asks for readying first (cheiropoto: <afocus>)', () => {
  const scroll = [
    '   | Spell Type:         At Will                                     |',
    '   | Target:             Enemy                                       |',
    '   |   Though there are no components for this spell, it does        |',
    '   |   require you to become elementally focused (<afocus>).         |',
  ].join('\n');
  const r = parseSpellHelp(scroll)!;
  assert.equal(r.type, 'At Will');
  assert.equal(r.prep, 'afocus');
  assert.equal(parseSpellHelp('| Spell Type: Instant |\n| Target: Enemy |')!.prep, undefined);
});

import { isShard, gemMakes, isShatterSpell, shatterLine, nothingToShatter } from '../src/renderer/spells';
test('gem shards: what makes them, and petifrago\'s lines (Scar\'s logs)', () => {
  assert.ok(isShard('black onyx shard') && isShard('16 black onyx shards') && !isShard('black onyx'));
  assert.ok(gemMakes('black onyx', 'onyx shard') && gemMakes('black onyxes', 'onyx shard'));
  assert.ok(!gemMakes('black onyx shard', 'onyx shard') && !gemMakes('red carnelian', 'onyx shard') && !gemMakes('black onyx', 'chicory'));
  assert.ok(isShatterSpell({ target: 'Spell gems upon the ground', desc: 'Shatter component gems' }));
  assert.ok(!isShatterSpell({ target: 'Personal', desc: 'Transform your skin to stone' }));
  assert.equal(shatterLine('As the light fades, you see seven black onyx shards in their place.'), 'seven black onyx shards');
  assert.ok(nothingToShatter("You don't find anything on the ground that you can use petifrago upon."));
});

test('a special cast, refused and ready again, in each guild\'s words', () => {
  const his = [{ name: 'bakmadaingis', desc: 'Prismatic spray - a damaging beam of multicoloured light' }, { name: 'cheiropoto', desc: 'Strike at your enemy with the elements' }];
  const at = (l: string) => specialLine(l, his);
  assert.deepEqual(at('> You feel ready to cast prismatic spray again.'), { name: 'bakmadaingis', is: 'ready' });
  assert.deepEqual(at("You close your eyes and begin reciting from memory powerful words of magic, 'Bakmada Ingis!'"), { name: 'bakmadaingis', is: 'begun' });
  assert.deepEqual(at('You feel ready again to invoke the powers of cheiropoto.'), { name: 'cheiropoto', is: 'ready' });
  assert.deepEqual(at('You do not feel ready yet to call upon the powers of cheiropoto.'), { name: 'cheiropoto', is: 'notyet' });
  assert.equal(at('You feel calm again.'), null);
  assert.equal(at('You feel ready to cast fireball again.'), null);
});
