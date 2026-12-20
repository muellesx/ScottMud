import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpellList, parseSpellHelp, learnedLine, isCombatSpell, isComponent } from '../src/renderer/spells';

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
