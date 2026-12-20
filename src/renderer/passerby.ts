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
  return /^[A-Z][\w'-]*(?:,?\s+[\w'-]+){0,7}?\s+(?:arrives?|leaves?|has arrived|has left|wanders? (?:in|off|away)|enters|departs|flees|panics)(?:\s+[\w'-]+){0,5}\s*[.!]?$/.test(t);
}
