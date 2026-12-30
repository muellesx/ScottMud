/**
 * Scar's spellbook (the School of High Magic's). Guild code, not in the mudlib, so all of this is read from what the game
 * says, as seen in Scar's logs (2026-12-27-16-15-45.log):
 *   - "read spellbook" draws the book: a chapter per spell type, each with how many of it can be memorised, and the
 *     spells scribed in it, a "*" by those memorised:
 *         ||||   CANTRIPS:                  :    * 2 can be memorised *     ||||
 *         ||||   kampiunarcanis *           :    Read magic                 ||||
 *         ||||   ................           :    ................           ||||
 *         ||||   riyitchikohk               :    Fool's curse               ||||
 *   - "help sohm commands": spells, cast <spell>, abort spell, spelleffects, dispel <number>, read spellbook,
 *     memorise <spell>, unmemorise <spell>; "help sohm <spell>" has a spell's details.
 *   - memorising: "You memorise the spell suacovisp.", "You already have memorised the maximum number of cantrips.",
 *     "That spell doesn't seem to be in your spellbook to memorise." How often he may memorise is limited by his
 *     Arcane Focus skill and the spell's level ("help sohm spellbook"); unmemorising is at will.
 * "cast <spell> <target>" is the mudlib's (cmd/live/magic.c: the first word the spell, the rest its argument).
 */

export interface BookSpell { name: string; desc: string; memorised: boolean }
export interface BookChapter { name: string; max?: number; spells: BookSpell[] }
export interface Spellbook {
  /** When the book was last read (ISO). */
  at: string;
  chapters: BookChapter[];
  /** When he last memorised a spell (ISO): Arcane Focus limits how often. */
  lastMemorised?: string;
  /** A spell's details, from "help sohm <spell>" (the scroll's text, its borders kept). */
  help?: Record<string, string>;
  /** Spells the game asked a target for ("What do you wish to target?") when cast without one. */
  asked?: Record<string, true>;
  /** What each does, kept while it isn't memorised: its line in the "spells" list, or what its runes said (spelltips.ts). */
  about?: Record<string, string>;
  /** What each has been seen to do as it was cast (spelltips.ts). */
  seen?: Record<string, import('./spelltips').Seen>;
}

/**
 * What a spell is cast at, from the "Target:" line of its details (the Academy's scrolls have "Target: Enemy",
 * logs 2026-12; the School's are read the same way): an object, a living thing, himself, or not known.
 */
export function targetKind(target?: string): 'object' | 'living' | 'self' | undefined {
  if (!target) return undefined;
  const t = target.toLowerCase();
  if (/\b(?:object|item|thing|weapon|armou?r|wand|staff|scroll|gem|container|herb|potion)s?\b/.test(t)) return 'object';
  if (/\b(?:enemy|living|creature|being|person|player|npc|other|ally|friend|target)s?\b/.test(t)) return 'living';
  if (/\b(?:self|caster|you)\b/.test(t)) return 'self';
  return undefined;
}

/** For an object target, the kind of thing it takes, by the Codex's slot ("Target: Weapon"), or any. */
export function objectSlot(target?: string): 'weapon' | 'armour' | undefined {
  const t = (target ?? '').toLowerCase();
  return /\bweapons?\b/.test(t) ? 'weapon' : /\barmou?rs?\b/.test(t) ? 'armour' : undefined;
}

const ROW = /^\s*\|{3,4}\s+(.*?)\s+:\s+(.*?)\s+\|{3,4}\s*$/;

/** The reply to "read spellbook", or null when it isn't one. */
export function parseSpellbook(reply: string, at = new Date().toISOString()): Spellbook | null {
  if (!/Scribed Spells/.test(reply)) return null;
  const chapters: BookChapter[] = [];
  for (const raw of reply.split('\n')) {
    const m = ROW.exec(raw.replace(/^(?:>\s*)+/, '').replace(/\t/g, '    '));
    if (!m) continue;
    const [left, right] = [m[1].trim(), m[2].trim()];
    const ch = /^([A-Z][A-Z ]+):$/.exec(left);
    if (ch) {
      const max = /\*\s*(\d+) can be memori[sz]ed\s*\*/i.exec(right);
      chapters.push({ name: ch[1].trim().toLowerCase(), max: max ? Number(max[1]) : undefined, spells: [] });
      continue;
    }
    const sp = /^([a-z]+)(\s*\*)?$/.exec(left);
    if (sp && chapters.length && !/^\.+$/.test(left)) chapters[chapters.length - 1].spells.push({ name: sp[1], desc: right.replace(/^\.+$/, ''), memorised: !!sp[2] });
  }
  return chapters.length ? { at, chapters } : null;
}

/** How many of a chapter's spells are memorised. */
export const memorisedIn = (c: BookChapter) => c.spells.filter(s => s.memorised).length;

/** "You memorise the spell suacovisp.": the spell. */
export function memorisedLine(line: string): string | null {
  return /^(?:>\s*)*You memori[sz]e the spell (\w+)\./i.exec(line.trim())?.[1]?.toLowerCase() ?? null;
}

/** A refusal to memorise, said plainly for the panel (null: not one). */
export function memoriseRefusal(reply: string): string | null {
  const full = /You already have memori[sz]ed the maximum number of ([a-z ]+?)s?\./i.exec(reply);
  if (full) return `Every ${full[1].toLowerCase()} slot is taken: unmemorise one first.`;
  if (/doesn't seem to be in your spellbook to memori[sz]e/i.test(reply)) return 'That spell isn\'t in the spellbook (use the one-word name, e.g. suacovisp).';
  return null;
}

/** The spell's name as a command takes it: one word ("Suaco Visp" is "suacovisp", as the game memorised it). */
export const spellWord = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '');
