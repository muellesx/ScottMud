// What Scar's weapons and armour actually do in a fight, from the fight text itself (std/combat/cbase.c):
//  - each of his swings says whether it landed ("…, but he dodges / parries your attack", or "…, but his <armour>
//    protects him": it landed and did nothing) and, when it did, how hard, in fixed bands of the foe's MAXIMUM hit
//    points (cb_did_hit: pdam = 100 × dam / max hp): "lightly bruise" 0-2%, "batter" 3-5%, "pound" 6-9%, "beat"
//    10-19%, "seriously beat" 20-39%, "soundly beat" 40-59%, "hammer" 60-90%, "brutally pummel" over 90% (cutting
//    and stabbing words likewise), and the message names the weapon ("… with your wicked steel morningstar");
//  - each blow at him says where it struck ("… your body with his club"), how hard (the same bands of HIS maximum),
//    or what stopped it ("…, but your crude leather vest protects you").
// Counted per weapon (or armour) and per kind of foe, fight by fight, so a weapon is judged against the same
// foes as another, and later fights count for more (Scar's own stats and skills grow between them).

import { HEALTH_LADDER } from './vitals';

/**
 * What Scar was when a fight began: everything of his that the mudlib's combat rules turn on, so each estimate can
 * allow for it instead of averaging over it (std/combat/cbase.c). All of it is his own state, read from the game's
 * words; a field is left out when it isn't known (a replayed old log: its record says so in `limited`).
 *  - str, dex: his stats' middles. STR scales his blows (F_STR_FACTOR); the DEX difference is a term of every
 *    to-hit, his and the foe's (cb_update_tohit_val);
 *  - skill: his skill with the weapon in hand (F_PENMOD, and its hit class); defence, parry: what a foe's to-hit is
 *    set against (cb_tohit: parry with a weapon in hand, else unarmed combat; plus defence);
 *  - load: how loaded he is, 0 (nothing) to 1 (all he can carry): the difference in encumbrance is a to-hit term
 *    too, both ways, and he farms until he's over taxed;
 *  - fatigue: 0 (rested) to 1 (exhausted). Each round costs fatigue; with none left it costs 1% of his maximum hit
 *    points instead ("You are so tired that every move drains your health.");
 *  - dark: he couldn't see (a dark room, no light): his hit class is scaled by blind combat, his defence too;
 *  - intox: how drunk, by the game's steps (it heals him faster: F_HEAL_FORMULA);
 *  - recovering: he was getting back experience lost to a death (a kill's experience isn't its usual worth).
 */
export interface FightContext {
  str?: number; dex?: number;
  skill?: number; defence?: number; parry?: number;
  load?: number; fatigue?: number;
  dark?: boolean; intox?: number; recovering?: boolean;
  /** The effects on him as it began ("lithodermu": stone skin), effects.ts. */
  effects?: string[];
}
/** His state now, as the app knows it: a FightContext, with the skill looked up for the weapon in hand. */
export type FightNow = Omit<FightContext, 'skill'> & { skill?: (weapon: string) => number | undefined };

/** Fights older than this many days are rolled together by day (CombatLog.rollUp). */
export const ROLL_DAYS = 30;

export interface FightRecord {
  at: string;
  /** Scar's weapon ("wicked steel morningstar"), or the armour piece (for blows taken). */
  gear: string;
  /** The foe's kind: its NPC Codex id, or its description. */
  foe: string;
  /** "out": Scar's swings with the weapon; "in": blows at him where that armour covers; "foe": a foe's weapon's blows at him (gear: its weapon), % of HIS maximum hit points. */
  dir: 'out' | 'in' | 'foe';
  swings: number;
  /** Landed (did damage, or the armour stopped it all). */
  hits: number;
  /** Landed and did nothing: the armour took it all. */
  absorbed: number;
  /** Damage, summed, as % of the target's maximum hit points (each hit at its band's middle). */
  dmg: number;
  /** Seconds from its first blow to its last, plus a round: misses aside, what it did in that time is the measure. */
  secs?: number;
  /** Misses were shown (the game's gagmisses option off): swings counts them, so its hit rate is real. */
  misses?: boolean;
  /** Blows in the weapon's own words (not the standard ones), by learnt message: their damage is learnt apart. */
  custom?: Record<string, number>;
  /** What Scar was when it began (his stats, skills, load, fatigue, light…): what the estimates allow for. */
  ctx?: FightContext;
  /** How many fights it stands for, when more than one (older fights are rolled together: rollUp). */
  n?: number;
  /** What isn't known of it, when something isn't (a fight replayed from an old log): "light not known". Its estimates carry the note. */
  limited?: string;
  /** His blows by where they landed ("body", "head"): how many, their damage (% of its maximum hit points), and how many its armour stopped there. */
  locs?: Record<string, { n: number; dmg: number; stops: number }>;
}
/** A weapon's own hit message, learnt from fights: how often seen, and the damage it seems to do (from the foe's health). */
export interface LearntHit { gear: string; n: number; dmg: number; samples: number; /** One of its messages, as seen ("{foe}" for the foe). */ example?: string }
export interface CombatLogData {
  /** 2: every record carries its fight's context. (Older stores aren't read: they're rebuilt from the session logs.) */
  version: 2;
  fights: FightRecord[];
  /**
   * Weapons' own hit messages: "<weapon>: <its name>" ("basket-hilt falchion: almost sever"), each learnt on its own
   * (older ones, "<weapon>: its own blows", lumped together).
   */
  hits?: Record<string, LearntHit>;
  /**
   * For each weapon, what its own blows took between two readings of the foe's health: how many of each it landed,
   * and what the foe lost that the standard blows didn't account for. Each blow's damage is fitted from these.
   */
  hitSamples?: Record<string, { c: Record<string, number>; rest: number }[]>;
  /** Foes' special moves: what each kind of foe does to Scar outside the standard blows, and how often. */
  specials?: Record<string, Record<string, number>>;
  /** Lines (with {foe}) once read as his spell's blow or what it did: never a foe's special move. */
  spellLines?: string[];
  /**
   * What each special move did to Scar, as the game said it on the next line ("You are lightly hurt.", "You are hit
   * hard.", "You have been poisoned!"): by foe, move, and word, how often. These come from the area's own code (not
   * the mudlib), and Scar's health only ever shows as words (Char.Vitals), so the words are the measure.
   */
  specialHurt?: Record<string, Record<string, Record<string, number>>>;
  /**
   * Scar's own health readings (GMCP char.vitals "health", the 15-step ladder) with what hit him between two of them:
   * the foes' special moves by what they said they did ("<foe>|<move>|<word>"), and what was left once the standard
   * blows (their bands, % of his maximum) and his healing are taken off. Fitted, it says what each word does.
   */
  mySamples?: { c: Record<string, number>; rest: number }[];
  /** What each kind of foe has shown that isn't a move: "didn't dare attack" (it lacks the discipline), and how often. */
  traits?: Record<string, Record<string, number>>;
  /** What each kind of foe wears, from Scar's blows its armour stopped ("…, but his crude leather vest protects him"): by where, the piece, and how often. */
  foeArmour?: Record<string, Record<string, Record<string, number>>>;
  /**
   * Blows that landed on Scar, by where ("body", "left arm") and what he wore there then ("body|heavy steel
   * chainmail"), and how many of them his armour stopped outright: his armour class there, measured.
   */
  myAc?: Record<string, { n: number; stops: number; at: string }>;
}

/** Damage words (both "you beat" and "beats you" forms) and the middle of their band, % of maximum hit points. */
const BANDS: [string[], number][] = [
  [['lightly bruise', 'barely scrape', 'just nick', 'barely wound'], 1],
  [['batter', 'scratch', 'graze', 'slightly wound'], 4],
  [['pound', 'rake', 'jab'], 7.5],
  [['beat', 'cut', 'stab', 'wound'], 14.5],
  [['seriously beat', 'seriously cut', 'seriously stab'], 29.5],
  [['soundly beat', 'cut deeply into', 'stab deeply into', 'seriously wound'], 49.5],
  [['hammer', 'rip into', 'lance through'], 75],
  [['brutally pummel', 'fiercely rive', 'viciously impale', 'critically wound'], 95],
];
/** "lightly bruise" -> "lightly bruises", "cut deeply into" -> "cuts deeply into", "scratch" -> "scratches": the verb, after any adverb. */
const third = (w: string) => { const ws = w.split(' '); const v = /ly$|^just$/.test(ws[0]) && ws.length > 1 ? 1 : 0; ws[v] = /(?:ch|sh|x|ss)$/.test(ws[v]) ? `${ws[v]}es` : `${ws[v]}s`; return ws.join(' '); };
const WORDS: [string, number][] = BANDS.flatMap(([ws, mid]) => ws.flatMap(w => [[w, mid], [third(w), mid]] as [string, number][]))
  .sort((a, b) => b[0].length - a[0].length);
const ALT = WORDS.map(([w]) => w.replace(/ /g, '\\s+')).join('|');
const pct = (w: string) => WORDS.find(([x]) => x === w.toLowerCase().replace(/\s+/g, ' '))?.[1] ?? null;

// his swings
const OUT_HIT = new RegExp(`^You (${ALT}) (.+?)'s? ([\\w ]+?)(?: very seriously)? with your (.+?)\\.$`, 'i');
const OUT_MISS = /^You (?:swing at|thrust at|strike at|[a-z ]+?) (.+?)'s? ([\w ]+?) with your (.+?), but (?:he|she|it) (?:easily |deftly )?(dodges|parries|[a-z]+s away from) your attack\.$/i;
const OUT_OWN_STOP = /^You [a-z]+ at (?:the ([\w ]+?) of )?(.+?)(?:'s? ([\w ]+?))? with your (.+?), but it (?:bounces off|glances off|is deflected by) (?:his|her|its) (.+?)\.$/i;
/** The places a weapon's own words name that aren't the game's hit locations: where they are. */
const OWN_PLACE: Record<string, string> = { chest: 'body', stomach: 'body', torso: 'body' };
const OUT_ABSORB = /^You (?:swing at|thrust at|strike at|[a-z ]+?) (.+?)'s? ([\w ]+?) with your (.+?), but (?:his|her|its) (.+?) protects (?:him|her|it)\.$/i;
// blows at him
const IN_HIT = new RegExp(`^(.+?) (${ALT}) your ([\\w ]+?)(?: very seriously)? with (?:his|her|its) (.+?)\\.$`, 'i');
const IN_MISS = /^(.+?) (?:swings|thrusts|strikes) at your ([\w ]+?) with (?:his|her|its) (.+?), but you (?:easily |deftly )?(?:dodge|parry|[a-z]+ away from) (?:his|her|its) attack\.$/i;
const IN_ABSORB = /^(.+?) (?:swings|thrusts|strikes) at your ([\w ]+?) with (?:his|her|its) (.+?), but your (.+?) protects you\.$/i;

/**
 * Any blow between Scar and a foe, landed or not (a hit, a dodge or parry, armour that stopped it), in the game's own
 * words (std/combat/cbase.c cb_did_hit): which way and who the other one is ("the grey wolf"). Unlike the loose
 * "You … the X's …" these never match a room description or an emote, so one is proof of a fight.
 */
export function blowWho(raw: string): { dir: 'out' | 'in'; who: string } | null {
  const l = raw.replace(/^(?:>\s*)+/, '').trim();
  let m: RegExpExecArray | null;
  if ((m = OUT_HIT.exec(l))) return { dir: 'out', who: m[2] };
  if ((m = OUT_MISS.exec(l)) || (m = OUT_ABSORB.exec(l))) return { dir: 'out', who: m[1] };
  if ((m = OUT_OWN_STOP.exec(l))) return { dir: 'out', who: m[2] };
  if ((m = IN_HIT.exec(l)) || (m = IN_MISS.exec(l)) || (m = IN_ABSORB.exec(l))) return { dir: 'in', who: m[1] };
  return null;
}

/**
 * One landed blow, his or a foe's on him: who it was (as the game names it: "the grey wolf"), which way, and
 * how much it took, as the middle of its band in % of the target's maximum hit points (cb_did_hit's pdam).
 */
export function blowShare(raw: string): { dir: 'out' | 'in'; who: string; pct: number } | null {
  const l = raw.replace(/^(?:>\s*)+/, '').trim();
  // ("wound … very seriously" is the 60-90% band of an attack that isn't a weapon's)
  const very = / very seriously with /i.test(l);
  let m = OUT_HIT.exec(l);
  if (m) { const p = pct(m[1]); return p === null ? null : { dir: 'out', who: m[2], pct: very ? 75 : p }; }
  m = IN_HIT.exec(l);
  if (m) { const p = pct(m[2]); return p === null ? null : { dir: 'in', who: m[1], pct: very ? 75 : p }; }
  return null;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * A weapon's own blow message, by its name: the foe, where it landed and the weapon taken out, what's left says
 * what the blow was ("You almost sever the left thigh of the dark guard with your basket-hilt falchion." is "almost
 * sever"; "You drive your basket-hilt falchion into the body of the dark guard, opening a large wound." is "drive
 * into, opening a large wound").
 */
export function hitPhrase(line: string, foe: string, weapon: string): string {
  const w = weapon.toLowerCase(), noun = w.split(' ').pop()!;
  let t = line.replace(/^(?:>\s*)+/, '').trim().toLowerCase().replace(/[.!]+$/, '');
  t = t.replace(new RegExp(`\\b(?:the |an? )?${esc(foe.toLowerCase().replace(/^(?:the|an?)\s+/, ''))}`, 'g'), '{foe}');
  t = t.replace(new RegExp(`\\b(?:with )?(?:your |the )?(?:${esc(w)}|${esc(noun)})\\b`, 'g'), '{weapon}');
  // where it landed: "the left arm of {foe}", "{foe}'s left thigh", "{foe} on its body"
  t = t.replace(/\b(?:the|his|her|its) (?:[a-z-]+ ){0,2}?[a-z-]+ of \{foe\}/g, '{foe}');
  t = t.replace(/\{foe\}'s?(?: [a-z-]+){1,2}?(?= \{weapon\}| with\b|,|$)/g, '{foe}');
  t = t.replace(/\{foe\} (?:on|in) (?:the|his|her|its) (?:[a-z-]+ )?[a-z-]+(?=,| and\b|$)/g, '{foe}');
  t = t.replace(/^you\s+/, '').replace(/\{weapon\}|\{foe\}/g, ' ').replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim();
  return t.replace(/^,\s*|,$/g, '') || 'hit';
}

/**
 * A miss in a fight, anyone's (std/combat/cbase.c): "…, but he dodges / parries your attack", "…, but you dodge his
 * attack", "…, but she backflips away from your attack", and the same seen between others ("…, but the orc dodges the
 * attack"). Shown only when the game's gagmisses option is off; the client hides them itself and counts them.
 */
export function isMissLine(raw: string): boolean {
  const l = raw.replace(/^(?:>\s*)+/, '').trim();
  return /\bwith (?:your|his|her|its) [^,]+, but (?:he|she|it|you|the [\w' -]+?|[A-Z][a-z]+) (?:easily |deftly )?(?:dodges?|parr(?:y|ies)|[a-z]+s? away from) (?:your|his|her|its|the) attack\.$/.test(l);
}

/**
 * Lines that name the foe and Scar in a fight but aren't its special moves: what it says, its "compare stats" reply,
 * one failing to dare an attack (cmd/live/social.c: F_DARE_ATTACK, "looks at you as if ready to attack, though you
 * see fear in his eyes": it lacks the discipline, a trait), its waking up, and Scar's own blow landing hard on it.
 */
/** What a special move did to him, on the line after it: "You are lightly hurt.", "You are hit with a crushing blow.", "You have been poisoned!". */
const SPECIAL_HURT = /^You (?:are (?:(?:barely|slightly|lightly|somewhat|very|badly|seriously|severely|terribly|gravely|mortally) )?hurt|are hit (?:hard|with a crushing blow|[a-z ]{1,25})|have been (?:poisoned|burned|frozen|stunned|blinded|knocked down|wounded)|are (?:stunned|knocked down|blinded|poisoned))[.!]*$/i;
/** How hard each "hurt" word is, least first (the order the words say; the area's code gives no numbers). */
export const HURT_ORDER = ['barely hurt', 'slightly hurt', 'lightly hurt', 'somewhat hurt', 'hurt', 'hit hard', 'very hurt', 'hit with a crushing blow', 'badly hurt', 'seriously hurt', 'severely hurt', 'terribly hurt', 'gravely hurt', 'mortally hurt'];
const NOT_SPECIAL = new RegExp([
  // anything said ("says to you: I will kill you!", "mumbles: Me pulps you now!", "shoves you away … shouting: Not think so!")
  String.raw`\w: `,
  // its compare stats reply
  String.raw`\b(?:is|are) [\w ]+? (?:than|as) you\.?$`,
  String.raw`as if ready to attack, though you see fear|was at rest until you disturbed it|as your attack was\b|\bwith your\b`,
  // the room's contents in a fight: "A grim male orc is fighting you.", "A muscular ugly male orc and two … are fighting you."
  String.raw`\b(?:is|are) fighting you\.?$`,
  // a look or a sound at him, an emote rather than a blow: "growls menacingly at you", "looks at you suspiciously"
  String.raw`^(?:the |an? )?[\w'{} -]+? (?:growls|snarls|stares|looks|glares|grins|smiles|frowns|leers|sneers|scowls|peers|gazes|winks|nods|hisses|barks|howls|roars|bellows|laughs|cackles|giggles|points|eyes)(?: \w+ly)? at you(?: \w+ly)?[.!]*$`,
  // standing in his way or letting go, not hurting him: "steps in front of you as you head toward the stairs",
  // "dodges into you as you try to flee", "releases his grip on you"
  String.raw`\bas you (?:try|attempt|head|leave|go)\b|\breleases (?:his|her|its|their) grip\b`,
  // something of his sent at the foe, a spell of his: "Energetic sparks fly from your fingers … towards the {foe}"
  String.raw`\byour\b.*\btowards? (?:the )?(?:\{foe\}|[\w' -]+?)\.?$`,
  // its ordinary blow softened by his stoneskin: "The attack from the {foe} strikes you, but the impact seems to be
  // deadened so that it does not hurt you as much as it should have." (2026-12-21)
  String.raw`\bthe impact seems to be deadened\b`,
].join('|'), 'i');
/** A foe that didn't dare attack him (it lacks the discipline: cmd/live/social.c). */
const DARE = /looks at you as if ready to attack, though you see fear/i;

export interface CombatContext {
  /** The foe's kind for a description seen in a fight ("the skinny male kobold"): its Codex id, or its description. */
  foeKey(desc: string): string;
  /** What Scar wields now (a weapon's own hit message names it, or its noun). */
  wielded?(): string[];
  /** Scar's strength now, and his skill with a weapon's type (by the weapon's name), for the fight's record. */
  fight?(): FightNow;
  /** What Scar wears where a blow landed ("body", "head", "left arm"): the armour pieces covering it. */
  armourAt(hitloc: string): string[];
}

export class CombatLog {
  data: CombatLogData;
  /** The fights under way: one record per gear and foe, until the fight goes quiet. */
  private open = new Map<string, FightRecord>();
  /** The special move just seen, waiting for the line that says what it did to him. */
  private lastSpecial: { foe: string; key: string; at: number } | null = null;
  /**
   * Scar's health since his last reading: where it was (a share of his maximum), when, the standard blows' damage
   * since (% of his maximum) and the special moves. A reading waits for the blow line it came with ("pending": the
   * game sends the new word just before the line of the blow that caused it).
   */
  private me: { frac?: number; /** the last word's step top, fall or not */ top?: number; at: number; known: number; c: Record<string, number>; pending?: { frac: number; at: number; regen: number } } = { at: 0, known: 0, c: {} };
  /** When each open record's first and last blow came. */
  private times = new Map<FightRecord, [number, number]>();
  private lastAt = 0;
  /**
   * Bumped at every change: what's worked out from the fights (each foe's armour where blows land, the records by foe
   * and by weapon) is kept until the next one. Without it every estimate rescanned every fight, once per fight it was
   * asked about, which grew with the square of the fights recorded.
   */
  private rev = 0;
  private idx: { rev: number; fights: FightRecord[]; len: number; byFoe: Map<string, FightRecord[]>; byGear: Map<string, FightRecord[]>; ac: Map<string, Record<string, { ac: number; blows: number }>> } | null = null;
  constructor(raw: unknown, private changed: () => void = () => {}, private clock: () => string = () => new Date().toISOString()) {
    { const outer = this.changed; this.changed = () => { this.rev++; outer(); }; }
    // (only a store of this version is read: there is no carrying older ones over)
    const d = (raw as Partial<CombatLogData> | null)?.version === 2 ? raw as Partial<CombatLogData> : null;
    this.data = { version: 2, ...(d?.specialHurt ? { specialHurt: d.specialHurt } : {}), ...(d?.mySamples ? { mySamples: d.mySamples } : {}), ...(d?.spellLines ? { spellLines: d.spellLines } : {}), fights: Array.isArray(d?.fights) ? d!.fights : [], hits: d?.hits ?? {}, ...(d?.hitSamples ? { hitSamples: d.hitSamples } : {}), specials: d?.specials ?? {}, foeArmour: d?.foeArmour ?? {}, traits: d?.traits ?? {}, ...(d?.myAc ? { myAc: d.myAc } : {}) };
    this.rolled = this.rollUp(Date.parse(this.clock()) || Date.now());
    // (lines that were filed as special moves but aren't: out, a failed dare kept as a trait)
    for (const [f, sp] of Object.entries(this.data.specials ?? {})) for (const [k, n] of Object.entries(sp)) if (NOT_SPECIAL.test(k)) { if (DARE.test(k)) { const t = ((this.data.traits ??= {})[f] ??= {}); t['lacks the discipline to attack'] = (t['lacks the discipline to attack'] ?? 0) + n; } delete sp[k]; }
    // (and what such a line was said to have done to him, and its place in his health readings' fit)
    for (const sh of Object.values(this.data.specialHurt ?? {})) for (const k of Object.keys(sh)) if (NOT_SPECIAL.test(k)) delete sh[k];
    // (his spell's lines, filed as a foe's special move before they were known for his)
    this.dropSpellLines();
    for (const smp of this.data.mySamples ?? []) for (const k of Object.keys(smp.c)) { const key = k.split('|')[1]; if (key && NOT_SPECIAL.test(key)) delete smp.c[k]; }
  }
  /** The fight records by foe and by weapon, and what's memoised from them, as of the last change. */
  private view() {
    const f = this.data.fights;
    if (this.idx && this.idx.rev === this.rev && this.idx.fights === f && this.idx.len === f.length) return this.idx;
    const byFoe = new Map<string, FightRecord[]>(), byGear = new Map<string, FightRecord[]>();
    const push = (m: Map<string, FightRecord[]>, k: string, r: FightRecord) => { const l = m.get(k); if (l) l.push(r); else m.set(k, [r]); };
    for (const r of f) { push(byFoe, r.foe, r); push(byGear, r.gear, r); }
    return (this.idx = { rev: this.rev, fights: f, len: f.length, byFoe, byGear, ac: new Map() });
  }
  private ofFoe(foe: string): FightRecord[] { return this.view().byFoe.get(foe) ?? []; }
  private ofGear(gear: string): FightRecord[] { return this.view().byGear.get(gear) ?? []; }
  /** Set while fights are being rebuilt from session logs: what such a record can't know, kept on it (FightRecord.limited). */
  limitedNote?: string;
  /** How many older records were rolled into others as the store was read (the app saves it then). */
  rolled = 0;
  private foes = new Map<string, { seen: number; frac?: number; known: number; custom: string[] }>();
  private foe(desc: string, now: number) { let f = this.foes.get(desc); if (!f) { f = { seen: now, known: 0, custom: [] }; this.foes.set(desc, f); } f.seen = now; return f; }

  /**
   * The foe's health read ("The orcish runt is hurt.": its hit points as a share of its maximum, in the game's 15 even
   * steps): what it lost since the last reading, less what the standard blows in between did, was the weapon's own
   * blows' doing, shared among them. Its death is a reading of nothing left.
   */
  private health(desc: string, frac: number, now: number) {
    const f = this.foe(desc, now);
    if (f.frac !== undefined && frac < f.frac && f.custom.length) {
      const rest = (f.frac - frac) * 100 - f.known;
      if (rest > 0) for (const k of f.custom) { const h = this.data.hits![k]; if (h) { h.dmg += rest / f.custom.length; h.samples++; } }
      // (by weapon: how many of each of its blows, and what they took between them, for fitting each one's damage)
      const byGear = new Map<string, Record<string, number>>();
      for (const k of f.custom) { const g = this.data.hits?.[k]?.gear; if (!g) continue; const c = byGear.get(g) ?? {}; c[k] = (c[k] ?? 0) + 1; byGear.set(g, c); }
      if (byGear.size === 1) for (const [g, c] of byGear) { const s = ((this.data.hitSamples ??= {})[g] ??= []); s.push({ c, rest: Math.max(0, rest) }); if (s.length > 400) s.splice(0, s.length - 400); this.fitted.delete(g); }
    }
    f.frac = frac; f.known = 0; f.custom = [];
  }
  /**
   * A special spell of his just cast (cheiropoto): its blow is the next line within 20 s that sends something at a foe
   * ("…you send the shower of tiny particles towards the kroug", "Energetic sparks fly from your fingers … towards
   * the kroug"), and the line after it, what it did, is part of it. One blow a cast, learnt like his weapon's own
   * blows (the gear is the spell), by its element. Guild code, not mudlib: as Scar's log of 2026-12-20 has it.
   */
  private castPending: { spell: string; at: number; lands?: RegExp; gesture?: 'awaited' | 'made' } | null = null;
  private castLanded: { foe: string; at: number } | null = null;
  /** His spell's blow just landed (the cast is over: the next can go). */
  onSpellLanded?: (spell: string) => void;
  /** @param lands the words its blow must hold (a song's), where any line that does something to a foe won't do */
  specialCast(spell: string | null, now = Date.now(), lands?: RegExp) { this.castPending = spell ? { spell: spell.toLowerCase(), at: now, lands } : null; this.castEl = null; }
  private castEl: string | null = null;
  private dropSpellLines() {
    const own = new Set(this.data.spellLines ?? []);
    if (!own.size) return;
    for (const sp of Object.values(this.data.specials ?? {})) for (const k of Object.keys(sp)) if (own.has(k)) delete sp[k];
    for (const sh of Object.values(this.data.specialHurt ?? {})) for (const k of Object.keys(sh)) if (own.has(k)) delete sh[k];
  }
  private ownLine(key: string) { const a = (this.data.spellLines ??= []); if (!a.includes(key)) { a.push(key); if (a.length > 300) a.shift(); this.dropSpellLines(); } }
  /** The last of his weapon's own blows read (taken by whoever reacts to it: the foe's health bar). */
  lastCustom: { foe: string; key: string } | null = null;
  /** How many health readings a weapon's own blow has been in (its damage is fitted from them). */
  blowSamples(key: string): number { const g = this.data.hits?.[key]?.gear; return g ? (this.data.hitSamples?.[g] ?? []).filter(s => s.c[key]).length : 0; }
  /** A weapon's own blow seen for the first time: its weapon, its name and the message. */
  onNewHit?: (gear: string, phrase: string, example: string) => void;
  private fitted = new Map<string, Map<string, number>>();
  /**
   * Each of a weapon's own blows' damage (% of the foe's maximum hit points), fitted to its samples: least squares on
   * what they took together between health readings, each pulled toward the weapon's average (a standard word in the
   * name, "jab", toward its band) so a blow seen only a few times stays near it.
   */
  private fit(gear: string): Map<string, number> {
    const done = this.fitted.get(gear);
    if (done) return done;
    const S = this.data.hitSamples?.[gear] ?? [];
    const keys = [...new Set(S.flatMap(s => Object.keys(s.c)))];
    const blows = S.reduce((a, s) => a + Object.values(s.c).reduce((x, y) => x + y, 0), 0);
    const mean = blows ? S.reduce((a, s) => a + s.rest, 0) / blows : 0;
    const prior = new Map(keys.map(k => { const ph = k.slice(gear.length + 2); const std = WORDS.find(([w]) => ph === w || ph.startsWith(`${w} `)); return [k, std ? std[1] : mean]; }));
    const d = new Map(prior);
    const LAMBDA = 2;
    for (let it = 0; it < 200; it++) for (const k of keys) {
      let num = LAMBDA * prior.get(k)!, den = LAMBDA;
      for (const s of S) { const ck = s.c[k]; if (!ck) continue; let other = 0; for (const [j, n] of Object.entries(s.c)) if (j !== k) other += n * d.get(j)!; num += ck * (s.rest - other); den += ck * ck; }
      d.set(k, Math.max(0, num / den));
    }
    this.fitted.set(gear, d);
    return d;
  }
  /** What a weapon's own hit message does, as learnt (% of maximum hit points), once it's been measured a few times. */
  learntDamage(key: string): number | null {
    const h = this.data.hits?.[key];
    if (!h) return null;
    const S = this.data.hitSamples?.[h.gear];
    if (S && S.length >= 3 && S.some(s => s.c[key])) return this.fit(h.gear).get(key) ?? null;
    return h.samples >= 3 ? h.dmg / h.samples : null;
  }
  /** A weapon's own blows by name: how often each landed, and what each does (% of max hit points) once learnt. */
  ownBlows(gear: string): { phrase: string; n: number; dmg: number | null; example?: string }[] {
    const g = gear.toLowerCase();
    return Object.entries(this.data.hits ?? {}).filter(([, h]) => h.gear === g).map(([k, h]) => ({ phrase: k.slice(g.length + 2), n: h.n, dmg: this.learntDamage(k), example: h.example })).sort((a, b) => (a.dmg ?? -1) - (b.dmg ?? -1) || b.n - a.n);
  }

  private fightNow?: FightNow;
  /** Rounds this session that cost him hit points for want of fatigue. */
  exhaustedRounds = 0;
  private rec(gear: string, foe: string, dir: 'out' | 'in' | 'foe', now: number): FightRecord {
    const k = `${dir}|${gear}|${foe}`;
    let r = this.open.get(k);
    if (!r) {
      r = { at: this.clock(), gear, foe, dir, swings: 0, hits: 0, absorbed: 0, dmg: 0 };
      if (this.limitedNote) r.limited = this.limitedNote;
      if (this.fightNow) {
        // (his state as the fight begins; his skill with the weapon only for his own swings)
        const { skill, ...rest } = this.fightNow;
        const sk = dir === 'out' ? skill?.(gear) : undefined;
        const c: FightContext = { ...rest, ...(sk !== undefined ? { skill: sk } : {}) };
        for (const k of Object.keys(c) as (keyof FightContext)[]) if (c[k] === undefined) delete c[k];
        if (Object.keys(c).length) r.ctx = c;
      }
      this.open.set(k, r);
    }
    const t = this.times.get(r);
    this.times.set(r, t ? [t[0], now] : [now, now]);
    return r;
  }
  private clean = (s: string) => s.replace(/^(?:the|an?)\s+/i, '').trim().toLowerCase();

  /**
   * Older fights rolled together, so the history can be kept for good without growing a record a fight: those more
   * than ROLL_DAYS old that share a day, a weapon (or armour piece), a foe and a direction, and that Scar fought
   * the same way (the same strength, DEX and skills, load to the nearest quarter, light, recovery; misses shown or
   * not; the same limits), become one record. Every count in a record is a sum, so nothing an estimate reads is
   * lost: only which blow fell in which fight of that day. Nothing is ever dropped. Done once, as the store is read.
   */
  rollUp(now = Date.now()): number {
    const cut = now - ROLL_DAYS * 86400000;
    const sig = (r: FightRecord) => { const c = r.ctx ?? {}; return [r.at.slice(0, 10), r.dir, r.gear, r.foe, c.str, c.dex, c.skill, c.defence, c.parry, c.load === undefined ? '' : Math.round(c.load * 4), c.fatigue === undefined ? '' : Math.round(c.fatigue * 4), c.dark ? 1 : 0, c.recovering ? 1 : 0, c.intox === undefined ? '' : Math.round(c.intox * 4), r.misses ? 1 : 0, r.limited ?? '', (c.effects ?? []).join('+')].join('|'); }; // (fights under an effect, stone skin…, kept apart from the rest)
    const kept: FightRecord[] = [], by = new Map<string, FightRecord>();
    let merged = 0;
    for (const r of this.data.fights) {
      if (!(Date.parse(r.at) < cut)) { kept.push(r); continue; }
      const k = sig(r), a = by.get(k);
      if (!a) { by.set(k, r); kept.push(r); continue; }
      merged++;
      // (what varies within a quarter is averaged, by swings)
      const wa = Math.max(1, a.swings), wr = Math.max(1, r.swings);
      if (a.ctx && r.ctx) for (const f of ['load', 'fatigue', 'intox'] as const) { const x = a.ctx[f], y = r.ctx[f]; if (x !== undefined && y !== undefined) a.ctx[f] = (x * wa + y * wr) / (wa + wr); }
      a.n = (a.n ?? 1) + (r.n ?? 1);
      a.swings += r.swings; a.hits += r.hits; a.absorbed += r.absorbed; a.dmg += r.dmg;
      if (a.secs !== undefined || r.secs !== undefined) a.secs = (a.secs ?? 0) + (r.secs ?? 0);
      if (r.custom) { a.custom ??= {}; for (const [m, c] of Object.entries(r.custom)) a.custom[m] = (a.custom[m] ?? 0) + c; }
      if (r.locs) { a.locs ??= {}; for (const [w, l] of Object.entries(r.locs)) { const t = (a.locs[w] ??= { n: 0, dmg: 0, stops: 0 }); t.n += l.n; t.dmg += l.dmg; t.stops += l.stops; } }
    }
    if (merged) this.data.fights = kept;
    return merged;
  }

  /** Whose blow the last line was, if it landed and did harm: his ('mine': a standard blow or his weapon's own words), or a foe's on him ('theirs': a standard blow, a special move, or what one did to him). For the output's colours. */
  lastKind: 'mine' | 'theirs' | null = null;
  /** The foes seen in the last minute, by description ("wretched black-haired male orc"). */
  liveFoes(now = Date.now()): string[] { return [...this.foes.entries()].filter(([, f]) => now - f.seen < 60_000).map(([d]) => d); }
  /** A line of game text. True when it was a blow in a fight. */
  line(raw: string, ctx: CombatContext, now = Date.now()): boolean {
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    this.lastKind = null;
    // what the special move just seen did to him: the next line or two
    if (this.lastSpecial && now - this.lastSpecial.at < 2000 && SPECIAL_HURT.test(l)) {
      const w = l.replace(/^You (?:are |have been )?/i, '').replace(/[.!]+$/, '').toLowerCase();
      const t = (((this.data.specialHurt ??= {})[this.lastSpecial.foe] ??= {})[this.lastSpecial.key] ??= {}); t[w] = (t[w] ?? 0) + 1;
      // (its share of his health: the word it said, in place of "said nothing")
      const blank = `${this.lastSpecial.foe}|${this.lastSpecial.key}|`;
      if (this.me.c[blank]) { this.me.c[blank]--; if (!this.me.c[blank]) delete this.me.c[blank]; const wk = blank + w; this.me.c[wk] = (this.me.c[wk] ?? 0) + 1; }
      this.lastSpecial = null; this.changed();
      this.closeMine(now);
      this.lastKind = 'theirs';
      return true;
    }
    // out of fatigue: the round took 1% of his maximum hit points instead (std/combat/cbase.c heart_beat:
    // reduce_hit_point(query_max_hp() / 100)): known damage, like a standard blow's
    if (/^You are so tired that every move drains your health\.$/.test(l)) { this.me.known += 1; this.exhaustedRounds++; return false; }
    // a reading still waiting, with no blow line come for it: taken as it is
    if (this.me.pending && now - this.me.pending.at > 1500) this.closeMine(now);
    if (this.open.size && now - this.lastAt > 60_000) this.flush();
    this.fightNow = ctx.fight?.();
    const loc = (r: FightRecord, where: string, dmg: number, stop: boolean) => { const x = ((r.locs ??= {})[where.toLowerCase()] ??= { n: 0, dmg: 0, stops: 0 }); x.n++; x.dmg += dmg; if (stop) x.stops++; };
    let m: RegExpExecArray | null;
    const out = (foe: string, gear: string) => { this.lastAt = now; this.foe(this.clean(foe), now); return this.rec(this.clean(gear), ctx.foeKey(this.clean(foe)), 'out', now); };
    const inn = (foe: string, hitloc: string) => { this.lastAt = now; this.foe(this.clean(foe), now); return ctx.armourAt(hitloc.toLowerCase()).map(a => this.rec(a, ctx.foeKey(this.clean(foe)), 'in', now)); };
    if ((m = OUT_ABSORB.exec(l))) {
      const r = out(m[1], m[3]); r.swings++; r.hits++; r.absorbed++; loc(r, m[2], 0, true);
      // what the foe wears there
      const fk = ctx.foeKey(this.clean(m[1])), piece = m[4].toLowerCase(), where = m[2].toLowerCase();
      const fa = (((this.data.foeArmour ??= {})[fk] ??= {})[where] ??= {}); fa[piece] = (fa[piece] ?? 0) + 1;
      return true;
    }
    if ((m = OUT_MISS.exec(l))) { const r = out(m[1], m[3]); r.swings++; r.misses = true; return true; }
    // a weapon's own words for a blow its foe's armour stopped ("You slash at the orcish warrior's stomach with your
    // basket-hilt falchion, but it glances off his thick iron breastplate."; also "at the body of the …", and with no
    // place named). Not in the mudlib (the weapon's own code): the three endings are as seen in Scar's logs.
    if ((m = OUT_OWN_STOP.exec(l))) {
      const where = OWN_PLACE[(m[1] ?? m[3] ?? 'body').toLowerCase()] ?? (m[1] ?? m[3] ?? 'body').toLowerCase();
      const r = out(m[2], m[4]); r.swings++; r.hits++; r.absorbed++; loc(r, where, 0, true);
      const fk = ctx.foeKey(this.clean(m[2])), piece = m[5].toLowerCase();
      const fa = (((this.data.foeArmour ??= {})[fk] ??= {})[where] ??= {}); fa[piece] = (fa[piece] ?? 0) + 1;
      return true;
    }
    // (the standard blows never say "the left arm of the dark guard": that's a weapon's own message, below)
    if ((m = OUT_HIT.exec(l)) && !/^the (?:[\w-]+ ){0,2}?[\w-]+ of /i.test(m[2])) { const p = pct(m[1]); if (p !== null) { const r = out(m[2], m[4]); r.swings++; r.hits++; r.dmg += p; loc(r, m[3], p, false); this.foe(this.clean(m[2]), now).known += p; this.lastKind = 'mine'; return true; } }
    // the one he attacks is a foe from then on (so a weapon's own blow that comes first is known as his)
    if ((m = /^You attack (.+?)\.$/.exec(l))) { this.foe(this.clean(m[1]), now); this.lastAt = now; return false; }
    // the foe's health, and its death
    if ((m = /^The (.+?) (?:is|seems to be|looks) (.+?)\.$/.exec(l)) && HEALTH_LADDER.includes(m[2].toLowerCase())) { this.health(m[1].toLowerCase(), (HEALTH_LADDER.indexOf(m[2].toLowerCase()) + 0.5) / HEALTH_LADDER.length, now); return false; }
    if ((m = /^The (.+?) died\.$/.exec(l))) { this.health(m[1].toLowerCase(), 0, now); this.foes.delete(m[1].toLowerCase()); return false; }
    // his spell landing (before the foe's special moves). A cast says first what it builds ("You close your eyes and
    // focus on building up the mercurial energy within you.", "Solidly anchored with the element of earth, you draw
    // upon its indomitable strength."): its element. Its blow is the first line after that does something to a foe,
    // not a standard blow nor speech ("The ground beneath the orc rumbles…", "…hail stones that you direct towards the
    // orc."; "You stomp your feet…" names no foe), and the lines just after that name the foe are what it did.
    // Guild code, not mudlib: as Scar's log of 2026-12-20 has it.
    {
      const low = l.toLowerCase();
      const c = this.castPending;
      // (the School's spells: recited, then the gesture, and the beam is the next line. Till the gesture nothing has landed,
      // whatever another orc does meanwhile: "The cold-blooded tall orc scratches itself." was taken for the beam in Scar's
      // fight of 2026-12-31, and the song after it sent too early)
      if (c && /^You close your eyes and begin reciting from memory\b/i.test(l)) c.gesture = 'awaited';
      // (who it points at is a foe, though no blow has been struck yet: one that attacked him first wasn't known, its beam went
      // unseen, and the next song waited 15 s; both his fights with a salt marauder, 2026-12-31)
      const at = /^You point a crooked finger towards (.+?)\.$/i.exec(l);
      if (c && at) { c.gesture = 'made'; this.foe(this.clean(at[1]), now); this.lastAt = now; }
      // (its blow is sure by its words, not only by naming a foe)
      const sure = !!c && now - c.at < 20_000 && (c.gesture === 'made' || (!!c.lands && c.lands.test(l)));
      // (hydrokine's: "…focus your mind on utilizing the element of water.", "…gathering the power of the moisture in the air.")
      const adj = /building up the (\w+) energy|element of (\w+)|power of the (moisture)\b/i.exec(l);
      if (c && adj) { const a = (adj[1] ?? adj[2] ?? adj[3]).toLowerCase(); this.castEl = ({ mercurial: 'water', impregnable: 'earth', volatile: 'air', burning: 'fire', moisture: 'water' } as Record<string, string>)[a] ?? a; return false; }
      // (the foe doing something to him is never his spell: "The dangerous hairy orc slashes you with its claws!")
      const foeActs = [...this.foes.keys()].some(d => new RegExp(`^(?:the |an? )?${d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(l)) && /\b(?:you|your)\b/i.test(l);
      const standard = foeActs || IN_HIT.test(l) || IN_MISS.test(l) || IN_ABSORB.test(l) || /: |\b(?:shouts|says|asks|died|You killed|attacks you|flees|panics|arrives|leaves|tries to get|is fighting)\b/i.test(l) || /^You point a crooked finger towards\b/i.test(l); // (the School's gesture: its beam is the next line)
      const live = () => [...this.foes.keys()].filter(d => now - this.foes.get(d)!.seen < 60_000).find(d => low.includes(d));
      const keyOf = (d: string) => l.replace(new RegExp(d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '{foe}');
      // (what follows the last blow is that one's, but not where the next one's own blow has come within the 3 s)
      if (!sure && this.castLanded && now - this.castLanded.at < 3000 && !standard && low.includes(this.castLanded.foe)) { this.ownLine(keyOf(this.castLanded.foe)); this.lastKind = 'mine'; return true; }
      if (c && now - c.at < 20_000 && !standard && (sure || (!c.lands && !c.gesture))) {
        const foeDesc = live();
        if (foeDesc) {
          this.castPending = null;
          const el = this.castEl ?? 'other'; this.castEl = null;
          const gk = `${c.spell}: ${el}`;
          const key = keyOf(foeDesc);
          const h = ((this.data.hits ??= {})[gk] ??= { gear: c.spell, n: 0, dmg: 0, samples: 0 }); h.n++; h.example = key;
          this.ownLine(key);
          this.lastCustom = { foe: foeDesc, key: gk };
          this.foe(foeDesc, now).custom.push(gk);
          this.lastAt = now;
          this.castLanded = { foe: foeDesc, at: now };
          this.lastKind = 'mine';
          this.changed();
          this.onSpellLanded?.(c.spell);
          return true;
        }
      }
    }
    // in a fight, a line that's no standard blow: a weapon's own hit message (it names the foe and his weapon), or a
    // foe's special move (it names the foe and does something to him)
    if (now - this.lastAt < 8000 && /^Your?\b/.test(l) && !/\b(?:attacks you|died|flees|panics|leaves|arrives|You killed|You attack)\b/i.test(l)) {
      const low = l.toLowerCase();
      const foeDesc = [...this.foes.keys()].filter(d => now - this.foes.get(d)!.seen < 30_000).find(d => low.includes(d));
      if (foeDesc) {
        const key = l.replace(new RegExp(foeDesc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '{foe}');
        const mine = (ctx.wielded?.() ?? []).find(w => low.includes(w.toLowerCase()) || low.includes(w.toLowerCase().split(' ').pop()!));
        if (/^Your?\b/.test(l) && mine) { // ("You … with your blade", "Your blade bites into …")
          // one weapon's own messages vary in their words ("zips"/"whistles", "slashing"/"gashing", where it struck):
          // learnt together, as that weapon's own blows
          // each of its messages by its own name ("almost sever"), learnt apart
          const phrase = hitPhrase(l, foeDesc, mine);
          const gk = `${mine.toLowerCase()}: ${phrase}`;
          const r = out(foeDesc, mine);
          r.swings++; r.hits++; (r.custom ??= {})[gk] = (r.custom[gk] ?? 0) + 1;
          const fresh = !this.data.hits?.[gk];
          const h = ((this.data.hits ??= {})[gk] ??= { gear: mine.toLowerCase(), n: 0, dmg: 0, samples: 0 }); h.n++; h.example = key;
          if (fresh) this.onNewHit?.(mine.toLowerCase(), phrase, key);
          this.lastCustom = { foe: foeDesc, key: gk };
          this.foe(foeDesc, now).custom.push(gk);
          this.lastKind = 'mine';
          return true;
        }
      }
    }
    if (/^You\b/.test(l)) return false;
    const foeWeapon = (foe: string, weapon: string) => this.rec(weapon.toLowerCase(), ctx.foeKey(this.clean(foe)), 'foe', now);
    const mine = (where: string, stop: boolean) => {
      const w = where.toLowerCase().trim();
      const x = ((this.data.myAc ??= {})[CombatLog.myAcKey(w, ctx.armourAt(w))] ??= { n: 0, stops: 0, at: '' });
      x.n++; if (stop) x.stops++; x.at = new Date(now).toISOString();
    };
    if ((m = IN_ABSORB.exec(l))) { mine(m[2], true); for (const r of inn(m[1], m[2])) { r.swings++; r.hits++; r.absorbed++; } const w = foeWeapon(m[1], m[3]); w.swings++; w.hits++; w.absorbed++; return true; }
    if ((m = IN_MISS.exec(l))) { this.lastAt = now; foeWeapon(m[1], m[3]).swings++; return true; } // (a dodge or parry: his skill, not his armour)
    if ((m = IN_HIT.exec(l))) { const p = pct(m[2]); if (p !== null) { this.me.known += p; this.closeMine(now); mine(m[3], false); for (const r of inn(m[1], m[3])) { r.swings++; r.hits++; r.dmg += p; } const w = foeWeapon(m[1], m[4]); w.swings++; w.hits++; w.dmg += p; this.lastKind = 'theirs'; return true; } }
    // a foe's special move: something it does to him that's no standard blow
    if (now - this.lastAt < 8000 && /\byou(?:r)?\b/i.test(l) && !/\b(?:attacks you|died|flees|panics|leaves|arrives)\b/i.test(l)) {
      const low = l.toLowerCase();
      const foeDesc = [...this.foes.keys()].filter(d => now - this.foes.get(d)!.seen < 30_000).find(d => low.includes(d));
      if (foeDesc && DARE.test(l)) { const t = ((this.data.traits ??= {})[ctx.foeKey(foeDesc)] ??= {}); t['lacks the discipline to attack'] = (t['lacks the discipline to attack'] ?? 0) + 1; this.changed(); return true; }
      if (foeDesc && !NOT_SPECIAL.test(l)) {
        const key = l.replace(new RegExp(foeDesc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '{foe}');
        const sp = ((this.data.specials ??= {})[ctx.foeKey(foeDesc)] ??= {}); sp[key] = (sp[key] ?? 0) + 1;
        this.lastSpecial = { foe: ctx.foeKey(foeDesc), key, at: now };
        { const mk = `${ctx.foeKey(foeDesc)}|${key}|`; this.me.c[mk] = (this.me.c[mk] ?? 0) + 1; }
        this.lastAt = now; this.changed();
        this.lastKind = 'theirs';
        return true;
      }
    }
    return false;
  }

  /** The fight is over (the foe died or left, or it went quiet): what was counted is kept. */
  flush() {
    let any = false;
    for (const r of this.open.values()) if (r.swings) {
      const t = this.times.get(r);
      if (t) r.secs = Math.round((t[1] - t[0]) / 1000 + 2); // (+ a round: F_SECONDS_PER_BEAT, about what one takes)
      this.data.fights.push(r); any = true;
    }
    this.open.clear(); this.times.clear();
    if (any) this.changed();
  }

  /**
   * How a weapon (dir "out") or armour piece ("in") has done, against each kind of foe, later fights counting more
   * (half as much after `halfLifeDays`): swings, how often they land, damage per landed blow and per swing (% of the
   * target's maximum hit points), and a margin on damage per swing (one standard error, from the bands' spread).
   */
  record(gear: string, dir: 'out' | 'in' | 'foe', halfLifeDays = 14, now = Date.now()): { foe: string; blows: number; hitRate?: number; perHit: number; absorbed: number; perMinute?: number; margin: number; fights: number; unlearnt: number }[] {
    const g = gear.toLowerCase();
    const by = new Map<string, { swings: number; hits: number; absorbed: number; dmg: number; secs: number; fights: number; sq: number; missSwings: number; missHits: number; unknown: number }>();
    for (const r of this.ofGear(g)) {
      if (r.dir !== dir || r.gear !== g || !r.hits) continue;
      const w = 0.5 ** ((now - Date.parse(r.at)) / 86_400_000 / halfLifeDays);
      const a = by.get(r.foe) ?? { swings: 0, hits: 0, absorbed: 0, dmg: 0, secs: 0, fights: 0, sq: 0, missSwings: 0, missHits: 0, unknown: 0 };
      // a weapon's own blows: at what they've been learnt to do; not learnt yet, left out (and counted)
      let customHits = 0, customDmg = 0, unknown = 0;
      for (const [k, n] of Object.entries(r.custom ?? {})) { const d = this.learntDamage(k); if (d === null) unknown += n; else { customHits += n; customDmg += n * d; } }
      a.unknown += w * unknown;
      a.swings += w * (r.swings - unknown); a.hits += w * (r.hits - unknown); a.absorbed += w * r.absorbed; a.dmg += w * (r.dmg + customDmg); a.fights++;
      void customHits;
      if (r.secs) a.secs += w * r.secs;
      if (r.misses) { a.missSwings += w * r.swings; a.missHits += w * r.hits; }
      a.sq += w * r.hits * (r.dmg / r.hits) ** 2;
      by.set(r.foe, a);
    }
    return [...by].filter(([, a]) => a.hits > 0).map(([foe, a]) => {
      const perHit = a.dmg / a.hits;
      // (the spread from blow to blow: between fights, plus a band's own width)
      const sd = Math.sqrt(Math.max(0, a.sq / a.hits - perHit ** 2) + perHit * perHit * 0.25);
      return {
        foe, blows: Math.round(a.hits), unlearnt: Math.round(a.unknown), perHit, absorbed: a.absorbed / a.hits, margin: sd / Math.sqrt(Math.max(1, a.hits)), fights: a.fights,
        ...(a.missSwings ? { hitRate: a.missHits / a.missSwings } : {}),
        ...(a.secs ? { perMinute: a.dmg / a.secs * 60 } : {}),
      };
    }).sort((x, y) => y.blows - x.blows);
  }

  /**
   * A weapon's damage a blow in hit points, with what isn't the weapon's taken out (std/combat/cbase.c, sys/formulas.h):
   *  - the foe: the words are % of ITS maximum hit points (F_MAX_HP from its CON), and its armour where the blow
   *    landed cut it by (200 - 2 ac) / (200 - ac) (F_NEW_DAMAGE);
   *  - Scar: what his skill with the weapon's type let him use of its penetration (F_PENMOD), and his strength
   *    (F_STR_FACTOR, against STR 100), at the time of each fight.
   * `own`: the weapon's, as a wielder at full skill and STR 100 would deliver it to an unarmoured foe; `now`: as Scar
   * would today. Later fights count more. Null when no fight with it has a foe whose size is known.
   */
  weaponDamage(gear: string, k: {
    foeMaxHp: (foe: string, except?: string) => number | null;
    acAt: (foe: string, where: string) => number | null;
    pen: number | null;
    scar: { str: number; skill: number } | null;
    penMod: (pen: number, skill: number) => number; strFactor: (str: number) => number;
  }, halfLifeDays = 14, now = Date.now()): { own: number; now?: number; margin: number; blows: number } | null {
    const g = gear.toLowerCase();
    let w = 0, sum = 0, sq = 0, blows = 0;
    const share = (pen: number, skill: number, str: number) => { const full = k.penMod(pen, pen); return full > 0 ? (k.penMod(pen, skill) / full) * (k.strFactor(str) / 100) : 1; };
    for (const r of this.ofGear(g)) {
      if (r.dir !== 'out' || r.gear !== g || !r.hits) continue;
      const hp = k.foeMaxHp(r.foe, g);
      if (!hp) continue;
      // his part: at the time (old fights without it: as he is now)
      const str = r.ctx?.str ?? k.scar?.str, skill = r.ctx?.skill ?? k.scar?.skill;
      const mine = k.pen && str !== undefined && skill !== undefined ? share(k.pen, skill, str) : 1;
      // the foe's armour: blow by blow where they landed (the armour it wore there); not known, as bare
      const locs = Object.entries(r.locs ?? {});
      const per: { n: number; hp: number }[] = locs.length
        ? locs.map(([where, x]) => { const ac = k.acAt(r.foe, where) ?? 0; const cut = ac > 0 ? (200 - 2 * ac) / (200 - ac) : 1; return { n: x.n, hp: (x.dmg / 100) * hp / Math.max(0.1, cut) }; })
        : [{ n: r.hits - Object.values(r.custom ?? {}).reduce((s2, c) => s2 + c, 0), hp: (r.dmg / 100) * hp }];
      // the weapon's own blows ("stab into, opening a large wound"): at what each is learnt to do; one not learnt yet
      // says nothing of its damage and is left out (counted as nothing, a falchion that mostly hits that way came
      // out at no damage at all, and its confidence NaN)
      { let cn = 0, cd = 0; for (const [ck, c] of Object.entries(r.custom ?? {})) { const d = this.learntDamage(ck); if (d !== null) { cn += c; cd += c * d; } } if (cn) per.push({ n: cn, hp: (cd / 100) * hp }); }
      const fw = 0.5 ** ((now - Date.parse(r.at)) / 86_400_000 / halfLifeDays);
      for (const x of per) { if (!x.n) continue; const own = x.hp / x.n / Math.max(0.05, mine); w += fw * x.n; sum += fw * x.n * own; sq += fw * x.n * own * own; blows += x.n; }
    }
    if (!w) return null;
    const own = sum / w;
    if (!(own > 0) || !Number.isFinite(own)) return null; // (nothing it did is known: no measure)
    const sd = Math.sqrt(Math.max(0, sq / w - own * own) + own * own * 0.25);
    const nowShare = k.pen && k.scar ? share(k.pen, k.scar.skill, k.scar.str) : undefined;
    return { own, ...(nowShare !== undefined ? { now: own * nowShare } : {}), margin: sd / Math.sqrt(Math.max(1, blows)), blows };
  }

  /**
   * The armour class a kind of foe has where Scar's blows land, from how often its armour stopped them outright
   * (mechanics.ts acFromStops), with how many blows landed there. Only spots where something stopped one (no armour,
   * no "protects" line, and nothing to measure).
   */
  /** Where a blow landed on Scar, with what he wore there: the key his measured armour class is kept under. */
  /** Every blow Scar has landed with this weapon (its own kinds of blow included, learnt or not): how much he's fought with it. */
  hitsWith(gear: string): number {
    const g = gear.toLowerCase();
    let n = 0;
    for (const r of this.ofGear(g)) if (r.dir === 'out') n += r.hits ?? 0;
    return n;
  }
  /** How many blows have landed on Scar where he wore this piece (alone or with others there): its fights. */
  blowsTakenIn(piece: string): number {
    const name = piece.toLowerCase().trim();
    let n = 0;
    for (const [k, x] of Object.entries(this.data.myAc ?? {})) { const worn = k.slice(k.indexOf('|') + 1).split('+'); if (worn.includes(name)) n += x.n; }
    return n;
  }
  static myAcKey(where: string, armour: string[]): string { return `${where.toLowerCase().trim()}|${[...new Set(armour.map(a => a.toLowerCase()))].sort().join('+')}`; }
  /**
   * Scar's armour class where blows land (head, body, left arm…) wearing just this there, from how often it stopped a
   * landed blow outright (mechanics.ts acFromStops: ac = 200 × stopped / landed), with its margin (one standard error).
   */
  myAcAt(where: string, armour: string[]): { ac: number; blows: number; stops: number; margin: number } | null {
    const x = this.data.myAc?.[CombatLog.myAcKey(where, armour)];
    if (!x || !x.n) return null;
    const p = x.stops / x.n;
    return { ac: Math.min(100, 200 * p), blows: x.n, stops: x.stops, margin: Math.min(100, 200 * Math.sqrt(Math.max(p * (1 - p), 1 / (4 * x.n)) / x.n)) };
  }

  foeAcAt(foe: string): Record<string, { ac: number; blows: number }> {
    const v = this.view(), hit = v.ac.get(foe);
    if (hit) return hit;
    const by: Record<string, { n: number; stops: number }> = {};
    for (const r of this.ofFoe(foe)) if (r.dir === 'out') for (const [w, x] of Object.entries(r.locs ?? {})) { const a = (by[w] ??= { n: 0, stops: 0 }); a.n += x.n; a.stops += x.stops; }
    const out: Record<string, { ac: number; blows: number }> = {};
    for (const [w, a] of Object.entries(by)) if (a.stops) out[w] = { ac: Math.min(100, 200 * a.stops / a.n), blows: a.n };
    v.ac.set(foe, out);
    return out;
  }

  /**
   * A kind of foe's maximum hit points, from Scar's blows at it (cbase.c): a blow that gets through does about half
   * the attack's penetration in hit points (mechanics.ts meanBlow: the weapon's pen, his skill with it and his
   * strength at the time, less the foe's armour there), and the game words it as a share of the foe's MAXIMUM, so
   * max = 100 × the hit points his blows did / the shares they took. Weapons whose pen isn't known are left out, and
   * so is `except` (a weapon being judged by the same fights mustn't measure its own yardstick). `margin`: one
   * standard error (a blow's own spread, about 30%, and the doubt in the weapons' pen).
   */
  foeHp(foe: string, k: {
    /** A weapon's pen and its doubt (and, for a bare hand, the skill it's used at), at his strength then. */
    pen: (gear: string, str: number) => { pen: number; sd: number; skill?: number } | null;
    acAt: (foe: string, where: string) => number | null;
    scar: { str: number; skill: (gear: string) => number | undefined } | null;
    attackPen: (pen: number, skill: number, str: number) => number;
    meanBlow: (mPen: number, ac?: number) => number;
    except?: string;
    /** What wear took off a weapon's penetration when it was used (its dullness and corrosion then): 0 when not known. */
    wear?: (gear: string, at: string) => number;
  }): { hp: number; margin: number; blows: number; weapons: number } | null {
    let expHp = 0, pct = 0, blows = 0, penVar = 0;
    const weapons = new Map<string, number>();
    for (const r of this.ofFoe(foe)) {
      if (r.dir !== 'out' || r.foe !== foe || !r.hits || r.gear === k.except) continue;
      const str = r.ctx?.str ?? k.scar?.str;
      if (str === undefined) continue;
      const p = k.pen(r.gear, str);
      if (!p) continue;
      const skill = p.skill ?? r.ctx?.skill ?? k.scar?.skill(r.gear);
      if (skill === undefined) continue;
      const mp = k.attackPen(Math.max(1, p.pen - (k.wear?.(r.gear, r.at) ?? 0)), skill, str); // (as worn as it was then)
      // (his own standard blows, where they landed: those its armour stopped did nothing and are left out)
      const locs = Object.entries(r.locs ?? {});
      const parts = locs.length ? locs.map(([w, x]) => ({ n: x.n - x.stops, dmg: x.dmg, ac: k.acAt(foe, w) ?? 0 })) : [{ n: r.hits - r.absorbed - Object.values(r.custom ?? {}).reduce((s, n) => s + n, 0), dmg: r.dmg, ac: 0 }];
      for (const x of parts) {
        if (x.n <= 0) continue;
        expHp += x.n * k.meanBlow(mp, x.ac); pct += x.dmg; blows += x.n;
        weapons.set(r.gear, (weapons.get(r.gear) ?? 0) + x.n);
        penVar += x.n * (p.sd / p.pen) ** 2;
      }
    }
    if (!blows || pct <= 0 || expHp <= 0) return null;
    const hp = 100 * expHp / pct;
    // (the weapons' doubt shrinks only as more different weapons agree)
    const penCv = Math.sqrt(penVar / blows / Math.max(1, weapons.size));
    const margin = hp * Math.sqrt(0.35 ** 2 / blows + penCv ** 2);
    return { hp, margin, blows, weapons: weapons.size };
  }

  /**
   * A foe filed under another name now (two NPC entries merged, or a description that has its entry since): its
   * fights, the armour it showed and its special moves move to the new name. Returns how many fights moved.
   */
  rekey(from: string, to: string): number {
    if (from === to) return 0;
    let n = 0;
    for (const r of [...this.data.fights, ...this.open.values()]) if (r.foe === from) { r.foe = to; n++; }
    const fa = this.data.foeArmour?.[from];
    if (fa) { const t = ((this.data.foeArmour ??= {})[to] ??= {}); for (const [w, pieces] of Object.entries(fa)) for (const [p, k] of Object.entries(pieces)) { const x = (t[w] ??= {}); x[p] = (x[p] ?? 0) + k; } delete this.data.foeArmour![from]; }
    const sp = this.data.specials?.[from];
    if (sp) { const t = ((this.data.specials ??= {})[to] ??= {}); for (const [k, c] of Object.entries(sp)) t[k] = (t[k] ?? 0) + c; delete this.data.specials![from]; }
    const sh = this.data.specialHurt?.[from];
    if (sh) { const t = ((this.data.specialHurt ??= {})[to] ??= {}); for (const [k, ws] of Object.entries(sh)) for (const [w, c] of Object.entries(ws)) { const x = (t[k] ??= {}); x[w] = (x[w] ?? 0) + c; } delete this.data.specialHurt![from]; }
    const tr = this.data.traits?.[from];
    if (tr) { const t = ((this.data.traits ??= {})[to] ??= {}); for (const [k, c] of Object.entries(tr)) t[k] = (t[k] ?? 0) + c; delete this.data.traits![from]; }
    if (n || fa || sp || tr) this.changed();
    return n;
  }
  /** Fights filed under a bare description (the foe had no NPC entry then): to its entry, where it has one now. */
  resolveFoes(entryOf: (desc: string) => string | undefined): number {
    let n = 0;
    const keys = new Set([...this.data.fights.map(r => r.foe), ...Object.keys(this.data.foeArmour ?? {}), ...Object.keys(this.data.specials ?? {}), ...Object.keys(this.data.traits ?? {})]);
    for (const k of keys) { if (/^npc\d+$/.test(k)) continue; const id = entryOf(k); if (id) n += this.rekey(k, id); }
    return n;
  }

  /** What a kind of foe wears, by where, as Scar's blows found it (the piece it stopped them with most). */
  armourOf(foe: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [where, pieces] of Object.entries(this.data.foeArmour?.[foe] ?? {})) out[where] = Object.entries(pieces).sort((a, b) => b[1] - a[1])[0][0];
    return out;
  }
  /** The weapons a kind of foe has used on Scar. */
  weaponsOf(foe: string): string[] { return [...new Set(this.ofFoe(foe).filter(r => r.dir === 'foe').map(r => r.gear))]; }

  /** What a foe has shown that isn't a move ("lacks the discipline to attack"), and how often. */
  traitsOf(foeKey: string): [string, number][] { return Object.entries(this.data.traits?.[foeKey] ?? {}).sort((a, b) => b[1] - a[1]); }

  /** A foe's special moves seen, most often first: the message ("{foe}" for it) and how many times. */
  /**
   * Scar's health word (GMCP char.vitals "health"): the start of a new stretch. Falling, his hit points have just
   * crossed into this step from above (just under its top: the ladder's 15 even steps, sys/state_desc.h); rising,
   * from below. Only falls are measured, one fall to the next (what's between is the blows, less his healing:
   * regen is % of his maximum a second, F_HEAL_FORMULA, hpPerTick in mechanics.ts, over 20 s).
   */
  myHealth(word: string, now = Date.now(), regen = 0) {
    const i = HEALTH_LADDER.indexOf(word.toLowerCase());
    if (i < 0) return;
    if (this.me.pending) this.closeMine(now);
    const was = this.me.top;
    const top = (i + 1) / HEALTH_LADDER.length;
    if (was === undefined || top >= was - 1e-9) { this.me = { top, at: now, known: 0, c: {} }; return; } // (healed, or the first word: measured again from the next fall)
    this.me.pending = { frac: top, at: now, regen };
  }
  /** The reading waiting for its blow line is done: one sample, when special moves were in it. */
  private closeMine(now: number) {
    const p = this.me.pending;
    if (!p) return;
    const m = this.me;
    if (m.frac !== undefined && Object.keys(m.c).length && p.at - m.at < 120_000) {
      const rest = (m.frac - p.frac) * 100 - m.known + p.regen * (p.at - m.at) / 1000;
      const S = (this.data.mySamples ??= []);
      S.push({ c: { ...m.c }, rest: Math.max(0, rest) });
      if (S.length > 600) S.splice(0, S.length - 600);
      this.myFit = null;
      this.changed();
    }
    this.me = { frac: p.frac, top: p.frac, at: p.at, known: 0, c: {} };
    void now;
  }
  private myFit: Map<string, { pct: number; sd: number; n: number }> | null = null;
  /**
   * What each special move's word does to Scar (% of his maximum hit points), fitted to his health readings: least
   * squares on what was left between them, each pulled toward the average so a word seen a few times stays near it;
   * its doubt from how far the readings scatter (a step of the ladder is 6.7%).
   */
  private mine(): Map<string, { pct: number; sd: number; n: number }> {
    if (this.myFit) return this.myFit;
    const S = this.data.mySamples ?? [];
    const keys = [...new Set(S.flatMap(s => Object.keys(s.c)))];
    const blows = S.reduce((a, s) => a + Object.values(s.c).reduce((x, y) => x + y, 0), 0);
    const mean = blows ? S.reduce((a, s) => a + s.rest, 0) / blows : 0;
    const d = new Map(keys.map(k => [k, mean]));
    const LAMBDA = 2;
    for (let it = 0; it < 200; it++) for (const k of keys) {
      let num = LAMBDA * mean, den = LAMBDA;
      for (const s of S) { const ck = s.c[k]; if (!ck) continue; let other = 0; for (const [j, n] of Object.entries(s.c)) if (j !== k) other += n * d.get(j)!; num += ck * (s.rest - other); den += ck * ck; }
      d.set(k, Math.max(0, num / den));
    }
    const out = new Map<string, { pct: number; sd: number; n: number }>();
    for (const k of keys) {
      let ss = 0, cc = 0, n = 0;
      for (const s of S) { const ck = s.c[k]; if (!ck) continue; const pred = Object.entries(s.c).reduce((a, [j, x]) => a + x * d.get(j)!, 0); ss += (s.rest - pred) ** 2; cc += ck * ck; n++; }
      // (the scatter, at least a step's own rounding, 6.7 / √12 ≈ 1.9% a reading)
      const v = Math.max(ss / Math.max(1, n - 1), (100 / HEALTH_LADDER.length) ** 2 / 12);
      out.set(k, { pct: d.get(k)!, sd: Math.sqrt(v / (cc + LAMBDA)), n });
    }
    return (this.myFit = out);
  }
  /** What a special move's word does to Scar, learnt from his health readings (% of his maximum): null until it's been in 3. */
  specialDamage(foeKey: string, key: string, word: string): { pct: number; sd: number; n: number } | null {
    const r = this.mine().get(`${foeKey}|${key}|${word}`);
    return r && r.n >= 3 ? r : null;
  }
  /**
   * All a foe's special moves have taken off Scar so far, as learnt (% of his maximum): each word's uses times what it
   * does. Uses whose word isn't learnt yet count for nothing and are counted apart. Null: none learnt.
   */
  specialToll(foeKey: string): { pct: number; sd: number; uses: number; unlearnt: number } | null {
    let pct = 0, v = 0, uses = 0, unlearnt = 0;
    for (const [key, ws] of Object.entries(this.data.specialHurt?.[foeKey] ?? {})) for (const [w, n] of Object.entries(ws)) {
      const d = this.specialDamage(foeKey, key, w);
      if (!d) { unlearnt += n; continue; }
      pct += n * d.pct; v += (n * d.sd) ** 2; uses += n;
    }
    return uses ? { pct, sd: Math.sqrt(v), uses, unlearnt } : null;
  }
  /** What a special move did to Scar, as the game said it: each word and how often, the commonest first. */
  specialHurtOf(foeKey: string, key: string): [string, number][] { return Object.entries(this.data.specialHurt?.[foeKey]?.[key] ?? {}).sort((a, b) => b[1] - a[1]); }
  /** A special move's damage in a few words: "usually lightly hurt (barely to somewhat)". Null until seen. */
  specialHurtText(foeKey: string, key: string, maxHp?: number): string | null {
    const ws = this.specialHurtOf(foeKey, key);
    if (!ws.length) return null;
    const rank = (w: string) => { const i = HURT_ORDER.indexOf(w); return i < 0 ? 99 : i; };
    const seen = ws.map(([w]) => w).sort((a, b) => rank(a) - rank(b));
    // the commonest word's damage, once learnt: % of his maximum, and hit points when his maximum is known
    const dm = this.specialDamage(foeKey, key, ws[0][0]);
    const hp = dm && maxHp ? ` ≈ ${Math.round(dm.pct * maxHp / 100)} hp` : '';
    const num = dm ? `, ${dm.pct.toFixed(1)}% ±${dm.sd.toFixed(1)} of his health${hp}` : '';
    return `usually ${ws[0][0]}${num}${seen.length > 1 ? ` (${seen[0]} to ${seen[seen.length - 1]})` : ''}`;
  }
  specialsOf(foeKey: string): [string, number][] { return Object.entries(this.data.specials?.[foeKey] ?? {}).sort((a, b) => b[1] - a[1]); }

  /** Every weapon (or armour piece) with a record, by name. */
  gearSeen(dir: 'out' | 'in' | 'foe'): string[] { return [...new Set(this.data.fights.filter(r => r.dir === dir).map(r => r.gear))]; }
}
