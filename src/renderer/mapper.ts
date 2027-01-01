// Auto-mapper core: recognises rooms (GMCP Room.Info or text), tracks movement,
// builds a graph with grid coordinates and finds paths. No DOM code here.

import { Lead } from './lead';
import type { MapperConfig } from '../shared/types';
import { sectionId, sectionTitle } from '../shared/mapsection';
import { ROOM_RESET_MIN_MS } from './mechanics';
import { type Facts, type SaleId, type FactId, type FactBy, yes, known, setFact, mergeFacts, takeOldFlags } from './roomfacts';
import { setListing, mergeListings, type Listings } from './listings';
import { setCommand, mergeCommands, type RoomCmd, type Condition, tidy } from './roomcommands';
import type { Result } from './commandresult';

export interface Room {
  /** Genesis's own grid place (room.info x, y), where the area gives one: which way one room lies from another. */
  gxy?: [number, number];
  id: string;
  /** What the room is known to be and how it stands (a shop, dangerous, dark, of interest…), with who said so: roomfacts.ts. */
  facts?: Facts;
  /** For each thing it sells, the command that lists it: listings.ts. */
  listings?: Listings;
  /** How many a bulk buy asks for in this shop, set by the player (none: ten, or what the shop says it sells at most: shop.ts). */
  bulkBuy?: number;
  /** What's been said of the commands that work here (added by hand, what one depends on, none of the room's): roomcommands.ts. */
  commands?: RoomCmd[];
  name: string;
  /** The room's short description as "glance" shows it (saved by the describe routine). */
  short?: string;
  desc: string;
  /** exit name -> destination room id (null = not explored yet) */
  exits: Record<string, string | null>;
  /** Exits you deleted as false: left out even though the game keeps listing them. */
  removed?: string[];
  /**
   * A way out that stands for a direction: walked in "south" to a room that lists only "out", so
   * "out" goes north ({ out: 'north' }). Drawn that way, and typing "north" there sends "out".
   * The player can set any exit's (setExitWay): those are in `wayByPlayer`, and walking doesn't change them.
   */
  implied?: Record<string, string>;
  wayByPlayer?: string[];
  /**
   * Exits that only open after doing something first ({ east: ['pull leather-bound book'] }): learnt
   * when a move works right after that action, and done first whenever anyone goes that way.
   */
  prereq?: Record<string, string[]>;
  /**
   * What to do instead when a move is refused ({ east: ['knock'] }: Bree's gate by night, where knocking
   * carries you through, while by day you just walk). Learnt when a refused move is followed by an
   * action that takes you where the move leads; used whenever that move is refused.
   */
  fallback?: Record<string, string[]>;
  /** The area of its zone it's part of ("Orc camp"): an id in MapData.areas. */
  areaId?: string;
  /** The game's own map section it's on (shared/mapsection.ts): none for a room on no game map. */
  sec?: string;
  /**
   * Things here that a skill stood in the way of ("You can't make out the runes", "too steep to climb"):
   * the skill, Scar's training count in it then, and the game's words. When he has trained it since,
   * the room is due another look.
   */
  skillGates?: { skill: string; rev: number; text: string; at: string; cmd?: string }[];
  /** A write-up set aside when the room was sent back to be described again. */
  previousSummary?: string;
  /** Left out of areas on purpose (a road, a path between places): not offered for grouping again. */
  noArea?: boolean;
  /** The player put this room in its area, or out of any, by hand: Claude's area tools leave it as it is. */
  areaByPlayer?: boolean;
  /** A stretch split here: the way out (one of its two exits) that no longer joins this room's stretch to the next. */
  stretchCut?: string;
  /**
   * What searching it for herbs has shown (std/room/description.c search_for_herbs): 'spot' when the room grows herbs
   * ("You search everywhere, but find no herbs." or a find), 'none' when it has no herb search at all ("Your search
   * reveals nothing special.", std/object.c: no search function), and each herb found here, how often and when last.
   */
  herbs?: {
    spot: 'spot' | 'none'; found?: Record<string, { n: number; last: string }>;
    /** The room's own count of searches, as the game keeps it (searched: +2 a find, +1 a miss), and the last search. */
    count?: number; lastAt?: string;
    /** The player said which it is: a search that finds nothing special doesn't change it. */
    by?: 'player';
  };
  /** Locked together with the other rooms that have the same lock: Arrange keeps their layout, and moving one moves them all. */
  lock?: string;
  x: number; y: number; z: number;
  /** The zone (one separate map) the room belongs to: everywhere you can walk to, or one ship. */
  zone?: string;
  /**
   * Exits that take you to another zone (board a ship, disembark): where each has led so far (a ship
   * calls at several ports), the game's lines that announced the arrival there, and its last refusal.
   */
  transit?: Record<string, Transit>;
  area?: string;
  sig: string;
  notes?: string;
  visits: number;
  /** exit name -> the game's message the last time that exit refused us */
  blocked?: Record<string, string>;
  /** Exits that are doors (GMCP room.info "doors": std/room/exits.c query_door_cmds, each door's pass commands), open
   *  or shut: the game doesn't say which. A step typed ahead through one is dropped (Mapper.stepRefusal). */
  doors?: string[];
  /** Directions that worked although the game doesn't list them (non-obvious exits). */
  hidden?: string[];
  /** Exits that are portals: a command that takes Scar somewhere by magic ("move me"), not a way you walk. Drawn as a portal at both ends, no line. */
  portals?: string[];
  /** GMCP sent it blank (no title, text or exits): what it is comes from the game's text, or it was only on the way somewhere. */
  blank?: boolean;
  /** Unlisted directions tried with no result ("tested, nothing there"). */
  probed?: string[];
  /** What exploring the room turned up (recorded by Claude or by hand). */
  findings?: Finding[];
  /** A full write-up of the room. */
  summary?: string;
  /** Set when the room was fully described (or marked as having nothing to find). */
  explored?: Explored;
}

export interface Explored {
  status: 'described' | 'nothing';
  by: 'claude' | 'player';
  at: string;
  /** What the room looked like then, to notice later changes. */
  name: string;
  exits: string[];
  desc: string;
}

export type ExploreStatus = 'none' | 'partial' | 'described' | 'nothing';

/** The room's non-obvious exits: ones that work although the game doesn't list them (found by walking or probing). */
export function hiddenExits(r: Room): Set<string> {
  return new Set([...(r.hidden ?? []), ...(r.findings ?? []).filter(f => f.kind === 'hidden_exit' && f.exit).map(f => normalizeDir(f.exit!))]);
}

export function exploreStatus(r: Room): ExploreStatus {
  // (once described, a room stays described: many rooms read differently by day and night, so
  // a different description or exit list later doesn't mean it changed)
  if (r.explored) return r.explored.status;
  return r.findings?.length ? 'partial' : 'none';
}

export interface Finding {
  /** What was found, e.g. "loose stone". */
  item: string;
  /** What the game said about it. */
  description: string;
  /** The command that revealed it, e.g. "exa tapestry". */
  revealedBy?: string;
  kind: 'item' | 'feature' | 'hidden_exit' | 'npc' | 'note';
  /** For hidden exits: the exit command. */
  exit?: string;
  at: string;
}

export interface Transit {
  /** Every room this exit has led to, most recent last. */
  dests: string[];
  /** Per destination: the game's unprompted lines just before it worked (e.g. "The ship arrives in Kalaman."), to know when to try again. */
  arrivals?: Record<string, string[]>;
  /** The game's answer the last time it didn't work (the ship wasn't there). */
  refused?: { message: string; at: string };
}

/**
 * A separate map: everywhere you can walk to without boarding anything ('land'), one ship, or a sub-map
 * ('interior': a chunk of the zone it's in, shown there as one tile: a building's inside entered with
 * "enter smial", or any stretch of rooms you fold away, reached from any direction; walked in and out
 * of on foot, so routes go straight through it).
 * Zones connect only through transit exits (board, disembark…).
 */
const KIND_RANK: Record<Zone['kind'], number> = { land: 0, interior: 1, ship: 2 };

export interface Zone {
  id: string; name: string; kind: 'land' | 'ship' | 'interior';
  /** Sub-maps: the zone it's part of (land, or another sub-map). */
  parent?: string;
  /** Sub-maps: where its tile sits on that zone's map (else next to its door). */
  at?: { x: number; y: number; z: number };
  /** The tile was placed before the way back out was known: it moves to match once that exit is walked. */
  atGuess?: boolean;
  /** named by the player or Claude (not a placeholder) */
  named?: boolean;
  /** Ships: the land zones it has been boarded at or left at, in the order first seen (its route). */
  ports?: string[];
  /** Land: the continent or domain it's part of ("Middle Earth"), when the place itself is one of its harbours or towns. */
  continent?: string;
  /** Ships: the places of its ports, as they were called when it called there (kept when land zones join). */
  places?: string[];
  /** Ships: where the berth it was boarded at says it goes ("Berth 4 - Kalaman"), until it has been there. */
  bound?: string;
}

/** Where a berth says its ship goes: "Berth 4 - Kalaman", "A sign marks this berth for Kalaman." */
export function berthDestination(r: { name: string; short?: string; desc: string }): string | undefined {
  for (const t of [r.short ?? '', r.name]) { const m = /\bberth\b[^-–—:]*[-–—:]\s*([A-Z][\w' ]{1,40}?)\s*\.?$/i.exec(t.trim()); if (m) return m[1].trim(); }
  const m = /\bberth (?:is )?for (?:the )?([A-Z][\w']+(?: [A-Z][\w']+)*)/.exec(r.desc);
  return m?.[1];
}

export interface MapData {
  version: 1;
  /** How soon a searched-out room has been seen to grow herbs again (ms): the wait shortens to it. */
  herbResetSeen?: number;
  rooms: Record<string, Room>;
  currentId: string | null;
  nextId: number;
  zones?: Record<string, Zone>;
  nextZone?: number;
  /** Areas: named parts of a zone ("Orc camp", "Sarn Ford"), each a group of its rooms (Room.areaId). */
  areas?: Record<string, Area>;
  nextArea?: number;
  /** The roads and countryside the player had taken out of areas before hand-placed rooms were locked: locked once. */
  areaLocksV1?: boolean;
  /** Ships' rooms that had been left on a land map moved onto ships of their own: once. */
  shipsCleanV1?: boolean;
  /** Portals that were never portals (a look taken for one, a plain compass exit flagged) cleaned out: once. */
  portalsCleanV1?: boolean;
  /** The game's map sections met (shared/mapsection.ts), with the name their art gives, where it gives one. */
  sections?: Record<string, { title?: string }>;
  /** Rooms' sections read back from the session logs: once. */
  sectionsV1?: boolean;
  /** Blank GMCP rooms that are only on the way somewhere (a spell's in-between: Cadu's statues send "TDK1O0", then nothing), and the room they turned out to lead to. */
  voids?: Record<string, string>;
}

/** The rooms between areas, joined (a road with the places along it): painted together, like an area. */
export interface Stretch { id: string; zone: string; rooms: string[] }
/** More rooms than this and a stretch splits where its rooms' names change. */
export const STRETCH_MAX = 60;

/** A named part of a zone: a village, a camp, a stretch of forest. Its rooms say they're in it (Room.areaId). */
export interface Area {
  id: string; name: string; zone: string; note?: string;
  /** Made by ScottMud from one of the game's map sections (that section's id), named as best it could: Claude or the
   *  player names it properly (renaming it makes it a real one). */
  provisional?: string;
  /** The game's map sections (shared/mapsection.ts) this area is: a room walked into on one of them is put here. */
  secs?: string[];
}

export const emptyMap = (): MapData => ({ version: 1, rooms: {}, currentId: null, nextId: 1, zones: {}, nextZone: 1 });

/** Commands that take you onto a vessel, and off one ("bd": Genesis ShipLines' own short way to board, as "bt" buys the ticket). */
const BOARD_RE = /^(?:board|embark|bd)\b|^(?:enter|climb onto|climb aboard|go aboard|step aboard|go onto)\s+(?:the\s+)?(?:ship|boat|ferry|galley|vessel|barge|raft|carriage|wagon|coach|cart)\b/i;
const LEAVE_RE = /^(?:disembark|debark|unboard|go ashore|land)\b|^(?:leave|exit|get off)\s+(?:the\s+)?(?:ship|boat|ferry|galley|vessel|barge|raft|carriage|wagon|coach|cart)\b/i;
/** Does this command move you between zones? 'board' (onto a ship) or 'leave' (off it), else null. */
/** Going into something ("enter smial", "in", "go inside", "crawl into hole"): starts an interior's sub-map. */
const ENTER_RE = /^(?:enter|in|inside|(?:go|step|walk|crawl|climb|duck|squeeze|slip)\s+(?:in|inside|into|through)|(?:go|step|walk|crawl|climb|duck)\s+in)\b/i;
/** Coming out of it ("out", "leave", "exit", "go outside"). */
const EXIT_RE = /^(?:out|outside|leave|exit|(?:go|step|walk|crawl|climb)\s+(?:out|outside))\b/i;
export const isEnterCmd = (cmd: string) => ENTER_RE.test(cmd.trim()) && !BOARD_RE.test(cmd.trim());
export const isExitCmd = (cmd: string) => EXIT_RE.test(cmd.trim()) && !LEAVE_RE.test(cmd.trim());

export function transitKind(cmd: string): 'board' | 'leave' | null {
  const c = cmd.trim().toLowerCase();
  return BOARD_RE.test(c) ? 'board' : LEAVE_RE.test(c) ? 'leave' : null;
}

const DIRS: Record<string, { abbr: string; v: [number, number, number]; opp: string }> = {
  north: { abbr: 'n', v: [0, -1, 0], opp: 'south' },
  south: { abbr: 's', v: [0, 1, 0], opp: 'north' },
  east: { abbr: 'e', v: [1, 0, 0], opp: 'west' },
  west: { abbr: 'w', v: [-1, 0, 0], opp: 'east' },
  northeast: { abbr: 'ne', v: [1, -1, 0], opp: 'southwest' },
  northwest: { abbr: 'nw', v: [-1, -1, 0], opp: 'southeast' },
  southeast: { abbr: 'se', v: [1, 1, 0], opp: 'northwest' },
  southwest: { abbr: 'sw', v: [-1, 1, 0], opp: 'northeast' },
  up: { abbr: 'u', v: [0, 0, 1], opp: 'down' },
  down: { abbr: 'd', v: [0, 0, -1], opp: 'up' },
};
const ABBR: Record<string, string> = Object.fromEntries(Object.entries(DIRS).map(([k, d]) => [d.abbr, k]));
const EXTRA_OPP: Record<string, string> = { in: 'out', out: 'in', enter: 'out', leave: 'enter', clockwise: 'widdershins', widdershins: 'clockwise' };

export function normalizeDir(cmd: string): string {
  const c = cmd.trim().toLowerCase().replace(/\s+/g, ' ');
  return ABBR[c] ?? c;
}
export const dirVector = (d: string) => DIRS[d]?.v ?? null;
/** The ways given to exits nothing tells the direction of, in this order (Mapper.autoWay). */
const AUTO_WAYS = ['east', 'west', 'south', 'north', 'southeast', 'southwest', 'northeast', 'northwest'];
/** Where to put a room reached by `d` on the map: a compass exit's own direction, or the direction word in an action like "climb up" or "swim north". */
export function placeVector(d: string): [number, number, number] | null {
  const v = dirVector(d);
  if (v) return v;
  const words = d.trim().toLowerCase().split(/\s+/);
  if (words.length < 2) return null;
  for (const w of words.slice(1).reverse()) { const wv = dirVector(normalizeDir(w)); if (wv) return wv; }
  return null;
}
export const opposite = (d: string) => DIRS[d]?.opp ?? EXTRA_OPP[d] ?? null;
export const abbreviate = (d: string) => DIRS[d]?.abbr ?? d;
export const isStdDir = (d: string) => d in DIRS;

export function parseExitList(list: string): string[] {
  return list
    .replace(/\.$/, '')
    .split(/,\s*|\s+and\s+/)
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
}

/** A step on Genesis's grid (x east, y south) as its compass direction. */
const OPP8: Record<string, string> = { north: 'south', south: 'north', east: 'west', west: 'east', northeast: 'southwest', southwest: 'northeast', northwest: 'southeast', southeast: 'northwest' };
const COMPASS8 = new Set(['north', 'south', 'east', 'west', 'northeast', 'northwest', 'southeast', 'southwest']);
/** Which way a place on the game's grid lies from a room (same map section only: each section has its own grid). */
/** How many steps away (by the exits walked) a room in the way can be and still count as this place's own
 * crowding, which a row or column opened beside us fixes; farther, it's a loop come round onto mapped ground. */
const LOCAL_STEPS = 6;
/** The most rooms moved aside for a new one where the game gives a grid. */
const GRID_SHOVE_MAX = 40;

function gridDir(from: { gxy?: [number, number]; sec?: string }, to: [number, number], toSec?: string): string | undefined {
  if (!from.gxy || from.sec !== toSec) return undefined;
  const dx = to[0] - from.gxy[0], dy = to[1] - from.gxy[1];
  if (!dx && !dy) return undefined;
  return GRID_DIRS[`${Math.sign(dx)},${Math.sign(dy)}`];
}
const GRID_DIRS: Record<string, string> = { '1,0': 'east', '-1,0': 'west', '0,1': 'south', '0,-1': 'north', '1,1': 'southeast', '-1,1': 'southwest', '1,-1': 'northeast', '-1,-1': 'northwest' };
export interface SeenRoom {
  name: string;
  desc: string;
  exits: string[];
  /** GMCP-provided id and exit targets, when available */
  gmcpId?: string;
  gmcpExits?: Record<string, string>;
  area?: string;
  coords?: [number, number, number];
  /** Genesis's own grid place for it, where the area gives one (room.info "x", "y": y grows southward). */
  gxy?: [number, number];
  /** The game's map section it's on (the last room.map's), when it gives a grid place. */
  sec?: string;
}

/** A command sent to the MUD, waiting for its response (which ends at the next prompt). */
interface Pending {
  id: number;
  cmd: string;
  /** exit name when the command is a movement */
  dir: string | null;
  sentAt: number;
  lines: string[];
  /** a room was seen while this command was being answered */
  roomDone: boolean;
  /** "enter waterfall", "climb tree"… not a listed exit: a move only if a room appears (no refusal recorded otherwise) */
  tryMove?: boolean;
  /** board / disembark: may take you to another zone */
  transit?: 'board' | 'leave';
}

/** Verbs that may take you somewhere even when the room lists no such exit ("enter waterfall", "climb tree", "squeeze through crack"). */
export const TRY_MOVE_VERBS = new Set(['enter', 'climb', 'swim', 'crawl', 'squeeze', 'go', 'jump', 'dive', 'wade', 'walk', 'slide', 'descend', 'ascend', 'step', 'duck', 'pass', 'board', 'cross', 'leap']);

/** One part of a route: walking inside a zone, or one transit (board / disembark) into another. */
export type Leg = { kind: 'walk'; path: string[]; to: string } | { kind: 'transit'; from: string; cmd: string; to: string; zone: string };

export type MoveOutcome = 'moved' | 'refused' | 'same-room' | 'not-a-move';

export interface MapperEvents {
  /** The response to a command finished (prompt arrived, or the server went quiet). */
  responded(id: number, cmd: string, outcome: MoveOutcome, message: string): void;
  /** A move first judged refused turned out to have worked (its room arrived late). */
  recovered(id: number): void;
  /** Informational message for the user. */
  notice(text: string): void;
  /** The game finished answering a command (prompt arrived or the server went quiet). */
  closed?(id: number): void;
}

const NO_EVENTS: MapperEvents = { responded() {}, recovered() {}, notice() {} };
const RESPONSE_TIMEOUT = 4000; // no prompt at all after a command
const QUIET_TIMEOUT = 1500;    // response lines stopped arriving
/** How long a door walked through is taken to be open still. */
const DOOR_OPEN = 60_000;
/** A door's own line in the room's text (std/door.c), and whether it's open. */
const DOOR_LINE = /^There (?:is|are) (?:an? |two |three )?(open|closed)\b.* leading ([a-z]+)\.$/i;
/** An exit that goes over a door that's shut. */
const OVER_DOOR = /^climb (?:over )?(?:the )?[\w -]*\b(?:gates?|doors?)$/i;
const TYPED_AHEAD_LIMIT = 20_000; // with commands waiting behind it: how long a reply's prompt is waited for
/** A portal: arriving somewhere else this long after a command that wasn't a move ("move me" to the statues:
 *  the spell takes a few seconds, the command's own reply is long over by then). */
const PORTAL_WINDOW = 60_000;
/** Commands that only look or tell (never take Scar anywhere). */
const LOOKISH = /^(?:l|look|glance|exa|examine|x|i|inv|inventory|who|stats|score|health|vitals|skills|levels|compare|appraise|read|search|count|help|time|date|introduced|remembered|keep|unkeep|say|'|ask|tell|whisper|shout|emote|options|alias|meditate|rise|set|list|value|v|h|ha|hp)\b/i; // (ha: health all, his and his foes')
/** The game not understanding a command at all ("What?", "Read what?"): it did nothing. */
const NOT_UNDERSTOOD = /^(?:What ?\?|[A-Z][a-z]+(?: [a-z]+)? what\?)$/;
/** Commands after which Scar may well end up elsewhere without them being a way there (fleeing a fight, following). */
// (a fight's commands, and taking things: Scar elsewhere just after one fled in panic, or was moved by something else.
// "cast cheiropoto" became an exit when he panicked mid-fight, Scar's log of 2026-12-20)
const NOT_PORTAL = /^(?:bt|buy ticket|kill|k|attack|assist|bs|backstab|spar|follow|team|join|lead|wimpy|flee|stop|quit|sneak|hide|cast|c|afocus|eat|drink|quaff|apply|chew|smoke|inhale|wield|unwield|wear|remove|get|take|drop|put|give|sell|buy|light|extinguish|cut)\b/i;
const RECOVER_WINDOW = 10_000; // a room arriving this long after a "refused" move can still be attributed to it

/** Doing something to the room that may open a way ("pull leather-bound book", "push wall", "say mellon"). */
/** A move refused because of how Scar is (worn out, overloaded, fighting, sitting…), not because of the exit. */
/** Actions that keep him busy for a while (a search): the move after one must wait until it's done, or it's refused. */
const TIMED_ACTION = /^\s*search\b/i;
export const isTimedAction = (cmd: string) => TIMED_ACTION.test(cmd);
/**
 * Whether a move's answer reads as the game turning him back, the only kind that marks an exit blocked (drawn red).
 * Refusals are written per area and too many to list (guards, rivers, "This will open in the future"), so any answer
 * counts except what is plainly something else: a room's text (the move worked, and its room was read as the answer),
 * a blow or a health line, another command's reply ("You store two iron morningstars…"), no answer, "What?", or
 * "There is no obvious exit east." (std/room/move.c unq_no_move: the room has no such exit, so the map has him in the
 * wrong room, not an exit that refused him). 2026-12-27: 78 of the 291 blocked exits
 * on Scar's map were these.
 */
const NOT_REFUSAL = [
  /^\(no response\)$/, /^(?:What|\w+ what)\s?\?$/i, /^There is no obvious exit\b/i,
  /\bYou are (?:physically|mentally)\b|\bmentally in\b|\bis (?:slightly hurt|at death's door|somewhat hurt|badly hurt|in agony)\b/i,
  /^You (?:feel calm|cut|slash|hit|smash|pierce|stab|attack|tickle|graze|rake|bruise|batter|massacre|killed)\b/i,
  /^You (?:store|put|get|take|drop|give|sold|sell|buy|bought|wear|wield|remove|light|extinguish|eat|drink|smile|nod)\b/i,
  /^You (?:are|stand) (?:in|on|at|standing|wandering|currently|walking|outside|inside|near|before|beside)\b/i,
];
/** Each sentence's first 30 letters, lower case, of every room description and title on the map. */
export function roomSentences(rooms: Iterable<{ name?: string; desc?: string }>): Set<string> {
  const set = new Set<string>();
  for (const r of rooms) for (const t of [r.name, r.desc]) if (t) for (const s of sentencesOf(t)) set.add(s);
  return set;
}
function sentencesOf(t: string): string[] {
  return String(t).split(/(?<=[.!?])\s+/).map(x => x.trim().slice(0, 30).toLowerCase()).filter(x => x.length >= 20);
}
export function isRefusal(message: string, roomText?: () => Set<string>): boolean {
  const m = message.trim();
  if (!m || NOT_REFUSAL.some(re => re.test(m))) return false;
  // (a room's own text: any sentence of it one of a room's on the map)
  if (roomText) { const set = roomText(); if (sentencesOf(m).some(x => set.has(x))) return false; }
  return true;
}
export const PASSING_REFUSAL = /\btoo (?:tired|exhausted|weary|fatigued)\b|\bcarrying too much\b|\btoo (?:heavy|encumbered|burdened)\b|\bcan(?:no|')t move\b.*\b(?:tired|weight|load)\b|\bwhile (?:fighting|in combat)\b|\bare (?:fighting|in combat)\b|\bflee\b|\b(?:stand|get) up first\b|\bwhile (?:sitting|resting|sleeping)\b|\bare (?:sitting|resting|asleep|sleeping)\b|\bstunned\b|\bparalys|\bbusy with other things\b|\bmust 'stop' to do\b/i;

/** What a sea crossing costs when choosing a route, in walking steps: more than any walk. */
export const SEA_CROSSING = 100_000;

/** The game's name for a room too dark to see. */
export const DARK_NAME = /^A dark room\.?$/i;

const ACTION_RE = /^(?:pull|push|press|turn|twist|rotate|move|lift|raise|lower|open|unlock|touch|knock|slide|shift|kick|tap|ring|yank|tug|light|blow|insert|put|place|say|'|speak|sing|whistle|pray|search|wave)\b/i;

/** A room whose name says it's out in the open (a path, road, field, river bank, tree…), not inside something. */
const OUTDOOR_RE = /\b(?:path|paths|road|street|lane|alley|track|trail|forest|woods?|field|fields|meadow|garden|yard|courtyard|square|outside|clearing|river|riverbank|shore|beach|hill|hilltop|plains?|valley|bridge|ford|marsh|swamp|moor|grove|orchard|tree ?top|branch|crossroads?|highway|pier|dock|harbour|harbor|camp|ruins? of)\b/i;
export function looksOutdoors(r: { name: string; short?: string }): boolean {
  const n = `${r.short ?? ''} ${r.name}`;
  return OUTDOOR_RE.test(n) && !/\b(?:inside|indoors|within)\b/i.test(n);
}

export class Mapper {
  data: MapData;
  enabled = true;
  /** When the server provides Room.Info we stop parsing text for rooms. */
  gmcpRooms = false;
  /** The id (with its "g") of the room the game last said you're in over GMCP, kept even while mapping is off. */
  lastGmcpId: string | null = null;
  /** Server negotiated GMCP: hold text-detected rooms briefly in case Room.Info follows. */
  gmcpAvailable = false;

  private cfg!: { exits: RegExp[]; start: RegExp; fail: RegExp[]; prompt: RegExp };
  private block: string[] = [];
  private collecting: string | null = null;
  private pending: Pending[] = [];
  /** The command whose reply is arriving now (the oldest one not answered yet), or null. */
  answering(): number | null { return this.pending[0]?.id ?? null; }
  /** The blue dot: where the player's steps have taken him, whether or not the game has answered them yet (lead.ts). */
  readonly lead = new Lead(() => this.data.currentId, id => !!this.data.rooms[id], () => this.onLead?.());
  /** The dot's room: where a command typed now will be carried out. */
  get leadRoom(): Room | null { const id = this.lead.room; return id ? this.data.rooms[id] ?? null : null; }
  /** Called when the dot moves, or a step behind it is answered. */
  onLead: (() => void) | null = null;
  /** Counts the map's changes: what's worked out from the whole map is kept until it goes up. */
  rev = 0;

  /**
   * What to send for a direction typed in this room: a special exit that goes that way on the map ("u" -> "climb up"),
   * or a sub-map's door or way out lying that way ("enter smial", "out"). Null: the command as it is.
   */
  exitMeant(r: Room | null, cmd: string, offline = false): string | null {
    const d = normalizeDir(cmd), open = r && !offline ? this.doorOpen(r, d) : undefined;
    if (r && !offline && isStdDir(d) && r.doors?.includes(d)) {
      // a door that way: through it when it's open (or not known: a shut one refuses, and doorInstead goes over it),
      // over it when it's shut
      if (open !== false) return null;
      const over = this.overDoor(r, d);
      if (over) return over;
    }
    // ("climb gate" on a route, and the gate is open: through it)
    if (r && !offline && d in r.exits && OVER_DOOR.test(d)) { const w = this.doorUnder(r, d); if (w && this.doorOpen(r, w)) return w; }
    const known = this.exitTowardTile(r, cmd) ?? this.exitOutToward(r, cmd) ?? specialExitFor(r, cmd, this.data.rooms);
    return known || !r || !isStdDir(d) || d in r.exits ? known : Object.keys(r.exits).find(e => this.autoWay(r, e) === d) ?? null;
  }
  /** The doors of the room he's in, open (true) or shut, as the game last said ("There is an open … leading north."). */
  private doorsNow: { room: string; open: Map<string, boolean> } = { room: '', open: new Map() };
  /** Whether the door that way is open; undefined when not known (not the room he's in, or nothing said). */
  doorOpen(r: Room, d: string): boolean | undefined { return this.doorsNow.room === r.id && r.id === this.data.currentId ? this.doorsNow.open.get(d) : undefined; }
  private readDoors(room: string, lines: string[], fresh: boolean) {
    if (fresh || this.doorsNow.room !== room) this.doorsNow = { room, open: new Map() };
    for (const l of lines) { const m = DOOR_LINE.exec(l.trim()); if (m) this.doorsNow.open.set(normalizeDir(m[2]), m[1].toLowerCase() === 'open'); }
  }
  /** The one way over a shut door ("climb gate"), or null. */
  private overDoor(r: Room, d: string): string | null {
    const to = r.exits[d], ways = Object.keys(r.exits).filter(e => OVER_DOOR.test(e));
    const same = to ? ways.filter(e => r.exits[e] === to) : [];
    if (same.length) return same.length === 1 ? same[0] : null;
    const { [d]: _, ...exits } = r.exits;
    if (to) return null;
    const e = specialExitFor({ ...r, exits }, d, this.data.rooms);
    if (e) return OVER_DOOR.test(e) ? e : null;
    // (the map has its far side elsewhere: with one door here and one way over a door, it's that one)
    return ways.length === 1 && r.doors?.length === 1 && r.doors[0] === d ? ways[0] : null;
  }
  /** The way through the door that "climb gate" goes over, or null. */
  private doorUnder(r: Room, over: string): string | null {
    const to = r.exits[over], same = to ? Object.keys(r.exits).filter(e => isStdDir(e) && r.exits[e] === to) : [];
    if (same.length === 1) return same[0];
    const ds = (r.doors ?? []).filter(d => this.overDoor(r, d) === over);
    return ds.length === 1 ? ds[0] : null;
  }
  /**
   * A door found otherwise than thought: over it when it's shut ("The Caravan Gate is closed!" -> "climb gate"),
   * through it when it's open ("But the gate is open!" -> "north"). Null when the refusal wasn't about that.
   */
  doorInstead(r: Room | null | undefined, cmd: string, message: string): string | null {
    if (!r) return null;
    const d = normalizeDir(cmd);
    const open = OVER_DOOR.test(d) ? /\bis (?:already )?open\b/i.test(message) : false;
    if (!open && !(isStdDir(d) && /\b(?:is|are) (?:closed|shut|locked|barred)\b/i.test(message))) return null;
    const way = open ? this.doorUnder(r, d) : this.overDoor(r, d);
    if (!way) return null;
    if (this.doorsNow.room === r.id) this.doorsNow.open.set(open ? way : d, open);
    // (a gate opens and shuts: neither way is one that's refused for good)
    if (r.blocked?.[d]) { delete r.blocked[d]; if (!Object.keys(r.blocked).length) delete r.blocked; this.onChange(); }
    return way;
  }
  /** Doors walked through, and when ("room|way"): open a moment ago, so not in the way. */
  private throughDoor = new Map<string, number>();
  /** What may stop him going this way from a room, so that only the game can say he's through; or null. */
  private impediment(r: Room, d: string): string | null {
    const name = r.name || 'there';
    if (r.fallback?.[d]?.length) return `the way ${d} from ${name} may need "${r.fallback[d].join('", "')}"`;
    if (this.prereqFor(r, d).length) return `"${this.prereqFor(r, d).join('", "')}" comes before ${d} from ${name}`;
    if (r.doors?.includes(d) && Date.now() - (this.throughDoor.get(`${r.id}|${d}`) ?? 0) > DOOR_OPEN) return `there's a door ${d} of ${name} that may be shut`;
    if (r.blocked?.[d]) return `${d} from ${name} turned him back last time ("${r.blocked[d]}")`;
    return null;
  }
  /** Turned back for how he is (too tired, overloaded, fighting) since he last moved: the next step may be too. */
  private spent = false;
  /** The room a step leads to from the dot's, or null when only the game can say. */
  private stepTo(d: string): string | null {
    if (this.spent) return null;
    const r = this.leadRoom, to = r?.exits[d];
    return r && to && this.data.rooms[to] && !r.transit?.[d] && !this.impediment(r, d) ? to : null;
  }
  /**
   * Typed ahead (steps still waiting): why this step can't be taken on trust from the dot's room, or null if it can (or
   * the game has caught up, and decides; or it isn't a step).
   */
  stepRefusal(cmd: string): string | null {
    if (!this.enabled || !this.lead.ahead) return null;
    const r = this.leadRoom, d = this.isMove(this.exitMeant(r, cmd) ?? cmd);
    if (!d || !r) return null;
    if (this.lead.turnedBack) return 'the game turned him back';
    if (this.lead.unsure) return 'the game has to say where the last step went';
    const to = r.exits[d];
    if (!to || !this.data.rooms[to]) return `the map has no way ${d} from ${r.name || 'there'}`;
    return this.impediment(r, d);
  }
  /** A step sent and its room not come yet (at most 4 s): a check sent now would be answered after the room's text. */
  moving(): boolean { return this.pending.some(p => (p.dir || p.tryMove || p.transit) && !p.roomDone && Date.now() - p.sentAt < 4000); }
  private nextPendingId = 1;
  private headTimer: ReturnType<typeof setTimeout> | null = null;
  /** When the oldest command still waiting for its reply became the oldest. */
  private headSince = 0;
  /** True once we've seen the server end a response with a prompt. */
  private promptsWork = false;
  private lastRefused: { p: Pending; fromId: string; at: number } | null = null;
  private heldText: { seen: SeenRoom; dir: string | null; p: Pending | null; timer: ReturnType<typeof setTimeout> } | null = null;
  /** Lines the game sent on its own (not in answer to a command), recently. */
  private unprompted: { line: string; at: number; seq: number; roomId: string }[] = [];
  private seq = 0;
  /** When you arrived in the room you're in (as a line count, so order is exact). */
  private enteredAt = 0;
  /** What the game has said on its own since you arrived in this room (a ship docking while you're aboard). */
  linesHere(): string[] { return this.unprompted.filter(u => u.roomId === this.data.currentId && u.seq > this.enteredAt).map(u => u.line); }
  ev: MapperEvents = NO_EVENTS;
  private onChange: () => void;

  constructor(data: MapData | null, cfg: MapperConfig, changed: () => void = () => {}) {
    this.onChange = () => { this.rev++; changed(); };
    this.data = data ?? emptyMap();
    this.configure(cfg);
    // A map built from GMCP Room.Info (ids "g…") means this server sends it: keep trusting it after a
    // reload, instead of parsing room text until the next move. (Text parsing after a reload picked up
    // stray lines such as "A rough merchant ship navigates in." as a new, unconnected room.)
    if (Object.keys(this.data.rooms).some(id => id.startsWith('g'))) this.gmcpRooms = true;
    this.ensureZones();
    this.repairOrphanSubMaps();
    // (once: a ship's rooms left on a land map, boarded by a way not taken for boarding then ("bd"): a ship of their own)
    if (!this.data.shipsCleanV1) {
      const n = this.repairStrandedShips();
      this.data.shipsCleanV1 = true;
      if (n) queueMicrotask(() => { this.onChange(); this.ev.notice(`(map: ${n} ship${n === 1 ? '' : 's'} found on a land map, boarded by a short way ("bd") not known for boarding then: each is a ship of its own now.)`); });
    }
    // the rooms taken out of areas so far were the player's own decisions (roads, countryside): locked against Claude
    // (once: portals that were never portals: a look or health check taken for one ("ha"), its "way" gone with it;
    // a plain compass exit flagged as one, which stays an exit, just not a portal)
    if (!this.data.portalsCleanV1) {
      let gone = 0, unflagged = 0;
      for (const r of Object.values(this.data.rooms)) {
        for (const c of [...(r.portals ?? [])]) {
          if (LOOKISH.test(c)) {
            delete r.exits[c]; gone++;
            if (r.hidden) { r.hidden = r.hidden.filter(x => x !== c); if (!r.hidden.length) delete r.hidden; }
          } else if (isStdDir(normalizeDir(c))) unflagged++;
          else continue;
          r.portals = r.portals!.filter(x => x !== c); if (!r.portals.length) delete r.portals;
        }
      }
      this.data.portalsCleanV1 = true;
      if (gone || unflagged) queueMicrotask(() => { this.onChange(); this.ev.notice(`(map: ${gone ? `${gone} portal${gone === 1 ? '' : 's'} that were only a look or health check removed` : ''}${gone && unflagged ? '; ' : ''}${unflagged ? `${unflagged} plain compass exit${unflagged === 1 ? '' : 's'} no longer marked as portals` : ''}.)`); });
    }
    if (!this.data.areaLocksV1) { for (const r of Object.values(this.data.rooms)) if (r.noArea) r.areaByPlayer = true; this.data.areaLocksV1 = true; }
    // a sub-map folded from a chunk reached only through one door room, whose tile was left where the
    // chunk was, on another level than its door (out of sight): put it beside its door
    for (const z of Object.values(this.data.zones ?? {})) {
      if (z.kind !== 'interior' || !z.parent || !z.at) continue;
      const doors = this.doorsOf(z.id).filter(d => d.inward && this.data.rooms[d.outside]?.zone === z.parent);
      const outs = [...new Set(doors.map(d => d.outside))].map(id => this.data.rooms[id]);
      if (outs.length !== 1) continue;
      const D = outs[0];
      if (z.at.z === D.z || (z.at.x === D.x && z.at.y === D.y)) continue; // on its door's level, or straight below/above it
      const p = this.placeTile(z.id);
      if (p) { z.at = p.at; if (!p.sure) z.atGuess = true; }
    }
    // exits marked refused only because Scar was worn out (or fighting…) at the time: not refused at all
    // (a search learnt as what opens a way: it only ever made the move after it fail)
    for (const r of Object.values(this.data.rooms)) if (r.prereq) {
      for (const [d, acts] of Object.entries(r.prereq)) { const keep = acts.filter(a => !TIMED_ACTION.test(a)); if (keep.length) r.prereq[d] = keep; else delete r.prereq[d]; }
      if (!Object.keys(r.prereq).length) delete r.prereq;
    }
    // (and any that weren't the game refusing him at all, misread: isRefusal; said once, below)
    let misread = 0;
    for (const r of Object.values(this.data.rooms)) if (r.blocked) {
      for (const [e, why] of Object.entries(r.blocked)) if (PASSING_REFUSAL.test(why)) delete r.blocked[e]; else if (!isRefusal(why, () => this.descStarts())) { delete r.blocked[e]; misread++; }
      if (!Object.keys(r.blocked).length) delete r.blocked;
    }
    if (misread) queueMicrotask(() => { this.onChange(); this.ev.notice(`(map: ${misread} exit${misread === 1 ? '' : 's'} no longer marked blocked: what was taken for the game turning him back there was something else, a room's text, a fight line, another command's reply)`); });
    // what rooms are known to be: one record each (a map saved before then has them as fields of their own)
    for (const r of Object.values(this.data.rooms)) takeOldFlags(r);
    // rooms only ever seen in the dark (mapped before darkness was remembered)
    for (const r of Object.values(this.data.rooms)) if (known(r, 'dark') === undefined && DARK_NAME.test(r.name.trim())) setFact(r, 'dark', true, 'game');
    // A way walked back but never linked the way in (the trawler's deck and "cabin": the map drew the cabin northwest of
    // the deck, and northwest did nothing, 2026-12-30): linked where the name tells, and only one room could be meant.
    const backs = new Map<string, { r: Room; e: string; from: Set<string> }>();
    for (const a of Object.values(this.data.rooms)) for (const [d, to] of Object.entries(a.exits)) {
      const t = to ? this.data.rooms[to] : undefined, e = t ? this.namedBack(a, d, t) : null;
      if (!t || !e) continue;
      const k = `${t.id}|${e}`, had = backs.get(k) ?? { r: t, e, from: new Set<string>() };
      had.from.add(a.id); backs.set(k, had);
    }
    for (const { r, e, from } of backs.values()) if (from.size === 1) r.exits[e] = [...from][0];
    // Rooms mapped before ways out were read as directions: a room walked into by a direction that
    // lists no way back that direction but one "out" (unlinked, or linked back) gets it now.
    for (const a of Object.values(this.data.rooms)) for (const [d, to] of Object.entries(a.exits)) {
      const t = to ? this.data.rooms[to] : undefined;
      const opp = dirVector(d) ? opposite(d) : null;
      if (!t || !opp || opp in t.exits || a.transit?.[d]) continue;
      const outs = Object.keys(t.exits).filter(e => isExitCmd(e));
      const e = outs.length === 1 ? outs[0] : undefined;
      if (e && !t.implied?.[e] && (!t.exits[e] || t.exits[e] === a.id)) { t.exits[e] = a.id; (t.implied ??= {})[e] = opp; }
    }
    // Rooms written up before exploration status existed count as described.
    for (const r of Object.values(this.data.rooms)) if (r.summary && !r.explored) {
      const at = (r.findings ?? []).map(f => f.at).sort().at(-1) ?? new Date().toISOString();
      r.explored = { ...this.exploredNow(r, 'described', 'claude'), at };
    }
  }

  configure(cfg: MapperConfig) {
    const re = (s: string) => { try { return new RegExp(s); } catch { return /$^/; } };
    this.enabled = cfg.enabled;
    this.cfg = { exits: cfg.exitsRegex.map(re), start: re(cfg.exitsStart), fail: cfg.failRegex.map(re), prompt: re(cfg.promptRegex) };
  }

  get current(): Room | null { return this.data.currentId ? this.data.rooms[this.data.currentId] ?? null : null; }

  // ---------------------------------------------------------------- command / response tracking

  private isMove(cmd: string): string | null {
    const d = normalizeDir(cmd);
    if (isStdDir(d)) return d;
    const cur = this.leadRoom; // (typed ahead: the exits of the room it will be carried out in)
    if (cur && d in cur.exits) return d; // "enter", "out", "climb tree", ...
    return null;
  }

  /**
   * Call with every command actually sent to the MUD (in order). Returns an id that
   * is reported back through ev.responded() when the game has answered it.
   */
  /** Actions done in this room since arriving (for learning exits that open only after one). */
  private actionsHere: string[] = [];
  /** Move attempts since the last of them. */
  private movesSinceAction: string[] = [];
  /** The room's exits as it was entered, and those that turned us away since; null until a real arrival was seen. */
  private arrival: { exits: Set<string>; refused: Set<string>; listed?: Set<string> } | null = null;

  /** What has to be done first to go this way from a room ("pull leather-bound book"), or []. */
  prereqFor(r: Room | null | undefined, cmd: string): string[] {
    if (!r) return [];
    const c = cmd.trim().toLowerCase().replace(/\s+/g, ' ');
    const d = c in r.exits ? c : normalizeDir(c);
    if (!(d in r.exits)) return [];
    // (done already since he came in: not again. A search found the hatch; a lever pulled twice may shut it again)
    const done = new Set(r.id === this.data.currentId ? this.actionsHere.map(a => a.toLowerCase().replace(/\s+/g, ' ')) : []);
    const fresh = (xs: string[]) => xs.filter(a => !done.has(a.trim().toLowerCase().replace(/\s+/g, ' ')));
    // (a search learnt as what opened the way is never trusted: it was more likely a move after a search that got lucky)
    if (r.prereq?.[d]?.length) return fresh(r.prereq[d].filter(a => !TIMED_ACTION.test(a)));
    // a hidden exit recorded as revealed by an action (not by just going that way)
    const f = (r.findings ?? []).find(x => x.kind === 'hidden_exit' && x.exit && normalizeDir(x.exit) === d && x.revealedBy && normalizeDir(x.revealedBy) !== d && !isStdDir(normalizeDir(x.revealedBy)) && ACTION_RE.test(x.revealedBy));
    return f ? fresh([f.revealedBy!]) : [];
  }

  /** What to try when a move this way from a room is refused ("knock"), or []. */
  fallbackFor(r: Room | null | undefined, cmd: string): string[] {
    if (!r) return [];
    const c = cmd.trim().toLowerCase().replace(/\s+/g, ' ');
    const d = c in r.exits ? c : normalizeDir(c);
    return r.fallback?.[d] ?? [];
  }

  /** Set (or clear, with []) what to try when a move is refused. */
  setFallback(roomId: string, exit: string, cmds: string[]): boolean {
    const r = this.data.rooms[roomId];
    if (!r) return false;
    const d = normalizeDir(exit);
    this.snapshot();
    const list = cmds.map(x => x.trim()).filter(Boolean);
    if (list.length) (r.fallback ??= {})[d] = list;
    else if (r.fallback) { delete r.fallback[d]; if (!Object.keys(r.fallback).length) delete r.fallback; }
    this.onChange();
    return true;
  }

  /** Set (or clear, with []) what must be done first to use an exit. */
  setPrereq(roomId: string, exit: string, cmds: string[], hide = true): boolean {
    const r = this.data.rooms[roomId];
    const d = normalizeDir(exit);
    if (!r) return false;
    this.snapshot();
    const list = cmds.map(x => x.trim()).filter(Boolean);
    if (list.length) { (r.prereq ??= {})[d] = list; if (!(d in r.exits)) r.exits[d] = null; if (hide && !(r.hidden ?? []).includes(d)) r.hidden = [...(r.hidden ?? []), d]; }
    else if (r.prereq) { delete r.prereq[d]; if (!Object.keys(r.prereq).length) delete r.prereq; }
    this.onChange();
    return true;
  }

  /** A command sent (own: ScottMud's own upkeep, counted for the replies but never learnt as something done in the room). */
  /** When the last command (anyone's) went to the game: a reply comes soon after. */
  lastCommandAt = 0;
  lastCommand = '';
  /** The last command that wasn't a move or a look, where it was sent, and when (a portal's command, maybe). */
  private lastAct: { cmd: string; roomId: string | null; at: number } | null = null;
  noteCommand(cmd: string, own = false): number {
    this.lastCommandAt = Date.now(); this.lastCommand = cmd;
    // (a command that isn't a move or a look: if Scar turns up somewhere else soon after, it took him there)
    // (looking doesn't count, and doesn't forget it; a move or a fight does: fleeing or following isn't a portal)
    if (!own && this.enabled && !LOOKISH.test(cmd.trim())) this.lastAct = isStdDir(normalizeDir(cmd)) || NOT_PORTAL.test(cmd.trim()) ? null : { cmd: cmd.trim().toLowerCase(), roomId: this.data.currentId, at: Date.now() };
    const p: Pending = { id: this.nextPendingId++, cmd, dir: this.enabled ? this.isMove(cmd) : null, sentAt: Date.now(), lines: [], roomDone: false };
    const tk = this.enabled ? transitKind(cmd) : null;
    if (tk) { p.dir = normalizeDir(cmd); p.tryMove = true; p.transit = tk; } // "disembark" on its own is a move too
    else if (this.enabled && !p.dir && /\s/.test(cmd.trim()) && TRY_MOVE_VERBS.has(cmd.trim().split(/\s+/)[0].toLowerCase())) {
      const [verb, ...rest] = cmd.trim().split(/\s+/);
      const d = normalizeDir(rest.join(' '));
      if (/^(?:go|walk)$/i.test(verb) && isStdDir(d)) p.dir = d; // "go north" is just north
      else { p.dir = normalizeDir(cmd); p.tryMove = true; }
    }
    // what's done in the room since arriving (an exit may only open after "pull book"), and the moves tried since
    if (own) { /* (not an action of yours: never a prerequisite for an exit) */ }
    else if (!p.dir && ACTION_RE.test(cmd.trim())) { this.actionsHere.push(cmd.trim()); this.movesSinceAction = []; if (this.actionsHere.length > 5) this.actionsHere.shift(); }
    else if (p.dir) this.movesSinceAction.push(p.dir);
    this.pending.push(p);
    if (p.dir) this.lead.sent(p.id, p.transit ? null : this.stepTo(p.dir));
    if (this.pending.length === 1) { this.headSince = Date.now(); this.armHead(RESPONSE_TIMEOUT); }
    if (this.pending.length > 100) this.pending.shift();
    return p.id;
  }

  private armHead(ms: number) {
    if (this.headTimer) clearTimeout(this.headTimer);
    this.headTimer = null;
    if (!this.pending.length) return;
    const t = setTimeout(() => {
      this.headTimer = null;
      // The game answers every command with exactly one prompt (Scar's raw log of 2026-12-23: 1134 prompts for 1135
      // commands, the odd one his password). So with more commands typed ahead, a reply that's slow or goes quiet is
      // still coming: giving up on it would let its prompt close the next command, and every step after would be
      // filed a command late. Waited for, up to a safety limit, for a prompt really lost. (A step on its own too: a
      // slow one was called refused, and its late prompt then closed the command after it.)
      const h = this.pending[0];
      if (h && this.promptsWork && (this.pending.length > 1 || h.dir) && Date.now() - this.headSince < TYPED_AHEAD_LIMIT) { this.armHead(Math.min(ms, 1000)); return; }
      this.closeHead();
    }, ms);
    (t as unknown as { unref?: () => void }).unref?.();
    this.headTimer = t;
  }

  /** The current command's response is complete: decide whether a move worked. */
  private closeHead() {
    const p = this.pending.shift();
    if (p?.dir && !p.roomDone) this.lead.refused(p.id, p.lines.some(l => l && !this.cfg.prompt.test(l)));
    this.headSince = Date.now();
    this.armHead(RESPONSE_TIMEOUT);
    if (!p) return;
    this.ev.closed?.(p.id);
    if (p.roomDone) return; // already reported by applyRoom() (a move, or an action that carried us on)
    if (!p.dir) {
      // (a command the game didn't understand, "What?" or "Read what?", took him nowhere: not a portal's maybe,
      // or wherever he turns up next, after a quit and a login even, would be taken for its other end)
      if (this.lastAct && this.lastAct.cmd === p.cmd.trim().toLowerCase() && p.lines.some(l => NOT_UNDERSTOOD.test(l.replace(this.cfg.prompt, '').trim()))) this.lastAct = null;
      this.ev.responded(p.id, p.cmd, 'not-a-move', ''); return;
    }
    if (p.tryMove) {
      // "enter waterfall" that didn't take us anywhere: nothing to record. A known boarding/disembarking
      // exit that didn't work (the ship isn't here) keeps the game's answer, but stays an exit.
      const tr = p.transit ? this.current?.transit?.[p.dir] : undefined;
      if (tr && this.enabled) { tr.refused = { message: p.lines.filter(l => l && !this.cfg.prompt.test(l)).slice(0, 2).join(' ').slice(0, 160) || '(no response)', at: new Date().toISOString() }; this.onChange(); }
      this.ev.responded(p.id, p.cmd, 'not-a-move', p.lines.join(' ').slice(0, 160));
      return;
    }
    // No room appeared in answer to a movement command: the game refused it.
    const message = p.lines.filter(l => l && !this.cfg.prompt.test(l)).slice(0, 2).join(' ').slice(0, 160) || '(no response)';
    this.spent = PASSING_REFUSAL.test(message);
    const cur = this.current;
    if (cur && this.enabled) {
      this.snapshot();
      // A listed exit that turned us away is "refused"; a direction the room doesn't list is just "tested, nothing there".
      // (not for how he is: too tired to go, he opened his herb jar and ate, and "open jar" was learnt as what opens the way)
      if (!this.spent) this.arrival?.refused.add(p.dir);
      // A special exit the game doesn't even understand here ("enter light": "What?", only there when
      // you're dead) isn't an exit: take it off the map, for good.
      if (p.dir in cur.exits && !isStdDir(p.dir) && !cur.transit?.[p.dir] && !transitKind(p.dir) && /^what\s*\?$/i.test(message.trim())) {
        delete cur.exits[p.dir];
        if (cur.blocked?.[p.dir]) { delete cur.blocked[p.dir]; if (!Object.keys(cur.blocked).length) delete cur.blocked; }
        cur.removed = [...new Set([...(cur.removed ?? []), p.dir])];
        this.ev.notice(`(map: "${p.dir}" doesn't work here (the game says "What?"), so it's off the map now)`);
        this.lastRefused = { p, fromId: cur.id, at: Date.now() };
        this.onChange();
        this.ev.responded(p.id, p.cmd, 'refused', message);
        return;
      }
      // (a refusal about Scar's state, too tired or loaded or fighting, says nothing about the exit)
      if (p.dir in cur.exits && !PASSING_REFUSAL.test(message) && isRefusal(message, () => this.descStarts())) cur.blocked = { ...(cur.blocked ?? {}), [p.dir]: message };
      else if (!(cur.probed ?? []).includes(p.dir)) cur.probed = [...(cur.probed ?? []), p.dir];
      this.lastRefused = { p, fromId: cur.id, at: Date.now() };
      this.onChange();
    }
    this.ev.responded(p.id, p.cmd, 'refused', message);
  }

  /** Every sentence start of the rooms on the map (roomSentences), for telling a room's text from a refusal. */
  private descStartsCache: { n: number; set: Set<string> } | null = null;
  descStarts(): Set<string> {
    const rs = Object.values(this.data.rooms);
    if (!this.descStartsCache || this.descStartsCache.n !== rs.length) this.descStartsCache = { n: rs.length, set: roomSentences(rs) };
    return this.descStartsCache.set;
  }
  /** The command whose response is arriving now, if any. */
  private get head(): Pending | null { return this.pending[0] ?? null; }

  /** Claim the head command's movement for a room that just appeared. */
  private attribute(): { dir: string | null; p: Pending | null } {
    const h = this.head;
    if (h && h.dir && !h.roomDone) { h.roomDone = true; return { dir: h.dir, p: h }; }
    // an action that shows a new room ("knock", and the gatekeeper lets you through): it's behind this
    // room, though it isn't a move (applyRoom decides what it was)
    if (h && !h.dir && !h.roomDone && ACTION_RE.test(h.cmd.trim())) { h.roomDone = true; return { dir: null, p: h }; }
    return { dir: null, p: null };
  }

  /** Feed each complete ANSI-stripped line. isPrompt = line was terminated by GA/EOR or detected as prompt. */
  feedLine(raw: string, isPrompt = false) {
    let line = raw;
    const pm = this.cfg.prompt.exec(line);
    if (isPrompt || (pm && pm.index === 0 && pm[0].length > 0)) {
      // A prompt ends the response to the oldest outstanding command.
      this.promptsWork = true;
      this.block = [];
      if (this.collecting !== null) this.finishExits(this.collecting);
      if (this.pending.length) this.closeHead();
      if (isPrompt) return;
      line = line.slice(pm![0].length);
    }
    const t = line.trim();
    // (a look round shows his doors as they are now; not with a step under way, when it may be the next room's text)
    if (this.data.currentId && !this.pending.some(p => p.dir) && DOOR_LINE.test(t)) this.readDoors(this.data.currentId, [t], false);
    const h = this.head;
    if (h) { if (t) h.lines.push(t); this.armHead(QUIET_TIMEOUT); }
    else if (t && this.data.currentId) {
      // said by the game on its own (a ship arriving, someone walking in): kept briefly to learn arrival messages
      this.unprompted.push({ line: t, at: Date.now(), seq: ++this.seq, roomId: this.data.currentId });
      if (this.unprompted.length > 60) this.unprompted.shift();
    }
    if (!this.enabled) return;

    if (this.collecting !== null) {
      this.collecting += ' ' + t;
      if (/\.$/.test(t) || t === '') this.finishExits(this.collecting);
      return;
    }
    if (this.cfg.start.test(t) && !/\.$/.test(t)) { this.collecting = t; return; }
    for (const re of this.cfg.exits) {
      if (re.test(t)) { this.finishExits(t); return; }
    }
    if (h?.dir && !h.roomDone && this.cfg.fail.some(re => re.test(t))) {
      this.block = [];
      // Without prompts we can't tell where a response ends, so a known failure message closes it now.
      if (!this.promptsWork) this.closeHead();
      return;
    }
    if (t !== '' || this.block.length > 0) this.block.push(t);
    if (this.block.length > 60) this.block.shift();
  }

  private finishExits(text: string) {
    this.collecting = null;
    let exits: string[] = [];
    for (const re of this.cfg.exits) {
      const m = re.exec(text);
      if (m) { exits = m[1] ? parseExitList(m[1]) : []; break; }
    }
    // A blank line usually separates earlier messages (login banner, combat) from the room.
    const lastBlank = this.block.lastIndexOf('');
    const lines = this.block.slice(lastBlank + 1);
    this.block = [];
    // GMCP's room is blank (some old areas: Cadu's castle sends no title, text or exits): the text fills it in
    if (this.gmcpRooms && lines.length) {
      this.lastText = { lines, exits, at: Date.now() };
      const r = this.lastGmcpId ? this.data.rooms[this.lastGmcpId] : undefined;
      if (r && r.id === this.data.currentId && r.blank && this.whoseText(r, lines, exits)) this.onChange();
    }
    if (this.gmcpRooms || lines.length === 0) return;
    const [name, ...rest] = lines;
    const seen: SeenRoom = { name: name.replace(/\.$/, ''), desc: rest.join(' '), exits };
    const { dir, p } = this.attribute();
    if (this.gmcpAvailable) {
      // GMCP Room.Info may follow; it's more reliable, so give it a moment.
      if (this.heldText) { clearTimeout(this.heldText.timer); this.applyRoom(this.heldText.seen, this.heldText.dir, this.heldText.p); }
      const timer = setTimeout(() => { const ht = this.heldText; this.heldText = null; if (ht && !this.gmcpRooms) this.applyRoom(ht.seen, ht.dir, ht.p); }, 400);
      this.heldText = { seen, dir, p, timer };
    } else this.applyRoom(seen, dir, p);
  }

  /** The room text last shown (title, description lines, exits), for a blank GMCP room. */
  private lastText: { lines: string[]; exits: string[]; at: number } | null = null;
  /**
   * The game's text for the blank room Scar is in: a room already on the map with that description is where
   * he really is (the blank one was only on the way: he's moved there, what led to the blank one leads there,
   * and the blank id is remembered as leading there); otherwise it fills the blank room in.
   */
  private whoseText(r: Room, lines: string[], exits: string[]): boolean {
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
    const titled = lines.length > 1 && lines[0].length < 80 && !/[.!?]$/.test(lines[0]);
    const text = norm((titled ? lines.slice(1) : lines).join(' '));
    if (text.length >= 20) {
      const head = text.slice(0, 80);
      const same = Object.values(this.data.rooms).filter(x => x.id !== r.id && !x.blank && x.desc && (norm(x.desc).startsWith(head) || head.startsWith(norm(x.desc).slice(0, 80))));
      if (same.length === 1) { this.landedIn(r, same[0]); return true; }
    }
    const filled = this.fillBlank(r, lines, exits);
    if (filled) delete r.blank;
    return filled;
  }
  /** A blank in-between room turned out to lead to `to`: Scar is there, and every way to the blank room goes there. */
  private landedIn(r: Room, to: Room) {
    for (const x of Object.values(this.data.rooms)) for (const [e, v] of Object.entries(x.exits)) if (v === r.id) x.exits[e] = to.id;
    (this.data.voids ??= {})[r.id] = to.id;
    if (this.data.currentId === r.id) this.data.currentId = to.id;
    delete this.data.rooms[r.id];
    this.ev.notice(`(map: you're in ${to.name || 'a room already on the map'}: the blank room on the way was only the spell's in-between, and whatever led there now leads here.)`);
  }

  /** A room GMCP sent blank: its description and exits from the game's text (the title too, when it has one). */
  private fillBlank(r: Room, lines: string[], exits: string[]): boolean {
    if (r.desc || !lines.length) return false;
    // (a title is a short line with no full stop; these castle rooms have none, only the description)
    const titled = lines.length > 1 && lines[0].length < 80 && !/[.!?]$/.test(lines[0]);
    if (titled && !r.name) r.name = lines[0];
    r.desc = (titled ? lines.slice(1) : lines).join(' ').replace(/\s+/g, ' ').trim();
    for (const e of exits.map(normalizeDir)) if (!(e in r.exits) && !r.removed?.includes(e)) r.exits[e] = null;
    return true;
  }

  /**
   * Does a compass step `dir` from `cur` into a room listing `toExits` make sense? Not when `cur` doesn't list
   * that way (as the game listed it on arrival) and the new room doesn't list the way back either: that's a
   * reply matched to the wrong command (a prompt lost or doubled), and the step was really another one.
   */
  private implausibleStep(cur: Room, dir: string, toId: string, toExits: string[]): boolean {
    if (!isStdDir(dir) || !toExits.length || cur.id === toId || cur.doors?.includes(dir)) return false; // (a door isn't among the exits listed)
    const listed = this.arrival?.listed ?? new Set(Object.keys(cur.exits).filter(e => !(cur.hidden ?? []).includes(e)));
    if (listed.has(dir)) return false;
    if (cur.exits[dir] === toId && !(cur.hidden ?? []).includes(dir)) return false;
    const back = opposite(dir);
    return !back || !toExits.includes(back);
  }
  /**
   * The command a new room answers, set right: when the head command's step makes no sense for this room, a later
   * command waiting for its reply that does (listed here, and the new room lists the way back) is the one, and those
   * before it were answered already (their replies were missed). With none, the room isn't put down to any step.
   */
  private resync(att: { dir: string | null; p: Pending | null }, toId: string, toExits: string[]): { dir: string | null; p: Pending | null } {
    const cur = this.current;
    if (!cur || !att.dir || !isStdDir(att.dir) || cur.id === toId) return att;
    const listedHere = this.arrival?.listed ?? new Set(Object.keys(cur.exits).filter(e => !(cur.hidden ?? []).includes(e)));
    if (listedHere.has(att.dir) || cur.doors?.includes(att.dir) || (cur.exits[att.dir] === toId && !(cur.hidden ?? []).includes(att.dir))) return att;
    // (a step the room lists, and the new room lists the way back: surely that one)
    const sure = (d: string) => listedHere.has(d) && toExits.includes(opposite(d) ?? '');
    const i = this.pending.findIndex(x => x !== att.p && x.dir && !x.roomDone && isStdDir(x.dir) && sure(x.dir));
    if (i >= 0) {
      const p = this.pending[i];
      for (const x of this.pending.slice(0, i)) { x.roomDone = true; this.ev.closed?.(x.id); }
      this.pending = this.pending.slice(i);
      p.roomDone = true;
      this.ev.notice(`(map: that was "${p.dir}", not "${att.dir}": a reply was matched to the wrong command, now set right)`);
      return { dir: p.dir, p };
    }
    if (!this.implausibleStep(cur, att.dir, toId, toExits)) return att;
    // (a hidden one-way way stays possible; but when a listed exit already leads here, that's the way he came)
    const listed = this.arrival?.listed;
    const known = Object.entries(cur.exits).find(([e, v]) => v === toId && e !== att.dir && (listed ? listed.has(e) : !(cur.hidden ?? []).includes(e)));
    if (!known) return att;
    this.ev.notice(`(map: "${att.dir}" isn't a way from ${cur.name || 'there'} (${known[0]} is what leads here), so it isn't put on the map)`);
    return { dir: null, p: att.p };
  }

  /** Handle GMCP Room.Info (field names vary between MUDs; we accept the common ones). */
  /** The game's map section Scar is on: the art room.map sent last (std/player/getmsg_sec.c gmcp_room_map). */
  private curSec?: string;
  gmcpRoomMap(info: Record<string, unknown>) {
    if (typeof info.map !== 'string' || !info.map.trim()) return;
    this.curSec = sectionId(info.map);
    const t = sectionTitle(info.map);
    const known = (this.data.sections ??= {})[this.curSec];
    if (!known) this.data.sections[this.curSec] = t ? { title: t } : {};
    else if (t && !known.title) known.title = t;
  }

  gmcpRoomInfo(info: Record<string, unknown>) {
    const id = info.num ?? info.id ?? info.vnum ?? info.identifier ?? info.hash;
    if (id !== undefined) this.lastGmcpId = 'g' + String(id);
    if (!this.enabled) return;
    if (id === undefined) return;
    this.gmcpRooms = true;
    let att: { dir: string | null; p: Pending | null };
    if (this.heldText) { clearTimeout(this.heldText.timer); att = { dir: this.heldText.dir, p: this.heldText.p }; this.heldText = null; }
    // (the room he's in, sent again (30 times in a session of 1655, with no move to answer: Scar's gmcp log of
    // 2026-12-28): it answers no step. Taken for the next one typed ahead, that step was spent standing still, the map's
    // "where he'll be" fell back a room, and on again when the real room came: the map jumping back and forth.
    // No way on his map leads back into its own room)
    else if ('g' + String(id) === this.data.currentId && this.head?.dir && !this.head.roomDone) att = { dir: null, p: null };
    else att = this.attribute();
    const exits: Record<string, string> = {};
    const ex = info.exits;
    if (Array.isArray(ex)) for (const e of ex) exits[normalizeDir(String(e))] = '';
    else if (ex && typeof ex === 'object') for (const [k, v] of Object.entries(ex)) exits[normalizeDir(k)] = v == null ? '' : 'g' + String(v);
    att = this.resync(att, 'g' + String(id), Object.keys(exits));
    const c = info.coords ?? info.coord;
    let coords: [number, number, number] | undefined;
    if (Array.isArray(c) && c.length >= 2) coords = [Number(c[0]), Number(c[1]), Number(c[2] ?? 0)];
    else if (c && typeof c === 'object') { const o = c as Record<string, unknown>; coords = [Number(o.x ?? 0), Number(o.y ?? 0), Number(o.z ?? 0)]; }
    const blank = !String(info.long ?? info.desc ?? '').trim() && !String(info.name ?? info.short ?? '').trim();
    // a blank in-between room already known to lead somewhere: that's where Scar is
    const known = blank ? this.data.rooms[this.data.voids?.['g' + String(id)] ?? ''] : undefined;
    if (known) {
      this.lastText = null;
      this.applyRoom({ name: known.name, desc: known.desc, exits: Object.keys(known.exits), gmcpId: known.id, area: known.area }, att.dir, att.p);
      return;
    }
    this.applyRoom({
      name: String(info.name ?? info.short ?? 'Unknown'),
      desc: this.cleanLong(String(info.long ?? info.desc ?? info.description ?? '')),
      exits: Object.keys(exits),
      gmcpId: 'g' + String(id),
      gmcpExits: exits,
      area: info.area !== undefined ? String(info.area) : info.zone !== undefined ? String(info.zone) : undefined,
      coords,
      ...(typeof info.x === 'number' && typeof info.y === 'number' ? { gxy: [info.x, info.y] as [number, number], ...(this.curSec ? { sec: this.curSec } : {}) } : {}),
    }, att.dir, att.p);
    const r = this.data.rooms['g' + String(id)];
    if (r) this.areaFromSection(r);
    if (r && Array.isArray(info.doors)) {
      const ds = [...new Set((info.doors as unknown[]).map(d => normalizeDir(String(d))).filter(d => d in r.exits || isStdDir(d)))].sort();
      if (ds.join() !== (r.doors ?? []).join()) { if (ds.length) r.doors = ds; else delete r.doors; this.onChange(); }
    }
    if (r) this.readDoors(r.id, String(info.long ?? info.desc ?? '').split('\n'), true);
    if (blank && r && !r.desc) r.blank = true;
    // (the text came first: fill the blank room from it now; text that came with a room of its own was that room's)
    const lt = this.lastText;
    this.lastText = null;
    if (blank && r && lt && Date.now() - lt.at < 3000 && this.whoseText(r, lt.lines, lt.exits)) this.onChange();
  }

  /** Genesis puts the full room text in "long", ending with the exits line: keep only the description. */
  private cleanLong(text: string): string {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    const keep = lines.filter(l => !this.cfg.exits.some(re => re.test(l)) && !this.cfg.start.test(l));
    return keep.join(' ').replace(/\s+/g, ' ').trim();
  }

  private sig(name: string, exits: string[]) { return name.toLowerCase() + '|' + [...exits].sort().join(','); }

  private occupied(x: number, y: number, z: number, zone: string | undefined, except?: string): Room | undefined {
    return Object.values(this.data.rooms).find(r => r.x === x && r.y === y && r.z === z && r.id !== except && r.zone === zone);
  }

  /** A sub-map's tile (one placed on the map) sits on this square. */
  private tileThere(x: number, y: number, z: number, zone: string | undefined): boolean {
    return Object.values(this.data.zones ?? {}).some(s => s.kind === 'interior' && s.parent === zone && s.at && s.at.x === x && s.at.y === y && s.at.z === z);
  }

  /**
   * An up or down that isn't a plain "up"/"down" ("slide down", "jump down", "climb up"): usually a level, but
   * sometimes a way somewhere else altogether (Cadu's castle pole lands in a stable outside, by the town).
   *  - into a room already on the map that isn't straight below or above: it's a portal, there and then;
   *  - into a new room: it goes a level down as ever, and the rooms walked to from there are watched; once
   *    one of them steps (by compass) into a known room on another level of the same map, they were never a
   *    level down: they're moved beside that room on its level, and the command becomes a portal.
   */
  private upDown: { from: string; cmd: string; rooms: string[] } | null = null;
  private followUpDown(cur: Room, dir: string, target: Room, created: boolean) {
    const v = placeVector(dir);
    if (!isStdDir(dir) && v && v[2] !== 0) {
      if (!created) {
        const straight = target.zone === cur.zone && target.x === cur.x && target.y === cur.y && target.z - cur.z === v[2];
        if (!straight && target.zone === cur.zone) this.markPortal(cur, dir);
        this.upDown = null;
      } else this.upDown = { from: cur.id, cmd: dir, rooms: [target.id] };
      return;
    }
    const ch = this.upDown;
    if (!ch || !ch.rooms.includes(cur.id)) { this.upDown = null; return; }
    if (created) { if (ch.rooms.length < 12) ch.rooms.push(target.id); else this.upDown = null; return; }
    if (ch.rooms.includes(target.id)) return; // (walking about among them)
    this.upDown = null;
    const sv = dirVector(dir);
    if (!sv || sv[2] !== 0 || target.zone !== cur.zone || target.z === cur.z) return;
    // beside the known room, the way the step went, on its level: the whole chain moves by the same amount
    const want: [number, number, number] = [target.x - sv[0], target.y - sv[1], target.z];
    const dx = want[0] - cur.x, dy = want[1] - cur.y, dz = want[2] - cur.z;
    if (!this.moveRooms(ch.rooms, dx, dy, dz)) {
      // (something's in the way: the room that stepped across goes beside it, the others as near as they fit)
      for (const id of [cur.id, ...ch.rooms.filter(x => x !== cur.id)]) { // (the one that stepped across first: it goes exactly beside)
        const r = this.data.rooms[id];
        if (!r) continue;
        const to: [number, number, number] = id === cur.id ? want : [r.x + dx, r.y + dy, r.z + dz];
        const spot = this.occupied(...to, r.zone, id) ? this.freeSpotNear(...to, r.zone) : to;
        r.x = spot[0]; r.y = spot[1]; r.z = spot[2];
      }
    }
    const from = this.data.rooms[ch.from];
    if (from) this.markPortal(from, ch.cmd);
    this.ev.notice(`(map: "${ch.cmd}" led somewhere else, not a level down: those rooms are now beside ${target.name || 'where they join the map'}, and "${ch.cmd}" is a portal.)`);
    this.onChange();
  }
  /** Forget the last command as a portal's maybe (a login: the name typed at the prompt is no command that takes him anywhere). */
  forgetAct() { this.lastAct = null; }
  /** Whether a fight is on (set by the app): arrivals in one are kept, to be put right if he fled. */
  inFight: () => boolean = () => false;
  private fightArrival: { at: number; before: string; undoLen: number; seen: SeenRoom; fromId: string | null; toId?: string } | null = null;
  private refleeing = false;
  /**
   * He fled (panicked, std/combat/cbase.c cb_may_panic → run_away; or "flee"): the game shows the room he ran to
   * first and says so after. That arrival was put down to whatever command was waiting (a step he'd queued, a drink,
   * a refused move "after all") and linked and placed by it. Undone, and made again as a flee: linked only by the
   * one way it can have been (the exit of the room he left that already leads there, or the only unlinked one whose
   * way back the new room lists), else not linked at all. How it was set right, or null when nothing was.
   */
  fled(): string | null {
    this.lastAct = null; this.lastRefused = null;
    const fa = this.fightArrival;
    this.fightArrival = null;
    if (!fa || Date.now() - fa.at > 5000 || !fa.fromId) return null;
    this.data = JSON.parse(fa.before) as MapData;
    this.ensureZones();
    while (this.undoDepth > fa.undoLen) this.undoDrop();
    const from = this.data.rooms[fa.fromId];
    const to = fa.toId ? this.data.rooms[fa.toId] : undefined;
    let dir: string | null = null;
    if (from) {
      const already = Object.entries(from.exits).find(([, v]) => v && v === fa.toId)?.[0];
      // (Genesis's own grid, where the area has one: the way the new room lies from the old, if that's an exit)
      const a = from.gxy, b = fa.seen.gxy;
      const byGrid = a && b && from.sec === fa.seen.sec ? GRID_DIRS[`${Math.sign(b[0] - a[0])},${Math.sign(b[1] - a[1])}`] : undefined;
      if (already) dir = already;
      else if (byGrid && byGrid in from.exits) dir = byGrid;
      else {
        const back = new Set(to ? Object.keys(to.exits) : fa.seen.exits);
        const cands = Object.entries(from.exits).filter(([e, v]) => !v && isStdDir(e) && back.has(opposite(e) ?? '')).map(([e]) => e);
        if (cands.length === 1) dir = cands[0];
      }
    }
    this.refleeing = true;
    try { this.applyRoom(fa.seen, dir, null); } finally { this.refleeing = false; }
    return dir;
  }
  /**
   * Take out portals a command was wrongly taken for, everywhere (the character's name typed at the login prompt, then
   * Scar appearing where he logs in, looked like one). Returns how many rooms had it.
   */
  /** Portals that are a command never taking him anywhere (NOT_PORTAL), learnt before it said so: removed. How many. */
  /**
   * Links that the game's grid says go another way (filed under a neighbouring command when commands outran the
   * game), where the room back links the grid's way: unlinked, and the grid's way linked if it wasn't.
   */
  fixGridLinks(only?: (string | null)[]): number {
    const rooms = this.data.rooms;
    let n = 0;
    const list = only ? [...new Set(only)].flatMap(id => id && rooms[id] ? [rooms[id]] : []) : Object.values(rooms);
    for (const r of list) {
      if (!r.gxy) continue;
      for (const [d, t] of Object.entries(r.exits)) {
        const to = t ? rooms[t] : undefined;
        if (!to?.gxy || !COMPASS8.has(d) || to.id === r.id) continue;
        const g = gridDir(r, to.gxy, to.sec);
        // (the grid's way, confirmed by the map: the room back links to this one the opposite way. Each area has its
        // own grid, and a link across two of them can't be judged)
        if (!g || g === d || !(g in r.exits) || to.exits[OPP8[g]] !== r.id) continue;
        r.exits[d] = null;
        if (r.exits[g] === null) r.exits[g] = to.id;
        n++;
      }
    }
    if (n) this.onChange();
    return n;
  }
  dropFalsePortals(): number {
    const cmds = new Set(Object.values(this.data.rooms).flatMap(r => r.portals ?? []).filter(c => NOT_PORTAL.test(c)));
    let n = 0;
    for (const c of cmds) n += this.dropPortal(c);
    return n;
  }
  dropPortal(cmd: string): number {
    const c = cmd.trim().toLowerCase();
    let n = 0;
    for (const r of Object.values(this.data.rooms)) {
      if (!r.portals?.includes(c)) continue;
      delete r.exits[c];
      r.portals = r.portals.filter(x => x !== c); if (!r.portals.length) delete r.portals;
      if (r.hidden) { r.hidden = r.hidden.filter(x => x !== c); if (!r.hidden.length) delete r.hidden; }
      n++;
    }
    if (n) this.onChange();
    return n;
  }
  /**
   * Whether two rooms sit side by side on the map: on the same map and level, a step apart (diagonals too); or one in a
   * building's sub-map whose tile is a step from the other. A command between such rooms is a way you walk ("open
   * door" into a cottage), not a portal.
   */
  nextTo(a: Room, b: Room): boolean {
    const near = (x: number, y: number, z: number, r: Room) => z === r.z && Math.abs(x - r.x) <= 1 && Math.abs(y - r.y) <= 1;
    if (a.zone === b.zone) return near(a.x, a.y, a.z, b);
    const za = this.zone(a.zone), zb = this.zone(b.zone);
    if (zb?.kind === 'interior' && zb.parent === a.zone) { const t = this.subTile(zb.id); return !!t && near(t.x, t.y, t.z, a); }
    if (za?.kind === 'interior' && za.parent === b.zone) { const t = this.subTile(za.id); return !!t && near(t.x, t.y, t.z, b); }
    return false;
  }
  /** A portal by hand made an ordinary way again: still the room's exit (and hidden, since the game doesn't list it), drawn as a line. */
  unmarkPortal(roomId: string, cmd: string): boolean {
    const r = this.data.rooms[roomId], c = cmd.trim().toLowerCase();
    if (!r?.portals?.includes(c)) return false;
    this.snapshot();
    r.portals = r.portals.filter(x => x !== c); if (!r.portals.length) delete r.portals;
    this.onChange();
    return true;
  }
  private markPortal(r: Room, exit: string) {
    if (isStdDir(normalizeDir(exit))) return; // (a plain compass exit is never a portal)
    r.portals = [...new Set([...(r.portals ?? []), exit])];
    r.hidden = [...new Set([...(r.hidden ?? []), exit])];
  }

  /**
   * A room already on the map in the game's map section `sec` (GMCP), in the zone most of that section's rooms are in,
   * nearest `gxy` on the game's grid; null when none of its rooms is on the map yet.
   */
  private sectionHome(sec: string, gxy?: [number, number]): Room | null {
    const inSec = Object.values(this.data.rooms).filter(r => r.sec === sec && r.zone);
    if (!inSec.length) return null;
    const count = new Map<string, number>();
    for (const r of inSec) count.set(r.zone!, (count.get(r.zone!) ?? 0) + 1);
    const zone = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const d = (r: Room) => gxy && r.gxy ? Math.abs(r.gxy[0] - gxy[0]) + Math.abs(r.gxy[1] - gxy[1]) : 0;
    return inSec.filter(r => r.zone === zone).sort((a, b) => d(a) - d(b))[0];
  }

  /**
   * The square the game's own grid gives a room, by the rooms of its section already on this map: each one near it
   * says where it should be, so many steps from itself, and at least three of them, and most, must say the same.
   * A step's size on the grid is each section's own (4 by 2 on most), taken from its links. Null: it can't be told.
   */
  private gridSpot(at: { gxy?: [number, number]; sec?: string }, zone: string | undefined, z: number, except?: string): [number, number, number] | null {
    if (!at.gxy || !at.sec) return null;
    const near = Object.values(this.data.rooms).filter(r => r.sec === at.sec && r.gxy && r.zone === zone && r.z === z && r.id !== except);
    if (near.length < 3) return null;
    const most = <T>(xs: T[], least: number): T | null => {
      const n = new Map<T, number>(); for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
      const top = [...n].sort((a, b) => b[1] - a[1])[0];
      return top && top[1] >= least && top[1] * 2 > xs.length ? top[0] : null;
    };
    const across: number[] = [], down: number[] = [];
    for (const r of near) for (const [e, to] of Object.entries(r.exits)) {
      const o = to && to !== except ? this.data.rooms[to] : undefined;
      if (!o?.gxy || o.sec !== at.sec) continue;
      const dx = Math.abs(o.gxy[0] - r.gxy![0]), dy = Math.abs(o.gxy[1] - r.gxy![1]);
      if ((e === 'east' || e === 'west') && dx && !dy) across.push(dx);
      if ((e === 'north' || e === 'south') && dy && !dx) down.push(dy);
    }
    const ux = most(across, 3), uy = most(down, 3);
    if (!ux || !uy) return null;
    const votes: string[] = [];
    for (const r of near) {
      const dx = (at.gxy[0] - r.gxy![0]) / ux, dy = (at.gxy[1] - r.gxy![1]) / uy;
      if (Number.isInteger(dx) && Number.isInteger(dy) && Math.abs(dx) <= 2 && Math.abs(dy) <= 2) votes.push(`${r.x + dx},${r.y + dy}`);
    }
    const won = most(votes, 3);
    return won ? [...won.split(',').map(Number), z] as [number, number, number] : null;
  }

  /** Where a room reached by a portal goes: off the northwest corner of its map's rooms on that level, out of the way. */
  private portalSpot(from: Room): [number, number, number] {
    const level = Object.values(this.data.rooms).filter(r => r.zone === from.zone && r.z === from.z);
    const minX = Math.min(from.x, ...level.map(r => r.x)), minY = Math.min(from.y, ...level.map(r => r.y));
    return this.freeSpotNear(minX - 3, minY - 3, from.z, from.zone);
  }

  private freeSpotNear(x: number, y: number, z: number, zone: string | undefined): [number, number, number] {
    for (let r = 1; r < 50; r++)
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++)
          if (Math.max(Math.abs(dx), Math.abs(dy)) === r && !this.occupied(x + dx, y + dy, z, zone) && !this.tileThere(x + dx, y + dy, z, zone)) return [x + dx, y + dy, z];
    return [x, y, z];
  }

  // ---------------------------------------------------------------- zones

  /** Every room belongs to a zone: rooms saved before zones existed go to one land zone (where you started). */
  private ensureZones() {
    const d = this.data;
    d.zones ??= {};
    d.nextZone ??= 1;
    // ships from before places were kept: their ports' names as they are now
    for (const z of Object.values(d.zones)) if (z.kind === 'ship' && z.ports?.length && !z.places) z.places = z.ports.map(id => d.zones![id]?.name).filter((n): n is string => !!n);
    const orphans = Object.values(d.rooms).filter(r => !r.zone || !d.zones![r.zone]);
    if (!orphans.length) return;
    const home = this.homeZone();
    for (const r of orphans) r.zone = home.id;
  }

  /** The first land zone (made if there is none yet). */
  private homeZone(first?: { name: string; desc: string }): Zone {
    const have = Object.values(this.data.zones ?? {}).find(z => z.kind === 'land');
    if (have) return have;
    const texts = [...Object.values(this.data.rooms), ...(first ? [first] : [])].map(r => `${r.name} ${r.desc}`);
    const sparkle = texts.some(t => /\bsparkle\b/i.test(t));
    return this.newZone(sparkle ? 'Sparkle' : first?.name.replace(/\.$/, '').slice(0, 60) || 'Where you started', 'land', sparkle);
  }

  newZone(name: string, kind: Zone['kind'], named = false): Zone {
    this.data.zones ??= {};
    this.data.nextZone ??= 1;
    let id = `z${this.data.nextZone++}`;
    while (this.data.zones[id]) id = `z${this.data.nextZone++}`;
    const z: Zone = { id, name, kind, ...(named ? { named: true } : {}) };
    this.data.zones[id] = z;
    return z;
  }

  /** All zones that have rooms, the one you're in first. */
  get zones(): (Zone & { rooms: number })[] {
    const count = new Map<string, number>();
    for (const r of Object.values(this.data.rooms)) if (r.zone) count.set(r.zone, (count.get(r.zone) ?? 0) + 1);
    const here = this.current?.zone;
    return Object.values(this.data.zones ?? {}).filter(z => count.get(z.id)).map(z => ({ ...z, rooms: count.get(z.id)! }))
      .sort((a, b) => (a.id === here ? -1 : b.id === here ? 1 : 0) || KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.name.localeCompare(b.name));
  }
  /** The last room arrived in was too dark to see. */
  seenDark = false;
  /**
   * Just logged in: the game shows the statue room for an instant, then where he really is. A room reached
   * so that isn't on the map yet is not beside the statue room, nor anywhere on the map of the last room
   * he was in: it starts a map of its own, which joins up with the rest once a walk links them.
   */
  private freshArrival = false;
  loggedIn() { this.freshArrival = true; }


  /** Remember whether a room is dark (seen without a light). */
  setDark(id: string, dark: boolean) {
    const r = this.data.rooms[id];
    if (r && setFact(r, 'dark', dark, 'game')) this.onChange();
  }

  zone(id: string | undefined): Zone | undefined { return id ? this.data.zones?.[id] : undefined; }

  /**
   * What a zone is called on the map and to Claude: a land zone that's part of a continent goes by the
   * continent ("Middle Earth"), with its place while other pieces of that continent are still separate
   * maps ("Middle Earth (Pelargir)"); anything else by its own name.
   */
  zoneTitle(z: Zone | string | undefined): string {
    const zz = typeof z === 'string' ? this.zone(z) : z;
    if (!zz) return '';
    if (zz.kind !== 'land' || !zz.continent) return zz.name;
    const pieces = Object.values(this.data.zones ?? {}).filter(o => o.kind === 'land' && o.continent?.toLowerCase() === zz.continent!.toLowerCase());
    return pieces.length > 1 ? `${zz.continent} (${zz.name})` : zz.continent;
  }

  // ---- areas: named parts of a zone

  area(id: string | undefined): Area | undefined { return id ? this.data.areas?.[id] : undefined; }
  areasIn(zone: string): Area[] { this.repairAreas(); return Object.values(this.data.areas ?? {}).filter(a => a.zone === zone); }

  /**
   * Zones join and rooms move between them: an area belongs to the zone most of its rooms are in now,
   * and a room in an area of another zone leaves it.
   */
  repairAreas() {
    const areas = this.data.areas;
    if (!areas) return;
    const count = new Map<string, Map<string, number>>();
    for (const r of Object.values(this.data.rooms)) if (r.areaId && r.zone) { const m = count.get(r.areaId) ?? new Map(); m.set(r.zone, (m.get(r.zone) ?? 0) + 1); count.set(r.areaId, m); }
    for (const a of Object.values(areas)) { const m = count.get(a.id); if (m) a.zone = [...m.entries()].sort((x, y) => y[1] - x[1])[0][0]; }
    for (const r of Object.values(this.data.rooms)) if (r.areaId && (!areas[r.areaId] || areas[r.areaId].zone !== r.zone)) delete r.areaId;
  }
  // ---- the game's map sections (shared/mapsection.ts): what areas start from, and where mobs are told apart

  /** Sections for the rooms met before they were kept, read back from the session logs: once. */
  backfillSections(found: { rooms: Record<string, string>; titles: Record<string, string> }): number {
    let n = 0;
    for (const [id, sec] of Object.entries(found.rooms)) { const r = this.data.rooms[id]; if (r && !r.sec) { r.sec = sec; n++; } }
    const secs = (this.data.sections ??= {});
    for (const id of new Set(Object.values(found.rooms))) secs[id] ??= {};
    for (const [id, t] of Object.entries(found.titles)) { secs[id] ??= {}; secs[id].title ??= t; }
    this.data.sectionsV1 = true;
    this.secAdj = null;
    this.onChange();
    return n;
  }
  private secAdj: Map<string, Set<string>> | null = null;
  /** Do two sections meet: a room of one with a way straight into a room of the other (or are they the same)? */
  sectionsTouch(a: string | undefined, b: string | undefined): boolean {
    if (!a || !b) return false;
    if (a === b) return true;
    if (!this.secAdj) {
      const adj = new Map<string, Set<string>>();
      for (const r of Object.values(this.data.rooms)) {
        if (!r.sec) continue;
        for (const t of Object.values(r.exits)) {
          const o = t ? this.data.rooms[t] : undefined;
          if (!o?.sec || o.sec === r.sec) continue;
          (adj.get(r.sec) ?? adj.set(r.sec, new Set()).get(r.sec)!).add(o.sec);
          (adj.get(o.sec) ?? adj.set(o.sec, new Set()).get(o.sec)!).add(r.sec);
        }
      }
      this.secAdj = adj;
    }
    return !!this.secAdj.get(a)?.has(b);
  }
  /** A room newly known to be on a section: it may join that section's area (see areasFromSections). */
  private sectionGained(r: Room) {
    this.secAdj = null;
    const sec = r.sec;
    if (sec) queueMicrotask(() => this.areasFromSections(sec)); // (after the room is filed)
  }
  /**
   * Areas from the game's sections, for rooms in none (not those left out on purpose, nor any the player placed):
   * a section whose other rooms on this map are all in one area brings them into it; a section none of whose rooms
   * is in an area becomes a provisional area of its own (two rooms or more), named from its art's banner or else
   * its rooms' commonest name, to be named properly by Claude or the player. A section split between areas is left
   * alone (its border was drawn by hand). Buildings and caves (sub-maps) take their area from their door, and ships
   * have none: both left out. Returns how many rooms were put in an area.
   */
  areasFromSections(only?: string): number {
    const groups = new Map<string, Room[]>();
    for (const r of Object.values(this.data.rooms)) {
      if (!r.sec || !r.zone || (only && r.sec !== only)) continue;
      const k = `${r.sec}|${r.zone}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
    }
    let n = 0;
    for (const [k, rs] of groups) {
      const [sec, zone] = k.split('|');
      const kind = this.zone(zone)?.kind;
      if (kind === 'interior' || kind === 'ship') continue;
      const free = rs.filter(r => !r.areaId && !r.noArea && !r.areaByPlayer);
      if (!free.length) continue;
      const ids = new Set(rs.map(r => r.areaId).filter((x): x is string => !!x && !!this.data.areas?.[x]));
      let areaId: string | undefined;
      if (ids.size === 1) areaId = [...ids][0];
      else if (ids.size === 0 && rs.length >= 2) {
        const title = this.data.sections?.[sec]?.title;
        const count = new Map<string, number>();
        for (const r of rs) { const nm = r.name.replace(/\.$/, '').trim(); if (nm) count.set(nm, (count.get(nm) ?? 0) + 1); }
        let name = title ?? [...count.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? 'Unnamed place';
        if (!title) name = name.replace(/^(?:a|an|the)\s+/i, '').split(/,| in the | in | of the | near /)[0].trim().slice(0, 40);
        name = name[0].toUpperCase() + name.slice(1);
        const taken = new Set(this.areasIn(zone).map(a => a.name.toLowerCase()));
        let unique = name;
        for (let i = 2; taken.has(unique.toLowerCase()); i++) unique = `${name} (${i})`;
        this.data.areas ??= {};
        areaId = `a${this.data.nextArea ?? 1}`;
        this.data.nextArea = (this.data.nextArea ?? 1) + 1;
        this.data.areas[areaId] = { id: areaId, name: unique, zone, provisional: sec };
      }
      if (!areaId) continue;
      for (const r of free) { r.areaId = areaId; n++; }
    }
    if (n) { this.subAreaCache = null; this.stretchCache = null; this.onChange(); }
    return n;
  }

  /**
   * The room walked into goes in the area of the game's map section it's on (GMCP room.map: rooms under the same art are
   * one section; room.info sends no area name of its own). The game's word overrules the player's and Claude's: a
   * section's area is the one it's linked to (Area.secs), else the one most of its rooms are in, else a new one. Where
   * the art has a banner, the area takes that name. A section belongs to one area; an area may hold several sections
   * (a town drawn on a few maps with no banner). Buildings, caves and ships keep their door's area (subMapArea).
   */
  areaFromSection(r: Room) {
    const sec = r.sec, zone = r.zone;
    if (!sec || !zone) return;
    const kind = this.zone(zone)?.kind;
    if (kind === 'interior' || kind === 'ship') return;
    const areas = (this.data.areas ??= {});
    const inZone = Object.values(areas).filter(a => a.zone === zone);
    const title = this.data.sections?.[sec]?.title;
    const linked = inZone.find(a => a.secs?.includes(sec) || a.provisional === sec);
    let target: Area | undefined;
    if (title) {
      target = inZone.find(a => a.name.toLowerCase() === title.toLowerCase());
      if (!target && linked && (linked.secs ?? [sec]).every(x => x === sec)) { linked.name = title; delete linked.provisional; target = linked; }
    } else {
      target = linked;
      if (!target) {
        // (the area most of the section's other rooms are in already)
        const count = new Map<string, number>();
        for (const o of Object.values(this.data.rooms)) if (o.sec === sec && o.zone === zone && o.id !== r.id && o.areaId && areas[o.areaId]) count.set(o.areaId, (count.get(o.areaId) ?? 0) + 1);
        const best = [...count.entries()].sort((x, y) => y[1] - x[1])[0];
        if (best) target = areas[best[0]];
      }
    }
    if (!target) {
      let name = title;
      if (!name) {
        const nm = r.name.replace(/\.$/, '').trim().replace(/^(?:a|an|the)\s+/i, '').split(/,| in the | in | of the | near /)[0].trim().slice(0, 40) || 'Unnamed place';
        name = nm[0].toUpperCase() + nm.slice(1);
      }
      const taken = new Set(inZone.map(a => a.name.toLowerCase()));
      let unique = name;
      for (let i = 2; taken.has(unique.toLowerCase()); i++) unique = `${name} (${i})`;
      const id = `a${this.data.nextArea ?? 1}`;
      this.data.nextArea = (this.data.nextArea ?? 1) + 1;
      target = areas[id] = { id, name: unique, zone, ...(title ? {} : { provisional: sec }) };
    }
    let changed = false;
    for (const a of inZone) if (a !== target && a.secs?.includes(sec)) { a.secs = a.secs.filter(x => x !== sec); changed = true; }
    if (!target.secs?.includes(sec)) { target.secs = [...(target.secs ?? []), sec]; changed = true; }
    if (r.areaId !== target.id || r.noArea || r.areaByPlayer) { r.areaId = target.id; delete r.noArea; delete r.areaByPlayer; changed = true; }
    if (changed) { this.subAreaCache = null; this.stretchCache = null; this.onChange(); }
  }

  areaRooms(id: string): Room[] { return Object.values(this.data.rooms).filter(r => r.areaId === id); }

  /** A new area of a zone (or the one of that name it has already). */
  createArea(zone: string, name: string, note?: string): Area {
    this.subAreaCache = null;
    const n = name.trim();
    if (!n) throw new Error('An area needs a name.');
    if (!this.zone(zone)) throw new Error(`No zone "${zone}".`);
    const had = this.areasIn(zone).find(a => a.name.toLowerCase() === n.toLowerCase());
    if (had) { if (note) { had.note = note; this.onChange(); } return had; }
    this.snapshot();
    this.data.areas ??= {};
    const id = `a${this.data.nextArea ?? 1}`;
    this.data.nextArea = (this.data.nextArea ?? 1) + 1;
    const a: Area = { id, name: n, zone, ...(note ? { note } : {}) };
    this.data.areas[id] = a;
    this.onChange();
    return a;
  }

  /** Put rooms in an area (null: in none). Rooms of another zone are refused. Returns how many moved. */
  /** byPlayer: the player's own choice (locked against Claude's changes); claude: rooms the player placed are skipped. */
  assignArea(roomIds: string[], areaId: string | null, who: 'player' | 'claude' = 'player'): number {
    const a = areaId ? this.area(areaId) : undefined;
    if (areaId && !a) throw new Error(`No area "${areaId}".`);
    const rooms = roomIds.map(id => this.data.rooms[id]).filter((r): r is Room => !!r);
    const wrong = a ? rooms.filter(r => r.zone !== a.zone) : [];
    if (wrong.length) throw new Error(`${wrong.map(r => r.id).join(', ')} ${wrong.length === 1 ? 'is' : 'are'} not in the zone of "${a!.name}".`);
    const moving = rooms.filter(r => (r.areaId ?? null) !== (areaId ?? null) && !(who === 'claude' && r.areaByPlayer));
    if (who === 'player') for (const r of rooms) r.areaByPlayer = true;
    if (!moving.length) return 0;
    this.snapshot();
    for (const r of moving) { if (areaId) { r.areaId = areaId; delete r.noArea; } else delete r.areaId; }
    this.subAreaCache = null; this.stretchCache = null;
    this.onChange();
    return moving.length;
  }

  renameArea(id: string, name: string, note?: string) {
    const a = this.area(id);
    if (!a) throw new Error(`No area "${id}".`);
    this.snapshot();
    if (name.trim()) { a.name = name.trim(); delete a.provisional; }
    if (note !== undefined) { if (note) a.note = note; else delete a.note; }
    this.onChange();
  }

  /**
   * The area a sub-map belongs to: a building, cave or ship's hold is part of the area of the room you
   * enter it from (the bank and the inn are part of Sparkle). A sub-map inside another takes that one's
   * area. Worked out from the doors, not stored, so it follows the map as it changes.
   */
  private subAreaCache: { at: number; map: Map<string, string> } | null = null;
  submapArea(zoneId: string | undefined): Area | undefined {
    if (!zoneId) return undefined;
    if (!this.subAreaCache || Date.now() - this.subAreaCache.at > 2000) {
      const zones = this.data.zones ?? {};
      const door = new Map<string, Map<string, number>>(); // sub-map -> area id of its doors -> count
      const subParent = new Map<string, string>();         // sub-map -> the sub-map its door is in
      for (const r of Object.values(this.data.rooms)) for (const to of Object.values(r.exits)) {
        const t = to ? this.data.rooms[to] : undefined;
        const tz = t?.zone ? zones[t.zone] : undefined;
        if (!t || !tz || tz.kind !== 'interior' || t.zone === r.zone || tz.parent !== r.zone) continue;
        if (r.areaId) { const m = door.get(tz.id) ?? new Map<string, number>(); m.set(r.areaId, (m.get(r.areaId) ?? 0) + 1); door.set(tz.id, m); }
        else if (r.zone && zones[r.zone]?.kind === 'interior') subParent.set(tz.id, r.zone);
      }
      const map = new Map<string, string>();
      for (const [z, m] of door) map.set(z, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]);
      for (let pass = 0; pass < 5; pass++) for (const [z, p] of subParent) if (!map.has(z) && map.has(p)) map.set(z, map.get(p)!);
      this.subAreaCache = { at: Date.now(), map };
    }
    return this.area(this.subAreaCache.map.get(zoneId));
  }
  /** The area a room is part of: its own, or (inside a building or cave) its sub-map's. */
  areaOf(r: Room | undefined): Area | undefined { return r ? this.area(r.areaId) ?? this.submapArea(r.zone) : undefined; }
  /** The sub-maps that are part of an area. */
  areaSubmaps(id: string): Zone[] { return Object.values(this.data.zones ?? {}).filter(z => z.kind === 'interior' && this.submapArea(z.id)?.id === id); }

  // ---- stretches: the connected rooms between areas (roads, countryside and the places along them)

  private stretchCache: { at: number; byRoom: Map<string, Stretch> } | null = null;
  /** Forget the stretches (rooms moved between areas, a split made or undone). */
  stretchesChanged() { this.stretchCache = null; }

  /**
   * The stretches: connected rooms of a zone that are in no area (sub-maps aside), joined along their
   * exits except where the player split them. A stretch of more than STRETCH_MAX rooms is split further
   * where the game's room names change ("The Greenway" / "On the plains of Solamnia").
   */
  stretchOf(roomId: string): Stretch | undefined {
    if (!this.stretchCache || Date.now() - this.stretchCache.at > 3000) {
      const R = this.data.rooms, zones = this.data.zones ?? {};
      const free = (r: Room | undefined): r is Room => !!r && !r.areaId && !!r.zone && zones[r.zone]?.kind !== 'interior';
      const joined = (a: Room, exit: string, b: Room) => a.stretchCut !== exit && !Object.entries(b.exits).some(([e, to]) => to === a.id && b.stretchCut === e);
      const byRoom = new Map<string, Stretch>();
      const title = (r: Room) => (r.short || r.name).trim().replace(/\.$/, '').toLowerCase();
      const grow = (start: Room, ok: (r: Room) => boolean, seen: Set<string>) => {
        const out: Room[] = [start]; seen.add(start.id);
        for (let i = 0; i < out.length; i++) for (const [e, to] of Object.entries(out[i].exits)) {
          const t = to ? R[to] : undefined;
          if (!free(t) || seen.has(t.id) || t.zone !== start.zone || !ok(t) || !joined(out[i], e, t)) continue;
          seen.add(t.id); out.push(t);
        }
        return out;
      };
      /**
       * A big stretch in parts: runs of rooms of the same name (10 or more), the smaller runs folded into
       * the run they touch most, and any part still too big cut into pieces by distance.
       */
      const splitBig = (comp: Room[]): Room[][] => {
        const ids = new Set(comp.map(x => x.id));
        const s2 = new Set<string>();
        let groups = comp.filter(x => !s2.has(x.id) && !!x).map(x => (s2.has(x.id) ? [] : grow(x, y => ids.has(y.id) && title(y) === title(x), s2))).filter(g => g.length);
        const owner = new Map<string, number>();
        const index = () => { owner.clear(); groups.forEach((g, i) => g.forEach(x => owner.set(x.id, i))); };
        // fold each small run into the run it touches most, until none can be folded
        const stuck = new Set<Room[]>();
        for (let guard = 0; guard < 5000; guard++) {
          index();
          const small = groups.findIndex(g => g.length < 10 && !stuck.has(g));
          if (small < 0 || groups.length < 2) break;
          const touch = new Map<number, number>();
          for (const x of groups[small]) for (const to of Object.values(x.exits)) { const o = to ? owner.get(to) : undefined; if (o !== undefined && o !== small) touch.set(o, (touch.get(o) ?? 0) + 1); }
          const into = [...touch.entries()].sort((a, b) => b[1] - a[1] || groups[b[0]].length - groups[a[0]].length)[0]?.[0];
          if (into === undefined) { stuck.add(groups[small]); continue; }
          const merged = [...groups[into], ...groups[small]];
          stuck.delete(groups[into]);
          groups = groups.map((g, i) => (i === into ? merged : g)).filter((_, i) => i !== small);
        }
        // still too big: pieces of STRETCH_MAX by distance (breadth first)
        const out: Room[][] = [];
        for (const g of groups) {
          if (g.length <= STRETCH_MAX) { out.push(g); continue; }
          const gid = new Set(g.map(x => x.id)), s3 = new Set<string>();
          for (const x of g) {
            if (s3.has(x.id)) continue;
            const piece: Room[] = [x]; s3.add(x.id);
            for (let i = 0; i < piece.length && piece.length < STRETCH_MAX; i++) for (const to of Object.values(piece[i].exits)) {
              const t = to ? R[to] : undefined;
              if (t && gid.has(t.id) && !s3.has(t.id) && piece.length < STRETCH_MAX) { s3.add(t.id); piece.push(t); }
            }
            out.push(piece);
          }
        }
        return out;
      };
      const seen = new Set<string>();
      for (const r of Object.values(R)) {
        if (!free(r) || seen.has(r.id)) continue;
        const comp = grow(r, () => true, seen);
        // too big to sum up in one look: by the game's own names for its rooms
        const parts = comp.length <= STRETCH_MAX ? [comp] : splitBig(comp);
        for (const p of parts) {
          const st: Stretch = { id: [...p].map(x => x.id).sort()[0], zone: r.zone!, rooms: p.map(x => x.id) };
          for (const x of p) byRoom.set(x.id, st);
        }
      }
      this.stretchCache = { at: Date.now(), byRoom };
    }
    return this.stretchCache.byRoom.get(roomId);
  }

  /** The areas a stretch touches (along exits from its rooms), most-joined first. */
  stretchEnds(st: Stretch): Area[] {
    const n = new Map<string, number>();
    for (const id of st.rooms) for (const to of Object.values(this.data.rooms[id]?.exits ?? {})) { const a = to ? this.data.rooms[to]?.areaId : undefined; if (a) n.set(a, (n.get(a) ?? 0) + 1); }
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => this.area(id)).filter((a): a is Area => !!a);
  }
  /** What to call a stretch: its rooms' commonest name, and the areas at its ends ("Orc road, between Bree and Orc camp"). */
  stretchName(st: Stretch): string {
    const c = new Map<string, number>();
    for (const id of st.rooms) { const r = this.data.rooms[id]; if (r) { const t = (r.short || r.name).trim().replace(/\.$/, ''); c.set(t, (c.get(t) ?? 0) + 1); } }
    const main = [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'A stretch';
    const ends = this.stretchEnds(st).slice(0, 2).map(a => a.name);
    return `${main.length > 50 ? `${main.slice(0, 50)}…` : main}${ends.length === 2 ? `, between ${ends[0]} and ${ends[1]}` : ends.length === 1 ? `, by ${ends[0]}` : ''}`;
  }

  /** Split a stretch at a room with two exits: `exit` no longer joins it to the room beyond (null: joined again). */
  setStretchCut(roomId: string, exit: string | null) {
    const r = this.data.rooms[roomId];
    if (!r) return;
    this.snapshot();
    if (exit) r.stretchCut = exit; else delete r.stretchCut;
    this.stretchCache = null;
    this.onChange();
  }

  /** Rooms left out of areas on purpose (roads, paths between places): out of any area, and not offered for grouping again. */
  leaveOutOfAreas(roomIds: string[], who: 'player' | 'claude' = 'player'): number {
    const rooms = roomIds.map(id => this.data.rooms[id]).filter((r): r is Room => !!r && (!r.noArea || !!r.areaId) && !(who === 'claude' && r.areaByPlayer));
    if (!rooms.length) return 0;
    this.snapshot();
    for (const r of rooms) { delete r.areaId; r.noArea = true; if (who === 'player') r.areaByPlayer = true; }
    this.stretchCache = null;
    this.onChange();
    return rooms.length;
  }

  /** An area gone: its rooms are in none. */
  /** Rooms of an area the player placed there by hand. */
  playerRooms(id: string): Room[] { return this.areaRooms(id).filter(r => r.areaByPlayer); }

  deleteArea(id: string) {
    if (!this.area(id)) return;
    this.snapshot();
    for (const r of Object.values(this.data.rooms)) if (r.areaId === id) { delete r.areaId; delete r.areaByPlayer; }
    this.stretchCache = null;
    delete this.data.areas![id];
    this.onChange();
  }

  /** Say which continent a land zone is part of ("" clears it). */
  setContinent(id: string, continent: string): boolean {
    const z = this.zone(id);
    if (!z || z.kind !== 'land') return false;
    const c = continent.replace(/\s+/g, ' ').trim();
    // the same spelling as a continent already on the map
    const known = Object.values(this.data.zones ?? {}).find(o => o.continent && o.continent.toLowerCase() === c.toLowerCase())?.continent;
    this.snapshot();
    if (c) z.continent = known ?? c; else delete z.continent;
    this.onChange();
    return true;
  }

  /** An interior's doors: walking links between a room inside it and one outside (either way round). */
  doorsOf(zoneId: string): { inside: string; outside: string; exit: string; inward: boolean }[] {
    // (while the map is being drawn: every zone's doors found in one pass over the rooms, not one pass a zone)
    if (this.frame) {
      if (!this.frame.doors) {
        const by = new Map<string, { inside: string; outside: string; exit: string; inward: boolean }[]>();
        const add = (z: string, d: { inside: string; outside: string; exit: string; inward: boolean }) => { let l = by.get(z); if (!l) by.set(z, (l = [])); l.push(d); };
        for (const r of Object.values(this.data.rooms)) for (const [ex, to] of Object.entries(r.exits)) {
          const t = to ? this.data.rooms[to] : undefined;
          if (!t || r.transit?.[ex] || r.zone === t.zone) continue;
          // (a room with no zone is in none: it's nobody's door)
          if (r.zone) add(r.zone, { inside: r.id, outside: t.id, exit: ex, inward: false });
          if (t.zone) add(t.zone, { inside: t.id, outside: r.id, exit: ex, inward: true });
        }
        this.frame.doors = by;
      }
      return [...(this.frame.doors.get(zoneId) ?? [])];
    }
    const out: { inside: string; outside: string; exit: string; inward: boolean }[] = [];
    for (const r of Object.values(this.data.rooms)) for (const [ex, to] of Object.entries(r.exits)) {
      const t = to ? this.data.rooms[to] : undefined;
      if (!t || r.transit?.[ex] || (r.zone === zoneId) === (t.zone === zoneId)) continue;
      out.push(r.zone === zoneId ? { inside: r.id, outside: t.id, exit: ex, inward: false } : { inside: t.id, outside: r.id, exit: ex, inward: true });
    }
    return out;
  }

  /**
   * Set while the map is drawn (mapview.ts drawMap), and cleared after: nothing changes the map in the middle of a
   * draw, so what's looked up many times in one (each sub-map's doors) is worked out once for it.
   */
  frame: { doors?: Map<string, { inside: string; outside: string; exit: string; inward: boolean }[]> } | null = null;
  /** The sub-maps that are part of a zone. */
  subMapsOf(zoneId: string | undefined): Zone[] { return Object.values(this.data.zones ?? {}).filter(z => z.kind === 'interior' && z.parent === zoneId); }

  /** Where a sub-map's tile sits on its zone's map: where it was put, else next to its door, the way the door goes. */
  subTile(zoneId: string): { x: number; y: number; z: number } | null {
    const z = this.zone(zoneId);
    if (!z || z.kind !== 'interior') return null;
    if (z.at) return z.at;
    // never placed (made before tiles were placed): the same judgement as for a new one
    return this.placeTile(zoneId)?.at ?? null;
  }

  /**
   * Where a sub-map's tile should sit, judged from its first room: opposite that room's known way back
   * out to the door (a link, or the reverse of a compass entry the room lists), else the way the entry
   * goes, else the nearest free square around the door. Never on a room or another tile. `sure` is
   * false when the way back wasn't known (the tile settles once it is walked).
   */
  placeTile(zoneId: string): { at: { x: number; y: number; z: number }; sure: boolean } | null {
    const z = this.zone(zoneId);
    const rooms = this.data.rooms;
    if (!z || !z.parent) return null;
    const door = this.doorsOf(zoneId).find(d => d.inward && rooms[d.outside]?.zone === z.parent);
    if (!door) return null;
    const D = rooms[door.outside], I = rooms[door.inside];
    const free = (x: number, y: number) => !this.occupied(x, y, D.z, z.parent) && !this.subMapsOf(z.parent).some(o => o.id !== zoneId && o.at && o.at.x === x && o.at.y === y && o.at.z === D.z);
    const flat = (e: string) => { const v = dirVector(I.implied?.[e] ?? e); return v && v[2] === 0 ? v : null; };
    const tries: { x: number; y: number; sure: boolean }[] = [];
    // the way back out, walked: the tile sits on the far side of it
    for (const [e, to] of Object.entries(I.exits)) { const w = flat(e); if (to === D.id && w) tries.push({ x: D.x - w[0], y: D.y - w[1], sure: true }); }
    // a compass entry: the tile is that way from the door (sure if the room lists the matching way back)
    const v = flat(door.exit);
    if (v) { const opp = opposite(normalizeDir(door.exit)); tries.push({ x: D.x + v[0], y: D.y + v[1], sure: !!opp && (opp in I.exits || Object.values(I.implied ?? {}).includes(opp)) }); }
    for (const t of tries) if (free(t.x, t.y)) return { at: { x: t.x, y: t.y, z: D.z }, sure: t.sure };
    // an entering command ("enter smial"), or that square is taken: the nearest free square around the
    // door, but not the way one of the door room's real exits goes (typing that way must go there)
    const real = new Set(Object.keys(D.exits).map(e => dirVector(D.implied?.[e] ?? e)).filter((w): w is [number, number, number] => !!w && w[2] === 0).map(w => `${w[0]},${w[1]}`));
    const around = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (const [dx, dy] of around) if (!real.has(`${dx},${dy}`) && free(D.x + dx, D.y + dy)) return { at: { x: D.x + dx, y: D.y + dy, z: D.z }, sure: false };
    // every compass way round the door is taken (a camp with a tent in every room): straight below
    // it, where typing "down" goes in (unless the door room has a real way down)
    const freeAt = (x: number, y: number, zz: number) => !this.occupied(x, y, zz, z.parent) && !this.subMapsOf(z.parent).some(o => o.id !== zoneId && o.at && o.at.x === x && o.at.y === y && o.at.z === zz);
    if (!('down' in D.exits) && freeAt(D.x, D.y, D.z - 1)) return { at: { x: D.x, y: D.y, z: D.z - 1 }, sure: true };
    for (const [dx, dy] of around) if (free(D.x + dx, D.y + dy)) return { at: { x: D.x + dx, y: D.y + dy, z: D.z }, sure: false };
    const [x, y] = this.freeSpotNear(D.x, D.y, D.z, z.parent);
    return { at: { x, y, z: D.z }, sure: false };
  }

  /** Put a sub-map's tile beside its door, on the door room's level (where you'd look for it). */
  tileBesideDoor(zoneId: string): { x: number; y: number; z: number } | null {
    const z = this.zone(zoneId);
    if (!z || z.kind !== 'interior') return null;
    const p = this.placeTile(zoneId);
    if (!p) return null;
    this.snapshot();
    z.at = p.at;
    if (p.sure) delete z.atGuess; else z.atGuess = true;
    this.onChange();
    return p.at;
  }

  /** A sub-map's way out was just walked: if its tile was a guess, put it where that way says. */
  private settleTile(zoneId: string | undefined) {
    const z = this.zone(zoneId);
    if (!z?.atGuess) return;
    const p = this.placeTile(z.id);
    if (p?.sure) { z.at = p.at; delete z.atGuess; }
  }

  /**
   * A direction typed in a room that leads to one of its sub-maps by a command ("enter smial"): if the
   * room has no real exit that way and the sub-map's tile lies that way on the map (the line drawn to
   * it), the door's command. Null otherwise (or if two doors lie the same way).
   */
  exitTowardTile(r: Room | null | undefined, dir: string): string | null {
    const d = normalizeDir(dir);
    const v = dirVector(d);
    if (!r || !v || d in r.exits) return null;
    const hits = Object.entries(r.exits).filter(([e, to]) => {
      const t = to ? this.data.rooms[to] : undefined;
      const z = this.zone(t?.zone);
      if (!t || dirVector(r.implied?.[e] ?? e) || r.transit?.[e] || z?.kind !== 'interior' || z.parent !== r.zone) return false;
      const at = this.subTile(z.id);
      if (!at) return false;
      if (v[2]) return at.x === r.x && at.y === r.y && Math.sign(at.z - r.z) === v[2]; // the tile straight below (or above)
      return at.z === r.z && Math.sign(at.x - r.x) === v[0] && Math.sign(at.y - r.y) === v[1];
    }).map(([e]) => e);
    return hits.length === 1 ? hits[0] : null;
  }

  /**
   * Which way an exit out of a sub-map goes: its own direction (or the one it stands for), else back
   * the way the line to the sub-map's tile comes in on the outer map (from the tile toward the door).
   */
  outDirection(r: Room, exit: string): [number, number] | null {
    const t = r.exits[exit] ? this.data.rooms[r.exits[exit]!] : undefined;
    const z = this.zone(r.zone);
    if (!t || z?.kind !== 'interior' || t.zone !== z.parent || r.transit?.[exit]) return null;
    const v = dirVector(r.implied?.[exit] ?? exit);
    if (v) return v[2] === 0 ? [v[0], v[1]] : null;
    const at = this.subTile(z.id);
    if (!at) return null;
    const dx = Math.sign(t.x - at.x), dy = Math.sign(t.y - at.y);
    if (!dx && !dy) return null; // (the tile is straight below the door: the way out is up, see outIsUp)
    // that way is one of the room's own exits (or a room inside sits there): the nearest free way
    // round from it, 45° either side first, then 90°…
    const ring: [number, number][] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
    const own = new Set(Object.keys(r.exits).filter(e => e !== exit).map(e => dirVector(r.implied?.[e] ?? e)).filter((w): w is [number, number, number] => !!w && w[2] === 0).map(w => `${w[0]},${w[1]}`));
    const taken = (w: [number, number]) => own.has(`${w[0]},${w[1]}`) || !!this.occupied(r.x + w[0], r.y + w[1], r.z, r.zone);
    // (other ways out of this room that have already claimed a direction)
    const claimed = new Set(Object.keys(r.exits).filter(e => e !== exit && e < exit && !dirVector(r.implied?.[e] ?? e)).map(e => this.outDirection(r, e)).filter((w): w is [number, number] => !!w).map(w => `${w[0]},${w[1]}`));
    const i0 = ring.findIndex(w => w[0] === dx && w[1] === dy);
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4]) {
      const w = ring[(i0 + k + 8) % 8];
      if (!taken(w) && !claimed.has(`${w[0]},${w[1]}`)) return w;
    }
    return [dx, dy];
  }

  /** Whether a plain way out of a sub-map ("out") goes up: its tile lies straight below its door. */
  outIsUp(r: Room, exit: string): boolean {
    const t = r.exits[exit] ? this.data.rooms[r.exits[exit]!] : undefined;
    const z = this.zone(r.zone);
    if (!t || z?.kind !== 'interior' || t.zone !== z.parent || dirVector(r.implied?.[exit] ?? exit)) return false;
    const at = this.subTile(z.id);
    return !!at && at.x === t.x && at.y === t.y && at.z < t.z;
  }

  /** Inside a sub-map whose tile was put straight above its door: the way out goes down. */
  outIsDown(r: Room, exit: string): boolean {
    const t = r.exits[exit] ? this.data.rooms[r.exits[exit]!] : undefined;
    const z = this.zone(r.zone);
    if (!t || z?.kind !== 'interior' || t.zone !== z.parent || dirVector(r.implied?.[exit] ?? exit)) return false;
    const at = this.subTile(z.id);
    return !!at && at.x === t.x && at.y === t.y && at.z > t.z;
  }

  /** A direction typed inside a sub-map that stands for its way out ("out", drawn as west). */
  exitOutToward(r: Room | null | undefined, dir: string): string | null {
    const d = normalizeDir(dir);
    const v = dirVector(d);
    if (!r || !v || d in r.exits) return null;
    if (d === 'up') { const ups = Object.keys(r.exits).filter(e => this.outIsUp(r, e)); return ups.length === 1 ? ups[0] : null; }
    if (d === 'down') { const downs = Object.keys(r.exits).filter(e => this.outIsDown(r, e)); return downs.length === 1 ? downs[0] : null; }
    if (v[2] !== 0) return null;
    const hits = Object.keys(r.exits).filter(e => !dirVector(r.implied?.[e] ?? e) && (w => !!w && w[0] === v[0] && w[1] === v[1])(this.outDirection(r, e)));
    return hits.length === 1 ? hits[0] : null;
  }

  /** Move a sub-map's tile on its zone's map (not onto a room or another tile). */
  moveSubTile(zoneId: string, x: number, y: number): boolean {
    const z = this.zone(zoneId), at = this.subTile(zoneId);
    if (!z || !at) return false;
    if (this.occupied(x, y, at.z, z.parent) || this.subMapsOf(z.parent).some(o => o.id !== zoneId && (p => p && p.x === x && p.y === y && p.z === at.z)(this.subTile(o.id)))) return false;
    this.snapshot();
    z.at = { x, y, z: at.z };
    delete z.atGuess; // put there by hand: stays
    this.onChange();
    return true;
  }

  /**
   * Make a building's rooms an interior (a sub-map of the zone they're in). `seeds` are the rooms you
   * walk into first (its ground floor); the floors above and below them come along (up/down from
   * them, and everything those floors lead to), but nothing outside on the seeds' own level.
   */
  makeInterior(seeds: string[], name?: string, tiles: string[] = [], maxRooms = 300): { zone: Zone; rooms: number; subMaps: number } | { problem: string } {
    const rooms = this.data.rooms;
    const S = new Set(seeds.filter(id => rooms[id]));
    if (!S.size) return { problem: 'No rooms chosen.' };
    const zoneId = rooms[[...S][0]].zone!;
    if ([...S].some(id => rooms[id].zone !== zoneId)) return { problem: 'Those rooms are on different maps.' };
    if (this.zone(zoneId)?.kind === 'ship') return { problem: 'Rooms on a ship can\'t be an interior.' };
    const inside = new Set(S), q = [...S];
    while (q.length) {
      const r = rooms[q.shift()!];
      for (const [ex, to] of Object.entries(r.exits)) {
        if (!to || inside.has(to) || r.transit?.[ex] || rooms[to]?.zone !== zoneId) continue;
        if (S.has(r.id) && ex !== 'up' && ex !== 'down') continue; // from the ground floor: only its stairs
        inside.add(to); q.push(to);
      }
    }
    const total = Object.values(rooms).filter(r => r.zone === zoneId).length;
    if (inside.size > maxRooms && inside.size < total && maxRooms < 300) {
      // (a cellar folded from below: its stairs up lead into the building above, and out of its front door)
      const out = [...inside].filter(id => !S.has(id)).map(id => rooms[id].short || rooms[id].name).filter(Boolean);
      return { problem: `From there it spreads through ${inside.size} rooms, out of the building (a floor above or below leads outside, e.g. "${out.slice(0, 3).join('", "')}"). Fold from the room you walked into from outdoors (the building's ground floor), not a cellar or upper floor: its floors above and below come along.` };
    }
    if (inside.size >= total || inside.size > 300)
      return { problem: `From there it spreads into the rest of the map (${inside.size} of ${total} rooms). Select the rooms you walk into first, on the building's ground floor, and try again.` };
    this.snapshot();
    const first = rooms[[...S][0]];
    const z = this.newZone((name ?? first.short ?? first.name).replace(/\.$/, '').slice(0, 60), 'interior', !!name);
    z.parent = zoneId;
    for (const id of inside) rooms[id].zone = z.id;
    // sub-maps in the chunk come with it, as sub-maps of the new one: the tiles chosen with the rooms,
    // and any whose every way in is from a room now inside
    let subMaps = 0;
    for (const o of Object.values(this.data.zones ?? {})) {
      if (o.parent !== zoneId || o.id === z.id) continue;
      const doors = this.doorsOf(o.id).filter(d => d.inward);
      if (tiles.includes(o.id) || (doors.length && doors.every(d => inside.has(d.outside)))) { o.parent = z.id; subMaps++; }
    }
    const base = [...S].map(id => rooms[id]).filter(r => r.z === first.z);
    // Reached only from another level (a valley you slide down into from the road above): where the chunk
    // was is out of sight on the level the player looks at, so the tile goes beside its door, on the
    // door's level, like a building's. A chunk on the same level keeps its tile where the chunk was.
    const doors = this.doorsOf(z.id).filter(d => d.inward && rooms[d.outside]?.zone === zoneId);
    const offLevel = doors.length > 0 && doors.every(d => rooms[d.outside].z !== first.z);
    const placed = base.length === 1 || offLevel ? this.placeTile(z.id) : null;
    if (placed) {
      // the first room inside a structure: placed by its door, judged from that room's way back out
      z.at = placed.at;
      if (!placed.sure) z.atGuess = true;
    } else {
      // a chunk of the map: its tile goes where the chunk was, on the chosen rooms' square nearest their middle
      const mx = base.reduce((a, r) => a + r.x, 0) / base.length, my = base.reduce((a, r) => a + r.y, 0) / base.length;
      const mid = base.sort((a, b) => Math.hypot(a.x - mx, a.y - my) - Math.hypot(b.x - mx, b.y - my))[0];
      z.at = { x: mid.x, y: mid.y, z: mid.z };
    }
    this.onChange();
    return { zone: z, rooms: inside.size, subMaps };
  }

  /**
   * Move rooms out of a sub-map onto the map it's part of (they were outdoors after all), kept where
   * they are if those squares are free, else slid along until they are. One Undo puts them back.
   */
  moveToOuterMap(ids: string[]): { moved: number; to: Zone } | { problem: string } {
    const rs = ids.map(id => this.data.rooms[id]).filter(Boolean);
    if (!rs.length) return { problem: 'No rooms chosen.' };
    const z = this.zone(rs[0].zone);
    if (!z || z.kind !== 'interior' || !z.parent || !this.zone(z.parent)) return { problem: 'Those rooms aren\'t in a sub-map.' };
    if (rs.some(r => r.zone !== z.id)) return { problem: 'Those rooms are in different sub-maps.' };
    if (Object.values(this.data.rooms).filter(r => r.zone === z.id).length === rs.length) return { problem: `That's every room of "${z.name}": unfold it instead.` };
    const parent = z.parent;
    const taken = new Set(Object.values(this.data.rooms).filter(r => r.zone === parent).map(r => `${r.x},${r.y},${r.z}`));
    let dx = 0;
    for (let i = 0; i < 200 && rs.some(r => taken.has(`${r.x + dx},${r.y},${r.z}`) || this.tileThere(r.x + dx, r.y, r.z, parent)); i++) dx++;
    this.snapshot();
    for (const r of rs) { r.x += dx; r.zone = parent; }
    this.onChange();
    return { moved: rs.length, to: this.zone(parent)! };
  }

  /** The sub-maps of their own map that these rooms have a way into or out of (a room beside a building's door). */
  bordersSubMaps(ids: string[]): Zone[] {
    const rooms = this.data.rooms;
    const rs = ids.map(id => rooms[id]).filter(Boolean);
    if (!rs.length || rs.some(r => r.zone !== rs[0].zone)) return [];
    const out = new Set<string>();
    const consider = (r: Room, o?: Room) => { const z = this.zone(o?.zone); if (o && z?.kind === 'interior' && z.parent === r.zone) out.add(z.id); };
    const sel = new Set(rs.map(r => r.id));
    for (const r of rs) for (const to of Object.values(r.exits)) if (to) consider(r, rooms[to]);
    for (const o of Object.values(rooms)) for (const to of Object.values(o.exits)) if (to && sel.has(to)) consider(rooms[to], o);
    return [...out].map(id => this.zone(id)!).filter(Boolean);
  }

  /**
   * Move rooms from the map into one of its sub-maps (they were part of the building after all): each
   * placed beside the room inside it leads to or from, by that way's direction, else on the nearest free
   * square. One Undo puts them back.
   */
  moveIntoSubMap(ids: string[], zoneId: string): { moved: number } | { problem: string } {
    const rooms = this.data.rooms;
    const z = this.zone(zoneId);
    const rs = ids.map(id => rooms[id]).filter(Boolean);
    if (!z || z.kind !== 'interior') return { problem: 'That isn\'t a sub-map.' };
    if (!rs.length) return { problem: 'No rooms chosen.' };
    if (rs.some(r => r.zone !== z.parent)) return { problem: `Those rooms aren't all on the map "${z.name}" is part of.` };
    this.snapshot();
    const left = new Set(rs.map(r => r.id));
    const inside = () => Object.values(rooms).filter(r => r.zone === zoneId);
    // (nearest the rooms already inside first, so a corridor goes in room by room)
    for (let guard = 0; left.size && guard < 1000; guard++) {
      let placed = false;
      for (const id of [...left]) {
        const r = rooms[id];
        let want: [number, number, number] | null = null;
        for (const [ex, to] of Object.entries(r.exits)) {
          const t = to ? rooms[to] : undefined, v = dirVector(normalizeDir(ex));
          if (t?.zone === zoneId && v) { want = [t.x - v[0], t.y - v[1], t.z - v[2]]; break; }
        }
        if (!want) for (const t of inside()) for (const [ex, to] of Object.entries(t.exits)) {
          const v = dirVector(normalizeDir(ex));
          if (to === id && v && !want) want = [t.x + v[0], t.y + v[1], t.z + v[2]];
        }
        if (!want) continue;
        const pos = this.occupied(...want, zoneId) || this.tileThere(...want, zoneId) ? this.freeSpotNear(...want, zoneId) : want;
        [r.x, r.y, r.z] = pos; r.zone = zoneId;
        left.delete(id); placed = true;
      }
      if (!placed) {
        // (joined to the sub-map only through rooms outside it: beside its first room)
        const anchor = inside()[0];
        for (const id of left) { const r = rooms[id]; const pos = anchor ? this.freeSpotNear(anchor.x, anchor.y, anchor.z, zoneId) : [r.x, r.y, r.z] as [number, number, number]; [r.x, r.y, r.z] = pos; r.zone = zoneId; }
        left.clear();
      }
    }
    // (its tile on the outer map goes by its door: put it beside the door it has now, if that moved)
    const placedTile = this.placeTile(zoneId);
    if (placedTile && !this.occupied(placedTile.at.x, placedTile.at.y, placedTile.at.z, z.parent) && !(z.at && this.doorsOf(zoneId).some(d => d.inward && rooms[d.outside] && Math.max(Math.abs(rooms[d.outside].x - z.at!.x), Math.abs(rooms[d.outside].y - z.at!.y)) <= 1))) { z.at = placedTile.at; if (!placedTile.sure) z.atGuess = true; }
    this.onChange();
    return { moved: rs.length };
  }

  /**
   * Sub-maps whose outer map is gone (it was joined into another before joining took them along): they belong to the
   * map their door opens onto, and their tiles move by the shift the old map's rooms had (the middle of what puts each
   * tile next to its door), then beside the door itself if that's still off.
   */
  private repairOrphanSubMaps() {
    const Z = this.data.zones ?? {};
    const groups = new Map<string, Zone[]>();
    for (const z of Object.values(Z)) if (z.parent && !Z[z.parent]) { const g = groups.get(z.parent) ?? []; g.push(z); groups.set(z.parent, g); }
    if (!groups.size) return;
    const med = (xs: number[]) => xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0;
    for (const [gone, subs] of groups) {
      const fixes: { z: Zone; door: Room; exit: string }[] = [];
      for (const z of subs) {
        // (a door onto the open map before one into another sub-map: the tunnel opens on the stream, and into the stable)
        const outer = (x: { outside: string }) => Z[this.data.rooms[x.outside]?.zone ?? '']?.kind !== 'interior' ? 0 : 1;
        const dr = this.doorsOf(z.id).filter(x => x.inward && !!this.data.rooms[x.outside] && this.data.rooms[x.outside].zone !== z.id).sort((a, b) => outer(a) - outer(b))[0];
        const door = dr ? this.data.rooms[dr.outside] : undefined;
        if (door?.zone && Z[door.zone] && door.zone !== z.id) fixes.push({ z, door, exit: dr!.exit });
      }
      const withAt = fixes.filter(f => f.z.at && Z[f.door.zone ?? '']?.kind !== 'interior');
      const sx = med(withAt.map(f => f.door.x - f.z.at!.x)), sy = med(withAt.map(f => f.door.y - f.z.at!.y)), sz = med(withAt.map(f => f.door.z - f.z.at!.z));
      for (const { z, door, exit } of fixes) {
        z.parent = door.zone;
        let at = z.at ? { x: z.at.x + sx, y: z.at.y + sy, z: z.at.z + sz } : { x: door.x, y: door.y, z: door.z };
        // still not beside its door: right beside it, the way the door goes, if nothing's there
        if (Math.max(Math.abs(at.x - door.x), Math.abs(at.y - door.y)) > 1 || at.z !== door.z) {
          const v = placeVector(door.implied?.[exit] ?? exit) ?? [1, 0, 0];
          const want = { x: door.x + v[0], y: door.y + v[1], z: door.z + v[2] };
          if (!this.occupied(want.x, want.y, want.z, door.zone)) at = want;
        }
        z.at = at; delete z.atGuess;
      }
      // (none with a door found: left as they were)
      void gone;
    }
  }

  /** Put an interior's rooms back on the map it's inside (moved over if they'd land on rooms there). */
  dissolveInterior(zoneId: string): boolean {
    const z = this.zone(zoneId);
    if (!z || z.kind !== 'interior' || !z.parent || !this.zone(z.parent)) return false;
    this.snapshot();
    const moving = Object.values(this.data.rooms).filter(r => r.zone === zoneId);
    const taken = new Set(Object.values(this.data.rooms).filter(r => r.zone === z.parent).map(r => `${r.x},${r.y},${r.z}`));
    let dx = 0;
    for (let i = 0; i < 200 && moving.some(r => taken.has(`${r.x + dx},${r.y},${r.z}`)); i++) dx++;
    for (const r of moving) { r.x += dx; r.zone = z.parent; }
    // sub-maps inside it now belong to the outer map, their tiles moved along with the rooms
    for (const o of Object.values(this.data.zones ?? {})) if (o.parent === zoneId) { o.parent = z.parent; if (o.at) o.at = { ...o.at, x: o.at.x + dx }; }
    delete this.data.zones![zoneId];
    this.onChange();
    return true;
  }
  /** The zone of a room (by id), or of the room you're in. */
  zoneOf(roomId?: string): Zone | undefined { const r = roomId ? this.data.rooms[roomId] : this.current; return this.zone(r?.zone); }

  renameZone(id: string, name: string): boolean {
    const z = this.zone(id);
    const n = name.replace(/\s+/g, ' ').trim();
    if (!z || !n) return false;
    this.snapshot();
    const old = z.name;
    z.name = n; z.named = true;
    // ships that call here know it by its new name too
    for (const sh of Object.values(this.data.zones ?? {})) if (sh.kind === 'ship' && sh.ports?.includes(id) && sh.places) sh.places = sh.places.map(x => x === old ? n : x);
    this.nameShips(); // ships are named after the places they sail between
    this.onChange();
    return true;
  }

  /** A ship's name from its route: "Ship from Sparkle to Calia" (unless someone named it). */
  shipName(z: Zone): string {
    const names = z.places?.length ? z.places : (z.ports ?? []).map(id => this.zone(id)?.name).filter((n): n is string => !!n);
    const [from, ...to] = names;
    if (!from) return z.name;
    if (to.length) return `Ship from ${from} to ${to.join(', ')}`;
    return z.bound && z.bound.toLowerCase() !== from.toLowerCase() ? `Ship from ${from} to ${z.bound}` : `Ship from ${from}`;
  }
  /**
   * A ship's rooms on a land map: a room you leave by disembarking, with the rooms it reaches without boarding or
   * leaving (its deck, the cabin below), that nothing on that land walks into. They go onto a ship of their own; ways
   * aboard that were taken for portals ("bd") become boarding, and the ship learns its ports. Returns how many ships.
   */
  private repairStrandedShips(): number {
    const rooms = this.data.rooms, Z = this.data.zones ?? {};
    const aboard = (r: Room, ex: string) => !r.transit?.[ex] && !r.portals?.includes(ex);
    const seen = new Set<string>();
    let ships = 0;
    for (const start of Object.values(rooms)) {
      if (seen.has(start.id) || Z[start.zone ?? '']?.kind !== 'land') continue;
      if (!Object.keys(start.transit ?? {}).some(ex => transitKind(ex) === 'leave')) continue;
      const deck = new Set([start.id]), q = [start];
      while (q.length && deck.size <= 12) {
        const r = q.shift()!;
        for (const [ex, to] of Object.entries(r.exits)) { const t = to ? rooms[to] : undefined; if (t && t.zone === start.zone && aboard(r, ex) && !deck.has(t.id)) { deck.add(t.id); q.push(t); } }
      }
      for (const id of deck) seen.add(id);
      if (deck.size > 12) continue; // (that's land: a ship is a few rooms)
      if (Object.values(rooms).some(r => !deck.has(r.id) && Object.entries(r.exits).some(([ex, to]) => !!to && deck.has(to) && aboard(r, ex)))) continue; // (walked into: not a ship)
      const land = Z[start.zone!];
      const ship = this.newZone('Ship', 'ship');
      for (const id of deck) rooms[id].zone = ship.id;
      for (const r of Object.values(rooms)) for (const [ex, to] of Object.entries(r.exits)) {
        if (!to || !deck.has(to) || deck.has(r.id)) continue;
        if (r.portals?.includes(ex) && transitKind(ex) === 'board') {
          r.portals = r.portals.filter(x => x !== ex); if (!r.portals.length) delete r.portals;
          if (r.hidden) { r.hidden = r.hidden.filter(x => x !== ex); if (!r.hidden.length) delete r.hidden; }
          const tr = ((r.transit ??= {})[ex] ??= { dests: [] });
          if (!tr.dests.includes(to)) tr.dests.push(to);
        }
        if (r.transit?.[ex]) this.notePort(ship, Z[r.zone ?? ''], r);
      }
      for (const id of deck) for (const [, tr] of Object.entries(rooms[id].transit ?? {})) for (const dst of tr.dests) this.notePort(ship, Z[rooms[dst]?.zone ?? ''], rooms[dst]);
      if (!ship.ports?.includes(land.id)) this.notePort(ship, land);
      ships++;
    }
    return ships;
  }

  private nameShips() {
    for (const z of Object.values(this.data.zones ?? {})) if (z.kind === 'ship' && !z.named) z.name = this.shipName(z);
  }
  /** A ship was boarded at, or left at, a land zone: add it to the ship's route. */
  private notePort(ship: Zone | undefined, land: Zone | undefined, berth?: Room) {
    if (!ship || ship.kind !== 'ship' || !land || land.kind !== 'land') return;
    if (!(ship.ports ??= []).includes(land.id)) ship.ports.push(land.id);
    // remember the place by name too: if this land later joins another, the ship still calls at "Pelargir"
    if (!(ship.places ??= []).includes(land.name)) ship.places.push(land.name);
    if (berth && !ship.bound) { const b = berthDestination(berth); if (b) ship.bound = b; }
    this.nameShips();
  }

  /** Zones reachable from a zone's transit exits: [{ from room, exit, to room, zone }]. */
  transitsOf(zoneId: string): { from: string; exit: string; to: string; zone: string }[] {
    const out: { from: string; exit: string; to: string; zone: string }[] = [];
    for (const r of Object.values(this.data.rooms)) {
      if (r.zone !== zoneId) continue;
      for (const [ex, tr] of Object.entries(r.transit ?? {})) for (const to of tr.dests) {
        const t = this.data.rooms[to];
        if (t?.zone) out.push({ from: r.id, exit: ex, to, zone: t.zone });
      }
    }
    return out;
  }

  /**
   * Two land zones turned out to be one (you walked from one into the other): move the second's rooms
   * next to the first, with `b` where the step from `a` says it is, and keep one zone.
   */
  private joinZones(a: Room, dir: string, b: Room) {
    const za = this.zone(a.zone), zb = this.zone(b.zone);
    if (!za || !zb || za === zb) return;
    const v0 = placeVector(dir) ?? [1, 0, 0];
    const size = (id: string) => Object.values(this.data.rooms).filter(r => r.zone === id).length;
    const num = (id: string) => Number(id.replace(/\D/g, '')) || 0;
    // the bigger map stays put (on a tie: the named one, then the older one); the other moves in next to it
    const bFirst = size(zb.id) - size(za.id) || (zb.named ? 1 : 0) - (za.named ? 1 : 0) || num(za.id) - num(zb.id);
    const [fixed, mover, v] = bFirst > 0 ? [b, a, [-v0[0], -v0[1], -v0[2]]] : [a, b, v0];
    const keep = this.zone(fixed.zone)!, drop = this.zone(mover.zone)!;
    // keep the name someone gave it
    if (drop.named && !keep.named) { keep.name = drop.name; keep.named = true; }
    if (!keep.continent && drop.continent) keep.continent = drop.continent;
    const moving = Object.values(this.data.rooms).filter(r => r.zone === drop.id);
    const taken = new Set(Object.values(this.data.rooms).filter(r => r.zone === keep.id).map(r => `${r.x},${r.y},${r.z}`));
    let dx = fixed.x + v[0] - mover.x, dy = fixed.y + v[1] - mover.y;
    const dz = fixed.z + v[2] - mover.z;
    // slide further the same way until nothing lands on a room already there
    const step = v[0] || v[1] ? [v[0], v[1]] : [1, 0];
    for (let i = 0; i < 200 && moving.some(r => taken.has(`${r.x + dx},${r.y + dy},${r.z + dz}`)); i++) { dx += step[0]; dy += step[1]; }
    for (const r of moving) { r.x += dx; r.y += dy; r.z += dz; r.zone = keep.id; }
    // its sub-maps (the inns and halls inside it) and areas come along: their tiles moved with its rooms
    for (const o of Object.values(this.data.zones!)) if (o.parent === drop.id) { o.parent = keep.id; if (o.at) o.at = { x: o.at.x + dx, y: o.at.y + dy, z: o.at.z + dz }; }
    for (const ar of Object.values(this.data.areas ?? {})) if (ar.zone === drop.id) ar.zone = keep.id;
    delete this.data.zones![drop.id];
    for (const z of Object.values(this.data.zones!)) if (z.ports?.includes(drop.id)) z.ports = [...new Set(z.ports.map(p => p === drop.id ? keep.id : p))];
    this.nameShips();
    this.ev.notice(`(map: "${drop.name}" joins up with "${keep.name}" on foot, so they're one zone now)`);
  }


  /** Public entry for tests/tools: a room was seen, optionally after moving in `dir`. */
  roomSeen(seen: SeenRoom, dir: string | null = null) { this.applyRoom(seen, dir, null); }

  private applyRoom(seen: SeenRoom, attributedDir: string | null, p: Pending | null) {
    const before = this.data.currentId;
    this.applyRoomStep(seen, attributedDir, p);
    this.lead.arrived(p?.dir ? p.id : undefined);
    if (before !== this.data.currentId) this.spent = false;
    if (attributedDir && before && this.data.currentId && before !== this.data.currentId) this.wentThrough(before, attributedDir, this.data.currentId);
    // (a link filed the wrong way out, by a reply matched to the wrong command, put right now by the game's grid
    // rather than at the next start: the room left and the room reached)
    const after = this.data.currentId;
    const n = this.fixGridLinks([before, after]);
    if (n) this.ev.notice(`(map: ${n} link${n === 1 ? '' : 's'} filed under the wrong way out put right by the game's grid)`);
  }
  private wentThrough(from: string, d: string, to: string) {
    const now = Date.now(), back = opposite(d);
    if (this.data.rooms[from]?.doors?.includes(d)) this.throughDoor.set(`${from}|${d}`, now);
    if (back) this.throughDoor.set(`${to}|${back}`, now);
    if (this.throughDoor.size > 200) for (const [k, t] of this.throughDoor) if (now - t > DOOR_OPEN) this.throughDoor.delete(k);
  }
  private applyRoomStep(seen: SeenRoom, attributedDir: string | null, p: Pending | null) {
    // Too dark to see: the game names it "A dark room." and lists no exits. A room already known by its
    // real name keeps its name, text and exits; either way it's remembered as dark (needs a light).
    const darkSeen = DARK_NAME.test(seen.name.trim());
    this.seenDark = darkSeen;
    if (darkSeen && seen.gmcpId) {
      const known = this.data.rooms[seen.gmcpId];
      if (known && !DARK_NAME.test(known.name.trim())) seen = { ...seen, name: known.name, desc: known.desc, exits: Object.keys(known.exits), gmcpExits: undefined };
    }
    let sig = this.sig(seen.name, seen.exits);
    let dir = attributedDir ?? undefined;
    let cur = this.current;
    const rooms = this.data.rooms;
    let target: Room | undefined;

    // An action ("knock") that carried us on after a move here was refused (Bree's gate by night): it's
    // that move, made another way. Link it, don't count the refusal, and remember it as the fallback.
    let viaFallback = false;
    if (!dir && p && cur && this.arrival && ACTION_RE.test(p.cmd.trim())) {
      const refusedHere = [...this.arrival.refused].filter(d => d in cur!.exits && cur!.exits[d] !== cur!.id);
      if (refusedHere.length === 1) {
        dir = refusedHere[0];
        viaFallback = true;
        const c = cur;
        if (c.blocked?.[dir]) { delete c.blocked[dir]; if (!Object.keys(c.blocked).length) delete c.blocked; }
        if (!c.fallback?.[dir]?.includes(p.cmd.trim())) {
          (c.fallback ??= {})[dir] = [p.cmd.trim()];
          this.ev.notice(`(map: when "${dir}" from here is refused, "${p.cmd.trim()}" gets you through, so ScottMud will try that whenever ${dir} is refused here.)`);
        }
        this.lastRefused = null;
      }
    }
    // A portal: no move, but Scar is somewhere else soon after a command in the room he was in ("move me"
    // to Cadu's statues, "slide down pole"): that command is a way from there to here, kept as an exit of that
    // room (routes take it like any other), and a room new to the map goes off to its northwest, out of the way.
    let portal = false;
    const la = this.lastAct;
    let portalFar = false;
    if (!dir && (!p || (!p.dir && ACTION_RE.test(p.cmd.trim()) && p.cmd.trim().toLowerCase() === la?.cmd)) && cur && la && la.roomId === cur.id && Date.now() - la.at < PORTAL_WINDOW && !this.lastRefused &&
        !(seen.gmcpId && seen.gmcpId === cur.id) && !(!seen.gmcpId && (cur.sig === sig || sameLooking(cur, seen) || (cur.name === seen.name && cur.desc === seen.desc)))) {
      dir = la.cmd;
      portal = true;
      portalFar = !p; // (came seconds later, by magic: a new room goes out of the way; an action's room, as ever, nearby)
      this.lastAct = null;
      this.ev.notice(`(map: "${la.cmd}" took you somewhere else: kept as a way from ${cur.name || 'that room'} to here.)`);
    }
    // A room with no command behind it shortly after a move we called refused:
    // the server was just slow (or a stray prompt fooled us). Undo the refusal.
    let recovered: Pending | null = null;
    const lr = this.lastRefused;
    if (!dir && lr && Date.now() - lr.at < RECOVER_WINDOW && rooms[lr.fromId] &&
        !(seen.gmcpId && seen.gmcpId === lr.fromId) && !(rooms[lr.fromId].sig === sig && rooms[lr.fromId].desc === seen.desc)) {
      dir = lr.p.dir!;
      cur = rooms[lr.fromId];
      if (cur.blocked) { delete cur.blocked[dir]; if (!Object.keys(cur.blocked).length) delete cur.blocked; }
      if (cur.probed) { cur.probed = cur.probed.filter(d => d !== dir); if (!cur.probed.length) delete cur.probed; }
      recovered = lr.p;
    }
    this.lastRefused = null;
    // a way that has led somewhere before (not a compass step), now landing in a blank room never seen: it's
    // gone there again (the blank one is a spell's in-between: Cadu's statues; remembered as leading there)
    if (dir && cur && !isStdDir(dir) && seen.gmcpId && !rooms[seen.gmcpId] && !seen.name && !seen.desc) {
      const before = cur.exits[dir] ? rooms[cur.exits[dir]!] : undefined;
      if (before && !before.blank) {
        (this.data.voids ??= {})[seen.gmcpId] = before.id;
        seen = { name: before.name, desc: before.desc, exits: Object.keys(before.exits), gmcpId: before.id, area: before.area };
        sig = this.sig(seen.name, seen.exits);
      }
    }
    // (in a fight, the map as it was before this arrival, and the arrival itself: if he turns out to have fled
    // (the game says so only after the new room), it's put right: fled())
    if (this.inFight() && !this.refleeing) this.fightArrival = { at: Date.now(), before: JSON.stringify(this.data), undoLen: this.undoDepth, seen, fromId: cur?.id ?? null, toId: seen.gmcpId };
    // (a step along a way the map has already changes nothing worth undoing. The snapshot writes out all 8,000 rooms, 20 ms
    // on every step walked; the next real change takes one first, so it can still be undone on its own)
    if (!(dir && cur && !portal && !viaFallback && !recovered && seen.gmcpId && cur.exits[dir] === seen.gmcpId && rooms[seen.gmcpId])) this.snapshot();
    /** boarding or leaving a ship: this move goes to another zone */
    const tk = p?.transit ?? (dir ? transitKind(dir) : null);

    // Moved, but the game shows the very room we were in: the move didn't take us anywhere.
    if (dir && cur && !seen.gmcpId && cur.sig === sig && cur.desc === seen.desc && cur.exits[dir] !== cur.id) {
      cur.visits++;
      this.onChange();
      if (p) this.ev.responded(p.id, p.cmd, 'same-room', 'You are still in the same room.');
      return;
    }
    if (dir && cur && seen.gmcpId && seen.gmcpId === cur.id) {
      if (p) this.ev.responded(p.id, p.cmd, 'same-room', 'You are still in the same room.');
      this.onChange();
      return;
    }

    if (seen.gmcpId) target = rooms[seen.gmcpId];
    // (the game's grid, where both rooms have a place on it, says which way he went: with commands sent faster than the
    // game answers, the one a room is credited to can be its neighbour's ("nw" refused, then "n" seen to arrive
    // north-west: Gelan's square, 2026-12-20, seven links filed a step round))
    // (only where the map already agrees, the room linked that way from here or back to here the other way: each
    // area has its own grid, and the rooms don't say which area)
    if (dir && cur && !portal && seen.gxy && target) {
      const byGrid = gridDir(cur, seen.gxy, seen.area);
      if (byGrid && byGrid !== dir && COMPASS8.has(dir) && byGrid in cur.exits && (cur.exits[byGrid] === target.id || target.exits[OPP8[byGrid]] === cur.id)) {
        this.ev.notice(`(map: "${dir}" arrived ${byGrid} of where you were, by the game's grid: filed as ${byGrid})`);
        dir = byGrid;
      }
    }

    if (!target && !seen.gmcpId && cur && dir) {
      const linked = cur.exits[dir];
      if (linked && rooms[linked] && (rooms[linked].sig === sig || sameLooking(rooms[linked], seen))) target = rooms[linked];
      if (!target) {
        const v = dirVector(dir);
        if (v) { const o = this.occupied(cur.x + v[0], cur.y + v[1], cur.z + v[2], cur.zone); if (o && o.sig === sig) target = o; }
      }
      if (!target && seen.desc) {
        // MUD geometry is often inconsistent; recognise a known room by name+exits+description,
        // unless it is already linked to the room we came from some other way.
        const opp = opposite(dir);
        const cands = Object.values(rooms).filter(r => r.id !== cur.id && r.sig === sig && r.desc === seen.desc &&
          // (a link back by a non-compass exit like "enter waterfall" doesn't rule it out: its way back can be anything)
          Object.entries(r.exits).every(([e, to]) => to !== cur.id || e === opp || !dirVector(e)) &&
          (!opp || !r.exits[opp] || r.exits[opp] === cur.id));
        if (cands.length === 1) target = cands[0];
      }
    }
    let lost = false;
    if (!target && !seen.gmcpId && !dir) {
      if (cur && (cur.sig === sig || sameLooking(cur, seen))) target = cur; // "look" in the same room (exits may have changed: a door opened)
      else {
        // Moved without a movement command (teleport, fled, followed someone...): find a known room.
        let matches = Object.values(rooms).filter(r => r.sig === sig);
        if (matches.length > 1) matches = matches.filter(r => r.desc === seen.desc);
        if (matches.length === 1) target = matches[0];
        else lost = !!cur;
      }
    }

    let created = false;
    // (the first room after a login, unknown and not walked to: see loggedIn)
    const fresh = this.freshArrival && !dir && Object.keys(rooms).length > 0;
    if (!target) {
      let pos: [number, number, number];
      if (seen.coords) pos = seen.coords;
      else if (cur && portalFar) pos = this.portalSpot(cur);
      else if (cur && dir) {
        // (one nothing tells the direction of: the way it was given, if that square is free)
        const auto = this.autoWay(cur, dir), av = auto ? dirVector(auto) : null;
        const v = placeVector(cur.implied?.[dir] ?? dir) ?? (av && !this.occupied(cur.x + av[0], cur.y + av[1], cur.z, cur.zone) ? av : null);
        pos = v ? [cur.x + v[0], cur.y + v[1], cur.z + v[2]] : this.freeSpotNear(cur.x, cur.y, cur.z, cur.zone);
        // Where the game's own grid puts it, by the rooms already mapped round it, if that lies the way he went
        const g = v && !v[2] ? this.gridSpot(seen, cur.zone, cur.z) : null;
        const grid = g && Math.sign(g[0] - cur.x) === v![0] && Math.sign(g[1] - cur.y) === v![1] ? g : null;
        if (grid) pos = grid;
        const there = v ? this.occupied(...pos, cur.zone) : undefined;
        if (grid && there) {
          // Its square is taken: a room the grid puts elsewhere goes there, alone; one that belongs here stays, and
          // the new room goes beside it. Never a row or column opened through land the grid has right (a room deleted
          // and walked back into moved 197 rooms, then 167, on the plain by Port Macdunn, 2026-12-30).
          const own = there.lock ? null : this.gridSpot(there, there.zone, there.z, there.id);
          if (own && (own[0] !== there.x || own[1] !== there.y)) {
            const free = !this.occupied(...own, there.zone) && !this.tileThere(...own, there.zone);
            [there.x, there.y, there.z] = free ? own : this.freeSpotNear(...own, there.zone);
          } else pos = this.freeSpotNear(...pos, cur.zone);
        } else if (v && there) {
          if (this.stepsApart(cur.id, there.id, LOCAL_STEPS)) {
            // The natural spot is taken by a room a few steps from here (the area isn't a neat grid).
            // Open up a row/column of space there instead of dumping the room somewhere random.
            // (on the game's grid, only a few rooms: where so many would move, it's the map here that is out of place)
            this.makeRoom(cur, v, seen.gxy ? GRID_SHOVE_MAX : Infinity);
            pos = [cur.x + v[0], cur.y + v[1], cur.z + v[2]];
            if (this.occupied(...pos, cur.zone)) pos = this.freeSpotNear(...pos, cur.zone); // (no space could be opened: another map fragment is in the way)
          } else {
            // Taken by a room far from here by the way walked (a long road has come round to a place already
            // mapped, Genesis's roads being drawn to no scale): a column opened here would run through that
            // place and split it. The new room goes on the nearest free square instead, its link drawn long.
            pos = this.freeSpotNear(...pos, cur.zone);
          }
        }
        if (this.tileThere(...pos, cur.zone)) pos = this.freeSpotNear(...pos, cur.zone); // not on a sub-map's tile
      } else if (cur && !fresh) pos = this.freeSpotNear(cur.x + 3, cur.y, cur.z, cur.zone);
      else pos = [0, 0, 0];
      let zone = fresh ? this.newZone(seen.name.replace(/\.$/, '').slice(0, 60), 'land').id : cur?.zone ?? this.homeZone(seen).id;
      if (cur && dir && tk) {
        // boarded a ship, or got off one somewhere new: a separate map, starting here
        const z = this.newZone(seen.name.replace(/\.$/, '').slice(0, 60), tk === 'board' ? 'ship' : 'land');
        zone = z.id;
        pos = [0, 0, 0];
      // (a new room walked into from a sub-map stays on it, open air or not, until he leaves: by "out", or into a
      // room already on another map. No guessing from a name like "a path" that he's out by a back door: mapping a
      // new cave or wood on a sub-map, those rooms went on the main map, 2026-12-25)
      } else if (cur && dir && isExitCmd(dir) && this.zone(cur.zone)?.kind === 'interior' && this.zone(cur.zone)?.parent) {
        // came out somewhere new: that's back in the zone it's inside, next to its door
        const parent = this.zone(cur.zone)!.parent!;
        const door = this.doorsOf(cur.zone!).find(d => this.data.rooms[d.outside]?.zone === parent);
        const at = door ? this.data.rooms[door.outside] : undefined;
        zone = parent;
        pos = at ? this.freeSpotNear(at.x, at.y, at.z, parent) : this.freeSpotNear(cur.x, cur.y, cur.z, parent);
      }
      // Through a portal (or any way that isn't a compass step) into a room the game puts on another of its maps
      // (GMCP's section), one whose rooms are already on this map in another zone: it goes with them, beside the one
      // nearest it on the game's grid, rather than into the zone he came from (the enchanted tree-house reached from
      // Faerie's glade, filed in the Trade Road with the Solace bridge-walk outside it, 2026-12-25)
      const bySec = cur && seen.sec && cur.sec !== seen.sec && !tk && (!dir || !isStdDir(dir)) && this.zone(cur.zone)?.kind !== 'interior' ? this.sectionHome(seen.sec, seen.gxy) : null; // (never out of a sub-map)
      if (bySec && bySec.zone !== zone) { zone = bySec.zone!; pos = this.freeSpotNear(bySec.x, bySec.y, bySec.z, zone); }
      const id = seen.gmcpId ?? 'r' + this.data.nextId++;
      target = { id, name: seen.name, desc: seen.desc, exits: {}, x: pos[0], y: pos[1], z: pos[2], zone, sig, visits: 0, area: seen.area ?? cur?.area };
      rooms[id] = target;
      created = true;
    }
    if (!target.zone || !this.data.zones?.[target.zone]) target.zone = cur?.zone ?? this.homeZone().id;
    // (the login's statue room is only passed through: the flag waits for where he really is)
    if (!/^this is the statue room$/i.test(seen.name.trim())) this.freshArrival = false;

    // merge exits (keep known links)
    const newExits: Record<string, string | null> = {};
    for (const e of seen.exits) {
      const g = seen.gmcpExits?.[e];
      newExits[e] = g ? g : target.exits[e] ?? null;
    }
    // Hidden exits found by exploring aren't in the game's exit list: keep them.
    for (const f of target.findings ?? []) if (f.kind === 'hidden_exit' && f.exit) {
      const e = normalizeDir(f.exit);
      if (!(e in newExits)) newExits[e] = target.exits[e] ?? null;
    }
    for (const e of target.hidden ?? []) if (!(e in newExits)) newExits[e] = target.exits[e] ?? null;
    for (const e of Object.keys(target.transit ?? {})) if (!(e in newExits)) newExits[e] = target.exits[e] ?? null;
    for (const e of target.removed ?? []) delete newExits[e]; // deleted by you as false
    target.exits = newExits;
    target.name = seen.name;
    target.sig = sig;
    // The server's own room data is authoritative; parsed text may be partial, so keep the longer one.
    if (seen.gmcpId ? !!seen.desc : seen.desc.length >= target.desc.length) target.desc = seen.desc;
    if (target.explored && !target.explored.desc && target.desc) target.explored.desc = target.desc;
    if (seen.area) target.area = seen.area;
    if (seen.gxy) target.gxy = seen.gxy;
    if (seen.sec && target.sec !== seen.sec) { target.sec = seen.sec; this.sectionGained(target); }
    if (darkSeen) setFact(target, 'dark', true, 'game');
    target.visits++;

    // a step between a ship and land is a transit however it's worded ("out", "gangplank"…)
    const isShip = (id?: string) => this.zone(id)?.kind === 'ship';
    const crossing = !!cur && !!dir && cur.id !== target.id && cur.zone !== target.zone && isShip(cur.zone) !== isShip(target.zone);
    if (cur && dir && cur.id !== target.id && (tk || crossing)) {
      // board / disembark: remember everywhere it has led, and what the game said just before it worked
      cur.exits[dir] = target.id;
      const tr = (cur.transit ??= {})[dir] ??= { dests: [] };
      tr.dests = [...tr.dests.filter(x => x !== target!.id), target.id];
      delete tr.refused;
      const said = this.unprompted.filter(u => u.roomId === cur!.id && u.seq > this.enteredAt && Date.now() - u.at < 180_000).map(u => u.line).slice(-2);
      if (said.length) (tr.arrivals ??= {})[target.id] = said;
      // a ship's route: where it was boarded, where it was left
      this.notePort(this.zone(target.zone), this.zone(cur.zone), cur);
      this.notePort(this.zone(cur.zone), this.zone(target.zone));
      if (cur.blocked?.[dir]) { delete cur.blocked[dir]; if (!Object.keys(cur.blocked).length) delete cur.blocked; }
    } else if (cur && dir && cur.id !== target.id) {
      // walked from one land zone into another we'd mapped separately: they're the same place
      // (going in or out of an interior is just its door: the two maps stay separate)
      // Only a plain compass step joins two land maps: "enter light", a portal or any other command can
      // take you across the world (the light in a Shire hobbit-hole leads to Sparkle), so that stays a
      // link between two separate maps, which routes still walk.
      if (cur.zone !== target.zone && this.zone(cur.zone)?.kind === 'land' && this.zone(target.zone)?.kind === 'land' && isStdDir(normalizeDir(dir))) this.joinZones(cur, dir, target);
      // It worked right after an action in this room, through a way that wasn't open when we came in
      // (not listed, or it turned us away): that action opens it. Do it first from now on.
      const action = this.actionsHere.at(-1);
      // (not when the action itself carried us through after the move was refused: that's a fallback)
      // (never a search: it keeps him busy for a while, so done first it's what makes the move fail)
      if (!viaFallback && !portal && action && !TIMED_ACTION.test(action) && this.arrival && (!this.arrival.exits.has(dir) || this.arrival.refused.has(dir)) && this.movesSinceAction.every(x => x === dir) && !cur.prereq?.[dir]) {
        (cur.prereq ??= {})[dir] = [action];
        cur.hidden = [...new Set([...(cur.hidden ?? []), dir])];
        this.ev.notice(`(map: "${dir}" from here only opens after "${action}", so ScottMud will do that first whenever you go ${dir} from here.)`);
      }
      // Walked through: it's real, even if it was once deleted as false
      const unremove = (r: Room, d: string) => { if (r.removed?.includes(d)) { r.removed = r.removed.filter(x => x !== d); if (!r.removed.length) delete r.removed; } };
      const wasRemoved = !!cur.removed?.includes(dir);
      unremove(cur, dir);
      // The move worked although the room doesn't list that way: a non-obvious exit. Keep it. (Judged
      // by what the game listed, not the map's exits: a deleted exit is gone from those but may be listed.)
      const listed = this.arrival?.listed;
      if (listed ? !listed.has(dir) : !(dir in cur.exits) && !wasRemoved) {
        cur.hidden = [...new Set([...(cur.hidden ?? []), dir])];
        if (cur.probed) { cur.probed = cur.probed.filter(d => d !== dir); if (!cur.probed.length) delete cur.probed; }
      } else if (listed?.has(dir) && cur.hidden?.includes(dir) && !cur.prereq?.[dir] && !(cur.findings ?? []).some(f => f.kind === 'hidden_exit' && f.exit && normalizeDir(f.exit) === dir)) {
        // the game lists it: not a hidden way after all
        cur.hidden = cur.hidden.filter(x => x !== dir); if (!cur.hidden.length) delete cur.hidden;
      }
      cur.exits[dir] = target.id;
      // (a command that put him in the very next room, "open door" into a cottage, is a way you walk, drawn as a line;
      // only one that took him further off is a portal)
      if (portal && !isStdDir(normalizeDir(dir)) && !this.nextTo(cur, target)) cur.portals = [...new Set([...(cur.portals ?? []), dir])];
      if (cur.blocked?.[dir]) { delete cur.blocked[dir]; if (!Object.keys(cur.blocked).length) delete cur.blocked; }
      if (cur.zone !== target.zone) { this.settleTile(cur.zone); this.settleTile(target.zone); } // through a sub-map's door
      // Only link back if the new room really has the opposite exit (one-way exits stay one-way).
      const opp = opposite(dir);
      // the way back was deleted as false, but the game lists it: it's real after all
      if (opp && target.removed?.includes(opp) && seen.exits.map(normalizeDir).includes(opp)) {
        unremove(target, opp);
        if (target.hidden?.includes(opp)) { target.hidden = target.hidden.filter(x => x !== opp); if (!target.hidden.length) delete target.hidden; }
        if (!(opp in target.exits)) target.exits[opp] = null;
      }
      if (opp && opp in target.exits && !target.exits[opp]) target.exits[opp] = cur.id;
      // Walked in by a direction, and the room has no way back that direction but one way "out":
      // that's the way back, and it goes the opposite way.
      if (opp && dirVector(dir) && !(opp in target.exits)) {
        const outs = Object.keys(target.exits).filter(e => isExitCmd(e));
        const e = outs.length === 1 ? outs[0] : undefined;
        if (e && (!target.exits[e] || target.exits[e] === cur.id)) { target.exits[e] = cur.id; if (!target.wayByPlayer?.includes(e)) (target.implied ??= {})[e] = opp; }
      }
      // Walked in by an exit of another name ("cabin"): the way back, where its name tells which that is.
      // (which way it goes is worked out from where the two lie)
      if (!portal) { const e = this.namedBack(cur, dir, target); if (e) target.exits[e] = cur.id; }
    }
    if (cur && dir && cur.id !== target.id && !portal) this.followUpDown(cur, dir, target, created);
    if (this.data.currentId !== target.id) {
      this.enteredAt = this.seq;
      this.actionsHere = []; this.movesSinceAction = [];
      this.arrival = { exits: new Set(Object.keys(target.exits).filter(e => !(target!.hidden ?? []).includes(e))), refused: new Set(), listed: new Set(seen.exits.map(normalizeDir)) };
    }
    this.data.currentId = target.id;
    this.onChange();
    if (lost) this.ev.notice(`You moved without a movement command. "${target.name}" was added as an unconnected room — if it's already on the map, select the real one and click Merge.`);
    if (recovered) this.ev.recovered(recovered.id);
    if (p) this.ev.responded(p.id, p.cmd, 'moved', '');
  }

  /** Shortest path from the current room, avoiding exits that refused us unless there's no other way. */
  pathTo(targetId: string, safe = false): string[] | null {
    if (safe && yes(this.data.rooms[targetId], 'dangerous')) return null;
    const clean = this.bfs(targetId, true, safe);
    if (clean) return clean;
    // walking would need an exit that turned us away once: still walking, not a ship (not taking a
    // ship is always preferred, and the refusal may be over)
    return this.bfs(targetId, false, safe);
  }

  /** Mark a room dangerous (Claude never enters it), or not. */
  /** Lock rooms together (they leave any lock they were in). Returns the lock's id. */
  lockRooms(ids: string[]): string | null {
    const rs = ids.map(id => this.data.rooms[id]).filter(Boolean);
    if (rs.length < 2) return null;
    this.snapshot();
    let n = 1;
    const used = new Set(Object.values(this.data.rooms).map(r => r.lock).filter(Boolean));
    while (used.has(`lock${n}`)) n++;
    for (const r of rs) r.lock = `lock${n}`;
    this.onChange();
    return `lock${n}`;
  }

  /** Unlock the locks these rooms are in (every room of each). Returns how many rooms were unlocked. */
  unlockRooms(ids: string[]): number {
    const locks = new Set(ids.map(id => this.data.rooms[id]?.lock).filter(Boolean));
    if (!locks.size) return 0;
    this.snapshot();
    let n = 0;
    for (const r of Object.values(this.data.rooms)) if (r.lock && locks.has(r.lock)) { delete r.lock; n++; }
    this.onChange();
    return n;
  }

  /** The rooms locked with this one (itself included), or just itself. */
  lockMates(id: string): string[] {
    const l = this.data.rooms[id]?.lock;
    return l ? Object.values(this.data.rooms).filter(r => r.lock === l).map(r => r.id) : [id];
  }

  /** A search for herbs here and what it showed: a herb spot (with the herb found, if one was), or none. */
  herbSearched(id: string, spot: boolean, found?: string, now = Date.now()) {
    const r = this.data.rooms[id];
    if (!r) return;
    // (one find outranks a later "nothing special": the room grows herbs whatever that search was for)
    const h = (r.herbs ??= { spot: spot ? 'spot' : 'none' });
    if (found) { h.spot = 'spot'; delete h.by; } else if (h.by !== 'player') { if (spot) h.spot = 'spot'; else if (!h.found) h.spot = 'none'; }
    if (found) { const f = ((h.found ??= {})[found] ??= { n: 0, last: '' }); f.n++; f.last = new Date(now).toISOString(); }
    if (spot) {
      const gap = h.lastAt ? now - Date.parse(h.lastAt) : Infinity;
      // a find in a room searched past any chance (count 4 or more: a penalty of 80, more than his skill beats) means it
      // reset in between: the wait is no longer than that
      // (only when his odds at that count were nil even for the easiest herb, herbImpossible from mechanics.ts: at
      // journeyman herbalism an easy herb can still turn up at 4, and the room's count is shared by every player who
      // searches it, so a late find alone proves nothing. A lucky third find 15 s after the second once taught it a
      // 15 s wait. And never under the soonest any room resets.)
      if (found && gap < this.herbWait() && gap >= ROOM_RESET_MIN_MS && this.herbImpossible?.(h.count ?? 0)) this.data.herbResetSeen = gap;
      if (gap >= this.herbWait()) h.count = 0;
      h.count = (h.count ?? 0) + (found ? 2 : 1);
      h.lastAt = new Date(now).toISOString();
    }
    this.onChange();
  }
  /** The herb just found here, told apart from others that look the same: one find goes from its look to its name. */
  herbNamed(id: string, look: string, name: string, at?: string): boolean {
    const f = this.data.rooms[id]?.herbs?.found, was = f?.[look];
    if (!f || !was || look === name) return false;
    const x = (f[name] ??= { n: 0, last: '' });
    x.n++; if ((at ?? was.last) > x.last) x.last = at ?? was.last;
    if (--was.n <= 0) delete f[look];
    this.onChange();
    return true;
  }
  /**
   * How long a searched-out room takes to grow herbs again. The room's count clears only when it resets or unloads;
   * a room resets at random between 45 min and 3 h (std/object.c random_reset, at the default rate), so 3 h, unless
   * a room has been seen to come back sooner.
   */
  herbWait(): number { const seen = this.data.herbResetSeen; return Math.min(3 * 3600_000, seen && seen >= ROOM_RESET_MIN_MS ? seen : Infinity); }
  /** Whether a find at this search count was beyond his odds (set by the app, which knows his herbalism and stats). */
  herbImpossible?: (count: number) => boolean;
  /**
   * Whether a herb spot is worth searching now (std/room/description.c: each search adds searched² × 5 against him):
   * 'fresh'; 'missed', searched once and nothing found (a penalty of 5: still worth another try); 'picked', one find
   * made or two misses (a penalty of 20: one more can still come); 'spent', searched out (two finds, or a find and a
   * miss: 45 and up), until the wait is over. With when it's fresh again.
   */
  herbState(r: Room, now = Date.now()): { state: 'fresh' | 'missed' | 'picked' | 'spent'; until?: number } {
    const h = r.herbs;
    if (!h || h.spot !== 'spot' || !h.lastAt) return { state: 'fresh' };
    const until = Date.parse(h.lastAt) + this.herbWait();
    if (now >= until) return { state: 'fresh' };
    const c = h.count ?? 0;
    return c >= 3 ? { state: 'spent', until } : c === 2 ? { state: 'picked', until } : c === 1 ? { state: 'missed', until } : { state: 'fresh' };
  }

  setDangerous(ids: string[], on: boolean): number {
    const rs = ids.map(id => this.data.rooms[id]).filter(Boolean);
    if (!rs.length) return 0;
    this.snapshot();
    for (const r of rs) setFact(r, 'dangerous', on || null, 'player');
    this.onChange();
    return rs.length;
  }

  /** Where an exit of a room leads, if the map knows (for refusing a step into a dangerous room). */
  leadsTo(r: Room | null | undefined, cmd: string): Room | undefined {
    if (!r) return undefined;
    const c = cmd.trim().toLowerCase().replace(/\s+/g, ' ');
    const d = c in r.exits ? c : normalizeDir(c);
    const to = r.exits[d];
    return to ? this.data.rooms[to] : undefined;
  }

  /** safe: never through (or into) a room marked dangerous: Claude's routes. */
  private bfs(targetId: string, avoidBlocked: boolean, safe = false): string[] | null {
    const start = this.data.currentId;
    if (!start || !this.data.rooms[targetId]) return null;
    if (start === targetId) return [];
    const prev = new Map<string, { from: string; via: string }>();
    const q = [start];
    const seen = new Set([start]);
    while (q.length) {
      const id = q.shift()!;
      const r = this.data.rooms[id];
      if (!r) continue;
      for (const [ex, to] of Object.entries(r.exits)) {
        if (!to || seen.has(to) || !this.data.rooms[to] || r.transit?.[ex]) continue; // walking only: ships come and go
        if (avoidBlocked && r.blocked?.[ex]) continue;
        if (safe && yes(this.data.rooms[to], 'dangerous')) continue;
        seen.add(to);
        prev.set(to, { from: id, via: ex });
        if (to === targetId) {
          const path: string[] = [];
          let n = to;
          while (n !== start) { const p = prev.get(n)!; path.unshift(p.via); n = p.from; }
          return path;
        }
        q.push(to);
      }
    }
    return null;
  }

  findRooms(query: string): Room[] {
    const q = query.toLowerCase();
    return Object.values(this.data.rooms).filter(r => r.name.toLowerCase().includes(q) || !!r.short?.toLowerCase().includes(q) || r.id === query);
  }


  // ---------------------------------------------------------------- layout

  /** Undirected neighbour lists over every exit link. */
  private adjacency(): Map<string, { id: string; v: [number, number, number] | null }[]> {
    const adj = new Map<string, { id: string; v: [number, number, number] | null }[]>();
    const add = (a: string, b: string, v: [number, number, number] | null) => {
      if (!adj.has(a)) adj.set(a, []);
      adj.get(a)!.push({ id: b, v });
    };
    for (const r of Object.values(this.data.rooms)) {
      for (const [ex, to] of Object.entries(r.exits)) {
        if (!to || !this.data.rooms[to] || to === r.id || r.transit?.[ex] || this.data.rooms[to].zone !== r.zone) continue;
        const v = dirVector(r.implied?.[ex] ?? ex);
        add(r.id, to, v);
        add(to, r.id, v ? [-v[0], -v[1], -v[2]] : null);
      }
    }
    return adj;
  }

  /** Ids of every room connected to `id` (in either direction). */
  componentOf(id: string): Set<string> {
    const adj = this.adjacency();
    const seen = new Set([id]);
    const q = [id];
    while (q.length) for (const n of adj.get(q.shift()!) ?? []) if (!seen.has(n.id)) { seen.add(n.id); q.push(n.id); }
    return seen;
  }

  /**
   * Make the cell next to `from` in direction `v` free by inserting an empty row/column/level
   * just beyond it. Only rooms connected to `from` move, so other map fragments keep their shape.
   * For diagonals either axis works; we pick the one that stretches fewer links. Nothing is moved
   * onto a room that stays (one of another fragment), nor more than `max` rooms: an axis that would do that isn't used.
   */
  /** Whether room b is within `max` steps of room a, by the exits mapped (either way). */
  private stepsApart(a: string, b: string, max: number): boolean {
    if (a === b) return true;
    const adj = this.adjacency();
    let front = [a]; const seen = new Set(front);
    for (let d = 0; d < max && front.length; d++) {
      const next: string[] = [];
      for (const id of front) for (const n of adj.get(id) ?? []) {
        if (n.id === b) return true;
        if (!seen.has(n.id)) { seen.add(n.id); next.push(n.id); }
      }
      front = next;
    }
    return false;
  }

  private makeRoom(from: Room, v: [number, number, number], max = Infinity) {
    const ids = this.componentOf(from.id);
    const rooms = [...ids].map(i => this.data.rooms[i]);
    const shiftRooms = (axis: 0 | 1 | 2) => {
      const o = coord(from, axis), dir = Math.sign(v[axis]);
      return new Set(rooms.filter(r => (dir > 0 ? coord(r, axis) > o : coord(r, axis) < o)).map(r => r.id));
    };
    let best: { axis: 0 | 1 | 2; moved: Set<string>; cost: number } | null = null;
    const adj = this.adjacency();
    const cell = (r: Room, axis = 0, d = 0) => { const p = [r.x, r.y, r.z]; p[axis] += d; return `${r.zone}|${p.join()}`; };
    const still = new Set(Object.values(this.data.rooms).filter(r => !ids.has(r.id)).map(r => cell(r)));
    for (const axis of [0, 1, 2] as const) {
      if (!v[axis]) continue;
      const moved = shiftRooms(axis);
      if (moved.size > max) continue;
      if ([...moved].some(id => still.has(cell(this.data.rooms[id], axis, Math.sign(v[axis]))))) continue;
      let cost = 0;
      for (const id of ids) for (const n of adj.get(id) ?? []) if (moved.has(id) !== moved.has(n.id)) cost++;
      if (!best || cost < best.cost) best = { axis, moved, cost };
    }
    if (!best) return;
    const d = Math.sign(v[best.axis]);
    for (const id of best.moved) setCoord(this.data.rooms[id], best.axis, coord(this.data.rooms[id], best.axis) + d);
    // sub-map tiles on that side (of this map, beside one of these rooms) move with them
    const o = coord(from, best.axis);
    for (const z of this.subMapsOf(from.zone)) {
      const at = this.subTile(z.id);
      if (!at || !this.doorsOf(z.id).some(dr => dr.inward && ids.has(dr.outside))) continue;
      const k = (['x', 'y', 'z'] as const)[best.axis];
      if (d > 0 ? at[k] > o : at[k] < o) z.at = { ...at, [k]: at[k] + d };
    }
  }

  /**
   * Re-arrange every room connected to `anchorId`: build a grid layout outward from several
   * starting rooms (exits point the way they say, space is opened where rooms collide), keep the
   * one with the fewest stretched or wrong-way links, straighten what it can room by room,
   * squeeze out empty rows/columns, and leave the anchor room where it was.
   *
   * The rules, in order: where two conflict, the earlier one wins.
   *  1. Never two things on one square. Not with each other, and not with anything else on this map:
   *     rooms and sub-map tiles not connected to the anchor stay where they are, and the arranged
   *     rooms make way for them (`settle`, the last step, which every position goes through).
   *  2. Locked rooms keep their shape: a locked block moves only as a whole.
   *  3. Nothing changes level.
   *  4. Exits point the way they say (a layout with fewer wrong-way links always wins).
   *  5. Links are as short as possible (the lower cost wins among equals).
   *  6. A map already laid out well is only tidied, never swung round (the current layout, tidied,
   *     has to be beaten to be replaced).
   *  7. The anchor room stays where it was, so the view doesn't jump.
   */
  arrange(anchorId: string): number {
    const anchor = this.data.rooms[anchorId];
    if (!anchor) return 0;
    const adj = this.adjacency();
    // Sub-maps of this map take part as one node each (their tile), joined to their doors the way
    // the door goes (or, for "enter smial", the way the tile lies from the door now).
    const tileNode = (id: string) => `tile:${id}`;
    // a tile put on another level than its door (moved up or down, or tucked below a crowded door):
    // it stays that many levels away, straight above or below the door
    const levelOff = new Map<string, { door: string; dz: number }>();
    for (const z of this.subMapsOf(anchor.zone)) {
      const at = this.subTile(z.id);
      for (const dr of this.doorsOf(z.id).filter(x => x.inward)) {
        const o = this.data.rooms[dr.outside];
        if (!o || o.zone !== anchor.zone) continue;
        let v: [number, number, number] | null = dirVector(o.implied?.[dr.exit] ?? dr.exit);
        if (at && at.z !== o.z) {
          v = [0, 0, Math.sign(at.z - o.z)];
          if (!levelOff.has(z.id)) levelOff.set(z.id, { door: o.id, dz: at.z - o.z });
        } else if (!v && at && at.z === o.z) { const dx = Math.sign(at.x - o.x), dy = Math.sign(at.y - o.y); v = dx || dy ? [dx, dy, 0] : null; }
        const add = (a: string, b: string, w: [number, number, number] | null) => { if (!adj.has(a)) adj.set(a, []); adj.get(a)!.push({ id: b, v: w }); };
        add(o.id, tileNode(z.id), v);
        add(tileNode(z.id), o.id, v ? [-v[0], -v[1], -v[2]] : null);
      }
    }
    // Arrange never moves anything to another level: every room (and tile) keeps its z.
    const zOf = (id: string): number => {
      if (id.startsWith('tile:')) { const zid = id.slice(5); const at = this.subTile(zid); if (at) return at.z; const dr = this.doorsOf(zid).find(x => x.inward); return this.data.rooms[dr?.outside ?? '']?.z ?? anchor.z; }
      return this.data.rooms[id]?.z ?? anchor.z;
    };
    const comp: string[] = [];
    { const seen = new Set([anchorId]); const q = [anchorId]; while (q.length) { const id = q.shift()!; comp.push(id); for (const n of adj.get(id) ?? []) if (!seen.has(n.id)) { seen.add(n.id); q.push(n.id); } } }
    // Candidate starting rooms: the anchor plus the best-connected rooms.
    const byDegree = [...comp].filter(id => !id.startsWith('tile:')).sort((a, b) => (adj.get(b)?.length ?? 0) - (adj.get(a)?.length ?? 0));
    const starts = [...new Set([anchorId, ...byDegree.slice(0, comp.length > 400 ? 3 : 8)])];
    // (a layout with fewer links pointing the wrong way wins; among equals, the lower cost)
    type Cand = { pos: Map<string, P3>; cost: number; wrong: number; current?: boolean };
    let best = null as Cand | null;
    let current = null as Cand | null;
    // The layout as it stands, tidied: a big map laid out from scratch can come out worse than what's
    // there (its loops close badly, whole regions swing round), so it has to beat this to be used.
    {
      const pos = new Map<string, P3>();
      for (const id of comp) {
        if (id.startsWith('tile:')) { const at = this.subTile(id.slice(5)); if (at) pos.set(id, [at.x, at.y, at.z]); continue; }
        const r = this.data.rooms[id]; if (r) pos.set(id, [r.x, r.y, r.z]);
      }
      const seen = new Set<string>();
      if (pos.size === comp.length && [...pos.values()].every(p => !seen.has(pkey(p)) && !!seen.add(pkey(p)))) {
        // (locked rooms stay exactly as they are)
        const locked = new Set(comp.filter(id => this.data.rooms[id]?.lock));
        improve(pos, adj, 4, locked);
        best = { pos, cost: layoutCost(pos, adj), wrong: wrongWay(pos, adj), current: true };
        current = best;
      }
    }
    for (const st of starts) {
      const pos = layoutFrom(st, adj, zOf);
      improve(pos, adj, 4);
      compress(pos);
      const cost = layoutCost(pos, adj), wrong = wrongWay(pos, adj);
      if (!best || wrong < best.wrong || wrong === best.wrong && cost < best.cost) best = { pos, cost, wrong };
    }
    let pos = best!.pos;
    // Locked blocks keep their own layout: each goes, whole, where the free layout wanted its rooms
    // (the shift that moves its rooms least), then the rest is laid out again around them.
    const locks = new Map<string, Room[]>();
    for (const id of comp) { const r = this.data.rooms[id]; if (r?.lock) { if (!locks.has(r.lock)) locks.set(r.lock, []); locks.get(r.lock)!.push(r); } }
    for (const [l, rs] of locks) if (rs.length < 2) locks.delete(l);
    if (locks.size && !best!.current) {
      const fixed = new Map<string, P3>();
      for (const rs of locks.values()) {
        const med = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
        const off: P3 = [0, 1, 2].map(k => med(rs.map(r => pos.get(r.id)![k] - [r.x, r.y, r.z][k]))) as P3;
        let at = (r: Room): P3 => [r.x + off[0], r.y + off[1], r.z + off[2]];
        // not on top of a block already placed
        for (let tries = 0; tries < 50 && rs.some(r => [...fixed.values()].some(p => pkey(p) === pkey(at(r)))); tries++) { const o = [...off] as P3; o[0] += tries + 1; at = r => [r.x + o[0], r.y + o[1], r.z + o[2]]; }
        for (const r of rs) fixed.set(r.id, at(r));
      }
      const startAt = pos.get(anchorId)!;
      pos = layoutFrom(anchorId, adj, zOf, fixed, fixed.get(anchorId) ?? startAt);
      improve(pos, adj, 4, new Set(fixed.keys()));
      compress(pos, [...locks.values()].map(rs => rs.map(r => pos.get(r.id)!)));
    }
    // (laid out again round the locked blocks, it can come out worse than what's there: then keep that)
    if (current && pos !== current.pos && (w => w > current!.wrong || w === current!.wrong && layoutCost(pos, adj) > current!.cost)(wrongWay(pos, adj))) pos = current.pos;
    // Keep the anchor where it was so the view doesn't jump: from here on, positions are the map's own.
    {
      const a = pos.get(anchorId)!;
      const d: P3 = [anchor.x - a[0], anchor.y - a[1], anchor.z - a[2]];
      pos = new Map([...pos].map(([id, p]) => [id, [p[0] + d[0], p[1] + d[1], p[2] + d[2]] as P3]));
    }
    // Everything else on this map: the squares the arranged rooms must keep off (rule 1).
    const inComp = new Set(comp);
    const blocked = new Set<string>();
    for (const r of Object.values(this.data.rooms)) if (r.zone === anchor.zone && !inComp.has(r.id)) blocked.add(pkey([r.x, r.y, r.z]));
    for (const z of this.subMapsOf(anchor.zone)) { if (inComp.has(tileNode(z.id))) continue; const at = this.subTile(z.id); if (at) blocked.add(pkey([at.x, at.y, at.z])); }
    for (const [zid, { door, dz }] of levelOff) {
      const dp = pos.get(door), tn = tileNode(zid);
      if (!dp || !pos.has(tn) || Math.abs(dz) <= 1) continue;
      // more than one level away: keep the whole distance, right over (or under) the door, if free
      const want: P3 = [dp[0], dp[1], dp[2] + dz];
      if (!blocked.has(pkey(want)) && ![...pos].some(([id, p]) => id !== tn && pkey(p) === pkey(want))) pos.set(tn, want);
    }
    const lockOf = (id: string) => this.data.rooms[id]?.lock;
    settle(pos, adj, blocked, anchorId, lockOf);
    // close the gaps nothing needs: a road stretched over rows other rooms use elsewhere on the map
    {
      const others: P3[] = [];
      for (const r of Object.values(this.data.rooms)) if (r.zone === anchor.zone && !inComp.has(r.id)) others.push([r.x, r.y, r.z]);
      for (const z of this.subMapsOf(anchor.zone)) { if (inComp.has(tileNode(z.id))) continue; const at = this.subTile(z.id); if (at) others.push([at.x, at.y, at.z]); }
      for (let round = 0; round < 2; round++) for (const axis of [1, 0] as const) compact(pos, adj, axis, anchorId, others, lockOf);
    }
    // a last tidy now that the rest of the map is in view (the anchor and locked rooms stay)
    improve(pos, adj, 2, new Set([anchorId, ...comp.filter(id => lockOf(id))]), blocked);
    this.snapshot();
    let n = 0;
    for (const [id, p] of pos) {
      const at = { x: p[0], y: p[1], z: p[2] };
      if (id.startsWith('tile:')) { const z = this.zone(id.slice(5)); if (z) { z.at = at; delete z.atGuess; } continue; }
      const r = this.data.rooms[id]; r.x = at.x; r.y = at.y; r.z = at.z; n++;
    }
    this.onChange();
    return n;
  }

  /** Move a room to a grid cell (manual layout). Fails if the cell is taken. */
  moveRoom(id: string, x: number, y: number, z?: number): boolean {
    const r = this.data.rooms[id];
    if (!r) return false;
    const nz = z ?? r.z;
    if (this.occupied(x, y, nz, r.zone, id)) return false;
    if (r.x === x && r.y === y && r.z === nz) return true;
    this.snapshot();
    r.x = x; r.y = y; r.z = nz;
    this.onChange();
    return true;
  }

  /** Why the last moveRooms was refused: the room (or tile) in the way, and its level. */
  lastBlock: { what: string; z: number } | null = null;

  /**
   * Move several rooms together by (dx, dy) grid squares, as one undo step. Refuses if any would land on
   * a room outside the group (or a moving tile on one). Another sub-map's tile in the way never refuses
   * it: that tile is only a marker, so it's pushed aside to the nearest free square.
   */
  moveRooms(ids: string[], dx: number, dy: number, dz = 0, tiles: string[] = [], soft: string[] = []): boolean {
    this.lastBlock = null;
    // (soft tiles: ones that only came along with their door: they give way instead of refusing the move)
    const softSet = new Set(soft);
    const group = ids.map(id => this.data.rooms[id]).filter(Boolean);
    const subs = tiles.map(id => ({ z: this.zone(id), at: this.subTile(id) })).filter((t): t is { z: Zone; at: { x: number; y: number; z: number } } => !!t.z && !!t.at);
    if (!group.length && !subs.length) return false;
    if (dx === 0 && dy === 0 && dz === 0) return true;
    const moving = new Set(group.map(r => r.id));
    const movingTiles = new Set(subs.map(t => t.z.id));
    const key = (zone: string | undefined, x: number, y: number, z: number) => `${zone}|${x},${y},${z}`;
    const zones = new Set([...group.map(r => r.zone), ...subs.map(t => t.z.parent)]);
    // what stays put: other rooms (these block), and other sub-maps' tiles (these get pushed aside)
    const others = new Map<string, Room>();
    for (const r of Object.values(this.data.rooms)) if (!moving.has(r.id) && zones.has(r.zone)) others.set(key(r.zone, r.x, r.y, r.z), r);
    const staticTiles = new Map<string, Zone>();
    for (const z of Object.values(this.data.zones ?? {})) if (z.kind === 'interior' && zones.has(z.parent) && !movingTiles.has(z.id)) { const at = this.subTile(z.id); if (at) staticTiles.set(key(z.parent, at.x, at.y, at.z), z); }
    for (const r of group) {
      const hit = others.get(key(r.zone, r.x + dx, r.y + dy, r.z + dz));
      if (hit) { this.lastBlock = { what: `"${hit.short ?? hit.name}"`, z: hit.z }; return false; }
    }
    const bumped: Zone[] = [];
    for (const t of subs) {
      const k = key(t.z.parent, t.at.x + dx, t.at.y + dy, t.at.z + dz);
      const hit = others.get(k), o = staticTiles.get(k);
      if (!hit && !o) continue;
      if (softSet.has(t.z.id)) { bumped.push(t.z); continue; }
      this.lastBlock = { what: hit ? `the sub-map "${t.z.name}", moving with it, would land on "${hit.short ?? hit.name}"` : `the sub-map "${o!.name}"`, z: t.at.z + dz };
      return false;
    }
    this.snapshot();
    for (const r of group) { r.x += dx; r.y += dy; r.z += dz; }
    for (const t of subs) { t.z.at = { x: t.at.x + dx, y: t.at.y + dy, z: t.at.z + dz }; delete t.z.atGuess; }
    // tiles that came along but had no room where they'd land: the nearest free square there
    for (const z of bumped) { const a = z.at!; const [x, y, zz] = this.freeSpotNear(a.x, a.y, a.z, z.parent); z.at = { x, y, z: zz }; }
    // tiles the rooms landed on: aside to the nearest free square on their level
    for (const r of group) {
      const o = staticTiles.get(key(r.zone, r.x, r.y, r.z));
      if (!o) continue;
      const [x, y, z] = this.freeSpotNear(r.x, r.y, r.z, o.parent);
      o.at = { x, y, z };
      staticTiles.delete(key(r.zone, r.x, r.y, r.z));
    }
    this.onChange();
    return true;
  }

  // ---------------------------------------------------------------- findings

  addFinding(roomId: string, f: Omit<Finding, 'at'>): Finding | null {
    const r = this.data.rooms[roomId];
    if (!r) return null;
    this.snapshot();
    const finding: Finding = { ...f, at: new Date().toISOString() };
    r.findings = [...(r.findings ?? []).filter(x => x.item.toLowerCase() !== f.item.toLowerCase()), finding];
    if (f.kind === 'hidden_exit' && f.exit) {
      const ex = normalizeDir(f.exit);
      if (!(ex in r.exits)) r.exits[ex] = null;
      if (r.removed) { r.removed = r.removed.filter(x => x !== ex); if (!r.removed.length) delete r.removed; } // found for real after all
    }
    this.onChange();
    return finding;
  }

  /** Flag a room as of peculiar interest (reason), or clear the flag (null). False: the player's own words stand there. */
  setInterest(roomId: string, reason: string | null, by: 'player' | 'claude' = 'player'): boolean {
    const r = this.data.rooms[roomId];
    if (!r || (by === 'claude' && r.facts?.interest?.by === 'player')) return false;
    this.setFact(roomId, 'interest', reason, by);
    return true;
  }

  /** The player (or Claude) says what a room is, or how it stands; null takes back what was said. One Undo restores it. */
  setFact(roomId: string, id: FactId, v: boolean | string | null, by: 'player' | 'claude' = 'player'): boolean { return this.setFacts(roomId, { [id]: v }, by); }
  /** Several at once, that go together: one Undo for them all. */
  setFacts(roomId: string, facts: Partial<Record<FactId, boolean | string | null>>, by: 'player' | 'claude' = 'player'): boolean {
    const r = this.data.rooms[roomId];
    if (!r) return false;
    this.snapshot();
    if (!(Object.entries(facts) as [FactId, boolean | string | null][]).map(([id, v]) => setFact(r, id, v, by)).some(Boolean)) return false;
    this.onChange();
    return true;
  }
  /** What's said of a command that works in a room (null: off the record). One Undo restores it. */
  setCommand(roomId: string, cmd: string, patch: { when?: Condition | null; result?: Result | null; off?: boolean } | null, by: 'player' | 'claude' = 'player'): boolean {
    const r = this.data.rooms[roomId];
    if (!r) return false;
    this.snapshot();
    if (!setCommand(r, cmd, patch, by)) return false;
    this.onChange();
    return true;
  }
  /** Several commands put on a room's list at once (one Undo): the ones changed, and the ones the player's word keeps as they are. */
  setCommands(roomId: string, list: { cmd: string; when?: Condition; result?: Result }[], by: 'player' | 'claude'): { set: string[]; kept: string[] } {
    const r = this.data.rooms[roomId], out = { set: [] as string[], kept: [] as string[] };
    if (!r) return out;
    const theirs = (c: string) => by !== 'player' && !!r.commands?.some(k => k.cmd === tidy(c) && k.by === 'player');
    this.snapshot();
    for (const { cmd, ...patch } of list) { if (theirs(cmd)) out.kept.push(tidy(cmd)); else { setCommand(r, cmd, { ...patch, off: false }, by); out.set.push(tidy(cmd)); } }
    this.onChange();
    return out;
  }
  /**
   * A command taken off a room by the player: off the list, and no longer sent there. One done before an exit, or when
   * it refuses, is taken off that too; one that lists its wares isn't asked (app.ts sellsBy). seen: it has been tried
   * there, so it would list itself again. One Undo brings it all back.
   */
  removeCommand(roomId: string, cmd: string, seen: boolean): boolean {
    const r = this.data.rooms[roomId], key = tidy(cmd);
    if (!r) return false;
    this.snapshot();
    for (const k of ['prereq', 'fallback'] as const) {
      const all = r[k];
      if (!all) continue;
      for (const [ex, cmds] of Object.entries(all)) { const left = cmds.filter(c => tidy(c) !== key); if (left.length) all[ex] = left; else delete all[ex]; }
      if (!Object.keys(all).length) delete r[k];
    }
    setCommand(r, key, null, 'player');
    if (seen) setCommand(r, key, { off: true }, 'player');
    this.onChange();
    return true;
  }
  /** A command the player added, put in other words. */
  renameCommand(roomId: string, from: string, to: string): boolean {
    const r = this.data.rooms[roomId], key = tidy(to), k = r?.commands?.find(c => c.cmd === tidy(from));
    if (!r || !k || !key || key === k.cmd || r.commands!.some(c => c.cmd === key && !c.off)) return false;
    this.snapshot();
    r.commands = r.commands!.filter(c => c.cmd !== key).map(c => (c.cmd === tidy(from) ? { ...c, cmd: key } : c));
    this.onChange();
    return true;
  }
  /** The command that lists what a room sells of these kinds (null: off the record). The player's or Claude's can be undone. */
  setListing(roomId: string, ids: SaleId[], cmd: string | null, by: 'player' | 'claude' | 'seen' = 'player'): boolean {
    const r = this.data.rooms[roomId];
    if (!r) return false;
    if (by === 'player' || (by === 'claude' && cmd)) this.snapshot();
    if (!ids.map(id => setListing(r, id, cmd, by)).some(Boolean)) return false;
    this.onChange();
    return true;
  }
  /** How many a bulk buy asks for in a shop, by the player's word (null: worked out again). */
  setBulkBuy(roomId: string, n: number | null): boolean {
    const r = this.data.rooms[roomId], v = n === null ? undefined : Math.round(n);
    if (!r || r.bulkBuy === v || (v !== undefined && !(v >= 1 && v <= 99))) return false;
    this.snapshot();
    if (v === undefined) delete r.bulkBuy; else r.bulkBuy = v;
    this.onChange();
    return true;
  }
  /** Something the game showed about a room. Never over the player's word. Returns whether it was news. */
  learn(r: Room | null | undefined, id: FactId, v: boolean | string, why?: string, by: FactBy = 'game'): boolean {
    if (!r || !setFact(r, id, v, by, why)) return false;
    this.onChange();
    return true;
  }

  /** Whether the room grows herbs, by the player's word; null: as never searched. What was found there stays known. */
  setHerbSpot(roomId: string, spot: 'spot' | 'none' | null): boolean {
    const r = this.data.rooms[roomId];
    if (!r) return false;
    this.snapshot();
    if (spot) r.herbs = { ...r.herbs, spot, by: 'player' };
    else if (r.herbs?.found) { r.herbs.spot = 'spot'; delete r.herbs.by; }
    else delete r.herbs;
    this.onChange();
    return true;
  }
  /** A skill that no longer stands in the way here. */
  removeSkillGate(roomId: string, i: number): boolean {
    const r = this.data.rooms[roomId];
    if (!r?.skillGates?.[i]) return false;
    this.snapshot();
    r.skillGates.splice(i, 1); if (!r.skillGates.length) delete r.skillGates;
    this.onChange();
    return true;
  }
  /** Give a room's area back to Claude's care: the player's placing no longer holds it, nor out of areas. */
  areaToClaude(roomId: string): boolean {
    const r = this.data.rooms[roomId];
    if (!r || !(r.areaByPlayer || r.noArea)) return false;
    this.snapshot();
    delete r.areaByPlayer; delete r.noArea; this.stretchCache = null;
    this.onChange();
    return true;
  }
  /** Mark an exit the game doesn't list (hidden), or a command that takes him elsewhere by magic (portal), or not. */
  setExitMark(roomId: string, exit: string, mark: 'hidden' | 'portals', on: boolean): boolean {
    const r = this.data.rooms[roomId];
    if (!r || !(exit in r.exits) || !!r[mark]?.includes(exit) === on || (mark === 'portals' && isStdDir(normalizeDir(exit)))) return false;
    this.snapshot();
    r[mark] = on ? [...(r[mark] ?? []), exit] : r[mark]!.filter(x => x !== exit);
    if (!r[mark]!.length) delete r[mark];
    this.onChange();
    return true;
  }

  /** Which way an exit goes on the map, as the player says (null: as ScottMud works it out again). */
  setExitWay(roomId: string, exit: string, way: string | null): boolean {
    const r = this.data.rooms[roomId], mine = !!r?.wayByPlayer?.includes(exit);
    if (!r || !(exit in r.exits) || (way !== null && !isStdDir(way)) || (way === null ? !mine : mine && r.implied?.[exit] === way)) return false;
    this.snapshot();
    const { [exit]: _, ...rest } = r.implied ?? {}, others = (r.wayByPlayer ?? []).filter(x => x !== exit);
    r.implied = way ? { ...rest, [exit]: way } : rest;
    r.wayByPlayer = way ? [...others, exit] : others;
    if (!Object.keys(r.implied).length) delete r.implied;
    if (!r.wayByPlayer.length) delete r.wayByPlayer;
    this.onChange();
    return true;
  }

  /**
   * Which way an exit goes on the map ("north"… "up", "down"): as set or learnt, its own when it's a compass way, the
   * direction in its words ("climb up"), where the room it leads to lies, else a free way given to it (autoWay).
   * Null: a ship, a portal, or no way left.
   */
  exitWay(r: Room, exit: string): string | null { return this.knownWay(r, exit) ?? this.autoWay(r, exit); }

  /**
   * The way given to an exit nothing tells the direction of ("cabin", never entered): the first compass way, east first,
   * that no exit of the room goes and nothing on the map lies, each such exit its own, in the room's order. The room
   * found through it is put that way (roomSeen), so it keeps the direction. Worked out afresh, never stored.
   */
  autoWay(r: Room, exit: string): string | null {
    const special = (e: string) => !r.transit?.[e] && !r.portals?.includes(e) && !this.knownWay(r, e);
    if (!(exit in r.exits) || !special(exit)) return null;
    // (asked at every drawing: kept until the map changes)
    if (this.autoKept.rev !== this.rev) this.autoKept = { rev: this.rev, ways: new Map() };
    const key = `${r.id}|${exit}|${Object.values(r.exits).filter(Boolean).length}`, kept = this.autoKept.ways.get(key);
    if (kept !== undefined) return kept;
    const names = Object.keys(r.exits), taken = new Set(names.map(e => this.knownWay(r, e)).filter(Boolean));
    // (what lies round it, in one look through the map)
    const near = new Set<string>(), note = (x: number, y: number) => { if (Math.abs(x - r.x) <= 1 && Math.abs(y - r.y) <= 1) near.add(`${x - r.x},${y - r.y}`); };
    for (const id in this.data.rooms) { const o = this.data.rooms[id]; if (o.zone === r.zone && o.z === r.z) note(o.x, o.y); }
    for (const o of Object.values(this.data.zones ?? {})) if (o.kind === 'interior' && o.parent === r.zone && o.at?.z === r.z) note(o.at.x, o.at.y);
    const free = AUTO_WAYS.filter(d => !taken.has(d)), open = free.filter(d => { const v = dirVector(d)!; return !near.has(`${v[0]},${v[1]}`); });
    const ways = [...open, ...free.filter(d => !open.includes(d))];
    const way = ways[names.filter(special).indexOf(exit)] ?? null;
    this.autoKept.ways.set(key, way);
    return way;
  }
  /**
   * The exit of `to` that leads back to `from`, reached by `by`, where the map hasn't got it and its name tells: the
   * opposite of the way in (clockwise, widdershins), the one named for that room ("cabin" for The captain's cabin,
   * left by "deck"), or the only "out". Null: none, or more than one it could be.
   */
  private namedBack(from: Room, by: string, to: Room): string | null {
    if (from.zone !== to.zone || from.id === to.id || from.transit?.[by] || from.portals?.includes(by) || Object.values(to.exits).includes(from.id)) return null;
    const open = Object.keys(to.exits).filter(e => !to.exits[e] && !isStdDir(normalizeDir(e)) && !to.transit?.[e] && !to.portals?.includes(e));
    const opp = opposite(by);
    if (opp && open.includes(opp)) return opp;
    const name = new Set(`${from.name} ${from.short ?? ''}`.toLowerCase().match(/[a-z]{4,}/g) ?? []);
    const named = open.filter(e => (e.match(/[a-z]{4,}/g) ?? []).some(w => name.has(w) && !/^(?:enter|climb|open|push|pull|into|through|inside|crawl)$/.test(w)));
    if (named.length) return named.length === 1 ? named[0] : null;
    const outs = Object.keys(to.exits).filter(e => isExitCmd(e));
    return !isStdDir(normalizeDir(by)) && outs.length === 1 && open.includes(outs[0]) ? outs[0] : null;
  }

  private autoKept: { rev: number; ways: Map<string, string | null> } = { rev: -1, ways: new Map() };

  /** Which way an exit goes on the map where something tells: null when nothing does. */
  private knownWay(r: Room, exit: string): string | null {
    const own = r.implied?.[exit] ?? normalizeDir(exit);
    if (isStdDir(own)) return own;
    if (r.transit?.[exit] || r.portals?.includes(exit)) return null;
    const name = (v: readonly number[] | null) => (v && Object.keys(DIRS).find(d => DIRS[d].v.every((n, i) => n === (v[i] ?? 0)))) || null;
    if (this.outIsUp(r, exit)) return 'up';
    if (this.outIsDown(r, exit)) return 'down';
    const said = name(this.outDirection(r, exit) ?? placeVector(exit));
    if (said) return said;
    const t = r.exits[exit] ? this.data.rooms[r.exits[exit]!] : undefined, z = this.zone(t?.zone);
    const at = !t ? null : t.zone === r.zone ? t : z?.kind === 'interior' && z.parent === r.zone ? this.subTile(z.id) : null;
    return at ? name([Math.sign(at.x - r.x), Math.sign(at.y - r.y), Math.sign(at.z - r.z)]) : null;
  }

  /** Save the short description "glance" showed for a room. */
  setShort(roomId: string, short: string): boolean {
    const r = this.data.rooms[roomId];
    if (!r) return false;
    this.snapshot();
    r.short = short;
    this.onChange();
    return true;
  }

  /** A room's write-up saved (described, or marked as having nothing): its area may be all done now. */
  onExplored?: (r: Room) => void;
  setSummary(roomId: string, summary: string): boolean {
    const r = this.data.rooms[roomId];
    if (!r) return false;
    this.snapshot();
    r.summary = summary;
    r.explored = this.exploredNow(r, 'described', 'claude');
    this.onChange();
    this.onExplored?.(r);
    return true;
  }

  private exploredNow(r: Room, status: Explored['status'], by: Explored['by']): Explored {
    return { status, by, at: new Date().toISOString(), name: r.name, exits: Object.keys(r.exits), desc: r.desc };
  }

  /**
   * Rooms to describe again (written up without anything in them examined): no longer described, so
   * exploring goes back to them. The old write-up is kept aside (previousSummary), not lost.
   */
  undescribe(roomIds: string[]): number {
    const rooms = roomIds.map(id => this.data.rooms[id]).filter((r): r is Room => !!r && (!!r.explored || !!r.summary));
    if (!rooms.length) return 0;
    this.snapshot();
    for (const r of rooms) { if (r.summary) r.previousSummary = r.summary; delete r.summary; delete r.explored; }
    this.onChange();
    return rooms.length;
  }

  /** A skill stood in the way here (kept once per skill and command). */
  addSkillGate(roomId: string, g: { skill: string; rev: number; text: string; cmd?: string }) {
    const r = this.data.rooms[roomId];
    if (!r) return;
    const list = (r.skillGates ??= []);
    const had = list.find(x => x.skill === g.skill && (x.cmd ?? '') === (g.cmd ?? ''));
    if (had) { had.rev = g.rev; had.text = g.text; had.at = new Date().toISOString(); }
    else list.push({ ...g, at: new Date().toISOString() });
    if (list.length > 12) list.shift();
    this.onChange();
  }

  /** Player marks a room: described / nothing to find / clear (null). */
  markExplored(roomId: string, status: Explored['status'] | null): boolean {
    const r = this.data.rooms[roomId];
    if (!r) return false;
    this.snapshot();
    if (status) r.explored = this.exploredNow(r, status, 'player'); else delete r.explored;
    this.onChange();
    if (status) this.onExplored?.(r);
    return true;
  }

  /** Walking path from the current room to every reachable room. */
  distances(): Map<string, string[]> {
    const m = new Map(this.nearest(() => true, Infinity).map(n => [n.room.id, n.path]));
    if (this.data.currentId) m.set(this.data.currentId, []);
    return m;
  }

  /** Nearest rooms (by walking distance) that match `want`, with the path to each. */
  nearest(want: (r: Room) => boolean, limit = 10, safe = false): { room: Room; path: string[] }[] {
    const start = this.data.currentId;
    const rooms = this.data.rooms;
    if (!start || !rooms[start]) return [];
    const out: { room: Room; path: string[] }[] = [];
    const prev = new Map<string, { from: string; via: string } | null>([[start, null]]);
    const q = [start];
    while (q.length && out.length < limit) {
      const id = q.shift()!;
      const r = rooms[id];
      if (id !== start && want(r)) {
        const path: string[] = [];
        let n = id;
        while (prev.get(n)) { const p = prev.get(n)!; path.unshift(p.via); n = p.from; }
        out.push({ room: r, path });
      }
      for (const [ex, to] of Object.entries(r.exits)) {
        if (!to || prev.has(to) || !rooms[to] || r.blocked?.[ex] || r.transit?.[ex] || (safe && yes(rooms[to], 'dangerous'))) continue;
        prev.set(to, { from: id, via: ex });
        q.push(to);
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- editing & undo

  /** Set in a replay (REPLAY.md): the map isn't kept from one, so nothing is held for undoing. */
  noUndo = false;
  /**
   * Undo keeps what each change altered, not the whole map: the map as it was at the last snapshot, room by room as
   * JSON (`undoBase`, the rest of the map in `undoRest`), and for each snapshot before it the rooms that differed and
   * what they were. A copy of the whole map per step (12 MB, twice that in memory, 50 kept) held 1.2 GB and took a
   * stringify of the lot on every step it walked (profiled live, 2026-12-23).
   */
  private undoBase: Map<string, string> | null = null;
  private undoRest = '';
  /** Going back a snapshot: the rooms to set (null: one that wasn't there) and the rest of the map then. */
  private undoBack: { rooms: Map<string, string | null>; rest: string }[] = [];
  /** How many snapshots can be gone back to (the last one, in undoBase, and those in undoBack). */
  private get undoDepth() { return this.undoBase ? this.undoBack.length + 1 : 0; }
  private restJson(): string { const { rooms: _r, ...rest } = this.data; return JSON.stringify(rest); }
  /** The rooms that differ from undoBase now, with what they were there (null: added since). */
  private undoDiff(now: Map<string, string>): Map<string, string | null> {
    const base = this.undoBase!, out = new Map<string, string | null>();
    for (const [id, j] of now) { const b = base.get(id); if (b !== j) out.set(id, b ?? null); }
    for (const [id, j] of base) if (!now.has(id)) out.set(id, j);
    return out;
  }
  private roomsJson(): Map<string, string> { const m = new Map<string, string>(); for (const [id, r] of Object.entries(this.data.rooms)) m.set(id, JSON.stringify(r)); return m; }
  private snapshot() {
    if (this.noUndo) return;
    const now = this.roomsJson(), rest = this.restJson();
    if (this.undoBase) {
      const rooms = this.undoDiff(now);
      this.undoBack.push({ rooms, rest: this.undoRest });
      if (this.undoBack.length > 49) this.undoBack.shift();
    }
    this.undoBase = now; this.undoRest = rest;
  }
  /** Back to the snapshot before the last one, in undo's own record only (the map isn't touched). */
  private undoDrop() {
    const back = this.undoBack.pop();
    if (!back) { this.undoBase = null; this.undoRest = ''; return; }
    for (const [id, j] of back.rooms) { if (j === null) this.undoBase!.delete(id); else this.undoBase!.set(id, j); }
    this.undoRest = back.rest;
  }

  /** Revert the last change to the map. Returns false when there is nothing to undo. */
  undo(): boolean {
    if (!this.undoBase) return false;
    const changed = this.undoDiff(this.roomsJson());
    const rooms = this.data.rooms;
    for (const [id, j] of changed) { if (j === null) delete rooms[id]; else rooms[id] = JSON.parse(j) as Room; }
    this.data = { ...(JSON.parse(this.undoRest) as Omit<MapData, 'rooms'>), rooms } as MapData;
    this.undoDrop();
    this.ensureZones();
    this.lastRefused = null;
    this.onChange();
    return true;
  }

  /** Merge room `fromId` into `intoId` (fixes duplicates), redirecting all links. */
  merge(fromId: string, intoId: string): boolean {
    const a = this.data.rooms[fromId], b = this.data.rooms[intoId];
    if (!a || !b || a === b) return false;
    this.snapshot();
    for (const r of Object.values(this.data.rooms)) for (const [k, v] of Object.entries(r.exits)) if (v === fromId) r.exits[k] = intoId;
    for (const [k, v] of Object.entries(a.exits)) if (!b.exits[k]) b.exits[k] = v === intoId ? null : v;
    if (a.blocked) b.blocked = { ...a.blocked, ...(b.blocked ?? {}) };
    if (a.short && !b.short) b.short = a.short;
    if (a.areaId && !b.areaId && this.area(a.areaId)?.zone === b.zone) b.areaId = a.areaId;
    mergeFacts(a, b);
    mergeListings(a, b);
    if (a.bulkBuy && !b.bulkBuy) b.bulkBuy = a.bulkBuy;
    mergeCommands(a, b);
    if (a.herbs && (!b.herbs || (b.herbs.spot === 'none' && a.herbs.spot === 'spot'))) b.herbs = a.herbs;
    if (a.hidden) b.hidden = [...new Set([...(b.hidden ?? []), ...a.hidden])];
    for (const [e, w] of Object.entries(a.implied ?? {})) if (!b.implied?.[e]) { (b.implied ??= {})[e] = w; if (a.wayByPlayer?.includes(e)) b.wayByPlayer = [...(b.wayByPlayer ?? []), e]; }
    if (a.probed) b.probed = [...new Set([...(b.probed ?? []), ...a.probed])].filter(d => !(d in b.exits));
    if (a.notes) b.notes = b.notes ? `${b.notes}\n${a.notes}` : a.notes;
    if (a.findings?.length) { const have = new Set((b.findings ?? []).map(f => f.item.toLowerCase())); b.findings = [...(b.findings ?? []), ...a.findings.filter(f => !have.has(f.item.toLowerCase()))]; }
    if (a.summary && !b.summary) { b.summary = a.summary; if (a.explored && !b.explored) b.explored = a.explored; }
    b.visits += a.visits;
    delete this.data.rooms[fromId];
    if (this.data.currentId === fromId) this.data.currentId = intoId;
    this.onChange();
    return true;
  }

  /** Point exit `dir` of room `fromId` at `toId` (null = unexplored). */
  /** A portal by hand: a command in one room that takes Scar to another, kept as that room's exit (and as a hidden one, since the game never lists it). */
  addPortal(fromId: string, cmd: string, toId: string): boolean {
    const r = this.data.rooms[fromId];
    if (!r || !this.data.rooms[toId]) return false;
    this.snapshot();
    const e = cmd.trim().toLowerCase();
    r.exits[e] = toId;
    r.hidden = [...new Set([...(r.hidden ?? []), e])];
    r.portals = [...new Set([...(r.portals ?? []), e])];
    if (r.removed) { r.removed = r.removed.filter(x => x !== e); if (!r.removed.length) delete r.removed; }
    this.onChange();
    return true;
  }

  link(fromId: string, dir: string, toId: string | null): boolean {
    const r = this.data.rooms[fromId];
    if (!r || (toId && !this.data.rooms[toId])) return false;
    this.snapshot();
    r.exits[normalizeDir(dir)] = toId;
    if (r.removed) { r.removed = r.removed.filter(x => x !== normalizeDir(dir)); if (!r.removed.length) delete r.removed; } // linked again by hand
    this.onChange();
    return true;
  }

  /**
   * Remove exit `dir` of room `fromId` altogether (a false exit, or a link that goes nowhere real), and
   * the way back from the room it led to, if that exit points straight back. One Undo restores both.
   */
  removeExit(fromId: string, dir: string): { back?: { roomId: string; dir: string } } | null {
    const r = this.data.rooms[fromId];
    const d = normalizeDir(dir);
    if (!r || !(d in r.exits)) return null;
    this.snapshot();
    const to = r.exits[d];
    delete r.exits[d];
    r.removed = [...new Set([...(r.removed ?? []), d])]; // the game may keep listing it: don't bring it back
    if (r.hidden?.includes(d)) { r.hidden = r.hidden.filter(x => x !== d); if (!r.hidden.length) delete r.hidden; }
    if (r.blocked?.[d]) { delete r.blocked[d]; if (!Object.keys(r.blocked).length) delete r.blocked; }
    if (r.transit?.[d]) delete r.transit[d];
    if (r.implied?.[d]) { delete r.implied[d]; if (!Object.keys(r.implied).length) delete r.implied; }
    if (r.wayByPlayer?.includes(d)) { r.wayByPlayer = r.wayByPlayer.filter(x => x !== d); if (!r.wayByPlayer.length) delete r.wayByPlayer; }
    let back: { roomId: string; dir: string } | undefined;
    const t = to && to !== fromId ? this.data.rooms[to] : undefined;
    if (t) {
      const opp = opposite(d);
      const bd = opp && t.exits[opp] === fromId ? opp : Object.keys(t.exits).filter(k => t.exits[k] === fromId).length === 1 ? Object.keys(t.exits).find(k => t.exits[k] === fromId) : undefined;
      if (bd) { delete t.exits[bd]; t.removed = [...new Set([...(t.removed ?? []), bd])]; if (t.hidden?.includes(bd)) { t.hidden = t.hidden.filter(x => x !== bd); if (!t.hidden.length) delete t.hidden; } if (t.blocked?.[bd]) { delete t.blocked[bd]; if (!Object.keys(t.blocked).length) delete t.blocked; } back = { roomId: t.id, dir: bd }; }
    }
    this.onChange();
    return { back };
  }

  unblock(fromId: string, dir: string): boolean {
    const r = this.data.rooms[fromId];
    const d = normalizeDir(dir);
    if (!r?.blocked?.[d]) return false;
    this.snapshot();
    delete r.blocked[d];
    if (!Object.keys(r.blocked).length) delete r.blocked;
    this.onChange();
    return true;
  }

  deleteRoom(id: string) { this.deleteRooms([id]); }

  /** Delete several rooms at once (one Undo brings them all back). */
  deleteRooms(ids: string[]) {
    const gone = new Set(ids.filter(id => this.data.rooms[id]));
    if (!gone.size) return;
    this.snapshot();
    for (const id of gone) delete this.data.rooms[id];
    for (const r of Object.values(this.data.rooms)) for (const [k, v] of Object.entries(r.exits)) if (v && gone.has(v)) r.exits[k] = null;
    if (this.data.currentId && gone.has(this.data.currentId)) this.data.currentId = null;
    this.onChange();
  }

  /** Put you back where the game last said you are (by GMCP room id). Returns that room, or null if it isn't on the map. */
  locate(): Room | null {
    const r = this.lastGmcpId ? this.data.rooms[this.lastGmcpId] : undefined;
    if (!r) return null;
    if (this.data.currentId !== r.id) this.setCurrent(r.id);
    return r;
  }

  setCurrent(id: string) { if (this.data.rooms[id]) { this.snapshot(); this.data.currentId = id; this.lastRefused = null; this.onChange(); } }
  clear() { this.snapshot(); this.data = emptyMap(); this.lastRefused = null; this.onChange(); }

  // ---------------------------------------------------------------- routes across zones

  /**
   * The way to a room anywhere: walking legs inside a zone, and transit legs between zones (board a
   * ship, disembark where it calls). Null when no known route joins them.
   */
  route(targetId: string, safe = false): Leg[] | null {
    if (safe && yes(this.data.rooms[targetId], 'dangerous')) return null;
    // on foot if at all possible, even through an exit that turned Scar away once (gates open again,
    // guards change): a ship only when nothing on foot gets there
    return this.routeBfs(targetId, true, safe, false) ?? this.routeBfs(targetId, false, safe, false)
      ?? this.routeBfs(targetId, true, safe) ?? this.routeBfs(targetId, false, safe);
  }

  private routeBfs(targetId: string, avoidBlocked: boolean, safe = false, ships = true): Leg[] | null {
    const rooms = this.data.rooms;
    const start = this.data.currentId;
    if (!start || !rooms[targetId] || !rooms[start]) return null;
    if (start === targetId) return [];
    // Cheapest first, where a sea crossing costs more than any walk: going on foot (portals included)
    // always wins over taking a ship, and among ship routes the one with fewest crossings.
    const prev = new Map<string, { from: string; via: string; transit: boolean }>();
    const cost = new Map<string, number>([[start, 0]]);
    const done = new Set<string>();
    const heap: [number, string][] = [[0, start]];
    const push = (c: number, id: string) => {
      heap.push([c, id]);
      for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = (): [number, string] => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; }
      }
      return top;
    };
    while (heap.length) {
      const [c, id] = pop();
      if (done.has(id)) continue;
      done.add(id);
      if (id === targetId) {
        const to = id;
        {
          const steps: { from: string; via: string; to: string; transit: boolean }[] = [];
          for (let n = to; n !== start;) { const p = prev.get(n)!; steps.unshift({ from: p.from, via: p.via, to: n, transit: p.transit }); n = p.from; }
          const legs: Leg[] = [];
          for (const s of steps) {
            const last = legs[legs.length - 1];
            if (s.transit) legs.push({ kind: 'transit', from: s.from, cmd: s.via, to: s.to, zone: rooms[s.to].zone ?? '' });
            else if (last?.kind === 'walk') { last.path.push(s.via); last.to = s.to; }
            else legs.push({ kind: 'walk', path: [s.via], to: s.to });
          }
          return legs;
        }
      }
      const r = rooms[id];
      const edges: [string, string, boolean][] = [];
      for (const [ex, to] of Object.entries(r.exits)) if (to && !r.transit?.[ex] && !(avoidBlocked && r.blocked?.[ex])) edges.push([ex, to, false]);
      if (ships) for (const [ex, tr] of Object.entries(r.transit ?? {})) for (const to of tr.dests) edges.push([ex, to, true]);
      for (const [ex, to, transit] of edges) {
        if (done.has(to) || !rooms[to] || (safe && yes(rooms[to], 'dangerous'))) continue;
        // boarding is the crossing; getting off the ship again is part of it
        const nc = c + (transit ? (this.zone(r.zone)?.kind === 'ship' ? 1 : SEA_CROSSING) : 1);
        if (nc >= (cost.get(to) ?? Infinity)) continue;
        cost.set(to, nc);
        prev.set(to, { from: id, via: ex, transit });
        push(nc, to);
      }
    }
    return null;
  }

  /** The game's lines that came just before a transit exit last worked for that destination (to know when to try). */
  arrivalLines(roomId: string, exit: string, dest: string): string[] { return this.data.rooms[roomId]?.transit?.[exit]?.arrivals?.[dest] ?? []; }
  /** Forget outstanding commands (e.g. on disconnect). */
  clearPendingMoves() {
    this.pending = []; this.lead.reset(); this.lastRefused = null; this.promptsWork = false;
    if (this.headTimer) clearTimeout(this.headTimer);
    this.headTimer = null;
  }
}

/** The ten compass directions, in the order exit probing tries them. */
export const STD_DIRS = Object.keys(DIRS);

/** The room's title for display: its glance short description if known, else its name. */
export function roomTitle(r: Room): string { return r.short || r.name; }

/** Same name and description: the same room even if its exit list changed. */
function sameLooking(r: Room, seen: SeenRoom): boolean {
  return r.name.toLowerCase() === seen.name.toLowerCase() && !!seen.desc && r.desc === seen.desc;
}

const coord = (r: Room, axis: number) => (axis === 0 ? r.x : axis === 1 ? r.y : r.z);
function setCoord(r: Room, axis: number, v: number) { if (axis === 0) r.x = v; else if (axis === 1) r.y = v; else r.z = v; }

function nearestFree(p: [number, number, number], taken: (p: [number, number, number]) => boolean): [number, number, number] {
  for (let r = 1; r < 60; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const t: [number, number, number] = [p[0] + dx, p[1] + dy, p[2]];
        if (!taken(t)) return t;
      }
  return [p[0], p[1], p[2]];
}

type P3 = [number, number, number];
type Adj = Map<string, { id: string; v: P3 | null }[]>;
const pkey = (p: P3) => p.join(',');

/** How bad one link looks: 0 = neighbouring square in the right direction. */
function linkCost(a: P3, b: P3, v: P3 | null): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
  if (!v) return dz !== 0 ? 3 : len - 1; // "enter", "climb"...: just keep them close
  const ok = Math.sign(dx) === v[0] && Math.sign(dy) === v[1] && Math.sign(dz) === v[2];
  if (!ok) return 12 + len;
  if (v[2]) return Math.abs(dx) + Math.abs(dy) + len - 1;              // up/down should stay in place
  const skew = v[0] && v[1] ? Math.abs(Math.abs(dx) - Math.abs(dy)) : 0; // diagonals should be 45°
  return (len - 1) + skew * 1.5;
}

/** How many links point the wrong way (a road drawn going south for "north"): the worst thing a layout can do. */
function wrongWay(pos: Map<string, P3>, adj: Adj): number {
  let n = 0;
  for (const [id, a] of pos) for (const l of adj.get(id) ?? []) {
    const b = pos.get(l.id);
    if (b && l.v && (Math.sign(b[0] - a[0]) !== l.v[0] || Math.sign(b[1] - a[1]) !== l.v[1] || Math.sign(b[2] - a[2]) !== l.v[2])) n++;
  }
  return n;
}

function layoutCost(pos: Map<string, P3>, adj: Adj): number {
  let c = 0;
  for (const [id, p] of pos) for (const n of adj.get(id) ?? []) { const q = pos.get(n.id); if (q) c += linkCost(p, q, n.v); }
  return c;
}

/** Breadth-first placement from `start`, opening a row/column whenever a square is taken. */
function layoutFrom(start: string, adj: Adj, zOf: (id: string) => number, fixed: Map<string, P3> = new Map(), startAt?: P3): Map<string, P3> {
  // rooms already placed (locked blocks) don't move; the rest is laid out from `start` around them.
  // Every room stays on its own level (zOf): only x and y are worked out.
  const pos = new Map<string, P3>([...fixed].map(([id, p]) => [id, [p[0], p[1], zOf(id)] as P3]));
  if (!pos.has(start)) pos.set(start, [startAt?.[0] ?? 0, startAt?.[1] ?? 0, zOf(start)]);
  let occ = new Set([...pos.values()].map(pkey));
  const order = (v: P3 | null) => (v ? (v[2] ? 1 : Math.abs(v[0]) + Math.abs(v[1]) === 1 ? 0 : 0.5) : 2);
  const q = [start, ...[...fixed.keys()].filter(id => id !== start)];
  while (q.length) {
    const u = q.shift()!;
    const ns = [...(adj.get(u) ?? [])].sort((a, b) => order(a.v) - order(b.v));
    for (const n of ns) {
      if (pos.has(n.id)) continue;
      let pu = pos.get(u)!;
      let t: P3;
      const nz = zOf(n.id);
      if (n.v) {
        t = [pu[0] + n.v[0], pu[1] + n.v[1], nz];
        if (occ.has(pkey(t)) && (n.v[0] || n.v[1])) {
          let bestAxis: { moved: string[]; axis: number; cost: number } | null = null;
          for (const axis of [0, 1]) {
            if (!n.v[axis]) continue;
            const dir = Math.sign(n.v[axis]);
            const moved = [...pos].filter(([id, p]) => !fixed.has(id) && (dir > 0 ? p[axis] > pu[axis] : p[axis] < pu[axis])).map(([id]) => id);
            const ms = new Set(moved);
            let cost = 0;
            for (const id of pos.keys()) for (const m of adj.get(id) ?? []) if (pos.has(m.id) && ms.has(id) !== ms.has(m.id)) cost++;
            if (!bestAxis || cost < bestAxis.cost) bestAxis = { moved, axis, cost };
          }
          const dir = Math.sign(n.v[bestAxis!.axis]);
          for (const id of bestAxis!.moved) pos.get(id)![bestAxis!.axis] += dir;
          if (fixed.size) {
            // a shifted room that landed on a locked one: the nearest free square instead
            const lockedAt = new Set([...fixed.keys()].map(id => pkey(pos.get(id)!)));
            for (const id of bestAxis!.moved) {
              const p = pos.get(id)!;
              if (!lockedAt.has(pkey(p))) continue;
              const all = new Set([...pos].filter(([o]) => o !== id).map(([, x]) => pkey(x)));
              pos.set(id, nearestFree(p, x => all.has(pkey(x))));
            }
          }
          occ = new Set([...pos.values()].map(pkey));
          pu = pos.get(u)!;
          t = [pu[0] + n.v[0], pu[1] + n.v[1], nz];
        }
        if (occ.has(pkey(t))) t = nearestFree(t, p => occ.has(pkey(p)));
      } else {
        // "enter", "climb"...: next to it, or right over/under it when it's on another level
        const above: P3 = [pu[0], pu[1], nz];
        t = nz !== pu[2] && !occ.has(pkey(above)) ? above : nearestFree(above, p => occ.has(pkey(p)));
      }
      pos.set(n.id, t);
      occ.add(pkey(t));
      q.push(n.id);
    }
  }
  return pos;
}

/** Greedy clean-up: move single rooms to free squares where their links look better. */
function improve(pos: Map<string, P3>, adj: Adj, rounds: number, fixed: Set<string> = new Set(), blocked: Set<string> = new Set()) {
  const occ = new Map([...pos].map(([id, p]) => [pkey(p), id]));
  const roomCost = (id: string, p: P3) => {
    let c = 0;
    for (const n of adj.get(id) ?? []) { const q = pos.get(n.id); if (q) c += linkCost(p, q, n.v); }
    return c;
  };
  for (let round = 0; round < rounds; round++) {
    let moved = 0;
    for (const [id, p] of pos) {
      if (fixed.has(id)) continue;
      const now = roomCost(id, p);
      if (now === 0) continue;
      // candidate squares: where each neighbour says this room should be, and around those
      const cands: P3[] = [];
      for (const n of adj.get(id) ?? []) {
        const q = pos.get(n.id);
        if (!q) continue;
        const ideal: P3 = n.v ? [q[0] - n.v[0], q[1] - n.v[1], q[2] - n.v[2]] : [q[0], q[1], q[2]];
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) cands.push([ideal[0] + dx, ideal[1] + dy, p[2]]);
      }
      let best: P3 | null = null, bestCost = now - 0.01;
      for (const c of cands) {
        if (occ.has(pkey(c)) || blocked.has(pkey(c))) continue;
        const cc = roomCost(id, c);
        if (cc < bestCost) { bestCost = cc; best = c; }
      }
      if (best) { occ.delete(pkey(p)); pos.set(id, best); occ.set(pkey(best), id); moved++; }
    }
    if (!moved) break;
  }
}

/**
 * Rule 1 of arrange, enforced last: every arranged room and tile gets a square of its own, off `blocked` (what
 * else is on the map). The anchor goes first, then outward by links, so rooms near it keep their places; a room
 * whose square is taken goes to the free square where its links look best, a locked block (rule 2) to the
 * nearest offset where all of it fits. Nothing changes level (rule 3).
 */
function settle(pos: Map<string, P3>, adj: Adj, blocked: Set<string>, anchorId: string, lockOf: (id: string) => string | undefined) {
  const order: string[] = [];
  { const seen = new Set([anchorId]); const q = [anchorId]; while (q.length) { const id = q.shift()!; order.push(id); for (const n of adj.get(id) ?? []) if (pos.has(n.id) && !seen.has(n.id)) { seen.add(n.id); q.push(n.id); } } for (const id of pos.keys()) if (!seen.has(id)) order.push(id); }
  const taken = new Set(blocked);
  const placed = new Map<string, P3>();
  const cost = (id: string, p: P3) => { let c = 0; for (const n of adj.get(id) ?? []) { const q = placed.get(n.id); if (q) c += linkCost(p, q, n.v); } return c; };
  const put = (id: string, p: P3) => { placed.set(id, p); taken.add(pkey(p)); };
  const blocks = new Map<string, string[]>();
  for (const id of pos.keys()) { const l = lockOf(id); if (l) { if (!blocks.has(l)) blocks.set(l, []); blocks.get(l)!.push(id); } }
  for (const id of order) {
    if (placed.has(id)) continue;
    const l = lockOf(id), block = l ? blocks.get(l)! : null;
    if (block && block.length > 1) {
      const fits = (dx: number, dy: number) => block.every(b => { const p = pos.get(b)!; return !taken.has(pkey([p[0] + dx, p[1] + dy, p[2]])); });
      let off: [number, number] = [0, 0];
      search: for (let r = 0; r < 200; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (fits(dx, dy)) { off = [dx, dy]; break search; }
      }
      for (const b of block) { const p = pos.get(b)!; put(b, [p[0] + off[0], p[1] + off[1], p[2]]); }
      continue;
    }
    const p = pos.get(id)!;
    if (!taken.has(pkey(p))) { put(id, p); continue; }
    // where its placed neighbours want it, and the squares around those
    let best: P3 | null = null, bestCost = Infinity;
    for (const n of adj.get(id) ?? []) {
      const q = placed.get(n.id); if (!q) continue;
      const ideal: P3 = n.v ? [q[0] - n.v[0], q[1] - n.v[1], p[2]] : [q[0], q[1], p[2]];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const c: P3 = [ideal[0] + dx, ideal[1] + dy, p[2]];
        if (taken.has(pkey(c))) continue;
        const cc = cost(id, c) + Math.max(Math.abs(c[0] - p[0]), Math.abs(c[1] - p[1])) * 0.01;
        if (cc < bestCost) { bestCost = cc; best = c; }
      }
    }
    put(id, best ?? nearestFree(p, x => taken.has(pkey(x))));
  }
  for (const [id, p] of placed) pos.set(id, p);
}

/**
 * One-dimensional compaction along `axis` (1: north-south, 0: east-west): slide rooms along their own column (or
 * row) to close every gap nothing holds open, the way a road stretched over rows used elsewhere on the map is
 * pulled together. Kept, so no rule of arrange is broken:
 *  - each column's order on each level, everything else on the map included (`others`, which never move): nothing
 *    can pass or land on anything else (rule 1);
 *  - rooms that share a row through an east-west (or up/down) link stay level with each other, and a locked block
 *    moves whole (rule 2); levels are untouched (rule 3);
 *  - a link that points the right way still does, at least one square (rule 4); the anchor doesn't move (rule 7).
 * Each stretched link in turn is shortened by sliding one of its ends toward the other, pushing along whatever has
 * to move with it (the rooms beyond it in its column, what's linked to it that way); the move is kept only if the
 * links it touches get shorter or straighter overall (linkCost), so a gap closes where that helps the map and
 * stays where closing it would stretch something else.
 */
export function compact(pos: Map<string, P3>, adj: Adj, axis: 0 | 1, anchorId: string, others: P3[], lockOf: (id: string) => string | undefined) {
  const other = 1 - axis;
  type Item = { id: string; p: P3; fixed: boolean };
  const items: Item[] = [...pos].map(([id, p]) => ({ id, p, fixed: id === anchorId }));
  others.forEach((p, i) => items.push({ id: `\u0000o${i}`, p, fixed: true }));
  // groups that move together: rooms level with each other through a link that doesn't go this way, locked blocks
  const parent = new Map(items.map(it => [it.id, it.id]));
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const byLock = new Map<string, string>();
  for (const [id, p] of pos) {
    const l = lockOf(id); if (l) { if (byLock.has(l)) union(id, byLock.get(l)!); else byLock.set(l, id); }
    for (const n of adj.get(id) ?? []) { const q = pos.get(n.id); if (q && n.v && n.v[axis] === 0 && q[axis] === p[axis]) union(id, n.id); }
  }
  const cur = new Map<string, number>(); // a group's value: its members' coordinates are cur + their offset
  const off = new Map<string, number>();
  const fixed = new Set<string>();
  for (const it of items) { const g = find(it.id); if (!cur.has(g)) cur.set(g, it.p[axis]); off.set(it.id, it.p[axis] - cur.get(g)!); if (it.fixed) fixed.add(g); }
  // constraints: coord(b) >= coord(a) + 1, as group edges  g(a) -> g(b) with weight off(a) + 1 - off(b)
  const edges: { a: string; b: string; w: number }[] = [];
  const need = (a: string, b: string) => { const ga = find(a), gb = find(b); if (ga !== gb) edges.push({ a: ga, b: gb, w: off.get(a)! + 1 - off.get(b)! }); };
  const cols = new Map<string, Item[]>();
  for (const it of items) { const k = `${it.p[other]},${it.p[2]}`; if (!cols.has(k)) cols.set(k, []); cols.get(k)!.push(it); }
  for (const col of cols.values()) { col.sort((a, b) => a.p[axis] - b.p[axis]); for (let i = 1; i < col.length; i++) if (col[i].p[axis] > col[i - 1].p[axis]) need(col[i - 1].id, col[i].id); }
  for (const [id, p] of pos) for (const n of adj.get(id) ?? []) {
    const q = pos.get(n.id); if (!q || !n.v || n.v[axis] <= 0) continue;
    if (q[axis] > p[axis]) need(id, n.id); // (a link already pointing the wrong way is left as it is)
  }
  const incoming = new Map<string, { a: string; w: number }[]>(), outgoing = new Map<string, { b: string; w: number }[]>();
  for (const e of edges) {
    if (!incoming.has(e.b)) incoming.set(e.b, []); incoming.get(e.b)!.push({ a: e.a, w: e.w });
    if (!outgoing.has(e.a)) outgoing.set(e.a, []); outgoing.get(e.a)!.push({ b: e.b, w: e.w });
  }
  // the links, as pairs of items, for judging a move
  const byId = new Map(items.map(it => [it.id, it]));
  const links: { a: string; b: string; v: P3 | null }[] = [];
  for (const id of pos.keys()) for (const n of adj.get(id) ?? []) if (pos.has(n.id)) links.push({ a: id, b: n.id, v: n.v });
  const members = new Map<string, string[]>(); for (const it of items) { const g = find(it.id); if (!members.has(g)) members.set(g, []); members.get(g)!.push(it.id); }
  const linksOf = new Map<string, number[]>();
  links.forEach((l, k) => { for (const id of [l.a, l.b]) { const g = find(id); if (!linksOf.has(g)) linksOf.set(g, []); linksOf.get(g)!.push(k); } });
  const at = (id: string, moved?: Map<string, number>): P3 => {
    const it = byId.get(id)!, g = find(id), p = [...it.p] as P3;
    p[axis] = (moved?.get(g) ?? cur.get(g)!) + off.get(id)!;
    return p;
  };
  // Move group g by d along the axis, pushing whatever has to move with it so every constraint still holds. Null if
  // that would move something fixed (the anchor, anything not being arranged).
  const push = (start: string | Set<string>, d: number): Map<string, number> | null => {
    const gs = typeof start === 'string' ? [start] : [...start];
    const moved = new Map<string, number>(gs.map(g => [g, cur.get(g)! + d]));
    const q = [...gs];
    let steps = 0;
    while (q.length) {
      if (++steps > 20000) return null;
      const x = q.shift()!, vx = moved.get(x)!;
      if (fixed.has(x)) return null;
      if (d < 0) for (const { a, w } of incoming.get(x) ?? []) { const va = moved.get(a) ?? cur.get(a)!; if (vx < va + w) { moved.set(a, vx - w); q.push(a); } }
      else for (const { b, w } of outgoing.get(x) ?? []) { const vb = moved.get(b) ?? cur.get(b)!; if (vb < vx + w) { moved.set(b, vx + w); q.push(b); } }
    }
    return moved;
  };
  const change = (moved: Map<string, number>) => {
    const ks = new Set<number>(); for (const g of moved.keys()) for (const k of linksOf.get(g) ?? []) ks.add(k);
    let c = 0; for (const k of ks) { const l = links[k]; c += linkCost(at(l.a, moved), at(l.b, moved), l.v) - linkCost(at(l.a), at(l.b), l.v); }
    return c;
  };
  for (let round = 0; round < 4; round++) {
    let improved = false;
    for (const l of links) {
      if (!l.v || l.v[axis] <= 0) continue; // each link once, from its lower end
      const ga = find(l.a), gb = find(l.b);
      if (ga === gb) continue;
      const gap = at(l.b)[axis] - at(l.a)[axis];
      if (gap <= 1) continue;
      // what lies beyond each end: everything linked to it on its side of the gap (a road's whole stretch, the area
      // it leads into), which has to slide with it or the gap only moves along the road
      const side = (from: string, lower: boolean, limit: number) => {
        const seen = new Set([from]), q = [from], gs = new Set<string>();
        while (q.length) {
          const x = q.shift()!; gs.add(find(x));
          for (const n of adj.get(x) ?? []) {
            if (seen.has(n.id) || !pos.has(n.id) || (x === l.a && n.id === l.b) || (x === l.b && n.id === l.a)) continue;
            const c = at(n.id)[axis];
            if (lower ? c >= limit : c <= limit) continue;
            seen.add(n.id); q.push(n.id);
          }
        }
        return gs;
      };
      const lowSide = side(l.a, true, at(l.b)[axis]), highSide = side(l.b, false, at(l.a)[axis]);
      let best: Map<string, number> | null = null, bestC = -0.5;
      for (let k = gap - 1; k >= 1; k--) {
        for (const m of [push(gb, -k), push(ga, k), lowSide.has(gb) ? null : push(lowSide, k), highSide.has(ga) ? null : push(highSide, -k)]) {
          if (!m) continue; const c = change(m); if (c < bestC) { bestC = c; best = m; }
        }
      }
      if (best) { for (const [g, v] of best) cur.set(g, v); improved = true; }
    }
    if (!improved) break;
  }
  for (const it of items) { const p = at(it.id); it.p[axis] = p[axis]; }
  for (const it of items) if (pos.has(it.id)) pos.set(it.id, it.p);
}

/** Remove empty rows and columns (but not the gaps inside a locked block). Levels are left alone. */
function compress(pos: Map<string, P3>, blocks: P3[][] = []) {
  for (const axis of [0, 1]) {
    const keep = new Set([...pos.values()].map(p => p[axis]));
    for (const b of blocks) { const vs = b.map(p => p[axis]); for (let v = Math.min(...vs); v <= Math.max(...vs); v++) keep.add(v); }
    const vals = [...keep].sort((a, b) => a - b);
    const rank = new Map(vals.map((v, i) => [v, i]));
    for (const p of pos.values()) p[axis] = rank.get(p[axis])!;
  }
}

/**
 * The special exit a plain direction stands for in this room, e.g. "up" -> "climb up" when the room
 * has no "up" exit but "climb up" leads upward (by its wording, or by where its room sits on the map).
 * Null when the room has the plain exit itself, or no single special exit goes that way.
 */
export function specialExitFor(r: Room | null, dir: string, rooms: Record<string, Room>): string | null {
  const d = normalizeDir(dir);
  const v = dirVector(d);
  if (!r || !v || d in r.exits) return null;
  // a way out known to go this way ("out", walked in from the south of here)
  for (const [e, w] of Object.entries(r.implied ?? {})) if (w === d && e in r.exits) return e;
  const same = (w: [number, number, number] | null) => !!w && w[0] === v[0] && w[1] === v[1] && w[2] === v[2];
  const specials = Object.keys(r.exits).filter(e => !isStdDir(normalizeDir(e)) && !r.implied?.[e]); // (one with a direction of its own goes that way only)
  const byWord = specials.filter(e => same(placeVector(e)));
  if (byWord.length === 1) return byWord[0];
  if (byWord.length > 1) return null;
  const byMap = specials.filter(e => {
    const to = r.exits[e] ? rooms[r.exits[e]!] : undefined;
    return !!to && Math.sign(to.x - r.x) === v[0] && Math.sign(to.y - r.y) === v[1] && Math.sign(to.z - r.z) === v[2];
  });
  return byMap.length === 1 ? byMap[0] : null;
}

/** True when the link from a to b points the way the exit says (any length). */
export function linkMatchesExit(a: Room, b: Room, exit: string): boolean {
  const v = dirVector(exit);
  if (!v) return false;
  return Math.sign(b.x - a.x) === v[0] && Math.sign(b.y - a.y) === v[1] && Math.sign(b.z - a.z) === v[2];
}

/** Compress a path into a readable speedwalk string, e.g. 3n 2e. */
export function describePath(path: string[]): string {
  const out: string[] = [];
  for (let i = 0; i < path.length;) {
    let j = i; while (j < path.length && path[j] === path[i]) j++;
    const n = j - i, a = abbreviate(path[i]);
    out.push(n > 1 ? `${n}${a}` : a);
    i = j;
  }
  return out.join(' ');
}
