import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootOf, due, planVisit, sizingKind, sameOne } from '../src/renderer/discovery';

test('discovery: the game\'s start, from "date"', () => {
  assert.equal(bootOf('Local time    : Fri Dec 25 23:57:09 2026\nStart time    : Tue Dec 15 10:10:14 2026\nUp time       : 10 days'), 'Tue Dec 15 10:10:14 2026');
  assert.equal(bootOf('What?'), null);
});

test('discovery: a stable answer is asked once per start of the game, a volatile one each visit, neither twice in a visit', () => {
  const A = 'Tue Dec 15 10:10:14 2026', B = 'Tue Dec 29 04:45:00 2026';
  assert.equal(due({ cmd: 'read menu', kind: 'stable' }, undefined, A, false), true);
  assert.equal(due({ cmd: 'read menu', kind: 'stable' }, { boot: A }, A, false), false);
  assert.equal(due({ cmd: 'read menu', kind: 'stable' }, { boot: A }, B, false), true);
  assert.equal(due({ cmd: 'read menu', kind: 'stable' }, { boot: A }, null, false), false); // (start not read yet: what's kept stands)
  assert.equal(due({ cmd: 'list', kind: 'volatile' }, { boot: A }, A, false), true);
  assert.equal(due({ cmd: 'list', kind: 'volatile' }, undefined, A, true), false);
});

test('discovery: a visit\'s commands, each once; one that any need holds volatile is asked', () => {
  const kept = (cmd: string) => (cmd === 'read menu' || cmd === 'read sign' ? { boot: 'A' } : undefined);
  const p = planVisit([{ cmd: 'read menu', kind: 'stable' }, { cmd: 'read menu', kind: 'stable' }, { cmd: 'list', kind: 'volatile' }, { cmd: 'read sign', kind: 'stable' }, { cmd: 'read sign', kind: 'volatile' }, { cmd: 'read list', kind: 'stable' }], kept, 'A');
  assert.deepEqual(p.send.map(a => a.cmd), ['list', 'read sign', 'read list']);
  assert.deepEqual(p.fromKept, ['read menu']);
  assert.deepEqual(planVisit([{ cmd: 'read menu', kind: 'stable' }], kept, 'B').send.map(a => a.cmd), ['read menu']);
});

test('sizing up: a kind read three times and never more than a class apart is stable; a leveled or little-known one is asked', () => {
  assert.equal(sizingKind([5, 5, 6]), 'stable');
  assert.equal(sizingKind([5, 5, 5, 5, 6, null]), 'stable');
  assert.equal(sizingKind([5, 6]), 'volatile');
  assert.equal(sizingKind([9, 6, 7, 8]), 'volatile');
  assert.equal(sizingKind([]), 'volatile');
});

test('sizing up: the very one read here since the game started is not asked about again', () => {
  const at = (m: number) => new Date(Date.UTC(2026, 11, 30, 22, m)).toISOString();
  const r = (m: number, cls: number, boot = 'B', roomId = 'inn', alone = true) => ({ at: at(m), cls, boot, roomId, alone });
  const o = { roomId: 'inn', boot: 'B', resident: true, killedAt: 0 };
  // (Funohed: what he read as before the game started again says nothing of him now)
  assert.equal(sameOne([r(1, 7, 'A'), r(2, 7, 'A'), r(3, 4)], o), 2);
  assert.equal(sameOne([r(1, 7, 'A')], o), -1, 'the game started again');
  assert.equal(sameOne([r(3, 4)], { ...o, boot: null }), -1);
  assert.equal(sameOne([r(3, 4, 'B', 'street')], o), -1, 'read elsewhere');
  assert.equal(sameOne([r(3, 4)], { ...o, killedAt: Date.parse(at(5)) }), -1, 'killed since');
  // (one that may be another of the same words: two that agree)
  const any = { ...o, resident: false };
  assert.equal(sameOne([r(3, 4)], any), -1);
  assert.equal(sameOne([r(3, 4), r(9, 5)], any), 1);
  assert.equal(sameOne([r(3, 10), r(9, 15)], any), -1, 'a wanderer: another each time');
  assert.equal(sameOne([r(3, 6, 'B', 'inn', false), r(9, 6, 'B', 'inn', false)], any), -1, 'one of several');
});
