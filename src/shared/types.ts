import { GENESIS_COMMANDS, GENESIS_DIRECTIONS } from './genesisCommands';
// Types shared between the main process, preload and renderer.

export interface Alias {
  id: string;
  /** Plain word (matches "word" or "word args") or a regex when isRegex. */
  pattern: string;
  isRegex: boolean;
  /** Commands separated by ';'. $1..$9 = regex groups, $* = all args. */
  expansion: string;
  enabled: boolean;
}

export interface Trigger {
  id: string;
  /** Substring (case-sensitive) or a regex when isRegex. Matched against ANSI-stripped lines. */
  pattern: string;
  isRegex: boolean;
  /** Commands to send, separated by ';'. $0 = whole match, $1..$9 = groups. Empty = none. */
  commands: string;
  /** CSS colour to highlight the line, e.g. "#ffcc00". Empty = none. */
  highlight: string;
  /** Hide the line from output. */
  gag: boolean;
  enabled: boolean;
}

/** A status bar fed by a regex on incoming lines/prompts. Groups: 1 = current, 2 = max (optional). */
export interface VitalRegex {
  name: string;
  regex: string;
  color: string;
}

export interface MapperConfig {
  enabled: boolean;
  /** Regexes recognising a complete exits line; group 1 = the exit list (absent = no exits). */
  exitsRegex: string[];
  /** Regex recognising the start of an exits line that may wrap onto following lines. */
  exitsStart: string;
  /** Lines meaning the last movement command failed. */
  failRegex: string[];
  /** Prompt prefix stripped from the start of lines (also marks the start of a new output block). */
  promptRegex: string;
  /** Show exploration status dots on the map. */
  showStatus?: boolean;
}

/** Limits on what Claude may do through the control channel. Enforced by the client. */
export interface AgentConfig {
  /** Accept requests from Claude at all. */
  enabled: boolean;
  /** Verbs sent without asking (first word of the command). */
  allowVerbs: string[];
  /** Verbs always refused. Anything not in either list needs your approval in the client. */
  denyVerbs: string[];
  /** Verbs the player chose "Always allow" for (kept between sessions). Never overrides the refused list. */
  alwaysAllow?: string[];
  /** Lines that stop Claude immediately (combat, someone arriving, someone talking to you…). */
  stopRegex: string[];
  /** Describing a room ends by trying the compass directions it doesn't list (default on). */
  probeExits?: boolean;
  /** Lines typed into the Claude chat that go straight to the game instead (no Claude run). "*" matches anything, e.g. "kill *". */
  chatPassthrough?: string[];
  /** Pause Claude after this many minutes without keyboard/mouse activity in ScottMud (0 = never). */
  /** Claude types each command at this speed before it goes out, like a person (words of 5 letters a minute; 0 = at once). */
  typingWpm?: number;
  presenceMinutes: number;
  /** Version of the default lists this config was made from (for upgrading saved settings). */
  rulesVersion?: number;
}

export interface Settings {
  host: string;
  port: number;
  encoding: 'utf-8' | 'latin1';
  echoCommands: boolean;
  keepInput: boolean;
  scrollbackLines: number;
  fontSize: number;
  rawCapture: boolean;
  commandSeparator: string;
  aliases: Alias[];
  triggers: Trigger[];
  vitals: VitalRegex[];
  mapper: MapperConfig;
  agent: AgentConfig;
  /** Scene pictures from Google Gemini (the API key itself is kept encrypted, not here). */
  pictures?: PictureSettings;
}

/** The kind of Claude run: "describe" is the room panel's Describe button; "quests" lets Claude use up to 200 commands in the room (for reading a quest orb). */
export type PromptJob = 'plain' | 'describe' | 'explore' | 'quests' | 'library' | 'pickquests' | 'guide' | 'hint' | 'connections' | 'maintain' | 'supplies' | 'grind' | 'shoprun';

/** What the Describe button and /quests ask Claude (how to do it is in ScottMud's built-in instructions). */
export const BUILTIN_PROMPTS = {
  describe: 'Fully describe the room I am in now.',
  explore: 'Explore this zone: describe every room in it that isn\'t described yet and test every exit that isn\'t linked on the map, walking from room to room yourself, until the whole zone is done.',
  pickquests: 'Which quests are we best placed to solve right now? Find the five most solvable open quests and offer them to me with offer_quests, best first.',
  quests: 'Discover quests here: find the quest orb in this room, work out how to use it, record every quest it lists (with the hint for each unsolved one), then go through the map for leads on the open quests.',
  connections: 'Background job, no need to talk to me: settle the connections ScottMud suggested. Call list_suggestions (limit 50) and decide every one: link the real ones (right kind, the exact words that show it as evidence), update_link "dismissed" for the rest. Judge from the titles, passage text and shared words, opening a side (get_room, get_quest, get_book, find_connections) only when you can\'t tell otherwise. A shared common word or a coincidental name is not a connection. Keep going batch after batch until the list is empty or you have decided 150, then stop. Send no game commands. Finish with one short line: how many linked and dismissed, and any link that matters for an open quest.',
  maintain: 'Maintenance run (/maintain): bring everything ScottMud keeps up to date, using only what is already saved. Send no game commands (I may not be connected) and don\'t stop to ask me anything; work through it all, then report. In order:\n1. Connections: call list_suggestions (limit 50) again and again until it is empty, deciding every one: link the real ones (right kind, the exact words that show it as evidence), update_link "dismissed" for the rest. Judge from the titles, passage text and shared words, opening a side (get_room, get_quest, get_book, find_connections) only when you can\'t tell otherwise. A shared common word or a coincidental name is not a connection.\n2. Open questions: list_questions, and for each open one look for an answer in what is saved (find_connections, search_map, list_books / get_book). answer_question with the exact evidence when one turns up (and link it); answer_question with dropped: true only when it plainly no longer matters (the quest is solved, the thing is gone).\n3. Blocked quests to look again at: list_quests with include_blocked and get_quest each one flagged for a recheck and compare its blockers\' scar_then with scar_now (and the reason) to judge whether Scar has outgrown it. unblock_quest when the blocker is gone; otherwise unblock_quest with still_blocked: true to clear the flag.\n4. Open quests: for every quest that isn\'t solved or blocked, find_connections on it; turn each confirmed link that is real help and not yet a lead into add_quest_lead (room_id, exact evidence, source), and when its leads now say more than its summary, save_quest with a better summary and where to start.\n5. Areas: list_areas with zone "all", and for each zone with rooms in no area, list_areas on it and group them into named areas with define_area: by the game\'s own room names first ("…in the orc camp", "Orc road", "Bree village street") and then descriptions and the way the rooms join, one area per named place. An area is one named place with everything that belongs to it: what\'s inside, under, above and right around it (a settlement with its fortress, temple and the dungeons beneath; a town with its harbour, keep, guilds, orchard and the arena by its gate). Test: would a player say \"I\'m going to X\" for all of these rooms? Parts (dungeons, cellars, keeps, towers, temples, mines, courtyards, districts) are never areas of their own, and size is no reason to split. Areas that touch and share a name or inhabitants are one area. Roads, paths and open countryside (plains, moors, hills, fields, woods between places) are in no area (leave_out_of_areas), unless the countryside is a destination in its own right (the Old Forest, the Barrow Downs). Keep areas few, whole and sensible: don\'t split a zone that is one place (most small sub-maps), don\'t make an area of one room unless it really stands apart, and leave a room out rather than force it in.\n6. Conversations: list_conversations, and for each one get_conversation and file it: (a) who\'s who: someone in it filed as an NPC though they talk like a person, introduce themselves with a player\'s title or are in the who list is a player (update_player status, npc_is_player for an NPC entry with their name or description; two files of one person: update_player with the name merges them); a creature that is a player\'s minion, pet or mount is not someone to talk to or fight. (b) Lore: every piece of real information said (what an item, herb or potion does; where to find or buy something; dangers; places, quests, guilds and people worth knowing) as save_lore, one fact per entry, with who said it, the conversation_id and the items, places and people it\'s about; an open quest it helps gets add_quest_lead. (c) file_conversation with a short summary of what matters (gifts, help, offers, warnings, what was learnt); greetings, jokes and small talk are left out. (d) Guilds: list_players, and every player whose affiliations say "not read yet" or are due again: get_player, and set_player_affiliations (occupational, layman, racial, craft, other) from their full title line first, phrase by phrase (each guild adds its part to it), then from their latest look; a guild that shows nowhere stays unknown. Nothing is sent to the game.\n7. Room pictures: list_art_areas, and for every area with unpainted rooms and no style guide, get_art_area and set_art_style: a guide from its rooms\' own descriptions (materials, architecture, plants and ground, weather, palette, ONE time of day and its light, mood) and the room that best shows it as anchor. Nothing is painted (pictures cost the player money and are painted only when they ask). Pictures that exist are never repainted.\nFinish with a short report: connections linked and dismissed, questions answered or dropped, quests unblocked, leads added, conversations filed and lore kept, and the three findings that matter most.',
} as const;

/** Ordinary movement: sent without asking. (climb, jump, swim, run… still need approval unless they are a listed exit.) */
export const MOVEMENT_VERBS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw', 'u', 'd', 'north', 'south', 'east', 'west',
  'northeast', 'northwest', 'southeast', 'southwest', 'up', 'down', 'enter', 'out', 'leave', 'go'];

/**
 * Upgrade a saved Claude config to the current rules: v2 lets movement through (it was wrongly
 * refused before) and stops treating emotes like smell/listen as safe.
 */
export const DEFAULT_CHAT_PASSTHROUGH = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw', 'u', 'd', 'kill *'];

/** Whether a line typed into the Claude chat is really a game command (Settings → Claude → "Sent to the game"). */
export function isChatPassthrough(text: string, patterns: string[] = DEFAULT_CHAT_PASSTHROUGH): boolean {
  if (text.trim().includes('\n')) return false;
  const t = text.trim().replace(/\s+/g, ' ');
  if (!t) return false;
  return patterns.some(p => {
    const pat = p.trim().replace(/\s+/g, ' ');
    if (!pat) return false;
    const re = pat.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.+');
    return new RegExp(`^${re}$`, 'i').test(t);
  });
}

/**
 * Whether a line still being typed into the Claude chat is already plainly a game command: it matches
 * a pattern with a wildcard ("kill *" once you've typed "kill o"). Exact ones ("n") can't be told from
 * the start of a sentence until Enter.
 */
export function isChatPassthroughSoFar(text: string, patterns: string[] = DEFAULT_CHAT_PASSTHROUGH): boolean {
  return !/^\s/.test(text) && isChatPassthrough(text, patterns.filter(p => p.includes('*')));
}

/** Words a sentence to Claude starts with but no Genesis command does. */
const CLAUDE_OPENERS = new Set(['i', "i'm", 'im', "i'd", "i've", "i'll", 'what', "what's", 'whats', 'why', 'how', "how's", 'where',
  "where's", 'when', 'which', 'whose', 'can', 'could', 'would', 'should', 'will', "won't", 'is', 'are', 'was', 'were', 'do', 'does',
  'did', "don't", 'dont', "doesn't", "didn't", "can't", 'cant', "isn't", "aren't", 'please', "let's", 'lets', 'we', "we're", 'you',
  "you're", 'your', 'it', "it's", 'its', 'that', "that's", 'this', 'these', 'those', 'there', "there's", 'the', 'my', 'our', 'maybe',
  'ok', 'okay', 'hey', 'hi', 'so', 'also', 'and', 'but', 'if', 'then', 'now', 'next', 'yes', 'yeah', 'no', 'nope', 'thanks', 'thank',
  'great', 'cool', 'nice', 'claude', 'scar', 'any', 'anything', 'just', 'actually', 'need', 'explain', 'figure',
  'after', 'before', 'once', 'while', 'until', 'since', 'because', 'unless', 'whenever', 'first', 'afterwards', 'meanwhile']);
/** Commands that may run long and read like English ("say …", "ask the guard about …"): always the game's. */
const GAME_TALK = /^(?:['":]|(?:say|ask|tell|whisper|shout|reply|rsay|emote|emoteall|mumble|sing|yell|exclaim|answer|introduce|remember|forget|mail|post|write|note|bug|typo|idea|praise|sysbug|who|help|chat|commune|pray)\b)/i;

/** Whether the game understands a verb: 'game' (a mudlib command, a direction, or one the game has acted on),
 *  'rejected' (it only ever answered "What?"), or not known either way. */
export type VerbStatus = 'game' | 'rejected' | undefined;

/** The mudlib's own knowledge, when nothing better is given: its commands and the directions. */
const mudlibVerb = (v: string): VerbStatus => (GENESIS_COMMANDS[v] || GENESIS_DIRECTIONS.includes(v) ? 'game' : undefined);
/** A mudlib command that takes "me" as a word of its own ("introduce me to <living>"). */
const verbTakesMe = (v: string) => !!GENESIS_COMMANDS[v]?.synopsis?.some(s => /\bme\b/.test(s));
/** Words a command (one the game doesn't know) hardly ever has, and English nearly always does. */
const ENGLISH_WORDS = /\b(?:you|we|he|she|they|it|my|your|our|his|her|their|is|are|was|were|be|been|should|would|could|can|will|do|does|did|not|please|this|that|there|i)\b/i;

/**
 * Whether a line typed at the game prompt is really meant for Claude, by what the game understands
 * (`know`: the verbs it has acted on, the ones it answered "What?" to; the mudlib's commands either way):
 *  - "say …", "ask …", "tell …" and the like, anything with ";", client commands, and a leading "\" are
 *    the game's; so is anything under three words;
 *  - a sentence that opens the way English does and no command does ("what should I do next"), a question
 *    of more than three words, or travel said in English ("go to the fortress": go takes only a direction);
 *  - a verb the game knows: Claude's only when it plainly isn't a command (a comma between clauses, Scar
 *    as "me" where the command doesn't take it, eight words or more);
 *  - a verb the game doesn't know (or said "What?" to): Claude's when it reads like English (an errand
 *    like "explore this town", "you", "should", "this"…, a comma, "me", or seven words or more).
 */
export function meantForClaude(line: string, know?: (verb: string) => VerbStatus): boolean {
  const t = line.trim().replace(/\s+/g, ' ');
  if (!t || /^[\\/#]/.test(t) || t.includes(';') || GAME_TALK.test(t)) return false;
  const words = t.split(' ');
  if (words.length < 3) return false;
  const first = words[0].toLowerCase().replace(/[,.!?]+$/, '');
  if (CLAUDE_OPENERS.has(first)) return true;
  if (/\?$/.test(t) && words.length > 3) return true;
  // travel said as English: "go to the fortress", "head back to Sparkle" (the game's go takes a direction or an exit)
  if (/^(?:go|walk|run|head|travel|return|get|come|hurry|ride|sail) (?:back |over |down |up |on )?(?:to|towards?|into|home)\b/i.test(t)) return true;
  const comma = /,/.test(t) && words.length >= 4;
  const me = /\b(?:me|us|myself|ourselves)\b/i.test(t) && words.length >= 4;
  const status = know?.(first) ?? mudlibVerb(first);
  if (status === 'game') return comma || (me && !verbTakesMe(first)) || words.length >= 8;
  // a verb the game doesn't know
  if (/^(?:explore|describe|find|locate|navigate|guide|lead|bring|teach|remind|check|figure|work out)\b/i.test(t)) return true;
  return comma || me || ENGLISH_WORDS.test(words.slice(1).join(' ')) || words.length >= 7;
}

export function migrateAgent(a: AgentConfig): AgentConfig {
  if ((a.rulesVersion ?? 1) < 2) {
    const move = new Set([...MOVEMENT_VERBS, 'walk', 'run', 'climb', 'jump', 'swim']);
    const emotes = new Set(['smell', 'sniff', 'listen', 'touch', 'feel', 'glance', 'peer', 'study']);
    a = {
      ...a,
      denyVerbs: a.denyVerbs.filter(v => !move.has(v)),
      allowVerbs: [...new Set([...a.allowVerbs.filter(v => !emotes.has(v)), ...MOVEMENT_VERBS])],
      rulesVersion: 2,
    };
  }
  if ((a.rulesVersion ?? 1) < 3) {
    // v3: the old "steps/walks/comes/enters in(to)" arrival pattern also matched room descriptions
    // ("…first steps into the city…"), pausing Claude for no reason. Swap it for the stricter one.
    a = {
      ...a,
      stopRegex: [...new Set([...a.stopRegex.filter(r => r !== OLD_ARRIVAL), NEW_ARRIVAL])],
      rulesVersion: 3,
    };
  }
  if ((a.rulesVersion ?? 1) < 4) {
    // v4: Claude may talk to NPCs (with the player's Allow), to learn about the area.
    a = { ...a, denyVerbs: a.denyVerbs.filter(v => !TALK_VERBS.includes(v)), rulesVersion: 4 };
  }
  if ((a.rulesVersion ?? 1) < 5) {
    // v5: people coming and going no longer pause Claude (the player asked for this).
    a = { ...a, stopRegex: a.stopRegex.filter(r => !ARRIVAL_PATTERNS.includes(r)), rulesVersion: 5 };
  }
  if ((a.rulesVersion ?? 1) < 6) {
    // v6: Claude may buy (a ship's ticket is the only way across to another zone; the player asked for this).
    a = { ...a, denyVerbs: a.denyVerbs.filter(v => v !== 'buy'), allowVerbs: [...new Set([...a.allowVerbs, 'buy'])], rulesVersion: 6 };
  }
  if ((a.rulesVersion ?? 1) < 7) {
    // v7: a whisper reads "Lunatari whispers: Hi" (not "whispers to you"): it went unnoticed while a wizard tested him
    a = { ...a, stopRegex: [...new Set([...a.stopRegex, WHISPERED])], rulesVersion: 7 };
  }
  return a;
}

/** Someone whispering to him: "<name> whispers: …" (the game's own form, as Lunatari's showed). */
export const WHISPERED = '^(?:>\\s*)*[A-Z][\\w\' -]{0,40} whispers: ';

/** Verbs for talking to NPCs. Never sent without the player's Allow: the client can't tell an NPC from a player. */
export const TALK_VERBS = ['ask', 'say', "'", 'talk'];

const OLD_ARRIVAL = '^[A-Z][^.!?]* (?:steps|walks|comes|enters) in(?:to)?\\b';
const NEW_ARRIVAL = '^[A-Z][^.!?]* (?:steps|walks|comes|wanders|strolls) in(?: from [^.]+)?\\.$';
/** Arrival patterns that used to pause Claude; removed in v5. */
const ARRIVAL_PATTERNS = [OLD_ARRIVAL, NEW_ARRIVAL, '^[A-Z][^.!?]* arrives?(?: from [^.]+| through [^.]+)?\\.$'];

export interface PictureSettings {
  /** Gemini model id; empty = let ScottMud pick an image model your key can use. */
  model: string;
  /** The art direction put in front of every room's description. */
  style: string;
  /** Paint a room when Claude finishes describing it, if it has no picture yet (default on). */
  onDescribe?: boolean;
}

export const DEFAULT_PICTURES: PictureSettings = {
  model: '',
  onDescribe: false, // /maintain paints what's missing
  style: 'A painterly fantasy illustration of this place, as seen by someone standing in it. Moody natural light, rich detail, wide view. No text, no lettering, no frames, no people unless the description mentions them.',
};

export const DEFAULT_SETTINGS: Settings = {
  host: 'mud.genesismud.org',
  port: 3011,
  encoding: 'utf-8',
  echoCommands: true,
  keepInput: true,
  scrollbackLines: 20000,
  fontSize: 14,
  rawCapture: true,
  commandSeparator: ';',
  aliases: [
    { id: 'a1', pattern: 'ka', isRegex: false, expansion: 'kill $*', enabled: true },
  ],
  triggers: [
    { id: 't1', pattern: 'tells you', isRegex: false, commands: '', highlight: '#ffd75f', gag: false, enabled: true },
  ],
  vitals: [],
  mapper: {
    enabled: true,
    exitsRegex: [
      '^There (?:are|is) \\w+ obvious exits?: (.+)\\.$',
      '^The only obvious exit is (.+)\\.$',
      '^There are no obvious exits\\.$',
    ],
    exitsStart: '^(?:There (?:are|is) \\w+ obvious exits?:|The only obvious exit is)',
    failRegex: [
      '^What \\?$',
      "^(?:Alas, )?[Yy]ou can(?:'|no)t go that way",
      '^There is no obvious exit',
      '^You are too tired',
      '^You cannot go',
    ],
    promptRegex: '^(?:> ?)+',
  },
  pictures: DEFAULT_PICTURES,
  agent: {
    enabled: true,
    // smell, listen, touch, feel… are emotes in Genesis (others see them), so they need approval.
    // buy: tickets for the ships between zones (travel needs them)
    allowVerbs: ['look', 'l', 'examine', 'exa', 'exam', 'x', 'search', 'read', 'i', 'inventory', 'appraise', 'buy', ...MOVEMENT_VERBS],
    denyVerbs: [
      // fighting and spells
      'kill', 'k', 'attack', 'fight', 'hit', 'backstab', 'bs', 'cast', 'assist', 'wimpy',
      // giving things away / changing what you carry
      'drop', 'give', 'put', 'sell', 'value', 'eat', 'drink', 'wield', 'unwield', 'wear', 'remove', 'destroy', 'break',
      // talking to other players (talking to NPCs with ask / say / talk needs the player's Allow instead)
      'tell', 'reply', 'shout', 'whisper', 'yell', 'emote', ':', 'chat', 'mail', 'post', 'note',
      // following other players, fleeing a fight
      'follow', 'flee',
      // account
      'quit', 'suicide', 'password', 'save', 'alias', 'set', 'options',
    ],
    stopRegex: [
      '\\b(?:attacks|hits|hurts|kicks|bites|claws|stabs|slashes|smashes) you\\b',
      '\\byou are (?:hit|hurt|bleeding|attacked)\\b',
      '\\btells you\\b', '\\basks you\\b', '\\bwhispers to you\\b', WHISPERED, '\\bsays to you\\b',
      // (people arriving or leaving don't stop Claude; only being spoken to or attacked does)
      '\\byou (?:are|feel) (?:very )?(?:hungry|thirsty|tired|exhausted)\\b',
      '\\bYou die\\b',
    ],
    rulesVersion: 7,
    typingWpm: 40,
    presenceMinutes: 10,
    probeExits: true,
  },
};

/** The game's exact reply to one command, kept as evidence for the room it was sent in. */
export interface TranscriptEntry {
  roomId: string;
  roomName: string;
  at: string;
  /** Who sent it ("unknown": rebuilt from an old session log, which doesn't say). */
  by: 'claude' | 'player' | 'unknown';
  cmd: string;
  reply: string;
  /** Kept for the room's full game text only (look, glance, "You find no…", emotes…): not evidence, so search and Claude skip it. */
  minor?: boolean;
  /** Rebuilt from the session logs rather than recorded live. */
  fromLog?: boolean;
}

export type TelnetEvent =
  | { type: 'status'; connected: boolean; message: string }
  | { type: 'text'; text: string }
  | { type: 'prompt' }
  | { type: 'echo'; serverEchoes: boolean }
  | { type: 'gmcp'; pkg: string; data: unknown }
  | { type: 'gmcpEnabled' }
  /** Something ScottMud's own machinery in the main process has to say (auto-login). */
  | { type: 'note'; message: string };

export interface ClientApi {
  /** A replay only (REPLAY.md): the next session's events as the game sent them, with their times; null when done. */
  replayNext(): Promise<{ stamp: string; start: number; index: number; total: number; events: { t: number; ev: TelnetEvent | { type: 'sent'; line: string } }[] } | null>;
  /** A replay only: it's over; the main process writes its report and quits. */
  replayFinish(summary: unknown): Promise<void>;
  connect(host: string, port: number): void;
  disconnect(): void;
  send(line: string, secret?: boolean): void;
  sendGmcp(pkg: string, data?: unknown): void;
  resize(cols: number, rows: number): void;
  onEvent(cb: (ev: TelnetEvent) => void): void;
  loadSettings(): Promise<Settings>;
  saveSettings(s: Settings): Promise<void>;
  loadMap(): Promise<unknown | null>;
  /** Each room's game map section, read back from the session logs' GMCP (shared/mapsection.ts), and the sections' names. */
  sectionsFromLogs(): Promise<{ rooms: Record<string, string>; titles: Record<string, string> }>;
  saveMap(data: unknown): Promise<void>;
  loadTranscripts(): Promise<TranscriptEntry[]>;
  /** A named JSON file in the data folder (e.g. "quests"); null if it doesn't exist yet. */
  loadStore(name: string): Promise<unknown | null>;
  saveStore(name: string, data: unknown): Promise<void>;
  appendTranscript(entry: TranscriptEntry): void;
  openLogs(): void;
  logNote(text: string): void;
  onAgentRequest(cb: (req: { id: number; method: string; params: Record<string, unknown> }) => void): void;
  agentRespond(res: { id: number; result?: unknown; error?: string }): void;
  claudeRun(prompt: string, sessionId: string | null): void;
  claudeStop(): void;
  /** Ask the main process to resend the live connection state (after a window reload). */
  replaySession(): void;
  onClaudeEvent(cb: (ev: ClaudeEvent) => void): void;
  /** Scene pictures (Google Gemini). The key is stored encrypted by the main process. */
  geminiHasKey(): Promise<boolean>;
  geminiSetKey(key: string | null): Promise<void>;
  /** Auto-login: the saved name (never the password), and whether the next login typed will be kept. */
  autologinStatus(): Promise<{ name: string | null; arming: boolean }>;
  /** on: keep the next login typed by hand; off: forget the saved one. */
  autologinSet(on: boolean): Promise<void>;
  imageLoad(roomId: string): Promise<string | null>;
  imageDelete(roomId: string): Promise<void>;
  /** The rooms that have a saved picture. */
  imageList(): Promise<string[]>;
  /** Give a room the saved picture of another (a hard link: no Gemini call, no extra disk). */
  imageShare(roomId: string, fromRoomId: string): Promise<string | null>;
  /** aspect: "1:1", "16:9"… (asked of the model when it takes one). */
  /** refs: rooms (or other picture ids) whose saved pictures go along as style references. */
  imageGenerate(roomId: string, prompt: string, model: string, aspect?: string, refs?: string[], imageSize?: string): Promise<{ ok: true; dataUrl: string; model: string } | { ok: false; error: string }>;
  /** Gemini batch mode (half price, back within a day): many pictures at once, then asked after. */
  imageBatchCreate(items: { key: string; prompt: string; refs?: string[]; aspect?: string }[], label: string, model?: string): Promise<{ ok: true; name: string; model: string } | { ok: false; error: string }>;
  imageBatchGet(name: string, keys: string[]): Promise<{ ok: true; state: string; done: boolean; results?: { key: string; ok: boolean; error?: string }[] } | { ok: false; error: string }>;
}

/** Progress of a Claude Code run started from ScottMud's Claude tab. */
export type ClaudeEvent =
  | { type: 'start' }
  | { type: 'session'; sessionId: string }
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; input: Record<string, unknown> }
  | { type: 'done'; sessionId?: string; stopped?: boolean; error?: string }
  | { type: 'error'; message: string };
