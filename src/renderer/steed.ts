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

// ---- where his steed is, from what the game says anyway: nothing is asked.
// Ridden, he can't walk on without it ("Your swift chestnut horse refuses to go there." and he stays). Led, the game
// says "A swift chestnut horse comes galloping in from the south." after every room he walks into: in Scar's logs
// 1,426 times out of 1,428, and the two it wasn't said were the two times it was lost (it doesn't follow indoors into
// some halls, or through a spell that carries him off: no line says so), unnoticed for 109 and 66 rooms. So a room
// walked into with no such line after it is the steed left behind, in the room before. Dismounted or let go and
// walked away from, it stands where he left it.
export type SteedHow = 'riding' | 'leading' | 'standing' | 'left' | 'unknown';
export interface SteedWatch {
  how: SteedHow;
  /** Where it stands (standing, left). */
  roomId?: string;
  /** Led into a room and not yet seen to follow: the room it was last with him in, and when he walked on. */
  owed?: { from?: string; at: number };
  /** When he was made to lead it, on the way into a room: that room's own entry may be told of only just after. */
  led?: number;
  /** Ridden into the room he's in: where from, and when (the game may make him dismount and lead it as he walks in). */
  came?: { from?: string; at: number };
  /** It was left without his doing anything to leave it (it didn't follow). */
  behind?: boolean;
}
/** What a change calls for: it didn't follow ('behind'), or he walked away from it ('walked'). */
export type SteedEvent = 'behind' | 'walked';
const lost = (from: string | undefined): SteedWatch => ({ how: 'left', roomId: from, behind: true });

/** A line of the game's. `name` is the steed's ("swift chestnut horse"). */
export function steedWatchLine(s: SteedWatch, name: string, line: string, roomId: string | undefined, now = Date.now()): SteedWatch {
  const lc = line.replace(/^(?:>\s*)+/, '').trim().toLowerCase();
  if (lc === `you mount the ${name}.` || lc === `you are riding a ${name}.` || lc === `you are riding an ${name}.` || lc.includes(`${name} with you riding on `)) return { how: 'riding' };
  // (made to dismount and lead it on the way into this room: it's owed here like any room walked into leading)
  if (lc === `you start leading the ${name}.`) return { how: 'leading', ...(s.came && now - s.came.at < 2000 ? { owed: s.came, led: now } : {}) };
  if (lc === `you stop leading the ${name}.`) return { how: 'standing', roomId };
  if (lc === `you dismount the ${name}.`) return { how: 'standing', roomId, ...(s.came ? { came: s.came } : {}) };
  // (it came after him: "A swift chestnut horse comes galloping in from the south.")
  if (s.how === 'leading' && s.owed && new RegExp(`^(?:an?|the) ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (?:comes |arrives|trots|walks|gallops|follows)`).test(lc)) return { how: 'leading' };
  return s;
}
/** He walked from one room into another. */
export function steedWatchEntered(s: SteedWatch, from: string | undefined, to: string, now: number): { state: SteedWatch; event?: SteedEvent } {
  // (a gate ridden up to at speed: "You start leading…" comes before the room is known to have changed, so this is the
  // room it's owed in, not one it failed to follow into. Three false alarms at Pelargir's, Harlond's and Anorien's gates,
  // each naming the room two back, 2026-12-31)
  if (s.how === 'leading' && s.led !== undefined && now - s.led < 300) return { state: { how: 'leading', owed: { from, at: now } } };
  if (s.how === 'leading') return s.owed ? { state: lost(s.owed.from), event: 'behind' } : { state: { how: 'leading', owed: { from, at: now } } };
  if (s.how === 'riding') return { state: { how: 'riding', came: { from, at: now } } };
  if (s.how === 'standing' && s.came && now - s.came.at < 2000) return { state: s }; // (dismounting on the way in: "start leading" follows)
  if (s.how === 'standing' && s.roomId !== to) return { state: { how: 'left', roomId: s.roomId ?? from }, event: 'walked' };
  if (s.how === 'left' && s.roomId === to) return { state: { how: 'standing', roomId: to } };
  return { state: s };
}
/** The link closed (he quit, or lost it): ridden or led, it stays where he was. Seen 2026-12-25: quit in the saddle, and the
 *  horse stood in that very room the next session. `roomId` is the room he was in. */
export function steedWatchClosed(s: SteedWatch, roomId: string | undefined): SteedWatch {
  if (s.how === 'unknown' || s.how === 'left') return s;
  const at = s.how === 'leading' && s.owed ? s.owed.from : s.how === 'standing' ? s.roomId ?? roomId : roomId;
  return at ? { how: 'left', roomId: at } : { how: 'unknown' };
}
/** The stable master takes it back ("Let me relieve you of your steed."): it's no longer his. */
export const steedStabled = (line: string) => /\bLet me relieve you of your steed\b/i.test(line);
/** Time passing: led into a room and still not there five seconds on. */
export function steedWatchTick(s: SteedWatch, now: number): { state: SteedWatch; event?: SteedEvent } {
  return s.how === 'leading' && s.owed && now - s.owed.at > 5000 ? { state: lost(s.owed.from), event: 'behind' } : { state: s };
}
