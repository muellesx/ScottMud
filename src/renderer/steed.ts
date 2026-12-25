/**
 * His steed's saddlebag as "hpack" lists it (a domain's command, Bree's stable: seen live 2026-12-25): a boxed table,
 * "| augmented mail hauberk | Torso | 2 |" under "| Name | Category | Qty. |", or "The leather saddlebag (open) is empty."
 * Null when the reply is neither.
 */
export function parseSaddlebag(reply: string): { bag?: string; contents: { name: string; count: number }[] } | null {
  const lines = reply.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim());
  const empty = lines.map(l => /^The (.+?)(?: \(open\))? is empty\.$/i.exec(l)).find(Boolean);
  const rows = lines.map(l => /^\|\s*(.+?)\s*\|\s*[\w ,'-]+?\s*\|\s*(\d+)\s*\|/.exec(l)).filter((m): m is RegExpExecArray => !!m && !/^name$/i.test(m[1]));
  if (!empty && !rows.length) return null;
  return { bag: empty?.[1].toLowerCase(), contents: rows.map(m => ({ name: m[1], count: +m[2] })) };
}

/** The three needs "hglance" reports, top to bottom on the card. */
export const STEED_NEEDS = ['tired', 'thirsty', 'hungry'] as const;
export type SteedNeed = typeof STEED_NEEDS[number];
/**
 * A line of "hglance": "Your steed is very thirsty." / "Your steed is not tired." (seen live 2026-12-25: not, plain and
 * very thirsty; not and plain hungry; not and extremely tired). The need and its word ("very thirsty").
 */
export function steedNeedLine(t: string): { need: SteedNeed; word: string } | null {
  const m = /^Your steed is ((?:[a-z]+ ){0,2}?)(tired|thirsty|hungry)\.$/i.exec(t.replace(/^(?:>\s*)+/, '').trim());
  if (!m) return null;
  return { need: m[2].toLowerCase() as SteedNeed, word: `${m[1]}${m[2]}`.toLowerCase().trim() };
}
/**
 * How well off it is for a need, 0-1 (1: not at all): the word before the need graded as the game's own modifiers go
 * (cmd/live/state.c: "a bit", "slightly", "somewhat" below the plain word, "quite", "very", "extremely" above it).
 * A modifier not seen before sits halfway.
 */
export function steedNeedFill(word: string): number {
  const mod = word.replace(/\s*(?:tired|thirsty|hungry)$/, '').trim();
  if (!mod) return 0.6;
  if (mod === 'not') return 1;
  if (/^(?:a bit|a little|slightly|somewhat|barely)$/.test(mod)) return 0.8;
  if (/^(?:quite|rather|fairly)$/.test(mod)) return 0.45;
  if (mod === 'very') return 0.3;
  if (/^(?:extremely|terribly|incredibly|utterly|completely)$/.test(mod)) return 0.08;
  return 0.5;
}
