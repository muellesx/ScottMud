import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LatencyMeter, LATENCY_GIVE_UP_MS, latencyVerdict, percentile } from '../src/shared/latency';

test('latency: each prompt answers the oldest command waiting, with the first output after it', () => {
  const m = new LatencyMeter();
  assert.equal(m.prompt(0), null); // the login's prompt: nothing sent yet
  m.sent(1000, 'look');
  m.sent(1100, 'exa bed'); // typed ahead
  m.data(1150);
  assert.deepEqual(m.prompt(1300), { at: 1000, cmd: 'look', firstMs: 150, promptMs: 300 });
  m.data(1400);
  assert.deepEqual(m.prompt(1450), { at: 1100, cmd: 'exa bed', firstMs: 300, promptMs: 350 });
  m.data(2000); // something just happening: no command waiting
  assert.equal(m.prompt(2100), null);
});

test('latency: a command never answered is dropped, not paired with a later prompt', () => {
  const m = new LatencyMeter();
  m.sent(0, 'lost');
  m.sent(LATENCY_GIVE_UP_MS + 10, 'n');
  assert.equal(m.prompt(LATENCY_GIVE_UP_MS + 200)?.cmd, 'n');
  assert.equal(m.lost, 1);
});

test('latency: percentile and the verdict say which part is slow', () => {
  assert.equal(percentile([5, 1, 3], 0.5), 3);
  assert.equal(percentile([], 0.5), undefined);
  assert.equal(latencyVerdict(280, 140, 5).level, 'good');
  assert.equal(latencyVerdict(1500, 140, 5).who, 'server');
  assert.equal(latencyVerdict(700, 600, 5).who, 'network');
  assert.equal(latencyVerdict(300, 140, 400).who, 'client');
});
