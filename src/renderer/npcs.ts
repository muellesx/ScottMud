// The NPC compendium: every distinct NPC (every opponent) Scar has met, one entry each, kept in
// npcs.json. The point is to know unique opponents, so the same mob met again, anywhere, is the same
// entry, even when the game dresses it in randomly generated adjectives ("a jaw-gnashing slovenly male
// goblin", then "a long-toothed lean male goblin"): those are matched on what the code underneath
// always writes (the examine text past the first line, minus health, mood, size and gear), plus the
// kind of creature ("male goblin"). An entry is only made when an examine shows it's an NPC, or Claude
// records one while describing a room; a sighting of a description already known adds where it was.
//
// One examine settles player or NPC (players have things only characters show: see players.ts,
// examSigns). Anyone seen but never examined is listed as needing attention, in the Players and NPCs
// windows both.
//
// Kept for each: its names and the descriptions it has worn, how it looks and what it carries (from
// examining it), where it's been seen (a mob seen in several rooms roams), what it has said or answered
// (from Claude's write-ups), fights with it and how they went, and notes. How dangerous it is to Scar
// comes later.

import { descKey, examSigns, LIKELY_AT, possessionsIn, playerLike, stripPosture } from './players';
import type { LootDrop } from './loot';

import { compareRatio } from './mechanics';
import { inferStats, type CompareReading, type StatEstimates } from './foestats';
import type { Estimate } from './estimate';
import { headNoun } from './pickword';
import { TITLES, TITLE_LEVELS } from './character';
import { LADDERS } from './stats';
export interface NpcLook { at: string; roomId?: string; text: string; possessions: string[] }
export interface NpcPlace { roomId: string; first: string; last: string }
export interface NpcFight { at: string; roomId?: string; outcome: 'started' | 'won' | 'lost' | 'fled' | 'it fled'; text?: string; /** how long it took to kill (ms with Scar's focus on it) */ ms?: number; /**
   * How this very one sized up against Scar then (rankOfCompare: -3 far weaker … +3 far stronger). Copies of one
   * kind can roll different stats (Westfold's orcs), so each fight keeps its own foe's reading.
   */
  stats?: StatBands }
export interface NpcNote { at: string; text: string; by: 'claude' | 'player' | 'auto'; roomId?: string; source?: string }
/** "compare stats with <it>": what Scar made of it, and how good his appraise enemy skill was then. */
export interface NpcAppraisal { /** Scar's own stats as it was made: what the words were measured against. */ against?: StatBands; at: string; roomId?: string; /** The game's words, as said (evidence: the steps are read from them). */ text: string; skill: string; rev: number; /** Its own stats, as that reading puts them: each line's band against Scar's own stats then (nothing kept relative to him). */ stats?: StatBands; /** The start of the game it was read in. */ boot?: string; /** The only one of its description in the room then. */ alone?: boolean }

/**
 * One "compare stats with" reply read stat by stat (cmd/live/state.c words each line): the step (0 about the same,
 * 1 "a bit", 2 plain, 3 "much") signed + when it's ahead of Scar, and the stat it's about.
 */
function compareSteps(text: string): { stat: (typeof STAT_KEYS)[number]; deg: number; line: string }[] {
  const out: { stat: (typeof STAT_KEYS)[number]; deg: number; line: string }[] = [];
  for (const raw of text.split('\n')) {
    const l = raw.trim();
    // (what someone says while the reply comes in isn't part of it)
    if (/\b(?:says?|shouts?|asks?|yells?|whispers?|exclaims?|growls?)\b[^:]*:/i.test(l)) continue;
    const stat = statOfLine(l);
    if (!stat) continue;
    let deg = /\b(?:about (?:as|the same)|equal(?:ly)?|similar)\b/i.test(l) ? 0 : /\b(?:a (?:little )?bit|slightly|a little|somewhat)\b/i.test(l) ? 1 : /\b(?:much|far|a lot|way|considerably|vastly|incredibly)\b/i.test(l) ? 3 : 2;
    // "You are … than it": Scar ahead; "It is … than you": it is. ("weaker"/"clumsier"/"dumber" turn it round)
    const worse = /\b(?:weaker|clumsier|clumsy|slower|frailer|sicklier|dumber|stupider|more foolish|more cowardly|more fearful|less)\b/i.test(l);
    const itAhead = /^you are\b/i.test(l) ? worse : !worse;
    if (deg) deg = itAhead ? deg : -deg;
    out.push({ stat, deg, line: l });
  }
  return out;
}
/** Whom a compare's reply is about, by its own lines alone: those standing by may speak or fidget while it comes in ("The dangerous squat orc says: …"). */
export function comparedName(text: string): string | null {
  for (const { line } of compareSteps(text)) {
    const m = /^You are .+? (?:than|as) (?:the )?(.+?)\.$/i.exec(line) ?? /^(?:The )?(.+?) is .+ (?:than|as) you\.$/i.exec(line);
    if (m) return m[1].toLowerCase();
  }
  return null;
}
const noGender = (d: string) => d.toLowerCase().replace(/\b(?:male|female)\s+/g, '');
/** Whether a compare's reply is about the one of this description (its gender aside). */
export function isCompared(text: string, desc: string): boolean { const n = comparedName(text); return !!n && noGender(n) === noGender(desc); }
/** Strength, agility and health decide a fight: they count double. */
const fightWeight = (stat: string) => (stat === 'strength' || stat === 'dexterity' || stat === 'constitution' ? 2 : 1);
/** Stat ranges, in the game's own units (a stat of 40 is 40). */
export type StatBands = Partial<Record<(typeof STAT_KEYS)[number], { lo: number; hi: number }>>;
/**
 * A "compare stats with" reply turned into the foe's own stats: each line ("You are a bit stronger than the orc") is a
 * ratio band (mechanics.ts compareRatio, from cmd/live/state.c) applied to Scar's own stat then. Null when no line
 * could be read against a stat of his that's known.
 */
export function foeStats(text: string, scar: StatBands): StatBands | null {
  const out: StatBands = {};
  for (const { stat, deg } of compareSteps(text)) {
    const mine = scar[stat];
    if (!mine) continue;
    const [a, b] = compareRatio(Math.abs(deg), deg > 0);
    out[stat] = { lo: mine.lo * a, hi: mine.hi * b };
  }
  return Object.keys(out).length ? out : null;
}
/** An estimate as the flat range of the same spread. */
const bandOf = (e: Estimate) => ({ lo: Math.max(1, e.value - e.sd * Math.sqrt(3)), hi: e.value + e.sd * Math.sqrt(3) });
/** How many readings of a kind are kept. */
const KEEP_READINGS = 30;
/** The ratio bands readings were filed with before `against` was kept (the game's cut-offs without its rounding down): only to find Scar's stats then. */
const FILED_BANDS: [number, number][] = [[0.9375, 1 / 0.9375], [0.625, 0.9375], [0.3125, 0.625], [0.05, 0.3125]];
/** One reading as evidence, stat by stat: the step, who was ahead, and Scar's own stat then (foestats.ts). */
export function readingOf(a: Pick<NpcAppraisal, 'text' | 'stats' | 'against'>): Partial<Record<(typeof STAT_KEYS)[number], CompareReading>> {
  const out: Partial<Record<(typeof STAT_KEYS)[number], CompareReading>> = {};
  for (const { stat, deg } of compareSteps(a.text)) {
    const step = Math.min(3, Math.abs(deg)), ahead: 1 | -1 = deg > 0 ? 1 : -1, b = a.stats?.[stat];
    let mine = a.against?.[stat];
    if (!mine && b) { const [x, y] = FILED_BANDS[step], [p, q] = step && ahead > 0 ? [1 / y, 1 / x] : [x, y]; mine = { lo: b.lo / p, hi: b.hi / q }; }
    if (mine) out[stat] = { step, ahead, lo: mine.lo, hi: Math.max(mine.lo, mine.hi) };
  }
  return out;
}
/**
 * A foe's class: the mortal title a player of its size would hold (sys/state_desc.h SD_AV_TITLES by SD_AV_LEVELS),
 * from the middle of its stats' average. Copies of one kind made at different levels (a wanderer, an adventurer) are
 * apart by this. Null: no stats.
 */
export function classOf(st: StatBands | null | undefined): number | null {
  const bs = st ? Object.values(st).filter(Boolean) as { lo: number; hi: number }[] : [];
  if (!bs.length) return null;
  const avg = bs.reduce((a, b) => a + (b.lo + b.hi) / 2, 0) / bs.length;
  let i = TITLE_LEVELS.length;
  while (--i > 0 && avg < TITLE_LEVELS[i]);
  return i;
}
export const className = (c: number) => TITLES[c] ?? '?';
/** One class of a kind: its readings' stats, its fights and kills. */
export interface FoeClass { cls: number; title: string; readings: number; stats: StatBands; fights: number; kills: number; killMs: number | null }
/** How far ahead (+) or behind (-) a foe's stat is of Scar's, in the game's own steps of wording (0 to 3). */
function stepOf(foe: { lo: number; hi: number }, mine: { lo: number; hi: number }): number {
  const r = ((foe.lo + foe.hi) / 2) / ((mine.lo + mine.hi) / 2);
  if (!(r > 0)) return 0;
  const behind = r < 1, q = behind ? r : 1 / r; // (q ≤ 1: the smaller over the larger)
  const step = q >= 0.9375 ? 0 : q >= 0.625 ? 1 : q >= 0.3125 ? 2 : 3;
  return behind ? -step : step;
}
/** A foe's stats against Scar's now, as one number: -3 (far weaker) to +3 (far stronger). Null: nothing to compare. */
export function rankOf(foe: StatBands | undefined, scar: StatBands): number | null {
  if (!foe) return null;
  let sum = 0, w = 0;
  for (const k of STAT_KEYS) { const f = foe[k], m = scar[k]; if (!f || !m) continue; sum += stepOf(f, m) * fightWeight(k); w += fightWeight(k); }
  return w ? sum / w : null;
}
/** A size-up read straight off the game's words, against Scar as he stood when it was said (for a reading that can't be turned into stats: his own not known). */
export function rankOfCompare(text: string): number | null {
  const st = compareSteps(text);
  const w = st.reduce((a, x) => a + fightWeight(x.stat), 0);
  return w ? st.reduce((a, x) => a + x.deg * fightWeight(x.stat), 0) / w : null;
}
/** A rank's place on the five-step meter: trivial, easy, even, hard, deadly. */
export function rankLevel(score: number): 0 | 1 | 2 | 3 | 4 { return (score <= -2.5 ? 0 : score <= -0.75 ? 1 : score < 0.75 ? 2 : score < 2.5 ? 3 : 4); }
export const RANK_LABELS = ['trivial', 'easy', 'even', 'hard', 'deadly'] as const;
/** What the fights with one kind came to, by how each foe (its own stats, NpcFight.stats) ranks against Scar now. */
export interface RankSpread { fights: number; count: number[]; killMs: (number | null)[]; kills: number[] }

/** A spread in words: "Of its last 24 fights sized up: 15 easy (a kill about 40 s), 6 even (55 s), 3 hard (1 min 30 s)." */
export function spreadText(s: RankSpread): string {
  const t = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
  const parts = s.count.map((k, i) => (k ? `${k} ${RANK_LABELS[i]}${s.killMs[i] !== null ? ` (a kill about ${t(s.killMs[i]!)})` : ''}` : '')).filter(Boolean);
  const hard = s.count[3] + s.count[4];
  return `Copies of it roll their own stats. Of its last ${s.fights} fights where the foe was sized up: ${parts.join(', ')}.${hard ? ` About 1 in ${Math.max(1, Math.round(s.fights / hard))} was hard or worse.` : ''}`;
}

/** The six stats, as the game's compare lines word them ("stronger", "more agile"…), and Char.Status keys. */
export const STAT_KEYS = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'discipline'] as const;
/** (Equal ones too: "about the same strength as", "about as healthy as", sys/state_desc.h SD_COMPARE_*.) */
export function statOfLine(l: string): (typeof STAT_KEYS)[number] | null {
  if (/\b(?:stronger|weaker|strength)\b/i.test(l)) return 'strength';
  if (/\b(?:agile|coordinated|clumsier|clumsy|nimble|quicker|slower|dexterous)\b/i.test(l)) return 'dexterity';
  if (/\b(?:health(?:y|ier)|tougher|sturdier|frailer|sicklier)\b/i.test(l)) return 'constitution';
  if (/\b(?:smart(?:er)?|dumber|more intelligent|less intelligent|stupider)\b/i.test(l)) return 'intelligence';
  if (/\b(?:wiser?|more foolish|less wise)\b/i.test(l)) return 'wisdom';
  if (/\b(?:braver?|more cowardly|less brave|more fearful|bolder)\b/i.test(l)) return 'discipline';
  return null;
}

export interface Npc {
  id: string;
  /** Its proper name, when it has one ("Thror", "Londhir"). */
  name?: string;
  /** How it introduced itself: "Karkadelt the Enchanter, Master of the Arcane, myth, male half-elf". */
  title?: string;
  /** What it was examined as, when it has no short description of its own ("bartender"). */
  called?: string;
  /** What kind of thing it is, from its description's last words: "male goblin", "badger". */
  kind: string;
  /** Short descriptions it has been seen as (random adjectives differ: the same NPC all the same). */
  descs: string[];
  /** The part of its examine text that doesn't change: what identifies it. */
  body: string;
  /** The map zones it's been met in. */
  zones?: string[];
  looks: NpcLook[];
  places: NpcPlace[];
  /** What it has said, or what asking it got (Claude's write-ups of it). */
  talk: NpcNote[];
  fights: NpcFight[];
  notes: NpcNote[];
  appraisals?: NpcAppraisal[];
  /** What its corpses gave: how many were looted, how often each item dropped, and the latest corpses item by item (with their coins). */
  loot?: { corpses: number; valueCc: number; items: Record<string, number>; drops?: { items: string[]; coinsCc: number; at: string }[] };
  firstSeen: string;
  lastSeen: string;
  /** What it sells, as its examine says ("He sells fishing rods and bait…"). */
  sells?: string[];
  /** The words the game took for it in a command ("kobold", "stunted kobold"), and ones it didn't. */
  words?: string[];
  notWords?: string[];
  /** Asked help, quest and task and said nothing at all to any of them: it doesn't talk (a creature, a mob). */
  mute?: boolean;
  /** Gave a real answer when asked something (not silence): it talks. */
  answered?: boolean;
  /** It attacked Scar unprompted ("The orc attacks you!"). */
  aggressive?: boolean;
  /** A player's own creature (a minion, pet, familiar, mount): "He is Yanvar's Minion, Moly the Skinwalker." Never a foe. */
  owner?: string;
  /** The template it's made from (many guards, one kind of guard): its id in the templates. */
  template?: string;
  /** Other examine texts of the same kind: a generated mob whose code picks its description at random from a few
   *  (the West Emnet orcs: "A most evil creature. He is big and strong…" or "A big and strong orc.", either on the
   *  same "grumpy male orc"). */
  variants?: string[];
}

/** A description the game makes up for a mob: one or two random adjectives, a gender, its race ("grumpy male orc",
 *  "jaw-gnashing slovenly male goblin"). The same words turn up on unrelated mobs in other domains. */
export const GENERATED = /^(?:[a-z'-]+ ){1,2}(?:male|female) [a-z-]+$/;
/** How many descriptions a kind is seen under before they count as made up at random, and how long one met is known by its own. */
const ROLLED_WORDS = 8, MET_MS = 6 * 3600_000;
const nounOf = (d: string) => d.split(' ').pop() ?? '';
/** An examine with the made-up words taken out ("the wretched black-haired male orc is covered…" -> "the male orc is
 *  covered…"): what every mob of a class shares, the words the game picked for this one aside. */
/** Has it been seen in the outfit this examine shows (one piece at least)? */
function sameOutfit(n: Npc, text: string): boolean {
  const gear = possessionsIn(text), outfit = [...gear].sort().join('\n');
  return gear.length >= 1 && n.looks.some(l => [...l.possessions].sort().join('\n') === outfit);
}
export const mobSig = (body: string) => body.replace(/\b(?:[a-z'-]+ ){1,2}(male|female) /g, '$1 ');

/**
 * A template: many NPCs made from the same code, each dressed in random adjectives and features ("a calm limping
 * male dwarf", "a mean short-legged male dwarf"…), sharing the rest of their examine ("He is a typical specimen of
 * male sybarite dwarves…", "He appears to be a guard, charged with holding this fort."). One name for them all
 * ("Fort Sybarus Dwarf Guard"), one picture.
 */
export interface NpcTemplate {
  id: string;
  /** What its examines share (the lines left once the individual ones are taken out), and gender. */
  key: string;
  name: string;
  /** Named by the player (never renamed by ScottMud or /maintain). */
  named?: boolean;
  kind: string;
  gender?: 'male' | 'female';
  role?: string;
  place?: string;
  /** The shared lines, for its picture. */
  lines: string[];
  firstSeen: string;
}

export interface NpcData {
  /** 4: a class of mob is its examine and its territory (area, stretch, game map section), its made-up words no evidence. (Older stores aren't read: the Codex is rebuilt from the session logs.) */
  version: 4; npcs: Npc[]; next: number;
  /** Scar's appraise enemy skill: its level, and a count that goes up with every lesson (older appraisals are then due again). */
  appraise?: { level: string; rev: number };
  templates?: Record<string, NpcTemplate>;
  nextTemplate?: number;
  /** Scar's stats: the game's word for each now (GMCP Char.Status), and how many times each has gone up since counting began. */
  scar?: { words: Record<string, string>; steps: Record<string, number> };
  /** Corpses looted since the last bank deposit (the deposit says what they were worth together). */
  lootBatch?: LootDrop[];
  /** Mobs in made-up words several kinds share (rolled): which kind each one met lately was, by its own examine. */
  met?: Record<string, { id: string; at: string }>;
  /** NPCs that introduced themselves before Scar examined them: their names, waiting for the examine. */
  pendingIntros?: { desc: string; name: string; title: string; roomId?: string; at: string }[];
  /** Claude's write-ups of NPCs not examined yet: they join the entry once one is examined. */
  pendingFindings?: { item: string; description: string; roomId?: string; at: string }[];
}

const now = () => new Date().toISOString();
/** Words that don't single anyone out: race, gender, size. */
const GENERIC = /^(?:male|female|human|elf|elves|dwarf|hobbit|gnome|goblin|orc|kender|halfling|half-elf|half-orc|man|woman|men|women|person|people|old|young|tall|short|small|large|big)s?$/;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' -]+/g, ' ').replace(/\s+/g, ' ').trim();

/** A line of an examine reply that changes from one meeting to the next, or from one copy of a mob to another: health, looks, size, mood, what it's doing, its gear. */
const VARIES = /^(?:He|She|It|They) (?:seems? to be\b|looks? (?:\w+|like (?:the image of )?[\w ]+)\.?$|(?:is|are) [\w ,]+ for an? [\w-]+\.?$|(?:is|are) (?:wielding|wearing|holding|carrying)\b|(?:is|are) \w+ing\b|(?:is|are) in (?:perfect|good|fine|bad|poor) (?:health|shape)\b)/;

/** Living things' examine replies say how they are ("seems to be feeling very well") and how big for their race; things don't. */
const LIVING = /^(?:He|She|It|They) seems? to be feeling\b|^(?:He|She|It|They) (?:is|are) [\w ,]+ for an? [\w-]+\.?$/m;

/** "He is short and fat for a goblin." -> "goblin" */
const raceIn = (reply: string) => /^(?:He|She|It|They) (?:is|are) [\w ,]+ for an? ([\w-]+)\.?$/m.exec(reply)?.[1].toLowerCase();
const genderIn = (reply: string) => { const f = reply.trim().split(/\s/)[0]; return f === 'He' ? 'male' : f === 'She' ? 'female' : undefined; };

/** Words of a short description that say what it is: its last word, with "male"/"female" before it. */
export function kindOf(desc: string): string {
  const w = descKey(desc).split(' ');
  const last = w[w.length - 1] ?? '';
  const g = w[w.length - 2];
  return g === 'male' || g === 'female' ? `${g} ${last}` : last;
}

/**
 * What can land in the middle of an examine that isn't about the one examined: someone arriving or leaving ("A black
 * rat arrives from the south."). Taken out before it's filed, or one NPC looks like two. (Its health, "He seems to be
 * sore.", is its own, but it changes: left out of what identifies it, VARIES.)
 */
const AMBIENT = /^(?:An?|The|Two|Three|\w+) [\w' ,-]*?\b(?:arrives?|leaves?|wanders?|walks?|runs?|flees|panics|crawls?|slithers?|flies|swims?|climbs?|sneaks?|departs?|appears?|disappears?|stumbles?|limps?|staggers?)\b(?: (?:in|out|from|to|into|away|off|through|up|down|[a-z]+ward|north|south|east|west|northeast|northwest|southeast|southwest)\b[\w ,'-]*)?[.!]$/i;
export const withoutAmbient = (text: string) => text.split('\n').filter(l => !AMBIENT.test(l.trim())).join('\n');
/** How it is at the moment, not what it is: how good it looks ("He looks handsome."), its health ("He seems to be
 *  feeling very well."), what it's doing ("He is fighting you.", "He is sitting on the bench."). Not kept. (What it
 *  wields, wears and carries stays: that's its equipment.) */
const STATE = /^(?:He|She|It|They) (?:seems? to be\b|looks? (?:\w+|like (?:the image of )?[\w ]+)\.?$|(?:is|are) (?!wielding|wearing|holding|carrying)\w+ing\b|(?:is|are) in (?:perfect|good|fine|bad|poor|a bad) (?:health|shape)\b)/;
export const withoutState = (text: string) => text.split('\n').filter(l => !STATE.test(l.trim())).join('\n');

/** The identifying part of an examine reply: everything but the first line and what varies. */
export function bodyOf(reply: string): string {
  const lines = reply.split('\n').map(l => l.trim()).filter(Boolean);
  // (the first line is its short description, which varies, unless the description is written out)
  return norm(lines.slice(examinedDesc(reply) ? 1 : 0).filter(l => !VARIES.test(l)).join(' '));
}

/**
 * What an examine calls the one examined: "This is an orc guard. The dog-like face…" -> "orc guard", with the text from
 * there on. The orcs of the Faerie camp are told apart by nothing else: thrall, scout, soldier, guard and officer share
 * the rest nearly word for word, and their descriptions ("wild massive orc") are made up at random for all of them.
 */
export function callsItself(text: string): { noun: string; title: string; body: string } | null {
  const m = /^\s*This is (?:an? |the )([a-z][a-z' -]*?)(?=[.,]| (?:of|with|who|that|which|in|from|hired|used|and)\b)/im.exec(text);
  if (!m || m[1].split(' ').length > 5) return null;
  const title = m[1].toLowerCase();
  return { title, noun: title.split(' ').pop()!, body: bodyOf(text.slice(m.index)) };
}
/** What an entry's examines call it: what most of them say, the latest on a tie. */
function calledIn(n: Npc): { noun: string; title: string; body: string } | null {
  const all = n.looks.map(l => callsItself(l.text)).filter(x => !!x), count = new Map<string, number>();
  for (const c of all) count.set(c.noun, (count.get(c.noun) ?? 0) + 1);
  const most = Math.max(0, ...count.values());
  return all.filter(c => count.get(c.noun) === most).at(-1) ?? null;
}

function similar(a: string, b: string): number {
  if (!a || !b) return 0;
  const A = new Set(a.split(' ').filter(w => w.length > 2)), B = new Set(b.split(' ').filter(w => w.length > 2));
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.max(1, Math.min(A.size, B.size) + Math.abs(A.size - B.size) / 2);
}

/**
 * Whose creature it is, when it belongs to a player: "He is Yanvar's Minion, Moly the Skinwalker." / "It is
 * Volin's faithful companion." The owner, and its own name and title when given.
 */
export function ownerIn(text: string): { owner: string; name?: string; title?: string } | null {
  const m = /^(?:He|She|It|They) (?:is|are) ([A-Z][a-z']+)'s (?:[\w-]+ ){0,2}(?:minion|pet|familiar|companion|steed|mount|servant|summon(?:ed \w+)?|bound \w+|thrall|follower|beast|hound|horse|warhorse|creature)\b(?:,\s*(([A-Z][a-z']+)[^.]*))?\.?$/im.exec(text);
  return m ? { owner: m[1], name: m[3], title: m[2] } : null;
}

/** The examine reply's description of who it is: "He is a jaw-gnashing slovenly male goblin." -> that. */
export function examinedDesc(reply: string): string | null {
  const first = stripPosture(reply.split('\n').map(l => l.trim()).find(Boolean) ?? ''); // ("…hobbit is sitting on the bench.")
  // only a short description ("He is a jaw-gnashing slovenly male goblin."), not a written-out first sentence
  const m = /^(?:He|She|It|They) (?:is|are) (?:an? )([\w' -]+?)(?:, presenting (?:him|her|it)self as:)?\.?$/.exec(first);
  return m && m[1].split(' ').length <= 6 && !/ for an? /.test(m[1]) ? descKey(m[1]) : null;
}

/**
 * What an examine shares with others from the same template: its lines without the ones that differ from one
 * individual to the next (its short description, eyes, hair, beard, scars, size, looks, health, mood, what it
 * carries). Empty when nothing's left. Gender kept apart (a male and a female guard are two templates).
 */
export function templateLines(text: string): string[] {
  return text.split('\n').map(l => l.trim()).filter(Boolean).slice(1).filter(l =>
    !/^(?:He|She|It|They) has\b.*\b(?:eyes|beard|mustache|moustache|hair|scars?|scar|skin|nose|ears?|teeth|tattoos?|freckles|complexion)\b/i.test(l)
    && !/\binstead of wearing\b/i.test(l)
    && !/^(?:He|She|It|They) (?:is|are) (?:[\w-]+ )?(?:and [\w-]+ )?(?:tall|short|lean|fat|thin|skinny|plump|stout|lanky|of normal|normal)\b.*\bfor an? \w+\.?$/i.test(l)
    && !/^(?:He|She|It|They) (?:looks?|seems?|appears? to be feeling|is feeling)\b(?!.*\b(?:guard|soldier|merchant|keeper|smith|priest|sailor|worker|servant)\b)/i.test(l)
    && !/^(?:He|She|It|They) (?:is|are) (?:wielding|wearing|holding|carrying|currently)\b/i.test(l)
    && !/^(?:He|She|It|They) (?:is|are) \w+ing\b/i.test(l));
}

/** What marks out an individual in its examine: its eyes, beard, moustache, hair and scars (null: none said). */
export function features(text: string): string | null {
  const f = text.split('\n').map(l => l.trim()).filter(l => /^(?:He|She|It) has\b.*\b(?:eyes|beard|mustache|moustache|hair|scars?)\b/.test(l) || /\binstead of wearing\b.*\bbeard\b/.test(l));
  return f.length ? f.join(' | ').toLowerCase() : null;
}

/** An examine of a living thing (not a statue or a sign)? */
export function looksLiving(reply: string): boolean { return LIVING.test(reply); }

/** An examine reply that shows a player character (one examine is enough to tell). */
export function showsPlayer(reply: string): boolean { return examSigns(reply).reduce((a, x) => a + x.points, 0) >= LIKELY_AT; }

/** What an NPC sells, in its own examine's words: "He sells fishing rods and bait…", "He also sells nets and gnomish spyglasses…". */
function noteSells(n: Npc, text: string) {
  for (const m of text.matchAll(/\b(?:sells?|trades? in|deals? in|offers? for sale)\s+([^.]+?)(?:\s+(?:to|for|at)\s+[^.]*)?\./gi)) {
    for (const item of m[1].split(/,\s*|\s+and\s+/).map(x => x.trim().replace(/^(?:also|some|a|an|the)\s+/i, '')).filter(x => x && x.length < 40)) {
      if (!(n.sells ??= []).includes(item)) n.sells.push(item);
    }
  }
}

/** What an NPC does in the world, from words in its examine, its title, what it said or sells. */
const ROLES: [string, RegExp][] = [
  ['innkeeper', /\b(?:innkeeper|inn-keeper|bartender|barkeep|barmaid|barman|pubsman|publican|draftsman|tavern ?keeper|serves (?:drinks|ale|food))\b/i],
  ['merchant', /\b(?:shopkeeper|shop-keeper|storekeeper|merchant|trader|vendor|peddler|pedlar|hawker|sells?|wares|behind the counter|grocer|baker|butcher|jeweller|jeweler)\b/i],
  ['smith', /\b(?:blacksmith|weaponsmith|armou?rsmith|armou?rer|smith|forge|anvil)\b/i],
  ['trainer', /\b(?:trainer|instructor|teacher|teaches|guildmaster|guild ?master|master of the guild|tutor|mentor)\b/i],
  ['healer', /\b(?:priest|priestess|cleric|healer|monk|nun|acolyte|shaman|druid)\b/i],
  ['scholar', /\b(?:librarian|scholar|sage|scribe|historian|archivist)\b/i],
  ['official', /\b(?:mayor|clerk|official|banker|harbou?r ?master|chief|lord|lady|king|queen|prince|princess|delegate|councillor|governor|captain|sheriff|shirriff|constable|magistrate)\b/i],
  ['guard', /\b(?:guard|guardsman|soldier|sentry|sentinel|watchman|warden|knight)\b/i],
];
export type NpcClass = { cls: 'mob' | 'npc' | 'unclear'; role?: string; why: string[] };

/** How far apart (in map tiles, either way) two sightings can be and still be the same area's mobs. */
export const AREA_TILES = 20;

export class Npcs {
  data: NpcData;
  /** Which map a room is on (a sub-map counts as the map it's in): set by the app, so a made-up description is
   *  only ever matched to the mobs of the area it was met in. */
  zoneOf?: (roomId: string) => string | undefined;
  /** What its special moves take off Scar in a fight, learnt from his health readings (set by the app): % of his maximum
   *  a fight, with its doubt and the uses it rests on. Null: none learnt. */
  specialToll?: (n: Npc) => { perFight: number; sd: number; uses: number; fights: number } | null;
  /** Scar's own stats now (stats.ts ranges): what a reading is turned into stats with, and what stats are ranked against. */
  scarStats?: () => StatBands;
  /** Where Scar is now (set by the app): descriptions are looked up there. */
  hereNow?: () => string | undefined;
  /**
   * Where a room is on the map (set by the app): the land or ship map it's on, and its tile there (a room of a
   * sub-map stands at the sub-map's tile). What "the same area" is measured with.
   */
  posOf?: (roomId: string) => { zone: string; x: number; y: number; z: number } | undefined;
  /**
   * Met in the same area as this room: one of its places is on the same map within AREA_TILES of it (a kind of mob
   * lives in a stretch of country, not across a continent: the orcs by the Sarn Ford aren't the Emnet's, 39 tiles
   * off on the same map). Each new place widens where it's known, so one that roams is followed as it's met.
   * Without positions, the same map; with nothing to tell by, yes.
   */
  /**
   * A room's territory (set by the app): its area, else the stretch of road it's on, else the game's own map section
   * it's on, with that section (key: what tells territories apart; name: what a mob of it is called after).
   */
  territoryOf?: (roomId: string) => { key: string; name: string; sec?: string } | undefined;
  /** Do two of the game's map sections meet (set by the app)? A roamer crosses from one into the next. */
  sectionsTouch?: (a: string | undefined, b: string | undefined) => boolean;
  /**
   * The same territory as this room: one of its places is in the same area (or stretch, or game map section) or on a
   * section that meets this room's, where a roamer would have crossed over. A class of mob belongs to its place: the
   * same code in another area is another class ("Orc, Bree orc camp" and "Orc, Sarn Ford" are two, whatever their
   * examines share), while the same code met over the border it wanders is the same one. Without territories, as
   * inArea.
   */
  inTerritory(n: Npc, roomId: string | undefined): boolean {
    if (!roomId || !n.places.length) return true;
    const here = this.territoryOf?.(roomId);
    if (!here) return this.inArea(n, roomId);
    let placed = false;
    for (const p of n.places) {
      const t = this.territoryOf!(p.roomId);
      if (!t) continue;
      placed = true;
      if (t.key === here.key || (here.sec && t.sec && this.sectionsTouch?.(t.sec, here.sec))) return true;
    }
    return placed ? false : this.inArea(n, roomId);
  }
  /** Where a mob lives: the territory most of its places are in. */
  home(n: Npc): { key: string; name: string } | undefined {
    if (!this.territoryOf) return undefined;
    const count = new Map<string, { t: { key: string; name: string }; n: number }>();
    for (const p of n.places) { const t = this.territoryOf(p.roomId); if (t) { const c = count.get(t.key) ?? { t, n: 0 }; c.n++; count.set(t.key, c); } }
    return [...count.values()].sort((a, b) => b.n - a.n)[0]?.t;
  }
  inArea(n: Npc, roomId: string | undefined): boolean {
    if (!roomId || !n.places.length) return true;
    const here = this.posOf?.(roomId);
    if (here) {
      let placed = false;
      for (const p of n.places) {
        const at = this.posOf!(p.roomId);
        if (!at) continue;
        placed = true;
        if (at.zone === here.zone && Math.max(Math.abs(at.x - here.x), Math.abs(at.y - here.y)) <= AREA_TILES) return true;
      }
      return !placed; // (none of its places is on the map any more: nothing to tell by)
    }
    const z = this.zoneOf?.(roomId);
    if (!z) return true;
    return n.places.some(p => this.zoneOf!(p.roomId) === z);
  }

  // ---- kinds: what the fights are filed under
  /**
   * The kind an NPC is, for everything measured in fights (its hit points, armour, special moves, what a kill is
   * worth): its template when it's one of many made from the same code (each guard an individual, all of them one
   * kind of guard), else itself. An entry is a sighting of someone; a kind is what the numbers belong to.
   */
  kindKey(n: Npc): string { return n.template && this.templates[n.template] ? n.template : n.id; }
  /** The entries of a kind (by its key: a template's members, or the one entry). */
  ofKind(key: string): Npc[] { const n = this.get(key); return n ? [n] : this.all.filter(x => x.template === key); }
  /** What to call a kind. */
  kindLabel(key: string): string { const n = this.get(key); if (n) return this.label(n); const t = this.templates[key]; return t ? t.name : key; }
  /** An NPC's kind changed (it was put with a template): what was filed under the old key belongs under the new. */
  onKindChanged: (fromKey: string, toKey: string) => void = () => {};
  /** Its examine texts: the usual one and the variants. */
  private bodies(n: Npc): string[] { return [n.body, ...(n.variants ?? [])].filter(Boolean); }
  /** How many unexamined entries were dropped on load (to save once). */
  dropped = 0;
  constructor(raw: unknown, private notify: () => void = () => {}) {
    // (only a store of this version is read: there is no carrying older ones over)
    const d = (raw as Partial<NpcData> | null)?.version === 4 ? raw as Partial<NpcData> : null;
    this.data = { version: 4, npcs: Array.isArray(d?.npcs) ? d!.npcs : [], next: Number(d?.next) || 1, appraise: d?.appraise, ...(d?.scar ? { scar: d.scar } : {}), ...(d?.templates ? { templates: d.templates, nextTemplate: d.nextTemplate } : {}), ...(d?.lootBatch ? { lootBatch: d.lootBatch } : {}), ...(d?.met ? { met: d.met } : {}), ...(d?.pendingIntros ? { pendingIntros: d.pendingIntros } : {}), ...(d?.pendingFindings ? { pendingFindings: d.pendingFindings } : {}) };
    this.refile();
    this.reread();
    this.tidy();
    // only examined NPCs are in the Codex: an entry no examine ever filled (from a write-up or an introduction alone) goes
    const before = this.data.npcs.length;
    this.data.npcs = this.data.npcs.filter(n => n.looks.length > 0);
    for (const n of this.data.npcs) for (const l of n.looks) noteSells(n, l.text); // (what they sell, from examines kept before this was read)
    if (this.data.npcs.length !== before) this.dropped = before - this.data.npcs.length;
  }

  /** Readings from before Scar's stats were kept with them: his stats found from the reading's bands, and the bands put right by the game's exact cut-offs. */
  private refile() {
    for (const n of this.all) for (const a of n.appraisals ?? []) {
      if (!a.stats || a.against) continue;
      const mine: StatBands = {};
      for (const [k, r] of Object.entries(readingOf(a)) as [(typeof STAT_KEYS)[number], CompareReading][]) mine[k] = { lo: Math.round(r.lo * 10) / 10, hi: Math.round(r.hi * 10) / 10 };
      const st = foeStats(a.text, mine);
      if (st) { a.against = mine; a.stats = st; }
    }
  }

  /**
   * Every reading worked out again from the game's words kept with it, so one filed by an earlier reading of them is put
   * right (until 2026-12-31 "about the same strength as" and its like were passed over); and one that is about someone else
   * (his horse, compared while an orc was talking) goes. The fights that kept such a reading of their foe go with it.
   */
  private reread() {
    for (const n of this.all) {
      if (!n.appraisals?.length) continue;
      const known = [...n.descs, ...(n.called ? [n.called] : []), ...(n.name ? [n.name] : []), n.kind].filter(Boolean).map(noGender);
      const redo = new Map<string, StatBands | null>();
      n.appraisals = n.appraisals.filter(a => {
        const was = a.stats && JSON.stringify(a.stats), who = comparedName(a.text);
        // (one word may be its name, told since: "george"; or what it's called: "militiaman")
        const its = !who || !who.includes(' ') || known.some(d => d === noGender(who) || d.split(' ').pop() === who.split(' ').pop() || noGender(who).includes(d));
        const st = its && a.against ? foeStats(a.text, a.against) : null;
        if (was && (!its || (st && JSON.stringify(st) !== was))) redo.set(was, st);
        if (its && st) a.stats = st;
        return its;
      });
      if (redo.size) for (const f of n.fights) { const k = f.stats && JSON.stringify(f.stats); if (k && redo.has(k)) { const st = redo.get(k); if (st) f.stats = st; else delete f.stats; } }
    }
  }

  /**
   * One kind's words found on another by leaving out the gender ("cranky broad orc" of the Faerie camp, filed on Bree's
   * "cranky broad male orc"): those words, their readings, places and fights taken off it again. It's filed as its own
   * the next time it's examined. Its own territory is where it was examined or compared under words with a gender.
   */
  unmix() {
    if (!this.territoryOf) return;
    let any = false;
    for (const n of this.all) {
      if (n.name || !n.looks.length || !n.descs.some(d => GENERATED.test(d))) continue;
      const bare = new Set(n.descs.filter(d => GENERATED.test(d)).map(noGender));
      const its = n.descs.filter(d => GENERATED.test(d)), named = (t: string) => { const x = t.toLowerCase(); return its.some(d => x.includes(d)); };
      const own = { ...n, places: [...n.looks, ...(n.appraisals ?? [])].filter(l => l.roomId && named(l.text)).map(l => ({ roomId: l.roomId! })) } as Npc;
      if (!own.places.length) continue;
      const off = (roomId: string | undefined) => !!roomId && !!this.territoryOf!(roomId) && !this.inTerritory(own, roomId);
      const gone = n.descs.filter(d => !GENERATED.test(d) && bare.has(d) && (n.appraisals ?? []).some(a => comparedName(a.text) === d && off(a.roomId)));
      if (!gone.length) continue;
      any = true;
      n.descs = n.descs.filter(d => !gone.includes(d));
      n.appraisals = (n.appraisals ?? []).filter(a => !off(a.roomId));
      n.places = n.places.filter(p => !off(p.roomId));
      n.fights = n.fights.filter(f => !off(f.roomId));
    }
    if (any) this.notify();
  }

  /**
   * Tidy what earlier versions filed: examines of Scar's own things ("exa items") aren't NPCs, and an NPC
   * Claude wrote up that was also examined in the same room is one entry, not two.
   */
  tidy() {
    const before = this.all.length;
    this.data.npcs = this.all.filter(n => !/^(?:items?|all|everything|inventory|me|myself)$/i.test(n.called ?? '') && !(n.descs.length === 1 && /^(?:items?|all)$/i.test(n.descs[0])));
    for (const a of [...this.all]) {
      if (a.looks.length || !this.all.includes(a)) continue;
      const words = new Set([...(a.called ? [a.called] : []), ...a.descs, ...a.talk.map(t => norm(t.source ?? ''))].flatMap(x => norm(x).split(' ')).filter(w => w.length > 2).map(w => w.replace(/s$/, '')));
      const b = this.all.find(x => x !== a && x.looks.length && x.places.some(p => a.places.some(q => q.roomId === p.roomId))
        && [...(x.called ? [x.called] : []), ...x.descs].flatMap(y => norm(y).split(' ')).some(w => !GENERIC.test(w) && words.has(w.replace(/s$/, ''))));
      if (b) this.merge(a.id, b.id);
    }
    if (this.all.length !== before) this.notify();
  }

  get all() { return this.data.npcs; }
  get(id: string) { return this.data.npcs.find(n => n.id === id); }

  /** What to call it: its name, else its usual description. */
  label(n: Npc): string {
    if (n.name) return n.name;
    // a mob the game dresses in random adjectives ("pathetic male kobold", "squallid male kobold"…): its kind, "Kobold"
    // (a class of mob is its kind and its place: "Orc, Bree orc camp")
    if (n.descs.length && n.descs.every(d => playerLike(d))) { const noun = (n.kind || kindOf(n.descs[0])).split(' ').pop()!; const h = this.home(n); return `${noun[0].toUpperCase() + noun.slice(1)}${h ? `, ${h.name}` : ''}`; }
    if (n.descs[0]) return n.descs[0];
    // examined by a plain word ("human") with a written-out description: that word and the start of it
    const gist = n.body.split(' ').slice(0, 6).join(' ');
    return n.called ? (gist ? `${n.called}: ${gist}…` : n.called) : n.kind;
  }

  /**
   * Find by id, name or any description it has worn (or a word of one: "goblin"). A made-up description ("grim
   * female orc") is only matched in the area it was met in (roomId, else where Scar is): the same random words
   * belong to other mobs elsewhere, and filing them on those mixed the Sarn Ford orcs with the Emnet's. Met here
   * under words not seen before, it's the area's own kind of mob with that race.
   */
  find(q: string, roomId: string | undefined = this.hereNow?.()): Npc | undefined {
    const k = descKey(q);
    // (words made up at random for several kinds here say nothing: the kind this very one was examined as, else not known)
    if (this.rolled(k, roomId)) { const m = this.data.met?.[k]; return m && Date.now() - Date.parse(m.at) < MET_MS ? this.get(m.id) : undefined; }
    // (the room says "serene swarthy male dwarf", the examine "serene swarthy dwarf": the same one, gender aside)
    const g = (d: string) => d.replace(/\b(?:male|female)\s+/g, '');
    const byIdOrName = this.get(q) ?? this.all.find(n => n.name?.toLowerCase() === k);
    if (byIdOrName) return byIdOrName;
    const local = GENERATED.test(k) && !!roomId && !!this.zoneOf;
    for (const fits of [(n: Npc) => n.descs.includes(k), (n: Npc) => n.descs.some(d => g(d) === g(k))]) {
      const c = this.all.filter(fits);
      if (!c.length) continue;
      // (full words without a gender, on one only seen with it: the same one only in its own territory. "Cranky broad orc"
      // in the Faerie camp isn't Bree's "cranky broad male orc", 2026-12-31)
      if (!local && !(roomId && this.zoneOf && k.split(' ').length >= 3 && !c.some(n => n.descs.includes(k)))) return c[0];
      const here = c.find(n => this.inTerritory(n, roomId));
      if (here) return here;
      if (!local) return undefined;
    }
    // words not met before: the place's class of that race, if it has only one and that one is known to wear new words
    // each time it's made (seen under three or more). A camp whose kinds each have fixed words of their own ("nasty",
    // "injured" male orc) has an unknown one in its unknown words: none, until it's examined (its fights then follow)
    if (local) {
      const c = this.all.filter(n => !n.name && n.descs.length && n.descs.every(d => GENERATED.test(d)) && n.descs.some(d => nounOf(d) === nounOf(k)) && this.inTerritory(n, roomId));
      return c.length === 1 && c[0].descs.length >= 3 ? c[0] : undefined;
    }
    return undefined;
  }
  /**
   * Whether a description is of the kind the game makes up at random for several kinds in this territory alike: "wild
   * massive orc" a thrall one day and a guard the next (2026-12-31). Two kinds or more there, each seen under many.
   */
  rolled(words: string, roomId: string | undefined): boolean {
    const w = descKey(words).split(' ');
    if (w.length < 3 || !roomId || !this.territoryOf?.(roomId)) return false;
    const g = (d: string) => /\b(?:male|female)\b/.exec(d)?.[0], mine = g(words.toLowerCase());
    let kinds = 0;
    for (const n of this.all) {
      if (n.name || n.body.split(' ').length < 6) continue;
      if (n.descs.filter(d => nounOf(d) === w.at(-1) && d.split(' ').length >= 3 && g(d) === mine).length < ROLLED_WORDS) continue;
      if (this.inTerritory(n, roomId) && ++kinds >= 2) return true;
    }
    return false;
  }
  /** One examined, by its description there: which kind it is, until it dies. */
  wears(n: Npc, words: string, roomId: string | undefined) {
    const k = descKey(words);
    if (!this.rolled(k, roomId)) return;
    const met = this.data.met ??= {};
    for (const [w, m] of Object.entries(met)) if (Date.now() - Date.parse(m.at) >= MET_MS) delete met[w];
    met[k] = { id: n.id, at: now() };
    this.notify();
  }
  /** It died: the next one of those words may be any kind. (Known a few minutes more, for what its corpse holds.) */
  died(words: string) { const m = this.data.met?.[descKey(words)]; if (m) { m.at = new Date(Date.now() - MET_MS + 5 * 60_000).toISOString(); this.notify(); } }
  search(q: string): Npc[] {
    const k = norm(q);
    if (!k) return [...this.all];
    return this.all.filter(n => norm([n.name ?? '', n.kind, ...n.descs, n.body, ...n.talk.map(t => t.text), ...n.notes.map(t => t.text)].join(' ')).includes(k));
  }

  /** The entry an NPC belongs to: the same name, the same description, or the same kind with the same unchanging text. */
  private match(desc: string | null, body: string, name?: string, room?: string, lastText = '', guessed = false): Npc | undefined {
    if (name) { const byName = this.all.find(n => n.name?.toLowerCase() === name.toLowerCase()); if (byName) return byName; }
    // a mob the game dresses in made-up words: those words say nothing (the game reuses them on every kind it makes),
    // its examine does. The same examine (its made-up words aside) in its territory is the same class; anything else
    // isn't, whatever words it wears
    const made = !!desc && GENERATED.test(desc) && !name;
    // an examine that says what it is ("This is an orc scout."): the entry here that is that, and never one that's
    // something else, however alike the rest reads
    const self = name ? null : callsItself(lastText);
    const another = (n: Npc) => { const c = self && !n.name ? calledIn(n) : null; return !!c && c.noun !== self!.noun; };
    if (self && self.title.includes(' ') && room) {
      let best: { n: Npc; s: number } | null = null;
      for (const n of this.all) {
        if (n.name || n.owner || !this.inTerritory(n, room)) continue;
        const c = calledIn(n), s = c?.title === self.title ? similar(c.body, self.body) : 0;
        if (s >= 0.6 && (!best || s > best.s)) best = { n, s };
      }
      if (best) return best.n;
    }
    if (made && room && body.split(' ').length >= 6) {
      const sig = mobSig(body);
      let best: { n: Npc; s: number } | null = null;
      for (const n of this.all) {
        if (n.name || !n.descs.length || !n.descs.every(d => GENERATED.test(d)) || !n.descs.some(d => nounOf(d) === nounOf(desc!)) || !this.inTerritory(n, room) || another(n)) continue;
        const s = Math.max(0, ...this.bodies(n).map(b => similar(mobSig(b), sig)));
        if (s >= 0.9 && (!best || s > best.s)) best = { n, s };
      }
      if (best) {
        // (and one filed apart under the same words and outfit in the same place: one class after all, its examine
        // picked at random; see the variants below)
        const twin = guessed ? undefined : this.all.find(n => n !== best!.n && !n.name && n.descs.includes(desc!) && this.inTerritory(n, room) && sameOutfit(n, lastText));
        return twin ? this.merge(twin.firstSeen < best.n.firstSeen ? best.n.id : twin.id, twin.firstSeen < best.n.firstSeen ? twin.id : best.n.id) : best.n;
      }
    }
    if (desc && (!made || !room)) { const same = this.all.find(n => n.descs.includes(desc) && !another(n)); if (same && (!body || !same.body || this.bodies(same).some(b => similar(b, body) >= 0.6))) return same; }
    // another examine on the same made-up words and the same outfit, in the same place: the same code, its examine one
    // of the few it picks from at random (kept as a variant, so it's known again by either: the West Emnet's orcs).
    // Both are needed. The Sarn Ford camp's kinds all carry the same orc sword, and each kind its own fixed words
    // ("nasty male orc" always the one that "really looks nasty", "injured male orc" the one with the bleeding scar):
    // the sword alone had filed four kinds as one, 173 fights (2026-12-21)
    if (desc && !guessed && GENERATED.test(desc) && room) {
      const gear = possessionsIn(lastText), outfit = [...gear].sort().join('\n');
      const kin = this.all.find(n => !n.name && n.descs.length && n.descs.every(d => GENERATED.test(d)) && n.descs.includes(desc) && this.inTerritory(n, room)
        && gear.length >= 1 && n.looks.some(l => [...l.possessions].sort().join('\n') === outfit));
      // (both texts kept as variants: its body follows its latest look, and the first text would be lost with it)
      if (kin) { for (const b of [kin.body, body]) if (b && !(kin.variants ??= []).includes(b)) kin.variants.push(b); return kin; }
    }
    if (!made && body.split(' ').length >= 6) {
      const kind = desc ? kindOf(desc) : (() => { const r = raceIn(lastText), g = genderIn(lastText); return r ? (g ? `${g} ${r}` : r) : ''; })();
      let best: { n: Npc; s: number } | null = null;
      // (one of many made from the same template, but an individual: its own eyes, beard, hair, scars. Look-alike
      // text doesn't make it the same one when those differ: the Fort Sybarus guards, each a dwarf of his own)
      const mine = features(lastText);
      for (const n of this.all) {
        if ((kind && n.kind && n.kind !== kind) || another(n)) continue;
        if (mine && n.looks.length && n.looks.every(l => { const f = features(l.text); return f && f !== mine; })) continue;
        const s = Math.max(0, ...this.bodies(n).map(b => similar(b, body)));
        if (s >= 0.8 && (!best || s > best.s)) best = { n, s };
      }
      if (best) return best.n;
    }
    // a generated mob ("<adjective> <adjective> male goblin"), nothing fixed in its examine: the same kind
    // met again in the same room comes from the same code (anywhere else it may be another NPC
    // altogether: two ship captains on one quay; Claude or you can merge those by hand)
    if (desc && playerLike(desc) && body.split(' ').length < 6 && room) {
      const kind = kindOf(desc);
      const same = this.all.find(n => n.kind === kind && !n.name && n.body.split(' ').length < 6 && n.places.some(p => p.roomId === room));
      if (same) return same;
    }
    return undefined;
  }

  private make(kind: string): Npc {
    const t = now();
    const n: Npc = { id: `npc${this.data.next++}`, kind, descs: [], body: '', looks: [], places: [], talk: [], fights: [], notes: [], firstSeen: t, lastSeen: t };
    this.data.npcs.push(n);
    return n;
  }

  private place(n: Npc, roomId?: string) {
    const t = now();
    n.lastSeen = t;
    if (!roomId) return;
    const p = n.places.find(x => x.roomId === roomId);
    if (p) p.last = t; else { n.places.push({ roomId, first: t, last: t }); if (n.places.length > 60) n.places.shift(); }
  }

  /** It's been in more than a couple of rooms: a roaming mob (or one of many copies about). */
  roams(n: Npc): boolean { return n.places.length >= 3; }

  /**
   * An examine of someone or something living. Not a player (one examine tells): into the compendium,
   * a new entry only when nothing known matches. Returns the entry, or null (a player, or not living).
   */
  /** `guessed`: the words it was examined by are only a guess at which one it was ("exa enemy" while several fight
   *  him, the examine not saying): used for its kind, never kept as its words or taken as evidence. */
  examined(target: string, reply: string, roomId?: string, zone?: string, guessed = false): Npc | null {
    // what came before the prompt is an earlier command's ("Yes, yes.": "kill" on the foe already being fought,
    // cmd/live/social.c), arriving late: the examine starts after it
    let lines = reply.split('\n').map(l => l.trimEnd()).filter(l => l.trim());
    let p = -1; lines.forEach((l, i) => { if (/^>\s/.test(l)) p = i; });
    if (p >= 0) lines = [lines[p].replace(/^>\s*/, ''), ...lines.slice(p + 1)].filter(l => l.trim());
    lines = lines.filter(l => l.trim() !== 'Yes, yes.');
    const text = withoutAmbient(lines.join('\n'));
    if (!text || !looksLiving(text) || showsPlayer(text)) return null;
    // (a written-out examine doesn't say its short description: the made-up one it was examined by does, "exa enemy"
    // being the foe's in full)
    const desc = examinedDesc(text) ?? (GENERATED.test(descKey(target)) ? descKey(target) : null);
    const body = bodyOf(text);
    // a named NPC introduces itself in the examine: "Thror the shopkeeper, male dwarf."
    const named = /^([A-Z][a-z']+)\b[^\n]*,\s*(?:male|female) [\w-]+\.?$/m.exec(text);
    let n = this.match(desc, body, named?.[1], roomId, text, guessed);
    if (!n) {
      if (!desc && body.split(' ').length < 6) return null; // nothing to know it again by
      const race = raceIn(text), g = genderIn(text);
      n = this.make(desc ? kindOf(desc) : race ? (g ? `${g} ${race}` : race) : norm(target).split(' ').pop() ?? target);
      n.body = body;
      if (!desc) n.called = norm(target);
    }
    if (named && !n.name) n.name = named[1];
    const own = ownerIn(text);
    if (own) { n.owner = own.owner; if (own.name && !n.name) n.name = own.name; if (own.title && !n.title) n.title = own.title; }
    noteSells(n, text);
    if (desc && !guessed && !n.descs.includes(desc)) { n.descs.push(desc); if (n.descs.length > 20) n.descs.shift(); }
    if (desc && !guessed) this.wears(n, desc, roomId);
    // what was waiting for this examine: its introduction, Claude's write-ups of it
    const entry = n;
    const intro = this.data.pendingIntros?.find(x => (desc && x.desc === desc) || (entry.name && x.name === entry.name));
    if (intro) { entry.name ??= intro.name; entry.title ??= intro.title; this.data.pendingIntros = this.data.pendingIntros!.filter(x => x !== intro); }
    const writeups = (this.data.pendingFindings ?? []).filter(x => { const t = x.item.trim(); const proper = /^([A-Z][a-z']+)(?:,| the\b| \()/.exec(t)?.[1]; return (proper && proper === entry.name) || (desc && descKey(t.replace(/^[A-Z][a-z']+,\s*/, '').replace(/\(.*\)/, '')) === desc); });
    for (const w of writeups) if (!entry.talk.some(t => t.text === w.description)) entry.talk.push({ at: w.at, text: w.description, by: 'claude', roomId: w.roomId, source: w.item });
    if (writeups.length) this.data.pendingFindings = this.data.pendingFindings!.filter(x => !writeups.includes(x));
    if (!n.body && body) n.body = body;
    const last = n.looks[n.looks.length - 1];
    if (last && bodyOf(last.text) === body && last.possessions.join() === possessionsIn(text).join()) { last.at = now(); last.roomId = roomId ?? last.roomId; }
    else { n.looks.push({ at: now(), roomId, text: withoutState(text), possessions: possessionsIn(text) }); if (n.looks.length > 10) n.looks.shift(); }
    if (zone && !(n.zones ??= []).includes(zone)) n.zones.push(zone);
    this.place(n, roomId);
    this.notify();
    return this.reconcile(n) ?? n;
  }

  /** Someone in a room's contents: an NPC already known by that description was here. */
  seen(desc: string, roomId?: string): Npc | undefined {
    const n = this.find(desc, roomId);
    if (n) { this.place(n, roomId); this.notify(); }
    return n;
  }

  /**
   * Claude's write-up of an NPC (record_finding kind "npc"): what it said and what asking it got. Joins
   * the entry it describes when one matches; otherwise starts one from the write-up.
   */
  fromFinding(item: string, description: string, roomId?: string, at?: string): Npc | undefined {
    const title = item.trim();
    const proper = /^([A-Z][a-z']+)(?:,| the\b| \()/.exec(title)?.[1];
    const desc = descKey(title.replace(/^[A-Z][a-z']+,\s*/, '').replace(/\(.*\)/, ''));
    let n = (proper && this.all.find(x => x.name === proper)) || this.find(desc) || this.all.find(x => x.talk.some(t => t.roomId === roomId && norm(t.source ?? '') === norm(title)));
    // not examined yet: no entry (only examined NPCs are in the Codex); the write-up waits for the examine
    if (!n) {
      const p = (this.data.pendingFindings ??= []);
      if (!p.some(x => x.item === title && x.description === description)) { p.push({ item: title, description, roomId, at: at ?? now() }); if (p.length > 200) p.shift(); }
      return undefined;
    }
    if (proper && !n.name) n.name = proper;
    if (!n.talk.some(t => t.text === description)) n.talk.push({ at: at ?? now(), text: description, by: 'claude', roomId, source: title });
    this.place(n, roomId);
    this.notify();
    return n;
  }

  /**
   * "The tall grey-haired male wizard introduces himself as:" + "Gandor the Wind-caller, male human":
   * a named NPC. Names its entry (made now if it's plainly no player's description). False when it
   * isn't a known NPC and could be a player (the Players side decides).
   */
  introduced(desc: string, title: string, roomId?: string): boolean {
    const k = descKey(desc);
    const name = /^([A-Z][\w']+)/.exec(title)?.[1];
    if (!name) return false;
    const n = this.find(k) ?? this.all.find(x => x.name === name && x.places.some(p => p.roomId === roomId));
    if (!n) {
      if (playerLike(k)) return false;
      // not examined yet: no entry; its name waits for the examine
      const p = (this.data.pendingIntros ??= []);
      if (!p.some(x => x.desc === k && x.name === name)) { p.push({ desc: k, name, title, roomId, at: now() }); if (p.length > 200) p.shift(); }
      return true;
    }
    n.name = name;
    n.title = title;
    if (!n.descs.includes(k) && !/^[A-Z]/.test(desc)) n.descs.push(k);
    this.place(n, roomId);
    this.notify();
    return true;
  }

  /** The game took (ok) or didn't take a word for it in a command: kept, to name it well later. */
  learnWords(id: string, phrase: string, ok: boolean) {
    const n = this.get(id);
    const p = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!n || !p || p.split(' ').length > 4 || /^(?:enemy|me|myself|all)$/.test(p)) return;
    const list = ok ? (n.words ??= []) : (n.notWords ??= []);
    if (list.includes(p) || (!ok && n.words?.includes(p))) return;
    if (ok) n.notWords = (n.notWords ?? []).filter(x => x !== p);
    list.push(p); if (list.length > 20) list.shift();
    this.notify();
  }
  /**
   * The nouns one of this kind answers to, for the description it goes by here, the likeliest first: the description's
   * own, then single words the game took for it that aren't its adjectives. Its own noun left out when the game refused
   * it (a strong cityguard is a "human", never a "cityguard").
   */
  nounsFor(n: Npc, desc: string): string[] {
    const own = headNoun(desc), adj = desc.toLowerCase().split(/\s+/).filter(w => w !== own);
    const learnt = (n.words ?? []).filter(w => !w.includes(' ') && w.length > 2 && !adj.includes(w) && !/^(?:thing|one|item|enemy)$/.test(w));
    const refused = !!n.notWords?.includes(own) && !n.words?.includes(own);
    return [...new Set(refused && learnt.length ? learnt : [own, ...learnt])];
  }
  /** It attacked Scar unprompted. */
  /** What asking it showed: it answers (talks), or it said nothing to help, quest and task (doesn't). */
  markTalk(id: string, answers: boolean) {
    const n = this.get(id);
    if (!n) return;
    if (answers) { if (n.answered && !n.mute) return; n.answered = true; n.mute = undefined; }
    else { if (n.mute || n.answered) return; n.mute = true; }
    this.notify();
  }
  markAggressive(id: string) { const n = this.get(id); if (n && !n.aggressive) { n.aggressive = true; this.notify(); } }

  /**
   * Mob or NPC, from what's been seen of it. A mob is there to kill or get past: it attacks on sight, gets
   * fought, drops loot, comes in random-adjective copies, wanders, never talks. An NPC has a part in the world:
   * it has a name or title, sells things, answers when asked, stays put, has a job in its description.
   * A guard is an NPC (a role) even when fought. Its role, where one shows.
   */
  classify(n: Npc): NpcClass {
    // (its own description only: never its gear, "a pair of shin guards", or a passing remark)
    const look = n.looks.map(l => l.text.split('\n').filter(x => !l.possessions.includes(x.trim()) && !/^(?:he|she|it) (?:is )?(?:wielding|wearing|carrying|has)\b/i.test(x.trim())).join('\n')).join('\n');
    const text = [n.title ?? '', n.name ?? '', n.body ?? '', look].join('\n');
    const role = ROLES.find(([, re]) => re.test(text))?.[0] ?? (n.sells?.length ? 'merchant' : undefined);
    const why: string[] = [];
    let mob = 0, npc = 0;
    const m = (k: number, w: string) => { mob += k; why.push(w); };
    const p = (k: number, w: string) => { npc += k; why.push(w); };
    if (n.owner) return { cls: 'npc', role: `${n.owner}'s creature`, why: [`belongs to ${n.owner}, a player: never a foe`] };
    if (n.aggressive) m(3, 'attacks on sight');
    if (n.fights.some(f => f.outcome === 'won' || f.outcome === 'lost' || f.outcome === 'it fled')) m(2, 'fought');
    if (n.loot?.drops?.length) m(1, 'drops loot');
    if (n.descs.length >= 3) m(2, 'comes in random-adjective copies');
    if (n.places.length >= 3) m(1, 'wanders');
    if (n.name || n.title) p(3, n.title ? `introduced as ${n.title}` : `named ${n.name}`);
    if (n.sells?.length) p(3, `sells ${n.sells.slice(0, 3).join(', ')}`);
    // (speech, not Claude's write-up of what it found: a dog written up isn't a dog that talks)
    // (Claude's write-up counts only when it reports real words, never "it didn't answer": talking to a mob
    // mustn't make it look like an NPC)
    const NO_REPLY = /\b(?:no (?:reply|answer|response|reaction)|did(?:n'?t| not) (?:answer|respond|react|reply|say)|silent|silence|ignores?d?|says nothing|said nothing|unresponsive|doesn'?t talk)\b/i;
    const speech = n.talk.filter(t => t.source === 'overheard' || (/\b(?:says|asks|replies|answers|tells you|whispers|shouts|exclaims|sings)\b/i.test(t.text) && !NO_REPLY.test(t.text)));
    if (n.mute) m(2, 'says nothing when asked');
    if (n.answered || speech.some(t => /\?|\bquest|\btask|\bhelp\b|\breward\b/i.test(t.text))) p(2, 'answers when asked');
    else if (speech.length) p(1, 'talks');
    if (role && role !== 'guard') p(2, `a ${role} by its description`);
    if (n.places.length === 1 && n.looks.length >= 2) p(1, 'always in the same place');
    // an animal or a monster is there to be fought or passed, unless it plainly has a part to play
    if (/\b(?:dog|hound|wolf|wolves|bear|boar|rat|rats|rodents?|snake|serpent|spider|ant|ants|beetle|bat|bats|bird|crow|raven|hawk|eagle|cat|lion|tiger|deer|stag|elk|horse|pony|cow|bull|pig|goat|sheep|fox|badger|lizard|toad|frog|fish|shark|crab|scorpion|worm|slug|insect|wasp|bee|troll|ogre|kobold|goblin|orc|uruk|runt|gnoll|skeleton|zombie|ghoul|ghost|wraith|undead|demon|dragon|golem|elemental|beast|creature|monster)s?\b/i.test(`${n.kind} ${n.descs.join(' ')}`) && !n.name && !n.sells?.length) m(1, 'a beast or a monster');
    // a guard has a role, but one that keeps attacking or being fought is there to be fought
    if (role === 'guard' && mob < 3) return { cls: 'npc', role, why: [...why, 'a guard: a role'] };
    const cls = npc > mob ? 'npc' : mob > npc ? 'mob' : 'unclear';
    return { cls, role: cls === 'npc' ? role ?? 'citizen' : undefined, why };
  }

  get scar() { return this.data.scar ??= { words: {}, steps: {} }; }
  /**
   * Scar's stat words from the game (Char.Status): a word that changes is a step in that stat, by how far it moved on
   * its ladder (stats.ts), up or down: a death takes experience and every stat shrinks with it (std/player/death_sec.c:
   * each stat's experience scaled by what the death took, then the stats worked out again). Returns the stats that
   * went up and those that went down. The first word seen for a stat is where counting starts.
   */
  scarStatus(status: Record<string, unknown>): { up: string[]; down: string[] } {
    const s = this.scar, up: string[] = [], down: string[] = [];
    for (const k of STAT_KEYS) {
      const w = typeof status[k] === 'string' ? String(status[k]).toLowerCase() : '';
      if (!w) continue;
      if (s.words[k] && s.words[k] !== w) {
        const a = LADDERS[k].indexOf(s.words[k]), b = LADDERS[k].indexOf(w);
        const d = a >= 0 && b >= 0 ? b - a : 1;
        s.steps[k] = (s.steps[k] ?? 0) + d;
        (d < 0 ? down : up).push(k);
      }
      s.words[k] = w;
    }
    this.notify();
    return { up, down };
  }
  /** Sized up only while Scar's own stats weren't known: its readings can't be turned into its stats. Worth comparing again, now that they are. */
  unmeasured(n: Npc): boolean { return !!n.appraisals?.length && !n.appraisals.some(a => a.stats) && Object.keys(this.scarStats?.() ?? {}).length > 0; }
  /** Scar's appraise enemy skill now. */
  get appraise() { return this.data.appraise ??= { level: 'untrained', rev: 0 }; }

  /** A lesson in appraise enemy went through: every appraisal before it is due again. */
  appraiseImproved(level?: string) {
    const a = this.appraise;
    a.rev++;
    a.level = level ?? `improved (${a.rev} lesson${a.rev === 1 ? '' : 's'})`;
    this.notify();
  }

  /** "compare stats with impressive human": the game's reply, kept with the skill level it was made at. */
  appraised(id: string, text: string, roomId?: string, when?: { boot?: string; alone?: boolean }) {
    const n = this.get(id);
    if (!n) return;
    const a = this.appraise;
    const scar = this.scarStats?.() ?? {}, stats = foeStats(text, scar);
    (n.appraisals ??= []).push({ at: now(), roomId, text: text.trim(), skill: a.level, rev: a.rev, ...(stats ? { stats, against: scar } : {}), ...when });
    // (more are kept than one sitting gives: a reading made when Scar's stats were lower cuts the range from another side)
    if (n.appraisals.length > KEEP_READINGS) n.appraisals.shift();
    this.notify();
  }

  /**
   * Its own stats, each with its doubt, from every reading of it at once (foestats.ts): the steps the game said, Scar's
   * stats at the time, and how a creature's stats run together. Copies of a kind can roll stats of their own
   * (Westfold's orcs): this is the kind's usual. Null: never sized up while Scar's own stats were known.
   */
  estimates(n: Npc, cls?: number | null): { stats: StatEstimates<(typeof STAT_KEYS)[number]>; average: Estimate; readings: number } | null {
    // (one class's readings when it's named; else the kind's commonest class: never copies of different levels mixed)
    const c = cls ?? this.mainClass(n);
    const key = `${n.id}|${c}`, stamp = `${n.appraisals?.length ?? 0}|${n.appraisals?.at(-1)?.at ?? ''}`;
    const hit = this.statCache.get(key);
    if (hit?.stamp === stamp) return hit.v;
    const rs = (n.appraisals ?? []).filter(a => a.stats && (c === null || classOf(a.stats) === c));
    const by: Partial<Record<(typeof STAT_KEYS)[number], CompareReading[]>> = {};
    for (const a of rs) for (const [k, r] of Object.entries(readingOf(a)) as [(typeof STAT_KEYS)[number], CompareReading][]) (by[k] ??= []).push(r);
    const inf = Object.keys(by).length ? inferStats(by, STAT_KEYS) : null;
    const v = inf?.average ? { stats: inf.stats, average: inf.average, readings: rs.length } : null;
    this.statCache.set(key, { stamp, v });
    return v;
  }
  private statCache = new Map<string, { stamp: string; v: ReturnType<Npcs['estimates']> }>();
  /** The same as ranges (each as wide as its doubt: a flat range of the same spread), only the stats it was compared by. */
  stats(n: Npc, cls?: number | null): StatBands | null {
    const e = this.estimates(n, cls);
    if (!e) return null;
    const out: StatBands = {};
    for (const k of STAT_KEYS) { const x = e.stats[k]; if (x?.n) out[k] = bandOf(x); }
    return Object.keys(out).length ? out : null;
  }
  /** The class its readings fall in most often (the latest breaking a tie). Null: no readings with stats. */
  mainClass(n: Npc): number | null {
    const count = new Map<number, number>();
    for (const a of n.appraisals ?? []) { const c = classOf(a.stats); if (c !== null) count.set(c, (count.get(c) ?? 0) + 1); }
    let best: number | null = null, k = 0;
    for (const [c, m] of count) if (m >= k) { best = c; k = m; }
    return best;
  }
  /** Its classes, lowest first: each one's stats (from its readings), and its fights and kills (each fight's foe classed by its own stats). */
  classes(n: Npc): FoeClass[] {
    const out = new Map<number, FoeClass>();
    const get = (c: number) => out.get(c) ?? (out.set(c, { cls: c, title: className(c), readings: 0, stats: {}, fights: 0, kills: 0, killMs: null }), out.get(c)!);
    for (const a of n.appraisals ?? []) { const c = classOf(a.stats); if (c !== null) get(c).readings++; }
    const ms = new Map<number, number[]>();
    for (const f of n.fights) {
      const c = classOf(f.stats);
      if (c === null) continue;
      const k = get(c); k.fights++;
      if (f.outcome === 'won') { k.kills++; if (f.ms) (ms.get(c) ?? (ms.set(c, []), ms.get(c)!)).push(f.ms); }
    }
    for (const k of out.values()) {
      k.stats = this.stats(n, k.cls) ?? {};
      // (a class seen only in fights, never in a kept reading: the middle of its fights' own stats)
      if (!Object.keys(k.stats).length) { const fs = n.fights.filter(f => classOf(f.stats) === k.cls).slice(-10); for (const key of STAT_KEYS) { const bs = fs.map(f => f.stats![key]).filter(Boolean) as { lo: number; hi: number }[]; if (bs.length) { const m = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]; k.stats[key] = { lo: m(bs.map(b => b.lo)), hi: m(bs.map(b => b.hi)) }; } } }
      const t = ms.get(k.cls); k.killMs = t?.length ? t.reduce((a, b) => a + b, 0) / t.length : null;
    }
    return [...out.values()].sort((a, b) => a.cls - b.cls);
  }
  /**
   * How hard a fight it looks for Scar now: its own stats (stats()) against his own now, stat by stat, in the game's
   * steps of wording ("a bit" 1, plain 2, "much" 3), strength, agility and health counting double (they decide a
   * fight; wits and nerve less). -3 (far weaker than Scar) to +3 (far stronger). Null: never sized up.
   * Its special moves, once learnt, add what they take off him a fight: a quarter of his health a fight counts as one
   * step of the wording (a judgment: the stat lines say who wins the blows, this is what's lost to it on top).
   */
  difficulty(n: Npc, cls?: number | null): { score: number; level: 0 | 1 | 2 | 3 | 4; label: string; lines: string[]; rough: boolean; stale: boolean } | null {
    const last = n.appraisals?.at(-1);
    if (!last) return null;
    const scar = this.scarStats?.() ?? {};
    const own = this.stats(n, cls);
    // (its stats against his now; a kind never read while his were known: the game's words as they were said)
    const base = own ? rankOf(own, scar) : rankOfCompare(last.text);
    if (base === null) return null;
    const lines = own
      ? STAT_KEYS.filter(k => own[k]).map(k => `${k[0].toUpperCase()}${k.slice(1)}: about ${Math.round((own[k]!.lo + own[k]!.hi) / 2)}${scar[k] ? ` (Scar ${Math.round((scar[k]!.lo + scar[k]!.hi) / 2)})` : ''}`)
      : compareSteps(last.text).map(x => x.line);
    const toll = this.specialToll?.(n) ?? null;
    if (toll && toll.perFight >= 1) lines.push(`Its special moves take about ${Math.round(toll.perFight)}% ±${Math.round(toll.sd)} of Scar's health a fight (${toll.uses} learnt use${toll.uses === 1 ? '' : 's'} over ${toll.fights} fight${toll.fights === 1 ? '' : 's'}).`);
    const score = Math.max(-3, Math.min(3, base + (toll ? toll.perFight / 25 : 0)));
    const level = rankLevel(score);
    return { score, level, label: RANK_LABELS[level], lines, rough: /^(?:untrained|novice|beginner|amateur|awkward|poor|apprentice)/i.test(this.appraise.level ?? 'untrained'), stale: last.rev < this.appraise.rev };
  }

  /** One of its own stats (stats()). Null when not known. */
  statOf(n: Npc, stat: (typeof STAT_KEYS)[number]): { lo: number; hi: number } | null { return this.stats(n)?.[stat] ?? null; }

  /** Its size: the average of its own stats (what a kill's experience goes by). Null: never sized up with his stats known. */
  size(n: Npc, cls?: number | null): { lo: number; hi: number } | null {
    const e = this.estimates(n, cls);
    return e ? bandOf(e.average) : null;
  }

  /**
   * Readings filed on the wrong NPC: a "compare stats with" names whom it sized up ("The rumpled cold-eyed male
   * dwarf is stronger than you"), and that has to be this NPC (its words, gender aside, all in one of its
   * descriptions). Each one that plainly names another NPC moves there (kept in time order, and that name joins
   * its descriptions); none is dropped. `apply` false: only says what it would do.
   */
  fixMisfiled(apply: boolean): { from: string; to?: string; names: string; at: string }[] {
    const out: { from: string; to?: string; names: string; at: string }[] = [];
    const words = (s: string) => s.toLowerCase().split(/\s+/).filter(w => w && w !== 'male' && w !== 'female');
    const fits = (n: Npc, full: string) => n.descs.some(d => { const dw = d.split(' '); return words(full).every(w => dw.includes(w)); }) || (!!n.name && full.toLowerCase().includes(n.name.toLowerCase()));
    for (const n of this.all) {
      for (const a of [...(n.appraisals ?? [])]) {
        const full = (/^The (.+?) (?:is|are|seems?) .*\bthan you\b/im.exec(a.text) ?? /\bthan the (.+?)\.?$/im.exec(a.text))?.[1]?.toLowerCase();
        if (!full || fits(n, full)) continue;
        const to = this.find(full) ?? this.all.find(x => x !== n && fits(x, full));
        // (only moved to the NPC it plainly names: one known only by a written-out description may well be the one
        // the reply names, so nothing is ever dropped)
        if (!to || to === n) continue;
        out.push({ from: `${n.id} (${this.label(n)})`, to: to ? `${to.id} (${this.label(to)})` : undefined, names: full, at: a.at });
        if (!apply) continue;
        n.appraisals = n.appraisals!.filter(x => x !== a);
        if (to) { (to.appraisals ??= []).push(a); to.appraisals.sort((x, y) => x.at.localeCompare(y.at)); if (to.appraisals.length > 10) to.appraisals.shift(); if (!to.descs.includes(full) && full.split(' ').length >= 2) to.descs.push(full); }
      }
    }
    if (apply && out.length) this.notify();
    return out;
  }

  /** A description that isn't this NPC's (a name of another one that stuck to it): taken off. */
  /**
   * Take someone filed on this NPC by mistake back off it (a player whose description it had picked up):
   * the description, and what was filed under it since `since`: its looks, readings, places seen; and the
   * name and title the introduction gave, when `clearName`.
   */
  unfile(id: string, desc: string, since: string, clearName: boolean): { looks: number; appraisals: number; places: number } | null {
    const n = this.get(id); if (!n) return null;
    const d = desc.toLowerCase();
    n.descs = n.descs.filter(x => x !== d);
    const lb = n.looks.length, ab = n.appraisals?.length ?? 0, pb = n.places.length;
    n.looks = n.looks.filter(l => l.at < since);
    if (n.appraisals) n.appraisals = n.appraisals.filter(a => a.at < since);
    n.places = n.places.filter(p => p.first < since);
    if (clearName) { delete n.name; delete n.title; }
    const last = [...n.looks.map(l => l.at), ...n.places.map(p => p.last)].sort().at(-1);
    if (last) n.lastSeen = last;
    this.notify();
    return { looks: lb - n.looks.length, appraisals: ab - (n.appraisals?.length ?? 0), places: pb - n.places.length };
  }
  /** Forget an NPC filed by mistake (a player after all), and its template if it was the only one of it. */
  forget(id: string): boolean {
    const n = this.get(id); if (!n) return false;
    this.data.npcs = this.data.npcs.filter(x => x !== n);
    const t = n.template;
    if (t && !this.data.npcs.some(x => x.template === t) && this.data.templates) delete this.data.templates[t];
    this.notify();
    return true;
  }
  dropDesc(id: string, desc: string) { const n = this.get(id); if (!n) return; n.descs = n.descs.filter(x => x !== desc); this.notify(); }

  /** Called when one entry is merged into another (what's filed elsewhere under the old one follows it). */
  onMerged: (fromId: string, intoId: string) => void = () => {};
  /** Called when looks split off into an entry of their own. */
  onSplit: (fromId: string, newId: string) => void = () => {};

  /**
   * New information corrects how NPCs are filed, both ways:
   *  - two entries that are one NPC (a description they share, the same unchanging text once background lines are
   *    out, the same individual features): merged, the older keeping the newer;
   *  - one entry holding looks of two different NPCs (the same description, but unchanging text that doesn't match:
   *    the same-looking knight on the stairs and at the treasury): the odd looks split off into an entry of their own.
   * With `only`, just that entry is looked at (after an examine); without, every entry (at load). Returns what `only`
   * became (merged into another, or itself).
   */
  reconcile(only?: Npc): Npc | undefined {
    const clean = (n: Npc) => { for (const l of n.looks) { const t = withoutState(withoutAmbient(l.text)); if (t !== l.text) { l.text = t; l.possessions = possessionsIn(t); } } if (n.looks.length) n.body = bodyOf(n.looks.at(-1)!.text); };
    const list = only ? [only] : [...this.all];
    let result = only;
    for (const n of list) {
      if (!this.all.includes(n)) continue;
      clean(n);
      // split: looks whose unchanging text is plainly another NPC's
      if (n.looks.length >= 2 && !n.name) {
        const ref = bodyOf(n.looks.at(-1)!.text);
        const known = this.bodies(n);
        const odd = n.looks.filter(l => { const b = bodyOf(l.text); return b.split(' ').length >= 6 && ref.split(' ').length >= 6 && similar(b, ref) < 0.5 && !known.some(k => similar(b, k) >= 0.9); });
        if (odd.length && odd.length < n.looks.length) {
          const m = this.make(n.kind);
          m.looks = odd;
          m.body = bodyOf(odd.at(-1)!.text);
          m.descs = [...new Set(odd.map(l => examinedDesc(l.text)).filter((x): x is string => !!x))];
          if (!m.descs.length) m.descs = [...n.descs];
          m.places = n.places.filter(p => odd.some(l => l.roomId === p.roomId)).map(p => ({ ...p }));
          n.looks = n.looks.filter(l => !odd.includes(l));
          this.notify();
          this.onSplit(n.id, m.id);
        }
      }
      // merge: another entry that's the same NPC
      if (n.name || n.body.split(' ').length < 6) continue;
      const mine = n.looks.at(-1) ? features(n.looks.at(-1)!.text) : '';
      // (mobs in made-up words: the words are no evidence, the examine and the place are: see match)
      const mob = (x: Npc) => x.descs.length > 0 && x.descs.every(d => GENERATED.test(d));
      const self = calledIn(n), apart = (o: Npc) => { const c = self && calledIn(o); return !!c && c.noun !== self!.noun; };
      const twin = this.all.find(o => o !== n && !o.name && o.kind === n.kind && !apart(o)
        && (mob(n) && mob(o)
          ? (clean(o), similar(mobSig(o.body), mobSig(n.body)) >= 0.9) && n.places.some(p => this.inTerritory(o, p.roomId))
          : (o.descs.some(d => n.descs.includes(d)) || similar(o.body, n.body) >= 0.95) && (clean(o), similar(o.body, n.body) >= 0.9))
        && (!mine || !o.looks.length || o.looks.some(l => { const f = features(l.text); return !f || f === mine; })));
      if (twin) {
        const [keep, gone] = twin.firstSeen <= n.firstSeen ? [twin, n] : [n, twin];
        const r = this.merge(gone.id, keep.id);
        if (only === gone) result = r;
      }
    }
    return result;
  }

  /** A description filed on the wrong NPC: it and the looks that go with it become an NPC of their own. */
  splitOff(id: string, desc: string): Npc | null {
    const from = this.get(id);
    const d = descKey(desc);
    if (!from || !from.descs.includes(d) || from.descs.length < 2) return null;
    const looks = from.looks.filter(l => examinedDesc(l.text) === d);
    const n = this.make(from.kind);
    n.descs = [d];
    n.looks = looks;
    n.body = looks.length ? bodyOf(looks.at(-1)!.text) : '';
    n.places = from.places.filter(p => looks.some(l => l.roomId === p.roomId)).map(p => ({ ...p }));
    from.descs = from.descs.filter(x => x !== d);
    from.looks = from.looks.filter(l => !looks.includes(l));
    this.notify();
    return n;
  }

  // ---- templates

  get templates() { return this.data.templates ??= {}; }
  template(n: Npc | undefined): NpcTemplate | undefined { return n?.template ? this.templates[n.template] : undefined; }

  /**
   * The template an examine shows (made now if it's the first of its kind), or none: only an NPC whose examine
   * gives a short description ("He is a calm limping dwarf.") and shares lines worth having with its kind (a role,
   * "a typical specimen of…"). `place`: where it was met (the area, else the zone), for its name.
   */
  templateFor(text: string, place?: string, territory?: string): NpcTemplate | undefined {
    const desc = examinedDesc(text);
    if (!desc) return undefined;
    const lines = templateLines(text);
    if (!lines.length || lines.join(' ').split(' ').length < 6) return undefined;
    const g = genderIn(text);
    const gender = g === 'male' || g === 'female' ? g : undefined;
    // (the same code in another territory is another kind: its own place, its own numbers)
    const key = `${territory ? `${territory}#` : ''}${gender ?? ''}|${lines.map(l => norm(l)).join('|')}`;
    const T = this.templates;
    const have = Object.values(T).find(t => t.key === key);
    if (have) return have;
    // its name: where, what kind, what it does ("Fort Sybarus Dwarf Guard"); else what its kind is ("Sybarite Dwarf")
    const kindWord = (raceIn(text) ?? kindOf(desc).split(' ').pop() ?? 'creature').toLowerCase();
    const all = lines.join(' ');
    const role = /\b(?:appears? to be|seems? to be|is|works? as|serves? as) (?:an? |the )?(?:[\w-]+ )?(guard|guardsman|soldier|sentry|sentinel|watchman|warden|gatekeeper|merchant|shopkeeper|trader|vendor|innkeeper|barkeeper|bartender|cook|baker|smith|blacksmith|priest|priestess|monk|healer|clerk|scribe|trainer|instructor|sailor|captain|fisherman|farmer|miner|servant|maid|beggar|citizen|villager|worker|labourer|laborer|apprentice|ranger|officer|sergeant|commander|mercenary|bandit|thug|pirate|thief)\b/i.exec(all)?.[1]?.toLowerCase();
    const specimen = /\btypical (?:specimen|example|member) of (?:(?:male|female) )?([\w-]+) ([\w-]+)/i.exec(all);
    const cap = (w: string) => w.split(/([ -])/).map(x => /^[a-z]/.test(x) ? x[0].toUpperCase() + x.slice(1) : x).join('');
    const kindName = cap(kindWord);
    let name = role ? `${place ? `${place} ` : ''}${kindName} ${cap(role)}` : specimen ? `${cap(specimen[1])} ${kindName}` : `${place ? `${place} ` : ''}${kindName}`;
    // (two templates with one name: the other gender says it; else a word of its own, else a number)
    const taken = (x: string) => Object.values(T).some(t => t.name === x);
    if (taken(name)) {
      const other = Object.values(T).find(t => t.name === name);
      if (other && other.gender !== gender && gender) name = `${name} (${gender})`;
      if (taken(name)) {
        const mark = (/\b(off-duty|on duty|veteran|young|old|elite|senior|junior|retired|wounded|drunk|sleeping)\b/i.exec(all)?.[1] ?? '').toLowerCase();
        if (mark && !taken(`${name} (${mark})`)) name = `${name} (${mark})`;
        else { let i = 2; while (taken(`${name} ${i}`)) i++; name = `${name} ${i}`; }
      }
    }
    const id = `t${this.data.nextTemplate = (this.data.nextTemplate ?? 0) + 1}`;
    const t: NpcTemplate = { id, key, name, kind: kindWord, gender, role, place, lines, firstSeen: now() };
    T[id] = t;
    return t;
  }

  /** Put an NPC with its template (from its latest examine). */
  assignTemplate(n: Npc, place?: string, territory?: string): NpcTemplate | undefined {
    const look = n.looks.at(-1);
    if (!look) return undefined;
    const t = this.templateFor(look.text, place, territory);
    if (t && n.template !== t.id) { const was = this.kindKey(n); n.template = t.id; this.notify(); if (was !== t.id) this.onKindChanged(was, t.id); }
    return t;
  }

  /** The NPCs made from a template. */
  members(t: NpcTemplate): Npc[] { return this.all.filter(n => n.template === t.id); }

  /** The player names a template (it keeps that name). */
  renameTemplate(id: string, name: string): NpcTemplate | undefined {
    const t = this.templates[id];
    if (!t || !name.trim()) return undefined;
    t.name = name.trim(); t.named = true;
    this.notify();
    return t;
  }

  /** Sized up before Scar's appraise enemy last improved: worth comparing stats again. */
  needsReappraisal(n: Npc): boolean { const last = n.appraisals?.at(-1); return !!last && last.rev < this.appraise.rev; }

  /** A corpse looted: kept until the next bank deposit says what the lot was worth. */
  looted(drop: LootDrop) {
    (this.data.lootBatch ??= []).push(drop);
    const n = (drop.npcId ? this.get(drop.npcId) : undefined) ?? this.find(drop.desc);
    if (n) {
      const l = (n.loot ??= { corpses: 0, valueCc: 0, items: {} });
      l.corpses++;
      for (const i of drop.items) l.items[i] = (l.items[i] ?? 0) + 1;
      (l.drops ??= []).push({ items: drop.items, coinsCc: drop.coinsCc, at: drop.at });
      if (l.drops.length > 40) l.drops.shift();
    }
    this.notify();
  }

  /** How long it takes Scar to kill one, on average (ms with his focus on it), over the kills timed; null when none were. */
  killTime(n: Npc): { ms: number; kills: number } | null {
    const t = n.fights.filter(f => f.outcome === 'won' && f.ms && f.ms > 0).slice(-30).map(f => f.ms!);
    return t.length ? { ms: t.reduce((a, b) => a + b, 0) / t.length, kills: t.length } : null;
  }

  /**
   * What one of its corpses is worth on average (copper): its coins plus what its items sell for, over
   * the corpses looted; `unvalued` counts the items no shop has quoted yet (left out of the sum).
   */
  lootPerCorpse(n: Npc, sellValue: (item: string) => number | null, estimate?: (item: string) => number | null): { cc: number; corpses: number; unvalued: number; estimated: number } | null {
    const drops = n.loot?.drops ?? [];
    if (!drops.length) return null;
    let sum = 0, unvalued = 0, estimated = 0;
    for (const d of drops) {
      sum += d.coinsCc;
      for (const i of d.items) {
        const v = sellValue(i);
        if (v !== null) { sum += v; continue; }
        // no shop has quoted it: its appraised worth stands in (marked as an estimate)
        const e = estimate?.(i) ?? null;
        if (e !== null) { sum += e; estimated++; } else unvalued++;
      }
    }
    return { cc: sum / drops.length, corpses: drops.length, unvalued, estimated };
  }

  /**
   * A bank deposit: the check on it all. What the corpses looted since the last deposit should have come
   * to (their coins and their items' sell values) against what was actually deposited.
   */
  deposited(cc: number, sellValue: (item: string) => number | null): { corpses: number; predictedCc: number; unvalued: number } {
    const batch = this.data.lootBatch ?? [];
    let predictedCc = 0, unvalued = 0;
    for (const d of batch) { predictedCc += d.coinsCc; for (const i of d.items) { const v = sellValue(i); if (v === null) unvalued++; else predictedCc += v; } }
    this.data.lootBatch = [];
    this.notify();
    void cc;
    return { corpses: batch.length, predictedCc, unvalued };
  }

  /** A fight with it: started, won (it died), lost (Scar died), fled. */
  fight(id: string, outcome: NpcFight['outcome'], roomId?: string, text?: string, ms?: number) {
    const n = this.get(id);
    if (!n) return;
    const open = [...n.fights].reverse().find(f => f.outcome === 'started' && Date.now() - Date.parse(f.at) < 10 * 60_000);
    if (open && outcome !== 'started') { open.outcome = outcome; open.text = text ?? open.text; if (ms) open.ms = ms; }
    else n.fights.push({ at: now(), roomId, outcome, text, ...(ms ? { ms } : {}) });
    this.notify();
  }

  /** How the foe of its open fight (or one just ended) sized up: kept on that fight. */
  rankFight(id: string, stats: StatBands) {
    const n = this.get(id);
    const f = n ? [...n.fights].reverse().find(x => Date.now() - Date.parse(x.at) < 10 * 60_000 && (x.outcome === 'started' || x.stats === undefined)) : undefined;
    if (!f) return;
    f.stats = stats;
    this.notify();
  }

  /**
   * Its last 40 sized-up fights by how each foe sized up: how many at each step of the meter, and how long one took
   * to kill there. Copies of a kind can roll stats of their own; this is how widely, and what each sort costs.
   * Null: fewer than three fights had their foe sized up.
   */
  spread(n: Npc): RankSpread | null {
    // (each foe's own stats, as sized up then, against Scar's now: a kind he's outgrown stops counting as hard)
    const scar = this.scarStats?.() ?? {};
    const fs = n.fights.map(f => ({ f, r: rankOf(f.stats, scar) })).filter(x => x.r !== null).slice(-40);
    if (fs.length < 3) return null;
    const count = [0, 0, 0, 0, 0], ms = [0, 0, 0, 0, 0], kills = [0, 0, 0, 0, 0];
    for (const { f, r } of fs) { const l = rankLevel(r!); count[l]++; if (f.outcome === 'won' && f.ms) { ms[l] += f.ms; kills[l]++; } }
    return { fights: fs.length, count, killMs: ms.map((t, i) => (kills[i] ? t / kills[i] : null)), kills };
  }

  note(id: string, text: string, by: NpcNote['by'], roomId?: string): Npc {
    const n = this.get(id);
    if (!n) throw new Error(`No NPC "${id}".`);
    n.notes.push({ at: now(), text: text.trim(), by, roomId });
    this.notify();
    return n;
  }

  /** Two entries that are one NPC after all. */
  merge(fromId: string, intoId: string): Npc {
    const a = this.get(fromId), b = this.get(intoId);
    if (!a || !b || a === b) throw new Error('Two different NPC ids are needed.');
    b.name ??= a.name;
    for (const d of a.descs) if (!b.descs.includes(d)) b.descs.push(d);
    for (const t of this.bodies(a)) if (!this.bodies(b).includes(t)) (b.variants ??= []).push(t);
    b.looks.push(...a.looks); b.looks.sort((x, y) => x.at.localeCompare(y.at));
    for (const p of a.places) if (!b.places.some(x => x.roomId === p.roomId)) b.places.push(p);
    b.talk.push(...a.talk); b.fights.push(...a.fights); b.notes.push(...a.notes);
    if (a.appraisals?.length) { (b.appraisals ??= []).push(...a.appraisals); b.appraisals.sort((x, y) => x.at.localeCompare(y.at)); }
    if (a.firstSeen < b.firstSeen) b.firstSeen = a.firstSeen;
    if (a.lastSeen > b.lastSeen) b.lastSeen = a.lastSeen;
    this.data.npcs = this.all.filter(n => n !== a);
    this.notify();
    this.onMerged(a.id, b.id);
    return b;
  }

  remapRoom(fromId: string, toId: string | null) {
    for (const n of this.all) {
      for (const p of n.places) if (p.roomId === fromId && toId) p.roomId = toId;
      if (!toId) n.places = n.places.filter(p => p.roomId !== fromId);
    }
  }
}

/** "You killed the goblin." / "The goblin died." / Scar dying or fleeing: how a fight ended. */
export const FIGHT_END: [RegExp, NpcFight['outcome']][] = [
  [/^You (?:killed|have killed|slay|slew) (?:the |an? )?(.+?)\.?$/i, 'won'],
  [/^(?:The )?([a-z][\w' -]+?) (?:dies|died|is dead|collapses,? dead)\b/i, 'won'],
  [/^You (?:die|are dead)\b/i, 'lost'],
  [/^You (?:flee|panic and flee)\b/i, 'fled'],
];

/** A guild's list of skills to learn: "Appraise enemy   1 c  novice student   superior layman" -> the level a lesson brings. */
export const APPRAISE_NEXT = /^Appraise enemy\s+(?:\d+ [pgsc]\s+)*\s*([a-z]+ [a-z]+)\s{2,}[a-z]+ [a-z]+\s*$/i;
