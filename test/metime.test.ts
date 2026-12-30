import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MiddleEarthClock, showTime, readAnswer, hourWord, HOUR_MS } from '../src/renderer/metime';

// answers to `time` in the logs, with the moment each arrived (UTC)
const SEEN: [string, string][] = [
  ['2026-12-17T21:00:48Z', "It is about 10 o'clock in the night on the sixteenth day of the month of October in the year 3017."],
  ['2026-12-17T21:13:03Z', 'It is about midnight on the seventeenth day of the month of October in the year 3017.'],
  ['2026-12-18T17:29:40Z', "It is about 11 o'clock in the morning on the twenty fifth day of the month of October in the year 3017."],
  ['2026-12-19T03:57:49Z', "It is about 7 o'clock in the evening on the twenty ninth day of the month of October in the year 3017."],
  ['2026-12-19T04:49:03Z', "It is about 4 o'clock in the night on the thirtieth day of the month of October in the year 3017."],
  ['2026-12-19T21:03:47Z', "It is about 10 o'clock in the night on the sixth day of the month of November in the year 3017."],
  ['2026-12-20T21:48:59Z', "It is about 6 o'clock in the early morning on the seventeenth day of the month of November in the year 3017."],
  ['2026-12-25T02:33:19Z', "It is about 5 o'clock in the night on the twenty ninth day of the month of December in the year 3017."],
  ['2026-12-25T22:28:02Z', 'It is about noon on the seventh day of the month of January in the year 3018.'],
  ['2026-12-27T19:52:36Z', "It is about 11 o'clock in the morning on the twenty sixth day of the month of January in the year 3018."],
  ['2026-12-29T06:15:50Z', "It is about 6 o'clock in the afternoon on the tenth day of the month of February in the year 3018."],
  ['2026-12-29T23:18:14Z', "It is about 9 o'clock in the night on the seventeenth day of the month of February in the year 3018."],
  // either side of two hours' ends, seconds apart
  ['2026-12-30T02:45:56Z', "It is about 7 o'clock in the morning on the nineteenth day of the month of February in the year 3018."],
  ['2026-12-30T02:46:09Z', "It is about 8 o'clock in the morning on the nineteenth day of the month of February in the year 3018."],
  ['2026-12-30T02:52:01Z', "It is about 8 o'clock in the morning on the nineteenth day of the month of February in the year 3018."],
  ['2026-12-30T02:52:13Z', "It is about 9 o'clock in the morning on the nineteenth day of the month of February in the year 3018."],
];
const hours = (t: ReturnType<MiddleEarthClock['at']>) => ((t.year * 12 + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].indexOf(t.month)) * 30 + t.day - 1) * 24 + t.hour;

test('the clock gives every answer the game gave', () => {
  const c = new MiddleEarthClock();
  for (const [at, said] of SEEN) assert.equal(hours(c.at(Date.parse(at))), readAnswer(said), said);
  assert.deepEqual(c.at(Date.parse('2026-12-25T22:28:02Z')), { year: 3018, month: 'January', day: 7, hour: 12, minute: 59, word: 'noon' });
});

test('the time as shown', () => {
  const t = { year: 3018, month: 'February', day: 19, hour: 0, minute: 5, word: 'night' };
  assert.equal(showTime(t), '12:05 am · 19 February 3018');
  assert.equal(showTime({ ...t, hour: 12 }), '12:05 pm · 19 February 3018');
  assert.equal(showTime({ ...t, hour: 21, minute: 40 }), '9:40 pm · 19 February 3018');
});

test('only an answer is read, not a guess or talk', () => {
  assert.equal(readAnswer('You guess it is night on the seventh day of the month of November in the year 3017 now, but since you are inside'), null);
  assert.equal(readAnswer('Someone says: It is about noon on the seventh day of the month of January in the year 3018.'), null);
  assert.equal(readAnswer('It is about time.'), null);
});

test('an answer over two lines agrees with the clock and hardly moves it', () => {
  const c = new MiddleEarthClock(), was = { ...c.anchor }, ms = Date.parse('2026-12-30T02:49:00Z');
  c.line("> It is about 8 o'clock in the morning on the nineteenth day of the month of", ms);
  c.line('February in the year 3018.', ms);
  assert.deepEqual(c.anchor, was);
});

test('an answer that contradicts the clock sets it, and more answers sharpen it', () => {
  const c = new MiddleEarthClock(), ms = Date.parse('2027-01-20T00:00:00Z'), noon = readAnswer(SEEN[8][1])!;
  assert.ok(c.heard(noon, ms));
  assert.equal(c.at(ms).hour, 12);
  const wide = c.anchor.hi - c.anchor.lo;
  assert.ok(c.heard(noon + 1, ms + 60_000));
  assert.equal(c.at(ms + 60_000).hour, 13);
  assert.ok(c.anchor.hi - c.anchor.lo < wide / 3);
});

test('when an hour next comes round', () => {
  const c = new MiddleEarthClock(), ms = Date.parse('2026-12-30T03:00:00Z'), dawn = c.next(6, ms);
  assert.ok(dawn >= ms && dawn - ms < 24 * HOUR_MS);
  assert.equal(c.at(dawn + 1000).hour, 6);
  assert.deepEqual([5, 6, 7, 12, 14, 19, 20].map(hourWord), ['night', 'early morning', 'morning', 'noon', 'afternoon', 'evening', 'night']);
});
