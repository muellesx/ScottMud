// Middle-earth's clock and calendar. The domain's code isn't in the mudlib (CLAUDE.md), so this was measured from the
// logs of 2026-12-15 to 2026-12-30: 93 answers to `time` and 5,911 outdoor descriptions, each with the time it arrived.
//
//   - An hour there is 6 minutes here (359.9 and 360.1 seconds both contradict the answers), so a day is 2 h 24 min
//     and ten days pass in one of ours.
//   - Months have 30 days: seen for October, November, December and January; taken to hold for the rest. The year turns
//     after December.
//   - The clock isn't tied to ours for good. Between 10 and 15 December, where a reboot fell, it moved by about 13½ of
//     its hours; the reboot of 29 December didn't move it. So every answer to `time` is checked against the clock, and
//     one that contradicts it sets it anew.

export const HOUR_MS = 360_000;
const DAY = 24, MONTH = 30 * DAY, YEAR = 12 * MONTH;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Year 0's first hour is hour 0; the measured moment is the start of 1 January 3018, good to a couple of seconds. */
const MEASURED = 1_798_181_168_000 - 3018 * YEAR * HOUR_MS;
/** How late an answer may reach us (lag), and how far our own clock may be off the other way. */
const LATE_MS = 30_000, EARLY_MS = 2_000;

export interface MeTime { year: number; month: string; day: number; hour: number; minute: number; word: string }
/** Where hour 0 lies, in our milliseconds: somewhere from `lo` to `hi`. */
export interface Anchor { lo: number; hi: number }

/** What the descriptions call an hour of the day. */
export function hourWord(h: number): string {
  return h < 6 || h >= 20 ? 'night' : h < 7 ? 'early morning' : h < 12 ? 'morning' : h < 14 ? 'noon' : h < 19 ? 'afternoon' : 'evening';
}

/** The clock as shown: "10:36 am · 19 February 3018". */
export function showTime(t: MeTime): string {
  return `${t.hour % 12 || 12}:${String(t.minute).padStart(2, '0')} ${t.hour < 12 ? 'am' : 'pm'} · ${t.day} ${t.month} ${t.year}`;
}

const ONES = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth'];
function ordinal(s: string): number | null {
  if (s === 'thirtieth') return 30;
  const n = ONES.indexOf(s.replace(/^twenty[ -]/, '')) + 1;
  return !n ? null : /^twenty[ -]/.test(s) ? (n < 10 ? 20 + n : null) : n;
}

const ANSWER = /^(?:>\s*)*It is about (midnight|noon|(\d+) o'clock in the (early morning|morning|afternoon|evening|night)) on the ([a-z -]+?) day of the month of ([A-Z][a-z]+) in the year (\d+)\./;

/** The hour an answer to `time` names, counted from year 0, or null if it isn't one. (A guess made indoors gives no hour.) */
export function readAnswer(text: string): number | null {
  const m = ANSWER.exec(text.replace(/\s+/g, ' ').trim());
  if (!m) return null;
  const day = ordinal(m[4]), month = MONTHS.indexOf(m[5]), n = Number(m[2] ?? 0);
  if (!day || month < 0 || n > 12) return null;
  const hour = m[1] === 'midnight' ? 0 : m[1] === 'noon' ? 12
    : m[3] === 'afternoon' || m[3] === 'evening' || (m[3] === 'night' && n >= 7) ? n % 12 + 12 : n;
  return Number(m[6]) * YEAR + month * MONTH + (day - 1) * DAY + hour;
}

export class MiddleEarthClock {
  private half = '';
  constructor(public anchor: Anchor = { lo: MEASURED - 2_000, hi: MEASURED + 2_000 }) {}

  /** The date and time there at one of our moments. */
  at(ms: number): MeTime {
    const min = Math.floor((ms - (this.anchor.lo + this.anchor.hi) / 2) / (HOUR_MS / 60));
    const h = Math.floor(min / 60), hour = h % DAY;
    return { year: Math.floor(h / YEAR), month: MONTHS[Math.floor(h % YEAR / MONTH)], day: Math.floor(h % MONTH / DAY) + 1, hour, minute: min % 60, word: hourWord(hour) };
  }

  /** When an hour of the day next begins there, in our time. */
  next(hour: number, ms: number): number {
    const zero = (this.anchor.lo + this.anchor.hi) / 2, day = DAY * HOUR_MS;
    return zero + hour * HOUR_MS + Math.ceil((ms - zero - hour * HOUR_MS) / day) * day;
  }

  /** A line of game text (the answer to `time` comes over two): true if it changed what is known of the clock. */
  line(text: string, ms: number): boolean {
    const joined = this.half ? `${this.half} ${text.trim()}` : text.trim();
    this.half = '';
    if (!/^(?:>\s*)*It is about /.test(joined)) return false;
    const h = readAnswer(joined);
    if (h !== null) return this.heard(h, ms);
    if (joined === text.trim() && !/\.$/.test(joined)) this.half = joined;
    return false;
  }

  /** The game said it is this hour: the clock is narrowed by it, or set by it if the two can't both be right. */
  heard(h: number, ms: number): boolean {
    const lo = ms - LATE_MS - (h + 1) * HOUR_MS, hi = ms + EARLY_MS - h * HOUR_MS;
    const was = this.anchor, both = { lo: Math.max(lo, was.lo), hi: Math.min(hi, was.hi) };
    this.anchor = both.lo <= both.hi ? both : { lo, hi };
    return this.anchor.lo !== was.lo || this.anchor.hi !== was.hi;
  }
}
