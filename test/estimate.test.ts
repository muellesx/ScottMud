import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimate, fromBand, combine, sureness, grade, show, explain } from '../src/renderer/estimate';

test('estimate: a band is its middle and spread; combining weighs by sureness', () => {
  const b = fromBand(30, 42, 'mudlib');
  assert.equal(b.value, 36);
  assert.ok(Math.abs(b.sd - 12 / Math.sqrt(12)) < 1e-9);
  const m = estimate(40, 1, 25, 'measured');
  const c = combine([b, m, null])!;
  assert.ok(c.value > 39.5 && c.value < 40, 'the surer one counts for more');
  assert.ok(c.sd < m.sd, 'surer than either');
  assert.equal(c.source, 'measured');
  assert.equal(c.n, 25);
  assert.equal(combine([]), null);
  assert.equal(combine([estimate(7, 0, 0, 'mudlib'), m])!.value, 7, 'an exact one is the answer');
  // a guess that carries almost no weight doesn't decide the source, and notes are kept
  assert.equal(combine([estimate(10, 50, 0, 'guess'), estimate(12, 1, 9, 'appraised', 'novice appraiser')])!.source, 'appraised');
  assert.equal(combine([estimate(10, 2, 3, 'measured', 'old logs: load not known'), estimate(11, 2, 3, 'measured')])!.note, 'old logs: load not known');
});

test('estimate: sureness, its grade and how it is shown', () => {
  assert.equal(sureness(estimate(100, 0, 0, 'mudlib')), 1);
  assert.equal(sureness(null), 0);
  assert.equal(sureness(estimate(NaN, 1, 1, 'measured')), 0, 'never NaN');
  const tight = estimate(100, 5, 40, 'measured'), loose = estimate(100, 40, 2, 'guess');
  assert.ok(sureness(tight) > 0.99 && sureness(loose) < 0.35);
  assert.equal(grade(tight), 'good');
  assert.equal(grade(loose), 'low');
  assert.equal(show(estimate(14.2, 2.1, 9, 'measured')), '14 ±2');
  assert.equal(show(estimate(4.83, 0.92, 9, 'measured'), '%'), '4.8 ±0.9%');
  assert.equal(show(estimate(140, 0, 0, 'mudlib'), ' hp'), '140 hp');
  assert.match(explain(estimate(14, 2, 9, 'measured', 'old logs: load not known')), /^Measured in play, from 9 observations: \d+% sure to be within 15%\. Limited: old logs: load not known\.$/);
});
