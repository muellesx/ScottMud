// A room's Commands: what can be typed there that works only there ("list", "read pricelist", "start here", "buy
// ticket", "board ship", "knock gate"). The room panel's General tab lists them, and Claude's get_room has them.
//
// Most are worked out, never stored (as places.ts does): a command proves itself by having worked in the room, in the
// replies recorded there. With them go the room's listing commands (listings.ts) and what its exits need (a ship's
// gangway, what's done first, what's done when refused). Only what the player or Claude says is kept (Room.commands):
// a command added by hand, what one depends on, a word on it, or that it's no command of the room's.
//
// A command is static (it always works) or dependent on a condition, and every condition is one ScottMud can check
// from what the game says anyway, without asking it anything: Scar holding an object of the Codex (the key a room at an
// inn is slept in with; by its name, as a Codex id can change), someone or something being in the room (a captain sells
// tickets only while he stands on the pier), a ship being in, the hour, or an exit having refused him (a gate shut).
// One that has both worked and been met with "What?" in the same room, with nothing yet to say why, is unsettled: it
// has no condition until one is found or given, and nothing counts on it. Pure: no DOM, no mapper.

import { resultOf, type Has, type Result } from './commandresult';
import { closesAtNight } from './daytime';
import { GENESIS_COMMANDS, GENESIS_DIRECTIONS } from '../shared/genesisCommands';
import type { SaleId } from './roomfacts';

/** What a command depends on: each can be told true or false at any moment. */
export type Condition = { on: 'present'; what: string } | { on: 'ship' } | { on: 'night' } | { on: 'day' } | { on: 'refused'; exit: string } | { on: 'holding'; what: string };
export const CONDITIONS: [Condition['on'] | '', string][] = [['', 'Always works'], ['holding', 'Must Hold'], ['present', 'While someone or something is here'], ['ship', 'While a ship is in'], ['night', 'By night'], ['day', 'By day'], ['refused', 'While an exit is shut']];
/** How things stand in a room now, as far as the game has said: undefined where it can't be told (he isn't there). */
export interface RoomState { present(what: string): boolean | undefined; shipIn(): boolean | undefined; night(): boolean | undefined; refused(exit: string): boolean | undefined; holding(what: string): boolean | undefined }
/** Whether a condition holds now. */
export function holds(c: Condition | undefined, s: RoomState): boolean | undefined {
  if (!c) return true;
  switch (c.on) {
    case 'present': return s.present(c.what);
    case 'ship': return s.shipIn();
    case 'night': return s.night();
    case 'day': { const n = s.night(); return n === undefined ? undefined : !n; }
    case 'refused': return s.refused(c.exit);
    case 'holding': return s.holding(c.what);
  }
}
/** What's kept of a command: who said so, what it depends on (null: nothing, said so), what it does (commandresult.ts), or that it's none of the room's (off). */
export interface RoomCmd { cmd: string; by: 'player' | 'claude'; at: string; when?: Condition | null; result?: Result; off?: boolean }
export interface CommandInfo {
  cmd: string;
  /** Where it's from: on record, seen to work here, a listing command, or what an exit needs. */
  source: 'player' | 'claude' | 'seen' | 'listing' | 'exit';
  /** What it lists, for a listing command. */
  lists?: SaleId[];
  when?: Condition;
  /** Its condition was worked out from the times it worked and the times it didn't: how many of each. */
  learnt?: { worked: number; failed: number };
  /** It has worked here and been unknown here, and what decides isn't known yet. */
  unsettled?: boolean;
  /** What it's expected to do; none: only the game's last answer says. */
  result?: Result;
  /** Other forms it has worked in ("buy beer", "buy 10 ale"), where it's shown as one ("buy …"). */
  forms?: string[];
  worked: number; failed: number;
  /** The last time it worked. */
  last?: { at: string; reply: string };
}
interface Entry { cmd: string; reply: string; at?: string; roomId?: string; here?: string[] }
/** One time a command was tried: whether it worked, who was there, when. */
interface Tried { ok: boolean; here?: string[]; at?: string }
type HasCommands = { commands?: RoomCmd[] };
export interface CommandRoom extends HasCommands {
  exits: Record<string, string | null>;
  transit?: Record<string, { arrivals?: Record<string, string[]> } | unknown>;
  prereq?: Record<string, string[]>;
  fallback?: Record<string, string[]>;
}

/** A command as kept: lower case, single spaces, without Claude's mark. */
export const tidy = (cmd: string) => cmd.trim().replace(/^\[claude\]\s*/i, '').toLowerCase().replace(/\s+/g, ' ');
const verbOf = (cmd: string) => cmd.split(' ')[0];
/** The game knows no such command here. */
const UNKNOWN = /^\s*(?:>\s*)*What\?\s*$/m;
/** It knows the command, but not what was meant, or wouldn't: neither proof that it works here nor that it doesn't. */
const NOT_NOW = /^\s*(?:>\s*)*(?:[A-Z][a-z]+ (?:what|whom?|where|which)\b[^.\n]*\?|You find no\b|You (?:can(?:no|')t|cannot|don't|do not|aren't|are not|have no|haven't|see no|fail|must|need)\b|There (?:is|are) no\b|Nothing happens|I don't\b|That is not\b|No \w+ in stock)/i;
/** What rooms offer through the mudlib's shops, pubs, banks, guilds, piers and gates: a room's command wherever it works. */
const ROOM_VERB = /^(?:list|browse|buy|order|sell|value|show|deposit|withdraw|account|minimi[sz]e|change|exchange|improve|learn|train|meditate|board|disembark|knock|start|climb|push|pull|dig|crawl|ring|pay|rent|sharpen|wax|repair|fix|mend|borrow|return|submit|request|play|sign|vote|pray|swim|press|turn|move|slide)$/;
/** How many rooms a verb may have worked in and still be taken for a room's own, when it isn't one of those: more, and
 *  it goes with Scar (his guild's, his horse's, his jar's, a game alias). */
const RARE = 5;
/** Scar's own wherever he is: his horse's, his guild's, his qarraba's, the game's housekeeping. */
const OWN = /^(?:h(?:drink|help|pack|glance|feed)|auto\w+|mount|dismount|lead|rate|stat|bug|typo|idea|praise|recall|spelleffects|ldisplay|(?:un)?alias|(?:un)?memori[sz]e|q(?:help|option|list)|a(?:primary|sign|leave|focus|id))$/;

/** Every verb that has worked, with how many rooms it has worked in: tells a room's command from one Scar carries. */
export function verbSpread(entries: Iterable<Entry>): Map<string, number> {
  const rooms = new Map<string, Set<string>>();
  for (const e of entries) {
    if (!e.roomId || UNKNOWN.test(e.reply) || NOT_NOW.test(e.reply)) continue;
    const v = verbOf(tidy(e.cmd));
    let s = rooms.get(v); if (!s) rooms.set(v, (s = new Set()));
    s.add(e.roomId);
  }
  return new Map([...rooms].map(([v, s]) => [v, s.size]));
}

/** Whether a verb can be a room's own: not one every player has everywhere, not a way to walk, and not one Scar carries about. */
export function roomVerb(verb: string, spread: Map<string, number>): boolean {
  if (!/^[a-z][a-z'-]+$/.test(verb) || GENESIS_COMMANDS[verb] || GENESIS_DIRECTIONS.includes(verb)) return false;
  return ROOM_VERB.test(verb) || (verb.length > 2 && !OWN.test(verb) && (spread.get(verb) ?? 0) <= RARE);
}

export interface CommandContext {
  /** The room's listing commands, each with what it lists (listings.ts askList). */
  listings?: { cmd: string; ids: SaleId[] }[];
  /** What rents a room for the night here, where the room says (places.ts lodging). */
  lodging?: string;
  /** The Codex's name for an object the game names ("small wooden key": "wooden key"), where it has one. */
  object?: (name: string) => string | undefined;
  /** Whether it was night at a time kept with a reply (undefined: can't be told). */
  night?: (at: string) => boolean | undefined;
  /** What the room is known to be. */
  has?: Has;
  /** verbSpread over everything recorded. */
  spread?: Map<string, number>;
  /** The player's own aliases: never a room's command. */
  aliases?: string[];
}

/** A command that takes an object Scar holds, by the game's own answers: the one it used, named ("You notice that the small wooden key crumbles to dust in your hand."), or missing ("You don't have the key you need!"). */
export const KEY_USED = /\bYou notice that the ([a-z][\w' -]*? key) (?:crumbles|fits)\b/i;
const KEY_MISSING = /\bYou don't have the key you need\b/i;

/** Everything that can be typed in a room that works there, the ones on record first as they're said to be. */
export function roomCommands(r: CommandRoom, replies: readonly Entry[], ctx: CommandContext = {}): CommandInfo[] {
  const spread = ctx.spread ?? new Map<string, number>(), out = new Map<string, CommandInfo>(), has = ctx.has ?? (() => false);
  const at = (cmd: string, source: CommandInfo['source']): CommandInfo => { let c = out.get(cmd); if (!c) out.set(cmd, (c = { cmd, source, worked: 0, failed: 0 })); return c; };
  const exits = new Set(Object.keys(r.exits).map(tidy)), aliases = new Set((ctx.aliases ?? []).map(tidy));
  // what an exit needs: a ship's gangway, what's done first, what's done when refused
  for (const ex of Object.keys(r.transit ?? {})) { const c = at(tidy(ex), 'exit'); c.when = { on: 'ship' }; c.result = { is: /^(?:disembark|leave|out|land)\b/.test(c.cmd) ? 'lands' : 'boards' }; }
  for (const [ex, cmds] of Object.entries(r.prereq ?? {})) for (const cmd of cmds) { const c = at(tidy(cmd), 'exit'); c.result = { is: 'opens', exit: ex }; }
  for (const [ex, cmds] of Object.entries(r.fallback ?? {})) for (const cmd of cmds) { const c = at(tidy(cmd), 'exit'); c.when ??= { on: 'refused', exit: ex }; c.result ??= { is: 'opens', exit: ex }; }
  for (const l of ctx.listings ?? []) { const c = at(tidy(l.cmd), 'listing'); c.lists = l.ids; c.result = { is: 'lists' }; }
  if (ctx.lodging) at(tidy(ctx.lodging), 'seen').result = { is: 'lodges' };
  // what has worked here
  const seen = new Map<string, { worked: number; failed: number; last?: { at: string; reply: string } }>(), tried = new Map<string, Tried[]>();
  for (const e of replies) {
    const cmd = tidy(e.cmd), v = verbOf(cmd);
    if (!cmd || cmd.length > 60 || cmd.includes('\n') || (exits.has(cmd) && !out.has(cmd)) || aliases.has(v)) continue;
    if (!out.has(cmd) && !roomVerb(v, spread)) continue;
    const s = seen.get(cmd) ?? { worked: 0, failed: 0 };
    const ok = !UNKNOWN.test(e.reply);
    if (!ok || (!NOT_NOW.test(e.reply) && e.reply.trim())) tried.set(cmd, [...(tried.get(cmd) ?? []), { ok, here: e.here, at: e.at }]);
    if (!ok) s.failed++;
    else if (!NOT_NOW.test(e.reply) && e.reply.trim()) { s.worked++; if (!s.last || (e.at ?? '') >= s.last.at) s.last = { at: e.at ?? '', reply: e.reply }; }
    else continue;
    seen.set(cmd, s);
  }
  // what one needs Scar to hold (one only ever refused for that is a command of the room's too)
  const needs = new Map<string, string | null>();
  for (const e of replies) { const used = KEY_USED.exec(e.reply)?.[1].toLowerCase(), cmd = tidy(e.cmd); if (used) needs.set(cmd, used); else if (KEY_MISSING.test(e.reply) && !needs.has(cmd)) needs.set(cmd, null); }
  for (const cmd of needs.keys()) at(cmd, 'seen');
  // a verb typed many ways ("buy beer", "buy 10 ale", "buy mead") is one command: "buy …"
  const byVerb = new Map<string, string[]>();
  for (const [cmd, s] of seen) if (s.worked && !out.has(cmd)) byVerb.set(verbOf(cmd), [...(byVerb.get(verbOf(cmd)) ?? []), cmd]);
  for (const [v, cmds] of byVerb) {
    const many = cmds.length > 2;
    for (const cmd of cmds) {
      const s = seen.get(cmd)!, c = at(many ? `${v} …` : cmd, 'seen');
      c.worked += s.worked; c.failed += s.failed;
      if (s.last && (!c.last || s.last.at >= c.last.at)) c.last = s.last;
      if (many) (c.forms ??= []).push(cmd);
    }
  }
  for (const [cmd, c] of out) { const s = seen.get(cmd); if (s && (c.source !== 'seen' || !c.worked)) { c.worked = s.worked; c.failed = s.failed; c.last = s.last; } }
  // (it has worked here, and has been met with "What?" here: it depends on something. A ticket bought on a pier, on the ship)
  // (a ticket is sold by the ship's captain, who stands on the pier only while his ship is in: the one who calls its
  // passengers aboard, in the lines kept from its arrivals; "buy ticket" was "What?" 21 times in Scar's logs, each
  // with no captain there yet)
  const pier = Object.keys(r.transit ?? {}).length > 0, captain = captainOf(r);
  for (const c of out.values()) {
    if (c.when) continue;
    if (needs.has(c.cmd)) { const what = needs.get(c.cmd); if (what) c.when = { on: 'holding', what: ctx.object?.(what) ?? what }; else c.unsettled = true; continue; }
    if (pier && /^buy ticket\b/.test(c.cmd)) c.when = captain ? { on: 'present', what: captain } : { on: 'ship' };
    else if (pier && /^(?:board|disembark)\b/.test(c.cmd)) c.when = { on: 'ship' };
    else if (c.worked && c.failed) {
      // (what decides, from the times themselves: the one who was there every time it worked and never when it didn't,
      // or the hour; nothing made up where they don't say)
      const got = settle((c.forms ?? [c.cmd]).flatMap(f => tried.get(f) ?? []), ctx.night);
      if (got) { c.when = got.when; c.learnt = got.from; } else c.unsettled = true;
    }
  }
  // (a shop that has said it's shut at night: what's bought, sold and listed there waits for the day)
  const nightly = replies.some(e => closesAtNight(e.reply));
  for (const c of out.values()) {
    c.result ??= resultOf(c.cmd, r, has, c.last?.reply) ?? undefined;
    if (nightly && !c.when && c.result && ['lists', 'buys', 'sells', 'prices', 'mends'].includes(c.result.is)) { c.when = { on: 'day' }; delete c.unsettled; }
  }
  // what's on record comes first, as it's said to be
  for (const k of r.commands ?? []) {
    if (k.off) { out.delete(k.cmd); continue; }
    const c = at(k.cmd, k.by);
    if (c.source === 'seen') c.source = k.by;
    if (k.when !== undefined) { if (k.when) c.when = k.when; else delete c.when; delete c.unsettled; }
    // (what he got, read from the game's answer, says more than "an item")
    const own = c.result ?? resultOf(c.cmd, r, has) ?? undefined;
    c.result = k.result && !(k.result.is === 'gives' && own?.is === 'gives') ? k.result : own;
  }
  const rank = { listing: 0, player: 1, claude: 1, seen: 1, exit: 2 };
  return [...out.values()].sort((a, b) => rank[a.source] - rank[b.source] || a.cmd.localeCompare(b.cmd));
}

/**
 * What a command that only sometimes works depends on, from the times it was tried: someone (or a ship) there each
 * of at least two times it worked and none of the times it didn't; else the hour, where every time it worked was by
 * day and every time it didn't by night, or the other way round. Null: the times don't say.
 */
export function settle(tried: Tried[], night?: (at: string) => boolean | undefined): { when: Condition; from: { worked: number; failed: number } } | null {
  const seen = tried.filter(t => t.here), ok = seen.filter(t => t.ok), no = seen.filter(t => !t.ok);
  if (ok.length >= 2 && no.length >= 1) {
    const gone = new Set(no.flatMap(t => t.here!));
    const each = ok[0].here!.filter(d => !gone.has(d) && ok.every(t => t.here!.includes(d)));
    if (each.length === 1) return { when: each[0] === '(ship)' ? { on: 'ship' } : { on: 'present', what: each[0] }, from: { worked: ok.length, failed: no.length } };
  }
  if (night) {
    const hours = tried.map(t => ({ ok: t.ok, n: t.at ? night(t.at) : undefined })), w = hours.filter(h => h.ok), f = hours.filter(h => !h.ok);
    if (hours.every(h => h.n !== undefined) && w.length >= 2 && f.length >= 1 && w.every(h => h.n === w[0].n) && f.every(h => h.n === !w[0].n)) return { when: { on: w[0].n ? 'night' : 'day' }, from: { worked: w.length, failed: f.length } };
  }
  return null;
}

/** The captain who sells a pier's tickets: whoever called "Welcome to Genesis ShipLines!" or "Buy your tickets" there. */
export function captainOf(r: CommandRoom): string | null {
  for (const tr of Object.values(r.transit ?? {})) for (const lines of Object.values((tr as { arrivals?: Record<string, string[]> })?.arrivals ?? {})) for (const l of lines) {
    const m = /^(?:The |An? )?(.+?) (?:says|sings|shouts|chirps|chatters|rumbles|growls|whispers|booms|calls|yells|announces|exclaims)\w*: .*(?:Genesis ShipLines|Buy your tickets)/i.exec(l.trim());
    if (m) return m[1].toLowerCase();
  }
  return null;
}

/** What a command depends on, in words; '' when it always works. */
export function whenText(c: { when?: Condition; unsettled?: boolean; learnt?: { worked: number; failed: number } }): string {
  if (c.when && c.learnt) return `${whenText({ when: c.when })} (worked out from ${c.learnt.worked} times it worked and ${c.learnt.failed} it didn't)`;
  if (!c.when) return c.unsettled ? 'Doesn\'t always work: what decides isn\'t worked out yet' : '';
  switch (c.when.on) {
    case 'present': return `While the ${c.when.what} is here`;
    case 'ship': return 'While a ship is in';
    case 'night': return 'By night';
    case 'day': return 'By day';
    case 'refused': return `While the way ${c.when.exit} is shut`;
    case 'holding': return `Must Hold: ${c.when.what}`;
  }
}

/**
 * Put a command on record, or change what's kept of it (patch null: take it off the record; off: none of the room's).
 * The player's word gives way only to the player. Returns whether anything changed.
 */
export function setCommand(r: HasCommands, cmd: string, patch: { when?: Condition | null; result?: Result | null; off?: boolean } | null, by: RoomCmd['by'], at = new Date().toISOString()): boolean {
  const key = tidy(cmd), i = (r.commands ?? []).findIndex(c => c.cmd === key), had = i >= 0 ? r.commands![i] : undefined;
  if (!key || (had?.by === 'player' && by !== 'player')) return false;
  if (patch === null) {
    if (!had) return false;
    r.commands!.splice(i, 1);
    if (!r.commands!.length) delete r.commands;
    return true;
  }
  const next: RoomCmd = { ...(had ?? {}), cmd: key, by, at };
  if (patch.when !== undefined) next.when = patch.when && (patch.when.on === 'present' || patch.when.on === 'holding') ? { on: patch.when.on, what: patch.when.what.trim().toLowerCase().replace(/^(?:the|an?) /, '') } : patch.when;
  delete (next as { needs?: unknown }).needs; // (how a dependency was first kept, for a day: free text and "sometimes", which nothing could check)
  if (patch.result !== undefined) { if (patch.result) next.result = patch.result; else delete next.result; }
  delete (next as { note?: unknown }).note; // (what it does was typed in, for an hour)
  if (patch.off !== undefined) { if (patch.off) next.off = true; else delete next.off; }
  if (had && JSON.stringify({ ...had, at: '' }) === JSON.stringify({ ...next, at: '' })) return false;
  if (had) r.commands![i] = next; else (r.commands ??= []).push(next);
  return true;
}
/** Two records of one room made one: the player's first, then any over none. */
export function mergeCommands(a: HasCommands, b: HasCommands) {
  for (const x of a.commands ?? []) { const i = (b.commands ?? []).findIndex(y => y.cmd === x.cmd); if (i < 0) (b.commands ??= []).push(x); else if (x.by === 'player' && b.commands![i].by !== 'player') b.commands![i] = x; }
}
