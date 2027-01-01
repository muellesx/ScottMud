// The Codex's guilds: an entry for each, and which of them each player is in, read from their title line.
//  - The game writes a mortal's titles in one order, one from each guild: racial, occupational, layman, craft
//    (genesis-mudlib std/living/savevars.c query_title): "the <a>, <b>, <c> and <d>"; a racial guild that gives a family
//    name puts it first, before "the": "of the Noldor of Imladris, the <b>, <c> and <d>". So where a title stands says
//    what kind of guild gave it, even one not known yet.
//  - What the guilds are comes from the Genesis library's own guild books (their shelves are by kind) and, for a few with
//    no book, from the titles of members met.
// Stored (guilds.json): the titles seen, on whom and when; titles placed by hand or by Claude; guilds added; notes. Who is
// in what now is worked out from the players' titles each time.
import type { Library } from './library';
import type { Person } from './players';
import { TITLES as MINSTREL_TITLES } from './minstrel';

export type GuildKind = 'racial' | 'occupational' | 'layman' | 'craft' | 'club';
/** The kinds that show in a title line, in its order. */
export const SLOTS = ['racial', 'occupational', 'layman', 'craft'] as const;
export type Slot = typeof SLOTS[number];
export const KIND_LABEL: Record<GuildKind, string> = { occupational: 'Occupational', layman: 'Layman', racial: 'Racial', craft: 'Craft', club: 'Club' };

export interface Guild {
  id: string;
  name: string;
  /** Usually one; a few take members both as an occupation and as laymen. */
  kinds: GuildKind[];
  /** Its book in the Codex's Books (the end of its id). */
  book?: string;
  /** What its titles all have in them. */
  titles?: RegExp;
  /** What to say of it where there's no book. */
  about?: string;
  /** Every title it gives, lowest first, where the game has listed them. */
  ladder?: string[];
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NO_BOOK = 'Known only by its members\' titles so far.';
type Row = [id: string, name: string, kinds: GuildKind | GuildKind[], book: string | null, titles?: RegExp, more?: Partial<Guild>];
const ROWS: Row[] = [
  // the library's occupational shelves
  ['dragon-order', 'Ancient Order of the Dragon', ['occupational', 'layman'], 'ancient-order-of-the-dragon', /\bOrder of the Dragon\b/],
  ['army-of-darkness', 'Army of Darkness', 'occupational', 'army-of-darkness', /\bArmy of Darkness\b/],
  ['blue-dragonarmy', 'Blue Dragonarmy', 'occupational', 'blue-dragonarmy', /\bof the Blue Dragonarmy\b/],
  ['red-dragonarmy', 'Red Dragonarmy', 'occupational', 'red-dragonarmy', /\bof the Red Dragonarmy\b/],
  ['calian-warriors', 'Calian Warriors', 'occupational', 'calian-warriors', /\bCalian\b/],
  ['gladiators', 'Gladiators of Athas', 'occupational', 'gladiators-of-athas', /\bGladiator\b/],
  ['knights-of-solamnia', 'Knights of Solamnia', 'occupational', 'knights-of-solamnia', /\bKnight\b.*\b(?:Solamnia|Crown|Sword|Rose)\b/],
  ['mercenaries', 'Maligant\'s Mercenaries', 'occupational', 'maligant-s-mercenaries', /\bMercenary Guild\b/],
  ['neidar', 'Warriors of the Neidar Clan', 'occupational', 'warriors-of-the-neidar-clan', /\bNeidar\b|\bHill Dwarves\b/],
  ['shadow-union', 'Union of the Warriors of Shadow', 'occupational', 'shadow-union', /\bUnion of (?:the )?(?:Warriors of )?Shadow\b/],
  ['priests-of-takhisis', 'Priests of Takhisis', 'occupational', 'priests-of-takhisis', /\bPriest(?:ess)? of Takhisis\b/],
  ['morgul-mages', 'Society of Morgul Mages', 'occupational', 'society-of-morgul-mages', /\bMorgul\b/],
  ['spirit-circle', 'Spirit Circle of Psuchae', 'occupational', 'spirit-circle-of-psuchae', /\bPsuchae\b/],
  // (its Aspirants are still the School's: "Students who reach Aspirant are ready for the Test", its library's "borrow join")
  ['high-magic', 'School of High Magic', 'occupational', 'the-school-of-high-magic-general-information', /\bof Sorcery$|\bAspirant of High Sorcery$/],
  ['high-sorcery', 'Wizards of High Sorcery', 'occupational', 'wizards-of-high-sorcery', /\bof High Sorcery$/],
  ['fire-knives', 'Fire Knives', 'occupational', 'fire-knives', /\bFire Kni(?:fe|ves)\b/],
  ['rangers', 'Rangers of the Westlands', 'occupational', 'rangers-of-westlands', /\bRanger of (?:the )?(?:Westlands?|Ithilien|North)\b/],
  ['trapspringer', 'Secret Society of Uncle Trapspringer', 'occupational', 'secret-society', /\bTrapspringer\b/],
  ['elemental-arts', 'Academy of Elemental Arts', 'occupational', null, /\bof the Elemental Arts$/],
  ['angmar', 'Army of Angmar', 'occupational', null, /\bArmy of Angmar\b/],
  // its layman shelves
  ['blademasters', 'Blademasters of Khalakhor', 'layman', 'blademasters-of-khalakhor', /\bBlademaster\b/],
  ['bloodsea-minotaurs', 'Bloodsea Minotaurs', 'layman', 'bloodsea-minotaurs'],
  ['cadets', 'Cadets of Gelan', 'layman', 'cadets-of-gelan', /\bCadet of Gelan$/],
  ['pirates', 'Pirates of the Bloodsea', 'layman', 'pirates-of-the-bloodsea', /\bof the High Seas\b/],
  ['shieldbearers', 'Shieldbearers of Iron Delving', 'layman', 'shieldbearers-of-iron-delving', /\bof Iron Delving\b/],
  ['cavalry', 'Solamnian Cavalry', 'layman', 'solamnian-cavalry', /\bCavalry\b/],
  ['templars', 'Templar Knights of Takhisis', 'layman', 'templar-knights-of-takhisis', /\b(?:Templar|Warrior)\b.*\bTakhisis\b/],
  ['thornlin', 'Thornlin Militia', 'layman', 'thornlin-militia', /\bThornlin Militia\b/],
  ['minstrels', 'August Order of Minstrels', 'layman', 'august-order-of-minstrels', new RegExp(`^(?:${MINSTREL_TITLES.map(esc).join('|')})$`, 'i'), { ladder: MINSTREL_TITLES }],
  ['elemental-worshippers', 'Elemental Worshippers of Calia', 'layman', 'elemental-worshippers', /\b(?:Pyros|Aeria|Diabrecho|Gu)\b/],
  ['heralds', 'Heralds of the Valar', 'layman', 'heralds-of-the-valar', /\bValar\b/],
  ['necromancers', 'Necromancers of Vile Darkness', 'layman', 'necromancers-of-vile-darkness', /\bNecromancer\b|\bVile Darkness\b/],
  ['elven-archers', 'Elven Archers of Qualinesti', ['occupational', 'layman'], 'elven-archers-of-qualinesti', /\bArcher\b.*\bQualinesti\b/],
  ['thieves-cabal', 'Thieves Cabal of Hiddukel', 'layman', 'thieves-cabal', /\bHiddukel\b/],
  ['tricksters', 'Tricksters', 'layman', 'tricksters', /\bTrickster\b/],
  ['cirath', 'Berserkers of Cirath', 'layman', null, /\bBerserker of Cirath$/],
  ['mishakal', 'Followers of Mishakal', 'layman', null, /\bof Mishakal\b/],
  ['drow-gods', 'Disciples of the Drow Gods', 'layman', null, /\bDisciple of (?:Selvetarm|Kiaransalee|Lolth|Vhaeraun|Eilistraee|Ghaunadaur)\b/],
  // its racial shelves
  ['rockfriends', 'Rockfriends of the Blue Mountains', 'racial', 'rockfriends', /\bRockfriend\b/],
  ['eil-galaith', 'Eil-Galaith', 'racial', 'eil-galaith-guild', /\bEil-?Galaith\b/i],
  ['noldor', 'Noldor of Imladris', 'racial', 'noldor-of-imladris', /\bNoldor of Imladris\b/],
  ['orcs', 'Orcs of Middle Earth', 'racial', 'orcs-of-middle-earth'],
  ['wild-elves', 'Wildrunner and Deathstalker Legions', 'racial', 'wildrunner-and-deathstalker', /\b(?:Wildrunner|Deathstalker)\b/],
  ['inventors', 'Inventors', 'racial', 'inventors', /\bTinkerer\b/],
  ['grunts', 'Grunts', 'racial', 'grunts-guild', /\bGrunt\b/],
  ['red-fang', 'Tribe of the Red Fang', 'racial', 'tribe-of-the-red-fang', /\bof the Red Fang\b/],
  ['hobbits', 'Adventuresome Hobbits', 'racial', 'adventuresome-hobbits', /^Brockhouse$/],
  ['kenders', 'Kenders of Krynn', 'racial', 'kenders-of-krynn'],
  ['khalakhor-clans', 'Clans of Khalakhor', 'racial', 'clans-of-khalakhor', /^Mac[A-Z]\w+$/],
  ['dunedain', 'Dunedain', 'racial', 'dunedain', /^of the House of (?:Agarwaen|Amandil|Aranarth|Belecthor|Beor|Borlad|Hador|Haladin?|\w+)\b/],
  ['thanar', 'Holy Order of Thanar', 'racial', 'holy-order-of-thanar', /\bThanar(?:ian)?\b/],
  ['travellers', 'Travellers', 'racial', 'travellers', /\bTraveller\b/],
  ['amazons', 'Amazons of the Silent Forest', 'racial', 'amazons-of-the-silent-forest', /\bAmazon of the Silent Forest$/],
  ['krynn-race', 'Krynn Race Guild', 'racial', 'krynn-race-guild'],
  ['hunterborn', 'Hunterborn Tribe', 'racial', null, /\bHunterborn Tribe\b/],
  ['drow-cities', 'Drow of the Underdark', 'racial', null, /^Denizen of (?:Sshamath|Ched Nasad|Menzoberranzan)$/],
  // its craft shelf
  ['blacksmiths', 'Blacksmiths of the Shire', 'craft', 'blacksmiths-of-the-shire', /\bBlacksmith$/],
  ['gardeners', 'Gardeners of Gont', 'craft', 'gardeners-of-gont', /\bGardener of Gont$/],
  ['mariners', 'Mariners of Genesis', 'craft', 'mariners-of-genesis', /\bSeafarer of Genesis\b|\bMariner\b/],
  // its club shelf
  ['veil', 'Dancers of the Veil', 'club', 'dancers-of-the-veil'],
  ['gentlemen', 'Gentlemen\'s Club', 'club', 'gentlemen-club'],
  ['ladies', 'Ladies Club', 'club', 'ladies-club'],
  ...(['Old Fogeys', 'Rich Men\'s Club', 'Wise People', 'Storytellers', 'Mummers of Sybarus', 'Actors', 'Nisse Ohtar', 'Beggars of Cabal', 'Equestrians of Bree', 'The Ancients', 'Prestigious Knights\' Club']
    .map((n): Row => [n.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, ''), n, 'club', 'clubs-of-genesis'])),
];
/** The guilds there are to begin with. */
export const KNOWN: Guild[] = ROWS.map(([id, name, kinds, book, titles, more]) => ({ id, name, kinds: Array.isArray(kinds) ? kinds : [kinds], ...(book ? { book } : { about: NO_BOOK }), ...(titles ? { titles } : {}), ...more }));

const LEVEL = /^(?:novice|greenhorne|beginner|apprentice|wanderer|adventurer|adept|great adventurer|veteran|expert|rising hero|hero|titan|heroine|champion|legend|myth)$/i;
/** A mortal's titles, one from each guild, in the game's order; `family`: the first is a racial guild's family name. Null: not a mortal player's title line. */
export function titleParts(name: string, line: string): { titles: string[]; family: boolean } | null {
  const t = line.trim().replace(/\.$/, '').replace(new RegExp(`^${esc(name)}[*+]*`), '').replace(/^,/, ' ');
  const m = /^(.*?)(?:, ([^,]+))?, (?:male|female|neuter) [a-z-]+$/.exec(t);
  if (!line.trim().startsWith(name) || !m) return null;
  let body = m[1].trim();
  if (m[2] && !LEVEL.test(m[2])) return null; // (a Sybarite, a wizard)
  if (!body || LEVEL.test(body.replace(/^the /i, ''))) return { titles: [], family: false };
  const titles: string[] = [];
  let family = false;
  if (!/^the /i.test(body)) {
    if (!/^(?:of |[A-Z])/.test(body)) return null; // ("son of Oin, bartender in the Rockfriend guild": an NPC)
    family = true;
    const i = body.search(/, the /);
    titles.push(i < 0 ? body : body.slice(0, i));
    body = i < 0 ? '' : body.slice(i + 2);
  }
  // (a racial guild's own can begin with "the" as well: "the Savage Warrior of Barad-dur, the Lieutenant of…". A drow
  // god's disciple has a ", the" within one title)
  const own = family ? null : /^the ((?:(?!, | and ).)+), (the .+)$/i.exec(body);
  if (own && !/\bDisciple of\b/.test(own[1])) { titles.push(own[1]); family = true; body = own[2]; }
  if (!body) return { titles, family };
  body = body.replace(/^the /i, '');
  // (the last "and" is the list's; the Mercenaries' own title has one in it. All after it is one title, commas and all)
  const ands = [...body.matchAll(/ and (?!Free Agent of the Mercenary Guild)(?=[A-Z])/g)], last = ands.at(-1);
  if (!last) return { titles: [...titles, body], family };
  // (a comma parts two titles, but not before "the", nor before a wizard student's second half)
  titles.push(...body.slice(0, last.index).split(/, (?!the |Aspirant of High Sorcery)/), body.slice(last.index! + 5));
  return { titles, family };
}

export interface Placed { title: string; guild?: Guild; /** The kinds of guild it can be, by where it stands. */ slots: Slot[] }
export interface Seen { title: string; who: string; first: string; last: string }
export interface GuildsData {
  version: 1;
  seen: Seen[];
  /** Titles placed by hand or by Claude: the whole title, or a phrase its titles share. */
  placed: { title: string; guild: string; by: 'claude' | 'player'; at: string }[];
  added: { id: string; name: string; kinds: GuildKind[]; about?: string }[];
  notes: { guild: string; text: string; by: 'claude' | 'player'; at: string }[];
}

export class Guilds {
  data: GuildsData;
  constructor(raw: unknown, private changed: () => void = () => {}, private clock: () => string = () => new Date().toISOString()) {
    const d = raw as Partial<GuildsData> | null, list = <T>(x: T[] | undefined): T[] => (Array.isArray(x) ? x : []);
    this.data = { version: 1, seen: list(d?.seen), placed: list(d?.placed), added: list(d?.added), notes: list(d?.notes) };
  }
  get all(): Guild[] { return [...KNOWN, ...this.data.added.map(g => ({ about: NO_BOOK, ...g }))]; }
  get(id: string): Guild | undefined { return this.all.find(g => g.id === id); }
  /** By id or name ("the pirates of the Bloodsea"). */
  find(q: string): Guild | undefined {
    const k = (s: string) => s.toLowerCase().replace(/^the /, '').replace(/[^a-z]+/g, ' ').trim(), w = k(q);
    return this.get(q) ?? this.all.find(g => k(g.name) === w);
  }
  /** The guild a title is from. */
  ofTitle(title: string): Guild | undefined {
    const t = title.toLowerCase();
    // (a title placed by hand first, the longest phrase of several)
    const p = this.data.placed.filter(x => t === x.title.toLowerCase() || t.endsWith(` ${x.title.toLowerCase()}`)).sort((a, b) => b.title.length - a.title.length)[0];
    return (p && this.get(p.guild)) || KNOWN.find(g => g.titles?.test(title));
  }
  /** Each of a title line's titles, its guild if known, and what kind it can be by its place. Null when it's no mortal player's. */
  read(name: string, line: string): Placed[] | null {
    const got = titleParts(name, line);
    if (!got || got.titles.length > SLOTS.length) return null;
    const out = got.titles.map((title, i) => {
      const guild = this.ofTitle(title), can = guild ? SLOTS.filter(s => guild.kinds.includes(s)) : [...SLOTS];
      return { title, guild, can: i === 0 && got.family ? ['racial' as Slot] : can.length ? can : [...SLOTS] };
    });
    // every way to put them in the game's order: what each can be in any of them
    const slots: Set<Slot>[] = out.map(() => new Set());
    const go = (i: number, from: number, at: Slot[]) => {
      if (i === out.length) { at.forEach((s, k) => slots[k].add(s)); return; }
      for (let s = from; s < SLOTS.length; s++) if (out[i].can.includes(SLOTS[s])) go(i + 1, s + 1, [...at, SLOTS[s]]);
    };
    go(0, 0, []);
    return out.map((x, i) => ({ title: x.title, ...(x.guild ? { guild: x.guild } : {}), slots: slots[i].size ? SLOTS.filter(s => slots[i].has(s)) : x.can }));
  }
  /** What a player is in, by their title line now: each kind's title and guild; the titles that could be more than one kind; null, nothing to go by. */
  of(p: Pick<Person, 'name' | 'title'>): { by: Partial<Record<Slot, Placed>>; loose: Placed[] } | null {
    const got = p.name && p.title ? this.read(p.name, p.title) : null;
    if (!got) return null;
    const by: Partial<Record<Slot, Placed>> = {}, loose: Placed[] = [];
    for (const x of got) if (x.slots.length === 1) by[x.slots[0]] = x; else loose.push(x);
    return { by, loose };
  }

  /** A player's title line seen: each of its titles kept, with who had it and when. */
  saw(name: string, line: string, at = this.clock()) {
    const got = titleParts(name, line);
    if (!got) return;
    for (const title of got.titles) {
      const s = this.data.seen.find(x => x.title === title && x.who === name);
      if (!s) { this.data.seen.push({ title, who: name, first: at, last: at }); this.changed(); }
      else { if (at < s.first) s.first = at; if (at > s.last) { const old = Date.parse(at) - Date.parse(s.last) > 3600_000; s.last = at; if (old) this.changed(); } }
    }
  }
  /** Titles seen that are this guild's: in its ladder's order, else as they were first seen. */
  titlesOf(g: Guild): Seen[] {
    const at = (t: string) => { const i = (g.ladder ?? []).findIndex(x => x.toLowerCase() === t.toLowerCase()); return i < 0 ? 999 : i; };
    return this.data.seen.filter(s => this.ofTitle(s.title)?.id === g.id).sort((a, b) => at(a.title) - at(b.title) || a.first.localeCompare(b.first));
  }
  /** Titles seen whose guild isn't known. */
  unplaced(): Seen[] { return this.data.seen.filter(s => !this.ofTitle(s.title)); }

  /** Say which guild a title (or the phrase its titles share) is from; a new guild when there's none of that name. */
  place(title: string, guild: string, by: 'claude' | 'player', kind?: GuildKind): Guild {
    const t = title.trim(), name = guild.trim();
    if (!t || !name) throw new Error('Give the title and the guild.');
    const g = this.find(name) ?? this.add(name, kind);
    this.data.placed = this.data.placed.filter(x => x.title.toLowerCase() !== t.toLowerCase());
    this.data.placed.push({ title: t, guild: g.id, by, at: this.clock() });
    this.changed();
    return g;
  }
  add(name: string, kind?: GuildKind, about?: string): Guild {
    const have = this.find(name);
    if (have) return have;
    if (!kind) throw new Error(`There's no guild "${name}" yet: give its kind too (occupational, layman, racial, craft or club).`);
    const g = { id: `g-${name.toLowerCase().replace(/^the /, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`, name: name.trim(), kinds: [kind], ...(about ? { about } : {}) };
    this.data.added.push(g); this.changed();
    return g;
  }
  note(guild: string, text: string, by: 'claude' | 'player') {
    const g = this.find(guild);
    if (!g) throw new Error(`No guild "${guild}" in the Codex.`);
    if (text.trim() && !this.data.notes.some(n => n.guild === g.id && n.text === text.trim())) { this.data.notes.push({ guild: g.id, text: text.trim(), by, at: this.clock() }); this.changed(); }
    return g;
  }
  notesOf(g: Guild) { return this.data.notes.filter(n => n.guild === g.id); }
}

/** What its book says: where it is, and the book's summary without the shelf it stood on. */
export function guildBook(g: Guild, lib: Library | undefined): { id: string; title: string; where?: string; about?: string } | null {
  const b = g.book ? lib?.all.find(x => x.id.endsWith(`/${g.book}`)) : undefined;
  if (!b) return null;
  const where = g.book === 'clubs-of-genesis' ? undefined : /^Location: *(.+?)\.?$/m.exec(b.pages.join('\n'))?.[1];
  let about = b.summary?.replace(/^Genesis Library, [^.]*\.\s*/, '');
  if (g.book === 'clubs-of-genesis') {
    // (one book for many clubs, each under its own heading)
    const text = b.pages.join('\n'), head = new RegExp(`^(?:The )?${esc(g.name.replace(/^The /, '')).replace(/'/g, '\'?')}\\s*\\n-+\\n([^]*?)(?=\\n[^\\n]+\\n-{3,}|$)`, 'mi').exec(text);
    about = head?.[1].replace(/\s+/g, ' ').trim();
  }
  return { id: b.id, title: b.title, ...(where ? { where } : {}), ...(about ? { about } : {}) };
}
