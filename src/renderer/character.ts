// Scar himself, for the Character panel: who he is and what he looks like, from the game's own words.
//  - "exa me": "You are a narrow-eyed thin-faced male human, presenting yourself as: / Scar the Apprentice,
//    male human. / You have scars on your left leg, nose and left hand. / You are very tall and lean for a
//    human. / You look like the image of perfection." (what he's wearing and doing is left out: it changes);
//  - GMCP Char.Status: name, race, gender, level (the mortal title), alignment;
//  - meditating's first line, how far he is to the next title: "You are very far from advancing to wanderer."
//    (genesis-mudlib lib/guild_support.c, the titles and their phrases in sys/state_desc.h).
// The portrait is painted from his looks alone, never his gear, which changes.

export interface CharacterData {
  version: 1;
  name?: string;
  /** How he presents himself: "Scar the Apprentice". */
  title?: string;
  /** How others see him: "narrow-eyed thin-faced". */
  adjectives?: string;
  race?: string;
  gender?: string;
  /** "very tall and lean". */
  build?: string;
  /** "the image of perfection". */
  looks?: string;
  /** "left leg, nose and left hand". */
  scars?: string;
  /** The mortal title (GMCP level), and the alignment's word. */
  level?: string;
  alignment?: string;
  /** Meditation's word on the next title: "very far from" wanderer. */
  toNext?: { phrase: string; next: string; at: string };
  /** When he last looked at himself. */
  seenAt?: string;
}

/** The mortal titles, lowest first (sys/state_desc.h SD_AV_TITLES). */
export const TITLES = ['novice', 'greenhorne', 'beginner', 'apprentice', 'wanderer', 'adventurer', 'adept', 'great adventurer', 'veteran', 'expert', 'rising hero', 'hero', 'titan', 'champion', 'legend', 'myth'];
/** The stat average from which each title is held (SD_AV_LEVELS); below the first, a novice still. */
export const TITLE_LEVELS = [7, 15, 24, 33, 43, 53, 64, 75, 87, 99, 112, 125, 140, 155, 170, 190];
/** The mortal title a stat average carries (lib/guild_support.c: the highest level it has reached). */
export function titleFor(avg: number): string {
  let i = TITLE_LEVELS.length;
  while (--i > 0 && avg < TITLE_LEVELS[i]);
  return TITLES[i];
}
/** Meditation's ten steps toward the next title (SD_AV_ADVANCE_DESCS). */
export const TITLE_STEPS = ['just beginning on the path to', 'very far from', 'a long distance from', 'a fair distance from', 'just under halfway to', 'just over halfway to', 'getting closer to', 'fairly close to', 'very close to', 'on the verge of'];

const SELF = /^You are (?:an? )?(.+?) (male|female|neuter) ([a-z-]+), presenting yourself as:$/i;
const TO_NEXT = new RegExp(`^You are (${TITLE_STEPS.join('|')}) (?:advancing|developing|progressing|being promoted|rising) to (${TITLES.join('|')})\\.$`, 'i');

export class Character {
  data: CharacterData;
  /** Lines left in an "exa me" being read. */
  private reading = 0;
  constructor(raw: unknown, private changed: () => void = () => {}, private clock: () => string = () => new Date().toISOString()) {
    const d = raw as Partial<CharacterData> | null;
    this.data = { ...(d ?? {}), version: 1 };
  }

  /** GMCP Char.Status. */
  status(s: unknown) {
    if (!s || typeof s !== 'object') return;
    const o = s as Record<string, unknown>;
    let any = false;
    for (const k of ['name', 'race', 'gender', 'level', 'alignment'] as const) {
      const v = o[k];
      if (typeof v === 'string' && v && this.data[k] !== v) {
        this.data[k] = v;
        any = true;
        if (k === 'level' && this.data.toNext && TITLES.indexOf(v.toLowerCase()) >= TITLES.indexOf(this.data.toNext.next)) delete this.data.toNext; // (got there)
      }
    }
    if (any) this.changed();
  }

  /** A line of game text. True when it was about him. */
  line(raw: string): boolean {
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    let m = SELF.exec(l);
    if (m) {
      this.data.adjectives = m[1]; this.data.gender = m[2].toLowerCase(); this.data.race = m[3].toLowerCase();
      delete this.data.scars; // (said again below, if he has any)
      this.data.seenAt = this.clock();
      this.reading = 10;
      this.changed();
      return true;
    }
    // the who list: "Scar the Apprentice Pupil of the Elemental Arts, male human" (his own line)
    if (this.data.name && (m = new RegExp(`^(${this.data.name} the .+?), (?:male|female|neuter) [a-z-]+\\.?$`, 'i').exec(l))) {
      if (m[1] !== this.data.title) { this.data.title = m[1]; this.changed(); }
      return true;
    }
    if ((m = TO_NEXT.exec(l))) { this.data.toNext = { phrase: m[1].toLowerCase(), next: m[2].toLowerCase(), at: this.clock() }; this.changed(); return true; }
    if (!this.reading) return false;
    this.reading--;
    if (!l) return false;
    if ((m = /^(.+?), (?:male|female|neuter) [a-z-]+\.$/i.exec(l)) && !/^You\b/.test(l)) { this.data.title = m[1]; this.changed(); return true; }
    if ((m = /^You have scars? on your (.+)\.$/i.exec(l))) { this.data.scars = m[1]; this.changed(); return true; }
    if ((m = /^You are (.+?) for an? [a-z-]+\.$/i.exec(l))) { this.data.build = m[1]; this.changed(); return true; }
    if ((m = /^You look like (.+)\.$/i.exec(l))) { this.data.looks = m[1]; this.changed(); this.reading = 0; return true; }
    return false;
  }

  /**
   * His guild titles: what his presented title says between his name and his mortal level ("Scar the Apprentice Pupil
   * of the Elemental Arts, apprentice": "Apprentice Pupil of the Elemental Arts", the Academy's stature word first).
   * Empty with no guild title.
   */
  guildTitle(): string {
    const d = this.data;
    let t = (d.title ?? '').replace(/,\s*[^,]*$/, m => (/^,\s*(?:male|female|neuter)\b/i.test(m) ? '' : (d.level && m.replace(/^,\s*/, '').toLowerCase() === d.level.toLowerCase() ? '' : m)));
    t = t.replace(new RegExp(`^${d.name ?? '\\S+'}\\s+the\\s+`, 'i'), '');
    // (no guild: just his mortal level, "Scar the apprentice"; a guild title's own first word can be the same word,
    // the Academy's stature "Apprentice Pupil of the Elemental Arts", and stays)
    const lv = d.level ?? '';
    if (lv && t.replace(/[\s,]+$/, '').toLowerCase() === lv.toLowerCase()) t = '';
    return t.replace(/^[\s,]+|[\s,]+$/g, '');
  }

  /** What to paint: his looks only (never what he wears or wields, which changes). */
  portraitPrompt(): string {
    const d = this.data;
    const who = [d.adjectives, d.gender, d.race].filter(Boolean).join(' ') || 'male human';
    return [
      'A painterly fantasy character portrait, head and shoulders, three-quarter view, in natural light against a plain, softly muted background. A square picture, the face centred in it. No text, no lettering, no frame, no other figures.',
      `Who: ${d.name ?? 'Scar'}, a ${who}, an adventurer in the world of Genesis.`,
      d.build ? `Build: ${d.build}.` : '',
      d.looks ? `Looks: ${d.looks}.` : '',
      d.scars ? `Scars: on his ${d.scars} (show the ones that can be seen in a head-and-shoulders portrait).` : '',
      'Clothing: a plain, undyed traveller\'s tunic and nothing else: no armour, no weapons, no jewellery, no insignia, nothing that marks out the gear he happens to carry. A face that is his own and lived in, not idealised into anyone else.',
    ].filter(Boolean).join('\n\n');
  }

  /**
   * What to paint for a portrait in his gear: his looks (the first picture given is his gear-free portrait, for his
   * face), painted head to toe and standing at the left, so what he wears and wields shows clear of the doll on the right, and each thing on him, where, as the game
   * describes it. The same gear gives exactly the same text, so an unchanged request can be recognised and skipped.
   */
  gearedPortraitPrompt(gear: { place: string; name: string; desc?: string }[]): string {
    const d = this.data;
    const who = [d.adjectives, d.gender, d.race].filter(Boolean).join(' ') || 'male human';
    const worn = gear.map(g => `- ${g.place}: ${g.name}${g.desc ? ` (${g.desc})` : ''}`);
    return [
      'A painterly fantasy character portrait of his whole figure, head to toe: standing, his feet on the ground and fully in the picture, three-quarter view, in natural light against a plain, softly muted background. A square picture. He stands in the left half of it, his whole figure within the left 55% of the width; the right side is plain, empty background with nothing in it. No text, no lettering, no frame, no other figures.',
      'The picture given is this same man, painted before: keep his face, hair, skin and build exactly as they are there. Only his clothing and gear change.',
      `Who: ${d.name ?? 'Scar'}, a ${who}, an adventurer in the world of Genesis.`,
      d.build ? `Build: ${d.build}.` : '',
      d.looks ? `Looks: ${d.looks}.` : '',
      d.scars ? `Scars: on his ${d.scars} (show the ones that can be seen).` : '',
      worn.length
        ? `What he wears and wields, and nothing else (show each where it is worn; a weapon in his hand, held naturally):\n${worn.join('\n')}`
        : 'Clothing: a plain, undyed traveller\'s tunic and nothing else: no armour, no weapons.',
      'A face that is his own and lived in, not idealised into anyone else.',
    ].filter(Boolean).join('\n\n');
  }
}
