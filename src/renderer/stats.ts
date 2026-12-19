// Scar's six stats as numbers, near enough for a bar. The game never says a stat's number, but its words pin
// it down (all from the Genesis mudlib, /sys/state_desc.h and /lib/guild_support.c):
//  - each stat's word ("weak", "deft", "skinny"…) is one of 23 steps, each starting at a fixed value
//    (puny 1, feeble 14, flimsy 22, weak 30, well built 39 …): the word alone puts it within a step;
//  - meditating says how far into the step it is, in fifths of the way to the next word: "very far from",
//    "far from", "halfway to", "close to", "very close to" (developing / improving to … the next word).
// The words come by GMCP (Char.Status, at login and on any change) and the stats line; the fifths by
// meditating. A fifth is only good while the word stays the same: a new word, and only the word is known.

export const STAT_KEYS = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'discipline'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export const STAT_SHORT: Record<StatKey, string> = { strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', discipline: 'DIS' };

const EPIC = ['epic', 'immortal', 'supreme', 'extraordinary', 'incredible', 'unbelievable', 'miraculous', 'impossible'];
const ladder = (s: StatKey, words: string[]) => [...words, ...EPIC.map(e => `${e} ${s}`)];
export const LADDERS: Record<StatKey, string[]> = {
  strength: ladder('strength', ['puny', 'feeble', 'flimsy', 'weak', 'well built', 'muscular', 'hefty', 'strong', 'powerful', 'musclebound', 'ironlike', 'forceful', 'crushing', 'mighty', 'titanic']),
  dexterity: ladder('dexterity', ['stiff', 'lumbering', 'clumsy', 'deft', 'flexible', 'nimble', 'lithe', 'supple', 'agile', 'swift', 'quick', 'graceful', 'athletic', 'gymnastic', 'acrobatic']),
  constitution: ladder('constitution', ['sickly', 'fragile', 'frail', 'skinny', 'lean', 'healthy', 'firm', 'hearty', 'hardy', 'hale', 'robust', 'staunch', 'tough', 'sturdy', 'vigorous']),
  intelligence: ladder('intelligence', ['moronic', 'dimwitted', 'simple', 'dense', 'slow', 'limited', 'keen', 'clever', 'quick minded', 'intelligent', 'sharp', 'bright', 'inventive', 'ingenious', 'brilliant']),
  wisdom: ladder('wisdom', ['inane', 'stupid', 'idiotic', 'foolish', 'uneducated', 'literate', 'educated', 'learned', 'scholarly', 'cultivated', 'knowledgeable', 'erudite', 'wise', 'sage', 'enlightened']),
  discipline: ladder('discipline', ['gutless', 'frightened', 'spineless', 'fearful', 'cowardly', 'insecure', 'timid', 'sound', 'bold', 'brave', 'courageous', 'fearless', 'valiant', 'heroic', 'lionhearted']),
};
/** Where each step starts. */
export const LEVELS = [1, 14, 22, 30, 39, 48, 58, 68, 79, 90, 102, 114, 126, 138, 150, 165, 185, 210, 245, 295, 365, 460, 600];
/** Meditation's fifths of the way to the next step. */
export const ADVANCE = ['very far from', 'far from', 'halfway to', 'close to', 'very close to'];
/** The bar runs to where the named (mortal) words end and "epic" begins, further if a stat is past it. */
export const BAR_TOP = 165;

export interface StatReading {
  /** The step (index into the ladder). */
  level: number;
  /** Meditation's fifth of the way to the next step (0–4), good for this step only; when it was said. */
  fifth?: number;
  at?: string;
}
/** What a bar spans: to where epic begins (165), to impossible (600), or just the current step (to the next word). */
export type StatScale = 'epic' | 'impossible' | 'next';
export const SCALES: StatScale[] = ['epic', 'impossible', 'next'];
export interface StatsData { version: 1; stats: Partial<Record<StatKey, StatReading>>; scale?: StatScale }

const norm = (w: string) => w.trim().toLowerCase().replace(/[-\s]+/g, ' ');
export function levelOf(stat: StatKey, word: string): number { return LADDERS[stat].indexOf(norm(word)); }

/** "You are halfway to developing well built." -> the stat, its step (one below the word named) and the fifth. */
const MEDITATE = new RegExp(`^You are (${ADVANCE.join('|')}) (?:advancing to|developing|improving to|progressing to|rising to) (.+?)\\.$`, 'i');
const REACHED = /^You have reached impossible (strength|dexterity|constitution|intelligence|wisdom|discipline)\.$/i;

/** A meditation's readings: each stat's step and fifth, from its progress lines ("You are far from rising to nimble."). */
export function readMeditation(text: string): Partial<Record<StatKey, StatReading>> {
  const out: Partial<Record<StatKey, StatReading>> = {};
  for (const raw of text.split('\n')) {
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    const m = MEDITATE.exec(l);
    if (m) {
      const target = norm(m[2]);
      const stat = STAT_KEYS.find(s => LADDERS[s].indexOf(target) > 0);
      if (stat) out[stat] = { level: LADDERS[stat].indexOf(target) - 1, fifth: ADVANCE.indexOf(m[1].toLowerCase()) };
    } else { const r = REACHED.exec(l); if (r) out[r[1].toLowerCase() as StatKey] = { level: LEVELS.length - 1 }; }
  }
  return out;
}
/** A meditation line, for not taking one read while a herb has a stat raised for now. */
export const isMeditationLine = (l: string) => MEDITATE.test(l.replace(/^(?:>\s*)+/, '').trim());
/**
 * How much a stat moved between two meditations: the lowest and highest the change could be, from the ranges each
 * reading allows. A herb's raise is 1–3 (lib/herb_support.c do_tmp_stat), well under most steps' fifths, so a test
 * often shows no move at all: that says it was too small to show, not that it did nothing.
 */
export function statChange(stat: StatKey, before: StatReading, after: StatReading): { lo: number; hi: number } {
  const a = rangeOf(stat, before), b = rangeOf(stat, after);
  return { lo: b.lo - a.hi, hi: b.hi - a.lo };
}

/** The range a stat lies in: the step's words, and the lowest and highest value it could be. */
export interface StatRange { stat: StatKey; level: number; word: string; next?: string; lo: number; hi: number; fifth?: number; at?: string }

export function rangeOf(stat: StatKey, r: StatReading): StatRange {
  const L = LEVELS, i = Math.max(0, Math.min(r.level, L.length - 1));
  const word = LADDERS[stat][i], next = LADDERS[stat][i + 1];
  if (i >= L.length - 1) return { stat, level: i, word, lo: L[i], hi: L[i] };
  const spread = L[i + 1] - L[i];
  if (r.fifth === undefined) return { stat, level: i, word, next, lo: L[i], hi: L[i + 1] - 1 };
  // the game's fifth is floor(residue * 5 / spread)
  const k = r.fifth;
  return { stat, level: i, word, next, lo: L[i] + Math.ceil(k * spread / 5), hi: L[i] + Math.ceil((k + 1) * spread / 5) - 1, fifth: k, at: r.at };
}

export class Stats {
  data: StatsData;
  constructor(raw: unknown, private changed: () => void = () => {}, private clock: () => string = () => new Date().toISOString()) {
    const d = raw as Partial<StatsData> | null;
    const old = d as { toImpossible?: boolean } | null;
    const scale = SCALES.includes(d?.scale as StatScale) ? d!.scale : old?.toImpossible ? 'impossible' : undefined;
    this.data = { version: 1, stats: d?.stats && typeof d.stats === 'object' ? d.stats : {}, ...(scale ? { scale } : {}) };
  }

  /** A stat's word (GMCP Char.Status, the stats line): a different step drops what meditation said. */
  word(stat: StatKey, w: string): boolean {
    const level = levelOf(stat, w);
    if (level < 0) return false;
    const cur = this.data.stats[stat];
    if (cur?.level === level) return false;
    this.data.stats[stat] = { level };
    this.changed();
    return true;
  }

  /**
   * Scar died: every stat shrank (std/player/death_sec.c), most within the step they were in, where the word doesn't
   * change. What meditation said of how far into each step he was is no longer so: only the words are known.
   */
  died() {
    let any = false;
    for (const k of STAT_KEYS) { const r = this.data.stats[k]; if (r && (r.fifth !== undefined || r.at)) { this.data.stats[k] = { level: r.level }; any = true; } }
    if (any) this.changed();
  }

  /** GMCP Char.Status (the whole set at login, then what changed). */
  status(data: unknown) {
    if (!data || typeof data !== 'object') return;
    for (const s of STAT_KEYS) { const v = (data as Record<string, unknown>)[s]; if (typeof v === 'string') this.word(s, v); }
  }

  /** A line of game text: meditation's progress lines, and "stats" ("You are a weak, deft, … male human."). */
  line(raw: string): boolean {
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    let m = MEDITATE.exec(l);
    if (m) {
      const fifth = ADVANCE.indexOf(m[1].toLowerCase());
      const target = norm(m[2]);
      const stat = STAT_KEYS.find(s => LADDERS[s].indexOf(target) > 0);
      if (!stat) return false; // (the overall line: "… advancing to wanderer")
      this.data.stats[stat] = { level: LADDERS[stat].indexOf(target) - 1, fifth, at: this.clock() };
      this.changed();
      return true;
    }
    if ((m = REACHED.exec(l))) {
      const stat = m[1].toLowerCase() as StatKey;
      this.data.stats[stat] = { level: LEVELS.length - 1, at: this.clock() };
      this.changed();
      return true;
    }
    // "You are a weak, deft, skinny, dense, foolish and fearful scarred ancient male goblin."
    m = /^You are an? (.+)$/.exec(l);
    if (m) {
      const words = m[1].split(/,\s*|\s+and\s+/);
      if (words.length >= 6) {
        const firstSix = words.slice(0, 5).concat(words[5].split(' ').slice(0, LADDERS.discipline.some(w => w.includes(' ') && words[5].startsWith(w)) ? 2 : 1).join(' '));
        if (STAT_KEYS.every((s, i) => levelOf(s, firstSix[i]) >= 0)) { STAT_KEYS.forEach((s, i) => this.word(s, firstSix[i])); return true; }
      }
    }
    return false;
  }

    get scale(): StatScale { return this.data.scale ?? 'epic'; }
  /** The next scale: to epic → to impossible → to the next word → to epic. */
  cycleScale() { this.data.scale = SCALES[(SCALES.indexOf(this.scale) + 1) % SCALES.length]; this.changed(); }

  ranges(): StatRange[] {
    return STAT_KEYS.flatMap(s => { const r = this.data.stats[s]; return r ? [rangeOf(s, r)] : []; });
  }
}
