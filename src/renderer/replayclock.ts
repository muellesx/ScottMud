// The replay's clock (see REPLAY.md). When the window is opened for a replay ("?replay" in its address), the time
// everything in it reads is the time of the session being replayed, and its timers run by that time: Date.now(),
// new Date(), setTimeout and setInterval. So "a foe silent for 40 seconds has left the fight" means 40 seconds of the
// old session, however fast it's fed. This file is the first thing app.ts loads, before any timer is set.
//
// Outside a replay nothing here does anything.

export const REPLAY = typeof location !== 'undefined' && /[?&]replay\b/.test(location.search);

interface Timer { id: number; at: number; fn: () => void; every?: number }
let now = 0;
let nextId = 1_000_000;
const timers = new Map<number, Timer>();
const RealDate = Date;

/** Move the clock on to a time, running every timer that falls due on the way, each at its own time, in order. */
export function advanceTo(t: number): void {
  if (!REPLAY || !(t > now)) return;
  for (let guard = 0; guard < 1_000_000; guard++) {
    let due: Timer | undefined;
    for (const x of timers.values()) if (x.at <= t && (!due || x.at < due.at || (x.at === due.at && x.id < due.id))) due = x;
    if (!due) break;
    now = Math.max(now, due.at);
    if (due.every !== undefined) due.at = now + Math.max(1, due.every); else timers.delete(due.id);
    try { due.fn(); } catch (err) { console.error('replay timer:', err); }
  }
  now = t;
}
/** Jump the clock to a new session's start: nothing runs for the time between, and what was waiting waits as long again from there. */
export function jumpTo(t: number): void { if (!REPLAY) return; const d = t - now; for (const x of timers.values()) x.at += d; now = t; }
export const replayNow = () => now;

if (REPLAY) {
  now = RealDate.now();
  const add = (fn: unknown, ms: unknown, every: boolean, args: unknown[]): number => {
    const id = nextId++;
    const d = Math.max(0, Number(ms) || 0);
    const call = typeof fn === 'function' ? () => (fn as (...a: unknown[]) => void)(...args) : () => {};
    timers.set(id, { id, at: now + d, fn: call, ...(every ? { every: d } : {}) });
    return id;
  };
  const w = window as unknown as Record<string, unknown>;
  w.setTimeout = (fn: unknown, ms?: unknown, ...args: unknown[]) => add(fn, ms, false, args);
  w.setInterval = (fn: unknown, ms?: unknown, ...args: unknown[]) => add(fn, ms, true, args);
  w.clearTimeout = w.clearInterval = (id?: number) => { if (id !== undefined) timers.delete(id); };
  // new Date() and Date.now() read the replay's time; a Date made from a value is as ever
  class ReplayDate extends RealDate {
    constructor(...a: unknown[]) { if (a.length) super(...(a as [number])); else super(now); }
    static now() { return now; }
  }
  w.Date = ReplayDate;
}
