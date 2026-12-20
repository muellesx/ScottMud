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
