// What a quiet check's reply lets through: someone passing by is still shown while ScottMud's own check is hidden.
/**
 * Someone coming or going ("The lithe saurian leaves north.", "A goblin arrives from the west."): a short line, the
 * movement word among its first words and little after it. A description that merely has "leaves" in it ("The dry
 * leaves are used to brew a delicious tea." in a herb's) isn't one.
 */
export function isPasserBy(t: string): boolean {
  if (!/^[A-Z]/.test(t) || /^You\b/.test(t) || t.length > 140 || /:\s*$/.test(t)) return false;
  // ("This is a handful of mint leaves.": a description says what something is before the word)
  if (/^[A-Z][^.!?]*?\b(?:is|are|was|were)\b[^.!?]*\b(?:arrives?|leaves?|enters|departs)\b/.test(t)) return false;
  // ("The wizened elderly female hobbit places ten green leaves in a pouch.": a herbalist buying them, 2026-12-30)
  if (/^(?:The|An?) [^.!?]*\b(?:places|puts) [^.!?]+ in(?:to)? (?:an?|the|his|her|its) /.test(t)) return false;
  if (movedLine(t)) return true; // (any mob's own movement word: "lopes southeast")
  return /^[A-Z][\w'-]*(?:,?\s+[\w'-]+){0,7}?\s+(?:arrives?|leaves?|has arrived|has left|wanders? (?:in|off|away)|enters|departs|flees|panics)(?:\s+[\w'-]+){0,5}\s*[.!]?$/.test(t);
}

/**
 * Someone moving in or out of the room, by the shape std/living/move.c gives the line: its name, its own movement
 * word (m_out, "leaves" by default, a domain's own for its mobs: "lopes", "stomps"), maybe "sneaking", and the way
 * ("The grouchy dark-eyed orc lopes southeast."); coming in, m_in and where from ("A friendly muscular female elf
 * arrives from the west."). The name as the line gives it, with its article.
 */
const WAY = '(?:north|south|east|west|northeast|northwest|southeast|southwest|up|down|in|out|inside|outside)';
const NOT_MOVING = /^(?:looks|stares|glances|points|gazes|turns|nods|waves|shouts|gestures|peers|sniffs|smiles|grins|spits|growls|bows|motions|leans|squints|frowns|says|asks)$/;
export function movedLine(t: string): { who: string; dir: 'in' | 'out' } | null {
  if (/^You\b/.test(t) || !/^[A-Z]/.test(t)) return null;
  // (a steed's m_in is two words and "in": "A haughty sorrel horse comes galloping in from below.", "… comes galloping in.")
  let m = new RegExp(`^(.+?) ([a-z]+s)(?: sneaking)? (?:in )?from (?:the )?(?:${WAY}|[a-z]+(?: [a-z]+)?)\\.?$`).exec(t);
  if (m && !NOT_MOVING.test(m[2])) return { who: m[1], dir: 'in' };
  // (two words and "in", only from a way or with none: "A faint clicking sound is coming from this object." isn't one)
  if (t.length <= 100) {
    m = new RegExp(`^(.+?) ([a-z]+s) [a-z]{3,}ing in(?: from (?:the )?(?:${WAY}|above|below))?\\.?$`).exec(t);
    if (m && !NOT_MOVING.test(m[2]) && !/^(?:is|was|has)$/.test(m[2])) return { who: m[1], dir: 'in' };
  }
  m = /^(.+?) (arrives|has arrived)(?: sneaking)?\.?$/.exec(t);
  if (m) return { who: m[1], dir: 'in' };
  m = new RegExp(`^(.+?) ([a-z]+s)(?: sneaking)? ${WAY}\\.?$`).exec(t);
  if (m && !NOT_MOVING.test(m[2])) return { who: m[1], dir: 'out' };
  return null;
}
