import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Automation, expandSpeedwalk } from '../src/renderer/automation';
import { stripAnsi, AnsiParser } from '../src/renderer/ansi';

test('speedwalk', () => {
  assert.deepEqual(expandSpeedwalk('#3n2e'), ['n', 'n', 'n', 'e', 'e']);
  assert.deepEqual(expandSpeedwalk('#ne2sw'), ['ne', 'sw', 'sw']);
  assert.equal(expandSpeedwalk('north'), null);
});

test('aliases, separators and recursion', () => {
  const a = new Automation([
    { id: '1', pattern: 'ka', isRegex: false, expansion: 'kill $*', enabled: true },
    { id: '2', pattern: '^gg (\\w+) (\\w+)$', isRegex: true, expansion: 'get $1 from $2;ka $1', enabled: true },
  ], []);
  assert.deepEqual(a.expand('ka orc'), ['kill orc']);
  assert.deepEqual(a.expand('gg sword corpse'), ['get sword from corpse', 'kill sword']);
  assert.deepEqual(a.expand('say hi;; there;n'), ['say hi; there', 'n']);
  assert.deepEqual(a.expand('#2s;look'), ['s', 's', 'look']);
});

test('triggers', () => {
  const a = new Automation([], [
    { id: '1', pattern: '^(\\w+) arrives\\.$', isRegex: true, commands: 'bow $1', highlight: '', gag: false, enabled: true },
    { id: '2', pattern: 'spam', isRegex: false, commands: '', highlight: '#ff0000', gag: true, enabled: true },
  ]);
  assert.deepEqual(a.matchTriggers('Bob arrives.'), { commands: ['bow Bob'], highlight: null, gag: false });
  assert.deepEqual(a.matchTriggers('more spam here'), { commands: [], highlight: '#ff0000', gag: true });
});

test('ansi', () => {
  assert.equal(stripAnsi('\x1b[1;31mRed\x1b[0m text'), 'Red text');
  const p = new AnsiParser();
  const segs = p.parse('a\x1b[32mb\x1b[0mc');
  assert.deepEqual(segs.map(s => s.text), ['a', 'b', 'c']);
  assert.equal(segs[1].style.fg, '#0dbc79');
  const carry = p.parse('\x1b[31mred');
  assert.ok(carry[0].style.fg);
  assert.ok(p.parse('still')[0].style.fg, 'style carries across lines');
});
