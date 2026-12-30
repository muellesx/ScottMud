/**
 * What an herb is good for, read from examining it.
 *
 * An herb shows one of two descriptions (std/herb.c long_description): its identified one once Scar's herbalism is at
 * least the herb's identification difficulty (sys/formulas.h F_CAN_ID_HERB: id_diff <= herbalism), else its
 * unidentified one ("You do not know what it is for."). Identified, its true name also works as a word for it, and
 * the qarraba's listing puts that name in brackets ("[horsetail] gritty slender stalk"). So an herb that wasn't
 * identified is worth examining again whenever his herbalism improves.
 *
 * The game never states an herb's effect: sys/herb.h has five types (healing, enhancing, poisoning, curing, special),
 * set in the herb's code (domains, not in the mudlib), and only the identified description's words hint at which.
 * This reads those words; it is a reading of prose, not the game's own figure, and says which sentence it went by.
 */

export type HerbUse = 'healing' | 'fatigue' | 'mana' | 'curing' | 'enhancing' | 'quest' | 'poison' | 'other' | 'unknown';

/** The panel's groups, in order, with what each means (the type names are sys/herb.h's). */
export const HERB_GROUPS: { use: HerbUse; label: string; about: string }[] = [
  // (HERB_HEALING restores one of three, each its own herb (lib/herb_support.c: heal_hp, add_mana, add_fatigue), so apart)
  { use: 'healing', label: 'Health', about: 'Restores hit points (HERB_HEALING: heal_hp; "You feel healthier.").' },
  { use: 'fatigue', label: 'Fatigue', about: 'Restores fatigue, letting him go on walking and fighting (HERB_HEALING: add_fatigue; "You feel less tired.").' },
  { use: 'mana', label: 'Mana', about: 'Restores mana (HERB_HEALING: add_mana; "You feel mentally healthier.").' },
  { use: 'curing', label: 'Curing', about: 'Cures poison or an ailment (HERB_CURING).' },
  { use: 'enhancing', label: 'Enhancing', about: 'Raises a stat, skill or sense for a while (HERB_ENHANCING).' },
  // (kept for someone, not used: an open quest wants it, or the player put it here, saskatoon for the old man near
  // Solace, 2026-12-27)
  { use: 'quest', label: 'Quest items', about: 'Kept for a quest, not to be used: one an open quest asks for, or one you put here.' },
  { use: 'other', label: 'Other uses', about: 'Identified, but its description names no healing, curing or enhancing use (HERB_SPECIAL, or a herb for cooking or trade).' },
  { use: 'poison', label: 'Poisonous', about: 'Its description warns it is poisonous (HERB_POISONING): not to be eaten.' },
  { use: 'unknown', label: 'Not identified', about: "Scar's herbalism is below what it takes to know it. Each is examined again when his herbalism improves." },
];

/** What examining an herb said, kept with how good his herbalism was then. */
export interface HerbInfo {
  text: string;
  identified: boolean;
  /** Its true name ("cranberry"), when the description or the qarraba's brackets give it. */
  trueName?: string;
  use: HerbUse;
  /** The sentence the use was read from. */
  why?: string;
  /** His herbalism's revision when examined (Supplies herbalismRev): unidentified, it's due again when this moves on. */
  rev: number;
  /** Told by someone who knows herbs (shown to them), not his own knowing: who ("the mysterious dark-eyed female human"). */
  told?: string;
  at: string;
}

const UNIDENTIFIED = /\b(?:do not|don't|cannot|can't) (?:know|tell|say|recogni[sz]e) (?:what|if|whether)\b|\bunknown\b|\bnot sure what\b|\bno idea what\b|\b(?:looks|seems) like an? ordinary\b/i;
// (a cure first: "cures poison" is a cure, not a poison)
const RULES: [Exclude<HerbUse, 'unknown' | 'other'>, RegExp][] = [
  ['curing', /\b(?:cur(?:e|es|ing)|antidote|against (?:poison|venom|disease)|counter(?:s|act)|neutrali[sz]|cleans(?:e|es|ing)|purif|remed(?:y|ies)|reliev|relief|sooth|eases?\b|fevers?|disease|infection|illness|sickness|ailment|nausea|cough|colds?\b|urinary|digest|stomach|toothache|headache)/i],
  // (mindleech, Scar's qarraba: "the power to drain the power out of the minds of wizards and sages")
  ['poison', /\b(?:poison(?:ous)?|toxic|venomous|deadly|lethal|fatal|harmful|do not eat|never be eaten|dangerous (?:to eat|if eaten)|drains? (?:the )?(?:power|mana|energy|strength)(?: out)? of)\b/i],
  // (the three kinds of healing apart: fatigue and mana before health, so "restores a weary soul" isn't read as hit points)
  ['fatigue', /\b(?:vigou?r|refresh(?:es|ing)?|fatigue|tired(?:ness)?|weary|weariness|stamina|energy|exhaust(?:ed|ion)?|endurance)\b/i],
  // (the mind restored, not sharpened: handasse "speed[s] the processes of the mind" is a stat's raise, below)
  ['mana', /\b(?:mana|spell ?power|magical (?:strength|power|energy)|(?:restor|refresh|clear|renew)\w* (?:the |your |one's |a )?(?:weary )?(?:mind|mental))\b/i],
  // (yarrow: "famous for its medicinal uses for strengthening the sick and weak of body"; willow bark "some medicinal
  // value when chewed": a healer's herb, not a stat's)
  ['healing', /\b(?:heal(?:s|ing)?|wounds?|cuts?|bleeding|restor(?:e|es|ing)|mend(?:s|ing)?|recover|regain|health|medicinal|the sick\b|weak of body)\b/i],
  ['enhancing', /\b(?:perceptive|perception|awareness|aware|knowledge|knowledgeable|processes of the mind|strength|strengthen(?:ing|s|ed)?|stronger|dexterous|nimble|clever(?:er)?|courage|brave(?:ry)?|wisdom|wiser|intelligen(?:t|ce)|alert(?:ness)?|keen(?:er)?|sharpen|senses?|eyesight|vision|see in the dark|quick(?:er|ness)|speed|agil(?:e|ity)|dexterity|endurance|resist(?:ance)?|protect(?:s|ion)?|invisib)\b/i],
];
const PLAIN = /^(?:an?|some|kind|sort|of|bit|piece|very|rather|quite|looking|uncommon|rare|curious|elongated|ordinary|plain|small|little|tiny|large|big|long|short|slender|thin|thick|strange|odd|common|dried|fresh|green|red|blue|brown|black|white|yellow|orange|purple|grey|gray|pale|dark|bright|spotted|striped)$/;
/** A sentence that talks of what it does, not of how it looks or where it grows. */
const ABOUT_USE = /\b(?:said|used|useful|uses?|believed|known|thought|helps?|good for|effect|propert(?:y|ies)|medicin|cure|heal|remedy|eaten|chew|brew|tea|potion|poison|toxic|deadly|gives?|grants?|makes? (?:you|one|the)|will\b)/i;

/**
 * Reads an herb's examine: identified or not, its true name, and what it's for. `listed`: the herb is in the qarraba's
 * listing, which brackets the true name of every herb he can identify, so one listed without a bracket isn't
 * identified, whatever its description's first words look like ("This is a very large berry"). `short`: the herb's
 * own short name, whose words are how it looks, not what it is.
 */
export function readHerb(text: string, bracketName?: string, opts: { listed?: boolean; short?: string } = {}): Omit<HerbInfo, 'rev' | 'at'> {
  const t = text.replace(/\s+/g, ' ').trim();
  if (opts.listed && !bracketName) return { text, identified: false, use: 'unknown' };
  const own = new Set((opts.short ?? '').toLowerCase().split(/[\s-]+/).filter(Boolean));
  // (its name where the text gives it outright, "known as flameroot", "is called kuko", before "This is a very valuable
  // herb, …" is read as one)
  const knownAs = /\b(?:known as|is called|called the|called) (?:an? |the )?([A-Za-z' -]{3,30}?)(?=[,.!]|\s+(?:and|as|which|but|in|for)\b)/.exec(t)?.[1]?.trim().toLowerCase();
  // ("A yarrow! This is one of the jewels…", "A sparkweed! This weed…")
  const hailed = /^An? ([a-z' -]{3,30})!/i.exec(t)?.[1]?.trim().toLowerCase();
  const named = knownAs ?? hailed ?? /^This is (?:an? |the )?([a-z' -]{3,40}?)(?:,| leaf| berry| root| flower| plant| herb| mushroom| moss| bark| stalk| seed)?[,.]/i.exec(t)?.[1]?.trim().toLowerCase();
  // ("This is a small red berry." names nothing: only words for how it looks)
  const plain = !!named && named.split(/\s+/).every(w => PLAIN.test(w) || own.has(w) || w.split('-').every(x => own.has(x)));
  const identified = !!bracketName || (!UNIDENTIFIED.test(t) && !!named && !plain);
  const trueName = bracketName?.toLowerCase() ?? (identified ? named : undefined);
  if (!identified) return { text, identified, trueName, use: 'unknown' };
  const sentences = t.split(/(?<=[.!?])\s+/);
  // ("It is not poisonous, but…", "non-toxic": a denial isn't a warning)
  // (handasse: "Even though it looks quite poisonous it can be eaten without any harm": a look, and a denial)
  const NOT_POISON = /\b(?:(?:not|isn't|is not|never|nor|hardly|non-?)\s*(?:at all\s+|very\s+|really\s+)?|(?:looks?|seems?|appears?)\s+(?:\w+\s+)?)(?:poison(?:ous)?|toxic|deadly|lethal|fatal|harmful|dangerous)\b/gi;
  const HARMLESS = /\bwithout (?:any )?harm\b|\bharmless\b|\bsafe to eat\b/i;
  for (const [use, re] of RULES) {
    const s = sentences.find(x => re.test(use === 'poison' ? x.replace(NOT_POISON, '') : x) && ABOUT_USE.test(x) && !(use === 'poison' && HARMLESS.test(x)));
    if (s) return { text, identified, trueName, use, why: s };
  }
  return { text, identified, trueName, use: 'other' };
}

/** "[horsetail] gritty slender stalk" → "horsetail" (the qarraba's listing names what he can identify). */
export function bracketName(listed: string): string | undefined { return /^\[([^\]]+)\]/.exec(listed.trim())?.[1]?.trim(); }

/**
 * The stat a herb's description says it raises, if it names one ("It is said to be strengthening when eaten"): its
 * test, where meditating reads the stats, is offered on these and on herbs seen to raise one.
 */
export function herbStat(text: string): 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'discipline' | null {
  const t = text.toLowerCase();
  if (/\b(?:strength|strengthen(?:ing|s|ed)?|stronger)\b/.test(t)) return 'strength';
  if (/\b(?:dexterity|dexterous|nimble|agil(?:e|ity))\b/.test(t)) return 'dexterity';
  if (/\b(?:constitution|hardier|toughness)\b/.test(t)) return 'constitution';
  if (/\b(?:intelligen(?:t|ce)|clever(?:er)?|brighter|smarter)\b/.test(t)) return 'intelligence';
  if (/\b(?:wisdom|wiser)\b/.test(t)) return 'wisdom';
  if (/\b(?:courage|courageous|brave(?:ry)?|discipline)\b/.test(t)) return 'discipline';
  return null;
}

// ---- herbs that look alike. Two herbs can have one short name ("brown broad-headed mushroom" is both astaldo and
// tyelka), so a find names only a look. The names he knows for a look are the listing's brackets; the examine of the one
// in his hand says which of them it is. A herb known apart is written the listing's way, "[tyelka] brown broad-headed
// mushroom", wherever it's kept.

/** How a herb looks: its short name without the bracket. */
const lookOf = (name: string) => name.replace(/^\[[^\]]*\]\s*/, '').trim().toLowerCase();

/**
 * The names the listing has given for one look, each once: the listing cuts long names short ("three-leaf clove",
 * "hellebore stinkw"), and the cut one is the same herb as the whole.
 */
export function namesForLook(look: string, listed: Iterable<string>): string[] {
  const out: string[] = [], k = lookOf(look);
  for (const n of listed) { const b = bracketName(n)?.toLowerCase(); if (b && lookOf(n) === k && !out.includes(b)) out.push(b); }
  return out.filter(a => !out.some(b => b !== a && b.startsWith(a) && a.length >= 14));
}

/**
 * Which of those herbs a description is of: the one named whole in it ("known as Tyelka"; the first named, when it
 * mentions another), else the one with a word of its own there that no other has ("This little red strawberry…" is the
 * wild strawberry). Undefined when it names none of them, or can't tell.
 */
export function whichHerb(look: string, text: string, names: string[]): string | undefined {
  const t = text.toLowerCase().replace(/\s+/g, ' ');
  const at = (w: string) => { const m = new RegExp(`(?<![a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).exec(t); return m ? m.index : -1; };
  const whole = names.map(n => ({ n, i: at(n) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i || b.n.length - a.n.length);
  if (whole.length) return whole[0].n;
  const seen = new Set(lookOf(look).split(/[\s-]+/));
  const own = names.filter(n => n.split(/[\s-]+/).some(w => w.length > 3 && !seen.has(w) && !names.some(o => o !== n && o.split(/[\s-]+/).includes(w)) && at(w) >= 0));
  if (own.length === 1) return own[0];
  // (the only herb known to look so: its kind named is enough)
  return names.length === 1 && at(names[0].split(/\s+/).pop()!) >= 0 ? names[0] : undefined;
}

/** A herb as shown: "[tyelka] brown broad-headed mushroom" is "tyelka (brown broad-headed mushroom)". */
export function herbLabel(name: string): string { const b = bracketName(name); return b ? `${b} (${lookOf(name)})` : name; }

/**
 * Whether a room only may grow herbs: it answered "You search everywhere, but find no herbs." and none was ever found.
 * A room whose list of herbs is empty says the same (std/room/description.c search_for_herbs), so it takes a find, or
 * the player's word, to be sure.
 */
export function herbsOnlyPossible(r: { herbs?: { spot: 'spot' | 'none'; found?: Record<string, unknown>; by?: string } } | null | undefined): boolean {
  const h = r?.herbs;
  return h?.spot === 'spot' && h.by !== 'player' && !Object.keys(h.found ?? {}).length;
}

/**
 * Whether a command searches for any herb at all: only then does "nothing special" say the room has none. Named
 * ("search here for vallenwood blossom") it may say only that this one isn't here, and "for herb" got it in a room
 * where "for herbs" found one 12 seconds later (2026-12-20).
 */
export function searchesAllHerbs(cmd: string, aliases: string[] = []): boolean {
  const c = cmd.trim().toLowerCase().replace(/\s+/g, ' ');
  return aliases.includes(c) || /^search (?:here )?for herbs$/.test(c);
}
