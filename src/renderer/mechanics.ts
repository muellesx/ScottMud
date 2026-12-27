// The game's own arithmetic, from the Genesis mudlib (~/ScottMud/genesis-mudlib), for the machinery that
// judges gear, load, fights, training and rest. Pure functions: what the formulas say, nothing remembered.
// The live game may be newer than the mudlib snapshot; these are confirmed against play where noted.

// ---- gear: worth is set from combat values (sys/formulas.h), and wear takes it down

/** sys/formulas.h F_VALUE_WEAPON: a weapon is worth at least 20 + hit × pen (std/weapon.c raises it to that). */
export const weaponWorth = (hit: number, pen: number) => 20 + hit * pen;
/** F_VALUE_ARMOUR: armour is worth at least 20 + ac × (ac + 21) / 3. */
export const armourWorth = (ac: number) => 20 + ac * (ac + 21) / 3;
/** The most a weapon's hit × pen can be for its worth at full condition (a coder may set the worth higher than the floor). */
export const hitPenFor = (worth: number) => Math.max(0, worth - 20);
/** The most an armour's ac can be for its worth at full condition. */
export const acFor = (worth: number) => Math.max(0, (-21 + Math.sqrt(441 + 12 * Math.max(0, worth - 20))) / 2);

/** std/weapon.c wep_condition_desc: the dullness each word stands for (a range: its middle). */
const DULL: [RegExp, number][] = [[/in prime condition/i, 0], [/in a fine condition/i, 1], [/a little touched by battle|touched by battle/i, 2], [/very scarred by battle/i, 4.5], [/scarred by battle/i, 3], [/in big need of a smith/i, 7], [/going to break any second/i, 10]];
/** …and the corrosion: "You find some rust marks on it!" 1, "some rust" 2, "full of rust" 3, acid 4.5, falling apart 7. */
const CORR: [RegExp, number][] = [[/falling apart from corrosion/i, 7], [/bathing in acid/i, 4.5], [/full of rust/i, 3], [/spot some rust/i, 2], [/rust marks/i, 1]];
/** std/armour.c arm_condition_desc: the wear each word stands for. */
const WORN: [RegExp, number][] = [[/in prime condition/i, 0], [/a little worn down/i, 1.5], [/in a very bad shape/i, 3.5], [/in urgent need of repair/i, 6], [/likely to break any second/i, 9]];

/** A weapon's wear from what appraising or examining it said (std/weapon.c wep_condition_desc): dullness and corrosion; null when it doesn't say. */
export function weaponWear(text: string): { dull: number; corr: number; broken?: boolean } | null {
  if (/\bIt is broken\b/i.test(text)) return { dull: 10, corr: 0, broken: true };
  const d = DULL.find(([re]) => re.test(text))?.[1];
  if (d === undefined) return null;
  return { dull: d, corr: CORR.find(([re]) => re.test(text))?.[1] ?? 0 };
}
/** An armour's wear (std/armour.c arm_condition_desc), or null. */
export function armourWear(text: string): number | null { return WORN.find(([re]) => re.test(text))?.[1] ?? null; }
/**
 * What wear takes off a weapon's penetration (std/weapon.c query_modified_pen): impaling loses 2/3 of dullness plus
 * corrosion, slashing all of it, bludgeoning a third. A weapon of several kinds: the average of its kinds (each blow is one of them).
 */
export function penLoss(dull: number, corr: number, damage?: string[]): number {
  // (the game's words for the three kinds, W_IMPALE, W_SLASH, W_BLUDGEON: "stab", "pierce", "hack", "cut", "batter"…)
  const f: Record<string, number> = { impale: 2 / 3, pierce: 2 / 3, stab: 2 / 3, thrust: 2 / 3, slash: 1, cut: 1, hack: 1, chop: 1, bludgeon: 1 / 3, batter: 1 / 3, beat: 1 / 3, crush: 1 / 3, smash: 1 / 3, pound: 1 / 3 };
  const ks = (damage ?? []).map(d => f[d]).filter((x): x is number => x !== undefined);
  return (dull + corr) * (ks.length ? ks.reduce((a, b) => a + b, 0) / ks.length : 1);
}
/**
 * The chance the next time it dulls (or corrodes) it breaks (sys/formulas.h F_WEAPON_BREAK, checked as the wear goes up;
 * likely_dull and likely_corr taken as the default 10): (dull - 3) > random(30) for dulling.
 */
export function breakChance(dull: number, corr: number): number {
  const next = Math.ceil(dull) + 1;
  return Math.min(1, Math.max(0, (next - 3) / 30) + Math.max(0, corr / 8));
}

/**
 * The chance armour breaks the next time it's damaged (std/armour.c set_condition, sys/formulas.h F_ARMOUR_BREAK with
 * the default likely_break 2): at condition c it breaks when c > 19 or (c - 3) > random(38). `cond` is its wear now.
 */
export function armourBreakChance(cond: number): number {
  const next = Math.round(cond) + 1;
  return next > 19 ? 1 : Math.min(1, Math.max(0, (next - 3) / 38));
}
/** "The X took the full brunt of that last hit and looks a bit more damaged than before." (std/armour.c got_hit) */
export const ARMOUR_DAMAGED = /^The (.+?) took the full (?:brunt|force|impact) of that last hit and looks a bit more damaged than before\.$/i;
/** "The X breaks!!!" (std/armour.c and std/weapon.c remove_broken): his own, said to him. */
export const GEAR_BROKE = /^The (.+?) breaks!!!$/i;

/**
 * How much of its full worth an item in this condition keeps (0.1-1), from what appraising or examining it said:
 * weapons 100 - 3 per dullness - 6 per corrosion (F_WEAPON_VALUE_REDUCE), armour 100 - 5 per wear step
 * (F_ARMOUR_VALUE_REDUCE), never under 10%. Null when the text doesn't say.
 */
export function conditionFactor(text: string, slot: 'weapon' | 'armour' | 'other'): number | null {
  if (/\bIt is broken\b/i.test(text)) return 0;
  if (slot === 'weapon') {
    const d = DULL.find(([re]) => re.test(text))?.[1];
    if (d === undefined) return null;
    const c = CORR.find(([re]) => re.test(text))?.[1] ?? 0;
    return Math.max(100 - d * 3 - c * 6, 10) / 100;
  }
  if (slot === 'armour') {
    const w = WORN.find(([re]) => re.test(text))?.[1];
    return w === undefined ? null : Math.max(100 - w * 5, 10) / 100;
  }
  return null;
}

// ---- load: std/living/inventory.c

/** How much he can carry beyond his own body, in kg: (STR + 10) kg (max_weight); volume likewise in litres. */
export const capacityKg = (str: number) => str + 10;
/** sys/state_desc.h SD_ENC_WEIGHT: the words for carried weight as a share of that, eight even steps (GET_PROC_DESC). */
export const ENC_WORDS = ['unencumbered', 'lightly burdened', 'burdened', 'encumbered', 'loaded', 'heavily loaded', 'over taxed', 'collapsing under your load'];
/** The share of his capacity (0-1) a load word means: [from, to). */
export function encBand(word: string): [number, number] | null {
  const i = ENC_WORDS.indexOf(word.trim().toLowerCase());
  return i < 0 ? null : [i / 8, (i + 1) / 8];
}
/** sys/money.h MONEY_WEIGHT: grams a coin weighs. */
export const COIN_GRAMS: Record<string, number> = { copper: 18, silver: 21, gold: 19, platinum: 21 };

// ---- fights: sys/global/formulas.c, sys/formulas.h

/**
 * The combat experience a kill gives (exp_on_kill), from the average of the killer's stats (ka) and the victim's (va):
 * the victim's size cubed, scaled down by both; a victim bigger than him counts mostly his own size.
 */
export function expOnKill(ka: number, va: number): number {
  if (va <= 0) return 0;
  if (va > ka) return Math.floor(4800 * va ** 3 / (va + ka * 11) / (va + 50));
  return Math.floor(800 * va ** 3 / (va + ka) / (ka + 50));
}
/**
 * What one line of "compare stats with" says of its stat against Scar's (cmd/live/state.c compare_living): the game
 * shows 100 - 80 × smaller/bigger, in four steps ("about the same" 0, "a bit" 1, plain 2, "much" 3). The ratio of
 * its stat to his: [lo, hi]. (Its noise is small while both are under three times his appraise enemy skill.)
 */
export function compareRatio(step: number, itAhead: boolean): [number, number] {
  const bands: [number, number][] = [[0.9375, 1], [0.625, 0.9375], [0.3125, 0.625], [0.05, 0.3125]];
  const [a, b] = bands[Math.max(0, Math.min(3, step))];
  if (step === 0) return [0.9375, 1 / 0.9375];
  return itAhead ? [1 / b, 1 / a] : [a, b];
}

/**
 * sys/formulas.h F_PENMOD: what a wielder's skill with the weapon's type makes of its penetration (std/combat/
 * chumanoid.c: "we get no more use of the weapon than our skill with it allows").
 */
export function penMod(pen: number, skill: number): number {
  const lo = Math.min(pen, skill), hi = skill > pen ? pen + (skill - pen) / 2 : skill;
  return Math.max(0, ((lo + 50) * (hi + 50) / 30 - 80) * 60 / 100);
}
/** F_STR_FACTOR: strength's share of a blow, 100 at STR 100 (std/combat/cbase.c add_attack). */
export const strFactor = (str: number) => (600 + str * 4) / 10;
/**
 * A weapon's penetration as Scar actually delivers it: its own, scaled by what his skill with its type lets him use
 * (against a wielder whose skill matches it) and by his strength (against STR 100). In the weapon's own units.
 */
export function effectivePen(pen: number, skill: number, str: number): number {
  const full = penMod(pen, pen);
  return full > 0 ? pen * (penMod(pen, skill) / full) * (strFactor(str) / 100) : 0;
}

/**
 * The attack's penetration as cbase.c uses it (update_modified_pen): F_ATTACK_PEN_MOD(F_PENMOD(pen, skill) ×
 * F_STR_FACTOR(str) / 100), the last scaling by 100/39 to make up for misses.
 */
export const attackPen = (pen: number, skill: number, str: number) => penMod(pen, skill) * strFactor(str) / 100 * 100 / 39;
/** F_NEW_DAMAGE: what armour of this class leaves of a blow it doesn't stop outright. */
export const armourCut = (ac: number) => (ac > 0 ? (200 - 2 * ac) / (200 - ac) : 1);
/**
 * A blow's damage in hit points, on average, when it lands and the armour doesn't stop it (cbase.c cb_hit_me: four
 * random(pen / 4) summed, so about half the attack's penetration, then the armour's cut).
 */
export const meanBlow = (mPen: number, ac = 0) => Math.max(0, mPen / 2 - 2) * armourCut(ac);
/**
 * The armour class at a spot, from how often it stops a landed blow outright (cb_hit_me: the blow does nothing when
 * random(100) < ac / 2, and the game says "…, but his vest protects him"): ac = 200 × stopped / landed.
 */
export const acFromStops = (stops: number, landed: number) => (landed > 0 ? Math.min(100, 200 * stops / landed) : 0);

/**
 * A bare-handed attack (std/combat/humunarmed.c cr_reset_attack; W_HAND_PEN 10, sys/wa_types.h): penetration 10 plus
 * F_UNARMED_PEN(skill, str) = skill / 10 + str / 20 with any unarmed combat at all, and it's used at the unarmed skill
 * (+6 for a fist). Fists and feet only: the elbows and knees the live game adds aren't in the mudlib, so their pen isn't
 * known. Null for anything else. Its pen rests on his own skill and strength: no appraisal in it.
 */
export function unarmedAttack(gear: string, uskill: number, str: number): { pen: number; skill: number } | null {
  const m = /^(?:right|left) (fist|foot)$/.exec(gear.trim().toLowerCase());
  if (!m) return null;
  const pen = 10 + (uskill > 0 ? Math.floor(uskill / 10) + Math.floor(str / 20) : 0);
  const sk = uskill < 1 ? -1 : uskill;
  return { pen, skill: m[1] === 'fist' ? sk + 6 : sk };
}

/** F_MAX_HP: hit points from constitution. */
export const maxHp = (con: number) => (con < 10 ? con * 12 : con * 25 - 125);
/** The constitution behind a maximum of hit points (F_MAX_HP backwards). */
export const conForHp = (hp: number) => (hp >= 125 ? (hp + 125) / 25 : Math.min(10, hp / 12));
/** F_MAX_MANA: mana from intelligence. */
export const maxMana = (int: number) => Math.floor(10 * int / 3) + 90;
/** F_PANIC_WIMP_LEVEL: the panic at which he flees; the panic words are steps up to it (cmd/live/state.c). */
export const fleeAt = (dis: number) => 10 + 3 * dis;
/** F_DIE_REDUCE_XP: what dying costs. */
export const DEATH_COST = 'a quarter of his experience';

// ---- growing: sys/formulas.h F_STAT_TO_EXP, F_EXP_TO_STAT

/** The experience a stat of this size stands for. */
export const statToExp = (stat: number) => Math.floor(stat ** 3.6 / 10) + 1;
/** The stat that much experience makes. */
export const expToStat = (xp: number) => Math.floor((10 * xp) ** 0.27777777);

// ---- training: lib/skill_raise.c sk_cost

/** What raising a skill from one level to another costs (copper): (to³ - from³) × the skill's factor / 100 (each guild sets the factor). */
export const skillCost = (from: number, to: number, factor: number) => Math.floor(to ** 3 * factor / 100) - Math.floor(from ** 3 * factor / 100);
/** The factor a listed price shows: the guild's price for one level, from its training list. */
export function skillFactor(cost: number, from: number, to: number): number | null {
  const d = to ** 3 - from ** 3;
  return d > 0 ? cost * 100 / d : null;
}

// ---- rest: std/living/savevars.c, sys/formulas.h

/** query_max_fatigue: CON + 50 points of fatigue. */
export const maxFatigue = (con: number) => con + 50;
/**
 * Fatigue points back each minute of rest (F_INTERVAL_BETWEEN_FATIGUE_HEALING 60s, F_FATIGUE_FORMULA): 5, plus up
 * to 45 more the fuller his stomach (0-1). A full stomach rests ten times as fast as an empty one.
 */
export const fatiguePerMinute = (stuffed: number) => 5 + 45 * Math.max(0, Math.min(1, stuffed));
/**
 * Minutes of rest until he's rested, from how far down the fatigue words he is (0 = fully rested, 19 = the most
 * exhausted: 20 even steps over his max, cmd/live/state.c) and how full he is.
 */
export function restMinutes(stepsDown: number, con: number, stuffed: number): number {
  return Math.ceil((stepsDown / 20) * maxFatigue(con) / fatiguePerMinute(stuffed));
}
/** F_HEAL_FORMULA: hit points back every 20 seconds: (CON × 5 + intox × 2 + 100) / 16. */
export const hpPerTick = (con: number, intox = 0) => Math.floor((con * 5 + intox * 2 + 100) / 16);
/**
 * F_MANA_HEAL_FORMULA: mana back every 20 seconds (F_INTERVAL_BETWEEN_MANA_HEALING): 3 + WIS × (100 − intox%/2) ×
 * max(spellcraft, 30) / 50000, intox% his intoxication as a share of his most (std/living/savevars.c calculate_mana).
 */
export const manaPerTick = (wis: number, spellcraft: number, pintox = 0) => 3 + Math.floor(wis * (100 - pintox / 2) * Math.max(spellcraft, 30) / 50000);

// ---- brutality: std/living/savevars.c query_brute_factor, add_exp_combat

/**
 * What brutality keeps of combat experience: a kill's experience (exp_on_kill) times (1 - brute), brute being the
 * share of his experience that's combat and general rather than quest (quests lower it); while recovering from a death
 * it's scaled down (to 30% at first: F_DEATH_MIN_RELATIVE_BRUTE), which is the faster recovery. The "stats" word for it
 * (GET_NUM_DESC_SUB over 0-1000, five words of five steps, the lower two read upwards: cmd/live/state.c) gives brute to
 * within 0.04. [lo, hi), or null if it isn't one.
 */
export function bruteBand(phrase: string): [number, number] | null {
  const m = /^(?:(slightly|somewhat|very|extremely) )?(pacifistic|meek|touchy|brutal|violent)$/i.exec(phrase.trim());
  if (!m) return null;
  const main = ['pacifistic', 'meek', 'touchy', 'brutal', 'violent'].indexOf(m[2].toLowerCase());
  let sub = ['slightly', 'somewhat', '', 'very', 'extremely'].indexOf((m[1] ?? '').toLowerCase());
  if (main < 2) sub = 4 - sub; // (turnindex 2: below it the sub-words run the other way)
  const i = main * 5 + sub;
  return [i / 25, (i + 1) / 25];
}

// ------------------------------------------------------------------ to-hit (std/combat/cbase.c cb_tohit)
/** fixnorm: an offence against a defence, normalised to -50…+50 (cbase.c). */
export const fixnorm = (offence: number, defence: number) => (offence + defence === 0 ? 0 : Math.trunc((100 * offence) / (offence + defence)) - 50);
/** F_DEFENSIVE_TOHIT_MODIFIER: what the defender's skills (parry or unarmed, plus defence, plus acrobat) come to in a to-hit. */
export const defensiveToHit = (skills: number) => 50 + (skills * 3) / 4;
/**
 * The part of a to-hit that isn't rolled (cb_update_tohit_val): twice the DEX comparison, less a quarter of how much
 * more encumbered the attacker is than the defender (encumbrance: weight % plus volume %, each 0–100).
 */
export const toHitTerm = (dexAttacker: number, dexDefender: number, encAttacker = 0, encDefender = 0) =>
  2 * fixnorm(dexAttacker, dexDefender) - (encAttacker - encDefender) / 4;
/** Sum of four uniform draws on 0…1 (Irwin–Hall, n = 4): its density at x (0…4). */
const ih4 = (x: number) => { let s = 0; for (let k = 0; k <= 4; k++) { if (x - k <= 0) break; s += (k % 2 ? -1 : 1) * [1, 4, 6, 4, 1][k] * (x - k) ** 3; } return s / 6; };
/**
 * The chance a swing lands (cb_tohit): four rolls of the attack's hit class against one roll of the defender's
 * skills, normalised and weighted by four, plus the unrolled term (toHitTerm). It lands when that's above nothing:
 *   4 × fixnorm(Σ4 random(wchit), random(def)) + term > 0.
 * Fighting blind scales the hit class (attacker) or the defence (defender) by blind combat / 100 before the rolls.
 * Worked out by integrating over the rolls (not sampled): the same inputs always give the same chance.
 */
export function hitChance(wchit: number, defence: number, term = 0, blind?: { attacker?: number; defender?: number }): number {
  let w = wchit, d = defence;
  if (blind?.attacker !== undefined) w = (blind.attacker * w) / 100;
  if (blind?.defender !== undefined) d = (blind.defender * d) / 100;
  if (w <= 0) return 0;
  // lands when 4 × (⌊100 S / (S + D)⌋ − 50) + term > 0: the whole-number share must reach m = ⌊50 − term / 4⌋ + 1,
  // so S / (S + D) ≥ q = m / 100, which is D ≤ S (1 − q) / q (the game's arithmetic is in whole numbers)
  const q = (Math.floor(50 - term / 4) + 1) / 100;
  if (q <= 0) return 1;
  if (q >= 1) return 0;
  if (d <= 0) return 1;
  const N = 400;
  let p = 0;
  for (let i = 0; i < N; i++) { const x = ((i + 0.5) / N) * 4; p += ih4(x) * Math.min(1, (x * w * (1 - q)) / q / d) * (4 / N); }
  return Math.max(0, Math.min(1, p));
}

/**
 * The soonest a room can reset (std/object.c random_reset: the mean is 540000 / factor seconds, 90 min at the default
 * factor 100; enable_reset takes factors 20…200; the wait is held between half and twice the mean). At factor 200 the
 * mean is 45 min, so no room resets in under 22.5 min.
 */
export const ROOM_RESET_MIN_MS = 0.5 * (540_000 / 200) * 1000;

/**
 * The chance a search for herbs finds one (std/room/description.c search_for_herbs, calc_pros, calc_cons): it finds
 * when
 *   herbalism + random(WIS / 3) − cons − (difficulty × 10 − 50) > 0,
 *   cons = 15 with no herbalism + 45 when he can't see + searched² × 5 + random((100 − INT) / 3),
 * where `searched` is the room's own count (a miss adds 1, a find 2) until it resets, and `difficulty` is the herb's
 * (std/herb.c set_find_diff; the herb picked at random from the room's). random(n) is a whole number 0…n−1 (0 when
 * n ≤ 1). Counted exactly over both rolls.
 */
export function herbFindChance(o: { skill: number; wis: number; int: number; searched: number; difficulty: number; dark?: boolean }): number {
  const a = Math.max(1, Math.floor(o.wis / 3)), b = Math.max(1, Math.floor((100 - o.int) / 3));
  const base = o.skill - (o.skill > 0 ? 0 : 15) - (o.dark ? 45 : 0) - o.searched * o.searched * 5 - (o.difficulty * 10 - 50);
  // found when base + x − y > 0, x in 0…a−1, y in 0…b−1: for each x, the y below base + x
  let hits = 0;
  for (let x = 0; x < a; x++) hits += Math.max(0, Math.min(b, base + x));
  return hits / (a * b);
}
