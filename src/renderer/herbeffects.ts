/**
 * What an herb actually does, measured from each use and estimated more closely with every one.
 *
 * lib/herb_support.c (do_one_herb_effect) applies an herb's effects and says each in a fixed line:
 *  - healing: heal_hp / set_mana / set_fatigue by the herb's strength. A fixed amount ("You feel healthier.",
 *    "You feel mentally healthier.", "You feel less tired."), the same every time, so the ranges from each use are
 *    intersected: each one can only narrow it. A negative strength takes a random part instead ("You feel less
 *    healthy.").
 *  - enhancing: a stat up by random(3)+1 for (strength/2 + random(strength)) intervals of 20 s, at most 30 of them
 *    (do_tmp_stat; std/living/stats.c add_tmp_stat, sys/formulas.h F_INTERVAL_BETWEEN_HP_HEALING,
 *    F_TMP_STAT_MAX_TIME). The game says nothing when it ends: its duration can't be measured, only bounded.
 *    Or a resistance (add_resistance), which ends with "You feel less resistant." (std/resistance.c): that is timed.
 *  - curing: cures poisons of its type; "You don't feel any effect." when there's nothing to cure.
 *  - poisoning: a poison starts in him (std/poison_effect.c).
 * Health, mana and fatigue reach ScottMud only as words (Char.Vitals), each word a band of the maximum
 * (sys/global/language.c get_num_desc: value * words / maximum), so one use gives a range, not a number.
 */

export type EffectKind = 'heal' | 'harm' | 'mana' | 'mana-loss' | 'rest' | 'tire' | 'stat' | 'stat-loss' | 'resist' | 'resist-end' | 'none' | 'poisoned' | 'other';

/** The lines lib/herb_support.c prints, verbatim. */
const LINES: [RegExp, EffectKind, string?][] = [
  [/^You feel healthier\.$/, 'heal'], // (also a constitution boost's line: told apart by the health word moving)
  [/^You feel less healthy\.$/, 'harm'],
  [/^You feel mentally healthier\.$/, 'mana'],
  [/^You feel mentally weaker\.$/, 'mana-loss'],
  [/^You feel less tired\.$/, 'rest'],
  [/^You feel more tired\.$/, 'tire'],
  [/^You feel strengthened\.$/, 'stat', 'strength'],
  [/^You feel more dexterous\.$/, 'stat', 'dexterity'],
  [/^You feel brighter\.$/, 'stat', 'intelligence'],
  [/^You feel wiser\.$/, 'stat', 'wisdom'],
  [/^You feel more secure\.$/, 'stat', 'discipline'],
  [/^You feel more clever\.$/, 'stat', 'a stat'],
  [/^You feel weakened\.$/, 'stat-loss', 'strength'],
  [/^You feel slower\.$/, 'stat-loss', 'dexterity'],
  [/^You feel stupider\.$/, 'stat-loss', 'intelligence'],
  [/^You feel less wise\.$/, 'stat-loss', 'wisdom'],
  [/^You feel more insecure\.$/, 'stat-loss', 'discipline'],
  [/^You feel less clever\.$/, 'stat-loss', 'a stat'],
  [/protecting you from acid\.$/, 'resist', 'acid'],
  [/protecting you from the air\.$/, 'resist', 'air'],
  [/helping to protect you from cold\.$/, 'resist', 'cold'],
  [/protecting you from the elements of death\.$/, 'resist', 'death'],
  [/to ward off the elements of earth\.$/, 'resist', 'earth'],
  [/enhanced protection from electricity\.$/, 'resist', 'electricity'],
  [/as you gain protection from fire\.$/, 'resist', 'fire'],
  [/protection to the powers of illusion\.$/, 'resist', 'illusion'],
  [/protecting you from the powers of life\.$/, 'resist', 'life'],
  [/protecting you from all forms of magic\.$/, 'resist', 'magic'],
  [/protecting you from poison\.$/, 'resist', 'poison'],
  [/protecting you from its effects\.$/, 'resist', 'water'],
  [/^You feel more resistant\.$/, 'resist', 'something'],
  [/^You feel less resistant\.$/, 'resist-end'],
  [/^You don't feel any effect\.$/, 'none'],
  [/^You (?:have been poisoned|feel (?:very )?(?:ill|sick|poisoned))\b/i, 'poisoned'],
];

/**
 * A line said to Scar just after he took an herb that isn't one of lib/herb_support.c's: the herb's own special
 * effect (std/herb.c special_effect, written by the herb's coder: the glowshroom's "Your skin starts to glow a bright
 * white color!"). Not the taking itself, nor a command's usual reply.
 */
/** A cooldown running out (std/player.c cooldown_expired_hook): "You feel ready to consume another herb.", and to rifle
 *  through someone's belongings, or steal, again. It comes some while after an herb is taken: never the herb's effect. */
export const COOLDOWN_READY = /^You feel ready to (?:consume another herb|rifle through someone's belongings again|steal something again)\.?$/i;

export function herbOwnLine(line: string): boolean {
  if (!/^(?:You|Your)\b/.test(line)) return false;
  if (COOLDOWN_READY.test(line.trim())) return false;
  // (a fight going on: his blows and misses on a foe, "You swing at the evil bloody orc's left arm with your deadly
  // steel broadsword, but he dodges your attack."; his panic wearing off, "You feel calm again." (std/combat/cbase.c);
  // and the reply to "health", "You are physically feeling well and mentally in full vigour.")
  if (/\bwith your\b|\bthe [\w' -]+'s\b|^You (?:swing|thrust|jab|slash|cut|stab|hack|bash|crush|pierce|kick|punch|hit|strike|smash|bludgeon|tear|bite|claw)s? (?:at )?the\b/i.test(line)) return false;
  if (/^You feel calm again\.?$|^You are physically\b/i.test(line)) return false;
  // (his guild's spell coming ready again: "You sense the power of the elements stirring within you and feel ready again
  // to invoke the powers of cheiropoto.", on paramol 2026-12-20)
  if (/\bfeel ready again to invoke\b|^You sense the power of the elements\b/i.test(line)) return false;
  // (his walking's own lines, a reply to a step taken just after: "You pass the gates.", "You swim across the river.")
  if (/^You (?:pass|swim|walk|wade|climb|go|enter|leave|follow|jump|crawl|step|cross|board|disembark|arrive|ride|run|sneak|squeeze|travel|move|head|duck|slip|push|pull|knock|search|find|are (?:in|at|on|standing))\b/i.test(line)) return false;
  return !/^You (?:eat|apply|chew|smoke|inhale|drink|rub|swallow|get|take|put|open|close|drop|have no|can't|cannot|don't have|are not|aren't|see|hear|smell|say|ask|tell|shout|nod|smile|start|stop|cease|attack|hit|miss|killed|feel your)\b/i.test(line)
    && !/^What\?|^Your (?:qarraba|(?:[\w-]+ )*herb jar|backpack|pack|sack)\b/i.test(line);
}

/**
 * An herb's reaction rather than an effect: an emote it makes him do (cmd/std/soul_cmd.c: "You gag.", "You grimace
 * painfully."), how it sits in his stomach or tastes, or a vague "You feel better." that no vital word bears out. Kept
 * with the use, left out of what the herb does.
 */
export const HERB_REACTION = /^You (?:gag|grimace|wince|cough|choke|sneeze|shiver|shudder|gasp|retch|burp|hiccup|splutter|sputter|spit|sigh|smile|grin|frown|blink|lick|smack|swallow hard)\b|^Your (?:stomach|mouth|tongue|throat|lips|eyes water)\b|^You feel (?:better|a bit (?:better|queasy|sick)|queasy|nauseous)\.?$|\btaste\b/i;

/** A game line read as an herb's effect, or null. */
export function effectOf(line: string): { kind: EffectKind; detail?: string } | null {
  const l = line.trim();
  for (const [re, kind, detail] of LINES) if (re.test(l)) return { kind, ...(detail ? { detail } : {}) };
  return null;
}

/** One use of an herb: what it said, the vital words just before and just after, and the maxima then. */
export interface HerbUse {
  at: string;
  verb: string;
  effects: { kind: EffectKind; detail?: string }[];
  lines: string[];
  before: Record<string, string>;
  after: Record<string, string>;
  /** Scar's maximum hit points and mana then (estimates from his stats), to put a band in points. */
  /** Which herb it was, where known (look-alikes share a description, the uses' key) */
  trueName?: string;
  maxHp?: number;
  maxMana?: number;
  /** Taken in a fight: blows may have landed meanwhile, so the word's rise only bounds it from below. */
  fight?: boolean;
  /** A resistance it gave ended ("You feel less resistant."): when. */
  resistEnded?: string;
}

/** A word's band of the maximum, as a fraction [lo, hi). */
function band(word: string | undefined, ladder: string[]): [number, number] | null {
  const i = word ? ladder.indexOf(word) : -1;
  return i < 0 ? null : [i / ladder.length, (i + 1) / ladder.length];
}

/**
 * How much it restores of one vital (a fraction of the maximum, or points when `maxOf` gives one): the ranges from
 * each use intersected (a healing herb's amount is fixed). A use that ended in the top word only bounds it from
 * below (it may have healed past the maximum). Null: no use with readable words.
 */
export function restoreRange(uses: HerbUse[], vital: string, ladder: string[], maxOf?: (u: HerbUse) => number | undefined): { lo: number; hi: number; uses: number; points: boolean; clash: boolean; skipped: { full: number; worse: number } } | null {
  let lo = 0, hi = Infinity, n = 0, clash = false;
  const points = !!maxOf && uses.every(u => !!maxOf(u));
  const mids: number[] = [], skipped = { full: 0, worse: 0 };
  for (const u of uses) {
    const b = band(u.before[vital], ladder), a = band(u.after[vital], ladder);
    if (!b || !a) continue;
    // (taken at full: what it gave was lost against his maximum, nothing to read. Worse after than before: something
    // else (blows) outweighed it, nothing to read either)
    if (u.before[vital] === ladder[ladder.length - 1]) { skipped.full++; continue; }
    if (a[1] <= b[0]) { skipped.worse++; continue; }
    const m = points ? maxOf!(u)! : 1;
    const top = u.after[vital] === ladder[ladder.length - 1];
    // (it said it worked ("You feel healthier."): something, even within one word: lib/herb_support.c gives the
    // herb's fixed strength. In a fight, blows may have eaten into the rise: a floor only)
    const ulo = Math.max(points ? 1 : 0.001, (a[0] - b[1]) * m), uhi = top || u.fight ? Infinity : (a[1] - b[0]) * m;
    n++;
    mids.push((ulo + Math.min(uhi, ulo + m / ladder.length)) / 2);
    const nlo = Math.max(lo, ulo), nhi = Math.min(hi, uhi);
    if (nlo > nhi) clash = true; // (maxima estimated from his stats can be a little off: fall back on the spread)
    else { lo = nlo; hi = nhi; }
  }
  if (!n) return null;
  if (clash) { const mean = mids.reduce((x, y) => x + y, 0) / mids.length; return { lo: Math.min(...mids), hi: Math.max(...mids, mean), uses: n, points, clash, skipped }; }
  return { lo, hi, uses: n, points, clash, skipped };
}

/**
 * An effect's grade by its share of his maximum: minor up to 8% (for health about 3 ticks of his own healing,
 * a minute), moderate to 25%, high above. A range across grades gives both ends ("minor–moderate").
 */
export const GRADES: [number, string][] = [[0.08, 'minor'], [0.25, 'moderate'], [Infinity, 'high']];
export function gradeSpan(lo: number, hi: number): string {
  const g = (x: number) => GRADES.find(([t]) => x <= t)![1];
  const a = g(lo), b = hi === Infinity ? 'high' : g(hi);
  return a === b ? a : hi === Infinity && a !== 'high' ? `${a} or more` : `${a}–${b}`;
}

const VITAL_OF: Partial<Record<EffectKind, string>> = { heal: 'health', mana: 'mana', rest: 'fatigue' };
const KIND_WORDS: Partial<Record<EffectKind, string>> = { heal: 'heals', mana: 'restores mana', rest: 'eases fatigue', harm: 'hurts', 'mana-loss': 'drains mana', tire: 'tires', none: 'no effect felt', poisoned: 'poisons' };

/** "2 min 5 s" */
export function span(ms: number): string { const s = Math.round(ms / 1000); return s < 90 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`; }

/**
 * What the uses so far show, in a few words each: what kind of effect, how much (the narrowing range), how long.
 * `ladders` gives each vital's words; maxima turn a fraction into points.
 */
export function measured(uses: HerbUse[], ladders: Record<string, string[]>): { kinds: EffectKind[]; short: string; long: string[] } | null {
  if (!uses.length) return null;
  const seen = new Map<string, { kind: EffectKind; detail?: string; n: number }>();
  for (const u of uses) for (const e of u.effects) { if (e.kind === 'resist-end') continue; if (e.kind === 'other' && e.detail && (!herbOwnLine(e.detail) || HERB_REACTION.test(e.detail.trim()))) continue; // (one filed before the rule below grew: a walking line, say; and its reactions, which aren't what it does)
    const k = `${e.kind}|${e.detail ?? ''}`; const s = seen.get(k) ?? { ...e, n: 0 }; s.n++; seen.set(k, s); }
  const parts: string[] = [], long: string[] = [];
  // ("You feel healthier." is also a constitution boost's line: a heal only when the health word moved up at least once)
  for (const s of seen.values()) {
    const vital = VITAL_OF[s.kind];
    if (vital) {
      const of = uses.filter(u => u.effects.some(e => e.kind === s.kind));
      const r = restoreRange(of, vital, ladders[vital] ?? [], vital === 'health' ? u => u.maxHp : vital === 'mana' ? u => u.maxMana : undefined);
      const moved = of.some(u => (ladders[vital] ?? []).indexOf(u.after[vital]) > (ladders[vital] ?? []).indexOf(u.before[vital]));
      if (s.kind === 'heal' && r && !moved && of.every(u => u.before.health !== (ladders.health ?? [])[ladders.health.length - 1])) { parts.push('constitution up (or a heal too small to show)'); long.push(`"You feel healthier." ${s.n}× without the health word moving: a constitution boost (+1 to +3 for a while), or a heal smaller than one health word.`); continue; }
      const unit = r?.points ? ' hp' : '%';
      // (something, however little: a floor above 0 shows as at least 1)
      const fmt = (x: number) => { const v = r?.points ? x : x * 100; return `${x > 0 ? Math.max(1, Math.round(v)) : 0}`; };
      const amount = !r ? `(how much: not measured yet${of.length && of.every(u => u.before[vital] === (ladders[vital] ?? [])[(ladders[vital] ?? []).length - 1]) ? ': taken at full' : ''})` : r.hi === Infinity ? `at least ${fmt(r.lo)}${unit}` : `${fmt(r.lo)}–${fmt(r.hi)}${unit}`;
      const what = `${KIND_WORDS[s.kind]} ${amount}`.replace(' hp', vital === 'mana' ? ' mana' : ' hp');
      // (the row: a grade by share of his maximum, which keeps its sense as he grows; the numbers stay in the tooltip)
      if (r) {
        const maxes = of.map(u => vital === 'health' ? u.maxHp : u.maxMana).filter((x): x is number => !!x);
        const mx = r.points && maxes.length ? maxes.reduce((a, b) => a + b, 0) / maxes.length : 1;
        parts.push(`${KIND_WORDS[s.kind]}: ${gradeSpan(r.lo / mx, r.hi / mx)}`);
      } else parts.push(`${KIND_WORDS[s.kind]}: not measured yet${of.length && of.every(u => u.before[vital] === (ladders[vital] ?? [])[(ladders[vital] ?? []).length - 1]) ? ' (taken at full)' : ''}`);
      long.push(`${what}: from ${r?.uses ?? 0} use${r?.uses === 1 ? '' : 's'} with ${vital} words before and after${r?.clash ? " (they don't quite agree: his maximum is estimated from his stats; the spread is shown)" : '; each use narrows it (the amount is fixed: lib/herb_support.c)'}${r && (r.skipped.full || r.skipped.worse) ? `. Not counted: ${[r.skipped.full ? `${r.skipped.full} taken at full (lost against his maximum)` : '', r.skipped.worse ? `${r.skipped.worse} where he was worse after (blows landed meanwhile)` : ''].filter(Boolean).join(', ')}` : ''}.`);
      continue;
    }
    if (s.kind === 'stat' || s.kind === 'stat-loss') {
      parts.push(`${s.detail} ${s.kind === 'stat' ? '+' : '−'}1–3 for up to 10 min`);
      long.push(`${s.detail} ${s.kind === 'stat' ? 'up' : 'down'} 1 to 3 points (random), for (strength/2 + random strength) × 20 s, at most 10 min (lib/herb_support.c do_tmp_stat; sys/formulas.h). The game doesn't say when it ends, so how long can't be measured. Seen ${s.n}×.`);
      continue;
    }
    if (s.kind === 'resist') {
      const timed = uses.filter(u => u.resistEnded && u.effects.some(e => e.kind === 'resist' && e.detail === s.detail)).map(u => Date.parse(u.resistEnded!) - Date.parse(u.at));
      const how = timed.length ? `lasting ${timed.length === 1 ? span(timed[0]) : `${span(Math.min(...timed))}–${span(Math.max(...timed))}`}` : 'how long: not timed yet';
      parts.push(`resists ${s.detail}, ${how}`);
      long.push(`Resistance to ${s.detail}, ${how}${timed.length ? ` (${timed.length} timed, from the herb to "You feel less resistant.")` : ''}. Its strength is capped at 40; it lasts 5 × (40 − strength/2) + 5 × random(strength) s (lib/herb_support.c add_resistance). Seen ${s.n}×.`);
      continue;
    }
    // (an herb's own effect, in its coder's words (std/herb.c special_effect): what the game said, as it said it)
    if (s.kind === 'other' && s.detail) {
      parts.push(`“${s.detail}”`);
      long.push(`Seen ${s.n}×: “${s.detail}”`);
      continue;
    }
    parts.push(KIND_WORDS[s.kind] ?? s.kind);
    long.push(`${KIND_WORDS[s.kind] ?? s.kind}: ${s.n}×${s.kind === 'none' ? ' (taken the wrong way, or a cure with nothing to cure)' : ''}.`);
  }
  return { kinds: [...seen.values()].map(s => s.kind), short: parts.join('; '), long };
}

/** The stats the herb jar's table names in short (its Type column for an enhancing herb). */
const JAR_STATS: Record<string, string> = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', dis: 'discipline' };
/** Its Str column, in words. */
const JAR_STR: Record<string, string> = { min: 'minor', norm: 'normal', maj: 'major' };

/**
 * What the herb jar's table says an herb does, as the Herbs panel shows it: the kind it's grouped under and a few
 * words. The jar's sections are Restore (health, mana, fatigue), Enhance (a stat or a resistance), Poison (its type)
 * and Special (none given), as Scar's jar listed them (logs/2026-12-27-16-15-45.log). Null when it gives nothing to go by.
 */
export function jarEffect(j: { section: string; type: string; str: string }): { use: 'healing' | 'fatigue' | 'mana' | 'curing' | 'enhancing' | 'poison'; text: string } | null {
  const str = j.str ? (JAR_STR[j.str] ?? j.str) : '';
  const how = (s: string) => str ? `${s}: ${str}` : s;
  if (j.section === 'restore') {
    if (j.type === 'health') return { use: 'healing', text: how('heals') };
    if (j.type === 'mana') return { use: 'mana', text: how('restores mana') };
    if (j.type === 'fatigue') return { use: 'fatigue', text: how('eases fatigue') };
  }
  if (j.section === 'enhance' && j.type) return { use: 'enhancing', text: how(JAR_STATS[j.type] ? `${JAR_STATS[j.type]} up` : `resists ${j.type}`) };
  if (j.section === 'poison') return { use: 'poison', text: how(`poisons${j.type ? ` (${j.type})` : ''}`) };
  if (/^cur/.test(j.section)) return { use: 'curing', text: how(`cures${j.type ? ` ${j.type}` : ''}`) };
  return null;
}

/**
 * What one use restored of a vital, on average over the uses that show it (each use's band, its middle): a fraction of
 * his maximum, or points when `maxOf` gives his maximum then. Uses taken at full or that ended worse say nothing; a
 * use that reached the top word or came in a fight only bounds it from below, and is left out of the average.
 */
export function observedAverage(uses: HerbUse[], vital: string, ladder: string[], maxOf?: (u: HerbUse) => number | undefined): { avg: number; uses: number; points: boolean } | null {
  const points = !!maxOf && uses.every(u => !!maxOf(u));
  const mids: number[] = [];
  for (const u of uses) {
    const b = band(u.before[vital], ladder), a = band(u.after[vital], ladder);
    if (!b || !a || u.fight || u.before[vital] === ladder[ladder.length - 1] || u.after[vital] === ladder[ladder.length - 1] || a[1] <= b[0]) continue;
    const m = points ? maxOf!(u)! : 1;
    mids.push(((Math.max(0, a[0] - b[1]) + (a[1] - b[0])) / 2) * m);
  }
  return mids.length ? { avg: mids.reduce((x, y) => x + y, 0) / mids.length, uses: mids.length, points } : null;
}
