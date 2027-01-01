// Handles requests from Claude (via the MCP server → control socket → main process → here).
// Everything Claude may do is decided here, by the client, not by Claude:
//   - which commands are sent freely, which need the player's approval, which are refused
//   - pacing (no limit on how many commands a room takes)
//   - stopping at once when combat starts, someone talks to you, or you start typing

import { GENESIS_COMMANDS } from '../shared/genesisCommands';
import type { AgentConfig, TranscriptEntry } from '../shared/types';
import { Links, LinkKind, LINK_KINDS, passages, normName, refKind, refId } from './links';
import type { Correlator } from './correlate';
import { TALK_VERBS } from '../shared/types';
import type { RoomHit } from './search';
import { terms } from './search';
import { stillToDo, questItemsIn } from './inquiry';
import type { Mapper, Room, Finding } from './mapper';
import type { Supplies } from './supplies';
import type { Npcs, Npc } from './npcs';
import { expOnKill } from './mechanics';
import { blowWho } from './combatlog';
import { shopKnowledge, foodPlaces, packPlaces, sellPlaces } from './places';
import { yes, textOf, said, isSale, SALES } from './roomfacts';
import { ASKS, tidyCmd } from './listings';
import { tidy, type Condition } from './roomcommands';
import { resultChoices, type Result } from './commandresult';
import { specialExitFor, dirVector } from './mapper';
import { Daytime, regionOf, closesAtNight, isNight, shopBuys } from './daytime';
import { SEA_CROSSING, exploreStatus, describePath, opposite, abbreviate, isStdDir, normalizeDir, STD_DIRS, transitKind, roomTitle, isEnterCmd, TRY_MOVE_VERBS, looksOutdoors, isTimedAction } from './mapper';
import { travel, boardNow, SHIP_IN, CAPTAIN_HERE, VoyageIO, VoyageResult } from './voyage';
import { QuestBook, Quest, LEAD_KINDS, LeadKind, BlockKind, shownStatus } from './quests';
import type { Library } from './library';
import type { Guide, Guides } from './guides';
import { guildBook, type Guilds } from './guilds';
import type { Players, Person } from './players';
import { identity as identityOf } from './players';
import type { Conversations, Lore } from './conversations';
import { SUBJECTS } from './library';

export type Verdict = { kind: 'allow'; verb: string } | { kind: 'confirm'; verb: string } | { kind: 'deny'; verb: string; reason: string };


/**
 * Verbs that are emotes in Genesis: other players in the room see them ("Scott smells the area
 * around you in a subtle manner."). They always need the player's approval, even if an older
 * saved settings file still lists them as allowed.
 */
export const EMOTE_VERBS = new Set(['smell', 'sniff', 'listen', 'touch', 'feel', 'taste', 'lick', 'peer', 'glance', 'study', 'ponder', 'think', 'nod', 'bow', 'smile', 'wave']);

/** Commands whose real result arrives later, after the prompt (e.g. "You start to search."). */
export interface Delayed { start: RegExp; end: RegExp; timeoutMs: number }
export const DELAYED: Delayed[] = [
  {
    start: /^You start to search\b/i,
    end: /^(?:Your search\b|You find\b|You (?:stop|abort|cease|give up)\b.*search|You are interrupted|You can'?t search|You (?:search|look) .* (?:and|but) )/i,
    timeoutMs: 30_000,
  },
];

/** NPCs often answer a few seconds after the prompt: keep listening until they go quiet. */
export const TALK_SETTLE = { quietMs: 3000, maxMs: 15_000 };

/** Lines that mean someone is talking to the player (these normally pause Claude). */
const SPEECH_RE = /\b(?:tells|asks|whispers to|says to) you\b/i;

export function isTalkCommand(cmd: string): boolean { return TALK_VERBS.includes(verbOf(cmd)); }

/**
 * Genesis says everything after the NPC's name out loud: "ask dwarf about gold" makes you say
 * "about gold". The right form is "ask dwarf gold". This drops a stray "about" (Claude's habit).
 */
export function fixAsk(cmd: string): string {
  const m = /^ask\s+(.+?)\s+about\s+(.+)$/i.exec(cmd.trim());
  return m ? `ask ${m[1]} ${m[2]}` : cmd;
}

/** Who a talk command is addressed to: "ask dwarf quest" → "dwarf"; "ask old man about church" → "man"; "say hello" → null. */
/** The words quest-givers react to most: every NPC gets all three before Claude moves on. */
/** An NPC's way of saying a topic means nothing to them. */
const DONT_KNOW_RE = /\b(?:don'?t know what you mean|do not know what you mean|no idea|never heard of|doesn'?t (?:understand|know)|shrugs|looks (?:at you )?(?:puzzled|confused|blank))/i;

export const CORE_TOPICS = ['help', 'quest', 'task'];

interface RoomState {
  id: string; used: number; asked: Map<string, Set<string>>; reminded: boolean;
  /** NPCs who gave a real answer to help/quest/task here */ answered?: Set<string>;
  /** NPCs who said anything at all to something asked here */ spoke?: Set<string>;
  /** the core topics each one met with silence */ silentCore?: Map<string, Set<string>>;
  /** silent to all of help, quest and task: they don't talk (a mob, a creature) */ mute?: Set<string>;
}

/**
 * Record an ask from the game's echo ("You ask Aralea: quest" / "You ask the busy massive goblin: help"),
 * which names the NPC however Claude addressed it (elf, aralea…). Returns who, what, and whether they said nothing.
 */
export function noteAsk(asked: Map<string, Set<string>>, lines: string[]): { npc: string; topic: string; silent: boolean } | null {
  const i = lines.findIndex(l => /^You ask .+?: .+$/.test(l.replace(/^(?:> ?)+/, '').trim()));
  if (i < 0) return null;
  const m = /^You ask (?:the |an? )?(.+?): (.+)$/.exec(lines[i].replace(/^(?:> ?)+/, '').trim())!;
  const npc = m[1], topic = m[2].trim().toLowerCase();
  const got = asked.get(npc) ?? new Set<string>();
  got.add(topic);
  asked.set(npc, got);
  const silent = !lines.slice(i + 1).some(l => l.replace(/^(?:> ?)+/, '').trim());
  return { npc, topic, silent };
}

export function talkTarget(cmd: string): string | null {
  const c = cmd.trim();
  if (/^ask\s/i.test(c) && !/\s(?:about|for)\s/i.test(c)) {
    const w = /^ask\s+(?:(?:the|a|an)\s+)?(?:\d+\s+)?(\S+)/i.exec(c);
    return w ? w[1].toLowerCase() : null;
  }
  const m = /^ask\s+(.+?)\s+(?:about|for)\b/i.exec(c) ?? /^talk\s+(?:to\s+|with\s+)?(.+)$/i.exec(c);
  if (!m) return null;
  const words = m[1].toLowerCase().replace(/\b(?:the|a|an)\b/g, ' ').trim().split(/\s+/).filter(w => !/^\d+$/.test(w));
  return words.length ? words[words.length - 1] : null;
}

/**
 * During a conversation Claude started, the NPC's own answer ("The old man tells you: …") is not
 * an interruption. Only lines that name the NPC Claude addressed are let through; for a plain
 * "say", only lines that start with "The/A/An …" (how Genesis shows NPCs and strangers).
 */
export function isConversationReply(line: string, target: string | null): boolean {
  if (!SPEECH_RE.test(line)) return false;
  if (target) return new RegExp(`\\b${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`, 'i').test(line);
  return /^(?:The|A|An)\s/.test(line.trim());
}

export function verbOf(cmd: string): string {
  const c = cmd.trim();
  if (/^['":]/.test(c)) return c[0] === '"' ? "'" : c[0];
  return (c.split(/\s+/)[0] ?? '').toLowerCase();
}

/** Decide what to do with a command Claude wants to send. */
export function classify(cmd: string, cfg: AgentConfig, alsoAllowed: Set<string> = new Set(), roomExits: string[] = [], jobOverride: Set<string> = new Set()): Verdict {
  const c = cmd.trim();
  const verb = verbOf(c);
  // a job the player started that needs these (a shop run sells, drops and picks up the backpack): allowed, refused list or not
  if (c && jobOverride.has(verb) && !/[;\n\r]/.test(c) && !c.startsWith('/')) return { kind: 'allow', verb };
  if (!c) return { kind: 'deny', verb, reason: 'Empty command.' };
  if (/[;\n\r]/.test(c)) return { kind: 'deny', verb, reason: 'Send one command at a time (no ";" or line breaks).' };
  if (c.startsWith('/')) return { kind: 'deny', verb, reason: 'Client commands (starting with /) are not available to Claude.' };
  if (/^[#.]\d*[nsewud]/i.test(c)) return { kind: 'deny', verb, reason: 'Speedwalks are not available to Claude.' };
  if (c.length > 200) return { kind: 'deny', verb, reason: 'Command too long.' };
  const deny = new Set(cfg.denyVerbs.map(v => v.toLowerCase()));
  if (deny.has(verb)) {
    return { kind: 'deny', verb, reason: `"${verb}" is on the client's refused list (fighting, giving things away, talking to other players, following/fleeing, or account commands). To talk to an NPC use \"ask <npc> <topic>\" (no \"about\") or \"say\".` };
  }
  if (alsoAllowed.has(verb) || (cfg.alwaysAllow ?? []).map(v => v.toLowerCase()).includes(verb)) return { kind: 'allow', verb };
  // Talking to NPCs: the player confirms who's being addressed (strangers look just like NPCs).
  if (TALK_VERBS.includes(verb)) return { kind: 'confirm', verb };
  // An exit the game lists for this room ("climb tree", "enter crack") is plain movement.
  if (roomExits.includes(c.toLowerCase().replace(/\s+/g, ' '))) return { kind: 'allow', verb };
  // Plain "glance" just shows the room's short description (the describe routine uses it); "glance at x" is an emote.
  if (c.toLowerCase() === 'glance') return { kind: 'allow', verb };
  if (EMOTE_VERBS.has(verb)) return { kind: 'confirm', verb }; // others would see it
  if (cfg.allowVerbs.map(v => v.toLowerCase()).includes(verb)) return { kind: 'allow', verb };
  return { kind: 'confirm', verb };
}

/** Commands for reading books. */
export const READING_VERBS = new Set(['read', 'borrow', 'return', 'turn']);

/**
 * Replies that are content, not events: book text, room and item descriptions. Their lines aren't
 * checked against the stop patterns (a book saying "if you are exhausted…" isn't you being
 * exhausted); only EVENT_RES (things happening to you right now) still pause Claude during them.
 */
export const CONTENT_VERBS = new Set(['read', 'browse', 'exa', 'examine', 'x', 'look', 'l']);

/** The game's own event lines: attacks, wounds, being spoken to privately, dying. */
export const EVENT_RES = [
  // "The big orc hits you hard." (but not a book's "When a monster hits you, …" or "If anyone attacks you …")
  /^(?!(?:If|When|Whenever|Unless|Once|Until|Should|Before|After|As|Every|Each|Any|Anyone|Anything|Someone|Something|No one|Nobody)\b)[A-Z][^.!?,;:]{0,60}\b(?:attacks?|hits?|hurts?|kicks?|bites?|claws?|stabs?|slashes|smashes|strikes?|wounds?|tackles?|punches?) you\b/,
  /^You are (?:hit|hurt|attacked|bleeding|stunned)\b/i,
  /^[A-Z][\w' -]{0,40} (?:tells|whispers to) you[:,]/, // "Bob tells you: …" (not "its design tells you that…")
  /^You (?:die|are dead)\b/i,
  /^You (?:flee|panic and flee)\b/i,
];

/**
 * A line that's a room's description rather than something happening: several sentences of prose (the game's event
 * lines, an attack, a tell, are one sentence each), or a line the room's own description holds.
 */
export function isScenery(line: string, roomDesc?: string | null): boolean {
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  if (!t) return false;
  if (/^[^.!?]{0,60}\b(?:(?:tells|whispers to|asks|says to) you\b|whispers:)/i.test(t)) return false; // (spoken to: never scenery, however long)
  if (roomDesc && t.length >= 40 && roomDesc.replace(/\s+/g, ' ').includes(t.replace(/\s+/g, ' '))) return true;
  return (t.match(/[.!?](?:\s|$)/g) ?? []).length >= 3;
}

/** A blow at Scar in the game's combat words, landed or not ("… swings at your legs …, but you dodge his attack."):
 *  combat has started, even when the first blow missed (combatlog.ts blowWho, from std/combat/cbase.c). */
export const isBlowAtScar = (line: string) => blowWho(line)?.dir === 'in';
/** A line saying Scar is being attacked (hit, hurt, attacked, or swung at), or fled or died. */
export function isAttackLine(line: string): boolean {
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  return [EVENT_RES[0], EVENT_RES[1], EVENT_RES[3], EVENT_RES[4]].some(re => re.test(t)) || isBlowAtScar(t);
}

/** Genesis's pager prompt: "-- More -- 30/204 -- (<cr> t b r n a <num> q x !<cmd> h ?) --". */
export const PAGER_RE = /^-- More --.*\(.*\)\s*--/;
/** At most this many pages of one reply are fetched. */
export const PAGE_CAP = 300;

/** Exits a room lists that the map hasn't linked to a room yet (not refused, not a ship's coming and going). */
export function untestedExits(r: Room): string[] {
  return Object.entries(r.exits).filter(([e, to]) => !to && !r.blocked?.[e] && !r.transit?.[e]).map(([e]) => e);
}

export type AgentState = 'off' | 'idle' | 'working' | 'paused';

export interface AgentDeps {
  /** Codex maintenance: after one of Claude's own examines of someone living not sized up yet, who to "compare stats with" (sent here, in turn). */
  codexCompare?(cmd: string, reply: string): string | undefined;
  /** Paint NPCs that have no picture (by description; one that has a picture is never painted again). */
  paintNpcs?(descs: string[]): Promise<unknown>;
  /** Take things out of the Codex · Objects (filed by mistake), by exact name: how many went. */
  forgetItems?(names: string[]): number;
  config(): AgentConfig;
  promptRegex(): string;
  connected(): boolean;
  passwordMode(): boolean;
  mapper(): Mapper;
  search(query: string, limit: number): RoomHit[];
  /** Show the player a guide step in the Claude chat (as Claude's words). */
  sayToPlayer?(text: string): void;
  /** Has Claude said anything to the player since it last started watching them? (Guiding: never watch in silence.) */
  spokeSinceWatch?(): boolean;
  /** Claude starts watching: reset the above. */
  startedWatching?(): void;
  /** The rare, meaningful words of some text, for searching the map with. */
  keyTerms?(text: string, limit: number, exceptRoom?: string): string[];
  transcript(roomId: string): TranscriptEntry[];
  /** What a room is (a shop, a bank, a pier…), in words. */
  placesOf?(r: Room): string[];
  /** The commands that work only in a room, and what each depends on (roomcommands.ts). */
  commandsOf?(r: Room): Record<string, unknown>[];
  /** Who and what has been seen in a room; the results its commands can have (commandresult.ts). */
  metIn?(r: Room): string[];
  /** The Codex's name for an object, where it's in it. */
  objectNamed?(name: string): string | undefined;
  resultChoices?(r: Room): Result[];
  /** Rooms where Scar has sold something (whatever they're called). */
  soldAt?(): string[];
  /** The time of day per region, from the game's descriptions (daytime.ts). */
  daytime?(): Daytime;
  quests(): QuestBook;
  /** Scar's measure for a new blocker (his strength word, his level…), to see it change later. */
  blockerBaseline?(kind: string, what?: string): string | undefined;
  /** The book library (optional so older test rigs needn't provide it). */
  library?(): Library;
  /** Quest walkthroughs copied from a guide site, and putting one in the chat word for word. */
  guides?(): Guides;
  postGuide?(guide: Guide): void;
  /** The Codex's Players: other players. */
  players?(): Players;
  guilds?(): Guilds | undefined;
  /** Conversations with other players, recorded out of the room's noise (for /maintain to file). */
  conversations?(): Conversations;
  /** Lore: what people told Scar about the world. */
  lore?(): Lore;
  /** What the game understands as commands (the mudlib's, and what play has shown). */
  gameVerbs?(): import('./gamecmds').GameVerbs;
  /** Travel mode: ScottMud's own traveller takes the player to a room (ships included) and chimes on arrival. */
  takeMeTo?(roomId: string): { ok: true; plan: string; zone?: string } | { ok: false; problem: string };
  /** Connections between quests, rooms, books and open questions, and the matcher that suggests them. */
  links?(): Links;
  correlator?(): Correlator;
  /** Send to the MUD exactly as given (no alias expansion); returns the mapper's response id. */
  send(cmd: string): number;
  /** Ask the player; resolves 'once' | 'always' | 'skip'. */
  ask(cmd: string, verb: string): Promise<'once' | 'always' | 'skip'>;
  /** Claude saved a room's write-up (the describe routine finished it). */
  roomDescribed?(roomId: string): void;
  /** Before each step of a walk after the first: a moment's pause, and a rest while Scar is worn out. */
  pace?(): Promise<void>;
  /** Claude started or finished walking Scar somewhere (room id, or null when the walk is over). */
  onWalking?(to: string | null): void;
  /** Grind mode: whether it's on, the farming room, where a shop run returns to, Scar's load and fatigue. */
  grind?(): { active: boolean; home: string | null; returnTo: string | null; awaitingReturn?: boolean; load?: string; fatigue?: string };
  grindStart?(roomId: string): void;
  /** Read what Scar carries now (the inventory, and inside each container), out of sight. */
  checkInventory?(): Promise<unknown>;
  /** The sale, in the shop Scar is in: the whole routine (see app.ts sellHere). */
  sellHere?(): Promise<unknown>;
  /** A ship trip: whether a ship is in at the berth; getting off announced as "Disembark on arrival" does. */
  shipIn?(): boolean;
  announceDisembark?(port?: string): void;
  /** Herbs: loose and in the qarraba, with what Lore says of them; one taken out; the loose ones put away. */
  herbs?(): Promise<unknown>;
  takeHerb?(name: string, count?: number): Promise<{ ok: boolean; reply: string }>;
  /** Resolves when a search sent at `since` is done ("Your search reveals…"): the move after it must wait. */
  afterSearch?(since: number): Promise<void>;
  stashHerbs?(): Promise<unknown>;
  /** What an item sells for (a shop's quote, copper), or null. */
  sellValue?(item: string): number | null;
  /** The Codex's NPCs. */
  npcs?(): Npcs;
  /** Scar's stats as the Stats panel has them (bounds by stat), for what a kill is worth. */
  scarStats?(): Partial<Record<string, { lo: number; hi: number }>>;
  /** What a kill of it gives Scar, measured or predicted, after his brutality (the Mobs screen's figure). */
  killXp?(n: Npc): string | undefined;
  /** His load in kilograms against what he can carry, and his coins' weight (the game's arithmetic), as text. */
  carry?(): string | undefined;
  /** Whether his steed is with him, and where it was left when it isn't. */
  steedAt?(): Record<string, unknown>;
  /** A foe's special moves seen in Scar's fights, most often first: [its message, times]. */
  specials?(npcId: string): [string, number][];
  /** Scar's supplies (the lamp, flasks of oil) and where to buy them. */
  supplies?(): Supplies;
  /** Give every described room of the current domain without a picture one (control only, not an MCP tool). */
  /** (control only) paint these objects' pictures again. */
  repaintObjects?(names: string[]): Promise<unknown>;
  /** The people (NPCs, not players) seen in a room's contents: each has to be examined while describing it. */
  peopleHere?(roomId: string): string[];
  /** Which of these are mobs (there to fight or get past: examined, not questioned). */
  mobsAmong?(roomId: string, people: string[]): string[];
  /** Why a described room is due another look (empty: it isn't). */
  stale?(r: Room): string[];
  /** A room was written up again: what stood in its way counts as rechecked. */
  gatesRechecked?(roomId: string): void;
  /** The player's turn in the game (a guide step): focus the game input. */
  handOver?(): void;
  /** Room pictures by area: the areas, one area's rooms, and saving an area's style guide (which paints it). */
  artAreas?(): Promise<unknown>;
  artArea?(zone: string): Promise<unknown>;
  setArtStyle?(zone: string, guide: string, anchor?: string): Promise<unknown>;
  /** Ask the player whether to add a pattern to the commands the Claude chat sends straight to the game. */
  offerChatShortcut?(pattern: string, example: string): Promise<'added' | 'declined' | 'already'>;
  /** Show the player quests to choose from (cards in the Claude chat). */
  offerQuests?(quests: { quest_id: string; title: string; why: string; start: string; confidence?: string }[]): void;
  /** The player chose "Always allow" for this verb: keep it in the settings. */
  rememberAllow?(verb: string): void;
  onState(state: AgentState, reason: string): void;
  notice(text: string): void;
  /** End Claude's run now (after Stop, once it has finished its room and still carries on). */
  endRun?(): void;
}

interface Waiting { id: number; lines: string[]; resolve: () => void; stopLine: string | null; until?: RegExp; lastLineAt: number; content?: boolean }

const REPLY_TIMEOUT = 20_000;

/** A command that moves the player (its reply is mostly the new room's description). */
const MOVE_RE = /^(?:n|s|e|w|ne|nw|se|sw|u|d|north|south|east|west|northeast|northwest|southeast|southwest|up|down|enter|out|leave|go\b.*)$/i;

/** Words of a room that's inside something (a hint to consider a sub-map; Claude decides). */
const INSIDE_RE = /\b(?:inside|indoors|interior|cave|cavern|grotto|tunnel|mine|burrow|smial|hobbit-hole|hut|house|cottage|cabin|shack|hall|chamber|cellar|basement|attic|tower|tent|pavilion|shop|store|inn|tavern|pub|temple|shrine|chapel|church|stable|barn|warehouse|workshop|smithy|forge|office|library|keep|castle|fortress|dungeon|crypt|tomb|lair|den)\b/i;

/** Whether a command is a move (a direction, a listed exit, or a verb that may take you somewhere). */
function looksLikeMove(cmd: string, exits: Record<string, unknown>): boolean {
  const c = cmd.trim().toLowerCase().replace(/\s+/g, ' ');
  return isStdDir(normalizeDir(c)) || c in exits || TRY_MOVE_VERBS.has(c.split(' ')[0]) || !!transitKind(c);
}

/** Who or what a command is aimed at ("ask hobbit quest" → hobbit, "exa old man" → man). */
export function commandTarget(cmd: string): string | undefined {
  const w = cmd.trim().toLowerCase().split(/\s+/);
  const verb = w[0];
  let rest = w.slice(1);
  if (['ask', 'talk', 'greet', 'bow', 'wave', 'hug', 'poke', 'thank', 'introduce', 'exa', 'examine', 'x', 'look', 'l', 'study', 'kill', 'attack', 'follow', 'give', 'show', 'tell', 'whisper'].indexOf(verb) < 0) return undefined;
  if (verb === 'give' || verb === 'show') { const to = rest.indexOf('to'); rest = to >= 0 ? rest.slice(to + 1) : rest.slice(-1); }
  rest = rest.filter(x => !['at', 'to', 'the', 'a', 'an', 'with'].includes(x));
  if (!rest.length) return undefined;
  // "ask hobbit about pie" / "ask hobbit quest": the one asked comes first; "exa old man": the last word
  return verb === 'ask' || verb === 'tell' || verb === 'whisper' || verb === 'talk' ? rest[0] : rest[rest.length - 1].replace(/\d+$/, '') || undefined;
}

const ABSENT_RE = /^(?:You find no such (?:living )?(?:creature|thing|one)|There is no .{1,40} here|(?:Ask|Talk to|Examine|Exa|Greet|Tell|Give|Show) (?:whom|what|who)\?|Who\?|You (?:can't|cannot|do not|don't) see (?:any|that|him|her|them|such)|.{1,40} is not here\b)/i;
const UNWILLING_RE = /\b(?:does ?n[o']t (?:want|wish|care) to (?:talk|speak|chat)|won'?t (?:talk|speak|answer)|will not (?:talk|speak|answer)|refuses to (?:talk|speak|answer|listen)|ignores you|is(?: not|n't) interested|turns (?:his|her|its) back on you|waves you (?:off|away)|tells you to (?:go away|leave|get lost|be off)|shoos you|has nothing (?:more )?to say|doesn'?t (?:feel like|have time)|no time for you|leave me (?:alone|be))/i;
const DIR_WORDS = '(?:north|south|east|west|northeast|northwest|southeast|southwest|up|down|out|outside|in|inside)';
/** Someone leaving the room ("The old hobbit leaves north.", "The mayor storms off."), not arriving, not scenery. */
const LEAVES_RE = new RegExp(`^(?:The |An? )?([\\w' -]{2,50}?) (?:leaves(?: ${DIR_WORDS}| the room| through [\\w' -]{1,30}| into [\\w' -]{1,30}| via [\\w' -]{1,30})?|(?:wanders|walks|runs|stomps|storms|hurries|slips|stalks|stumbles|shuffles) (?:off|away|out)(?: ${DIR_WORDS})?|flees(?: ${DIR_WORDS})?|(?:disappears|vanishes)(?: from (?:view|sight))?)[.!]?$`, 'i');

/**
 * What in a reply makes the rest of a batch pointless: the one it's aimed at isn't here, has left or
 * won't talk (later commands mentioning them are skipped), or Scar was moved by something other than
 * a move (everything else is skipped: it was meant for the room he was in).
 */
export function batchStoppers(cmd: string, lines: string[], movedUnexpectedly = false): { target?: string; why: string }[] {
  const out: { target?: string; why: string }[] = [];
  if (movedUnexpectedly) out.push({ why: 'Scar ended up in another room' });
  const target = commandTarget(cmd);
  const text = lines.map(l => l.trim()).filter(Boolean);
  const talk = /^(?:ask|talk|say|'|tell|greet|whisper)\b/i.test(cmd.trim());
  if (target) {
    const absent = text.find(l => ABSENT_RE.test(l));
    if (absent) out.push({ target, why: `"${target}" isn't here ("${absent.slice(0, 100)}")` });
    else if (talk) { const no = text.find(l => UNWILLING_RE.test(l)); if (no) out.push({ target, why: `"${target}" won't talk ("${no.slice(0, 100)}")` }); }
  }
  // someone walked out: commands about them are pointless now
  for (const l of text) {
    const m = LEAVES_RE.exec(l);
    if (!m || /^(?:you|scar)\b/i.test(m[1])) continue;
    const who = m[1].trim().toLowerCase().split(/\s+/).pop()!;
    if (!out.some(o => o.target === who)) out.push({ target: who, why: `"${m[1].trim()}" left ("${l.slice(0, 100)}")` });
  }
  return out;
}

/** Walking steps from Scar to the nearest room on the map a quest's leads point at (undefined: none known or reachable). */
function questSteps(q: Quest, dist: Map<string, string[]>): number | undefined {
  let best: number | undefined;
  for (const l of q.leads) { const d = l.roomId ? dist.get(l.roomId) : undefined; if (d && (best === undefined || d.length < best)) best = d.length; }
  return best;
}

/** A player's command that only looks, never acts: it doesn't interrupt Claude. */
export const LOOK_ONLY = /^(?:exa|examine|x|look|l|glance|read|i|inv|inventory|health|compare|appraise|score|sc|v|vitals|who|people|time|date|stats|skills|sk|levels|help|h|money|value|weight|bulk|consider|con|exits|where|map|zoom|weather|mail|news|bugs?|typo|idea|praise|gtime|age|title|options|alias|finger|list)(?:\s|$)/i;

/** Tools that act in the game or ask the player: never used by the background connections job. */
const PLAYING_TOOLS = new Set(['send_command', 'walk_to', 'take_me_to', 'board_ship', 'take_wheel', 'test_exits', 'probe_exits', 'guide_step', 'wait_for_player', 'wait_for_game', 'offer_quests', 'offer_chat_shortcut', 'nearest_unexplored', 'move_to_outer_map', 'make_submap']);

export class Agent {
  /**
   * Claude often sends several commands in one go ("exa hobbit", "ask hobbit quest", "ask hobbit
   * help"…); its client runs them back to back, each arriving the moment the one before returns,
   * decided before Claude saw that reply. A command that arrives this soon after the last one
   * returned is part of such a batch.
   */
  static BATCH_GAP_MS = 600;
  private lastSendDoneAt = 0;
  /** Rooms Claude has already been told to fold into a sub-map (once each). */
  private insideHinted = new Set<string>();
  /** The last of Claude's commands that was actually sent. */
  private lastSentCmd = '';
  /** What derailed the batch in progress: everything later in it (or what mentions `target`) is skipped. */
  private derail: { target?: string; why: string }[] = [];

  /** Scale for typing time (tests set it to 0). */
  static TYPING_SCALE = 1;
  /**
   * Take as long as typing the command (and Enter) would at `wpm` words of five letters a minute,
   * give or take 15%, like a person at the keyboard. Stops early if Claude is paused.
   */
  private async typeOut(cmd: string, wpm: number) {
    if (wpm <= 0 || Agent.TYPING_SCALE <= 0) return;
    const ms = (cmd.trim().length + 1) * (60_000 / (wpm * 5)) * (0.85 + Math.random() * 0.3) * Agent.TYPING_SCALE;
    this.set('working', `typing: ${cmd}`);
    const end = Date.now() + ms;
    while (Date.now() < end && !this.isPaused()) await new Promise(r => setTimeout(r, Math.min(250, end - Date.now())));
  }

  /** Run one of Claude's commands, unless an earlier reply in the same batch has made it pointless. */
  private async batched(cmd: string, run: () => Promise<unknown>): Promise<unknown> {
    const inBatch = Date.now() - this.lastSendDoneAt <= Agent.BATCH_GAP_MS;
    if (!inBatch) this.derail = []; // Claude has seen the replies: a fresh plan
    try {
      // a question decided before reading the answer to the one just asked (to the same NPC): not sent
      const asking = (c: string) => /^(?:ask|talk|say|'|tell|whisper)\b/i.test(c.trim());
      const prev = this.lastSentCmd;
      if (inBatch && prev && asking(cmd) && asking(prev) && (commandTarget(cmd) ?? '') === (commandTarget(prev) ?? '')) {
        return { command: cmd, skipped: `Not sent: one question at a time. You decided this before reading the answer to "${prev}", sent just before it in the same go. Read that answer first (it may already say this, or tell you a better word to ask about), then ask again if it still makes sense.` };
      }
      const hit = this.derail.find(d => !d.target || new RegExp(`\\b${d.target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(cmd));
      if (hit) return { command: cmd, skipped: `Not sent: ${hit.why}, in the reply to an earlier command you sent in the same go. Read that reply and decide again from what actually happened.` };
      const before = this.d.mapper().current?.id;
      this.lastSentCmd = cmd;
      const r = await run() as Record<string, unknown>;
      // codex maintenance: someone living it examined is sized up right after, as part of the same command (in turn, so no replies cross)
      const who = r && typeof r === 'object' && !r.skipped ? this.d.codexCompare?.(cmd, String(r.reply ?? '')) : undefined;
      if (who) {
        const c = await this.sendCommand(`compare stats with ${who}`, false, false, true).catch(() => null) as Record<string, unknown> | null;
        if (c?.reply) r.codex = { sized_up: `compare stats with ${who}`, reply: c.reply, note: 'Codex maintenance did this for you (it is filed on the NPC\'s entry): no need to compare stats with it yourself.' };
      }
      const lines = String(r?.reply ?? '').split('\n');
      const after = this.d.mapper().current?.id;
      const stops = batchStoppers(cmd, lines, before !== after && !!after && !looksLikeMove(cmd, this.d.mapper().data.rooms[before ?? '']?.exits ?? {}));
      if (stops.length) {
        this.derail.push(...stops);
        r.batch = `This changes things: ${stops.map(s => s.why).join('; ')}. Any further commands you sent with this one ${stops.some(s => !s.target) ? 'are' : `about ${stops.map(s => `"${s.target}"`).join(', ')} are`} skipped, not sent.`;
      }
      return r;
    } finally { this.lastSendDoneAt = Date.now(); }
  }

  private state: AgentState = 'idle';
  private lastPresenceAt = Date.now();
  private reason = '';
  private alsoAllowed = new Set<string>();
  /** Verbs the job in hand sends without asking (a shop run: sell, list…). */
  private jobAllowed = new Set<string>();
  setJobAllowed(verbs: string[], override: string[] = []) { this.jobAllowed = new Set(verbs); this.jobOverride = new Set(override); }
  /** Verbs the job in hand may send even though they're on the refused list (the shop run: sell, drop, put…). */
  private jobOverride = new Set<string>();
  private room: RoomState = { id: '', used: 0, asked: new Map(), reminded: false };
  private lastActiveAt = 0;
  private waiting: Waiting | null = null;
  private busy = false;
  private recent: string[] = [];
  private stopRes: RegExp[] = [];
  /** A conversation Claude started: the NPC's replies don't pause it until this time. */
  private talk: { target: string | null; until: number } | null = null;

  constructor(private d: AgentDeps) { this.reconfigure(); }

  reconfigure() {
    this.stopRes = [];
    for (const r of this.d.config().stopRegex) { try { this.stopRes.push(new RegExp(r, 'i')); } catch { /* invalid: ignored */ } }
    if (!this.d.config().enabled) this.set('off', 'Claude control is turned off in Settings.');
    else if (this.state === 'off') this.set('idle', '');
  }

  private isPaused(): boolean { return this.state === 'paused'; }

  get status() { return { state: this.state, reason: this.reason }; }

  private set(state: AgentState, reason: string) {
    this.state = state; this.reason = reason;
    this.d.onState(state, reason);
  }

  /** Claude was active within the last little while (stop checks only matter then). */
  private get active() { return this.busy || Date.now() - this.lastActiveAt < 30_000; }

  pause(reason: string) {
    if (this.state === 'off' || this.state === 'paused') return;
    this.set('paused', reason);
    this.d.notice(`Claude stopped: ${reason} Click "Claude: paused" in the toolbar to let it continue.`);
  }

  resume() {
    if (this.state !== 'paused') return;
    this.set('idle', '');
    this.d.notice('Claude may continue.');
  }

  /** Keyboard or mouse activity in the ScottMud window: the player is there. */
  playerPresent() { this.lastPresenceAt = Date.now(); }
  /** How long since any. */
  get idleMs() { return Date.now() - this.lastPresenceAt; }

  /** The player typed something: hand control back to them (unless Claude is guiding them through a quest). */
  /**
   * The player typed a game command. One that only looks (examining, reading, the inventory, health,
   * comparing…) changes nothing in the game, so Claude carries on; anything else hands control back.
   */
  playerTyped(cmd = '', id = -1) {
    // only looking: Claude keeps the wheel; the reply is yours, not part of what Claude is waiting on
    if (LOOK_ONLY.test(cmd.trim())) { if (id >= 0) { this.observerIds.add(id); if (this.observerIds.size > 40) this.observerIds.delete(this.observerIds.values().next().value!); } return; }
    if (this.guiding) {
      // typing in the game while Claude drives: you've taken the wheel back
      if (this.driving) { this.driving = null; this.d.notice('You took the wheel back: Claude stops sending commands and goes back to guiding you.'); }
      return;
    } if (this.active && this.state !== 'paused' && this.state !== 'off') this.pause('you typed a command, so control went back to you.'); }

  /** The player's own look-only commands while Claude has control: their replies are set aside. */
  private observerIds = new Set<number>();

  // ---------------------------------------------------------------- guiding the player through a quest

  /** Claude is guiding the player: their own commands don't pause it, and it watches what they do. */
  guiding = false;
  /**
   * While guiding, the player handed Claude the wheel for a task ("play darts for me", "read all the
   * signs"): Claude may send commands until it gives the next step (guide_step) or the player types a
   * game command. Only the player can start it: take_wheel works only after they've written to Claude.
   */
  driving: string | null = null;
  /** The player wrote to Claude since its last step (so a take_wheel is theirs to ask for). */
  private askedSinceStep = false;
  private watch: { cmds: { cmd: string; lines: string[]; at: number }[]; said: string[]; events: string[]; lastAt: number } = { cmds: [], said: [], events: [], lastAt: 0 };

  /** Exploring a zone (/explore): the only time Claude makes sub-maps. */
  private exploring = false;
  setExploring(on: boolean) {
    // (exploring paints no room pictures: the player's choice, 2026-12-21. An area's one picture still comes when its last room is described)
    if (on && !this.exploring) this.herbSearches.clear();
    this.exploring = on;
  }
  /** Exploring: the herb searches made in each room this run (how many, and whether one found something). */
  private herbSearches = new Map<string, { n: number; found: boolean }>();
  /**
   * Exploring, about to walk on: what herb searching this room still needs. Never searched, it's searched once;
   * a search this run that found herbs, it's searched a second time. Nothing on a ship.
   */
  private herbsOwed(r: Room): string | null {
    if (this.d.mapper().zone(r.zone)?.kind === 'ship') return null;
    const s = this.herbSearches.get(r.id);
    if (!s) return r.herbs ? null : 'This room hasn\'t been searched for herbs. Before walking on, send "search here for herbs" (room routine step 7a), then go on again.';
    if (s.found && s.n < 2) return 'The herb search here found something: search a second time ("search here for herbs") before walking on, then go on again.';
    return null;
  }

  /** Describing or exploring: possible connections are saved for later instead of handed to Claude now. */
  private deferLinks = false;
  setDeferLinks(on: boolean) { this.deferLinks = on; }

  /** Settling suggested connections in the background: Claude only reads and links, it never plays. */
  private background = false;
  setBackground(on: boolean) { this.background = on; }
  /** A hint: Claude reads what's saved and answers; it doesn't play. */
  private hinting = false;
  setHinting(on: boolean) { this.hinting = on; }
  /** The last n lines of game text, with the player's own commands as "> cmd". */
  recentLines(n: number): string[] { return this.recent.slice(-n); }

  /**
   * Fold rooms into a sub-map (/explore only): by default the room you're in, the first one inside a
   * structure, so everything found further in goes onto it.
   */
  private makeSubmap(p: Record<string, unknown>) {
    if (!this.exploring) throw new Error('make_submap only works while exploring a zone (/explore). The player folds rooms into sub-maps themselves otherwise.');
    const m = this.d.mapper();
    const ids = Array.isArray(p.room_ids) && p.room_ids.length ? p.room_ids.map(String) : m.current ? [m.current.id] : [];
    for (const id of ids) if (!m.data.rooms[id]) throw new Error(`No room "${id}" on the map.`);
    const name = String(p.name ?? '').trim() || undefined;
    const r = m.makeInterior(ids, name, [], 60); // (a structure, not a region: more than this has leaked outdoors)
    if ('problem' in r) throw new Error(r.problem);
    const doors = m.doorsOf(r.zone.id).filter(d => d.inward);
    return {
      ok: true, sub_map: r.zone.name, zone_id: r.zone.id, rooms: r.rooms,
      ways_in: doors.map(d => ({ from_room_id: d.outside, exit: d.exit })),
      note: `Folded into a sub-map of ${(m.zoneTitle(r.zone.parent) || 'this zone')}: one tile on its map. Rooms you find further in go onto it.${name ? '' : ' Name it with name_zone once you know what it is.'}`,
    };
  }

  setGuiding(on: boolean) {
    this.guiding = on;
    this.driving = null;
    this.askedSinceStep = false;
    this.watch = { cmds: [], said: [], events: [], lastAt: 0 };
  }
  /** A command the player sent themselves (recorded while guiding). */
  playerCommand(cmd: string) {
    if (cmd.trim()) { this.recent.push(`> ${cmd.trim()}`); if (this.recent.length > 500) this.recent.shift(); } // (a hint reads what he typed and what came back, in order)
    if (!this.guiding || !cmd.trim()) return;
    this.watch.cmds.push({ cmd: cmd.trim(), lines: [], at: Date.now() });
    if (this.watch.cmds.length > 60) this.watch.cmds.shift();
    this.watch.lastAt = Date.now();
  }
  /** Something the player said to Claude in the chat while it was guiding. */
  playerMessage(text: string): boolean {
    if (!this.guiding) return false;
    this.askedSinceStep = true;
    this.watch.said.push(text);
    this.watch.lastAt = Date.now();
    return true;
  }

  /** The player's message started a new run of the guide (it's theirs, like one sent mid-run). */
  playerAsked() { if (this.guiding) this.askedSinceStep = true; }

  private takeWheel(p: Record<string, unknown>) {
    if (!this.guiding) throw new Error('take_wheel is only for quest guiding; otherwise just send commands.');
    if (this.driving) return { driving: this.driving, note: 'You already have the wheel.' };
    if (!this.askedSinceStep) throw new Error('Only the player can hand you the wheel: they haven\'t asked you to do anything since your last step. Keep guiding with guide_step.');
    const task = String(p.task ?? '').trim();
    if (!task) throw new Error('task is empty: say in a few words what the player asked you to do.');
    this.driving = task;
    this.askedSinceStep = false;
    this.d.notice(`Claude has the wheel: ${task}. Type any game command to take it back.`);
    return { driving: task, note: 'You can send game commands now (send_command, walk_to, probe_exits), at the pace of a person at the keyboard. Do exactly what the player asked, no more, and keep the quest moving: record anything the game tells you (add_quest_lead, save_book…). When it\'s done (or you hit something they should decide), hand back with guide_step: what you did and found, then their next step. If they type a game command themselves, they\'ve taken the wheel back and send_command is refused again.' };
  }

  /**
   * Rooms we know that match a piece of game text (the rarest words in it weigh most), nearest first
   * among good matches: a clue heard here ("near the lake") almost always means somewhere near here.
   */
  private alreadyKnown(text: string, exceptRoom?: string) {
    const q = (this.d.keyTerms?.(text, 5, exceptRoom) ?? [...new Set(terms(text).filter(t => t.length >= 4))].slice(0, 8)).join(' ');
    if (!q) return undefined;
    const dist = this.d.mapper().distances();
    const rooms = this.d.mapper().data.rooms;
    const hits = this.d.search(q, 25).filter(h => h.roomId !== exceptRoom && rooms[h.roomId]);
    if (!hits.length) return [];
    const top = hits[0].score;
    return hits.map(h => {
      const steps = dist.get(h.roomId)?.length;
      // a match half as good but next door beats a perfect one across the world
      const near = steps === undefined ? 0.15 : 1 / (1 + steps / 6);
      return { h, steps, rank: (h.score / top) * near };
    }).sort((a, b) => b.rank - a.rank).slice(0, 5).map(({ h, steps }) => {
      const r = rooms[h.roomId];
      return { room_id: r.id, room: r.short || r.name, steps_away: steps ?? 'no known route', matches: h.matches.slice(0, 2).map(m => m.snippet) };
    });
  }

  /**
   * One step of a quest walkthrough, always in the same order: walk the player to where it happens
   * (if a room is given and they're not there), show them the step, then watch what they do.
   */
  /** What this conversation with Claude has already been sent (so a repeat fetch can just say "unchanged"). */
  private sent = new Map<string, string>();
  /** A fresh conversation (Clear): Claude remembers nothing it was sent. */
  newConversation() { this.sent.clear(); }
  /** True if `value` is exactly what was sent under `key` earlier in this conversation (and notes it as sent). */
  /** The quest Claude last worked on (looked up, saved, added a lead to, or is guiding), and when. */
  private lastQuest: { id: string; at: number } | null = null;
  private touchQuest(id: string | undefined) { if (id) this.lastQuest = { id, at: Date.now() }; }
  /**
   * The quest a completion just now most likely belongs to: the one being guided through, else the
   * one Claude worked on in the last 30 minutes.
   */
  questInHand(): string | undefined {
    if (!this.lastQuest) return undefined;
    return this.guiding || Date.now() - this.lastQuest.at < 30 * 60_000 ? this.lastQuest.id : undefined;
  }

  private sentBefore(key: string, value: unknown, fresh: unknown): boolean {
    const v = JSON.stringify(value);
    const same = fresh !== true && this.sent.get(key) === v;
    this.sent.set(key, v);
    return same;
  }

  private async guideStep(p: Record<string, unknown>) {
    if (!this.guiding) throw new Error('guide_step only works while guiding the player through a quest.');
    const say = String(p.say ?? '').trim();
    if (!say) throw new Error('say is empty: give the step in one short sentence with the exact commands.');
    this.d.handOver?.(); // (the player's turn: the game input is theirs)
    this.driving = null; // giving a step hands the wheel back to the player
    this.askedSinceStep = this.watch.said.length > 0; // a message still waiting to be read is still theirs
    const m = this.d.mapper();
    let walked: unknown;
    const to = p.go_to_room_id ? String(p.go_to_room_id) : '';
    if (to && m.current?.id !== to) {
      if (!m.data.rooms[to]) throw new Error(`No room "${to}" on the map.`);
      const r = await this.walkTo({ room_id: to }) as { arrived: boolean; room: unknown; problem?: string; stopped?: string };
      walked = r.arrived ? `walked them to ${(r.room as { name?: string } | null)?.name ?? to}` : r;
      if (!r.arrived) return { walked: r, note: 'Couldn\'t get the player there, so the step wasn\'t shown. Tell them what happened (in a guide_step without go_to_room_id), or try another route.' };
    }
    this.d.sayToPlayer?.(say);
    this.d.startedWatching?.();
    const watched = await this.waitForPlayer({ timeout_seconds: p.timeout_seconds, quiet_seconds: p.quiet_seconds, _shown: true });
    return { walked, ...watched }; // (not echoing `say`: Claude wrote it)
  }

  private async waitForPlayer(p: Record<string, unknown>) {
    if (!this.guiding) throw new Error('wait_for_player only works while guiding the player through a quest.');
    if (p._shown !== true) {
      if (this.d.spokeSinceWatch && !this.d.spokeSinceWatch())
        throw new Error('Give the player a step first: use guide_step (it walks them there, shows the step and watches). wait_for_player is only for watching longer after a guide_step timed out.');
      this.d.startedWatching?.();
    }
    // (stays under the 170 s that a call from Claude may take before the link gives up; Claude just calls again)
    const timeout = Math.max(10, Math.min(150, Number(p.timeout_seconds) || 120)) * 1000;
    const quiet = Math.max(2, Math.min(30, Number(p.quiet_seconds) || 5)) * 1000;
    const start = Date.now();
    this.set('working', 'watching you play');
    // Return when the player has said something, or has done something and the game has gone quiet, or on timeout.
    for (;;) {
      const w = this.watch;
      if (w.said.length) break;
      if (w.cmds.length && Date.now() - w.lastAt >= quiet) break;
      if (Date.now() - start >= timeout) break;
      if (!this.guiding) break;
      await new Promise(r => setTimeout(r, 250));
    }
    const w = this.watch;
    this.watch = { cmds: [], said: [], events: [], lastAt: 0 };
    if (this.state === 'working') this.set('idle', '');
    const cur = this.d.mapper().current;
    // What the game just told Scar (NPC speech, a book, a sign…): look its words up in what we already know.
    const told = w.cmds.filter(c => /^(?:ask|say|talk|read|listen|exa|examine|x|l|look|study|search)\b/i.test(c.cmd) || c.lines.some(l => /\b(?:says|tells you|whispers|asks you)\b/.test(l)))
      .flatMap(c => c.lines).join(' ');
    const known = told ? this.alreadyKnown(told, cur?.id) : undefined;
    // Kept short: every word here is re-read on each later step. A move's reply is mostly the room
    // description, which the map already has (get_room), so only its start is passed on.
    const move = (c: string) => MOVE_RE.test(c.trim());
    const reply = (c: { cmd: string; lines: string[] }) => {
      const t = c.lines.join('\n');
      const cap = move(c.cmd) ? 300 : 1500;
      return !t ? '(nothing yet)' : t.length > cap ? `${t.slice(0, cap)}… (${move(c.cmd) ? 'room text: get_room' : 'more: get_transcript'})` : t;
    };
    return {
      already_known: known?.length ? known : undefined,
      player_said: w.said.length ? w.said : undefined,
      player_did: w.cmds.map(c => ({ command: c.cmd, game_reply: reply(c) })),
      also_happened: w.events.length ? [...new Set(w.events)].slice(-10) : undefined,
      room: cur ? { id: cur.id, name: cur.short || cur.name } : null,
      timed_out: !w.said.length && !w.cmds.length ? `Nothing for ${Math.round(timeout / 1000)} s: wait_for_player to keep watching.` : undefined,
      paused: this.state === 'paused' ? `Note: ScottMud paused your own commands (${this.reason}); the player can still play, and you can keep guiding with words.` : undefined,
    };
  }

  /** The game's "-- More --" pager is waiting for a key. */
  pagerOpen = false;
  /** ScottMud asked for the next page and it hasn't come yet (lines now are the page; before that, they're events). */
  private pageRequested = false;

  /** Every line of game text (ANSI stripped). */
  onLine(plain: string, isPrompt: boolean) {
    const line = plain.replace(new RegExp(this.d.promptRegex()), '').trimEnd();
    if (PAGER_RE.test(line.trim())) { this.pagerOpen = true; this.pageRequested = false; return; } // not text: the pager asking for a key
    if (isPrompt) this.pagerOpen = false; // an ordinary prompt: the pager (if any) has closed
    if (line.trim()) { this.recent.push(line); if (this.recent.length > 500) this.recent.shift(); }
    if (line.trim() && !isPrompt) for (const f of [...this.lineWaiters]) f(line.trim());
    // Guiding: the game's replies to the player's own commands (not to Claude's) are what Claude watches.
    if (this.guiding && !this.waiting && !isPrompt && line.trim()) {
      const last = this.watch.cmds[this.watch.cmds.length - 1];
      if (last) { if (last.lines.length < 120) last.lines.push(line); } else if (this.watch.events.push(line) > 40) this.watch.events.shift();
      this.watch.lastAt = Date.now();
    }
    // the reply to the player's own looking (an examine, who, the inventory): theirs. Not part of what
    // Claude waits on, and nothing in it stops Claude unless it's a real event (an attack, a tell)
    const head = this.d.mapper().answering();
    if (head !== null && this.observerIds.has(head) && !isPrompt) {
      if (line.trim() && this.active && this.state !== 'off' && (EVENT_RES.some(r => r.test(line.trim())) || isBlowAtScar(line))) this.pause(`the game said "${line.trim().slice(0, 120)}".`);
      return;
    }
    // While the pager waits for a key, anything that arrives isn't part of the page: it's something happening.
    const betweenPages = this.pagerOpen && !this.pageRequested;
    if (this.waiting && !isPrompt && line.trim() && !betweenPages) {
      this.waiting.lines.push(line);
      this.waiting.lastLineAt = Date.now();
      if (this.waiting.until?.test(line.trim())) this.waiting.resolve();
    }
    if (line.trim() && this.active && this.state !== 'off') {
      // Text Claude asked to read (a book, a description) is content: only real events in it count.
      const content = !!this.waiting?.content && !betweenPages && !isPrompt;
      // (a room's description is prose, not an event: "the smell of Otik's spicy potatoes hits you full in the face" is
      // Solace's inn, not an attack. A line of several sentences, or one the room's own description holds, is scenery;
      // the game's event lines are one sentence each)
      const scenery = isScenery(line, this.d.mapper().current?.desc);
      const hit = scenery ? undefined : (content ? EVENT_RES.find(r => r.test(line.trim())) : this.stopRes.find(r => r.test(line))) ?? (isBlowAtScar(line) ? /combat/ : undefined); // (a blow at him, even a miss: a fight)
      const npcReply = !!this.talk && Date.now() < this.talk.until && isConversationReply(line, this.talk.target);
      // (a room's set greeting to whoever walks through, not someone turning to him: "As you pass the gate, the wise
      // magical male human tells you:" at Gelan's gate, every time, 2026-12-20)
      const passing = /^(?:>\s*)*(?:As|When|While) you (?:pass|enter|walk|step|arrive|come|go)\b/i.test(line.trim());
      if (hit && !npcReply && !passing) {
        if (this.waiting) this.waiting.stopLine = line;
        this.pause(`the game said "${line.trim().slice(0, 120)}".`);
      }
    }
  }

  /** The mapper saw the game finish answering command `id`. */
  onClosed(id: number) { if (this.waiting?.id === id && !this.waiting.until) this.waiting.resolve(); }

  // ---------------------------------------------------------------- requests from Claude

  /** Exploring, the player pressed Stop: finish the room Claude was in (`room`), then stop. */
  private stopAfter: { room: string | null; told: boolean } | null = null;
  /** Claude was told to stop after a room, then the player took it back: tell it to carry on. */
  private carryOnNote = false;
  setStopAfterRoom(on: boolean, ended = false) {
    if (ended) { this.stopAfter = null; this.carryOnNote = false; clearTimeout(this.stopTimer); return; }
    if (on) this.stopAfter = { room: this.d.mapper().current?.id ?? null, told: false };
    else { if (this.stopAfter?.told) this.carryOnNote = true; this.stopAfter = null; clearTimeout(this.stopTimer); }
  }
  private stopTimer: ReturnType<typeof setTimeout> | undefined;

  async handle(method: string, p: Record<string, unknown>): Promise<unknown> {
    if (this.hinting && PLAYING_TOOLS.has(method)) throw new Error('This is a hint: don\'t play or move Scar. Look things up (get_quest, find_connections, get_transcript, locate_clue, search_map, get_room) and answer in a few words.');
    if (this.background && PLAYING_TOOLS.has(method)) throw new Error('Not during this job (background connections or /maintain): it works only from what is saved. Send no game commands and don\'t ask the player anything.');
    const sa = this.stopAfter;
    if (sa) {
      // the boundary: leaving the room (or being past it already)
      const m = this.d.mapper();
      const cmd = String(p.command ?? '');
      const moving = method === 'send_command' && (isStdDir(normalizeDir(cmd)) || cmd.trim().toLowerCase() in (m.current?.exits ?? {}) || isEnterCmd(cmd) || !!transitKind(cmd));
      const leaving = ['walk_to', 'take_me_to', 'board_ship', 'nearest_unexplored'].includes(method) || moving;
      const left = method === 'send_command' && sa.room !== null && m.current?.id !== sa.room;
      if (leaving || left) {
        sa.told = true;
        // it has had its chance to report: end the run if it carries on regardless
        clearTimeout(this.stopTimer);
        this.stopTimer = setTimeout(() => { if (this.stopAfter) this.d.endRun?.(); }, 45_000);
        (this.stopTimer as unknown as { unref?: () => void }).unref?.();
        throw new Error('Stopping: the player pressed Stop, so you go no further than the room you were describing. If you haven\'t written it up yet, do that now (set_room_summary); then end your turn with a short report of what this session explored. Don\'t move or start another room.');
      }
    }
    // exploring, walking on from a room: its herbs searched first (twice if the first found some), then its picture asked for
    // (walking on: walk_to, or a step by send_command once the room is written up; a step before then, "enter cave"
    // while looking round the room, isn't leaving it)
    const stepCmd = String(p.command ?? '').trim().toLowerCase();
    const hereNow = this.d.mapper().current;
    const stepping = method === 'send_command' && !!hereNow && (isStdDir(normalizeDir(stepCmd)) || stepCmd in hereNow.exits || isEnterCmd(stepCmd))
      && ['described', 'nothing'].includes(exploreStatus(hereNow));
    // (take_me_to is the player's own errand, "take me to…", never the explorer's walking: a follow-up after an explore
    // still runs as one, and holding the trip for a herb search had Claude searching a house in Gont Port, 2026-12-23)
    const walkingOn = this.exploring && (method === 'walk_to' || stepping);
    if (walkingOn) {
      const here = this.d.mapper().current;
      const owed = here ? this.herbsOwed(here) : null;
      if (owed) throw new Error(owed);
    }
    const herbCmd = this.exploring && method === 'send_command' && /^\s*search\b.*\bherbs?\b/i.test(String(p.command ?? ''));
    const herbRoom = herbCmd ? this.d.mapper().current ?? undefined : undefined;
    const finds = (r?: Room) => Object.values(r?.herbs?.found ?? {}).reduce((n, f) => n + f.n, 0);
    const herbBefore = finds(herbRoom);
    const out = await this.handleInner(method, p);
    if (herbRoom) {
      // (what was found is filed on the room by herbSearched as the reply comes in: one more find, a herb found)
      const s = this.herbSearches.get(herbRoom.id) ?? { n: 0, found: false };
      s.n++; if (finds(this.d.mapper().data.rooms[herbRoom.id]) > herbBefore) s.found = true;
      this.herbSearches.set(herbRoom.id, s);
    }
    if (out && typeof out === 'object' && !Array.isArray(out)) {
      const o = out as Record<string, unknown>;
      if (this.stopAfter && !this.stopAfter.told) {
        this.stopAfter.told = true;
        o.stop_requested = 'The player pressed Stop: finish describing the room you are in (the rest of the room routine: what is left to examine or ask, test_exits, probe_exits, set_room_summary), then end your turn with a short report. Don\'t go to another room.';
      } else if (this.carryOnNote) {
        this.carryOnNote = false;
        o.carry_on = 'The player changed their mind: don\'t stop after this room. Carry on exploring as before.';
      }
    }
    return out;
  }

  private async handleInner(method: string, p: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'status': return this.statusInfo();
      case 'send_command':
        // Guiding: the player does everything in the room; Claude only moves them on (guide_step / walk_to).
        if (this.guiding && !this.driving) throw new Error('While guiding, you don\'t send game commands: the player does every step themselves (unless they ask you to do something for them: then take_wheel first). Give them the next step with guide_step (it walks them to the next room when the step happens elsewhere). To learn something, use what we already know (get_room, get_transcript, search_map, locate_clue), or make finding it out their next step.');
        return this.batched(String(p.command ?? ''), () => this.sendMove(String(p.command ?? ''), false, p.reading === true));
      case 'get_room': return this.roomInfo(p.room_id ? String(p.room_id) : undefined);
      case 'nearest_unexplored': {
        const m = this.d.mapper();
        const lim = Math.max(1, Math.min(20, Number(p.limit) || 5));
        // the nearest work first, whatever it is: a room not described, an exit not linked, or a described room due
        // another look (its text changed, or a skill that stood in the way has improved). Nearest first: walking far
        // past work next door wastes the player's time.
        const isNew = (r: Room) => ['none', 'partial'].includes(exploreStatus(r)) || untestedExits(r).length > 0;
        const isDue = (r: Room) => !!this.d.stale && this.d.stale(r).length > 0;
        const all = m.nearest(r => !yes(r, 'dangerous') && (isNew(r) || isDue(r)), lim, true);
        const due = all.filter(n => !isNew(n.room));
        const cur = m.current;
        const curDue = cur && this.d.stale ? this.d.stale(cur) : [];
        return {
          zone: m.zoneTitle(m.zoneOf()),
          here: cur ? { status: exploreStatus(cur), untested_exits: untestedExits(cur), ...(!cur.herbs && this.d.mapper().zone(cur.zone)?.kind !== 'ship' ? { herbs: 'not searched yet: search here for herbs (room routine step 7a)' } : {}), ...(curDue.length ? { due_another_look: curDue, first: 'This room is due another look: refresh it before walking anywhere.' } : {}) } : undefined,
          rooms: all.map(n => isNew(n.room)
            ? { id: n.room.id, name: n.room.name, status: exploreStatus(n.room), untested_exits: untestedExits(n.room).length || undefined, steps: n.path.length, path: describePath(n.path) }
            : { id: n.room.id, name: n.room.name, status: 'due another look', why: this.d.stale!(n.room), previous_write_up: n.room.summary?.slice(0, 600), steps: n.path.length, path: describePath(n.path) }),
          order: 'Nearest first. Take them in this order (the first one, unless the player said otherwise): don\'t walk past nearer work to reach farther.',
          ...(due.length ? { due_note: 'A room "due another look" is described already, but something has changed (its text, or a skill that stood in the way has improved). Refresh it, don\'t redo it: read its previous write-up, retry what stood in the way, examine what the changed text names, search again, then set_room_summary with the updated write-up.' } : {}),
          note: all.length ? 'Only rooms in this zone (reachable on foot). Go there with walk_to, but only if the player asked you to explore.' : 'Nothing left in this zone: every room reachable on foot is described and every listed exit is linked.',
        };
      }
      case 'search_map': {
        const q = String(p.query ?? '').trim();
        if (!q) throw new Error('query is empty.');
        const m = this.d.mapper();
        const dist = m.distances();
        const hits = this.d.search(q, Math.max(1, Math.min(30, Number(p.limit) || 10)));
        return {
          query: q,
          results: hits.map(h => {
            const r = m.data.rooms[h.roomId];
            const path = dist.get(h.roomId);
            return {
              room_id: r.id, room: r.name, area: r.area, exploration: exploreStatus(r),
              walk: path ? (path.length ? describePath(path) : 'you are here') : 'no known path from here',
              matches: h.matches.map(x => ({ in: x.label, text: x.snippet })),
            };
          }),
          quests: this.d.quests().search(q, 5).map(h => ({ quest_id: h.quest.id, quest: this.d.quests().label(h.quest), status: h.quest.status, matched: h.matched })),
          quest_completions: (c => c.length ? c.map(x => ({ completion_id: x.id, quest_id: x.questId, room: x.roomName, text: x.text })) : undefined)(this.d.quests().searchCompletions(q, 3)),
          books: this.d.library ? this.d.library().search(q, 5).map(h => ({ book_id: h.book.id, title: h.book.title, domain: h.book.domain, subject: h.book.subject, found_in: h.book.roomName, text: h.snippet })) : undefined,
          note: hits.length ? 'Snippets are shortened: use get_room or get_transcript for the full text.' : 'No matches. Try other words or synonyms (e.g. key / keyhole / lock).',
        };
      }
      case 'get_transcript': {
        const r = this.target(p.room_id);
        const all = this.d.transcript(r.id);
        const q = p.contains ? String(p.contains).toLowerCase() : '';
        const list = q ? all.filter(e => e.cmd.toLowerCase().includes(q) || e.reply.toLowerCase().includes(q)) : all;
        const limit = Math.max(1, Math.min(100, Number(p.limit) || 40));
        return { room_id: r.id, room: r.name, total: all.length, entries: list.slice(-limit).map(e => ({ command: e.cmd, reply: e.reply, by: e.by, at: e.at })) };
      }
      case 'list_books': {
        const lib = this.lib();
        const q = String(p.query ?? '').trim();
        const domain = String(p.domain ?? '').trim().toLowerCase(), subject = String(p.subject ?? '').trim().toLowerCase();
        const keep = (b: { domain: string; subject: string }) => (!domain || b.domain.toLowerCase() === domain) && (!subject || b.subject.toLowerCase() === subject);
        const limit = Math.max(1, Math.min(200, Number(p.limit) || 50));
        const rows = q ? lib.search(q, 200).filter(h => keep(h.book)).map(h => ({ b: h.book, snippet: h.snippet })) : lib.all.filter(keep).map(b => ({ b, snippet: undefined as string | undefined }));
        return {
          domains: lib.tree().map(d => ({ domain: d.domain, subjects: d.subjects.map(s => `${s.subject} (${s.books.length})`) })),
          books: rows.slice(0, limit).map(({ b, snippet }) => ({ book_id: b.id, title: b.title, author: b.author, domain: b.domain, subject: b.subject, found_in: b.roomName, room_id: b.roomId, summary: b.summary, pages: b.pages.length, characters: lib.text(b).length, matching_text: snippet })),
          total: rows.length,
          suggested_subjects: SUBJECTS,
        };
      }
      case 'get_book': {
        const b = this.lib().get(String(p.book_id ?? ''));
        if (!b) throw new Error('No such book. list_books shows the ids.');
        const dist = b.roomId ? this.d.mapper().distances().get(b.roomId) : undefined;
        const ps = passages(b);
        if (p.passage !== undefined) {
          const one = ps.find(x => x.n === Number(p.passage));
          if (!one) throw new Error(`That book has passages 1 to ${ps.length}.`);
          return { book_id: b.id, title: b.title, passage: one.ref, page: one.page, text: one.text };
        }
        return { ...b, text: this.lib().text(b), pages: undefined, passages: ps.length, passage_refs: `passage:${b.id}#1 … passage:${b.id}#${ps.length} (paragraphs in reading order; get_book with passage: n shows one)`,
          connections: this.connectionsOf(`book:${b.id}`), walk_to_where_it_was_found: dist ? (dist.length ? describePath(dist) : 'you are here') : undefined };
      }
      case 'save_book': return this.saveBook(p);
      case 'find_connections': return this.findConnections(p);
      case 'link': {
        const { links, cor } = this.conn();
        const from = this.ref(p.from), to = this.ref(p.to);
        const kind = String(p.kind ?? 'related') as LinkKind;
        if (!LINK_KINDS.includes(kind)) throw new Error(`kind must be one of: ${LINK_KINDS.join(', ')}.`);
        for (const r of [from, to]) if (!cor.exists(r)) throw new Error(`Nothing called "${r}". Refs look like quest:sparkle-12, room:<id>, book:<id>, passage:<book id>#<n>, question:<n> or name:<text>.`);
        const evidence = p.evidence ? String(p.evidence).trim() : '';
        if (!evidence && kind !== 'related' && kind !== 'located_in') throw new Error('Give the evidence: the exact words (from the book, the NPC or the room) that show this connection.');
        const l = links.add({ a: from, b: to, kind, evidence: evidence || undefined, source: p.source ? String(p.source) : undefined, note: p.note ? String(p.note) : undefined, by: 'claude' });
        return { ok: true, link_id: l.id, from: cor.title(from), kind, to: cor.title(to) };
      }
      case 'update_link': {
        const { links } = this.conn();
        const status = String(p.status);
        if (status !== 'confirmed' && status !== 'dismissed') throw new Error('status must be "confirmed" or "dismissed".');
        const l = links.setStatus(String(p.link_id ?? ''), status, 'claude');
        if (p.evidence) { l.evidence = String(p.evidence); }
        return { ok: true, link_id: l.id, status: l.status };
      }
      case 'add_question': {
        const { links, cor } = this.conn();
        const about = (Array.isArray(p.about) ? p.about : []).map(x => this.ref(x));
        if (p.room_id !== undefined || !about.length) { const r = this.d.mapper().current; const room = p.room_id ? this.target(p.room_id) : r; if (room) about.push(`room:${room.id}`); }
        for (const r of about) if (!cor.exists(r)) throw new Error(`Nothing called "${r}".`);
        const q = links.ask(String(p.question ?? ''), about, 'claude');
        return { ok: true, question_id: q.id, about: q.about.map(r => cor.title(r)), possible_answers: this.offer(q.id, 5) };
      }
      case 'answer_question': {
        const { links, cor } = this.conn();
        const status = p.dropped === true ? 'dropped' : 'answered';
        const q = links.answer(String(p.question_id ?? ''), String(p.answer ?? ''), status);
        if (p.source) {
          const src = this.ref(p.source);
          if (!cor.exists(src)) throw new Error(`Nothing called "${src}".`);
          links.add({ a: src, b: q.id, kind: 'answers', evidence: p.evidence ? String(p.evidence) : undefined, by: 'claude' });
        }
        return { ok: true, question_id: q.id, status: q.status };
      }
      case 'list_questions': {
        const { links, cor } = this.conn();
        const status = String(p.status ?? 'open');
        const list = links.questions.filter(q => status === 'all' || q.status === status);
        return { questions: list.map(q => ({ question_id: q.id, question: q.text, status: q.status, about: q.about.map(r => ({ ref: r, title: cor.title(r) })), answer: q.answer })) };
      }
      case 'list_suggestions': {
        const { links, cor } = this.conn();
        const all = links.suggested;
        const offset = Math.max(0, Number(p.offset) || 0), limit = Math.max(1, Math.min(50, Number(p.limit) || 20));
        const side = (r: string) => ({ ref: r, title: cor.title(r), text: r.startsWith('passage:') ? (cor.text(r) ?? '').replace(/\s+/g, ' ').slice(0, 600) : undefined });
        return {
          total: all.length, offset,
          suggestions: all.slice(offset, offset + limit).map(l => ({ link_id: l.id, a: side(l.a), b: side(l.b), shared_words: l.shared })),
          note: 'For each: link the real ones (right kind, exact evidence quoted from the passage, room or quest), update_link "dismissed" for the rest. Decided ones drop off this list, so the next call shows the next batch.',
        };
      }
      case 'wait_for_player': return this.waitForPlayer(p);
      case 'guide_step': return this.guideStep(p);
      case 'take_wheel': return this.takeWheel(p);
      case 'locate_clue': {
        const text = String(p.text ?? '').trim();
        if (!text) throw new Error('Give the clue: the game\'s exact words.');
        const except = p.except_room_id ? String(p.except_room_id) : this.d.mapper().current?.id;
        const words = this.d.keyTerms?.(text, 5, except) ?? [];
        const rooms = this.alreadyKnown(text, except) ?? [];
        return {
          searched_for: words,
          rooms,
          note: rooms.length ? 'Rooms we know that match the clue (by its rarest words), nearest good matches first. Check the likeliest with get_room, walk the player there with walk_to (never write out the moves for them), then give the step.'
            : 'Nothing we know matches the clue\'s words. Try search_map with synonyms, or make it a discovery step.',
        };
      }
      case 'offer_quests': {
        const list = Array.isArray(p.quests) ? p.quests as Record<string, unknown>[] : [];
        if (!list.length) throw new Error('Give the quests to offer.');
        const qb = this.d.quests();
        const dist = this.d.mapper().distances();
        const out = list.slice(0, 5).map((x, i) => {
          const q = qb.get(String(x.quest_id ?? ''));
          if (!q) throw new Error(`No quest "${x.quest_id}". list_quests shows the ids.`);
          if (qb.isBlocked(q) && !qb.needsRecheck(q)) throw new Error(`"${qb.label(q)}" is blocked (${q.blocked!.map(b => b.reason).join('; ')}): offer another quest instead.`);
          const steps = questSteps(q, dist);
          return { quest_id: q.id, title: qb.title(q), why: String(x.why ?? ''), start: String(x.start ?? ''), confidence: x.confidence ? String(x.confidence) : undefined, steps, rank: i };
        })
          // nearest to Scar first, whatever order they came in (Claude's order breaks ties)
          .sort((a, b) => (a.steps ?? Infinity) - (b.steps ?? Infinity) || a.rank - b.rank)
          .map(({ rank: _rank, steps, ...c }) => ({ ...c, start: c.start && steps !== undefined && !/\bsteps?\b/.test(c.start) ? `${c.start} (${steps === 0 ? 'here' : `${steps} step${steps === 1 ? '' : 's'}`})` : c.start || (steps !== undefined ? `${steps} steps away` : '') }));
        if (!this.d.offerQuests) throw new Error('This ScottMud version can\'t show quest choices.');
        this.d.offerQuests(out);
        return { ok: true, shown: out.length, note: 'The player sees these as a list to pick from with the arrow keys. End your turn now with one short line; when they pick one, you\'ll be asked to guide them through it.' };
      }
      case 'find_name': {
        const { cor } = this.conn();
        const n = cor.name(String(p.name ?? ''));
        return { name: n.name, mentioned_in: n.mentions.slice(0, 40), total: n.mentions.length };
      }
      case 'list_quests': {
        const qb = this.d.quests();
        const status = p.status ? String(p.status) : '';
        const q = p.query ? String(p.query).trim() : '';
        const limit = Math.max(1, Math.min(200, Number(p.limit) || 100));
        const zone = p.zone ? qb.zone(String(p.zone)) : undefined;
        if (p.zone && !zone) throw new Error(`No zone "${p.zone}". Known zones: ${qb.zones.map(z => z.name).join(', ') || 'none yet'}.`);
        let list: Quest[] = q ? qb.search(q, 500).map(h => h.quest) : qb.all;
        if (zone) list = list.filter(x => x.zone === zone.id);
        if (status === 'open') list = list.filter(x => x.status !== 'solved');
        else if (status) list = list.filter(x => shownStatus(x) === status);
        // blocked quests (too weak, a skill not learnt…) aren't candidates: left out unless asked for,
        // except ones flagged to look at again (something changed)
        const blockedOut = p.include_blocked === true || status === 'blocked' ? [] : list.filter(x => qb.isBlocked(x) && !qb.needsRecheck(x));
        if (blockedOut.length) { const out = new Set(blockedOut); list = list.filter(x => !out.has(x)); }
        // nearness from Scar comes first: walking steps to the quest's nearest known room
        const dist = this.d.mapper().distances();
        const steps = new Map(list.map(x => [x.id, questSteps(x, dist)]));
        const far = (id: string) => steps.get(id) ?? Infinity;
        if (!q) list.sort((a, b) => far(a.id) - far(b.id) || a.zone.localeCompare(b.zone) || (Number(a.number) - Number(b.number)) || 0);
        const out = {
          total_known: qb.all.length,
          // how to work an orb only matters standing at it
          zones: qb.zones.map(z => { const here = !!z.orbRoomId && z.orbRoomId === this.d.mapper().current?.id;
            return { zone: z.name, ...qb.counts(z.id), orb: z.orb, orb_room_id: z.orbRoomId, orb_room: z.orbRoomName, usage: here ? z.usage : undefined, notes: here ? z.notes : undefined, listed_at: z.listedAt }; }),
          quests: list.slice(0, limit).map(x => ({
            quest_id: x.id, zone: qb.zoneName(x), number: x.number, name: x.name, alias: x.alias, status: shownStatus(x),
            hint: x.hints.map(h => h.text).join(' / ') || undefined,
            summary: x.summary, leads: x.leads.length,
            steps_away: steps.get(x.id) ?? 'no known room for it on the map, or no walking route from here',
            blocked: x.blocked?.length ? x.blocked.map(b => `${b.kind}${b.what ? ` (${b.what})` : ''}: ${b.reason}${b.recheck ? ` [look again: ${b.recheck.why}]` : ''}`) : undefined,
          })),
          blocked_left_out: blockedOut.length ? `${blockedOut.length} blocked quests left out (include_blocked: true to see them).` : undefined,
          note: qb.all.length ? 'get_quest gives the full record with every lead.' : 'No quests known yet. Discover them at a quest orb (the player walks there).',
        };
        if (this.sentBefore(`list_quests:${JSON.stringify([zone?.id, status, q, limit])}`, out, p.fresh))
          return { unchanged: 'Same as the list_quests result you already have in this conversation (nothing has changed). Use that one; pass fresh: true only if you can no longer see it.' };
        return out;
      }
      case 'get_quest': {
        const qb = this.d.quests();
        const x = qb.get(String(p.quest_id ?? ''));
        if (!x) throw new Error(`No quest with id "${p.quest_id}". list_quests shows the ids.`);
        this.touchQuest(x.id);
        const dist = this.d.mapper().distances();
        const walk = (roomId?: string) => { if (!roomId) return undefined; const d = dist.get(roomId); return d ? (d.length ? describePath(d) : 'you are here') : 'no known path from here'; };
        const rec = {
          quest_id: x.id, zone: qb.zoneName(x), number: x.number, name: x.name, alias: x.alias, status: shownStatus(x),
          status_under_blocker: shownStatus(x) === 'blocked' ? x.status : undefined, listing: x.listing,
          orb_room: x.orbRoomId ? { id: x.orbRoomId, name: x.orbRoomName } : undefined,
          hints: x.hints.map(h => h.text), summary: x.summary,
          leads: x.leads.map(l => ({ lead_id: l.id, kind: l.kind, text: l.text, room_id: l.roomId, room: l.roomName, evidence: l.evidence, source: l.source })),
          // what the game said when it was solved, word for word (phrases later quests may ask for)
          solved_with: (c => c.length ? c.map(x => ({ completion_id: x.id, at: x.at, room: x.roomName, text: x.text })) : undefined)(qb.completionsFor(x.id)),
          connections: this.connectionsOf(`quest:${x.id}`),
          guides: (g => g?.length ? g.map(({ guide, likely }) => ({ guide_id: guide.id, title: guide.title, match: likely ? 'likely' : 'certain' })) : undefined)(this.d.guides?.().forQuest(x.id)),
          blocked: x.blocked?.length ? x.blocked.map(b => ({ blocker_id: b.id, kind: b.kind, what: b.what, reason: b.reason, evidence: b.evidence, scar_then: b.baseline, scar_now: this.d.blockerBaseline?.(b.kind, b.what), look_again: b.recheck?.why })) : undefined,
        };
        // the walking paths change as the player moves, the record itself only when something is learnt
        const walks = Object.fromEntries(x.leads.filter(l => l.roomId).map(l => [l.id, walk(l.roomId)]));
        if (this.sentBefore(`quest:${x.id}`, rec, p.fresh))
          return { quest_id: x.id, unchanged: 'Nothing new since the get_quest result you already have in this conversation: use that one (pass fresh: true only if you can no longer see it). The walks from where the player is now:', walks };
        return { ...rec, leads: rec.leads.map(l => ({ ...l, walk: walks[l.lead_id] })) };
      }
      case 'find_guides': {
        const G = this.guideBook(), qb = this.d.quests();
        const quest = String(p.quest_id ?? '').trim(), q = String(p.query ?? '').trim();
        if (quest && !qb.get(quest)) throw new Error(`No quest with id "${quest}". list_quests shows the ids.`);
        const list = quest ? G.forQuest(quest).map(x => x.guide) : G.search(q, String(p.zone ?? ''), Math.max(1, Math.min(300, Number(p.limit) || 20)));
        return {
          site: G.data!.site, entries: G.all.length,
          guides: list.map(g => ({ guide_id: g.id, title: g.title, zones: g.zones, section: g.section, lines: g.text.split('\n').length,
            quests: g.quests.map(x => ({ quest_id: x.id, quest: qb.get(x.id) ? qb.label(qb.get(x.id)!) : undefined, match: x.likely ? 'likely' : 'certain' })) })),
          other_pages: quest || q ? undefined : G.data!.pages,
          note: list.length ? undefined : quest ? 'No guide entry is matched to this quest. Try query with words from its hint: names, places, things.' : 'Nothing in the guides has those words.',
        };
      }
      case 'get_guide': {
        const g = this.guide(p.guide_id);
        return { guide_id: g.id, title: g.title, zones: g.zones, section: g.section, quests: g.quests, url: g.url, text: g.text };
      }
      case 'post_guide': {
        const g = this.guide(p.guide_id);
        if (!this.d.postGuide) throw new Error('This ScottMud can\'t post guides.');
        this.d.postGuide(g);
        return { posted: g.id, title: g.title, quests: g.quests, text: g.text, note: 'The player now has this text in the chat, word for word: don\'t repeat it.' };
      }
      case 'save_quest': {
        const cur = this.d.mapper().current;
        const orbRoom = p.orb_room_id ? this.target(p.orb_room_id) : cur;
        const str = (k: string) => (p[k] === undefined || p[k] === null ? undefined : String(p[k]));
        const { quest, created } = this.d.quests().save({
          quest_id: str('quest_id'), zone: str('zone'), number: str('number'), name: str('name'), alias: str('alias'), status: str('status'), listing: str('listing'),
          hint: str('hint'), summary: str('summary'), source: str('source'),
          orbRoom: orbRoom ? { id: orbRoom.id, name: orbRoom.name } : undefined, // only used if the quest has no orb yet
        });
        this.touchQuest(quest.id);
        return { ok: true, created, quest_id: quest.id, label: this.d.quests().label(quest), status: quest.status, hints: quest.hints.length,
          possible_connections: p.hint || p.summary ? this.offer(`quest:${quest.id}`, 5) : undefined };
      }
      case 'add_quest_lead': {
        const kind = (LEAD_KINDS as string[]).includes(String(p.kind)) ? p.kind as LeadKind : 'clue';
        const room = p.room_id ? this.target(p.room_id) : null;
        const lead = this.d.quests().addLead(String(p.quest_id ?? ''), {
          kind, text: String(p.text ?? ''), roomId: room?.id, roomName: room?.name,
          evidence: p.evidence ? String(p.evidence) : undefined, source: p.source ? String(p.source) : undefined, by: 'claude',
        });
        const q = this.d.quests().get(String(p.quest_id))!;
        this.touchQuest(q.id);
        return { ok: true, lead_id: lead.id, quest: this.d.quests().label(q), leads_on_quest: q.leads.length, possible_connections: this.offer(`quest:${q.id}`, 4) };
      }
      case 'list_quest_completions': {
        const qb = this.d.quests();
        const all = qb.completions.filter(c => !p.unassigned_only || !c.questId);
        const want = p.query ? new Set(qb.searchCompletions(String(p.query), 50).map(c => c.id)) : null;
        return { completions: all.filter(c => !want || want.has(c.id)).reverse().slice(0, 30).map(c => ({
          completion_id: c.id, at: c.at, room: c.roomName, quest_id: c.questId, quest: c.questId && qb.get(c.questId) ? qb.label(qb.get(c.questId)!) : undefined, text: c.text,
        })), total: qb.completions.length };
      }
      case 'attach_quest_completion': {
        const qb = this.d.quests();
        const c = qb.attachCompletion(String(p.completion_id ?? ''), p.quest_id ? String(p.quest_id) : null);
        this.touchQuest(c.questId);
        return { ok: true, completion_id: c.id, quest_id: c.questId, quest: c.questId ? qb.label(qb.get(c.questId)!) : undefined, note: c.questId ? 'Attached, and the quest is marked solved.' : 'Detached.' };
      }
      case 'block_quest': {
        const qb = this.d.quests();
        const id = String(p.quest_id ?? '');
        const kind = String(p.kind ?? 'other') as BlockKind;
        const what = p.what ? String(p.what) : undefined;
        const b = qb.block(id, { kind, what, reason: String(p.reason ?? ''), evidence: p.evidence ? String(p.evidence) : undefined, source: p.source ? String(p.source) : undefined,
          baseline: this.d.blockerBaseline?.(kind, what), by: 'claude' });
        this.d.notice(`Quest blocked: ${qb.label(qb.get(id)!)} (${b.reason}).`);
        return { ok: true, blocker_id: b.id, baseline: b.baseline, note: 'ScottMud watches for this changing (stats, training, items, the quest it waits on…) and flags the quest to look at again. It won\'t be offered in /quests while blocked.' };
      }
      case 'unblock_quest': {
        const qb = this.d.quests();
        const id = String(p.quest_id ?? '');
        if (!qb.get(id)) throw new Error(`No quest with id "${id}".`);
        if (p.still_blocked === true) { qb.stillBlocked(id, p.blocker_id ? String(p.blocker_id) : undefined, (b => b ? this.d.blockerBaseline?.(b.kind, b.what) : undefined)(qb.get(id)!.blocked?.find(x => !p.blocker_id || x.id === String(p.blocker_id)))); return { ok: true, still_blocked: true }; }
        const n = qb.unblock(id, p.blocker_id ? String(p.blocker_id) : undefined);
        return { ok: n > 0, cleared: n, blocked: qb.isBlocked(qb.get(id)!) };
      }
      case 'remove_quest_lead': {
        const ok = this.d.quests().removeLead(String(p.quest_id ?? ''), String(p.lead_id ?? ''));
        if (!ok) throw new Error('No such quest or lead.');
        return { ok };
      }
      case 'save_quest_source': {
        const r = this.target(p.room_id);
        const orb = String(p.orb ?? '').trim(), usage = String(p.usage ?? '').trim(), zoneName = String(p.zone ?? '').trim();
        if (!orb || !usage || !zoneName) throw new Error('zone, orb and usage are required.');
        const z = this.d.quests().saveZone({ zone: zoneName, orb, usage, notes: p.notes ? String(p.notes) : undefined, roomId: r.id, roomName: r.name });
        return { ok: true, zone: z.name, zone_id: z.id, room: r.id, quests_known_in_zone: this.d.quests().counts(z.id).total };
      }
      case 'get_output': return { lines: this.recent.slice(-Math.max(1, Math.min(300, Number(p.lines) || 40))) };
      case 'record_finding': return this.recordFinding(p);
      case 'test_exits':
        if (this.guiding && !this.driving) throw new Error('Not while guiding: the player is playing.');
        return this.testExits();
      case 'probe_exits':
        if (this.guiding && !this.driving) throw new Error('Not while guiding: the player is playing. Give them the next step with guide_step (or take_wheel if they asked you to do it).');
        return this.probeExits(p);
      case 'walk_to': return this.walkTo(p);
      case 'board_ship':
        if (this.guiding && !this.driving) throw new Error('Not while guiding: the player is playing.');
        return this.boardShip(p);
      case 'wait_for_game': return this.waitForGame(p);
      case 'take_me_to': {
        if (!this.d.takeMeTo) throw new Error('This ScottMud version can\'t do travel mode.');
        if (!this.d.connected()) throw new Error('Scar isn\'t in the game (not connected or not logged in), so he can\'t be taken anywhere. Tell the player to connect and log in first.');
        let r = this.target(p.room_id);
        // a room only a ship reaches, in a place that can be walked to: go on foot to the room nearest it
        const alt = this.footAlternative(r.id);
        const asked = r;
        if (alt) r = alt.room;
        const res = this.d.takeMeTo(r.id);
        if (!res.ok) return { started: false, problem: res.problem, hint: 'If the place is across the sea and no ship to it is on the map yet, offer to take the player there by hand: walk_to the dock, board_ship, wait_for_game aboard, disembark.' };
        return { started: true, to: { id: r.id, name: r.short || r.name, zone: res.zone }, plan: res.plan,
          instead_of: alt ? `${roomTitle(asked)} (only a ship reaches it): going on foot to the nearest room there, since not taking a ship is always preferred. Tell the player.` : undefined,
          note: 'Travel mode is on: ScottMud is taking the player there itself (ships and tickets included) and will chime when they arrive. Tell them in one line where they are going, then end your turn: send no commands meanwhile.' };
      }
      case 'list_zones': return this.listZones(p);
      case 'place_submap_tile': {
        const m = this.d.mapper();
        const id = p.zone_id ? String(p.zone_id) : m.current?.zone;
        const z = id ? m.zone(id) : undefined;
        if (!z || z.kind !== 'interior') throw new Error('Give the zone_id of a sub-map (list_zones shows them, with where each tile sits).');
        const at = m.tileBesideDoor(z.id);
        if (!at) throw new Error('That sub-map has no door on the map it belongs to, so there is nowhere to put its tile.');
        return { ok: true, sub_map: m.zoneTitle(z), tile: { x: at.x, y: at.y, level: at.z }, on: m.zoneTitle(z.parent) };
      }
      case 'list_conversations': return this.listConversations(p);
      case 'get_conversation': return this.getConversation(p);
      case 'file_conversation': {
        const C = this.convs();
        const c = C.file(String(p.conversation_id ?? ''), String(p.summary ?? ''));
        if (!c.filed?.summary) throw new Error('Give the summary: what was said and done that matters.');
        // (the summary on each person's file, so their card shows what passed between them and Scar)
        const P = this.d.players?.();
        const noted: string[] = [];
        if (P) for (const id of c.personIds) { const x = P.find(id); if (x && !x.notes.some(n => n.source === `conversation ${c.id}`)) { P.note(x.id, c.filed.summary, 'interaction', 'claude', `conversation ${c.id}`, c.roomId); noted.push(P.label(x)); } }
        return { ok: true, conversation_id: c.id, noted_on: noted };
      }
      case 'save_lore': {
        const L = this.d.lore?.();
        if (!L) throw new Error('Lore isn\'t available.');
        const about = Array.isArray(p.about) ? p.about.map(String) : typeof p.about === 'string' ? String(p.about).split(/\s*[,;]\s*/) : [];
        const e = L.save({ topic: String(p.topic ?? ''), text: String(p.text ?? ''), about, saidBy: p.said_by ? String(p.said_by) : undefined, conversation: p.conversation_id ? String(p.conversation_id) : undefined, hearsay: p.hearsay !== false });
        return { ok: true, lore_id: e.id, entries: L.all.length };
      }
      case 'game_command': {
        const G = this.d.gameVerbs?.();
        if (!G) throw new Error('Command knowledge isn\'t available.');
        const v = String(p.verb ?? '').trim();
        if (v) return G.describe(v);
        const groups: Record<string, string[]> = {};
        for (const [k, c] of Object.entries(GENESIS_COMMANDS)) (groups[c.group] ??= []).push(k);
        const learnt = Object.keys(G.data.accepted).filter(k => G.status(k) === 'game' && !GENESIS_COMMANDS[k]);
        return { mudlib: groups, learnt_from_play: learnt, note: 'mudlib: every player has these everywhere. learnt_from_play: added by rooms or objects (only understood where those are). game_command with a verb gives its forms.' };
      }
      case 'list_lore': {
        const L = this.d.lore?.();
        if (!L) throw new Error('Lore isn\'t available.');
        const hits = L.search(String(p.query ?? ''));
        return { count: hits.length, lore: hits.slice(-Number(p.limit ?? 60)).map(x => ({ lore_id: x.id, topic: x.topic, text: x.text, about: x.about, said_by: x.saidBy, hearsay: x.hearsay || undefined, at: x.at })) };
      }
      case 'npc_is_player': {
        // an NPC entry that is really a player (a player who stands about, misread): its talk goes to their file, the entry goes
        const N = this.d.npcs?.();
        const P = this.dossier();
        if (!N) throw new Error('The Codex\'s NPCs aren\'t available.');
        const n = N.all.find(x => x.id === String(p.npc_id ?? ''));
        if (!n) throw new Error(`No NPC ${p.npc_id}. find_npc shows them.`);
        const who = P.find(String(p.player ?? '')) ?? (n.name ? P.find(n.name) : undefined);
        if (!who) throw new Error(`No one in the Codex's Players matches "${p.player}".`);
        const heard = n.talk.filter(t => t.source === 'overheard').map(t => ({ at: t.at, roomId: t.roomId, text: t.text }));
        who.heard = [...(who.heard ?? []), ...heard.filter(h => !(who.heard ?? []).some(x => x.text === h.text && x.at === h.at))].sort((a, b) => a.at.localeCompare(b.at));
        for (const d of n.descs) if (!who.descs.includes(d)) who.descs.push(d);
        if (n.name && !who.name) who.name = n.name;
        if (n.title && !who.title) who.title = n.title;
        P.update(who.id, { status: who.status === 'npc' ? 'player' : who.status }, 'claude');
        N.forget(n.id);
        return { ok: true, player_id: who.id, player: P.label(who), moved_lines: heard.length, npc_removed: n.id };
      }
      case 'list_players': return this.listPlayers(p);
      case 'get_player': return this.getPlayer(p);
      case 'list_guilds': {
        const G = this.guildStore(), q = String(p.query ?? '').trim().toLowerCase();
        const list = G.all.map(g => ({ guild_id: g.id, name: g.name, kinds: g.kinds, book: guildBook(g, this.d.library?.())?.id, about: q ? guildBook(g, this.d.library?.())?.about ?? g.about : undefined,
          members: this.dossier().all.filter(x => { const r = x.status === 'player' ? G.of(x) : null; return !!r && [...Object.values(r.by), ...r.loose].some(t => t?.guild?.id === g.id); }).map(x => x.name),
          titles_seen: G.titlesOf(g).map(t => `${t.title} (${t.who})`), notes: G.notesOf(g).map(n => n.text) }))
          .filter(g => !q || JSON.stringify(g).toLowerCase().includes(q));
        return { count: list.length, guilds: list, titles_with_no_guild: G.unplaced().map(t => `${t.title} (${t.who})`) };
      }
      case 'set_guild': {
        const G = this.guildStore(), name = String(p.guild ?? '').trim(), str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
        if (!name) throw new Error('Which guild?');
        const kind = (['occupational', 'layman', 'racial', 'craft', 'club'] as const).find(k => k === p.kind);
        let g = G.find(name) ?? G.add(name, kind, str(p.about));
        const title = str(p.title);
        if (title) {
          const was = G.data.placed.find(x => x.by === 'player' && x.title.toLowerCase() === title.toLowerCase());
          if (was && was.guild !== g.id) return { skipped: 'The player placed that title by hand: left as it is.', guild: G.get(was.guild)?.name };
          g = G.place(title, g.id, 'claude');
        }
        const note = str(p.note);
        if (note) G.note(g.id, note, 'claude');
        return { ok: true, guild_id: g.id, guild: g.name, titles_seen: G.titlesOf(g).map(t => t.title) };
      }
      case 'set_player_affiliations': {
        const P = this.dossier();
        const x = P.find(String(p.player ?? ''));
        if (!x) throw new Error(`No one in the Codex's Players matches "${p.player}". list_players shows who's there.`);
        if (x.affiliations?.by === 'player' && !p.overwrite) return { skipped: 'The player set these by hand: left as they are.', affiliations: x.affiliations };
        const str = (v: unknown) => v === undefined || v === null ? undefined : String(v);
        const r = P.setAffiliations(x.id, { occupational: str(p.occupational), layman: str(p.layman), racial: str(p.racial), craft: str(p.craft), other: Array.isArray(p.other) ? p.other.map(String) : undefined }, 'claude');
        return { ok: true, player: P.label(r), affiliations: r.affiliations };
      }
      case 'note_player': {
        const P = this.dossier();
        const kind = ['interaction', 'document', 'note'].includes(String(p.kind)) ? String(p.kind) as 'interaction' | 'document' | 'note' : 'note';
        const who = P.note(String(p.player ?? ''), String(p.text ?? ''), kind, 'claude', p.source ? String(p.source) : undefined, this.d.mapper().current?.id);
        return { player_id: who.id, player: P.label(who), notes: who.notes.length };
      }
      case 'update_player': {
        const P = this.dossier();
        const st = ['player', 'likely', 'suspected', 'npc'].includes(String(p.status)) ? String(p.status) as 'player' | 'likely' | 'suspected' | 'npc' : undefined;
        const who = P.update(String(p.player ?? ''), { name: p.name !== undefined ? String(p.name) : undefined, status: st }, 'claude');
        return { player_id: who.id, player: P.label(who), status: who.status };
      }
      case 'name_zone': return this.nameZone(p);
      case 'make_submap': return this.makeSubmap(p);
      case 'shift_rooms': {
        // (map repair: move rooms, and the sub-map tiles named, together by dx/dy/dz; one undo step)
        const m = this.d.mapper();
        const ids = Array.isArray(p.room_ids) ? p.room_ids.map(String) : [];
        const tiles = Array.isArray(p.tiles) ? p.tiles.map(String) : [];
        if (!m.moveRooms(ids, Number(p.dx) || 0, Number(p.dy) || 0, Number(p.dz) || 0, tiles)) throw new Error(`Can't move them: ${m.lastBlock ? `${m.lastBlock.what} is in the way (level ${m.lastBlock.z})` : 'nothing to move'}.`);
        return { ok: true, moved: ids.length, tiles: tiles.length };
      }
      case 'move_to_outer_map': {
        if (!this.exploring) throw new Error('move_to_outer_map only works while exploring a zone (/explore).');
        const m = this.d.mapper();
        const ids = Array.isArray(p.room_ids) && p.room_ids.length ? p.room_ids.map(String) : m.current ? [m.current.id] : [];
        const r = m.moveToOuterMap(ids);
        if ('problem' in r) throw new Error(r.problem);
        return { ok: true, moved: r.moved, now_on: r.to.name, note: 'They are on the outer map now, where open air belongs. Rooms you find from them go there too.' };
      }
      case 'exit_needs': {
        const m = this.d.mapper();
        const r = p.room_id ? m.data.rooms[String(p.room_id)] : m.current;
        if (!r) throw new Error(p.room_id ? `No room "${p.room_id}" on the map.` : 'ScottMud doesn\'t know which room you are in.');
        const exit = String(p.exit ?? '').trim();
        if (!exit) throw new Error('exit is required (e.g. "east").');
        const notes: string[] = [];
        if (Array.isArray(p.commands)) {
          const cmds = p.commands.map(String);
          m.setPrereq(r.id, exit, cmds);
          notes.push(cmds.length ? `going ${exit} from here sends ${cmds.map(x => `"${x}"`).join(', ')} first` : `nothing is sent before going ${exit}`);
        }
        if (Array.isArray(p.if_refused)) {
          const fb = p.if_refused.map(String);
          m.setFallback(r.id, exit, fb);
          notes.push(fb.length ? `if going ${exit} from here is refused, ScottMud sends ${fb.map(x => `"${x}"`).join(', ')} instead` : `a refused ${exit} is just refused`);
        }
        if (!notes.length) throw new Error('Give commands (done first) and/or if_refused (done instead when the move is refused).');
        return { ok: true, room_id: r.id, exit, note: `From now on (for the player and for you): ${notes.join('; ')}.` };
      }
      case 'offer_chat_shortcut': {
        const pattern = String(p.pattern ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
        const example = String(p.example ?? pattern.replace(/\*/g, 'x')).replace(/\s+/g, ' ').trim();
        if (!pattern || pattern.length > 40 || !/^[a-z0-9]/.test(pattern) || (pattern.match(/\*/g) ?? []).length > 2)
          throw new Error('Give one short game command, optionally with * for the part that changes, e.g. "look", "get *", "kill *".');
        if (!this.d.offerChatShortcut) throw new Error('This ScottMud version can\'t add chat shortcuts.');
        const answer = await this.d.offerChatShortcut(pattern, example);
        return { pattern, answer, note: answer === 'added' ? 'From now on, that command goes straight to the game when typed in this chat.'
          : answer === 'already' ? 'It is already on the list.' : 'The player declined; don\'t offer this pattern again this session.' };
      }
      case 'supply_status': {
        const sp = this.d.supplies?.();
        if (!sp) throw new Error('Supplies are not kept in this ScottMud.');
        const m = this.d.mapper();
        const d = sp.data;
        // every shop the map knows about: the ones whose saved stock shows light are suppliers too
        const known = shopKnowledge(Object.values(m.data.rooms), id => this.d.transcript(id));
        const sells = new Map<string, { sells: string[]; note?: string; how: string }>();
        for (const s of d.suppliers) sells.set(s.roomId, { sells: s.sells, note: s.note, how: 'noted' });
        for (const k of known) if (k.light && !sells.has(k.roomId)) sells.set(k.roomId, { sells: ['light (see evidence)'], note: k.evidence, how: 'from its saved stock list or write-up' });
        const trip = (id: string) => this.tripTo(id);
        const suppliers = [...sells].map(([id, s]) => { const r = m.data.rooms[id]; const t = trip(id); return { room_id: id, room: r ? roomTitle(r) : '(not on the map)', sells: s.sells, note: s.note, known_from: s.how, ...t }; })
          .sort((a, b) => a.cost - b.cost).map(({ cost, ...x }) => ({ ...x, journey_rank: Number.isFinite(cost) ? undefined : 'no known route' }));
        const without = known.filter(k => k.checked && !k.light && !sells.has(k.roomId)).map(k => ({ room_id: k.roomId, room: k.title, ...trip(k.roomId) }))
          .sort((a, b) => a.cost - b.cost).slice(0, 12).map(({ cost, ...x }) => ({ room_id: x.room_id, room: x.room, journey: x.journey }));
        const body = sp.now();
        const eats = foodPlaces(Object.values(m.data.rooms), id => this.d.transcript(id)).map(f => ({ room_id: f.roomId, room: f.title, menu: f.evidence, ...trip(f.roomId) }))
          .sort((a, b) => a.cost - b.cost).slice(0, 8).map(({ cost, ...x }) => x);
        return {
          scar: { lamp: d.lamp, lamp_lit: d.lit, lamp_low_on_oil: d.low, flasks_of_oil: d.flasks, empty_flasks: d.empties, inventory_read_at: d.checkedAt ?? 'never: send "i" to read it',
            stomach: body.stomach, fatigue: body.fatigue, constitution: body.con,
            food_carried: d.food, meals_he_can_eat: d.food ? sp.meals() : undefined },
          foods_known: Object.fromEntries(Object.entries(d.foods).map(([f, k]) => [f, k.fits ? 'fits him' : !sp.edible(f) ? 'too big for him (skip it)' : 'fine to buy'])),
          food_places: eats,
          backpack: d.pack === undefined ? 'not known yet ("i")' : d.pack === null ? 'none: buy one (critical for farming)' : { name: d.pack.name, how_to_use: d.pack.help ?? 'examine it to learn' },
          pack_places: d.pack === null ? packPlaces(Object.values(m.data.rooms), id => this.d.transcript(id)).map(f => ({ room_id: f.roomId, room: f.title, stock: f.evidence, ...trip(f.roomId) })).sort((a, b) => a.cost - b.cost).slice(0, 6).map(({ cost, ...x }) => x) : undefined,
          errands: sp.errands().map(e => ({ errand: e.id, need: e.need, how: e.steps, buy: e.buy })),
          suppliers,
          shops_checked_without_light: without,
          note: 'Suppliers are ranked by the whole journey from here: any shop reachable on foot (portals count) comes before one across the sea, and among those across the sea, fewest crossings first. walk_to the best one: it walks, boards ships and disembarks by itself. Never visit a shop under shops_checked_without_light: its saved stock list shows no lamps or oil. Before checking an unknown shop in person, read what is saved (get_transcript with contains "list", get_room). ScottMud looks after the lamp itself as Scar moves.',
        };
      }
      case 'note_supplier': {
        const sp = this.d.supplies?.();
        if (!sp) throw new Error('Supplies are not kept in this ScottMud.');
        const r = this.target(p.room_id);
        const sells = (Array.isArray(p.sells) ? p.sells : String(p.sells ?? '').split(',')).map(x => String(x).trim().toLowerCase()).filter(Boolean);
        if (p.remove === true) { sp.removeSupplier(r.id); return { ok: true, removed: r.id }; }
        if (!sells.length) throw new Error('sells: what this room sells that Scar needs (e.g. ["oil-lamp", "flask of oil"]).');
        const s = sp.addSupplier(r.id, sells, p.note ? String(p.note) : undefined);
        return { ok: true, supplier: { room_id: s.roomId, room: roomTitle(r), sells: s.sells } };
      }
      case 'grind_status': {
        if (!this.d.grind) throw new Error('Grind mode is not available.');
        const g = this.d.grind();
        const m = this.d.mapper();
        const sp = this.d.supplies?.();
        return {
          grinding: g.active, farming_room: g.home ? { room_id: g.home, room: m.data.rooms[g.home] ? roomTitle(m.data.rooms[g.home]) : g.home } : null,
          return_to: g.returnTo ? { room_id: g.returnTo, room: m.data.rooms[g.returnTo] ? roomTitle(m.data.rooms[g.returnTo]) : g.returnTo, ...(g.awaitingReturn ? { waiting: 'A shop run left Scar in the shop. When the player says to go back (back, return, carry on grinding…), walk_to this room.' } : {}) } : null,
          scar: { load: g.load, carrying: this.d.carry?.(), fatigue: g.fatigue, backpack: sp?.data.pack ? { ...sp.data.pack, fill_command: sp.packCommands()?.fill, empty_command: sp.packCommands()?.empty } : sp?.data.pack === null ? 'none' : 'not known yet', steed: sp?.data.steed ? { name: sp.data.steed.name, ...this.d.steedAt?.(), saddlebag_fill_command: sp.steedCommands()?.fill, saddlebag_empty_command: sp.steedCommands()?.empty, note: 'loot goes in the saddlebag; before selling, empty it onto Scar' } : undefined },
          // shops to sell at: the ones that have bought from Scar first (by what happened there), never one
          // that wouldn't buy anything; what each buys ("I'm only interested in weapons"), from its recorded replies
          shops_to_sell_at: (() => {
            // shops by their name, and anywhere Scar has actually sold (a shop called something else)
            const named = sellPlaces(Object.values(m.data.rooms));
            const known = new Set(named.map(x => x.roomId));
            const places = [...named, ...(this.d.soldAt?.() ?? []).filter(id => !known.has(id) && m.data.rooms[id] && said(m.data.rooms[id], 'shop') !== false).map(id => ({ roomId: id, title: roomTitle(m.data.rooms[id]) }))];
            const rated = places.map(x => {
              const t = this.d.transcript(x.roomId);
              const sells = t.filter(e => /^(?:\[claude\]\s*)?sell\b/i.test(e.cmd.trim()));
              const bought = sells.some(e => /\bYou (?:sold|got) /.test(e.reply)) || t.some(e => /^value\b/i.test(e.cmd.trim()) && /\b(?:You would get|I (?:could|can|would|will) (?:offer|give|pay))\b/.test(e.reply));
              const refused = !bought && sells.length > 0 && sells.every(e => /\bNothing sold\b|not interested|(?:do not|don't|won't) (?:buy|trade|deal)|^What\?|no(?:body| one) (?:here )?to sell|There is no shopkeeper|can't sell/i.test(e.reply.trim()));
              const only = t.map(e => /only interested in ([\w ]+?)[.,!]/i.exec(e.reply)?.[1]).find(Boolean);
              // hours: a door that turned Scar away saying it's closed at night, or a sign by it saying so (daytime.ts)
              const doors = Object.values(m.data.rooms).filter(r => Object.values(r.exits).includes(x.roomId));
              const said = [
                ...doors.flatMap(r => Object.entries(r.blocked ?? {}).filter(([e]) => r.exits[e] === x.roomId).map(([, msg]) => String(msg))),
                ...[x.roomId, ...doors.map(r => r.id)].flatMap(id => this.d.transcript(id).filter(e => /^(?:\[claude\]\s*)?(?:read|exa|examine|look at|l at)\b/i.test(e.cmd.trim())).map(e => e.reply)),
              ];
              const nightly = said.some(closesAtNight);
              const region = nightly ? regionOf(x.roomId, m.data.rooms) : null;
              const timeNow = region ? this.d.daytime?.().now(region) ?? null : null;
              const closedNow = nightly && isNight(timeNow);
              const kinds = shopBuys(m.data.rooms[x.roomId]?.desc);
              return { ...x, bought, refused, only, nightly, region, timeNow, closedNow, kinds };
            }).filter(x => !x.refused);
            // open first; then shops that take weapons and armour (most of what mobs carry) before those that don't;
            // then the shortest journey, a shop that has bought from Scar before counting as BOUGHT_HEADSTART steps nearer
            // (it's sure to buy; one never sold at may turn out not to)
            const BOUGHT_HEADSTART = 15;
            const takesArms = (x: (typeof rated)[number]) => x.kinds !== 'not weapons or armour' && !(x.only && !/weapon|armou?r/i.test(x.only));
            const near = (y: { x: (typeof rated)[number]; trip: { cost: number } }) => y.trip.cost - (y.x.bought ? BOUGHT_HEADSTART : 0);
            return rated.map(x => ({ x, trip: this.tripTo(x.roomId) }))
              .sort((a, b) => Number(a.x.closedNow) - Number(b.x.closedNow) || Number(takesArms(b.x)) - Number(takesArms(a.x)) || near(a) - near(b)).slice(0, 6)
              .map(({ x, trip }) => { const { cost, ...way } = trip; void cost; return {
                room_id: x.roomId, room: x.title, ...way,
                buys: x.only ? `only ${x.only}` : x.kinds ?? undefined,
                has_bought_from_scar: x.bought || undefined,
                closed_now: x.closedNow ? `Closed: it's ${x.timeNow} in ${x.region}, and it closes at night. Don't go there now.` : undefined,
                hours: x.nightly && !x.closedNow ? `Closes at night${x.timeNow ? ` (it's ${x.timeNow} in ${x.region} now)` : ' (the time of day there isn\'t known lately: if the door refuses, go to the next shop)'}.` : undefined,
              }; });
          })(),
        };
      }
      case 'herbs': {
        if (!this.d.herbs) throw new Error('Herbs aren\'t available.');
        return await this.d.herbs();
      }
      case 'take_herb': {
        if (!this.d.takeHerb) throw new Error('Herbs aren\'t available.');
        const name = String(p.herb ?? '').trim();
        if (!name) throw new Error('Name the herb (as herbs lists it).');
        return await this.d.takeHerb(name, p.count === undefined ? 1 : Number(p.count));
      }
      case 'stash_herbs': {
        if (!this.d.stashHerbs) throw new Error('Herbs aren\'t available.');
        const r = await this.d.stashHerbs();
        if (r === null) throw new Error('Scar has no herb container (herb jar or qarraba) to put herbs in.');
        return r;
      }
      case 'sell_here': {
        if (!this.d.sellHere) throw new Error('Selling is not available.');
        const r = await this.d.sellHere() as { ok: boolean; note?: string };
        if (!r.ok) throw new Error(r.note ?? 'The sale didn\'t happen.');
        return r;
      }
      case 'inventory_check': {
        if (!this.d.checkInventory) throw new Error('Inventory checks are not available.');
        const r = await this.d.checkInventory() as { to_sell: string[] };
        return { ...r, note: r.to_sell.length ? 'to_sell: what "sell all" should still sell (kept items, his supplies, and what he wears or wields left out). Inside a container means the pack routine.' : 'Nothing left to sell.' };
      }
      case 'grind_start': {
        if (!this.d.grind) throw new Error('Grind mode is not available.');
        const r = p.room_id ? this.target(p.room_id) : this.d.mapper().current;
        if (!r) throw new Error('Where Scar is isn\'t known.');
        this.d.grindStart?.(r.id);
        return { ok: true, farming_room: { room_id: r.id, room: roomTitle(r) }, note: 'Grind mode is on: the player fights; ScottMud loots each kill and offers a shop run when Scar is loaded (both only with the Loot toggle on). End your turn now with one line.' };
      }
      case 'find_npc': {
        if (!this.d.npcs) throw new Error('The Codex\'s NPCs are not available.');
        const N = this.d.npcs();
        const hits = N.search(String(p.query ?? ''));
        return { total: hits.length, npcs: hits.slice(0, 20).map(n => ({ npc_id: n.id, npc: N.label(n), kind: n.kind, seen_as: n.descs.slice(0, 4), fought: n.fights.length || undefined, roams: N.roams(n) || undefined, sized_up: n.appraisals?.at(-1)?.text.split('\n')[0], difficulty: N.difficulty(n)?.label, xp_per_kill: this.killXp(n), template: N.template(n)?.name })) };
      }
      case 'get_npc': {
        if (!this.d.npcs) throw new Error('The Codex\'s NPCs are not available.');
        const N = this.d.npcs();
        const n = N.get(String(p.npc_id ?? '')) ?? N.find(String(p.npc_id ?? ''));
        if (!n) throw new Error('No such NPC (find_npc lists them).');
        return this.npcEntry(n);
      }
      case 'note_npc': {
        if (!this.d.npcs) throw new Error('The Codex\'s NPCs are not available.');
        const N = this.d.npcs();
        if (p.same_as) { const r = N.merge(String(p.npc_id ?? ''), String(p.same_as)); return { ok: true, merged_into: r.id, npc: N.label(r) }; }
        const n = N.note(String(p.npc_id ?? ''), String(p.text ?? ''), 'claude', this.d.mapper().current?.id);
        return { ok: true, npc_id: n.id, notes: n.notes.length };
      }
      case 'place_room': {
        const r = this.target(p.room_id);
        const m = this.d.mapper();
        // beside another room: one step that way from it ("down": the square straight under it)
        if (p.beside !== undefined) {
          const b = this.target(p.beside);
          const v = dirVector(normalizeDir(String(p.direction ?? '')));
          if (!v) throw new Error('Give direction as a compass direction, up or down ("down" is the square straight under it).');
          if (b.id === r.id) throw new Error('A room can\'t be put beside itself.');
          if (b.zone !== r.zone) throw new Error(`The two rooms are on different maps (${m.zoneTitle(r.zone)}, ${m.zoneTitle(b.zone)}): a room can only be put beside one on its own map.`);
          const x = b.x + v[0], y = b.y + v[1], z = b.z + v[2];
          if (!m.moveRoom(r.id, x, y, z)) throw new Error(`Another room is on that square (${x},${y}, level ${z}).`);
          const back = Object.entries(b.exits).filter(([, to]) => to === r.id).map(([e]) => e);
          return { ok: true, room: r.id, name: r.name, at: { x, y, level: z }, typed: back.length ? `typing "${normalizeDir(String(p.direction))}" in ${roomTitle(b)} now sends "${specialExitFor(b, normalizeDir(String(p.direction)), m.data.rooms) ?? back[0]}"` : undefined };
        }
        if (p.x === undefined || p.y === undefined) throw new Error('Give x and y, or beside and direction.');
        const x = Math.round(Number(p.x)), y = Math.round(Number(p.y)), z = p.z === undefined ? r.z : Math.round(Number(p.z));
        if (![x, y, z].every(Number.isFinite)) throw new Error('Give x and y (and z for another level) as whole numbers.');
        if (!m.moveRoom(r.id, x, y, z)) throw new Error(`Another room is on ${x},${y} (level ${z}) of that map: choose a free square.`);
        return { ok: true, room: r.id, name: r.name, at: { x, y, z } };
      }
      case 'delete_room': {
        const r = this.target(p.room_id);
        const m = this.d.mapper();
        if (m.data.currentId === r.id) throw new Error('Scar is in that room: it can only be removed once he has left it.');
        m.deleteRoom(r.id);
        return { ok: true, removed: { id: r.id, name: r.name } };
      }
      case 'flag_room': {
        const r = this.target(p.room_id);
        const theirs = 'The player wrote what is of interest here: it stays as they put it. Record details with record_finding instead.';
        if (p.clear === true) { if (!this.d.mapper().setInterest(r.id, null, 'claude')) throw new Error(theirs); return { ok: true, room: r.id, flag: null }; }
        const reason = String(p.reason ?? '').replace(/\s+/g, ' ').trim();
        if (!reason) throw new Error('Give a reason: what makes this room interesting.');
        if (reason.length > 300) throw new Error('Keep the reason to one or two sentences (the details belong in findings).');
        if (!this.d.mapper().setInterest(r.id, reason, 'claude')) throw new Error(theirs);
        return { ok: true, room: r.id, flag: reason };
      }
      case 'set_listing_command': {
        const r = this.target(p.room_id), cmd = tidyCmd(String(p.command ?? ''));
        const kinds = (Array.isArray(p.kinds) ? p.kinds.map(String) : []).filter(isSale);
        if (!kinds.length) throw new Error(`Say what it lists: ${SALES.join(', ')}.`);
        if (!ASKS.test(cmd)) throw new Error('Only a command that looks can be a listing command (list, browse, read, examine): ScottMud sends it at every visit.');
        const theirs = kinds.filter(k => r.listings?.[k]?.by === 'player'), mine = kinds.filter(k => !theirs.includes(k));
        if (!mine.length) throw new Error('The player set that listing command: it stays as they put it.');
        this.d.mapper().setListing(r.id, mine, cmd, 'claude');
        return { ok: true, room: r.id, command: cmd, kinds: mine, ...(theirs.length ? { kept_as_the_player_set: theirs } : {}) };
      }
      case 'set_room_commands': {
        const r = this.target(p.room_id), exits = new Set(Object.keys(r.exits)), can = this.d.resultChoices?.(r) ?? resultChoices(r, () => false), met = this.d.metIn?.(r);
        const list = (Array.isArray(p.commands) ? p.commands as Record<string, unknown>[] : []).map(c => {
          const cmd = tidy(String(c?.command ?? '').replace(/[<>]/g, '')), d = c?.depends_on as Record<string, unknown> | undefined, what = String(d?.what ?? '').trim(), exit = normalizeDir(String(d?.exit ?? ''));
          if (!cmd || cmd.length > 60 || /[;\n]/.test(cmd)) throw new Error(`"${cmd.slice(0, 60)}" is not one command as typed in the game.`);
          if (exits.has(normalizeDir(cmd))) throw new Error(`"${cmd}" is an exit of this room, not a command.`);
          let when: Condition | undefined;
          if (d) {
            if (d.on === 'ship' || d.on === 'night' || d.on === 'day') when = { on: d.on };
            else if (d.on === 'present' && what) when = { on: 'present', what };
            else if (d.on === 'holding' && what) {
              const known = this.d.objectNamed?.(what.replace(/^(?:the|an?) /i, ''));
              if (!known) throw new Error(`"${cmd}": "${what}" isn't in the Codex's objects. Scar must hold it and examine it first.`);
              when = { on: 'holding', what: known };
            }
            else if (d.on === 'refused' && exits.has(exit)) when = { on: 'refused', exit };
            else throw new Error(`"${cmd}": depends_on needs on (holding or present with what, ship, night, day, or refused with one of the room's exits).`);
          }
          if (when?.on === 'present' && met && !met.some(x => x.includes(what.toLowerCase().replace(/^(?:the|an?) /, '')))) throw new Error(`"${cmd}": nobody called "${what}" has been seen in this room. ${met.length ? `Seen here: ${met.slice(0, 20).join(', ')}.` : 'Nobody has.'}`);
          const does = String(c?.result ?? ''), way = normalizeDir(String(c?.opens_exit ?? ''));
          const result = does ? can.find(x => x.is === does && (does !== 'opens' || x.exit === way)) : undefined;
          if (does && !result) throw new Error(`"${cmd}": the room isn't on record as somewhere that has the result "${does}"${does === 'opens' ? ` for the exit "${way}"` : ''}. It can have: ${[...new Set(can.map(x => x.is))].join(', ')}. Leave result out if none fits.`);
          return { cmd, ...(when ? { when } : {}), ...(result ? { result } : {}) };
        });
        if (!list.length) throw new Error('commands is empty.');
        const got = this.d.mapper().setCommands(r.id, list, 'claude');
        return { ok: true, room: r.id, saved: got.set, ...(got.kept.length ? { kept_as_the_player_set: got.kept } : {}) };
      }
      case 'set_room_short': {
        const r = this.target(p.room_id);
        const text = String(p.short ?? '').replace(/\s+/g, ' ').trim();
        if (!text) throw new Error('short is empty.');
        if (text.length > 300) throw new Error('That is too long for a short description: save only the first line "glance" shows.');
        this.d.mapper().setShort(r.id, text);
        return { ok: true, room: r.id, short: text };
      }
      case 'set_room_summary': {
        const r = this.target(p.room_id);
        const text = String(p.summary ?? '').trim();
        if (!text) throw new Error('summary is empty.');
        // Don't give up on an NPC before trying the three words quest-givers react to (once per room: if the player skipped them, the second try goes through).
        if (this.room.id === r.id && !this.room.reminded) {
          // (not for an NPC who already gave a real answer to one of them: that's their story told)
          const missing = [...this.room.asked].filter(([npc]) => !this.room.answered?.has(npc) && !this.room.mute?.has(npc)).map(([npc, got]) => [npc, CORE_TOPICS.filter(x => !got.has(x))] as const).filter(([, m]) => m.length);
          if (missing.length) {
            this.room.reminded = true;
            throw new Error(`Not yet: before writing this room up, finish talking to ${missing.map(([npc, m]) => `${npc} (still to ask: ${m.join(', ')})`).join('; ')}. Quest-givers often answer only one of help, quest and task, and silence to the others. Then try "job", "rumours", "news", the town's name and anything their description mentions. Call set_room_summary again when done.`);
          }
        }
        // the one chance to know everything here: every thing the room names, and every thing examining it
        // named in turn, looked at; the room searched; everyone seen here examined (or skipped, with why)
        const skipped = `${String(p.skipped ?? '')} ${String(p.nothing_to_examine ?? '')}`.trim();
        const people = this.d.peopleHere?.(r.id) ?? [];
        const todo = stillToDo(r.desc, this.d.transcript(r.id), people, skipped, this.d.mobsAmong?.(r.id, people) ?? [], people.filter(x => !!this.d.npcs?.()?.find(x)?.name));
        if (todo.nouns.length || !todo.searched || todo.people.length || todo.unasked.length || todo.unintroduced.length) {
          const parts = [
            todo.nouns.length ? `examine ${todo.nouns.slice(0, 15).map(n => `"${n}"`).join(', ')}${todo.nouns.length > 15 ? ` and ${todo.nouns.length - 15} more` : ''} (named by the room or by what you examined; follow whatever those name in turn)` : '',
            !todo.searched ? '"search here"' : '',
            todo.people.length ? `examine everyone seen here: ${todo.people.join(', ')}` : '',
            todo.unintroduced.length ? `introduce Scar to each of ${todo.unintroduced.join(', ')}, one at a time ("introduce myself to <noun>, with an ordinal if several share it", never to the whole room), so they may give their name` : '',
            todo.unasked.length ? `talk to ${todo.unasked.join(', ')}: ask help, quest and task, then what their examine mentions (what they sell, make, know, want), as the routine says` : '',
          ].filter(Boolean);
          throw new Error(`Not yet: this is the one chance to know everything in this room. Still to do: ${parts.join('; ')}. Then call set_room_summary again. A thing that plainly can't hold anything (a word the game uses for scenery only) can be skipped: list it in skipped with a short reason.`);
        }
        this.d.mapper().setSummary(r.id, text);
        this.d.gatesRechecked?.(r.id);
        this.d.notice(`Claude wrote a description of "${r.name}" (see the Room tab).`);
        // something an open quest is after, here (on display, for sale, lying about): a suggested link for /maintain to settle, so it isn't missed
        const here = `${r.desc}\n${text}\n${this.d.transcript(r.id).map(e => e.reply).join('\n')}`;
        for (const m of questItemsIn(here, this.d.quests().all)) this.d.links?.().add({ a: `room:${r.id}`, b: `quest:${m.questId}`, kind: 'hint_for', evidence: m.line, note: `An open quest is after "${m.wants}", and this room has it.`, status: 'suggested', by: 'auto' });
        this.d.roomDescribed?.(r.id);
        const pc = this.offer(`room:${r.id}`, 6);
        return { ok: true, room: r.id, ...(pc ? { possible_connections: pc } : {}) };
      }
      case 'list_areas': {
        const m = this.d.mapper();
        m.repairAreas();
        if (p.zone === 'all') {
          // every zone big enough to split, with how many of its rooms are in no area yet
          const by = new Map<string, { rooms: number; unassigned: number }>();
          for (const r of Object.values(m.data.rooms)) if (r.zone) { const c = by.get(r.zone) ?? { rooms: 0, unassigned: 0 }; c.rooms++; if (!r.areaId && !r.noArea) c.unassigned++; by.set(r.zone, c); }
          // (a sub-map is one place already, its own art area: not split into areas)
          return { note: 'Sub-maps (interiors) are one place each and are not split into areas, so they are not listed.', zones: [...by.entries()].filter(([z, c]) => c.rooms >= 8 && m.zone(z)?.kind !== 'interior').map(([z, c]) => ({ zone: z, name: m.zoneTitle(z), kind: m.zone(z)?.kind, rooms: c.rooms, unassigned: c.unassigned, areas: m.areasIn(z).length })).sort((a, b) => b.unassigned - a.unassigned) };
        }
        const zone = p.zone ? String(p.zone) : m.current?.zone;
        if (!zone || !m.zone(zone)) throw new Error('No such zone (zone: "all" lists them).');
        const rooms = Object.values(m.data.rooms).filter(r => r.zone === zone);
        const un = rooms.filter(r => !r.areaId && !r.noArea);
        return {
          zone, name: m.zoneTitle(zone),
          areas: m.areasIn(zone).map(a => ({ area_id: a.id, name: a.name, note: a.note, rooms: rooms.filter(r => r.areaId === a.id).length, buildings: m.areaSubmaps(a.id).map(z => z.name) })),
          note: 'Buildings, caves and other sub-maps belong to the area of the room you enter them from, by themselves: they need no assigning.',
          // areas that touch and share a word of their names: by the rule, likely one place
          check_merge: (() => {
            const STOP = new Set(['the', 'and', 'of', 'in', 'on', 'by', 'to', 'at', 'near', 'around', 'outside', 'north', 'south', 'east', 'west', 'road', 'path', 'forest']);
            const words = (n: string) => new Set(n.toLowerCase().match(/[a-z']{3,}/g)?.filter(w => !STOP.has(w)) ?? []);
            const pairs = new Set<string>();
            for (const r of rooms) if (r.areaId) for (const to of Object.values(r.exits)) { const t = to ? m.data.rooms[to] : undefined; if (t?.areaId && t.areaId !== r.areaId) pairs.add([r.areaId, t.areaId].sort().join('|')); }
            return [...pairs].map(p => p.split('|').map(id => m.area(id)!)).filter(([a, b]) => a && b && [...words(a.name)].some(w => words(b.name).has(w)))
              .map(([a, b]) => `${a.name} (${a.id}) and ${b.name} (${b.id}) touch and share a name: one place? If so, define_area one with the other's rooms and remove_area the other.`);
          })(),
          unassigned: un.slice(0, 200).map(r => ({ room_id: r.id, title: roomTitle(r) })),
          unassigned_total: un.length,
        };
      }
      case 'define_area': {
        const m = this.d.mapper();
        const ids = Array.isArray(p.room_ids) ? p.room_ids.map(String) : [];
        let a = p.area_id ? m.area(String(p.area_id)) : undefined;
        if (p.area_id && !a) throw new Error(`No area "${String(p.area_id)}".`);
        if (a) { if (p.name || p.note !== undefined) m.renameArea(a.id, String(p.name ?? ''), p.note !== undefined ? String(p.note) : undefined); }
        else {
          const zone = p.zone ? String(p.zone) : (ids.length ? m.data.rooms[ids[0]]?.zone : m.current?.zone);
          if (!zone) throw new Error('Which zone? Give zone or room_ids.');
          a = m.createArea(zone, String(p.name ?? ''), p.note ? String(p.note) : undefined);
        }
        const moved = ids.length ? m.assignArea(ids, a.id, 'claude') : 0;
        const kept = ids.filter(id => m.data.rooms[id]?.areaByPlayer && m.data.rooms[id]?.areaId !== a!.id);
        return { ok: true, area_id: a.id, name: a.name, zone: m.zoneTitle(a.zone), rooms: m.areaRooms(a.id).length, moved, ...(kept.length ? { left_as_the_player_set_them: kept, note: 'The player placed these rooms by hand: they stay where the player put them.' } : {}) };
      }
      case 'leave_out_of_areas': {
        const m = this.d.mapper();
        let ids = Array.isArray(p.room_ids) ? p.room_ids.map(String) : [];
        let deleted: string | undefined;
        if (p.area_id) {
          const a = m.area(String(p.area_id));
          if (!a) throw new Error(`No area "${String(p.area_id)}".`);
          if (m.playerRooms(a.id).length) throw new Error(`The player placed ${m.playerRooms(a.id).length} room(s) in "${a.name}" by hand, so it stays. Ask the player if it should go.`);
          ids = [...ids, ...m.areaRooms(a.id).map(r => r.id)];
          deleted = a.name;
          m.deleteArea(a.id);
        }
        const skipped = ids.filter(id => m.data.rooms[id]?.areaByPlayer).length;
        return { ok: true, left_out: m.leaveOutOfAreas(ids, 'claude'), ...(deleted ? { deleted } : {}), ...(skipped ? { left_as_the_player_set_them: skipped } : {}) };
      }
      case 'remove_area': {
        const m = this.d.mapper();
        const a = m.area(String(p.area_id ?? ''));
        if (!a) throw new Error(`No area "${String(p.area_id ?? '')}".`);
        const ids = Array.isArray(p.room_ids) ? p.room_ids.map(String) : [];
        if (ids.length) return { ok: true, removed_rooms: m.assignArea(ids.filter(id => m.data.rooms[id]?.areaId === a.id), null, 'claude') };
        // an area the player has placed rooms in by hand is theirs: not deleted by Claude
        if (m.playerRooms(a.id).length) throw new Error(`The player placed ${m.playerRooms(a.id).length} room(s) in "${a.name}" by hand, so it stays. Ask the player if it should go.`);
        m.deleteArea(a.id);
        return { ok: true, deleted: a.name };
      }
      case 'list_art_areas': {
        if (!this.d.artAreas) throw new Error('Pictures are not set up in this ScottMud.');
        return { areas: await this.d.artAreas() };
      }
      case 'get_art_area': {
        if (!this.d.artArea) throw new Error('Pictures are not set up in this ScottMud.');
        return this.d.artArea(String(p.zone ?? ''));
      }
      case 'set_art_style': {
        if (!this.d.setArtStyle) throw new Error('Pictures are not set up in this ScottMud.');
        const guide = String(p.guide ?? '').trim();
        if (guide.length < 40) throw new Error('Write the guide out: materials, architecture, plants and ground, weather, palette, one time of day and its light, mood.');
        return this.d.setArtStyle(String(p.zone ?? ''), guide, p.anchor_room ? String(p.anchor_room) : undefined);
      }
      // (control only, not a Claude tool) rooms to describe again: marked partly done, so /explore goes back to them
      case 'rename_template': {
        const N = this.d.npcs?.(); if (!N) return { error: 'not available' };
        const t = N.templates[String(p.template_id ?? '')];
        if (!t) return { error: 'no such template' };
        if (t.named && p.by !== 'player') return { error: `The player named this one "${t.name}": leave it.` };
        const r = N.renameTemplate(t.id, String(p.name ?? ''));
        if (r && p.by !== 'player') r.named = false; // (Claude's name: still ScottMud's to improve, never the player's)
        return r ? { template_id: r.id, name: r.name } : { error: 'name is empty' };
      }
      case 'unfile_from_npc': { const N = this.d.npcs?.(); if (!N) return { error: 'not available' }; return { removed: N.unfile(String(p.npc_id ?? ''), String(p.desc ?? ''), String(p.since ?? ''), !!p.clear_name) }; }
      case 'forget_npc': { const N = this.d.npcs?.(); if (!N) return { error: 'not available' }; return { forgotten: N.forget(String(p.npc_id ?? '')) }; }
      case 'drop_npc_desc': { const N = this.d.npcs?.(); if (!N) return { error: 'not available' }; const n = N.get(String(p.npc_id ?? '')); const d = String(p.desc ?? '').toLowerCase(); if (!n || !n.descs.includes(d) || n.descs.length < 2) return { error: 'not on it (or its only description)' }; N.dropDesc(n.id, d); return { npc_id: n.id, descs: n.descs }; }
      case 'split_npc': { const N = this.d.npcs?.(); if (!N) return { error: 'not available' }; const n = N.splitOff(String(p.npc_id ?? ''), String(p.desc ?? '')); return n ? { new_npc: n.id, descs: n.descs, looks: n.looks.length } : { error: 'nothing to split (no such NPC, or that description isn\'t on it, or it\'s its only one)' }; }
      case 'fix_misfiled_appraisals': { const N = this.d.npcs?.(); if (!N) return { error: 'not available' }; return { fixed: N.fixMisfiled(p.apply === true), applied: p.apply === true }; }
      case 'forget_items': return this.d.forgetItems ? { removed: this.d.forgetItems(Array.isArray(p.names) ? p.names.map(String) : []) } : { error: 'not available' };
      case 'paint_npcs': return this.d.paintNpcs ? this.d.paintNpcs(Array.isArray(p.descs) ? p.descs.map(String) : []) : { error: 'not available' };
      case 'repaint_objects': return this.d.repaintObjects ? this.d.repaintObjects(Array.isArray(p.names) ? p.names.map(String) : []) : { error: 'not available' };
      case 'undescribe_rooms': {
        const ids = Array.isArray(p.room_ids) ? p.room_ids.map(String) : [];
        return { undescribed: this.d.mapper().undescribe(ids) };
      }
      default: throw new Error(`Unknown request "${method}".`);
    }
  }

  private statusInfo() {
    const cfg = this.d.config();
    const cur = this.d.mapper().current;
    return {
      state: this.state,
      paused_reason: this.state === 'paused' || this.state === 'off' ? this.reason : undefined,
      connected: this.d.connected(),
      current_room: cur ? { id: cur.id, name: cur.name } : null,
      map_zone: this.d.mapper().zoneTitle(this.d.mapper().zoneOf()),
      commands_used_in_room: cur && this.room.id === cur.id ? this.room.used : 0,
      limits: {
        pacing: 'ScottMud sends each command as soon as you ask (one at a time). Pace yourself like a person at the keyboard: see Pacing in your instructions.',
      },
      sent_without_asking: [...new Set([...cfg.allowVerbs, ...(cfg.alwaysAllow ?? []), ...this.alsoAllowed])].join(' '),
      always_refused: cfg.denyVerbs.join(' '),
      other_verbs: 'need the player to click Allow in ScottMud',
    };
  }

  /**
   * Try each compass direction the room doesn't list, to find non-obvious exits. When one works,
   * walk straight back (opposite direction, else the shortest known route) and carry on. If Scar
   * can't get back, pause and tell the player: that's the only time they're bothered.
   */
  private probing = false;
  private async probeExits(p: Record<string, unknown>) {
    this.probing = true;
    try { return await this.probeExitsInner(p); } finally { this.probing = false; }
  }

  private async probeExitsInner(p: Record<string, unknown>) {
    const cfg = this.d.config();
    if (cfg.probeExits === false) return { skipped: 'The player turned exit probing off (Settings → Claude). Don\'t try directions by hand either.' };
    const m = this.d.mapper();
    const start = m.current;
    if (!start) throw new Error('ScottMud doesn\'t know which room you are in.');
    const again = p.again === true;
    const todo = STD_DIRS.filter(d => !(d in start.exits) && (again || !(start.probed ?? []).includes(d)));
    if (!todo.length) return { room: start.id, tried: [], note: 'Every compass direction here is either a listed exit or was already tested.', hidden_exits: start.hidden ?? [] };
    const results: Record<string, unknown>[] = [];
    const found: string[] = [];
    const back = async (): Promise<boolean> => {
      for (let tries = 0; tries < 8 && m.current?.id !== start.id; tries++) {
        const here = m.current!;
        const route = m.pathTo(start.id, true);
        const step = route?.[0] ?? null;
        if (!step) return false;
        const r = await this.sendCommand(abbreviate(step), true) as Record<string, unknown>;
        if (r.stopped || m.current?.id === here.id) return m.current?.id === start.id;
      }
      return m.current?.id === start.id;
    };
    for (const dir of todo) {
      if (this.isPaused()) break;
      const res = await this.sendCommand(abbreviate(dir), true) as Record<string, unknown>;
      const now = m.current;
      if (now?.id === start.id) {
        results.push({ direction: dir, result: 'nothing', reply: String(res.reply ?? '').split('\n')[0].slice(0, 120) });
        if (res.stopped) break;
        continue;
      }
      found.push(dir);
      results.push({ direction: dir, result: 'hidden exit', leads_to: now ? { id: now.id, name: now.name, description: now.desc.slice(0, 300) } : null });
      m.addFinding(start.id, { item: `hidden exit ${dir}`, kind: 'hidden_exit', exit: dir, revealedBy: abbreviate(dir),
        description: `Not listed by the game, but going ${dir} leads to "${now?.short || now?.name || 'another room'}".` });
      if (res.stopped) break;
      // Try the opposite direction first (it's usually the way back), then the shortest known route.
      const opp = opposite(dir);
      let ok = false;
      if (opp && !this.isPaused()) {
        const r = await this.sendCommand(abbreviate(opp), true) as Record<string, unknown>;
        ok = m.current?.id === start.id;
        if (!ok && !r.stopped && !this.isPaused()) ok = await back();
      }
      if (!ok) {
        const where = m.current;
        const why = `exit probing went ${dir} from "${start.short || start.name}" and couldn't get back. You are in "${where?.short || where?.name || 'an unknown room'}".`;
        // Pausing alerts the player; if something else already paused Claude (an attack), say where Scar ended up.
        if (!this.isPaused()) this.pause(why); else this.d.notice(`Claude: ${why}`);
        return { room: start.id, tried: results, hidden_exits: found, stuck: `Could not return to ${start.id}. ScottMud paused you; tell the player where you are and stop.` };
      }
    }
    return {
      room: start.id, tried: results, hidden_exits: found,
      note: found.length ? 'Hidden exits were saved on the map as findings of this room. Mention them in the write-up.' : 'No hidden compass exits here.',
      stopped: this.isPaused() ? `ScottMud paused Claude: ${this.reason} Stop and tell the player.` : undefined,
    };
  }

  /**
   * Go through every exit this room lists that isn't linked on the map yet (the map only joins rooms
   * once you've actually gone that way), and come straight back. Each one ends up linked to the room it
   * leads to (a known room or a new one), or marked refused.
   */
  private async testExits() {
    const m = this.d.mapper();
    const start = m.current;
    if (!start) throw new Error('ScottMud doesn\'t know which room you are in.');
    const todo = untestedExits(start);
    if (!todo.length) return { room: start.id, tested: [], note: 'Every exit here is already linked on the map (or refused you before).' };
    const results: Record<string, unknown>[] = [];
    // Back the way we came. A room may list no exits at all (only non-obvious ones), so with no known
    // route the opposite of the exit just taken is tried once (a move that works there links it).
    const back = async (ex: string): Promise<boolean> => {
      let triedOpp = false;
      for (let tries = 0; tries < 8 && m.current?.id !== start.id; tries++) {
        const here = m.current!;
        let step = m.pathTo(start.id, true)?.[0] ?? null;
        if (!step && !triedOpp && here.id !== start.id) { step = opposite(normalizeDir(ex)); triedOpp = true; }
        if (!step) return false;
        const r = await this.sendCommand(isStdDir(step) ? abbreviate(step) : step, true) as Record<string, unknown>;
        if (r.stopped || m.current?.id === here.id) return m.current?.id === start.id;
      }
      return m.current?.id === start.id;
    };
    for (const ex of todo) {
      if (this.isPaused()) break;
      const known = new Set(Object.keys(m.data.rooms));
      const res = await this.sendCommand(isStdDir(ex) ? abbreviate(ex) : ex, true) as Record<string, unknown>;
      const now = m.current;
      if (!now || now.id === start.id) {
        results.push({ exit: ex, result: 'didn\'t go anywhere', reply: String(res.reply ?? '').split('\n')[0].slice(0, 160) });
        if (res.stopped) break;
        continue;
      }
      results.push({ exit: ex, leads_to: { id: now.id, name: now.short || now.name, new_room: !known.has(now.id), status: exploreStatus(now) } });
      if (res.stopped) break;
      if (!await back(ex)) {
        const where = m.current;
        const why = `testing the "${ex}" exit of "${start.short || start.name}", Claude couldn't get back. You are in "${where?.short || where?.name || 'an unknown room'}".`;
        if (!this.isPaused()) this.pause(why); else this.d.notice(`Claude: ${why}`);
        return { room: start.id, tested: results, stuck: `Could not return to ${start.id}. ScottMud paused you; tell the player where you are and stop.` };
      }
    }
    return {
      room: start.id, tested: results,
      still_untested: untestedExits(m.data.rooms[start.id]).length ? untestedExits(m.data.rooms[start.id]) : undefined,
      stopped: this.isPaused() ? `ScottMud paused Claude: ${this.reason} Stop and tell the player.` : undefined,
    };
  }

  /** Walk to a room on the map along the known route, a step at a time as soon as each reply is in. Stops at the first step that doesn't go where the map says. */
  /** Where Claude is walking Scar right now (walk_to, by ship or on foot), or null. */
  walkingTo: string | null = null;

  /**
   * A destination only a ship reaches, in a place where other rooms can be walked to (through a portal,
   * say): the nearest of those, so Claude can go there instead. Not taking a ship is always preferred.
   */
  private footAlternative(id: string): { room: Room; steps: number } | null {
    const m = this.d.mapper();
    const dest = m.data.rooms[id];
    if (!dest || m.pathTo(id, true)) return null;
    if (!m.route(id, true)?.some(l => l.kind === 'transit')) return null;
    // the room reachable on foot that lies nearest the destination on its map (the village beside the
    // pier, not merely the first room of that land the walk comes to)
    let best: { room: Room; steps: number; d: number } | null = null;
    for (const [rid, path] of m.distances()) {
      const r = m.data.rooms[rid];
      if (!r || r.zone !== dest.zone || yes(r, 'dangerous')) continue;
      const d = Math.hypot(r.x - dest.x, r.y - dest.y) + Math.abs(r.z - dest.z) * 3 + path.length * 0.01;
      if (!best || d < best.d) best = { room: r, steps: path.length, d };
    }
    return best ? { room: best.room, steps: best.steps } : null;
  }

  /** walk_to a room only a ship reaches, when its place can be walked to: refused, naming the room to walk to. */
  private shipCheck(id: string) {
    const alt = this.footAlternative(id);
    if (!alt) return;
    const m = this.d.mapper();
    throw new Error(`Only a ship reaches "${roomTitle(m.data.rooms[id])}", but ${m.zoneTitle(alt.room.zone)} can be walked to: "${roomTitle(alt.room)}" (${alt.room.id}), nearest to it, is ${alt.steps} steps away on foot. Not taking a ship is always preferred: walk_to that room instead.`);
  }

  private async walkTo(p: Record<string, unknown>) {
    if (!this.d.connected()) throw new Error('Scar isn\'t in the game (not connected or not logged in), so he can\'t walk anywhere. Tell the player to connect and log in first.');
    this.shipCheck(String(p.room_id ?? ''));
    this.walkingTo = String(p.room_id ?? '') || null;
    this.d.onWalking?.(this.walkingTo);
    try { return await this.walkToInner(p); }
    finally { if (!this.trip) { this.walkingTo = null; this.d.onWalking?.(null); } }
  }

  private async walkToInner(p: Record<string, unknown>) {
    const m = this.d.mapper();
    const id = String(p.room_id ?? '');
    const dest = m.data.rooms[id];
    if (!dest) throw new Error('No such room. search_map finds rooms by name or description.');
    if (yes(dest, 'dangerous')) throw new Error(`The player marked "${dest.short || dest.name}" as dangerous: you never go in there. Tell them, and pick something else.`);
    const route = m.pathTo(id, true);
    if (!route) {
      if (m.route(id, true)) return this.voyageTo(id);
      if (m.pathTo(id) || m.route(id)) throw new Error(`The only known ways to "${dest.short || dest.name}" go through a room the player marked as dangerous, and you never go in there. Tell the player.`);
      throw new Error(`No known route from here to "${dest.short || dest.name}"${dest.zone !== m.current?.zone ? ` (it's in ${(m.zoneTitle(dest.zone) || 'another zone')}, and no ship we know of goes there from here)` : ''}. The player will have to walk there.`);
    }
    if (route.length > 400) throw new Error(`That's ${route.length} steps away; ask the player to walk you closer first.`);
    const taken: string[] = [];
    for (const [i, step] of route.entries()) {
      if (this.isPaused()) break;
      if (i > 0) await this.d.pace?.();
      const from = m.current?.id;
      const expect = from ? m.data.rooms[from]?.exits[step] : null;
      let r = await this.sendMove(isStdDir(step) ? abbreviate(step) : step, true) as Record<string, unknown>;
      // worn out: rest, then the same step again
      for (let rests = 0; m.current?.id === from && /\btoo (?:tired|exhausted|weary)\b/i.test(String(r.reply ?? '')) && rests < 10 && !this.isPaused(); rests++) {
        this.d.notice('Scar is too tired to go on: resting, then walking on.');
        await new Promise(res => setTimeout(res, 8000));
        await this.d.pace?.();
        r = await this.sendMove(isStdDir(step) ? abbreviate(step) : step, true) as Record<string, unknown>;
      }
      taken.push(step);
      const now = m.current;
      if (r.stopped) break;
      if (!now || now.id === from || (expect && now.id !== expect)) {
        return { arrived: false, room: now ? { id: now.id, name: now.short || now.name } : null, steps_taken: taken,
          problem: `The step "${step}" didn't go where the map said (${String(r.reply ?? '').split('\n')[0].slice(0, 120)}). Stop and tell the player.` };
      }
    }
    const now = m.current;
    return {
      arrived: now?.id === id, room: now ? { id: now.id, name: now.short || now.name } : null, steps_taken: taken,
      stopped: this.isPaused() ? `ScottMud paused Claude: ${this.reason} Stop and tell the player.` : undefined,
    };
  }

  /** Lines from the game that a trip by ship is waiting for. */
  private lineWaiters = new Set<(line: string) => void>();

  /**
   * walk_to a room in another zone: walk to the berth, board when the ship is in, disembark at the
   * right port, walk on. Claude's calls can't block for long, so after ~2 minutes of waiting it reports
   * where things stand; calling walk_to again carries on from there.
   */
  /** A trip by ship Claude is on (walk_to across zones), until it arrives or gives up. */
  private voyagePending: string | null = null;
  get onVoyage() { return this.voyagePending !== null; }

  /**
   * A trip by ship keeps going on its own between Claude's calls (a crossing takes longer than one
   * call may wait): walk_to waits up to ~2 minutes for it, then reports where things stand, and the
   * next walk_to to the same room picks the same trip up. So the ship is never left at the right port
   * just because Claude was between calls.
   */
  /** The player took Scar back: a ship trip still going on its own stops. */
  stopTrip() { if (this.trip) { this.trip.cancel = true; this.trip = null; this.voyagePending = null; this.walkingTo = null; this.d.onWalking?.(null); } }

  private trip: { id: string; cancel: boolean; done: Promise<VoyageResult>; result?: VoyageResult } | null = null;

  private async voyageTo(id: string) {
    const m = this.d.mapper();
    if (this.trip && this.trip.id !== id) this.trip.cancel = true; // going somewhere else now
    if (!this.trip || this.trip.id !== id || this.trip.result) {
      const t: { id: string; cancel: boolean; done: Promise<VoyageResult>; result?: VoyageResult } = { id, cancel: false, done: Promise.resolve({ status: 'failed', message: '', room: null }) };
      t.done = travel({
        ...this.voyageIO(),
        say: x => this.d.notice(x),
        cancelled: () => t.cancel || this.isPaused(),
        pace: this.d.pace,
        ...(this.d.shipIn ? { shipIn: this.d.shipIn } : {}),
        disembark: (cmd: string, port: string | undefined) => { this.d.announceDisembark?.(port); return this.voyageIO().send(cmd); },
        safe: true,
      }, id).catch((e: Error) => ({ status: 'failed' as const, message: e.message, room: m.current?.id ?? null }))
        .then(r => {
          t.result = r;
          if (this.trip === t) { this.trip = null; this.voyagePending = null; this.walkingTo = null; this.d.onWalking?.(null); }
          return r;
        });
      this.trip = t;
    }
    const t = this.trip!;
    this.voyagePending = id;
    const r = await Promise.race([t.done, new Promise<null>(res => setTimeout(() => res(null), 140_000))]);
    const now = m.current;
    if (!r) return {
      arrived: false, room: now ? { id: now.id, name: now.short || now.name, zone: m.zoneTitle(now.zone) } : null,
      still_travelling: `Still on the way (${now && m.zone(now.zone)?.kind === 'ship' ? 'aboard, waiting for the right port' : 'waiting for the ship'}). ScottMud carries on by itself, getting off at the right port; call walk_to again with the same room to wait for it.`,
    };
    return {
      arrived: r.status === 'arrived', room: now ? { id: now.id, name: now.short || now.name, zone: m.zoneTitle(now.zone) } : null,
      ...(r.status === 'arrived' ? {} : { problem: r.message }),
      stopped: this.isPaused() ? `ScottMud paused Claude: ${this.reason} Stop and tell the player.` : undefined,
    };
  }

  /** Sending (at once, no pause) and waiting for game lines, for ship travel. */
  private voyageIO(): Pick<VoyageIO, 'mapper' | 'send' | 'waitLine'> {
    return {
      mapper: this.d.mapper(),
      send: async cmd => {
        const res = await this.sendCommand(cmd, true) as Record<string, unknown>;
        if (res.stopped) throw new Error(String(res.stopped));
        return String(res.reply ?? '');
      },
      waitLine: (match, ms) => this.waitLine(match, ms, 'waiting for the ship'),
    };
  }

  /** Wait for a game line (no commands sent); false on timeout or if paused. `seen` collects every line meanwhile. */
  private waitLine(match: (l: string) => boolean, ms: number, label: string, seen?: string[]) {
    return new Promise<boolean>(res => {
      const done = (ok: boolean) => { clearTimeout(t); clearInterval(iv); this.lineWaiters.delete(f); if (this.state === 'working') this.set('idle', ''); res(ok); };
      const f = (l: string) => { seen?.push(l); if (match(l)) done(true); };
      const t = setTimeout(() => done(false), ms);
      const iv = setInterval(() => { if (this.isPaused()) done(false); }, 300);
      this.set('working', label);
      this.lineWaiters.add(f);
    });
  }

  /**
   * board_ship: at a dock, board now: buy a ticket if the game wants one, then board, with no pause
   * between (ships only wait a minute). If no ship is in, wait for one (no commands) and board the
   * moment it arrives.
   */
  private async boardShip(p: Record<string, unknown>) {
    const m = this.d.mapper();
    const io = this.voyageIO();
    const known = Object.keys(m.current?.transit ?? {}).find(c => transitKind(c) === 'board');
    const cmd = String(p.command ?? '').trim() || known || 'board ship';
    if (transitKind(cmd) !== 'board') throw new Error(`"${cmd}" isn't a boarding command (board, board ship, embark…).`);
    const deadline = Date.now() + Math.min(150, Math.max(5, Number(p.wait_seconds) || 120)) * 1000;
    const learnt = Object.values(m.current?.transit ?? {}).flatMap(t => Object.values(t.arrivals ?? {}).flat()).map(a => a.toLowerCase());
    let last = '', quick = 0;
    for (;;) {
      const seen = m.linesHere().length;
      const b = await boardNow(io, cmd);
      last = b.reply;
      const now = m.current;
      if (b.result === 'aboard') return { aboard: true, room: now ? { id: now.id, name: now.short || now.name, zone: m.zoneTitle(now.zone) } : null, reply: b.reply,
        next: 'Aboard. Don\'t look around or send commands while sailing: wait_for_game for the ship to reach port (e.g. contains "arrives|docks|lands"), then disembark straight away.' };
      if (b.result === 'no-money') return { aboard: false, problem: `Can't afford the ticket: Scar has no coins on him (${b.reply}). Don't wait for another ship: withdraw coins at a bank first (search_map for one), then come back and board.` };
      if (b.result === 'no-ticket') return { aboard: false, problem: `Couldn't buy a ticket: ${b.reply}` };
      // (the captain's welcome or "You have no ticket" trailing the reply: this ship is boardable now, voyage.ts)
      if (quick < 3) {
        await new Promise(r => setTimeout(r, 1500));
        if (CAPTAIN_HERE.test(b.reply) || m.linesHere().slice(seen).some(l => CAPTAIN_HERE.test(l))) { quick++; continue; }
      }
      const left = deadline - Date.now();
      if (left <= 0 || this.isPaused()) break;
      await this.waitLine(l => SHIP_IN.test(l) || CAPTAIN_HERE.test(l) || learnt.some(a => l.toLowerCase().includes(a)), left, 'waiting for a ship to board');
    }
    return { aboard: false, still_waiting: 'No ship came in yet. Call board_ship again to keep waiting (sends nothing while it waits).', last_reply: last,
      stopped: this.isPaused() ? `ScottMud paused Claude: ${this.reason} Stop and tell the player.` : undefined };
  }

  /** wait_for_game: watch the game's lines without sending anything, until one contains what's asked for. */
  private async waitForGame(p: Record<string, unknown>) {
    const alts = String(p.contains ?? '').split('|').map(x => x.trim().toLowerCase()).filter(Boolean);
    const ms = Math.min(150, Math.max(1, Number(p.timeout_seconds) || 120)) * 1000;
    const seen: string[] = [];
    const ok = await this.waitLine(l => alts.length ? alts.some(a => l.toLowerCase().includes(a)) : false, ms, alts.length ? `waiting for "${alts.join('" or "')}"` : 'watching the game', seen);
    return { matched: ok ? seen.at(-1) : null, lines: seen.slice(-60), timed_out: !ok && !this.isPaused(),
      stopped: this.isPaused() ? `ScottMud paused Claude: ${this.reason} Stop and tell the player.` : undefined };
  }

  private dossier(): Players {
    if (!this.d.players) throw new Error('The Codex\'s Players aren\'t available.');
    return this.d.players();
  }

  private guildStore(): Guilds {
    const G = this.d.guilds?.();
    if (!G) throw new Error('The Codex\'s Guilds aren\'t available.');
    return G;
  }
  /** A player's guilds as their title line has them. */
  private guildsIn(x: Person) {
    const r = this.d.guilds?.()?.of(x);
    if (!r) return undefined;
    return { ...Object.fromEntries(Object.entries(r.by).map(([k, t]) => [k, t!.guild ? `${t!.guild.name} ("${t!.title}")` : `not known ("${t!.title}")`])),
      ...(r.loose.length ? { not_placed: r.loose.map(t => `"${t.title}": ${t.slots.join(' or ')}`) } : {}) };
  }

  private personSummary(x: Person) {
    const P = this.dossier();
    const rooms = this.d.mapper().data.rooms;
    const last = x.sightings.at(-1);
    return {
      player_id: x.id, name: x.name, known_as: x.name ? undefined : x.descs[0], descriptions: x.descs, status: x.status, why: x.statusWhy,
      confidence: x.status === 'npc' ? undefined : P.confidence(x),
      title: x.title, ...identityOf(x), title_seen: x.titleAt ? `${x.titleAt} (${x.titleFrom})` : undefined,
      guilds: this.guildsIn(x), affiliations: x.affiliations,
      last_seen: x.lastSeen, last_seen_in: last?.roomId ? (rooms[last.roomId] ? (rooms[last.roomId].short || rooms[last.roomId].name) : last.roomId) : undefined,
      examined: x.looks.length ? x.looks.at(-1)!.at : 'not yet', notes: x.notes.length, label: P.label(x),
    };
  }

  private listPlayers(p: Record<string, unknown>) {
    const P = this.dossier();
    const q = String(p.query ?? '').trim().toLowerCase();
    const people = (p.include_npcs === true ? P.all : P.tracked)
      .filter(x => !q || JSON.stringify([x.name, x.title, x.descs, x.notes.map(n => n.text)]).toLowerCase().includes(q));
    return { count: people.length, people: people.slice(0, 60).map(x => this.personSummary(x)) };
  }

  private convs(): Conversations {
    if (!this.d.conversations) throw new Error('Conversations aren\'t available.');
    return this.d.conversations();
  }

  private listConversations(p: Record<string, unknown>) {
    const C = this.convs();
    const rooms = this.d.mapper().data.rooms;
    const who = String(p.player ?? '').trim();
    const P = this.d.players?.();
    const person = who && P ? P.find(who) : undefined;
    const list = C.all.filter(c => c !== C.current && (p.include_filed === true || !c.filed) && (!who || (person ? c.personIds.includes(person.id) : c.people.some(x => x.toLowerCase().includes(who.toLowerCase())))));
    return {
      count: list.length,
      conversations: list.slice(0, Number(p.limit ?? 30)).map(c => ({
        conversation_id: c.id, room: c.roomId ? (rooms[c.roomId] ? roomTitle(rooms[c.roomId]) : c.roomName) : c.roomName, room_id: c.roomId,
        start: c.start, end: c.end, with: c.people, lines: c.lines.length, filed: c.filed?.summary,
        opening: c.lines.slice(0, 3).map(l => l.text),
      })),
    };
  }

  private getConversation(p: Record<string, unknown>) {
    const C = this.convs();
    const c = C.find(String(p.conversation_id ?? ''));
    if (!c) throw new Error(`No conversation ${p.conversation_id}. list_conversations shows them.`);
    const P = this.d.players?.();
    const rooms = this.d.mapper().data.rooms;
    return {
      conversation_id: c.id, room: c.roomId && rooms[c.roomId] ? roomTitle(rooms[c.roomId]) : c.roomName, room_id: c.roomId, start: c.start, end: c.end,
      with: c.personIds.map(id => { const x = P?.find(id); return x ? { player_id: x.id, name: x.name, descs: x.descs, status: x.status, title: x.title } : { player_id: id }; }),
      also: c.people.filter(l => !c.personIds.some(id => { const x = P?.find(id); return x && P!.label(x) === l; })),
      filed: c.filed,
      lines: c.lines.map(l => `${l.at.slice(11, 19)} ${l.text}`),
    };
  }

  private getPlayer(p: Record<string, unknown>) {
    const P = this.dossier();
    const x = P.find(String(p.player ?? ''));
    if (!x) throw new Error(`No one in the Codex's Players matches "${p.player}". list_players shows who's there.`);
    const rooms = this.d.mapper().data.rooms;
    const rn = (id?: string) => id ? (rooms[id] ? (rooms[id].short || rooms[id].name) : id) : undefined;
    return {
      ...this.personSummary(x),
      signs: (x.signs ?? []).map(s => `${s.points > 0 ? '+' : ''}${s.points} ${s.kind}: ${s.text}`),
      looks: x.looks.slice(-3).map(l => ({ at: l.at, room: rn(l.roomId), text: l.text, possessions: l.possessions })),
      notes: x.notes.map(n => ({ at: n.at, kind: n.kind, text: n.text, source: n.source, room: rn(n.roomId), by: n.by })),
      heard: (x.heard ?? []).slice(-25).map(h => ({ at: h.at, room: rn(h.roomId), text: h.text })),
      conversations: (this.d.conversations?.().all ?? []).filter(c => c.personIds.includes(x.id)).slice(-10).map(c => ({ conversation_id: c.id, start: c.start, room: rn(c.roomId), lines: c.lines.length, filed: c.filed?.summary ?? 'not yet' })),
    };
  }

  /**
   * The zones, kept small enough to read: every zone in one short line, and the full detail (ways out,
   * doors, where its tile sits) only for the zone you're in, its sub-maps, and any you ask for.
   */
  private listZones(p: Record<string, unknown> = {}) {
    const m = this.d.mapper();
    const q = String(p.query ?? '').trim().toLowerCase();
    const want = p.zone_id ? String(p.zone_id) : undefined;
    const here = m.current?.zone;
    const hereTop = (() => { let z = m.zone(here); for (let i = 0; z?.kind === 'interior' && z.parent && i < 20; i++) z = m.zone(z.parent); return z?.id; })();
    const detailed = (z: { id: string; parent?: string }) => want ? z.id === want : z.id === here || z.id === hereTop || z.parent === hereTop || z.parent === here || (!!q);
    const all = m.zones.filter(z => !q || m.zoneTitle(z).toLowerCase().includes(q) || z.name.toLowerCase().includes(q));
    const full = (z: (typeof all)[number]) => {
      const tile = z.kind === 'interior' ? m.subTile(z.id) : null;
      return {
        zone_id: z.id, name: z.name, continent: z.continent, shown_as: m.zoneTitle(z), kind: z.kind, named: !!z.named, rooms: z.rooms, you_are_here: z.id === here || undefined,
        ways_out: m.transitsOf(z.id).map(t => ({ from_room_id: t.from, from: roomTitle(m.data.rooms[t.from]), exit: t.exit, to_room_id: t.to, to_zone: m.zoneTitle(t.zone) })),
        inside: z.kind === 'interior' ? m.zoneTitle(z.parent) : undefined,
        doors: z.kind === 'interior' ? m.doorsOf(z.id).filter(d => d.inward).map(d => ({ from_room_id: d.outside, from: roomTitle(m.data.rooms[d.outside]), door_level: m.data.rooms[d.outside]?.z, exit: d.exit, to_room_id: d.inside })) : undefined,
        tile: tile ? { x: tile.x, y: tile.y, level: tile.z } : undefined,
      };
    };
    const zones = all.filter(z => detailed(z)).map(full);
    const others = all.filter(z => !detailed(z)).map(z => `${z.id} ${m.zoneTitle(z)} (${z.kind}${z.kind === 'interior' ? ` in ${m.zoneTitle(z.parent)}` : ''}, ${z.rooms} rooms)`);
    return {
      you_are_in: m.zoneTitle(m.zoneOf()),
      zones,
      other_zones: others.length ? others : undefined,
      note: 'Full detail is shown for the zone you are in and its sub-maps. For another one, pass zone_id (or query to search by name).',
    };
  }

  private nameZone(p: Record<string, unknown>) {
    const m = this.d.mapper();
    const id = p.zone_id ? String(p.zone_id) : m.current?.zone;
    const name = String(p.name ?? '').trim();
    const continent = p.continent !== undefined ? String(p.continent).trim() : undefined;
    if (!id || !m.zone(id)) throw new Error('No such zone (list_zones shows them).');
    if (!name && continent === undefined) throw new Error('Give a name and/or a continent.');
    if (name) {
      if (m.zone(id)!.named && p.overwrite !== true && m.zone(id)!.name !== name) throw new Error(`It's already named "${m.zone(id)!.name}" (by you or the player). Pass overwrite: true only if that name is wrong.`);
      m.renameZone(id, name);
    }
    if (continent !== undefined) {
      if (m.zone(id)!.kind !== 'land') throw new Error('Only land zones are part of a continent.');
      m.setContinent(id, continent);
    }
    const z = m.zone(id)!;
    return { zone_id: id, name: z.name, continent: z.continent, shown_as: m.zoneTitle(z) };
  }

  private guideBook(): Guides {
    const G = this.d.guides?.();
    if (!G?.data) throw new Error('No quest guides are stored in this ScottMud.');
    return G;
  }
  private guide(id: unknown): Guide {
    const g = this.guideBook().get(String(id ?? ''));
    if (!g) throw new Error(`No guide with id "${id}". find_guides shows the ids.`);
    return g;
  }

  private lib(): Library {
    if (!this.d.library) throw new Error('The library is not available.');
    return this.d.library();
  }

  /** Files a book. Its text comes word for word from the game's recorded replies to the given commands, or from `text`. */
  private saveBook(p: Record<string, unknown>) {
    const r = p.room_id || !p.book_id ? this.target(p.room_id) : undefined;
    const cmds = Array.isArray(p.commands) ? p.commands.map(c => String(c).trim()).filter(Boolean) : [];
    let pages: string[] = [];
    if (cmds.length) {
      const room = r ?? this.d.mapper().current;
      if (!room) throw new Error('ScottMud doesn\'t know which room you are in.');
      const rec = this.d.transcript(room.id);
      const missing: string[] = [];
      for (const c of cmds) {
        const hit = [...rec].reverse().find(e => e.cmd.trim().toLowerCase() === c.toLowerCase());
        if (hit) pages.push(hit.reply); else missing.push(c);
      }
      if (missing.length) {
        const recent = [...new Set(rec.slice(-15).map(e => e.cmd))].join(', ');
        throw new Error(`No recorded reply in this room for: ${missing.join(', ')}. Send those commands first (or pass the text). Recently recorded here: ${recent || 'nothing'}.`);
      }
    } else if (typeof p.text === 'string' && p.text.trim()) pages = [p.text];
    const kw = Array.isArray(p.keywords) ? p.keywords.map(String) : typeof p.keywords === 'string' ? p.keywords.split(',') : undefined;
    const b = this.lib().save({
      bookId: p.book_id ? String(p.book_id) : undefined,
      title: p.title ? String(p.title) : undefined,
      author: p.author !== undefined ? String(p.author) : undefined,
      domain: p.domain ? String(p.domain) : undefined,
      subject: p.subject ? String(p.subject) : undefined,
      summary: p.summary !== undefined ? String(p.summary) : undefined,
      keywords: kw,
      roomId: r?.id, roomName: r ? (r.short || r.name) : undefined,
      source: cmds.length ? cmds.join(', ') : undefined,
      pages,
      append: p.append === true,
    });
    this.d.notice(`Library: filed "${b.title}" under ${b.domain} › ${b.subject}.`);
    return { ok: true, book_id: b.id, title: b.title, domain: b.domain, subject: b.subject, pages: b.pages.length, characters: this.lib().text(b).length,
      passages: passages(b).length, possible_connections: this.offer(`book:${b.id}`, 8) };
  }

  private target(roomId: unknown): Room {
    const m = this.d.mapper();
    const r = roomId ? m.data.rooms[String(roomId)] : m.current;
    if (!r) throw new Error(roomId ? `No room with id "${roomId}" on the map.` : 'The current room is not known yet — ask the player to type "look".');
    return r;
  }

  private roomInfo(roomId?: string) {
    const lies = (dx: number, dy: number, dz: number) => {
      if (!dx && !dy && !dz) return 'on the same square';
      const flat = `${dy < 0 ? 'north' : dy > 0 ? 'south' : ''}${dx > 0 ? 'east' : dx < 0 ? 'west' : ''}`;
      const steps = Math.max(Math.abs(dx), Math.abs(dy));
      const lvl = dz < 0 ? `${-dz} level${dz < -1 ? 's' : ''} down` : dz > 0 ? `${dz} level${dz > 1 ? 's' : ''} up` : '';
      if (!flat) return dz < 0 ? `directly below${dz < -1 ? ` (${lvl})` : ''}` : `directly above${dz > 1 ? ` (${lvl})` : ''}`;
      return `${steps > 1 ? `${steps} squares ` : ''}${flat}${lvl ? `, ${lvl}` : ''}`;
    };
    const r = this.target(roomId);
    const rooms = this.d.mapper().data.rooms;
    return {
      id: r.id, name: r.name, short_description: r.short ?? '(not saved yet: send "glance" and save it with set_room_short)', area: this.d.mapper().areaOf(r)?.name ?? r.area, description: r.desc,
      map_zone: (z => z ? { id: z.id, name: z.name, continent: z.continent, shown_as: this.d.mapper().zoneTitle(z), kind: z.kind, named: !!z.named } : undefined)(this.d.mapper().zone(r.zone)),
      to_other_zones: r.transit ? Object.entries(r.transit).map(([ex, tr]) => ({
        exit: ex, has_led_to: tr.dests.map(d => { const t = rooms[d]; return { room_id: d, room: t ? roomTitle(t) : d, zone: this.d.mapper().zoneTitle(t?.zone) }; }),
        last_refused: tr.refused?.message,
      })) : undefined,
      exits: Object.fromEntries(Object.entries(r.exits).map(([e, to]) => [e, to ? (rooms[to]?.name ?? to) : 'unexplored'])),
      // where it is, and where each exit's room lies from it: what place_room works with
      at: { x: r.x, y: r.y, level: r.z },
      exit_rooms: (xs => xs.length ? Object.fromEntries(xs) : undefined)(Object.entries(r.exits).filter(([, to]) => to && rooms[to]).map(([e, to]) => {
        const t = rooms[to!];
        return [e, { room_id: t.id, at: { x: t.x, y: t.y, level: t.z }, ...(t.zone !== r.zone ? { other_map: this.d.mapper().zoneTitle(t.zone) } : { lies: lies(t.x - r.x, t.y - r.y, t.z - r.z) }) }];
      })),
      typed_directions: (() => {
        // a plain direction this room has no exit for, that ScottMud sends as one of its other exits ("d" → "enter tent")
        const m = this.d.mapper(), out: Record<string, string> = {};
        for (const d of STD_DIRS) {
          if (d in r.exits) continue;
          const e = m.exitTowardTile(r, d) ?? m.exitOutToward(r, d) ?? specialExitFor(r, d, rooms);
          if (e) out[d] = e;
        }
        return Object.keys(out).length ? out : undefined;
      })(),
      refused_exits: r.blocked ?? {},
      exits_that_open_after: r.prereq && Object.keys(r.prereq).length ? r.prereq : undefined,
      if_exit_refused: r.fallback && Object.keys(r.fallback).length ? r.fallback : undefined,
      dangerous: yes(r, 'dangerous') ? 'The player marked this room dangerous: you never go in.' : undefined,
      exits_into_dangerous_rooms: (xs => xs.length ? xs : undefined)(Object.entries(r.exits).filter(([, to]) => to && yes(rooms[to], 'dangerous')).map(([e]) => e)),
      notes: r.notes || undefined,
      findings: (r.findings ?? []).map(f => ({ item: f.item, kind: f.kind, description: f.description, revealed_by: f.revealedBy, exit: f.exit })),
      summary: r.summary || undefined,
      of_interest: textOf(r, 'interest'),
      this_room_is: (xs => (xs?.length ? xs : undefined))(this.d.placesOf?.(r)),
      room_commands: (xs => (xs?.length ? xs : undefined))(this.d.commandsOf?.(r)),
      books_found_here: this.d.library ? (bs => bs.length ? bs.map(b => ({ book_id: b.id, title: b.title, subject: b.subject })) : undefined)(this.d.library().forRoom(r.id)) : undefined,
      recorded_game_text: this.d.transcript(r.id).length,
      exploration: exploreStatus(r),
      is_current: r.id === this.d.mapper().current?.id,
      quest_leads_here: (() => {
        const rel = this.d.quests().forRoom(r.id);
        return rel.length ? rel.map(x => ({ quest_id: x.quest.id, quest: this.d.quests().label(x.quest), status: x.quest.status, leads: x.leads.map(l => `${l.kind}: ${l.text}`) })) : undefined;
      })(),
      quest_orb: (() => { const z = this.d.quests().zoneAtOrb(r.id); return z ? { zone: z.name, orb: z.orb, usage: z.usage } : undefined; })(),
      connections: this.connectionsOf(`room:${r.id}`),
    };
  }

  // ---------------------------------------------------------------- connections

  private conn(): { links: Links; cor: Correlator } {
    if (!this.d.links || !this.d.correlator) throw new Error('Connections aren\'t available in this ScottMud version.');
    return { links: this.d.links(), cor: this.d.correlator() };
  }

  /** A ref from what Claude passed: "quest:x", "room:x"…, or a bare room id. */
  private ref(v: unknown): string {
    const s = String(v ?? '').trim();
    if (!s) throw new Error('A ref is empty.');
    if (/^(?:quest|room|book|passage|question|name):/.test(s)) return s.startsWith('name:') ? `name:${normName(s.slice(5))}` : s;
    if (/^\d+$/.test(s)) return `question:${s}`;
    if (this.d.mapper().data.rooms[s]) return `room:${s}`;
    throw new Error(`"${s}" isn't a ref. Use quest:<id>, room:<id>, book:<id>, passage:<book id>#<n>, question:<n> or name:<text>.`);
  }

  /** What a thing is linked to (confirmed and still-suggested), and the open questions about it. */
  private connectionsOf(ref: string) {
    if (!this.d.links || !this.d.correlator) return undefined;
    const { links, cor } = this.conn();
    const ls = links.forRef(ref);
    const qs = links.questions.filter(q => q.status === 'open' && q.about.includes(ref));
    if (!ls.length && !qs.length) return undefined;
    return {
      links: ls.map(l => { const o = links.other(l, ref); const mine = l.a === ref || l.b === ref ? undefined : (l.a.startsWith('passage:') ? l.a : l.b);
        return { link_id: l.id, kind: l.kind, status: l.status, with: { ref: o, title: cor.title(o) }, via_passage: mine, evidence: l.evidence, source: l.source, shared_words: l.status === 'suggested' ? l.shared : undefined }; }),
      open_questions: qs.length ? qs.map(q => ({ question_id: q.id, question: q.text })) : undefined,
    };
  }

  /**
   * After something is saved, look for likely connections and keep them as suggestions, for Claude to
   * confirm (link) or dismiss (update_link) and for the player to see in Connections.
   */
  private offer(ref: string, limit: number) {
    if (!this.d.links || !this.d.correlator) return undefined;
    const { links, cor } = this.conn();
    cor.invalidate();
    const found = cor.suggest(ref, { limit });
    if (!found.length) return undefined;
    if (this.deferLinks) {
      // describing or exploring: keep them as suggestions for later (the background job, /maintain), and don't slow the walk down
      links.batch(() => { for (const s of found) links.add({ a: s.from ?? ref, b: s.ref, kind: 'related', shared: s.shared, status: 'suggested', by: 'auto' }); });
      return undefined;
    }
    return links.batch(() => ({
      note: 'Possible connections ScottMud found by shared names and rare words. Check each: if it really is connected, call link (right kind, and the exact words that show it); if not, update_link with status "dismissed". Tell the player about real ones.',
      items: found.map(s => {
        const from = s.from ?? ref;
        const l = links.add({ a: from, b: s.ref, kind: 'related', shared: s.shared, status: 'suggested', by: 'auto' });
        return { link_id: l.id, from: { ref: from, title: cor.title(from) }, to: { ref: s.ref, title: s.title }, shared_words: s.shared, text: s.snippet };
      }),
    }));
  }

  /** The whole journey to a room from where Scar is: walking steps and ship crossings, with a cost to rank by. */
  private tripTo(roomId: string): { journey: string; cost: number } {
    const m = this.d.mapper();
    if (m.current?.id === roomId) return { journey: 'you are here', cost: 0 };
    const legs = m.route(roomId, true);
    if (!legs) return { journey: 'no known route (not even by ship)', cost: Infinity };
    let steps = 0, ships = 0;
    const parts: string[] = [];
    for (const l of legs) {
      if (l.kind === 'walk') { steps += l.path.length; parts.push(`walk ${l.path.length} step${l.path.length === 1 ? '' : 's'}`); }
      else { ships++; parts.push(`${l.cmd} to ${m.zoneTitle(l.zone) || 'another land'}`); }
    }
    return { journey: `${parts.join(', then ')}${ships ? ` (${ships} sea crossing${ships === 1 ? '' : 's'})` : ''}`, cost: steps + ships * SEA_CROSSING }; // a shop on foot always beats one across the sea
  }

  private findConnections(p: Record<string, unknown>) {
    const { links, cor } = this.conn();
    const ref = p.ref ? this.ref(p.ref) : p.quest_id ? `quest:${p.quest_id}` : p.book_id ? `book:${p.book_id}` : `room:${this.target(p.room_id).id}`;
    if (!cor.exists(ref)) throw new Error(`Nothing called "${ref}".`);
    const linked = this.connectionsOf(ref);
    const suggestions = cor.suggest(ref, { limit: Math.max(1, Math.min(20, Number(p.limit) || 8)), minScore: 7 });
    const names = refKind(ref) === 'name' ? cor.name(refId(ref)).mentions.slice(0, 30) : undefined;
    return {
      thing: { ref, title: cor.title(ref) },
      linked: linked?.links ?? [],
      open_questions: linked?.open_questions,
      mentioned_in: names,
      not_yet_linked: suggestions.map(s => ({ ref: s.ref, title: s.title, kind: s.kind, via_passage: s.from, shared_words: s.shared, text: s.snippet })),
      note: suggestions.length ? 'not_yet_linked are matches by shared names and rare words, not checked yet. Link the real ones (link, with evidence); they aren\'t saved as suggestions until you do.' : undefined,
      open_questions_total: links.questions.filter(q => q.status === 'open').length,
    };
  }

  private recordFinding(p: Record<string, unknown>) {
    const r = this.target(p.room_id);
    const item = String(p.item ?? '').trim();
    const description = String(p.description ?? '').trim();
    if (!item || !description) throw new Error('item and description are required.');
    const kinds = ['item', 'feature', 'hidden_exit', 'npc', 'note'] as const;
    const kind = (kinds as readonly string[]).includes(String(p.kind)) ? (p.kind as Finding['kind']) : 'feature';
    const f = this.d.mapper().addFinding(r.id, {
      item, description, kind,
      revealedBy: p.revealed_by ? String(p.revealed_by) : undefined,
      exit: p.exit ? String(p.exit) : undefined,
    });
    const npc = kind === 'npc' && this.d.npcs ? this.d.npcs().fromFinding(item, description, r.id) : undefined;
    return { ok: !!f, room: r.id, findings_in_room: r.findings?.length ?? 0, npc_id: npc?.id, ...(kind === 'npc' && !npc ? { npc_note: 'Not in the Codex · NPCs yet: only examined NPCs are. Examine it ("exa <it>") and this write-up joins its entry.' } : {}), possible_connections: this.offer(`room:${r.id}`, 4) };
  }

  /** The combat experience killing it gives Scar (sys/global/formulas.c exp_on_kill), from its size and his, as a range. */
  private killXp(n: Npc): string | undefined {
    if (this.d.killXp) return this.d.killXp(n);
    const sc = this.d.scarStats?.();
    if (!sc) return undefined;
    const size = this.d.npcs!().size(n);
    const vals = Object.values(sc).filter((x): x is { lo: number; hi: number } => !!x);
    if (!size || vals.length < 6) return undefined;
    const ka = { lo: vals.reduce((s, x) => s + x.lo, 0) / 6, hi: vals.reduce((s, x) => s + x.hi, 0) / 6 };
    const a = expOnKill(Math.round(ka.hi), Math.round(size.lo)), b = expOnKill(Math.round(ka.lo), Math.round(size.hi));
    return `about ${Math.min(a, b)}–${Math.max(a, b)} combat experience (its stats average ${Math.round(size.lo)}–${Math.round(size.hi)}, his ${Math.round(ka.lo)}–${Math.round(ka.hi)}; a victim much smaller than him gives little)`;
  }

  private npcEntry(n: Npc) {
    const N = this.d.npcs!();
    const m = this.d.mapper();
    const look = n.looks.at(-1);
    return {
      npc_id: n.id, name: n.name, introduced_as: n.title, kind: n.kind, seen_as: n.descs, sells: n.sells,
      ...(c => ({ is: c.cls === 'npc' ? `NPC (${c.role})` : c.cls === 'mob' ? 'mob' : 'not clear yet', because: c.why }))(N.classify(n)),
      answers_to: n.words,
      appearance: look?.text, equipment: look?.possessions,
      where: n.places.slice(-12).map(p => ({ room_id: p.roomId, room: m.data.rooms[p.roomId] ? roomTitle(m.data.rooms[p.roomId]) : p.roomId, last_seen: p.last })),
      roams: N.roams(n) || undefined,
      what_it_says: n.talk.map(t => t.text),
      fights: n.fights.map(f => ({ at: f.at, outcome: f.outcome, text: f.text })),
      loot: (() => { const per = N.lootPerCorpse(n, i => this.d.sellValue?.(i) ?? null); return per ? { per_corpse_copper: Math.round(per.cc), corpses: per.corpses, items_not_valued_yet: per.unvalued || undefined, drops: n.loot?.items } : undefined; })(),
      sized_up: n.appraisals?.map(a => ({ at: a.at, said: a.text, scar_appraise_enemy_then: a.skill })),
      never_sized_up: !n.appraisals?.length ? 'never sized up: "compare stats with" it when you meet it' : undefined,
      template: (t => t ? { id: t.id, name: t.name, members: N.members(t).length, note: 'One of many made from the same template (random adjectives and features, the rest of the examine shared): one picture for them all. Call them by the template\'s name ("another Fort Sybarus Dwarf Guard"); rename_template if its name could be better (never one the player named).' } : undefined)(N.template(n)),
      xp_per_kill: this.killXp(n),
      special_moves: (sp => sp.length ? sp.slice(0, 6).map(([m, k]) => `${m} (×${k})`) : undefined)(this.d.specials?.(n.id) ?? []),
      difficulty: (d => d ? `${d.label}${d.rough ? ', a rough guess: his appraise enemy is untrained' : ''}` : undefined)(N.difficulty(n)),
      scar_appraise_enemy_now: N.appraise.level,
      notes: n.notes.map(t => t.text),
    };
  }

  /** Send a key the game needs right now (closing the pager), and wait briefly for it to answer. Not counted. */
  private async sendRaw(cmd: string, ms: number) {
    const prev = this.waiting;
    const w: Waiting = { id: -1, lines: [], resolve: () => {}, stopLine: null, lastLineAt: Date.now(), content: true };
    const done = new Promise<void>(r => { w.resolve = r; });
    this.waiting = w;
    this.pageRequested = true;
    w.id = this.d.send(cmd);
    if (w.id >= 0) await Promise.race([done, new Promise<void>(r => setTimeout(r, ms))]);
    this.waiting = prev;
  }


  /**
   * A command that may be a move: if the move is refused where the map knows another way through
   * ("knock" at Bree's gate by night, where by day you just walk), do that and report it.
   */
  private async sendMove(cmd: string, fast = false, readingFlag = false): Promise<unknown> {
    const m = this.d.mapper();
    const from = m.current;
    const r = await this.sendCommand(cmd, fast, readingFlag) as Record<string, unknown>;
    if (!from || m.current?.id !== from.id || r.stopped || this.isPaused()) return r;
    const door = m.doorInstead(from, cmd, String(r.reply ?? ''));
    const fb = door ? [door] : m.fallbackFor(from, cmd);
    if (!fb.length) return r;
    let last: Record<string, unknown> = r;
    for (const c of fb) last = await this.sendCommand(c, fast, false, true) as Record<string, unknown>;
    return { ...last, command: cmd, refused_first: String(r.reply ?? '').split('\n')[0].slice(0, 160),
      fallback_used: `"${cmd}" was refused here, so ScottMud did ${fb.map(x => `"${x}"`).join(', ')}: the map knows that gets you through this way.` };
  }

  /** fast: send as soon as the previous reply is in (exit probing: a burst of one-word moves), skipping the pause and per-minute cap. */
  private async sendCommand(cmd: string, fast = false, readingFlag = false, known = false) {
    const asked = cmd;
    cmd = fixAsk(cmd);
    // an exit that only opens after an action the map knows ("pull leather-bound book"): do that first
    const opened: string[] = [];
    if (!known && !this.busy && !yes(this.d.mapper().leadsTo(this.d.mapper().current, cmd), 'dangerous')) for (const pre of this.d.mapper().prereqFor(this.d.mapper().current, cmd)) {
      const sentAt = Date.now();
      await this.sendCommand(pre, fast, false, true);
      if (isTimedAction(pre)) await this.d.afterSearch?.(sentAt);
      opened.push(pre);
    }
    const cfg = this.d.config();
    if (this.state === 'off') throw new Error('Claude control is turned off in ScottMud (Settings → Claude).');
    if (this.state === 'paused') throw new Error(`Paused: ${this.reason} Only the player can resume (toolbar button in ScottMud). Tell the player what you were doing and wait.`);
    if (!this.d.connected()) throw new Error('ScottMud is not connected to the game.');
    if (this.d.passwordMode()) throw new Error('The game is asking for a password; the player must handle that.');
    if (this.busy) throw new Error('Still waiting for the reply to the previous command. Send one command at a time.');

    // introducing Scar to everyone in the room gives his name away to passers-by: only to one NPC
    if (/^introduce\s+(?:myself|me)\s*$/i.test(cmd.trim())) throw new Error('Not to everyone in the room: that tells passing players who Scar is. Introduce him to the one NPC: "introduce myself to <noun>, with an ordinal if several share it", e.g. "introduce myself to second human".');
    const v = classify(cmd, cfg, new Set([...this.alsoAllowed, ...this.jobAllowed]), Object.keys(this.d.mapper().current?.exits ?? {}), this.jobOverride);
    if (v.kind === 'deny') throw new Error(`Refused by ScottMud: ${v.reason}`);
    const into = this.d.mapper().leadsTo(this.d.mapper().current, cmd);
    if (into && yes(into, 'dangerous')) throw new Error(`Refused by ScottMud: "${cmd}" leads into "${into.short || into.name}", which the player marked as dangerous. You never go in there; find another way or tell the player.`);

    const cur = this.d.mapper().current;
    const roomId = cur?.id ?? '';
    if (this.room.id !== roomId) this.room = { id: roomId, used: 0, asked: new Map(), reminded: false };

    this.busy = true;
    this.lastActiveAt = Date.now();
    try {
      if (v.kind === 'confirm' && !known) {
        this.set('working', `waiting for approval: ${cmd}`);
        const answer = await this.d.ask(cmd, v.verb);
        if (answer === 'skip') throw new Error(`The player declined "${cmd}". Don't retry it; carry on with something else or ask them.`);
        if (answer === 'always') { this.alsoAllowed.add(v.verb); this.d.rememberAllow?.(v.verb); }
        if (this.isPaused()) throw new Error(`Paused: ${this.reason}`);
      }
      if (cfg.presenceMinutes > 0 && Date.now() - this.lastPresenceAt > cfg.presenceMinutes * 60_000) {
        this.pause(`there has been no keyboard or mouse activity in ScottMud for ${cfg.presenceMinutes} minutes, and Genesis doesn't allow automation to run unattended.`);
        throw new Error(`Paused: ${this.reason}`);
      }
      const moving = isStdDir(normalizeDir(cmd)) || Object.keys(cur?.exits ?? {}).includes(cmd.trim().toLowerCase().replace(/\s+/g, ' '));
      // typed out like a person would (not ship moves: a ship waits a minute at most)
      if (!transitKind(cmd) && !/^buy\s+(?:an?\s+)?ticket\b/i.test(cmd.trim())) await this.typeOut(cmd, cfg.typingWpm ?? 40);
      if (this.isPaused()) throw new Error(`Paused: ${this.reason}`);
      if (!this.d.connected()) throw new Error('ScottMud lost the connection to the game.');

      // Never type into an open pager (the player may have left one open): close it first.
      let closedPager = false;
      if (this.pagerOpen) { await this.sendRaw('q', 5000); closedPager = true; }

      this.set('working', cmd);
      const before = this.d.mapper().current?.id;
      const content = CONTENT_VERBS.has(v.verb) || readingFlag;
      if (readingFlag && !CONTENT_VERBS.has(v.verb)) this.d.notice(`Claude sent "${cmd}" as reading: its reply isn't checked against the stop patterns (attacks and tells still are).`);
      const w: Waiting = { id: -1, lines: [], resolve: () => {}, stopLine: null, lastLineAt: Date.now(), content };
      const talking = isTalkCommand(cmd);
      if (talking) this.talk = { target: talkTarget(cmd), until: Date.now() + REPLY_TIMEOUT + TALK_SETTLE.maxMs };
      const done = new Promise<void>(res => { w.resolve = res; });
      this.waiting = w;
      w.id = this.d.send(cmd);
      this.room.used++;
      if (w.id < 0) throw new Error('The command could not be sent.');
      let timedOut = false;
      await Promise.race([done, new Promise<void>(r => setTimeout(() => { timedOut = true; r(); }, REPLY_TIMEOUT))]);
      // A long text stops at "-- More --": page through it (one command, as far as limits go) and return it whole.
      let pages = 1;
      if (this.pagerOpen && !timedOut) {
        w.content = true; // a paged text is content too
        while (this.pagerOpen && !this.isPaused() && pages < PAGE_CAP) {
          this.set('working', `${cmd} (page ${pages + 1})`);
          const next = new Promise<void>(res => { w.resolve = res; });
          this.pageRequested = true;
          w.id = this.d.send('');
          if (w.id < 0) break;
          pages++;
          let slow = false;
          await Promise.race([next, new Promise<void>(r => setTimeout(() => { slow = true; r(); }, REPLY_TIMEOUT))]);
          if (slow) break;
        }
      }
      const pagerCapped = this.pagerOpen && pages >= PAGE_CAP;
      if (this.pagerOpen) await this.sendRaw('q', 5000); // paused mid-read, cap hit, or the game stalled: don't leave the player in the pager
      // Some actions take game time: the result comes after the prompt. Keep listening for it.
      const delayed = timedOut ? undefined : DELAYED.find(d => w.lines.some(l => d.start.test(l.trim())));
      if (delayed && !w.lines.some(l => delayed.end.test(l.trim())) && !this.isPaused()) {
        this.set('working', `${cmd} (waiting for the result)`);
        const later = new Promise<void>(res => { w.resolve = res; });
        w.until = delayed.end;
        await Promise.race([later, new Promise<void>(r => setTimeout(() => { timedOut = true; r(); }, delayed.timeoutMs))]);
      }
      // NPCs often answer after the prompt, sometimes in several lines: wait until they go quiet.
      if (talking && !timedOut && !this.isPaused()) {
        this.set('working', `${cmd} (listening for the answer)`);
        const start = Date.now();
        while (!this.isPaused() && Date.now() - start < TALK_SETTLE.maxMs && Date.now() - w.lastLineAt < TALK_SETTLE.quietMs) {
          await new Promise(r => setTimeout(r, 250));
        }
        if (this.talk) this.talk.until = Date.now() + 2000; // a last line may still be on its way
      }
      this.waiting = null;
      this.lastActiveAt = Date.now();
      const after = this.d.mapper().current;
      const result: Record<string, unknown> = {
        command: cmd,
        reply: w.lines.join('\n') || '(the game printed nothing)',
        room: after ? { id: after.id, name: after.name } : null,
      };
      if (timedOut) result.note = delayed ? 'The result of this action did not arrive in time; check get_output.' : 'No prompt arrived within 20 s; the reply may be incomplete. Check get_output.';
      if (opened.length) result.opened_with = `ScottMud did ${opened.map(x => `"${x}"`).join(', ')} first: the map knows this way only opens after that.`;
      if (after?.id !== before) result.moved = 'You are now in a different room.';
      if (after && yes(after, 'dangerous') && after.id !== before) {
        // walked into one by a way the map didn't know led there: stop at once
        const why = `Claude walked into "${after.short || after.name}", which you marked as dangerous (by "${cmd}", a way the map didn't know led there).`;
        if (!this.isPaused()) this.pause(why); else this.d.notice(`Claude: ${why}`);
        result.dangerous = 'This room is marked dangerous by the player. ScottMud paused you: tell the player where you are and stop.';
      }
      // Exploring: in an indoor place (a building, cave, tent…) that is still on the outdoor map, whether
      // just gone into or explored before sub-maps existed? Claude folds the structure (once per room).
      if (this.exploring && after && after.id !== before && !transitKind(cmd) && !this.insideHinted.has(after.id)) {
        const m = this.d.mapper();
        const z = m.zone(after.zone);
        const firstSentence = (t: string) => t.split(/(?<=[.!?])\s/)[0] ?? '';
        // (open air whatever words it has: "a quiet road inside the North Gate")
        const indoor = !looksOutdoors(after) && INSIDE_RE.test(`${after.short ?? ''} ${after.name} ${firstSentence(after.desc)}`);
        // (open air on a sub-map is left there: a new room stays on the sub-map until he leaves it, the player's rule)
        if (z?.kind === 'land' && ((isEnterCmd(cmd) && !looksOutdoors(after)) || indoor)) {
          // only a place with more than one room inside gets a sub-map: a one-room shop, inn or bank stays on the
          // outer map. So the note comes on the step from one indoor room to a second, not at the door.
          const prev = before ? m.data.rooms[before] : undefined;
          const prevIndoor = !!prev && prev.zone === after.zone && !looksOutdoors(prev) && INSIDE_RE.test(`${prev.short ?? ''} ${prev.name} ${firstSentence(prev.desc)}`);
          if (prevIndoor && prev) {
            this.insideHinted.add(after.id);
            result.inside = `This indoor place goes on past its first room, and it is still on the outdoor map. Fold it now: make_submap with room_ids ["${prev.id}"] (the first room you walked into from outside; floors above and below come along), then carry on (see Sub-maps in your instructions).`;
          }
        }
      }
      let otherMap = false; // into a ship or another land (not a building's inside: that's just a door)
      if (after?.id !== before && after && before && this.d.mapper().data.rooms[before]?.zone !== after.zone) {
        const z = this.d.mapper().zone(after.zone);
        otherMap = !(z?.kind === 'interior' || this.d.mapper().zone(this.d.mapper().data.rooms[before]?.zone)?.kind === 'interior');
        if (!otherMap)
          result.zone = z?.kind === 'interior' ? `You're inside "${z.name}" now: its own small map inside ${(this.d.mapper().zoneTitle(z.parent) || 'the zone')} (the way in is its door; walking and routes go through it as usual).${z.named ? '' : ' Name it with name_zone once you know what this place is ("Bilbo\'s smial", "Eastern watchtower").'}` : `You're back outside, in ${z?.name ?? 'the zone around it'}.`;
        else result.zone = `You're in another zone now: ${z?.kind === 'ship' ? 'a ship' : 'land'} ("${z ? this.d.mapper().zoneTitle(z) : ''}"${z?.named ? '' : ', a placeholder name'}), a separate map. "${cmd}" is kept as the way between the two.${z && !z.named ? ' Once the game tells you what this place (or ship) is called, name it with name_zone.' : ''}${z?.kind === 'land' && !z.continent ? ' Also give it its continent with name_zone (continent: the land mass or domain it is part of, e.g. "Middle Earth"; check list_zones and use exactly the same spelling as a zone already on that continent): different harbours of one continent are separate maps until you walk from one to the other, and then they join.' : ''}`;
      }
      if (!otherMap && after?.id !== before && !moving && !this.probing && !transitKind(cmd)) result.hidden_exit = `"${cmd}" isn't a listed exit, but it took you to a new room: ScottMud saved it on the map as a hidden exit of the room you came from. Record it there (record_finding kind "hidden_exit" with room_id "${before}", exit "${cmd}"), flag that room, look around here briefly, then go back (try "out", "leave", the opposite way, or walk_to "${before}") and finish describing it.`;
      if (talking) {
        const t = noteAsk(this.room.asked, w.lines);
        const N = this.d.npcs?.();
        const rec = t && N ? N.find(t.npc) : undefined;
        if (t && !t.silent) { (this.room.spoke ??= new Set()).add(t.npc); if (rec) N!.markTalk(rec.id, true); }
        if (t?.silent && CORE_TOPICS.includes(t.topic)) {
          const got = this.room.silentCore ??= new Map();
          const s = got.get(t.npc) ?? new Set<string>(); s.add(t.topic); got.set(t.npc, s);
        }
        const mute = !!t && !this.room.spoke?.has(t.npc) && CORE_TOPICS.every(x => this.room.silentCore?.get(t.npc)?.has(x));
        if (t && mute) {
          (this.room.mute ??= new Set()).add(t.npc);
          if (rec) N!.markTalk(rec.id, false);
          result.no_answer = `${t.npc} said nothing at all to help, quest or task: it doesn't talk (a creature or a mob, there to fight or get past). Leave it: ask it nothing more, and don't introduce Scar to it.`;
        } else if (t?.silent) result.no_answer = this.room.spoke?.has(t.npc)
          ? `${t.npc} didn't answer "${t.topic}" at all. They do talk (they answered something else), so it only means this isn't one of their words: keep going with other topics.`
          : `${t.npc} didn't answer "${t.topic}" at all. Finish help, quest and task; if they're silent to all three, they don't talk, and you stop there.`;
        // a real answer to help/quest/task ("I was sent by the captain…", not "I don't know what you mean"):
        // that's what they had to say, so stop pushing the other two
        const said = t ? w.lines.slice(w.lines.findIndex(l => /^You ask /.test(l.replace(/^(?:> ?)+/, '').trim())) + 1).map(l => l.trim()).filter(Boolean) : [];
        if (t && CORE_TOPICS.includes(t.topic) && said.length && !said.every(l => DONT_KNOW_RE.test(l))) (this.room.answered ??= new Set()).add(t.npc);
        const left = t && !this.room.answered?.has(t.npc) && !mute ? CORE_TOPICS.filter(x => !this.room.asked.get(t.npc)?.has(x)) : [];
        if (t && left.length) result.still_to_ask = `Also ask ${t.npc}: ${left.map(x => `"${x}"`).join(', ')} (NPCs with quests usually react to one of help, quest and task, and often to only one).`;
      }
      if (pages > 1) result.pages = `${pages} pages, read in full by ScottMud (the "-- More --" prompts are left out).`;
      if (pagerCapped) result.note = `This text is longer than ${PAGE_CAP} pages: ScottMud stopped there and closed the pager.`;
      if (closedPager) result.pager_closed = 'The game\'s "-- More --" pager was open from before, so ScottMud closed it ("q") before sending this.';
      if (this.pagerOpen) result.pager = 'pager open: the game is still showing "-- More --" and ScottMud couldn\'t close it. Tell the player.';
      if (cmd !== asked) result.note = `ScottMud sent "${cmd}" instead of "${asked}": in Genesis everything after the NPC's name is said out loud, so never put "about" in an ask.`;
      if (this.isPaused()) result.stopped = `ScottMud paused Claude: ${this.reason} Stop sending commands and tell the player.`;
      return result;
    } finally {
      this.busy = false;
      this.waiting = null;
      if (this.state === 'working') this.set('idle', '');
    }
  }
}
