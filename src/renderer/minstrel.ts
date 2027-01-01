/**
 * The August Order of Minstrels, Scar's layman guild. Guild code, not in the mudlib, so all of this is read from what the
 * game says, as seen in Scar's log of the day he joined (2026-12-30-22-32-05.log):
 *   - "read songbook": "<<Mundane Songs>>", "<<Ballads>>" (three numbered columns), "<<Songs of Power>>". His was empty but
 *     for the ballads, which write themselves in. How a Song of Power is listed hasn't been seen: numbered like the
 *     ballads, or a line each, are both read.
 *   - "help minstrels commands": perform / sing / play <song>, songs, songeffects, songnotes [song], offer to perform,
 *     tune / fix [instrument] (with a tuning fork), top [mundane / ballad] chart, teach, set.
 *   - "exa me": "Your human voice is a natural tenor.", "Your Minstrel's dulcimer is alive with music and dedicated to
 *     Calliope.", "You are an unsung performer of the realms."
 *   - the practice cubicle: "Playing   1 p  5 g  1 s   novice journeyman   superior craftsman", and "You improve your ability
 *     to play instruments of every description and achieve the rank of superior acolyte."
 * What a song does, how long it lasts and what it costs his voice are not known yet: the game's answer to each is kept.
 */
import { skillLevel } from './equipment';

/** "help minstrels reputation", least first. */
export const REPUTATION = ['unsung', 'accepted', 'known', 'noted', 'established', 'liked', 'well-known', 'admired', 'prominent', 'distinguished', 'popular',
  'reputable', 'honored', 'celebrated', 'illustrious', 'eminent', 'acclaimed', 'prestigious', 'famous', 'renowned', 'revered'];
/** "help minstrels titles", least first. */
export const TITLES = ['Minstrel of NO Renown', 'Apprentice Performer', 'Accomplished Performer', 'Apprentice Chorister', 'Chorister', 'Apprentice Psalmist', 'Psalmist',
  'Apprentice Hymner', 'Distinguished Hymner', 'Apprentice Melodist', 'Principal Melodist', 'Apprentice Balladeer', 'Balladeer of Great Prestige',
  'Apprentice Contrapuntist', 'Celebrated Contrapuntist', 'Apprentice Bard', 'Bard of Renown', 'Apprentice Troubadour', 'Troubadour of Glorious Repute',
  'Apprentice Minstrel', 'Most Honored Minstrel of the Commons', 'Most Noble Minstrel of the Lays', 'Most Exalted Minstrel of the Court', 'Minstrel of the Tones',
  'Apprentice Precentor', 'Honored Precentor of the Canticles', 'Apprentice Cantor', 'Eminent Cantor of the Antiphons', 'Apprentice Scholar of Polyphony',
  'Elect Scholar of Polyphony', 'Apprentice Illuminate of Mellifluous Song', 'Illuminate of Mellifluous Song', 'Apprentice Abecedarian of Sonority',
  'Lauded Abecedarian of Sonority', 'Apprentice Docent of Harmony', 'Exalted Docent of Harmony', 'Apprentice Minister of the Concords',
  'Esteemed Minister of the Concords', 'Apprentice Master of the Tones', 'Illustrious Master of the Tones', 'Candidate Doctor of Music', 'Learned Doctor of Music',
  'August Doctor of Music'];
/** "help minstrels emotes". */
export const EMOTES = ['ahh', 'bored', 'clean', 'cross', 'entertain', 'faint', 'face', 'hum', 'mbow', 'mblink', 'mcurtsey', 'mmumble', 'mwhistle', 'scales', 'serenade', 'song', 'throat', 'violin'];

export type MusicSkill = 'playing' | 'singing' | 'read music' | 'instrument repair';
export const MUSIC_SKILLS: MusicSkill[] = ['playing', 'singing', 'read music', 'instrument repair'];
/** The ways to do a song: with voice and instrument, or either alone (for when the other is damaged). */
export type Way = 'perform' | 'sing' | 'play';
export const WAYS: Way[] = ['perform', 'sing', 'play'];

export interface Songbook { at: string; muse?: string; mundane: string[]; ballads: string[]; power: string[] }
export interface MinstrelData {
  book?: Songbook;
  /** From "exa me". */
  instrument?: { name: string; state: string; muse?: string };
  voice?: string;
  reputation?: string;
  /** Each skill's level, the most this guild teaches, and the next level's price as the cubicle lists it. */
  skills?: Partial<Record<MusicSkill, { level: number; max?: number; price?: string }>>;
  /** What "songnotes <song>" said. */
  notes?: Record<string, string>;
  /** What the game answered the last time he did each song, and how often he has. */
  done?: Record<string, { times: number; said: string }>;
  /** How ballads and mundane songs are done, picked in the panel. (A Song of Power's way goes by his state: powerWay.) */
  way?: Way;
  /** What "songs" said of each Song of Power. */
  about?: Record<string, string>;
  /** The game's refusal of a song out of a fight, for want of a foe. */
  foeless?: Record<string, string>;
  /** The player's own word on whether a song is for combat: it goes before anything read. */
  forCombat?: Record<string, boolean>;
}

const clean = (l: string) => l.replace(/^(?:>\s*)+/, '').trimEnd();

/** The songs in a stretch of the book: numbered, in columns read down; or, with no numbers, one a line. */
function songsIn(lines: string[]): string[] {
  const found: [number, string][] = [], plain: string[] = [];
  for (const l of lines) {
    const row = [...l.matchAll(/(?:^|\s{2,})\s*(\d+)\.\s+(\S.*?)(?=\s{2,}\d+\.\s|\s*$)/g)];
    if (row.length) for (const m of row) found.push([Number(m[1]), m[2].trim()]);
    else if (l.trim()) plain.push(l.trim().split(/\s{2,}/)[0]);
  }
  return found.length ? found.sort((a, b) => a[0] - b[0]).map(x => x[1]) : plain;
}

/** The reply to "read songbook" (its pages run together), or null when it isn't one. */
export function parseSongbook(reply: string, at = new Date().toISOString()): Songbook | null {
  if (!/<<Songs of Power>>/i.test(reply)) return null; // (its last part: a reply cut short is no songbook)
  const part: Record<string, string[]> = {};
  let into: string[] | null = null;
  for (const raw of reply.split('\n')) {
    const l = clean(raw), h = /^\s*<<(.+?)>>/.exec(l);
    if (h) { into = part[h[1].toLowerCase()] = []; continue; }
    if (/^Also listed are the great Epics\b/i.test(l)) into = null;
    if (/^-- More --/.test(l.trim()) || /^>>>/.test(l)) continue;
    into?.push(l);
  }
  const muse = /dedicated to the Muse (\w+)/i.exec(reply)?.[1];
  return { at, ...(muse ? { muse } : {}), mundane: songsIn(part['mundane songs'] ?? []), ballads: songsIn(part.ballads ?? []), power: songsIn(part['songs of power'] ?? []) };
}

/** Which of the guild's skills some words mean: its name in the cubicle, in "skills", or in the line for improving it. */
export function musicSkill(words: string): MusicSkill | null {
  const w = words.toLowerCase();
  return /\b(?:tune|repair)\b/.test(w) ? 'instrument repair' : /\bread(?:ing)? music\b/.test(w) ? 'read music' : /\bsing(?:ing)?\b/.test(w) ? 'singing' : /\bplay(?:ing)?\b/.test(w) ? 'playing' : null;
}

/** A game line that tells of him as a minstrel, put on record. True when it was one and changed something. */
export function minstrelLine(raw: string, d: MinstrelData): boolean {
  const l = clean(raw).trim();
  let m: RegExpExecArray | null;
  const skill = (k: MusicSkill, v: { level: number; max?: number; price?: string }) => {
    const was = d.skills?.[k], now = { ...was, ...v };
    if (was && was.level === now.level && was.max === now.max && was.price === now.price) return false;
    (d.skills ??= {})[k] = now;
    return true;
  };
  if ((m = /^Your Minstrel's (.+?) is (.+?)(?:,? and dedicated to (\w+))?\.$/.exec(l))) {
    const now = { name: m[1], state: m[2], muse: m[3] ?? d.instrument?.muse }, was = d.instrument;
    if (was?.name === now.name && was.state === now.state && was.muse === now.muse) return false;
    d.instrument = now; return true;
  }
  if ((m = /^Your (?:\w+ )?voice is (.+?)\.$/.exec(l))) { if (d.voice === m[1]) return false; d.voice = m[1]; return true; }
  if ((m = /^You are an? ([\w-]+) performer of the realms\.$/i.exec(l)) && REPUTATION.includes(m[1].toLowerCase())) { const r = m[1].toLowerCase(); if (d.reputation === r) return false; d.reputation = r; return true; }
  // (a level gained: the price listed was for the level he has now)
  if ((m = /^You improve your ability to (.+?) and achieve the rank of ([a-z ]+?)\.$/.exec(l))) { const k = musicSkill(m[1]), n = skillLevel(m[2]); return !!k && n !== null && skill(k, { level: n, price: undefined }); }
  // (the cubicle's list: the next level, so he's one below it)
  if ((m = /^(Playing|Singing|Read music|Instrument repair)\s{2,}((?:\d+ [pgsc]\s+)+)((?:[a-z]+ )?[a-z]+)\s{2,}((?:[a-z]+ )?[a-z]+)$/.exec(l))) {
    const next = skillLevel(m[3]), max = skillLevel(m[4]);
    return next !== null && max !== null && skill(musicSkill(m[1])!, { level: next - 1, max, price: m[2].trim().replace(/\s+/g, ' ') });
  }
  return false;
}

/** The skills list ("skills"): the guild's skills in it, by whatever name it gives them. */
export function minstrelSkills(reply: string, d: MinstrelData): boolean {
  let any = false;
  for (const m of reply.matchAll(/([A-Z][a-z]+(?:[ /][a-z]+)*):\s+((?:[a-z]+ )?[a-z]+)\*?(?=\s{2,}|\s*$)/gm)) {
    const k = musicSkill(m[1]), n = skillLevel(m[2]);
    if (!k || n === null || d.skills?.[k]?.level === n) continue;
    (d.skills ??= {})[k] = { ...d.skills?.[k], level: n, price: undefined }; any = true;
  }
  return any;
}

/** His title in the guild and its place in the list (from 1), from all his titles. */
export function guildTitle(titles: string | undefined): { title: string; at: number } | null {
  const t = (titles ?? '').toLowerCase();
  // (the longest that fits: "Apprentice Minstrel" isn't "Minstrel…")
  const hit = TITLES.filter(x => new RegExp(`(?:^|\\b(?:the|and) |, )${x.toLowerCase()}(?=$|,| and )`).test(t)).sort((a, b) => b.length - a.length)[0];
  return hit ? { title: hit, at: TITLES.indexOf(hit) + 1 } : null;
}

/** "perform Greetings", "sing The Epic of Kyrsis": the way and the song, or null when it isn't a song of his. */
export function songCommand(cmd: string, book?: Songbook): { way: Way; song: string } | null {
  const m = /^\s*(perform|sing|play)\s+(\S.*?)\s*$/i.exec(cmd);
  if (!m || !book) return null;
  const song = [...book.power, ...book.ballads, ...book.mundane].find(s => s.toLowerCase() === m[2].toLowerCase());
  return song ? { way: m[1].toLowerCase() as Way, song } : null;
}

/** The Song of Power just copied into his book ("You successfully copy Vibrato into your song book."). */
export const copiedSong = (l: string): string | null => /^You successfully copy (.+?) into your song ?book\.$/.exec(clean(l).trim())?.[1] ?? null;

/** His voice as it is when nothing ails it: "a natural tenor" ("help minstrels voices" lists the voices). Any other word for it is damage. */
const VOICE_WELL = /^an? natural (?:basso profundo|basso|baritone|tenor|contralto|alto|mezzo soprano|soprano)$/i;
/** His instrument in good order: "alive with music". */
const INSTRUMENT_WELL = /^alive with music$/i;
/**
 * How a Song of Power is done now. "Which of the three you do shall depend upon the level of damage to your voice and
 * instrument" ("help minstrels songs"): with both well, both; with one hurt, the other alone, which spares it. With both
 * hurt there's nothing to choose between them, and the game says whether he can.
 */
export function powerWay(d: MinstrelData, hasInstrument = true): { way: Way; why: string } {
  const voice = !d.voice || VOICE_WELL.test(d.voice), inst = !d.instrument || INSTRUMENT_WELL.test(d.instrument.state), name = d.instrument?.name ?? 'instrument';
  if (!hasInstrument) return { way: 'sing', why: 'He carries no instrument.' };
  if (voice && inst) return { way: 'perform', why: `His voice and ${name} are both sound.` };
  if (inst) return { way: 'play', why: `His voice is ${d.voice}: his ${name} alone.` };
  if (voice) return { way: 'sing', why: `His ${name} is ${d.instrument!.state}: his voice alone.` };
  return { way: 'perform', why: `His voice is ${d.voice}, and his ${name} is ${d.instrument!.state}.` };
}

const COMBAT = /\b(?:harm(?:ful|s)|enem(?:y|ies)|foes?|opponents?|attack(?:s|er|ers|ing)?|combat|battles?|fight(?:s|ing)?)\b/i;
const NOT_COMBAT = /\b(?:not|never|cannot|can't|outside|out of|after|before)\b[^.]{0,30}\b(?:combat|battle|fight(?:ing)?)\b/i;
const FOELESS = /\b(?:not|aren't) (?:currently )?(?:fighting|in (?:combat|battle|a fight))\b|\b(?:no|without an?) (?:enemy|foe|opponent|target)\b|\b(?:must|need to|have to) be (?:fighting|in (?:combat|battle|a fight))\b|^(?:Perform|Sing|Play) .*\b(?:at|against|on|to) (?:whom|who|what)\b.*\?/im;
/** Whether the game refused a song for want of a foe. */
export const wantsFoe = (reply: string) => FOELESS.test(reply.replace(/^(?:>\s*)+/gm, ''));
/** Whether a Song of Power is for combat, and how that's known; null while nothing has said. */
export function songForCombat(d: MinstrelData, song: string): { combat: boolean; by: 'player' | 'game' } | null {
  const mine = d.forCombat?.[song];
  if (mine !== undefined) return { combat: mine, by: 'player' };
  if (d.foeless?.[song]) return { combat: true, by: 'game' };
  const said = [d.about?.[song], d.notes?.[song]].filter(Boolean).join('\n').replace(/\s+/g, ' ');
  if (NOT_COMBAT.test(said)) return { combat: false, by: 'game' };
  return COMBAT.test(said) ? { combat: true, by: 'game' } : null;
}
/** What "songs" says of each Song of Power he has: the line it's named in. */
export function songsAbout(reply: string, power: string[]): Record<string, string> {
  const out: Record<string, string> = {}, lines = reply.split('\n').map(l => clean(l).trim());
  for (const s of power) {
    const l = lines.find(x => x.toLowerCase().includes(s.toLowerCase()));
    if (l) out[s] = l.replace(/^\|\s*|\s*\|$/g, '').replace(/\s{2,}/g, '  '); // (its scroll's edges off)
  }
  return out;
}

/** A Song of Power begun: "You skillfully attempt Vibrato, and the air stirs with the beauty and power of the music." */
export const songBegun = (l: string): string | null => /^You (?:\w+ )?attempt (.+?), and the air\b/i.exec(clean(l).trim())?.[1].toLowerCase() ?? (/^You begin \w+ing a soothing melody\.$/i.test(clean(l).trim()) ? 'soothe' : null);
/** A song that heals him, by what "songs" says of it ("a sweet and soothing tune of healing"). */
export const isHealing = (d: MinstrelData, song: string): boolean => /\bheal(?:s|ing)?\b/i.test(d.about?.[song] ?? '') || song.toLowerCase() === 'soothe';
/** Soothe taking effect: "The melodious tune rushes over your body, somewhat healing your wounds." (Scar's log, 2026-12-31) */
export const songHealed = (l: string): boolean => /^The melodious tune rushes over your body\b.*\bheal/i.test(clean(l).trim());
/** Its blow landing: "The mean yellow-eyed orc is terribly shaken by a powerful blast of music." */
/** A Song of Power that came to nothing (Scar's fight of 2026-12-31): it's over, and the next may begin. */
export const songFailed = (l: string): boolean => /^You fail in your efforts to perform the Song of Power\b/i.test(clean(l).trim());

export const SONG_LANDS = /\b(?:music|songs?|sounds?|notes?|melody|blast)\b/i;
/** What "songnotes" said of a song, unless that was only that none is in effect. */
export const songNote = (d: MinstrelData, song: string): string => (/^You are not maintaining any active song effects\b/i.test(d.notes?.[song] ?? '') ? '' : d.notes?.[song] ?? '');

/** He joined the Order ("You have joined The August Order of Minstrels!"). */
export const joinedMinstrels = (l: string) => /^You have joined The August Order of Minstrels!$/.test(clean(l).trim());
