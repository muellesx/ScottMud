// Kalad's clock. The domain's code isn't in the mudlib (CLAUDE.md), so this was measured from the logs of 2026-12-15 to
// 2027-01-01: 44 tolls of Kabal's bell, some 740 sightings of its streets and the answers to `time`.
//
//   - An hour there is 10 minutes here, so a day is 4 hours.
//   - It isn't kept over a reboot: the game starts at 8 in the morning (both starts seen, 15 and 29 December). So the
//     game's up time (`date`) gives the hour.
//   - Kabal's bell tolls each hour, 1 to 12, mostly within seconds of it; one or two seemed up to a minute late.
//   - It never gets dark (a sign in the Wayfarer's Guild says so), but there are off-hours: the streets are "quite
//     crowded" from 7 am and "rather deserted" from 10 pm.
//   - `time` names only the watch ("sometime during latewatch"). Which hours each has is learned from the answers.

export const HOUR_MS = 600_000;
const DAY = 24, START = 8, WAKES = 7, SLEEPS = 22;
/** Hour 0 of the day the game started on, for the start of 29 December 2026, 04:40:14 UTC. */
const MEASURED = Date.parse('2026-12-29T04:40:14Z') - START * HOUR_MS;
/** A toll this far from its hour is only late; further, the clock is wrong. */
const LATE_MS = 90_000;
/** An answer this near the turn of an hour could belong to either. */
const EDGE_MS = 20_000;

export interface KaladTime { hour: number; minute: number; watch: string | null; offHours: boolean }
/** What is kept: where hour 0 lies in our milliseconds, and the watch the game named at each hour of the day. */
export interface KaladKept { zero: number; watches: Record<string, string> }

/** The game's up time in milliseconds, from the reply to `date`; null if it gives none. */
export function upTime(text: string): number | null {
  const m = /^\s*(?:>\s*)*Up time\s*:\s*(.+?)\s*$/m.exec(text);
  if (!m) return null;
  let ms = 0, any = false;
  for (const [, n, unit] of m[1].matchAll(/(\d+) (day|hour|minute|second)s?\b/g)) {
    any = true;
    ms += Number(n) * { day: 86_400_000, hour: 3_600_000, minute: 60_000, second: 1000 }[unit as 'day' | 'hour' | 'minute' | 'second'];
  }
  return any ? ms : null;
}

const BELL = /^(?:>\s*)*You can (?:faintly )?hear a bell toll (\d+) times?\.$/;
const WATCH = /^(?:>\s*)*Judging from the activity around you, you'd say it is sometime during ([a-z][a-z -]*)\.$/;

/** The clock as shown: "6:53 pm · latewatch" (the watch only once the game has named that hour's). */
export function showKalad(t: KaladTime): string {
  return `${t.hour % 12 || 12}:${String(t.minute).padStart(2, '0')} ${t.hour < 12 ? 'am' : 'pm'}${t.watch ? ` · ${t.watch}` : ''}`;
}

export class KaladClock {
  zero = MEASURED;
  // (as the game answered on 1 January 2027)
  watches: Record<string, string> = { 12: 'midwatch', 13: 'midwatch', 16: 'midwatch', 17: 'latewatch', 18: 'latewatch' };

  restore(k: Partial<KaladKept> | null) {
    if (Number.isFinite(k?.zero)) this.zero = k!.zero!;
    if (k?.watches && typeof k.watches === 'object') this.watches = { ...this.watches, ...k.watches };
  }
  get kept(): KaladKept { return { zero: this.zero, watches: this.watches }; }

  /** The time there at one of our moments. */
  at(ms: number): KaladTime {
    const min = Math.floor((ms - this.zero) / (HOUR_MS / 60)), hour = ((Math.floor(min / 60) % DAY) + DAY) % DAY;
    return { hour, minute: ((min % 60) + 60) % 60, watch: this.watchOf(hour), offHours: hour < WAKES || hour >= SLEEPS };
  }

  /** When the streets next empty or fill, in our time. */
  nextChange(ms: number): number {
    const hour = this.at(ms).offHours ? WAKES : SLEEPS, day = DAY * HOUR_MS, first = this.zero + hour * HOUR_MS;
    return first + (Math.floor((ms - first) / day) + 1) * day;
  }

  /** The watch at an hour: as the game named it, or the one on both sides of a short stretch it hasn't named. */
  private watchOf(hour: number): string | null {
    if (this.watches[hour]) return this.watches[hour];
    let a = 1, b = 1;
    while (a < DAY && !this.watches[(hour - a + DAY) % DAY]) a++;
    while (b < DAY && !this.watches[(hour + b) % DAY]) b++;
    const before = this.watches[(hour - a + DAY) % DAY], after = this.watches[(hour + b) % DAY];
    return before && before === after && a + b <= 5 ? before : null;
  }

  /** The reply to `date`: the clock is set by how long the game has been up. True if that moved it. */
  started(reply: string, ms: number): boolean {
    const up = upTime(reply);
    if (up === null) return false;
    const zero = ms - up - START * HOUR_MS;
    // (the same start read again differs by the lag; the first reading stands)
    if (Math.abs(zero - this.zero) < 30_000) return false;
    this.zero = zero;
    return true;
  }

  /** A line of game text heard in Kalad: true if it changed what is known of the clock. */
  line(text: string, ms: number): boolean {
    const bell = BELL.exec(text.trim());
    if (bell) return this.tolled(Number(bell[1]), ms);
    const w = WATCH.exec(text.trim());
    if (!w) return false;
    const into = (((ms - this.zero) % HOUR_MS) + HOUR_MS) % HOUR_MS, { hour } = this.at(ms);
    if (into < EDGE_MS || into > HOUR_MS - EDGE_MS || this.watches[hour] === w[1]) return false;
    this.watches = { ...this.watches, [hour]: w[1] };
    return true;
  }

  /** The bell tolled n: right, or late, or the clock is moved to it (the nearer of morning and afternoon). */
  private tolled(n: number, ms: number): boolean {
    if (n < 1 || n > 12) return false;
    const half = 12 * HOUR_MS, off = ms - (this.zero + n * HOUR_MS), by = off - Math.round(off / half) * half;
    if (Math.abs(by) <= LATE_MS) return false;
    this.zero += by;
    return true;
  }
}

type MapRoom = { id: string; desc?: string; exits: Record<string, string | null> };
const KALAD = /\b(?:Kalad(?:ian)?|Kabal)\b/, CIRATH = /\b(?:Cirath(?:ian)?|Tyr(?:ian)?)\b/;

/**
 * Whether a room on the land Kalad and Cirath share is in Kalad. One walks from one to the other, so they are one map
 * with one name; the nearest room whose description names only one of the two says which side this is. (Every area
 * of the map fell on its right side by this on 2027-01-01.)
 */
export function inKalad(roomId: string, rooms: Record<string, MapRoom>, steps = 40): boolean {
  const seen = new Set([roomId]);
  for (let ring = [roomId], d = 0; d <= steps && ring.length; d++) {
    const next: string[] = [];
    for (const id of ring) {
      const desc = rooms[id]?.desc ?? '', k = KALAD.test(desc), c = CIRATH.test(desc);
      if (k !== c) return k;
      for (const to of Object.values(rooms[id]?.exits ?? {})) if (to && rooms[to] && !seen.has(to)) { seen.add(to); next.push(to); }
    }
    ring = next;
  }
  return false;
}
