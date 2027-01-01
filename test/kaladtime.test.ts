import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KaladClock, showKalad, upTime, inKalad, HOUR_MS } from '../src/renderer/kaladtime';

const DATE = (up: string) => `Local time    : Fri Jan  1 17:41:22 2027\nStart time    : Tue Dec 29 05:40:14 2026\nUp time       : ${up}\nMemory usage  : 55%`;
// tolls in the logs, with the moment each was heard (UTC), by the start of the game they came after
const TOLLS: [string, [string, number][]][] = [
  ['2026-12-15T09:10:14Z', [['2026-12-26T18:10:20Z', 2], ['2026-12-26T20:00:16Z', 1], ['2026-12-27T02:50:14Z', 6], ['2026-12-28T23:50:15Z', 12]]],
  ['2026-12-29T04:40:14Z', [['2026-12-31T03:30:16Z', 1], ['2026-12-31T17:10:16Z', 11], ['2027-01-01T17:10:15Z', 11], ['2027-01-01T17:30:20Z', 1]]],
];

test('the clock, started at 8 in the morning with the game, agrees with every toll', () => {
  for (const [boot, tolls] of TOLLS) {
    const c = new KaladClock(); c.zero = Date.parse(boot) - 8 * HOUR_MS;
    for (const [at, n] of tolls) {
      assert.equal(c.at(Date.parse(at)).hour % 12 || 12, n, at);
      assert.equal(c.line(`> You can faintly hear a bell toll ${n} time${n === 1 ? '' : 's'}.`, Date.parse(at)), false);
    }
  }
});

test('the up time sets it, and the same start read again leaves it', () => {
  assert.equal(upTime(DATE('3 days 12 hours 1 minute 8 seconds')), ((3 * 24 + 12) * 60 + 1) * 60_000 + 8000);
  assert.equal(upTime('Up and away'), null);
  const c = new KaladClock(), was = c.zero;
  assert.equal(c.started(DATE('3 days 12 hours 1 minute 8 seconds'), Date.parse('2027-01-01T16:41:23Z')), false);
  assert.equal(c.zero, was);
  const now = Date.parse('2027-01-13T10:00:00Z');
  assert.ok(c.started(DATE('25 minutes'), now));
  assert.deepEqual([c.at(now).hour, c.at(now).minute], [10, 30]);
});

test('a toll that contradicts the clock moves it; a late one does not', () => {
  const c = new KaladClock(), at = Date.parse('2027-01-01T17:30:14Z');
  assert.equal(c.at(at).hour, 13);
  assert.equal(c.line('You can hear a bell toll 1 time.', at + 69_000), false);
  assert.ok(c.line('You can hear a bell toll 3 times.', at));
  assert.deepEqual([c.at(at).hour, c.at(at).minute], [15, 0]);
  assert.equal(c.line('Someone says: You can hear a bell toll 9 times.', at), false);
});

test('the watches are learned, and a short gap inside one is filled', () => {
  const c = new KaladClock(), at = (h: number) => c.zero + h * HOUR_MS + 300_000;
  const say = (w: string) => `Judging from the activity around you, you'd say it is sometime during ${w}.`;
  assert.equal(c.at(at(15)).watch, 'midwatch'); // (heard at 1 and 4 in the afternoon)
  assert.equal(c.at(at(20)).watch, null);
  assert.ok(c.line(say('newwatch'), at(20)));
  assert.equal(c.at(at(20)).watch, 'newwatch');
  assert.equal(c.at(at(19)).watch, null); // (between two different ones: not known)
  assert.equal(c.line(say('newwatch'), c.zero + 21 * HOUR_MS + 5000), false); // (at the turn of the hour: either)
  const d = new KaladClock(); d.restore(JSON.parse(JSON.stringify(c.kept)));
  assert.deepEqual(d.kept, c.kept);
  d.restore(null); assert.deepEqual(d.kept, c.kept);
});

test('as shown, and when the streets change', () => {
  const c = new KaladClock(), at = (h: number, m = 0) => c.zero + (h + m / 60) * HOUR_MS;
  assert.equal(showKalad(c.at(at(18, 53))), '6:53 pm · latewatch');
  assert.equal(showKalad(c.at(at(0, 5))), '12:05 am');
  assert.deepEqual([6, 7, 21, 22].map(h => c.at(at(h)).offHours), [true, false, false, true]);
  assert.equal(c.nextChange(at(18)), at(22));
  assert.equal(c.nextChange(at(22)), at(31));
  assert.equal(c.nextChange(at(3)), at(7));
});

test('the side of the shared land a room is on', () => {
  const r = (id: string, desc: string, ...to: string[]) => ({ id, desc, exits: Object.fromEntries(to.map((t, i) => [`e${i}`, t])) });
  const rooms = Object.fromEntries([
    r('a', 'The city of Kabal.', 'b'), r('b', 'A street.', 'a', 'm'), r('m', 'The Kalad Waste meets the desert around Tyr.', 'b', 'c'),
    r('c', 'Red sand.', 'm', 'd'), r('d', 'The gates of Tyr.', 'c'), r('x', 'Nowhere.'),
  ].map(x => [x.id, x]));
  assert.deepEqual(['a', 'b', 'c', 'd', 'x'].map(id => inKalad(id, rooms)), [true, true, false, false, false]);
});
