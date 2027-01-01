// The dossier on other players. Genesis shows a player you haven't been introduced to only by their
// short description ("a cheery leather-skinned male half-elf"), so that stands in for a name until
// they introduce themselves. Kept in players.json.
//
// Most of it is filled in from the game text as it goes by:
//   - sightings: someone with a player-like description in a room, arriving or leaving
//   - introductions: "The cheery … half-elf introduces himself as:" + "Volin the …, male elf."
//   - examining them: appearance and what they wield, wear and carry (kept as a history: it changes)
//   - tells, to and from them
//   - `who`: the names it lists are players for certain (NPCs never appear there)
//   - anything read (boards, books, notes) that mentions a known player by name
// Claude and the player add notes (significant interactions) and correct mistakes (an NPC taken for
// a player).
//
// NPCs and players look alike in Genesis ("A slender beautiful female elf." is an estate agent), so
// someone is only "suspected" until something settles it:
//   - player (certain): in `who`, a tell, or marked by you or Claude
//   - likely: enough signs add up (see `confidence`): above all what examining them shows (scars, "the
//     air of one who…", eyes and hair, family, a newbie pin: things only characters have), then a
//     player's title on introduction and talking with you like a person (replying to what you said,
//     using your name); an NPC's canned lines, said again and again, count against
//   - npc: marked, or always in the same room or two on separate visits (and not likely a player)

import { isImmortal, whoLine } from './wholist';

export type PersonStatus = 'player' | 'likely' | 'suspected' | 'npc';

/** One thing that makes someone look like a player (or not): what it was and how much it counts. */
export interface Sign { kind: string; points: number; text: string; at: string }

/** Confidence (0-100) at which someone suspected becomes a likely player. */
export const LIKELY_AT = 50;
export type NoteKind = 'interaction' | 'document' | 'note' | 'event';

export interface Look {
  at: string;
  roomId?: string;
  /** The game's whole reply to examining them. */
  text: string;
  /** What they wielded, wore, held or carried then. */
  possessions: string[];
}

export interface PersonNote {
  at: string;
  kind: NoteKind;
  text: string;
  /** Where it came from: the command, a book, a board. */
  source?: string;
  roomId?: string;
  by: 'auto' | 'claude' | 'player';
}

export interface Sighting { at: string; roomId?: string; how: 'here' | 'arrived' | 'left' | 'examined' | 'introduced' | 'talked' | 'who' }

export interface Person {
  id: string;
  /** Their name, once they've introduced themselves (or `who`/a tell shows it). */
  name?: string;
  /** Their full title line, from introducing themselves, examining them or the who list: "Volin the Untalented
   * Initiate…, beginner, male elf". The first place their guilds show (each guild adds its part to it). */
  title?: string;
  /** When the title line was last seen, and where from. */
  titleAt?: string;
  titleFrom?: 'introduced' | 'examined' | 'who';
  /** Short descriptions they've been seen as ("cheery leather-skinned male half-elf"); the first is the placeholder name. */
  descs: string[];
  status: PersonStatus;
  /** Why we think so ("in the who list", "sent you a tell", "marked by you"). */
  statusWhy?: string;
  looks: Look[];
  notes: PersonNote[];
  sightings: Sighting[];
  firstSeen: string;
  lastSeen: string;
  /** Last time `who` listed them as in the game. */
  lastOnline?: string;
  /** What they've been heard saying in the room (most recent last). */
  heard?: { at: string; roomId?: string; text: string }[];
  /** What makes them look like a player (or not); see `confidence`. */
  signs?: Sign[];
  /** Their guilds and other affiliations, read from their looks (Claude) or set by you. */
  affiliations?: Affiliations;
  /** Features invented for their portrait where the game says nothing (playerpicture.ts): theirs alone, and kept, so a repaint is the same person. */
  face?: import('./playerpicture').Face;
}

/** A player's guilds: one occupational, one layman, one racial (Genesis allows one of each), a craft, and anything else they belong to. */
export interface Affiliations {
  occupational?: string;
  layman?: string;
  racial?: string;
  craft?: string;
  /** Clubs, orders, councils, ranks of office ("Wise Person of Genesis", "Minion Commander"). */
  other?: string[];
  by: 'claude' | 'player';
  at: string;
}

const GENDERS = /^(male|female|neuter)\s+([a-z][a-z-]*(?: [a-z][a-z-]*)?)$/i;
/**
 * Who they are by the game's own words: race and gender from how they introduced themselves
 * ("…, champion, female hobbit") or, failing that, their examine ("She is a stocky thoughtful female hobbit"),
 * and their mortal level from the introduction (the part just before gender and race).
 */
export function identity(p: Person): { race?: string; gender?: string; level?: string } {
  const out: { race?: string; gender?: string; level?: string } = {};
  const parts = (p.title ?? '').split(/,\s*/).map(x => x.trim()).filter(Boolean);
  const last = parts.length > 1 ? GENDERS.exec(parts[parts.length - 1]) : null;
  if (last) {
    out.gender = last[1].toLowerCase(); out.race = last[2].toLowerCase();
    const lv = parts[parts.length - 2];
    if (parts.length > 2 && /^[a-z][a-z' -]{1,30}$/i.test(lv) && lv.split(' ').length <= 3) out.level = lv.toLowerCase();
  }
  if (!out.race) {
    const first = p.looks.at(-1)?.text.split('\n')[0] ?? p.descs[0] ?? '';
    const m = /\b(male|female|neuter)\s+([a-z][a-z-]*)\b/i.exec(first);
    if (m) { out.gender = m[1].toLowerCase(); out.race = m[2].toLowerCase(); }
  }
  return out;
}

/** "Helix chirps: Ok if you sign my book?" / "The drow says: …": who spoke (name or description) and the whole line. */
export const SPEECH_RE = /^(?:The ([a-z][\w' -]+?)|([A-Z][a-z']+)) ((?:[a-z]+ly )?[a-z]+s(?: [a-z]+)?(?: to [\w' -]+)?):\s*(.+)$/;

/**
 * Where someone has been seen isn't kept for players: only the last place (when and where they were last
 * seen). Someone not settled yet keeps a short history, since standing about in one place is what gives
 * an NPC away.
 */
function trimSightings(p: Person) {
  const keep = p.status === 'player' ? 1 : 30;
  if (p.sightings.length > keep) p.sightings.splice(0, p.sightings.length - keep);
}

export interface PlayersData { version: 1; people: Person[]; next: number; /** names `who` has listed, with when */ who: Record<string, string> }

const now = () => new Date().toISOString();

/**
 * What someone is doing, which the game tacks onto their description in a room's contents and even in their
 * examine ("Yanvar is sitting on the buddy bench", "She is a stocky thoughtful female hobbit is sitting on the
 * buddy bench."): not part of who they are.
 */
export const POSTURE = /\s+(?:is|are) (?:sitting|standing|lying|resting|sleeping|kneeling|leaning|lounging|reclining|crouching|perched|seated|slumped|sprawled|curled up|floating|hovering)\b.*$/i;
export const stripPosture = (s: string) => s.replace(/[.!]+$/, '').replace(POSTURE, '');

/** "A cheery leather-skinned male half-elf." -> "cheery leather-skinned male half-elf" */
export function descKey(s: string): string {
  return stripPosture(s.trim().replace(/^>\s*/, '')).replace(/[.!]+$/, '').replace(/^(?:a|an|the)\s+/i, '').replace(/\s+/g, ' ').toLowerCase();
}

/** Genesis's player descriptions: two adjectives, gender, race ("weather-beaten rugged male elf"). */
export function playerLike(desc: string): boolean {
  return /^[a-z'-]+ [a-z'-]+ (?:male|female) [a-z-]+$/.test(descKey(desc));
}

/** What someone is carrying, from an examine reply. */
export function possessionsIn(text: string): string[] {
  return text.split('\n').map(l => l.trim())
    .filter(l => /^(?:He|She|It|They) (?:is|are) (?:wielding|wearing|holding|carrying)\b|^(?:He|She|It|They) (?:has|have|wields?|wears?|holds?|carries) /.test(l));
}

/** Words that look like names but aren't (start of a sentence in a tell, etc.). */
const NOT_NAMES = new Set(['You', 'The', 'A', 'An', 'Someone', 'Something', 'There', 'It', 'He', 'She', 'They']);

/**
 * What examining someone shows that only player characters have. NPCs' replies are a written-out
 * description, or (the ship captains and other generated townsfolk) just the description, size, looks,
 * health and mood; a player's carries what the game keeps on characters.
 */
/**
 * A room's contents line split into its things ("A sword, two coins and Gerebert."): each starts with an
 * article, a number or a name; a piece that doesn't ("A weathered, muscular elf": "muscular elf") is the
 * rest of the one before it (commas between its adjectives), so it's joined back on.
 */
export function splitContents(line: string): string[] {
  const out: string[] = [];
  const re = /,\s*|\s+and\s+/g;
  // (his steed, ridden: "A haughty sorrel horse with you riding on her and a grouchy dirty male orc." is the horse and the orc)
  const text = line.replace(/\.$/, '').replace(/ with you riding on (?:him|her|it)\b/g, '');
  let last = 0, sep = '';
  const push = (piece: string, joiner: string) => {
    const t = piece.trim();
    if (!t) return;
    const starts = /^(?:a|an|the|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|some|several|many|\d+)\b/i.test(t) || /^[A-Z]/.test(t);
    if (!starts && out.length) out[out.length - 1] += `${joiner}${t}`;
    else out.push(t);
  };
  for (let m = re.exec(text); m; m = re.exec(text)) { push(text.slice(last, m.index), sep); sep = m[0].includes('and') ? ' and ' : ', '; last = m.index + m[0].length; }
  push(text.slice(last), sep);
  return out.map(stripPosture); // ("… and Yanvar is sitting on the buddy bench": Yanvar)
}

export function examSigns(text: string): Omit<Sign, 'at'>[] {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const out: Omit<Sign, 'at'>[] = [];
  const add = (kind: string, points: number, re: RegExp) => { const l = lines.find(x => re.test(x)); if (l) out.push({ kind, points, text: l }); };
  add('scars', 60, /^(?:He|She|It) has (?:scars?|a scar) on\b/);
  add('experience', 50, /^(?:He|She|It) has the air of one\b/);
  add('newbie pin', 70, /\bnewbie (?:[\w-]+ )?pin\b/);
  add('family', 40, /^(?:He|She|It) is the (?:brother|sister|son|daughter|wife|husband|father|mother|spouse|cousin|uncle|aunt|grandson|granddaughter|child|parent) of [A-Z]/);
  add('eyes or hair', 25, /^(?:He|She|It) has [\w' -]+ eyes\.$|\b(?:his|her) [\w' ,-]*hair\b/i);
  add('introduced', 10, /, presenting (?:him|her|it)self as:$/);
  // anything else about them beyond what every living thing shows: guilds, titles, tattoos, auras…
  const generic = /^(?:(?:He|She|It) is an? [\w' -]+ (?:male|female) [\w-]+|.*presenting (?:him|her|it)self as:|[A-Z][\w']+ .*, (?:male|female) [\w-]+)\.?$|^(?:He|She|It) (?:is|are) (?:[\w ]+ and [\w ]+ for an? |of normal|very |tall|short|wielding|wearing|holding|carrying)|^(?:He|She|It) (?:looks|seems)\b|^(?:He|She|It) is (?:\w+ing|currently)\b|^(?:He|She|It) has (?:scars?|a scar|the air)/;
  // what only an NPC's examine says: a job or post it holds, what its kind is like ("He appears to be a guard,
  // charged with holding this fort.", "He is a typical specimen of male sybarite dwarves"): generated guards and
  // townsfolk get scars and eye colours like players, but no player's examine says these
  const NPC_LINE = /^(?:He|She|It|They) (?:appears? to be|seems? to be|is|are) (?:an? |the )?(?:[\w-]+ ){0,3}(?:guard|guardsman|soldier|sentry|sentinel|watchman|warden|gatekeeper|merchant|shopkeeper|storekeeper|trader|vendor|innkeeper|barkeeper|bartender|barmaid|waitress|cook|baker|butcher|smith|blacksmith|armourer|weaponsmith|priest|priestess|monk|healer|clerk|scribe|librarian|guildmaster|trainer|instructor|teacher|sailor|captain|fisherman|farmer|miner|servant|maid|beggar|citizen|villager|townsman|townswoman|resident|inhabitant|worker|labourer|laborer|apprentice|ranger|patrol|officer|sergeant|captain|commander|lieutenant|mercenary|bandit|brigand|thug|pirate|thief|cutpurse)\b|\b(?:charged with|in charge of|on duty|on guard|stationed here|posted here|employed (?:here|by|as)|works? (?:here|as|for)|typical (?:specimen|example|member) of|like (?:all|most) (?:of )?(?:his|her|its|their) (?:kind|kin|race))\b/;
  // (case matters: an NPC's post is in lowercase, "He appears to be a guard"; "He is a Minion Commander." is a
  // player's guild title)
  add('title', 45, /^(?:He|She|It) is (?:an? |the )?[A-Z][\w'-]*(?: (?:[A-Z][\w'-]*|of|the|to|in|and))*[\w' -]*\.$/);
  const npcLine = lines.find(l => NPC_LINE.test(l));
  const extra = lines.filter(l => !generic.test(l) && !out.some(o => o.text === l) && l !== npcLine);
  if (extra.length) out.push({ kind: 'details', points: Math.min(32, extra.length * 8), text: extra.slice(0, 4).join(' / ') });
  if (npcLine) out.push({ kind: 'npc role', points: -150, text: npcLine });
  return out;
}

/** The id of your own character's entry. */
export const SELF = 'self';
/** Lines of "exa me" that say how you are just now, not who you are. */
const SELF_PASSING = /^You are (?!wearing|wielding|holding|carrying)(?:so |in combat|\w+ing\b)/;
const SELF_GEAR = /^You (?:are (?:wearing|wielding|holding|carrying)|have an? .*\b(?:attached|tied) to|proudly (?:carry|wear))\b/;
/** "exa me" as it's kept: its own lines, without anything that came in among them. */
export function selfLookText(lines: string[]): string {
  return lines.map(l => l.trim()).filter((l, i) => i === 0 || (i === 1 && /, (?:male|female|neuter) [a-z-]+\.$/.test(l)) || /^(?:You (?:are|have|look|proudly)|Your )\b.*\.$/.test(l) && !/^You (?:are|have) (?:now|no longer|hit|been)\b/.test(l)).join('\n');
}

export class Players {
  data: PlayersData;
  /** An NPC already recorded on the map with this description (from describing rooms): don't track it. */
  isKnownNpc: (desc: string) => boolean = () => false;
  /** The time to file things at (replaying old logs uses the log's own times). */
  clock: () => string = now;
  /** Your own character's name (never filed). */
  self: () => string | undefined = () => undefined;
  /** Someone got a name (introduced, or named by hand): earlier reading may mention them. */
  onNamed: (p: Person) => void = () => {};
  /** Someone's title line seen (their guilds: guilds.ts). */
  onTitle: (p: Person) => void = () => {};
  /** Someone tracked was just seen (the app may examine them). */
  onSeen: (p: Person, how: Sighting['how']) => void = () => {};
  /** Your own character's entry: a player like the others, filled from what the game says to you of yourself (`own`), never from lines about others. */
  get me(): Person | undefined { return this.all.find(p => p.id === SELF); }
  /**
   * Your own entry, made or brought up to date: your name, whole title line and description, and, when you've looked at
   * yourself, that look (kept as the others' are: a new one only when something has changed).
   */
  own(c: { name?: string; title?: string; adjectives?: string; gender?: string; race?: string }, look?: { lines: string[]; roomId?: string }): Person | undefined {
    if (!c.name) return undefined;
    const kind = [c.gender, c.race].filter(Boolean).join(' '), was = JSON.stringify(this.me);
    let p = this.me;
    if (!p) { p = this.make({ id: SELF, name: c.name, status: 'player', statusWhy: 'your own character' }); }
    p.name = c.name;
    const title = c.title && kind && !c.title.endsWith(`, ${kind}`) ? `${c.title}, ${kind}` : c.title;
    if (title && title !== p.title) this.setTitle(p, title, look ? 'examined' : 'who');
    const d = c.adjectives && kind ? descKey(`${c.adjectives} ${kind}`) : null;
    if (d && p.descs[0] !== d) p.descs = [d, ...p.descs.filter(x => x !== d)];
    const text = look ? selfLookText(look.lines) : '';
    if (text) {
      const last = p.looks.at(-1), body = (t: string) => t.split('\n').filter(l => !SELF_PASSING.test(l)).join('\n');
      this.sight(p, 'examined', look!.roomId);
      if (last && body(last.text) === body(text)) { last.at = this.clock(); last.text = text; last.roomId = look!.roomId ?? last.roomId; }
      else { p.looks.push({ at: this.clock(), roomId: look!.roomId, text, possessions: text.split('\n').filter(l => SELF_GEAR.test(l)) }); if (p.looks.length > 30) p.looks.splice(0, p.looks.length - 30); }
    }
    if (JSON.stringify(p) !== was) this.notify();
    return p;
  }
  private isSelf(name: string | undefined) { const s = this.self() ?? this.me?.name; return !!name && !!s && name.toLowerCase() === s.toLowerCase(); }

  constructor(raw: unknown, private notify: () => void = () => {}) {
    const d = raw as Partial<PlayersData> | null;
    this.data = { version: 1, people: Array.isArray(d?.people) ? d!.people : [], next: Number(d?.next) || 1, who: d?.who && typeof d.who === 'object' ? d.who : {} };
    for (const p of this.all) trimSightings(p);
  }

  get all() { return this.data.people; }
  /** People worth showing: players and suspected players, most recently seen first. */
  get tracked() { return this.all.filter(p => p.status !== 'npc').sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)); }

  label(p: Person): string { return p.name ?? p.descs[0] ?? p.id; }

  /** How sure we are (0-100) they're a player: a player-shaped description to start with, plus their signs. */
  confidence(p: Person): number {
    if (p.status === 'player') return 100;
    const base = p.descs.some(playerLike) ? 20 : 0;
    return Math.max(0, Math.min(99, base + (p.signs ?? []).reduce((a, x) => a + x.points, 0)));
  }

  /** Note a sign (once per kind, or up to `max` for ones that build up, like answering you). */
  private sign(p: Person, kind: string, points: number, text: string, max = 1): boolean {
    const have = (p.signs ??= []).filter(x => x.kind === kind);
    if (have.length >= max || have.some(x => x.text === text)) return false;
    p.signs.push({ kind, points, text, at: this.clock() });
    return true;
  }

  /** Suspected ⇄ likely, as the signs add up (or an NPC's canned lines pull them down). */
  private reassess(p: Person) {
    if (p.status === 'player' || (p.status === 'npc' && p.statusWhy?.startsWith('marked by'))) return;
    const c = this.confidence(p);
    if (c >= LIKELY_AT && p.status !== 'likely') {
      const top = [...(p.signs ?? [])].filter(x => x.points > 0).sort((a, b) => b.points - a.points).map(x => x.kind);
      p.status = 'likely'; p.statusWhy = [...new Set(top)].slice(0, 3).join(', ');
    } else if (c < LIKELY_AT && p.status === 'likely') { p.status = 'suspected'; p.statusWhy = undefined; }
  }

  private lastSelfSpoke = -Infinity;
  /** You said something in the room (someone answering soon after is talking with you). */
  selfSpoke() { this.lastSelfSpoke = Date.parse(this.clock()); this.answered.clear(); }
  private answered = new Set<string>();

  /** Find someone by id, name, or one of their descriptions. */
  find(q: string): Person | undefined {
    const t = q.trim();
    if (!t) return undefined;
    const byId = this.all.find(p => p.id === t);
    if (byId) return byId;
    const low = t.toLowerCase();
    const byName = this.all.find(p => p.name?.toLowerCase() === low);
    if (byName) return byName;
    const k = descKey(t);
    return this.all.find(p => p.descs.includes(k));
  }

  private make(init: Partial<Person>): Person {
    const t = this.clock();
    const p: Person = { id: `p${this.data.next++}`, descs: [], status: 'suspected', looks: [], notes: [], sightings: [], firstSeen: t, lastSeen: t, ...init };
    this.data.people.push(p);
    return p;
  }

  private sight(p: Person, how: Sighting['how'], roomId?: string) {
    const t = this.clock();
    p.lastSeen = t;
    const last = p.sightings[p.sightings.length - 1];
    // one entry per visit: the same room within ten minutes is the same sighting
    if (last && last.roomId === roomId && Date.parse(t) - Date.parse(last.at) < 10 * 60_000 && (how === 'here' || how === last.how)) { last.at = t; return; }
    p.sightings.push({ at: t, roomId, how });
    trimSightings(p);
  }

  /**
   * Seen on two or more separate occasions (hours apart), always in the same room or two, and never
   * named: that's someone who stands about, like an NPC. Players come and go and move around.
   */
  standsAbout(p: Person): boolean {
    if (p.status !== 'suspected' || p.name || (p.signs ?? []).some(x => x.points >= 40)) return false;
    const rooms = new Set(p.sightings.map(x => x.roomId).filter(Boolean));
    if (rooms.size > 2) return false;
    let visits = 0, prev = 0;
    for (const s of p.sightings) { const t = Date.parse(s.at); if (!visits || t - prev > 2 * 3600_000) visits++; prev = t; }
    return visits >= 2;
  }

  private setStatus(p: Person, s: PersonStatus, why: string) {
    if (p.status === s) return;
    if (p.status === 'npc' && p.statusWhy?.startsWith('marked by')) return; // the player's own call stands
    p.status = s; p.statusWhy = why;
    trimSightings(p);
  }

  /** Someone was seen (by description or name). Returns them if they're tracked (new or known). */
  seen(who: string, roomId: string | undefined, how: Sighting['how']): Person | undefined {
    if (this.isSelf(who)) return undefined;
    let p = this.find(who);
    if (!p) {
      if (/^[A-Z][a-z']+$/.test(who.trim())) return undefined; // a bare name we don't know: could be anyone (an NPC)
      const k = descKey(who);
      if (!playerLike(k) || this.isKnownNpc(k)) return undefined;
      p = this.make({ descs: [k] });
    }
    if (p.status === 'npc') return undefined;
    this.sight(p, how, roomId);
    if (this.standsAbout(p)) { p.status = 'npc'; p.statusWhy = 'always in the same place on separate visits, like an NPC'; this.notify(); return undefined; }
    this.notify();
    this.onSeen(p, how);
    return p;
  }

  /** "The cheery … half-elf introduces himself as:" then "Volin the …, male elf." */
  /** An NPC introducing itself: named in the Codex's NPCs instead (true when it was one). */
  npcIntroduced: (desc: string, title: string, roomId?: string) => boolean = () => false;

  introduced(desc: string, titleLine: string, roomId?: string): Person | undefined {
    const title = titleLine.trim().replace(/\.$/, '');
    if (this.npcIntroduced(desc, title, roomId)) return undefined;
    const name = /^([A-Z][\w']+)/.exec(title)?.[1];
    if (!name || NOT_NAMES.has(name) || this.isSelf(name)) return undefined;
    const k = descKey(desc);
    const byDesc = this.all.find(p => p.descs.includes(k));
    const byName = this.all.find(p => p.name?.toLowerCase() === name.toLowerCase());
    let p = byName ?? byDesc;
    if (byName && byDesc && byName !== byDesc) p = this.merge(byDesc.id, byName.id);
    if (!p) {
      // an NPC introducing itself isn't someone to keep a dossier on, unless the description looks like a player's
      if (!playerLike(k) && !this.data.who[name]) return undefined;
      p = this.make({ descs: [k] });
    }
    if (!p.descs.includes(k)) p.descs.push(k);
    p.name = name;
    this.setTitle(p, title, 'introduced');
    // set aside as an NPC only for standing about (a player who likes a bench): introducing themselves with
    // a player's title, or the who list, says otherwise
    const playerTitle = /,\s*[a-z][a-z ]*,\s*(?:male|female) [\w-]+$/.test(title);
    if (p.status === 'npc' && !p.statusWhy?.startsWith('marked by') && (playerTitle || this.data.who[name])) { p.status = 'suspected'; p.statusWhy = undefined; }
    if (this.data.who[name]) this.setStatus(p, 'player', 'in the who list');
    // a player's title ("…, beginner, male elf") counts for a lot, but some NPCs have one too
    // ("Karkadelt the Enchanter, Master of the Arcane, myth, male half-elf")
    else if (/,\s*[a-z][a-z ]*,\s*(?:male|female) [\w-]+$/.test(title)) { this.sign(p, 'player\'s title', 40, title); this.reassess(p); }
    this.sight(p, 'introduced', roomId);
    const wasNamed = p.notes.some(n => n.kind === 'event' && n.text.startsWith('Introduced:'));
    p.notes.push({ at: this.clock(), kind: 'event', text: `Introduced: ${title}.`, roomId, by: 'auto' });
    this.notify();
    if (!wasNamed) this.onNamed(p);
    return p;
  }

  /** The game's reply to examining someone. Recorded when it shows a player-like person (or a known one). */
  examined(target: string, reply: string, roomId?: string, by: 'auto' | 'claude' | 'player' = 'player'): Person | undefined {
    const lines = reply.split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length) return undefined;
    // first line: "He is a weather-beaten rugged male elf." (not introduced), "He is a … male elf,
    // presenting himself as:" + "Volin the …, beginner, male elf." (introduced), or just the title line
    // (someone he knows, by name: "Lunatari is a pale shadowy moonchild wizard, presenting himself as:")
    const pres = /^(?:He|She|It|They|[A-Z][\w']+) (?:is|are) (?:an? )?(.+?), presenting (?:him|her|it|them)sel(?:f|ves) as:$/.exec(lines[0]);
    const d0 = pres ?? /^(?:He|She|It) is (?:an? )?(.+?)\.$/.exec(lines[0]);
    const d = d0 ? [d0[0], stripPosture(d0[1])] as const : null; // ("…female hobbit is sitting on the buddy bench.")
    const titleLine = pres ? lines[1] ?? '' : lines[0];
    // (a wizard's title line has a rank before the name, and may have no gender: "Sensei Lunatari the …, immortal, moonchild.")
    const wiz = pres && /, presenting /.test(lines[0]) ? whoLine(titleLine.replace(/\.$/, '')) : null, wizard = !!wiz && isImmortal(wiz);
    const named = wizard ? ['', wiz!.name] : /^([A-Z][\w']+)\b.*,\s*(?:male|female) [\w-]+\.?$/.exec(titleLine);
    const signs = examSigns(lines.join('\n'));
    const strong = signs.reduce((a, x) => a + x.points, 0) >= LIKELY_AT;
    let p: Person | undefined;
    if (named && !NOT_NAMES.has(named[1])) p = this.find(named[1]);
    if (!p && d && playerLike(d[1])) p = this.find(d[1]) ?? this.seen(d[1], roomId, 'examined');
    if (!p && wizard) p = this.make({ name: wiz!.name, status: 'player', statusWhy: 'a wizard, by their title' });
    // a description a guild has changed from the usual shape, but the examine shows a character
    if (!p && d && /^(?:He|She|It) /.test(lines[0]) && strong && !this.isKnownNpc(descKey(d[1]))) p = this.make({ descs: [descKey(d[1])] });
    if (!p) p = this.find(target); // "exa volin"
    if (!p) return undefined;
    if (p.status === 'npc' && (p.statusWhy?.startsWith('marked by') || !strong)) return undefined;
    if (p.status === 'npc') { p.status = 'suspected'; p.statusWhy = undefined; } // set aside by the same-place rule; the examine says otherwise
    if (named && !p.name && !NOT_NAMES.has(named[1]) && !this.isSelf(named[1])) p.name = named[1];
    if (named && p.name === named[1]) this.setTitle(p, titleLine.replace(/\.$/, ''), 'examined');
    if (d && !p.descs.includes(descKey(d[1])) && (playerLike(d[1]) || strong || wizard)) p.descs.push(descKey(d[1]));
    for (const x of signs) this.sign(p, x.kind, x.points, x.text);
    this.reassess(p);
    const text = lines.join('\n');
    const last = p.looks[p.looks.length - 1];
    this.sight(p, 'examined', roomId);
    // keep a new look only when something changed (they change gear, get hurt…); otherwise just refresh the date
    const body = (t: string) => t.split('\n').filter(l => !/seems to be|is feeling|looks? (?:tired|exhausted|hurt)|is (?:smiling|frowning|grinning)/.test(l)).join('\n');
    if (last && body(last.text) === body(text)) { last.at = this.clock(); last.roomId = roomId ?? last.roomId; }
    else {
      p.looks.push({ at: this.clock(), roomId, text, possessions: possessionsIn(text) });
      if (p.looks.length > 30) p.looks.splice(0, p.looks.length - 30);
    }
    void by;
    this.notify();
    return p;
  }

  /** A tell, either way. Only players send tells, so that settles it. */
  tell(name: string, text: string, incoming: boolean, roomId?: string) {
    if (NOT_NAMES.has(name) || this.isSelf(name)) return;
    let p = this.find(name);
    if (!p) p = this.make({ name, descs: [] });
    if (p.status === 'npc' && !p.statusWhy?.startsWith('marked by')) p.status = 'player';
    this.setStatus(p, 'player', incoming ? 'sent you a tell' : 'you sent them a tell');
    this.sight(p, 'talked', roomId);
    p.notes.push({ at: this.clock(), kind: 'interaction', text: incoming ? `${name} told you: ${text}` : `You told ${name}: ${text}`, roomId, by: 'auto' });
    this.notify();
  }

  /**
   * Their title line, seen again: kept, newest wins. A changed one (a new guild, a level gained, a guild
   * left) goes on their file as an event, and guilds read from the old one are due another reading.
   */
  setTitle(p: Person, title: string, from: NonNullable<Person['titleFrom']>) {
    const t = title.trim().replace(/\.$/, '');
    if (!t) return;
    // ("Helix*", linkdead, is no other title than "Helix")
    const was = p.title && p.name ? p.title.replace(new RegExp(`\\b${p.name}[*+]+`), p.name) : p.title;
    p.title = t; p.titleAt = this.clock(); p.titleFrom = from;
    if (p.name && p.status === 'player') this.onTitle(p);
    if (was && was !== t) p.notes.push({ at: this.clock(), kind: 'event', text: `Title changed: was "${was}", now "${t}".`, by: 'auto' });
  }

  /** A known player's line in the who list ("Proctor Cotillion the Rope, male human"): their whole title. */
  whoTitle(name: string, line: string) {
    const p = this.find(name);
    if (!p || this.isSelf(name)) return;
    // ("Santetra+": the + or * after a name in the list marks something about them, not part of the title)
    this.setTitle(p, line.replace(new RegExp(`\\b${name}[*+]+`), name), 'who');
    this.notify();
  }

  /**
   * Those of the who list he knows, by name and whole title: each a player for certain, so one who has no file yet gets
   * one. Returns them.
   */
  whoKnows(list: { name: string; title: string }[]): Person[] {
    const out: Person[] = [];
    for (const { name, title } of list) {
      // (your own line: your entry's title comes from Character, which reads the same line)
      if (this.isSelf(name)) { const me = this.me; if (me) { me.lastOnline = this.clock(); out.push(me); } continue; }
      const p = this.find(name) ?? this.make({ name, descs: [] });
      p.lastOnline = this.data.who[name] = this.clock();
      this.setStatus(p, 'player', 'in the who list');
      this.setTitle(p, title, 'who');
      out.push(p);
    }
    if (out.length) this.notify();
    return out;
  }

  /** The names `who` listed: players for certain. */
  whoListed(names: string[]) {
    const t = this.clock();
    let changed = false;
    for (const n of names) {
      if (this.isSelf(n)) continue;
      this.data.who[n] = t;
      const p = this.find(n);
      if (p) { p.lastOnline = t; this.setStatus(p, 'player', 'in the who list'); changed = true; }
    }
    if (names.length) changed = true;
    if (changed) this.notify();
  }

  /** Someone tracked said something in the room. */
  said(who: string, line: string, roomId?: string) {
    const p = this.find(who);
    if (!p || p.status === 'npc') return;
    const sp = SPEECH_RE.exec(line.trim());
    const words = (sp?.[4] ?? line).trim();
    const said = (h: { text: string }) => (SPEECH_RE.exec(h.text)?.[4] ?? h.text).trim();
    const before = (p.heard ?? []).filter(h => said(h) === words).length;
    (p.heard ??= []).push({ at: this.clock(), roomId, text: line });
    if (p.heard.length > 150) p.heard.splice(0, p.heard.length - 150);
    // the same words again: an NPC's patter ("Welcome to Genesis ShipLines!…")
    if (before >= 1 && words.length >= 12) this.sign(p, 'repeats itself', -45, words);
    else if (!before && words.length <= 100) {
      const me = this.self();
      if (me && new RegExp(`\\b${me}\\b`, 'i').test(words)) this.sign(p, 'used your name', 15, line);
      else if (sp && /\bto you\b/.test(sp[3])) this.sign(p, 'spoke to you', 10, line);
      if (Date.parse(this.clock()) - this.lastSelfSpoke <= 20_000 && !this.answered.has(p.id)) {
        this.answered.add(p.id); // one answer per thing you said
        this.sign(p, 'answered you', 10, line, 2);
        // and answered the way a person types, not the way a builder writes: "hi there", "sure", "lol", ":)"
        // (only in conversation: an NPC reciting verse has unpunctuated lines too)
        if (/^[a-z]|[A-Za-z0-9]$|[:;]-?[()DPp]/.test(words) || /\b(?:lol|brb|afk|ty|thx|np|omg|btw|yep|nope|hehe?|haha)\b/i.test(words))
          this.sign(p, 'talks like a person', 15, line, 2);
      }
    }
    this.reassess(p);
    this.sight(p, 'talked', roomId);
    this.notify();
  }

  /** Known players named in something read (a board note, a book, a sign): a note on each. Returns who. */
  mentionsIn(text: string, source: string, roomId?: string): Person[] {
    const hit: Person[] = [];
    // what people say or do while you read isn't part of what you're reading
    text = text.split('\n').filter(l => !SPEECH_RE.test(l.trim()) && !/^(?:The |An? )?[\w' -]+ (?:arrives|leaves|enters|appears)\b/.test(l.trim())).join('\n');
    for (const p of this.all) {
      if (!p.name || p.status === 'npc' || p.name.length < 3) continue;
      const re = new RegExp(`\\b${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
      const m = re.exec(text);
      if (!m) continue;
      const flat = text.replace(/\s+/g, ' ');
      const i = flat.search(re);
      const snippet = (i > 80 ? '…' : '') + flat.slice(Math.max(0, i - 80), i + 220).trim() + (i + 220 < flat.length ? '…' : '');
      // the same line from the same place is the same mention (a board read twice)
      const line = text.split('\n').find(l => re.test(l))?.trim() ?? snippet;
      if (p.notes.some(n => n.kind === 'document' && n.source === source && n.text.replace(/\s+/g, ' ').includes(line.replace(/\s+/g, ' ')))) continue;
      p.notes.push({ at: this.clock(), kind: 'document', text: snippet, source, roomId, by: 'auto' });
      hit.push(p);
    }
    if (hit.length) this.notify();
    return hit;
  }

  /** A note added by Claude or the player (a significant interaction, something learnt about them). */
  note(who: string, text: string, kind: NoteKind, by: 'claude' | 'player', source?: string, roomId?: string): Person {
    const t = text.trim();
    if (!t) throw new Error('The note is empty.');
    let p = this.find(who);
    if (!p) {
      const name = /^[A-Z][a-z']+$/.test(who.trim()) ? who.trim() : undefined;
      p = this.make(name ? { name, descs: [] } : { descs: [descKey(who)] });
    }
    p.notes.push({ at: this.clock(), kind, text: t, source, roomId, by });
    p.lastSeen = p.lastSeen > p.notes[p.notes.length - 1].at ? p.lastSeen : p.notes[p.notes.length - 1].at;
    this.notify();
    return p;
  }

  /** Correct someone: their name, or player / not a player. */
  update(id: string, ch: { name?: string; status?: PersonStatus }, by: 'claude' | 'player'): Person {
    const p = this.find(id);
    if (!p) throw new Error(`No one in the Codex's Players matches "${id}".`);
    if (ch.name !== undefined) {
      const n = ch.name.trim();
      const other = n ? this.all.find(x => x !== p && x.name?.toLowerCase() === n.toLowerCase()) : undefined;
      if (other) return this.merge(p.id, other.id);
      p.name = n || undefined;
    }
    if (ch.status) { p.status = ch.status; p.statusWhy = `marked by ${by === 'player' ? 'you' : 'Claude'}`; }
    this.notify();
    return p;
  }

  /** Their guilds and affiliations (what's given replaces what was there; empty text clears it). */
  setAffiliations(id: string, a: Partial<Omit<Affiliations, 'by' | 'at'>>, by: 'claude' | 'player'): Person {
    const p = this.find(id);
    if (!p) throw new Error(`No one in the Codex's Players matches "${id}".`);
    const cur: Affiliations = { ...(p.affiliations ?? {}), by, at: now() };
    for (const k of ['occupational', 'layman', 'racial', 'craft'] as const) if (a[k] !== undefined) { const v = String(a[k]).trim(); if (v) cur[k] = v; else delete cur[k]; }
    if (a.other !== undefined) { const o = [...new Set(a.other.map(x => String(x).trim()).filter(Boolean))]; if (o.length) cur.other = o; else delete cur.other; }
    p.affiliations = cur;
    this.notify();
    return p;
  }

  /** Two entries are the same person: fold `fromId` into `intoId`. */
  merge(fromId: string, intoId: string): Person {
    const a = this.find(fromId), b = this.find(intoId);
    if (!a || !b) throw new Error('Both people must be in the Codex\'s Players.');
    if (a === b) return b;
    b.descs = [...new Set([...b.descs, ...a.descs])];
    b.name ??= a.name; b.title ??= a.title; b.affiliations ??= a.affiliations; b.face ??= a.face;
    const byAt = <T extends { at: string }>(x: T[], y: T[]) => [...x, ...y].sort((p, q) => p.at.localeCompare(q.at));
    b.looks = byAt(b.looks, a.looks); b.notes = byAt(b.notes, a.notes); b.sightings = byAt(b.sightings, a.sightings);
    b.firstSeen = a.firstSeen < b.firstSeen ? a.firstSeen : b.firstSeen;
    b.lastSeen = a.lastSeen > b.lastSeen ? a.lastSeen : b.lastSeen;
    b.heard = byAt(b.heard ?? [], a.heard ?? []);
    for (const x of a.signs ?? []) if (!(b.signs ??= []).some(y => y.kind === x.kind && y.text === x.text)) b.signs.push(x);
    if (a.status === 'player' && b.status !== 'player') { b.status = 'player'; b.statusWhy = a.statusWhy; }
    else this.reassess(b);
    this.data.people = this.all.filter(p => p !== a);
    this.notify();
    return b;
  }

  /** Their portrait's own features: given once, unlike anyone else's, and kept. */
  faceOf(p: Person, make: (id: string, taken: NonNullable<Person['face']>[]) => NonNullable<Person['face']>): NonNullable<Person['face']> {
    if (!p.face) { p.face = make(p.id, this.all.flatMap(x => (x.face ? [x.face] : []))); this.notify(); }
    return p.face;
  }

  remove(id: string) { const p = this.find(id); if (p) { this.data.people = this.all.filter(x => x !== p); this.notify(); } }

  /** What an older Codex, or an old log, has on someone and this one hasn't: their descriptions, looks and notes put back, in order. */
  restore(name: string, was: Pick<Person, 'descs' | 'looks' | 'notes'>): Person {
    const p = this.find(name) ?? this.make({ name, descs: [] });
    p.descs = [...new Set([...p.descs, ...was.descs])];
    const back = <T extends { at: string; text: string }>(have: T[], old: T[]) => [...have, ...old.filter(x => !have.some(y => y.text === x.text))].sort((a, b) => a.at.localeCompare(b.at));
    p.looks = back(p.looks, was.looks); for (const l of was.looks) for (const x of examSigns(l.text)) this.sign(p, x.kind, x.points, x.text);
    this.reassess(p);
    p.notes = back(p.notes, was.notes);
    const first = [...p.looks, ...p.notes].map(x => x.at).filter(Boolean).sort()[0];
    if (first && first < p.firstSeen) p.firstSeen = first;
    this.notify();
    return p;
  }

  /** Rooms merged or deleted on the map. */
  remapRoom(fromId: string, toId: string | null) {
    let ch = false;
    for (const p of this.all) for (const x of [...p.sightings, ...p.looks, ...p.notes]) if (x.roomId === fromId) { x.roomId = toId ?? undefined; ch = true; }
    if (ch) this.notify();
  }
}

/** The game's reply to a command: examining someone files them; anything read or examined that names a known player is a note on them. */
export function dossierFromCommand(P: Players, cmd: string, reply: string, roomId: string | undefined, by: 'claude' | 'player', place: string) {
  const c = cmd.trim();
  const exa = /^(?:exa|examine|x|look at|l at|look|l)\s+(?!at\b)(.+)$/i.exec(c);
  // (yourself: Players.own keeps that)
  if (exa && (/^(?:me|myself)$/i.test(exa[1]) || exa[1].toLowerCase() === (P.self() ?? P.me?.name)?.toLowerCase())) return;
  if (exa && P.examined(exa[1], reply, roomId, by)) return;
  if (exa || /^(?:read|mread|browse|study)\b/i.test(c)) P.mentionsIn(reply, `"${c}" in ${place}`, roomId);
}

/**
 * Reads the game text for the dossier: introductions (two lines), arrivals and departures, people in
 * a room's contents, tells, and the `who` list. Feed it every line; `inRoomContents` is true for the
 * lines after a room's exits line (what's in the room), until the next prompt.
 */
export class PlayerWatcher {
  private intro: string | null = null;
  private whoGrid = false;
  private whoKnown = false;

  constructor(private players: () => Players, private roomId: () => string | undefined) {}

  line(raw: string, inRoomContents: boolean, isPrompt: boolean) {
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    const P = this.players();
    if (isPrompt) { this.whoGrid = false; this.whoKnown = false; this.intro = null; if (!l) return; }
    if (!l) { if (this.whoGrid) this.whoGrid = false; return; }

    // who: "There are 50 players in the game…", known players' title lines, then a grid of names
    if (/^There (?:are|is) \d+ players? in the game/.test(l)) { this.whoKnown = true; return; }
    if (/^Players in the realms who are not known to you:?$/.test(l)) { this.whoKnown = false; this.whoGrid = true; return; }
    if (this.whoGrid) {
      const names = l.split(/\s+/).map(t => t.replace(/[*+]+$/, '')).filter(t => /^[A-Z][a-z']+$/.test(t));
      if (names.length) P.whoListed(names);
      return;
    }
    if (this.whoKnown) {
      // "Proctor Cotillion the Rope, male human"
      const w = whoLine(l);
      if (w) { P.whoListed([w.name]); P.whoTitle(w.name, l); }
      return;
    }

    if (this.intro !== null) {
      const desc = this.intro; this.intro = null;
      P.introduced(desc, l, this.roomId());
      return;
    }
    let m = /^The (.+?) introduces (?:him|her|it)self as:?$/.exec(l);
    if (m) { this.intro = m[1]; return; }
    m = /^([A-Z][a-z']+) introduces (?:him|her|it)self as:?$/.exec(l);
    if (m) { this.intro = m[1]; return; }

    const sp = SPEECH_RE.exec(l);
    if (sp && !/\btells you$/.test(sp[3])) { P.said(sp[1] ?? sp[2], l, this.roomId()); return; }
    m = /^([A-Z][a-z']+) tells you:\s*(.*)$/.exec(l);
    if (m) { P.tell(m[1], m[2], true, this.roomId()); return; }
    m = /^You tell ([A-Z][a-z']+):\s*(.*)$/.exec(l);
    if (m) { P.tell(m[1], m[2], false, this.roomId()); return; }
    if (/^You [a-z]+(?: to [^:]+)?: /.test(l)) { P.selfSpoke(); return; }

    m = /^(?:An?|The) (.+?) (arrives|leaves|has arrived|enters|appears)\b.*\.$/.exec(l) ?? /^([A-Z][a-z']+) (arrives|leaves|has arrived|enters|appears)\b.*\.$/.exec(l);
    if (m) { P.seen(m[1], this.roomId(), /^leaves/.test(m[2]) ? 'left' : 'arrived'); return; }

    if (inRoomContents) {
      // "A cheery leather-skinned male half-elf and a cold hardened male human." / "Volin."
      for (const part of splitContents(l)) {
        const t = part.trim();
        if (/^(?:an?|the)\s/i.test(t) ? playerLike(t) : /^[A-Z][a-z']+$/.test(t)) P.seen(t, this.roomId(), 'here');
      }
    }
  }
}

export interface PersonSpan { start: number; end: number; id: string }
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Finds identified players (status "player" or "likely") in a line of game text, by name (as written: "Helix") or
 * by any of their descriptions ("long-bearded muscular male elf", any case), so the output can link them
 * to their card. Rebuilt lazily after the dossier changes (`dirty()`).
 */
export class PlayerLinker {
  private names: RegExp | null = null;
  private descs: RegExp | null = null;
  private byName = new Map<string, string>();
  private byDesc = new Map<string, string>();
  private stale = true;
  constructor(private players: () => Players | undefined) {}
  dirty() { this.stale = true; }

  private build() {
    this.stale = false;
    this.byName.clear(); this.byDesc.clear();
    for (const p of this.players()?.all ?? []) {
      if (p.status !== 'player' && p.status !== 'likely') continue;
      if (p.name) this.byName.set(p.name.toLowerCase(), p.id);
      for (const d of p.descs) if (d.split(' ').length >= 2) this.byDesc.set(d.toLowerCase(), p.id);
    }
    const alt = (xs: Iterable<string>) => [...xs].sort((a, b) => b.length - a.length).map(esc).join('|');
    // Names are capitalised in the game's text; matching them that way keeps "Dar" out of "dark".
    this.names = this.byName.size ? new RegExp(`\\b(${alt([...this.byName.keys()].map(n => n[0].toUpperCase() + n.slice(1)))})\\b`, 'g') : null;
    this.descs = this.byDesc.size ? new RegExp(`\\b(${alt(this.byDesc.keys())})\\b`, 'gi') : null;
  }

  find(text: string): PersonSpan[] {
    if (this.stale) this.build();
    const out: PersonSpan[] = [];
    for (const [re, map] of [[this.descs, this.byDesc], [this.names, this.byName]] as const) {
      if (!re) continue;
      re.lastIndex = 0;
      for (let m; (m = re.exec(text)); ) {
        const s = { start: m.index, end: m.index + m[0].length, id: map.get(m[0].toLowerCase())! };
        if (s.id && !out.some(o => s.start < o.end && o.start < s.end)) out.push(s);
      }
    }
    return out.sort((a, b) => a.start - b.start);
  }
}
