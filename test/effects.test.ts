import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Effects } from '../src/renderer/effects';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };

test('lithodermu: on from its cast, fading from the warning, off at its end, its duration learnt', () => {
  let now = 1_000_000;
  const e = new Effects(mem(), () => now);
  assert.equal(e.line('> You take the onyx and press it towards your chest. Heat radiates from the power you have infused into it and it begins to absorb into your skin! As the stone melts into you, the onyx surface spreads outwards making your entire skin hard as stone.'), 'lithodermu');
  assert.deepEqual(e.active(), ['lithodermu']);
  now += 20 * 60_000;
  e.line('> You feel the earthly elemental energy slowly begin to seep out of your skin.');
  assert.ok(e.on.get('lithodermu')?.fading);
  now += 5 * 60_000;
  e.line('Your skin gradually transforms back to normal, losing the hardness it possessed while under the effect of lithodermu.');
  assert.deepEqual(e.active(), []);
  assert.equal(e.typical('lithodermu'), 25 * 60_000);
});

test('exa me: the skin line shows it on; a look without it, off', () => {
  const e = new Effects(mem(), () => 5);
  e.selfExamined(['You are a narrow-eyed thin-faced male human, presenting yourself as:', 'Your skin is infused with earth energies and is as hard as a rock.']);
  assert.deepEqual(e.active(), ['lithodermu']);
  assert.equal(e.on.get('lithodermu')?.fromStart, false);
  e.selfExamined(['You are a narrow-eyed thin-faced male human, presenting yourself as:', 'You are feeling very well.']);
  assert.deepEqual(e.active(), []);
});

test('kept over a reload', () => {
  const st = mem();
  const a = new Effects(st, () => 100);
  a.line('making your entire skin hard as stone.');
  const b = new Effects(st, () => 200);
  assert.deepEqual(b.active(), ['lithodermu']);
});

test('elemental focus: on, fading, off; "already focused" says on; a refusal for want of it, off', () => {
  let now = 0;
  const e = new Effects(mem(), () => now);
  e.line('You find yourself fully elementally focused. You can now channel the elemental energies with ease.');
  assert.deepEqual(e.active(), ['afocus']);
  now += 600_000;
  e.line('You can sense yourself losing your elemental focus.');
  e.line('You feel a sense of loss as your elemental focus dissipates.');
  assert.deepEqual(e.active(), []);
  assert.equal(e.typical('afocus'), 600_000);
  e.line('You are already elementally focused!');
  assert.deepEqual(e.active(), ['afocus']);
  e.line('In order to cast cheiropoto, you have to be elementally focused.');
  assert.deepEqual(e.active(), []);
});
