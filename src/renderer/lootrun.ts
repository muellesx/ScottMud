/**
 * A loot run (the player's wish, 2026-12-30): gather what's left lying in an area onto his horse, walk it to the shop,
 * sell, and come back for more, until the area is bare. What's said here of the game's replies is from his own runs of
 * Cair Andros, 2026-12-25 to 30: the barracks fill with what other people's kills leave, on the floor and in corpses.
 * It never fights. The game itself is handed in (LootGame), so all of this runs against recorded replies in the tests.
 */
import { counted } from './combat';
import { ORDINALS } from './naming';
import { DROP_LEFTOVERS, isLeftover } from './detritus';

export interface LootArea { name: string; /** The rooms gathered in, by name. */ rooms: RegExp; /** The shop it's sold in. */ shop: RegExp }
export const LOOT_AREAS: LootArea[] = [
  { name: 'Cair Andros', rooms: /\blower (?:barracks|levels)\b.*\bCair Andros\b/i, shop: /\bMinas Tirith Arms Shoppe\b/i },
];
/** A room gathered bare is left this long before another look (the barracks had more again after 9 to 26 minutes, 2026-12-29). */
export const REFILL_MS = 15 * 60_000;

export interface LootGame {
  /** The nearest room worth a look, the one he's in first; null when none is left. */
  next(): string | null;
  /** Walks him there. False: he didn't arrive. */
  go(roomId: string): Promise<boolean>;
  /** What lies in the room he's in: null to leave it alone (another player is there), else how many corpses, and whether there's anything. */
  look(): Promise<{ corpses: number; any: boolean } | null>;
  act(cmd: string): Promise<string>;
  /** What fills the saddlebag, and then his pack; null for one he hasn't got. */
  fill: string | null;
  pack: string | null;
  /** Whether burning torches picked up here may be dropped again (he has none of his own). No bag takes them. */
  dropTorches: boolean;
  /** The room is done with, for now. */
  done(roomId: string): void;
  /** Whether his bags hold something to sell already. */
  loaded(): boolean;
  /** To the shop, sold, and banked: the copper made. `stop`: why the run can't go on. */
  sell(): Promise<{ cc: number; stop?: string }>;
  /** Why the run must stop now, or null. */
  halt(): string | null;
  progress?(p: LootProgress): void;
}
export interface LootProgress { rooms: number; things: number; trips: number; cc: number; doing: 'gathering' | 'selling' }

const TOOK = /^\s*(?:>\s*)*You (?:get|take)\s+(.+?)(?:\s+from\s+(?:the|an?)\s+(?:\w+\s+)?corpse\b.*)?\.?\s*$/i;
const STORED = /^\s*(?:>\s*)*You store\s+(.+?)\s+in the\s.*$/i;
const HEAVY = /\bis too heavy\b|\btoo (?:heavy|much) (?:for you )?to carry\b/i;
/**
 * The things a reply names, less coins, and with burning torches and leftovers apart: no bag takes those. Counted as loot, the
 * four teeth and two ribs still in his hands after everything else went in read as a full saddlebag, and he left for the
 * shop with 20 things where it holds 50 to 60 (2026-12-31).
 */
function things(reply: string, re: RegExp): { n: number; torches: number; leftovers: number } {
  let n = 0, torches = 0, leftovers = 0;
  // (the game wraps its longer lists: joined first, a sentence a line)
  for (const s of reply.replace(/\s*\n\s*/g, ' ').split(/(?<=\.)\s+/)) {
    const m = re.exec(s);
    if (!m) continue;
    for (const x of m[1].split(/,\s*|\s+and\s+/)) {
      if (!x.trim() || /\bcoins?$/i.test(x.trim()) ) continue;
      const c = counted(x);
      if (/\bburning\b.*\btorch/i.test(x)) torches += c.n; else if (isLeftover(x)) leftovers += c.n; else n += c.n;
    }
  }
  return { n, torches, leftovers };
}

/** Gathers everything in the room he's in. 'full': his bags take no more, and there's more here. */
export async function gather(g: LootGame, corpses: number): Promise<{ how: 'bare' | 'full' | 'halt'; things: number }> {
  let hands = 0, torches = 0, leftovers = 0, total = 0, how: 'bare' | 'full' | 'halt' = 'bare';
  let horse = !!g.fill, pack = !!g.pack;
  for (let round = 0; round < 20; round++) {
    if (g.halt()) { how = 'halt'; break; }
    let took = 0, heavy = false;
    const read = (r: string) => { const t = things(r, TOOK); took += t.n; torches += t.torches; leftovers += t.leftovers; if (HEAVY.test(r)) heavy = true; };
    read(await g.act('get all'));
    for (let i = 0; i < Math.min(corpses, ORDINALS.length) && !heavy && !g.halt(); i++) read(await g.act(`get all from ${ORDINALS[i]} corpse`));
    hands += took; total += took;
    if (!hands) break; // (nothing in hand to put away: bare, or only what can't be lifted at all)
    let stored = 0;
    if (horse) { stored = things(await g.act(g.fill!), STORED).n; if (!stored) horse = false; }
    if (!stored && pack) { stored = things(await g.act(g.pack!), STORED).n; if (!stored) pack = false; }
    hands = Math.max(0, hands - stored);
    if (!stored) { how = 'full'; break; }
    if (!took && !heavy) break; // (what was left in hand put away, and nothing more here)
  }
  if (leftovers && how !== 'halt') await g.act(DROP_LEFTOVERS);
  if (torches && g.dropTorches && how !== 'halt') await g.act('drop torches');
  return { how, things: total };
}

/** The run, start to finish: says why it ended, and what it made. */
export async function lootRun(g: LootGame): Promise<LootProgress & { ended: string }> {
  const p: LootProgress = { rooms: 0, things: 0, trips: 0, cc: 0, doing: 'gathering' };
  const over = (ended: string) => ({ ...p, ended });
  let carrying = g.loaded(), full = false, missed = 0;
  for (;;) {
    const why = g.halt();
    if (why) return over(why);
    const to = full ? null : g.next();
    if (!to) {
      if (!carrying) return over('nothing left to gather');
      p.doing = 'selling'; g.progress?.({ ...p });
      const s = await g.sell();
      p.cc += s.cc; if (s.cc) p.trips++;
      if (s.stop) return over(s.stop);
      if (!s.cc) return over('the shop bought nothing');
      carrying = full = false; p.doing = 'gathering'; g.progress?.({ ...p });
      continue;
    }
    if (!await g.go(to)) {
      const h = g.halt();
      if (h) return over(h);
      g.done(to); // (not tried again and again)
      if (++missed >= 2) return over('the way was refused twice');
      continue;
    }
    missed = 0;
    const here = await g.look();
    if (!here || !here.any) { g.done(to); p.rooms++; g.progress?.({ ...p }); continue; }
    const r = await gather(g, here.corpses);
    p.things += r.things; if (r.things) carrying = true;
    if (r.how === 'full') full = carrying = true; else if (r.how === 'bare') { g.done(to); p.rooms++; }
    g.progress?.({ ...p });
  }
}
