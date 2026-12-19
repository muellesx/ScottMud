// The time of day where Scar is, and which shops that closes. Genesis has no single clock for the player to read:
// each domain keeps its own and says so in its outdoor descriptions ("It is night in Rohan.", "It is night in
// Pelennor.", "It is afternoon in the Shire"). Domains aren't in the mudlib (CLAUDE.md), so this is learned from
// play: every such line seen is kept, per region, for a while.
//
// Shops that close: a shop's door that turned Scar away saying so ("The shop is closed at night. Please come back
// in the morning." at both Edoras shops, seen live 2026-12-17), or its sign ("Open from dawn to dusk", Bendar's).
// Such a shop is closed while its region's last word is a night word. Confirmed live: the Minas Tirith Arms
// Shoppe bought from Scar at night ("It is night in Pelennor"), so not every shop closes.

/** "It is <time> in <Region>", the way domains put it. The region must be a proper name ("this hidden camp" isn't one). */
const TIME = /\bIt is (?:now )?(early morning|late morning|morning|noon|midday|early afternoon|late afternoon|afternoon|early evening|late evening|evening|late night|midnight|night|dawn|dusk|daytime|day)(?:time)? (?:in|on|within|over|at) (?:the )?([A-Z][\w'-]*(?: (?:of )?[A-Z][\w'-]*)*)/;

/** The words that mean "closed at night" for a shop that says it closes at night. */
const NIGHT = new Set(['night', 'midnight', 'late night']);
export const isNight = (word: string | null | undefined) => !!word && NIGHT.has(word);

/** The time of day and the region a line names, if it names them. */
export function readTime(text: string): { word: string; region: string } | null {
  const m = TIME.exec(text);
  return m ? { word: m[1].toLowerCase(), region: m[2] } : null;
}

/** A refusal or sign that says the place keeps hours: closed at night. */
export function closesAtNight(text: string): boolean {
  return /\bclosed (?:at|for the|during the) night\b|\bcome back (?:in the morning|tomorrow|at dawn)\b|\bopen from dawn (?:to|till|until) dusk\b|\bonly open (?:during|in) the day\b/i.test(text);
}

/** The last time of day seen in each region. A reading goes stale (the day moves on): after `maxAgeMs`, unknown. */
export class Daytime {
  private seen = new Map<string, { word: string; at: number }>();
  constructor(private clock: () => number = Date.now) {}
  /** A line of game text: kept if it gives the time somewhere. */
  line(text: string) {
    const t = readTime(text);
    if (t) this.seen.set(t.region, { word: t.word, at: this.clock() });
  }
  /** The time of day in a region now, or null if not seen lately. */
  now(region: string | null | undefined, maxAgeMs = 30 * 60_000): string | null {
    const s = region ? this.seen.get(region) : undefined;
    return s && this.clock() - s.at <= maxAgeMs ? s.word : null;
  }
}

type MapRoom = { id: string; desc?: string; exits: Record<string, string | null> };

/**
 * The region a room keeps time by: the one its own description names, else the nearest room's within a few steps
 * (a shop's own room seldom says; the street outside does).
 */
export function regionOf(roomId: string, rooms: Record<string, MapRoom>, steps = 4): string | null {
  const seen = new Set([roomId]);
  let ring = [roomId];
  for (let d = 0; d <= steps && ring.length; d++) {
    for (const id of ring) { const t = rooms[id]?.desc ? readTime(rooms[id].desc!) : null; if (t) return t.region; }
    const next: string[] = [];
    for (const id of ring) for (const to of Object.values(rooms[id]?.exits ?? {})) if (to && rooms[to] && !seen.has(to)) { seen.add(to); next.push(to); }
    // (exits are one-way in the data: rooms leading here count too)
    if (d === 0) for (const r of Object.values(rooms)) if (!seen.has(r.id) && Object.values(r.exits).includes(roomId)) { seen.add(r.id); next.push(r.id); }
    ring = next;
  }
  return null;
}

/** What a shop says, in its own description, that it buys: weapons and armour only, or everything but those. */
export function shopBuys(desc: string | undefined): 'weapons and armour only' | 'not weapons or armour' | null {
  if (!desc) return null;
  // (what it deals in, first: an armoury that sends you elsewhere "for items that are neither armours nor weapons"
  // is still an armoury)
  if (/\b(?:sell|buy)(?: or| and) (?:sell|buy) all kinds? of (?:weapons and armou?rs?|armou?rs? and weapons)\b|\bonly (?:buys? |deals? in |trades? in )?(?:weapons and armou?rs?|armou?rs? and weapons)\b/i.test(desc)) return 'weapons and armour only';
  if (/\bexcept (?:for )?weapons(?: and|,| or) armou?rs?\b|\bno weapons(?: and|,| or) (?:no )?armou?rs?\b/i.test(desc)) return 'not weapons or armour';
  return null;
}
