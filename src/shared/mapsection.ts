// The game's own map sections. Genesis keeps an ASCII map for each part of the world (secure/map_central.c: a mapfile
// and a section in it), and a room that is on one says so: room.info carries its x, y on that map, and room.map
// sends the map's art whenever you step into a room on another one (std/player/getmsg_sec.c gmcp_room_map; a room
// on no map sends no x, y and leaves the last art standing, std/room/description.c). Rooms under the same art are
// one section, the game's own grouping of a place: what ScottMud's areas start from, and where mobs are told apart.

/** A section's id: a hash of its art (the same art is the same section; it carries no name of its own). */
export function sectionId(art: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < art.length; i++) { h ^= art.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return 's' + (h >>> 0).toString(36);
}

/** The name the art gives itself, where it has a banner ("====\nGONT LOWLANDS\n====") : "Gont Lowlands". */
/** Or a banner on one line ("-= PLAINS OF ABANASINIA =-"): "Plains of Abanasinia". */
export function sectionTitle(art: string): string | undefined {
  const m = /-=[ \t]*([A-Za-z][^=\n]{2,40}?)[ \t]*=-/.exec(art) ?? /={4,}[^\n]*\n((?:[^\n=]*\S[^\n=]*\n){1,2})[ \t]*={4,}/.exec(art)
    // a sign drawn as a slanted box: "____" over "/ Wilderness Southwest of Tyr /" (Athas, 2026-12-26)
    ?? /_{6,}[^\n]*\n[^\n]*\/[ \t]+([A-Za-z][A-Za-z ,'-]{2,40}?)[ \t]+\/[ \t]*(?:\n|$)/.exec(art)
    // or the name on a line of its own at the top, a blank line under it: "Great Salt Flat" (Athas, 2026-12-26)
    ?? /^[ \t]*\n?[ \t]*([A-Z][A-Za-z']*(?:[ ,-]+[A-Za-z][A-Za-z']*){0,5})[ \t]*\n[ \t]*\n/.exec(art);
  if (!m) return undefined;
  const words = m[1].split('\n').map(l => l.trim()).filter(Boolean).join(' ').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  if (!words || words.length > 40 || !/[A-Za-z]{3}/.test(words) || /[|{}~`\\<>@^_]/.test(words)) return undefined;
  return words.toLowerCase().replace(/(^|[\s(\/-])([a-z])/g, (_, a: string, c: string) => a + c.toUpperCase()).replace(/\b(Of|The|In|And|To)\b/g, w => w.toLowerCase()).replace(/^./, c => c.toUpperCase());
}
