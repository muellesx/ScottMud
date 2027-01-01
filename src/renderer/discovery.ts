// What ScottMud asks the game by itself when Scar walks into a room, and how often. One rule for all of it, so the
// game isn't asked what's already known:
//
//   stable     what the game's code decides (a pub's menu, a pricelist, a sign): asked once per start of the game, and
//              answered from what was kept until the game starts again. Genesis's code changes only at a reboot
//              (Armageddon, about every two weeks in Scar's logs), and "date" gives the start time ("Start time    :
//              Tue Dec 15 10:10:14 2026", cmd/live/info.c): that line is the game's version.
//   volatile   what changes while the game runs (a shop's stock): asked once a visit, never twice while he stays.
//   free       what the game says anyway on walking in (who and what is here, a ship coming in, the hour): never asked.
//
// A command that serves several needs goes out once. Pure: app.ts does the asking.

export type Kind = 'stable' | 'volatile';
/** What was kept of a stable answer: the game start it was asked in. */
export interface Kept { boot: string }
export interface Ask { cmd: string; kind: Kind }

/** The game's start, from the reply to "date"; null when it isn't one. */
export function bootOf(dateReply: string): string | null {
  const m = /^\s*(?:>\s*)*Start time\s*:\s*(.+?)\s*$/m.exec(dateReply);
  return m ? m[1].replace(/\s+/g, ' ') : null;
}

/**
 * Whether to ask now. A stable answer is asked again only when the game has started anew since (or was never kept);
 * while the start isn't known yet (not read this session), what's kept stands. A volatile one is asked each visit.
 */
export function due(a: Ask, kept: Kept | undefined, boot: string | null, askedThisVisit: boolean): boolean {
  if (askedThisVisit) return false;
  if (a.kind === 'volatile') return true;
  return !kept || (boot !== null && kept.boot !== boot);
}

/** The commands to send for a visit, each once: volatile if any need for it is. */
export function planVisit(asks: Ask[], kept: (cmd: string) => Kept | undefined, boot: string | null, asked: ReadonlySet<string> = new Set()): { send: Ask[]; fromKept: string[] } {
  const by = new Map<string, Kind>();
  for (const a of asks) by.set(a.cmd, a.kind === 'volatile' || by.get(a.cmd) === 'volatile' ? 'volatile' : 'stable');
  const send: Ask[] = [], fromKept: string[] = [];
  for (const [cmd, kind] of by) { if (due({ cmd, kind }, kept(cmd), boot, asked.has(cmd))) send.push({ cmd, kind }); else if (kind === 'stable' && kept(cmd)) fromKept.push(cmd); }
  return { send, fromKept };
}

/**
 * Whether a kind of creature is steady: sized up at least three times, its readings never more than one class apart.
 * "compare stats" blurs each reading by a number seeded from the two creatures' object numbers (cmd/live/state.c
 * compare_living), so the same creature asked twice says the same thing, and another copy of a steady kind differs
 * only by that blur: nothing is learnt by asking again. Such a kind is stable: sized up once per start of the game.
 * A kind whose copies are made at different levels (two classes apart or more: 117 of the 371 kinds in Scar's Codex
 * with three readings) is volatile: only asking tells which copy this is. Fewer than three readings: not told yet.
 */
export function sizingKind(classes: (number | null)[]): Kind {
  const cs = classes.filter((c): c is number => c !== null);
  return cs.length >= 3 && Math.max(...cs) - Math.min(...cs) <= 1 ? 'stable' : 'volatile';
}

/** A reading as it bears on whether the one here is still the one read. */
export interface Reading { at: string; roomId?: string; boot?: string; /** The only one of its description in the room then. */ alone?: boolean; cls: number | null }
/**
 * Whether the one alone of its description in this room is the very one read there before: then its stats are known and
 * nothing is asked, whatever its kind's readings elsewhere, or before the game last started, were (Funohed, read at 7,
 * 7, 5 and then 4 five times over two weeks, was asked about on every walk in, 2026-12-30). A living thing's stats
 * don't change while the game runs. A resident (it has a name of its own, and has been met in this room only) is known
 * by one reading; anyone else, whom another of the same words may have replaced, by two that agree. One killed here since
 * was another. Returns the place of the latest such reading in the list, or -1.
 */
export function sameOne(readings: Reading[], o: { roomId: string; boot: string | null; resident: boolean; killedAt: number }): number {
  if (!o.boot) return -1;
  const here = readings.map((r, i) => ({ r, i })).filter(({ r }) => r.alone && r.cls !== null && r.roomId === o.roomId && r.boot === o.boot && Date.parse(r.at) > o.killedAt);
  if (here.length < (o.resident ? 1 : 2)) return -1;
  const cs = here.map(x => x.r.cls!);
  return Math.max(...cs) - Math.min(...cs) <= 1 ? here[here.length - 1].i : -1;
}

/**
 * One visit to a room: everything ScottMud asks by itself there goes through it, so the same command isn't sent
 * twice for two purposes and the whole of it stays under a budget (what's left over waits for the next visit).
 */
export class Visit {
  readonly asked = new Set<string>();
  constructor(readonly roomId: string, readonly budget = 10) {}
  get left(): number { return Math.max(0, this.budget - this.asked.size); }
  /** Whether a command may go out now; taking it counts it. */
  take(cmd: string): boolean {
    if (this.asked.has(cmd) || this.left <= 0) return false;
    this.asked.add(cmd);
    return true;
  }
}

/**
 * What ScottMud asks by the clock and not by the room: what changes with time wherever he stands. Each has its own
 * pace, and none goes out while another quiet command waits.
 */
export const TIMED = {
  /** "hglance": how tired, thirsty and hungry his steed is. Faster in a fight, which tires it. */
  steedVitals: { every: 5 * 60_000, fighting: 90_000 },
  /** "exa me": what he wears and how he looks; only while he's at the keys. */
  selfExam: { every: 20 * 60_000, idleAfter: 3 * 60_000 },
  /** "who f": which of the players he knows are in the game; only while he's at the keys, and never in a fight. */
  who: { every: 3 * 60_000, idleAfter: 10 * 60_000 },
} as const;
