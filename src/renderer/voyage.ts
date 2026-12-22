// Travelling to a room anywhere, across zones: walk to the dock, board the ship when it's in (trying
// again now and then until it is), stay aboard until it calls at the right port, disembark there, and
// walk on. Used by both the player's walker (double-click, /goto) and Claude's walk_to.
//
// Ships come and go, so a transit is tried, and when the game turns it down ("the ship isn't here",
// "you can't disembark at sea") ScottMud waits: for the line the game printed just before it worked
// last time (learnt on every trip: "The ship arrives in Kalaman."), or a while if nothing has been
// learnt yet, and tries again. Getting off at the wrong port (only before the arrival line is known)
// means boarding again straight away.
//
// Boarding goes at once when a ship is in (else it waits for one, and its captain's welcome: a ticket can only be
// bought from the captain). If the game says you need a ticket ("You have no ticket"), buy one and board in the same
// breath: ships only wait a minute. Getting off goes the way "Disembark on arrival" does (io.disembark).

import type { Mapper, Leg } from './mapper';
import { abbreviate, isStdDir, roomTitle } from './mapper';
import { SHIP_DOCKED } from './ships';

export interface VoyageIO {
  mapper: Mapper;
  /** Send one command (at once: no pause) and wait for the game's answer, which it returns. Throws if it can't be sent (paused, stopped…). */
  send(cmd: string): Promise<string | void>;
  /** Wait for a game line matching `match`, at most `ms`; true if one came. */
  waitLine(match: (line: string) => boolean, ms: number): Promise<boolean>;
  /** Tell the player how it's going. */
  say(text: string): void;
  /** The trip was called off (the player typed, pressed Esc, /stop…). */
  cancelled(): boolean;
  /** Give up waiting after this time (ms since epoch) and report "still waiting" (Claude's calls can't block for long). */
  deadline?: number;
  /** Route around rooms marked dangerous (Claude's trips). */
  safe?: boolean;
  /** Before each step on foot after the first: a rest while Scar is worn out. */
  pace?: () => Promise<void>;
  /**
   * At a berth: whether a ship is in now (the room shows one). Not in: no ticket and no boarding until one comes in
   * and its captain calls for passengers ("buy ticket" with no captain there is "What?").
   */
  shipIn?: () => boolean;
  /** Getting off at the right port: done the way "Disembark on arrival" does it (it says so, then the command). */
  disembark?: (cmd: string, port: string | undefined) => Promise<string | void>;
}

export interface VoyageResult {
  status: 'arrived' | 'failed' | 'cancelled' | 'waiting';
  message: string;
  room: string | null;
}

/** How long to wait before trying a transit again when no arrival line is known yet. */
export const RETRY_MS = { board: 40_000, leave: 30_000 };
/** Even with a known arrival line, try again after this long in case it was missed. */
export const LONG_WAIT_MS = 4 * 60_000;
/** Give up on a transit after this long. */
export const GIVE_UP_MS = 40 * 60_000;

/** The game turning down boarding for want of a ticket ("The captain howls: You have no ticket, …"). */
export const NO_TICKET = /\b(?:no|need an?|without an?|buy an?|show (?:me )?your|where is your) ticket\b/i;
/**
 * A ship ready to board: its captain's welcome ("Welcome to Genesis ShipLines! The clipper ship leaves
 * for Kabal in 60 seconds!", "Last Call…"), or (before any line is learnt for this berth) a ship coming
 * in. A ship only just in may not be ready yet ("not ready for boarding"): the welcome is the one to wait for.
 */
export const SHIP_IN = /\b(?:ship|boat|sloop|vessel|ferry|galley|barge|cog|schooner|trawler|carrack|longship|raft|clipper)\b.*\b(?:navigates in|arrives|docks|lands|pulls in|moors|comes in|sails in)\b|\bWelcome to Genesis ShipLines!|\bLast Call from Genesis ShipLines!|\bleaves for [\w' -]+ in \d+ seconds\b/i;
/**
 * The ship's captain at the berth now, calling for passengers or turning one away for want of a ticket: the ship is
 * in and boardable this minute. Its lines often come just after the reply to "buy ticket" or "board" (Sparkle's Berth 9,
 * 2026-12-22: "buy ticket" was "What?" with no captain yet, then "board ship" brought him, his welcome and "You have no
 * ticket" after its prompt, and the trip waited for the next ship instead of buying and boarding this one).
 */
export const CAPTAIN_HERE = /Welcome to Genesis ShipLines!|Last Call from Genesis ShipLines!|Buy your tickets or stay ashore|you have no ticket|leaves for [\w' -]+ in \d+ seconds\b/i;
/** Boarding refused because the ship has only just come in: wait for the captain's welcome. */
export const NOT_READY = /\bnot ready for boarding\b|\bisn'?t ready\b/i;
/** No money for the fare ("You cannot afford the ticket."): waiting for another ship won't help. */
export const NO_MONEY = /\b(?:cannot|can'?t|could not|couldn'?t) afford\b|\bnot (?:have )?enough (?:money|coins)\b|\byou don'?t have enough (?:money|coins)\b/i;
/** Got a ticket ("You get a white ticket from …"). */
const GOT_TICKET = /^You (?:get|buy|receive) an? [\w -]*\bticket\b/im;
/** Holding a ticket bought earlier and not used yet (boarding was refused after it): don't buy another. */
let ticketHeld = false;

/**
 * Board from here, now: the boarding command, and if the game wants a ticket, "buy ticket" and board
 * again straight away. 'aboard' (moved), 'not-in' (no ship to board), or 'no-ticket' (buying failed).
 */
export async function boardNow(io: Pick<VoyageIO, 'mapper' | 'send'>, cmd: string): Promise<{ result: 'aboard' | 'not-in' | 'no-ticket' | 'no-money'; reply: string }> {
  const m = io.mapper;
  const before = m.current?.id;
  const moved = () => !!m.current && m.current.id !== before;
  // the ticket first (unless one bought earlier is still in hand), then board
  let bought = '';
  if (!ticketHeld) {
    bought = String(await io.send('buy ticket') ?? '');
    if (GOT_TICKET.test(bought)) ticketHeld = true;
  }
  let reply = String(await io.send(cmd) ?? '');
  if (moved()) { ticketHeld = false; return { result: 'aboard', reply }; }
  // (a reply can come a command late: the fare refused shows in either)
  if (NO_MONEY.test(`${bought}\n${reply}`)) return { result: 'no-money', reply: `${bought}\n${reply}`.trim() };
  if (NO_TICKET.test(reply)) {
    // the ticket didn't take (or we thought we had one): buy and board in the same breath
    ticketHeld = false;
    bought = String(await io.send('buy ticket') ?? '');
    if (GOT_TICKET.test(bought)) ticketHeld = true;
    reply = String(await io.send(cmd) ?? '');
    if (moved()) { ticketHeld = false; return { result: 'aboard', reply }; }
    if (NO_MONEY.test(`${bought}\n${reply}`)) return { result: 'no-money', reply: `${bought}\n${reply}`.trim() };
    return { result: NO_TICKET.test(reply) ? 'no-ticket' : 'not-in', reply: `${bought}\n${reply}`.trim() };
  }
  return { result: 'not-in', reply: `${bought}\n${reply}`.trim() };
}

/** The ship has left port (after it, a dock is a new port, not the one we boarded at). */
export const UNDERWAY = /\byou are underway\b|\bcatching the wind\b|\bsets? sail\b|\bcasts? off\b|\bweighs? (?:the )?anchor\b|\b(?:leaves?|leaving|left) (?:the )?(?:port|dock|pier|harbou?r|quay|berth)\b|\bstarts? moving\b|\bpulls? away\b|\bhoists? the sails?\b|\bunder ?way\b|\b(?:ship|boat|sloop|vessel|galley|cog)\b[^.]*\bsails\b(?! in)/i;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();

export async function travel(io: VoyageIO, targetId: string): Promise<VoyageResult> {
  const m = io.mapper;
  const here = () => m.current?.id ?? null;
  const name = (id: string) => { const r = m.data.rooms[id]; return r ? roomTitle(r).replace(/\.$/, '') : id; };
  const zoneName = (id: string) => (m.zoneTitle(id) || 'another zone');
  const timeLeft = () => (io.deadline ?? Infinity) - Date.now();
  let replans = 0;

  while (here() !== targetId) {
    if (io.cancelled()) return { status: 'cancelled', message: 'Stopped.', room: here() };
    const legs = m.route(targetId, io.safe);
    if (!legs) return { status: 'failed', message: `No known way from here to ${name(targetId)}${m.zoneOf(targetId) && m.zoneOf(targetId) !== m.zoneOf() ? ` (in ${m.zoneOf(targetId)!.name})` : ''}.`, room: here() };
    if (++replans > 20) return { status: 'failed', message: 'The route kept changing under us; stopping here.', room: here() };
    const leg = legs[0];
    if (leg.kind === 'walk') {
      const r = await walkLeg(io, leg);
      if (r) return r;
      continue;
    }
    const r = await transitLeg(io, leg, legs[1], targetId, zoneName, name, timeLeft);
    if (r) return r;
  }
  return { status: 'arrived', message: `Arrived: ${name(targetId)}.`, room: here() };
}

async function walkLeg(io: VoyageIO, leg: Extract<Leg, { kind: 'walk' }>): Promise<VoyageResult | null> {
  const m = io.mapper;
  let first = true;
  for (const step of leg.path) {
    if (io.cancelled()) return { status: 'cancelled', message: 'Stopped.', room: m.current?.id ?? null };
    if (!first) await io.pace?.();
    first = false;
    const from = m.current;
    const expect = from?.exits[step] ?? null;
    let reply = String(await io.send(isStdDir(step) ? abbreviate(step) : step) ?? '');
    // worn out: rest, then the same step again
    for (let rests = 0; m.current?.id === from?.id && /\btoo (?:tired|exhausted|weary)\b/i.test(reply) && rests < 10 && !io.cancelled(); rests++) {
      io.say('Scar is too tired to go on: resting, then walking on.');
      await new Promise(r => setTimeout(r, 8000));
      await io.pace?.();
      reply = String(await io.send(isStdDir(step) ? abbreviate(step) : step) ?? '');
    }
    const now = m.current;
    if (!now || now.id === from?.id || (expect && now.id !== expect)) {
      return { status: 'failed', message: `"${step}" didn't go where the map said.`, room: now?.id ?? null };
    }
  }
  return null;
}

/**
 * One board / disembark. `next` is the leg after it: when it's another transit from the ship (the
 * disembark), we don't need anything from this one but getting aboard.
 */
async function transitLeg(io: VoyageIO, leg: Extract<Leg, { kind: 'transit' }>, _next: Leg | undefined, _target: string,
  zoneName: (id: string) => string, name: (id: string) => string, timeLeft: () => number): Promise<VoyageResult | null> {
  const m = io.mapper;
  const from = m.data.rooms[leg.from];
  const boarding = m.zone(from?.zone)?.kind !== 'ship';
  const arrivals = m.arrivalLines(leg.from, leg.cmd, leg.to).map(norm).filter(Boolean);
  const started = Date.now();
  let announced = false;
  // Aboard: the port we want, when the ship names it ("We have arrived at Sparkle!"): a named port
  // that isn't it is not our stop.
  const dest = m.data.rooms[leg.to], destZone = m.zone(dest?.zone);
  const destWords = norm([dest?.name ?? '', dest?.desc ?? '', m.zoneTitle(dest?.zone), destZone?.name ?? '', ...(destZone?.places ?? [])].join(' '));
  const namesOtherPort = (l: string) => { const pm = /\bwe have arrived (?:at|in) ([^!.]+)/i.exec(l); return !!pm && !destWords.includes(norm(pm[1])); };
  // Aboard, never get off before the ship has sailed: until then the dock is the one we boarded at.
  let underway = !boarding && m.linesHere().some(l => UNDERWAY.test(l));
  // a learnt arrival line, or (boarding) any ship coming in, or (aboard, under way) the ship docking:
  // try at once, before it sails again
  const isArrival = (l: string) => {
    const n = norm(l);
    const learnt = arrivals.some(a => a && (n === a || n.includes(a)));
    if (boarding) return learnt || SHIP_IN.test(l) || CAPTAIN_HERE.test(l);
    // (a ship docking, or announcing our port, after we got aboard has sailed, whatever its crew said when it left)
    if (UNDERWAY.test(l) || SHIP_DOCKED.test(l) || learnt) underway = true;
    if (!underway || namesOtherPort(l)) return false;
    return learnt || SHIP_DOCKED.test(l);
  };
  // (boarding: at once only if a ship is in; else wait for one to come in, and its captain's welcome)
  const first = (boarding && io.shipIn?.() !== false) || (!boarding && underway && m.linesHere().some(isArrival)) ? 0 : 1;
  // (boarding again at once, not after the next ship comes in: the captain spoke during or just after the last try)
  let quick = false, quickTries = 0, lastBoardReply = '', seenBeforeBoard = 0;
  for (let tries = first; ; tries++) {
    if (io.cancelled()) return { status: 'cancelled', message: 'Stopped.', room: m.current?.id ?? null };
    if (m.current?.id !== leg.from) return null; // moved some other way: plan again from here
    if (quick) { quick = false; await new Promise(r => setTimeout(r, 1200)); }
    else if (tries > 0) {
      if (!announced) {
        announced = true;
        io.say(boarding
          ? `Waiting at ${name(leg.from)} for the ship (${zoneName(leg.zone)}); trying "${leg.cmd}" again when it comes in.`
          : `Staying aboard until we reach ${name(leg.to)}${arrivals.length ? '' : '; trying to get off now and then'}.`);
      }
      const wait = arrivals.length ? LONG_WAIT_MS : RETRY_MS[boarding ? 'board' : 'leave'];
      const left = timeLeft();
      if (left <= 0) return { status: 'waiting', message: boarding ? `Still waiting for the ship at ${name(leg.from)}.` : `Still aboard, waiting for ${name(leg.to)}.`, room: m.current?.id ?? null };
      await io.waitLine(isArrival, Math.min(wait, left));
      if (io.cancelled()) return { status: 'cancelled', message: 'Stopped.', room: m.current?.id ?? null };
      if (Date.now() - started > GIVE_UP_MS) return { status: 'failed', message: `Gave up after ${Math.round(GIVE_UP_MS / 60000)} minutes: "${leg.cmd}" never worked.`, room: m.current?.id ?? null };
    }
    if (!boarding && !underway && Date.now() - started > 3 * 60_000) underway = true; // a ship whose sailing we can't read: it has surely left by now
    if (!boarding && !underway) continue; // still in the port we boarded at: keep waiting
    const before = m.current?.id;
    if (boarding) {
      seenBeforeBoard = m.linesHere().length;
      const b = await boardNow(io, leg.cmd);
      lastBoardReply = b.reply;
      if (b.result === 'no-money') return { status: 'failed', message: `Can't afford the ticket at ${name(leg.from)}: Scar has no coins on him to pay the fare. Withdraw some at a bank, then go on.`, room: m.current?.id ?? null };
      if (b.result === 'no-ticket') return { status: 'failed', message: `Couldn't get a ticket at ${name(leg.from)}: ${b.reply.split('\n').filter(Boolean).slice(-2).join(' ')}`, room: m.current?.id ?? null };
    } else {
      const port = [...m.linesHere()].reverse().map(l => /\bwe have arrived (?:at|in) ([^!.]+)/i.exec(l)?.[1]).find(Boolean)?.trim();
      await (io.disembark ? io.disembark(leg.cmd, port) : io.send(leg.cmd));
    }
    const now = m.current;
    if (boarding && (!now || now.id === before) && quickTries < 3) {
      // (the captain's lines can trail the reply: a moment for them, then look at the reply and what came after)
      await new Promise(r => setTimeout(r, 1500));
      if (m.current?.id === before && (CAPTAIN_HERE.test(lastBoardReply) || m.linesHere().slice(Math.max(0, seenBeforeBoard)).some(l => CAPTAIN_HERE.test(l)))) { quick = true; quickTries++; continue; }
    }
    if (!now || now.id === before) continue; // not now (the ship isn't in / is at sea)
    if (now.id === leg.to || (boarding && now.zone === leg.zone)) return null; // aboard, or off at the right port
    if (!boarding) {
      // got off at another port: get back on before the ship leaves, and keep going
      const shipZone = from?.zone;
      const back = Object.entries(now.transit ?? {}).find(([, tr]) => tr.dests.some(d => m.data.rooms[d]?.zone === shipZone));
      io.say(`That was ${name(now.id)}, not ${name(leg.to)}: back aboard.`);
      await boardNow(io, back?.[0] ?? 'board');
      if (m.current?.zone === shipZone) continue;
      return null; // the ship left without us: plan again from here
    }
    return null; // somewhere unexpected: plan again
  }
}
