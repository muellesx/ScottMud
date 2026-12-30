/**
 * Scar's spells and the components each takes. Spells are guild code (the Academy of Elemental Arts), not in the
 * mudlib, so all of this is read from what the game says, as seen in Scar's logs:
 *   - "spells" lists each spell with its components in brackets:
 *       hydrokine       Hurl icicles at your enemy (tooth, frosty raspberry)
 *       petifrago       Shatter component gems
 *   - its help scroll ("help academic hydrokine", named by "You have learned the hydrokine spell. See <help academic
 *     hydrokine> …") has "Spell Type:", "Target:" and "Components: Raspberry (herb) and Tooth (leftover)".
 * A combat spell is one whose target is an enemy.
 */
import { singular } from './plural';

export interface Spell {
  name: string;
  desc: string;
  /** As "spells" names them ("tooth", "frosty raspberry", "silver coin"). */
  components: string[];
  /** From its help scroll: "Instant", "Enemy", and what kind of thing each component is ("tooth": "leftover"). */
  type?: string;
  target?: string;
  kinds?: Record<string, string>;
  /** The help topic that has its scroll ("academic hydrokine"). */
  help?: string;
  /** A command that readies it, when the game asks for that first ("afocus": "it does require you to become
   * elementally focused (<afocus>)"): from its scroll, or learnt from a cast refused for want of it. */
  prep?: string;
}

const LIST_LINE = /^([a-z]+)\s{2,}(\S.*?)(?:\s+\(([^)]*)\))?\s*$/;

/** The reply to "spells": each spell, its description and its components. Null when it isn't such a list. */
export function parseSpellList(reply: string): Pick<Spell, 'name' | 'desc' | 'components'>[] | null {
  const out: Pick<Spell, 'name' | 'desc' | 'components'>[] = [];
  for (const raw of reply.split('\n')) {
    const l = raw.replace(/^(?:>\s*)+/, '').trimEnd();
    if (!l.trim()) continue;
    const m = LIST_LINE.exec(l);
    if (!m) return out.length ? out : null; // (anything else ends it: the list is the whole reply)
    out.push({ name: m[1], desc: m[2].trim(), components: (m[3] ?? '').split(/,\s*/).map(c => c.trim().toLowerCase()).filter(Boolean) });
  }
  return out.length ? out : null;
}

/** A spell's help scroll: its type, its target and the kind of each component. Null when it isn't one. */
export function parseSpellHelp(text: string): Pick<Spell, 'type' | 'target' | 'kinds' | 'prep'> | null {
  const field = (k: string) => new RegExp(`\\|?\\s*${k}:\\s+(.+?)\\s*\\|?\\s*$`, 'im').exec(text)?.[1]?.replace(/\s{2,}.*$/, '').trim();
  const type = field('Spell Type'), target = field('Target'), comps = field('Components');
  if (!type && !target) return null;
  const kinds: Record<string, string> = {};
  for (const m of (comps ?? '').matchAll(/([A-Za-z' -]+?)\s*\(([a-z ]+)\)/g)) kinds[m[1].trim().replace(/^(?:and\s+)/i, '').toLowerCase()] = m[2].trim();
  // (the scroll's text, its borders taken off and its lines run together)
  const flat = text.split('\n').map(l => l.replace(/^[\s|\\/]+|[\s|\\/]+$/g, '')).join(' ').replace(/\s+/g, ' ');
  const prep = /\brequires? you to [^.<]*?\(?<(\w+)>\)?/i.exec(flat)?.[1]?.toLowerCase();
  return { type, target, kinds, ...(prep ? { prep } : {}) };
}

/** "You have learned the hydrokine spell. See <help academic hydrokine> …": the spell and its help topic. */
export function learnedLine(line: string): { name: string; help?: string } | null {
  const m = /You have learned the (\w+) spell\.(?:\s*See <help ([\w ]+)>)?/i.exec(line);
  return m ? { name: m[1].toLowerCase(), help: m[2]?.trim().toLowerCase() } : null;
}

/** A spell to cast in a fight: its target is an enemy (or, before its scroll is read, its description says so). */
export const isCombatSpell = (s: Spell) => s.target ? /\b(?:enemy|enemies|foe)\b/i.test(s.target) : /\b(?:enemy|enemies|foe|foes)\b/i.test(s.desc);

/**
 * Whether a thing is this component: its name ends in the component's words ("orc tooth", "seven orc teeth" for
 * "tooth"), or its true name is it (an herb's, from the qarraba's brackets: "[frosty raspberry] frosty red berry").
 */
export function isComponent(comp: string, name: string, trueName?: string): boolean {
  const c = comp.toLowerCase().trim();
  const one = (n: string) => {
    const w = n.toLowerCase().replace(/^\[[^\]]*\]\s*/, '').replace(/\s*\(.*?\)\s*$/, '').trim().split(/\s+/);
    w[w.length - 1] = singular(w[w.length - 1]);
    const s = w.join(' ');
    return s === c || s.endsWith(` ${c}`);
  };
  const br = /^\[([^\]]+)\]/.exec(name.trim())?.[1];
  return one(name) || (!!br && one(br)) || (!!trueName && one(trueName));
}

// ---- gem shards. Academy spells that take a "gem shard" (lithodermu's onyx shard, pyrofosti's quartz shard) need a
// whole gem shattered first by petifrago (its scroll: "Target: Spell gems upon the ground", "allows you to shatter the
// gems into gem shards"). Guild code, not mudlib: all of this is from Scar's logs of 2026-12-20 and 2026-12-22.
//   drop the gem, "cast petifrago": "You draw upon your inner reserves as you focus on a black onyx upon the ground."
//   then "A brilliant burst of light … shattering noise from a black onyx." / "As the light fades, you see seven black
//   onyx shards in their place." With nothing there: "You don't find anything on the ground that you can use
//   petifrago upon." One onyx made seven shards; five dropped together made ten in all: one gem a cast.
// Shards won't go in the qarraba ("The seven black onyx shards does not belong in the qarraba."); a purse holds them
// ("put shards in purse", open: "16 black onyx shards can't be put in a closed container.").

/** A gem shard, by name ("black onyx shard", "17 black onyx shards"). */
export const isShard = (name: string) => /\bshards?$/i.test(name.trim());
/** A purse (or scrip) that holds his shards. */
export const SHARD_BOX = /\b(?:purse|scrip)\b/i;
/** The spell that shatters gems on the ground into shards: its target, from its scroll. */
export const isShatterSpell = (s: Pick<Spell, 'target' | 'desc'>) => /\bgems?\b.*\bground\b/i.test(s.target ?? '') || /^shatter\b.*\bgems?\b/i.test(s.desc);
/** Whether a whole gem shatters into this shard component ("black onyx" makes "onyx shard"). */
export function gemMakes(gem: string, comp: string): boolean {
  if (isShard(gem) || !isShard(comp)) return false;
  const src = comp.toLowerCase().replace(/\s*shards?$/, '').trim();
  const w = gem.toLowerCase().trim().split(/\s+/);
  w[w.length - 1] = singular(w[w.length - 1]);
  const g = w.join(' ');
  return g === src || g.endsWith(` ${src}`);
}
/** "As the light fades, you see seven black onyx shards in their place.": what the gem became. */
export const shatterLine = (l: string) => /^As the light fades, you see (.+?) in their place\.$/.exec(l.trim())?.[1] ?? null;
/** "You don't find anything on the ground that you can use petifrago upon.": nothing to shatter. */
export const nothingToShatter = (l: string) => /^You don't find anything on the ground that you can use \w+ upon\.$/.test(l.trim());

/**
 * A line about a special being cast or ready again, and which spell it is. Two guilds' wordings:
 *   - the Academy's (Scar's log, 2026-12-20) name the spell: "…feel ready again to invoke the powers of cheiropoto.",
 *     "You do not feel ready yet to call upon the powers of cheiropoto."
 *   - the School's (2026-12-29) say it by its title: "You feel ready to cast prismatic spray again."; a cast begins
 *     "You close your eyes and begin reciting from memory powerful words of magic, 'Bakmada Ingis!'". Its refusal
 *     while a spell recovers hasn't been seen: the wording here is a guess, and nothing depends on it.
 */
export function specialLine(line: string, spells: Pick<Spell, 'name' | 'desc'>[]): { name: string; is: 'ready' | 'notyet' | 'begun' } | null {
  const l = line.replace(/^(?:>\s*)+/, '').trim();
  const find = (said: string) => {
    const w = said.toLowerCase().trim(), word = w.replace(/[^a-z]/g, '');
    return spells.find(s => s.name === word || s.desc.toLowerCase().split(/\s+-\s+/)[0] === w)?.name;
  };
  const is = (m: RegExpExecArray | null, what: 'ready' | 'notyet' | 'begun') => { const name = m && find(m[1]); return name ? { name, is: what } : null; };
  return is(/\bfeel ready again to invoke the powers of (\w+)/i.exec(l), 'ready')
    ?? is(/^You feel ready to cast (.+?) again\.?$/i.exec(l), 'ready')
    ?? is(/\bdo not feel ready yet to call upon the powers of (\w+)/i.exec(l), 'notyet')
    ?? is(/^You (?:do not|don't|are not|aren't) (?:yet )?(?:feel )?ready (?:yet )?to cast (.+?)(?: again)?(?: yet)?[.!]?$/i.exec(l), 'notyet')
    ?? is(/^You close your eyes and begin reciting from memory\b.*'([^']+?)!?'/i.exec(l), 'begun');
}
