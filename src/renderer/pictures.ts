// The room panel's picture: painted by Google Gemini from the room's text, only when the player asks,
// saved by the main process, and shown again whenever that room is selected.
//
// Views: a room is painted in first person, looking the way you walk in. A room with up to four ways in
// has a view for each ("roomId|north": walked in northward, looking on north); a room with more, or none
// known, has one wide view ("roomId"). The view shown is the one for the way Scar came in. Pictures are
// reused wherever the scene is the same for play: a near-identical room's view of the same facing.

import type { ClientApi, PictureSettings } from '../shared/types';
import { DEFAULT_PICTURES } from '../shared/types';
import { Room, roomTitle, normalizeDir, exploreStatus } from './mapper';

export interface PictureDeps {
  /** A picture's link no longer kept here: its bytes can go (app.ts picUrlDone). */
  release?: (url: string) => void;
  mud: ClientApi;
  settings(): PictureSettings | undefined;
  /** The room the panel shows now. */
  shown(): Room | null;
  notice(text: string): void;
  /** Every room on the map (to look for a near-identical one that already has a picture). */
  rooms(): Room[];
  /** The picture to paint behind the map (null = none). */
  background(img: HTMLImageElement | null): void;
  /** Where to start painting a group of rooms: an area's anchor; a stretch's rooms by its ends (and its anchor). */
  starts?(group: string, rooms: Room[]): string[];
  /** The way Scar walked into this room (normalized: "north", "enter gate"), when he's in it and that's known. */
  facing?(r: Room): string | undefined;
  /** A room by its id (the rooms next door, to get their pictures ready). */
  room?(id: string): Room | undefined;
  /** Get a picture ready to be the map's background (its blurred ground made now, not when it's shown). */
  prepare?(img: HTMLImageElement): void;
  /** A map area's name (null: no such area any more). */
  areaName?(id: string): string | null;
  /** The art style guide of the area a room is in (its map area, else its zone; written by Claude in /maintain), keyed by artGroup, and the room that sets its look. */
  area?(r: Room): { zone: string; guide: string; anchor?: string } | undefined;
}

/** Which art group a room is painted with: its area ("area:a3") if it's in one, else its zone. */
export const artGroup = (r: Room): string | undefined => (r.areaId ? `area:${r.areaId}` : stretchGroup?.(r) ?? r.zone);
/** The stretch a room in no area is painted with ("stretch:<id>"), set by the app (it knows the map). */
let stretchGroup: ((r: Room) => string | undefined) | null = null;
export function setStretchGroup(f: (r: Room) => string | undefined) { stretchGroup = f; }

/** What a room's picture is painted with besides its own text: its area's look, what's around it, pictures to match. */
export interface PaintContext {
  guide?: string; around?: string; refs?: string[];
  /**
   * The first-person walk: the room one step back (toward the area's anchor) and the way taken from it to
   * here; `ref` when its picture is the first of `refs` (the view to carry on from).
   */
  view?: { from: string; way: string; ref: boolean };
  /** One wide view for a room with many ways in. */
  wide?: boolean;
}

/**
 * Areas: each has one picture standing for the whole of it ("area:a3"). While Scar walks, the room panel shows only
 * his area's picture (the same picture from room to room: nothing to load or redraw); once he has stood in one room
 * AREA_DWELL_MS, it cross-fades to that room's own picture, where it has one.
 */
export const areaKey = (areaId: string) => `area:${areaId}`;
export const AREA_DWELL_MS = 10_000;

/** A room indoors, by its title or the start of its description. */
const INDOORS = /\b(?:inside|indoors|interior|bedroom|living room|kitchen|room|office|shop|store|bank|post office|tavern|inn|jail(?:house)?|guild|chamber|cellar|attic|smithy|warehouse)\b/i;

/** The prompt for an area's one picture: a typical scene of it, from what its rooms say (its anchor's first). */
export function areaPrompt(name: string, rooms: Room[], style: string, guide?: string, anchor?: Room): string {
  const flat = (t: string) => t.replace(/\s+/g, ' ').trim();
  // (the game's own text only: titles and descriptions, never write-ups or notes)
  // its kinds of places, by title, the commonest first (the anchor's kind leading): what the whole of it is made of
  const kinds = new Map<string, Room[]>();
  for (const r of [...(anchor ? [anchor] : []), ...rooms.filter(r => r !== anchor)]) {
    const t = flat(roomTitle(r)).replace(/\.$/, '');
    if (t) (kinds.get(t) ?? kinds.set(t, []).get(t)!).push(r);
  }
  const all = [...kinds.entries()].sort((a, b) => (anchor && a[1].includes(anchor) ? -1 : anchor && b[1].includes(anchor) ? 1 : b[1].length - a[1].length));
  // (rooms indoors say what's inside a building, not how the place looks: named as its buildings, not described)
  const order = all.filter(([t, rs]) => !INDOORS.test(`${t} ${rs[0].desc.slice(0, 80)}`));
  const inside = all.filter(x => !order.includes(x)).map(([t]) => t).filter(t => !/^(?:inside|in the|bedroom|living room)\b|\broom$/i.test(t));
  const list = order.slice(0, 60).map(([t, rs]) => (rs.length > 1 ? `${t} (${rs.length})` : t)).join('; ');
  // one short description of each kind; too many for the prompt: kinds picked evenly from all of them (the commonest first),
  // so no one part (the rooms the map happens to list first) fills it
  const all2 = order.flatMap(([t, rs]) => { const d = flat(rs.find(r => r.desc.trim())?.desc ?? '').split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 220); return d ? [`${t}: ${d}`] : []; });
  const fit = Math.max(1, Math.floor(4000 / Math.max(1, all2.reduce((n, l) => n + l.length, 0) / Math.max(1, all2.length))));
  const lines = all2.length <= fit ? all2 : Array.from({ length: fit }, (_, i) => all2[Math.floor(i * all2.length / fit)]);
  return [
    flat(style || DEFAULT_PICTURES.style).replace(/,?\s*\bwide view\b\.?/i, '.').replace(/\.\./g, '.'),
    guide ? `The look of this whole area: ${flat(guide)}` : '',
    `This one picture stands for the whole of ${name}, not any one spot in it. Show its main parts together in a single scene, laid out as the places below say they lie, so that someone who knows ${name} would recognise all of it at a glance.`,
    'Viewpoint: from a rise, hillside, tower or other high ground at its edge, looking out over the whole place in a wide view; near things at the bottom, the far side of it toward the horizon. A painting, not a map: no labels, no plan or diagram, no straight-down view.',
    `Area: ${name}.`,
    list ? `What it is made of (kinds of place, with how many there are): ${list}.` : '',
    inside.length ? `Buildings in it (seen from outside): ${inside.slice(0, 30).join('; ')}.` : '',
    lines.length ? `What its parts look like:\n${lines.join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

/** A picture's key: the room's wide view ("roomId"), or its view for one way in ("roomId|north"). */
export const viewKey = (roomId: string, facing?: string) => (facing ? `${roomId}|${facing}` : roomId);
/** The way an exit walks you: its normalized name ("n" -> "north"). */
export const facingOf = (exit: string) => normalizeDir(exit);
/** More ways in than this: one wide view instead of one per way. */
export const MAX_VIEWS = 4;

/** Who leads into each room, and by which exit. */
export type Entrances = Map<string, { from: Room; exit: string }[]>;
export function entrancesIndex(rooms: Iterable<Room>): Entrances {
  const m: Entrances = new Map();
  for (const r of rooms) for (const [exit, to] of Object.entries(r.exits)) if (to && to !== r.id) { const l = m.get(to); const e = { from: r, exit }; if (l) l.push(e); else m.set(to, [e]); }
  return m;
}
/** A room's views: one per distinct way in (up to MAX_VIEWS), else one wide view (undefined). */
export function viewsOf(r: Room, ent: Entrances): (string | undefined)[] {
  const ways = [...new Set((ent.get(r.id) ?? []).map(e => facingOf(e.exit)))];
  return ways.length === 0 || ways.length > MAX_VIEWS ? [undefined] : ways;
}

const COMPASS: Record<string, string> = { n: 'north', s: 'south', e: 'east', w: 'west', ne: 'northeast', nw: 'northwest', se: 'southeast', sw: 'southwest', u: 'up', d: 'down' };
/** An exit as a way of walking: "north", "up", or the command itself ("through the gate" for "enter gate"). */
function wayOf(exit: string): string {
  const e = exit.trim().toLowerCase();
  const c = COMPASS[e] ?? e;
  if (/^(?:north|south|east|west|northeast|northwest|southeast|southwest)$/.test(c)) return `${c}ward`;
  if (c === 'up' || c === 'down') return c;
  return `by "${exit.trim()}"`;
}

/** What gets sent to Google: the art style, then only the room's own text (title, description, things found in it). */
export function picturePrompt(r: Room, style: string, ctx: PaintContext = {}): string {
  const flat = (t: string) => t.replace(/\s+/g, ' ').trim();
  const name = flat(r.name), desc = flat(r.desc);
  const text = name.length > 80 && !desc.startsWith(name) ? `${name} ${desc}` : desc;
  const seen = (r.findings ?? []).filter(f => f.kind === 'feature' || f.kind === 'item' || f.kind === 'hidden_exit')
    .map(f => `${f.item}: ${flat(f.description)}`).join(' ');
  return [
    flat(style || DEFAULT_PICTURES.style).replace(/,?\s*\bwide view\b\.?/i, '.').replace(/\.\./g, '.'),
    ctx.guide ? `The look of this whole area (every place in it is painted to match): ${flat(ctx.guide)}` : '',
    // first person, one step after another: the view carries on from the room one step back
    ctx.view
      ? `Viewpoint: a first-person view at eye level, as if you had just walked ${ctx.view.way} from ${ctx.view.from} into this place and were looking onward the same way.`
      : ctx.wide ? 'Viewpoint: a first-person view at eye level from the middle of this place, turned to take in the most of it.' : 'Viewpoint: a first-person view at eye level, standing in this place.',
    // (said outright: left to itself, the model paints a high, wide establishing shot)
    'Camera: exactly what a person of ordinary height sees standing on the ground here, eyes about 1.6 metres up, looking straight ahead, not down. The horizon sits near the middle of the picture; the ground starts at the bottom edge, close to the viewer. A natural field of view, like a first-person game. Never a high, overhead, bird\'s-eye, isometric, three-quarter or cutaway view, and never a view from above or from outside the place.',
    ctx.view?.ref
      ? `The first attached picture is the view from ${ctx.view.from}, one step back along the same walk, looking the same way. Carry it on: this picture is the next step forward, so it must feel like the same walk through the same world (same light, time of day, weather, colours, materials and painting style); what was ahead there may now be nearer or beside you. Take only its look from it, not its camera: this picture is at eye level whatever that one is. Paint this place as described below, not a copy.${(ctx.refs?.length ?? 0) > 1 ? ' The other attached pictures are of this same area, for its look.' : ''}`
      : ctx.refs?.length ? `The attached picture${ctx.refs.length > 1 ? 's are' : ' is'} of neighbouring places in this same area, already painted. Match ${ctx.refs.length > 1 ? 'their' : 'its'} style, colours, light, time of day and materials exactly, so they look like one world, but not their camera angle (this one is at eye level); paint this place as described below, not a copy of ${ctx.refs.length > 1 ? 'them' : 'it'}.` : '',
    `Place: ${roomTitle(r)}.`,
    `Description: ${text}`,
    seen ? `Details here: ${seen.slice(0, 900)}` : '',
    ctx.around ? `Around it (for continuity at its edges, not to be shown in full): ${ctx.around}` : '',
  ].filter(Boolean).join('\n\n');
}

/** The description's sentences, without the ones about the time of day and the light. */
function sceneSentences(r: Room): string[] {
  return r.desc.split(/(?<=[.!?])\s+/).map(x => x.trim().toLowerCase()).filter(x => x && !TIME.test(x));
}

/** Things that matter in a room: a way in or out, something to use or read, a building. */
const FUNCTIONAL = /\b(?:doors?|doorways?|gates?|stairs?|staircases?|steps|ladders?|ropes?|holes?|openings?|entrances?|exits?|tunnels?|caves?|passages?|hatch(?:es)?|trapdoors?|wells?|signs?|signposts?|chests?|altars?|statues?|levers?|portals?|buildings?|houses?|huts?|tents?|towers?|shops?|inns?|bridges?|boats?|ships?|corpses?|bodies|skeletons?|plaques?|inscriptions?|carvings?|notices?)\b/;

/**
 * Whether two rooms differ in a way that matters (not just flavour): a sentence only one of them has
 * mentions a door, stairs, a sign, a building…, or they have different things found in them.
 */
export function differsFunctionally(a: Room, b: Room): boolean {
  const A = new Set(sceneSentences(a)), B = new Set(sceneSentences(b));
  for (const x of A) if (!B.has(x) && FUNCTIONAL.test(x)) return true;
  for (const x of B) if (!A.has(x) && FUNCTIONAL.test(x)) return true;
  const found = (r: Room) => (r.findings ?? []).filter(f => f.kind === 'feature' || f.kind === 'item' || f.kind === 'hidden_exit').map(f => f.item.toLowerCase()).sort().join('|');
  return found(a) !== found(b);
}

/** A description's words, leaving out the sentences about the time of day and the light, which change. */
const TIME = /\b(?:it is|morning|evening|night|noon|dawn|dusk|afternoon|midnight|moons?|sun|sunlight|moonlight|solinari|lunitari)\b/i;
function sceneWords(r: Room): Set<string> {
  const text = r.desc.split(/(?<=[.!?])\s+/).filter(s => !TIME.test(s)).join(' ').toLowerCase();
  return new Set(text.match(/[a-z']{3,}/g) ?? []);
}

/** How alike two room descriptions are for a picture: 0-1 (the share of words they have in common). */
export function sceneLikeness(a: Room, b: Room): number {
  const A = sceneWords(a), B = sceneWords(b);
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  return both / (A.size + B.size - both || 1);
}

/** At least this alike (and the same name) for a room to take another's picture. */
export const STOCK_LIKENESS = 0.7;

/**
 * A room with a picture already that this one can use instead of painting a new one: the same name
 * ("On the plains of Solamnia") and a description that's the same scene apart from a sentence or two
 * (the time of day, a bush here or a tree there), and nothing that matters different (no door, stairs,
 * sign or building only one has; the same things found in both). The most alike one, or null.
 */
export function stockPictureFor(r: Room, rooms: Iterable<Room>, pictured: (id: string) => boolean): Room | null {
  const name = r.name.trim().toLowerCase();
  if (!r.desc.trim()) return null;
  let best: Room | null = null, bestScore = STOCK_LIKENESS - 1e-9;
  for (const o of rooms) {
    if (o.id === r.id || o.name.trim().toLowerCase() !== name || !pictured(o.id) || differsFunctionally(r, o)) continue;
    const sc = sceneLikeness(r, o);
    if (sc > bestScore) { best = o; bestScore = sc; }
  }
  return best;
}

/** One view to paint in a batch repaint. */
export interface PaintItem { roomId: string; facing?: string; wave: number; state: 'todo' | 'shared' | 'copy' | 'sent' | 'done' | 'failed'; from?: string; error?: string }
/** A batch repaint (or paint of what's missing): unattended, in waves from each area's anchor outward. */
export interface PaintJob {
  id: string; label: string; repaint: boolean; startedAt: string; finishedAt?: string;
  waves: number; wave: number; items: PaintItem[];
  /** The Gemini batches out for the current wave. */
  batches: { name: string; keys: string[]; at: string; state?: string }[];
  /** The Gemini model the batches went to (for the cost). */
  model?: string;
  /** Why it stopped, when it did (it waits for the player). */
  stopped?: string;
  cancelled?: boolean;
}
/** At most this many waves (a batch each, up to a day apart): far rooms then carry on from the nearest painted one. */
export const MAX_WAVES = 6;
/** Requests in one batch (its inline size limit is 20MB; a request with small references is well under 100KB). */
const BATCH_MAX = 120;

/**
 * Breadth first from all the starts at once (an area's anchor; a stretch's rooms at its ends), then from
 * any room not reached that way: each room's depth.
 */
function depths(rooms: Room[], starts: string | string[] | undefined): Map<string, number> {
  const byId = new Map(rooms.map(r => [r.id, r]));
  const depth = new Map<string, number>();
  const spread = (q: string[]) => {
    for (let i = 0; i < q.length; i++) { const x = byId.get(q[i])!; for (const id of Object.values(x.exits)) if (id && byId.has(id) && !depth.has(id)) { depth.set(id, depth.get(x.id)! + 1); q.push(id); } }
  };
  const first = (Array.isArray(starts) ? starts : starts ? [starts] : []).filter(id => byId.has(id));
  for (const id of first) depth.set(id, 0);
  spread([...first]);
  // (rooms not reached from the starts come after them, each such cluster from its own first room)
  for (const r of rooms) if (!depth.has(r.id)) { depth.set(r.id, Math.max(-1, ...depth.values()) + 1); spread([r.id]); }
  return depth;
}

/** Waves for an area or stretch: depth from its starts (along exits, within it), folded into at most MAX_WAVES. */
export function waveOf(rooms: Room[], starts?: string | string[]): Map<string, number> {
  const depth = depths(rooms, starts);
  const levels = [...new Set(depth.values())].sort((a, b) => a - b);
  const fold = new Map(levels.map((d, i) => [d, levels.length <= MAX_WAVES ? i : Math.floor((i * MAX_WAVES) / levels.length)]));
  return new Map([...depth].map(([id, d]) => [id, fold.get(d)!]));
}

export class RoomPictures {
  /** Picture keys saved (rooms' views, and other pictures such as mobs'), loaded once, then kept up to date. */
  private pictured: Set<string> | null = null;
  private cache = new Map<string, string | null>();
  private busy = new Set<string>();
  private errors = new Map<string, string>();
  /** The key shown for each room just now. */
  private shownKey = new Map<string, string>();
  /**
   * Pace: moving fast (each room left within FAST_MS of reaching it: a route, a speedwalk), rooms' pictures aren't
   * loaded or shown, which is what made walking lag (each one read, decoded and blurred for the map, only to be
   * replaced a moment later); once he stops, the room he's in shows. Slow or still, the pictures of the rooms next
   * door are got ready (loaded, decoded, their blurred ground made), so stepping into one shows it at once.
   */
  static readonly FAST_MS = 900;
  private lastRoom: string | null = null;
  private lastMoveAt = 0;
  private fast = false;
  private settleTimer: number | undefined;
  private readyTimer: number | undefined;
  /** Pictures got ready (decoded), by key: the latest few. */
  private ready = new Map<string, HTMLImageElement>();
  private readyRun = 0;
  private $ = (id: string) => document.getElementById(id)!;
  private img = this.$('room-picture-img') as HTMLImageElement;
  /** The picture beneath, holding the last one while the next fades in. */
  private under = document.getElementById('room-picture-under') as HTMLImageElement | null;
  private dwellTimer: number | undefined;
  /** The room whose dwell is up: its switch from the area's picture to its own fades (once its own is loaded). */
  private fadeFor: string | null = null;
  private fadeTimer: number | undefined;

  constructor(private d: PictureDeps) {
    this.img.addEventListener('load', () => d.background(this.img.hidden ? null : this.img));
    this.$('room-picture-make').onclick = () => { const r = d.shown(); if (r) void this.make(r); };
    this.$('room-picture-del').onclick = () => { const r = d.shown(); if (r) void this.remove(r); };
    const ab = document.getElementById('room-picture-area');
    if (ab) ab.onclick = () => { const r = d.shown(); if (r?.areaId) void this.paintArea(r.areaId); };
  }

  /** Where painting a group starts: what the app says (a stretch: from its ends), else its area's anchor. */
  startsOf(g: Room[]): string[] {
    const key = g[0] ? artGroup(g[0]) : undefined;
    const from = key && this.d.starts ? this.d.starts(key, g) : [];
    const anchor = g[0] ? this.d.area?.(g[0])?.anchor : undefined;
    return [...(anchor ? [anchor] : []), ...from];
  }

  private entCache: { at: number; ent: Entrances } | null = null;
  /** Who leads into each room (kept a few seconds: the map changes as you walk). */
  entrances(): Entrances {
    if (!this.entCache || Date.now() - this.entCache.at > 5000) this.entCache = { at: Date.now(), ent: entrancesIndex(this.d.rooms()) };
    return this.entCache.ent;
  }
  private async keys(): Promise<Set<string>> {
    try { this.pictured ??= new Set(await this.d.mud.imageList()); } catch { this.pictured ??= new Set(); }
    return this.pictured;
  }
  /** Every picture key of a room (its wide view and its views by way in). */
  private roomKeys(id: string): string[] { return [...(this.pictured ?? [])].filter(k => k === id || k.startsWith(`${id}|`)); }
  /** Whether a room has any picture. */
  hasAny(id: string): boolean { return this.roomKeys(id).length > 0; }

  /** The key to show for a room: its view for the way Scar came in, else its wide view, else any view of it. */
  private pick(r: Room, facing?: string): string | null {
    const f = facing ?? this.d.facing?.(r);
    const all = this.roomKeys(r.id);
    if (f && all.includes(viewKey(r.id, f))) return viewKey(r.id, f);
    if (all.includes(r.id)) return r.id;
    return all[0] ?? null;
  }

  /** These rooms' pictures were deleted: drop what's remembered of them. */
  forget(ids: string[]) { for (const id of ids) for (const k of this.roomKeys(id)) { const was = this.cache.get(k), im = this.ready.get(k); this.cache.set(k, null); this.ready.delete(k); this.pictured?.delete(k); this.letGo(was); this.letGo(im?.getAttribute('src')); } this.show(this.d.shown()); }
  /** Delete every picture of these rooms (all their views). */
  async deleteAll(ids: string[]) { await this.keys(); for (const id of ids) for (const k of this.roomKeys(id)) await this.d.mud.imageDelete(k).catch(() => undefined); this.forget(ids); }

  /** The key was saved or removed in Settings. */
  keyChanged() { this.hasKey = null; this.show(this.d.shown()); }

  private hasKey: boolean | null = null;

  /** Redraw for the shown room (loads its saved picture the first time). */
  show(r: Room | null) {
    if (!r) { this.img.hidden = true; this.d.background(null); this.$('room-picture-actions').hidden = true; this.$('room-picture-status').hidden = true; return; }
    if (this.hasKey === null) { this.hasKey = false; void this.d.mud.geminiHasKey().then(k => { this.hasKey = k; this.show(this.d.shown()); }); }
    if (!this.pictured) { void this.keys().then(() => this.show(this.d.shown())); }
    const id = r.id;
    // (a new room: how soon after the last one tells the pace)
    if (id !== this.lastRoom) {
      const now = Date.now();
      this.fast = !!this.lastRoom && now - this.lastMoveAt < RoomPictures.FAST_MS;
      this.lastRoom = id; this.lastMoveAt = now;
      window.clearTimeout(this.settleTimer); window.clearTimeout(this.readyTimer); this.readyRun++;
      // (stood here long enough: from the area's picture to the room's own, fading)
      window.clearTimeout(this.dwellTimer); this.fadeFor = null;
      this.dwellTimer = window.setTimeout(() => { if (this.d.shown()?.id === id) { this.fadeFor = id; this.show(this.d.shown()); } }, AREA_DWELL_MS);
      // (stopped here: show it, and get the rooms next door ready)
      if (this.fast) this.settleTimer = window.setTimeout(() => { this.fast = false; if (this.d.shown()?.id === id) this.show(this.d.shown()); }, RoomPictures.FAST_MS);
    }
    const aKey = r.areaId ? areaKey(r.areaId) : null;
    const hasArea = !!aKey && !!this.pictured?.has(aKey);
    const roomKey = this.pictured ? this.pick(r) : null;
    // walking: the area's picture; stood here AREA_DWELL_MS: the room's own (if it has one)
    const key = hasArea && (Date.now() - this.lastMoveAt < AREA_DWELL_MS || !roomKey) ? aKey : roomKey;
    const isArea = !!key && key === aKey;
    // moving fast: only a picture already got ready shows (it costs nothing now); none is loaded. The area's is the same from room to room.
    const readyImg = key ? this.ready.get(key) : undefined;
    for (const k of new Set([key, hasArea ? aKey : null])) {
      if (!k || this.cache.has(k) || (this.fast && k !== aKey)) continue;
      this.cache.set(k, null);
      void this.d.mud.imageLoad(k).then(url => { if (url && !this.cache.get(k)) { this.remember(k, url); if (this.d.shown()?.id === id) this.show(r); } });
    }
    let url = key && (!this.fast || readyImg || isArea) ? readyImg?.src ?? this.cache.get(key) ?? null : null;
    let showKey = key;
    // (the room's own still loading: the area's stays up meanwhile)
    if (!url && hasArea && !isArea) { url = this.ready.get(aKey!)?.src ?? this.cache.get(aKey!) ?? null; showKey = aKey; }
    if (showKey) this.shownKey.set(id, showKey); else this.shownKey.delete(id);
    if (url && showKey) {
      const cur = this.img.getAttribute('src');
      // (the dwell's switch, from the area's picture to the room's own: faded)
      if (this.fadeFor === id && showKey !== aKey && !this.img.hidden && cur && cur !== url) { this.fadeFor = null; this.fadeTo(url, showKey); }
      else if (cur !== url) { this.endFade(); this.img.hidden = false; this.img.dataset.picKey = showKey; this.img.src = url; this.letGo(cur); } // the load event hands it to the map
      else if (this.img.complete) this.d.background(this.img);
    } else { this.endFade(); const was = this.img.getAttribute('src'); this.img.hidden = true; this.img.removeAttribute('src'); this.letGo(was); this.d.background(null); }
    const busy = this.busy.has(id);
    const make = this.$('room-picture-make') as HTMLButtonElement;
    const missing = this.missingViews(r).length;
    make.title = busy ? 'Painting…' : missing ? `Paint ${this.d.facing?.(r) && this.missingViews(r).includes(this.d.facing(r)) ? 'the view you see coming in this way' : 'a missing view of this room'} (Google Gemini; ${missing} of its views still unpainted)` : 'Paint the view shown again (Google Gemini)';
    make.setAttribute('aria-label', busy ? 'Painting' : url ? 'New picture' : 'Picture');
    make.classList.toggle('busy', busy);
    make.disabled = busy || !r.desc.trim() && r.name.length <= 80;
    const del = this.$('room-picture-del') as HTMLButtonElement;
    del.hidden = !url || busy;
    del.title = showKey === aKey ? 'Delete this area\'s picture' : 'Delete this room\'s picture';
    // (the area's one picture: painted when its last room is described, or now, by hand)
    const ab = document.getElementById('room-picture-area') as HTMLButtonElement | null;
    const aBusy = !!aKey && this.busy.has(aKey);
    const aName = r.areaId ? this.d.areaName?.(r.areaId) ?? 'this area' : '';
    if (ab) {
      ab.hidden = !r.areaId || !(this.hasKey || aBusy);
      ab.disabled = aBusy;
      ab.classList.toggle('busy', aBusy);
      ab.title = aBusy ? `Painting the picture of ${aName}…` : hasArea ? `Paint ${aName}'s picture again (Google Gemini): the one shown as you walk through it` : `Paint ${aName}'s picture now (Google Gemini). Otherwise it's painted when the last of its rooms is described.`;
    }
    make.hidden = !(this.hasKey || busy || this.errors.has(id));
    // (the lower right of the picture: New picture, and Delete when there is one; with no picture, the paint button alone, larger)
    this.$('room-picture-actions').hidden = make.hidden && (!url || busy);
    this.$('room-picture-actions').classList.toggle('no-pic', !url);
    const status = this.$('room-picture-status');
    status.textContent = busy ? 'Gemini is painting this room (usually 10–30 s). You can keep playing.' : aBusy ? `Gemini is painting ${aName}'s picture. You can keep playing.` : this.errors.get(id) ?? '';
    status.classList.toggle('error', !busy && this.errors.has(id));
    status.hidden = !status.textContent;
    if (!this.fast && this.pictured) { window.clearTimeout(this.readyTimer); this.readyTimer = window.setTimeout(() => void this.readyNextDoor(r), 400); }
  }

  /** Fade from the picture shown to another: the old one held beneath while the new one comes up over it. */
  private fadeTo(url: string, key: string) {
    const under = this.under;
    const was = this.img.getAttribute('src');
    if (!under || !was) { this.img.dataset.picKey = key; this.img.src = url; this.letGo(was); return; }
    this.endFade();
    under.src = was; under.hidden = false;
    this.img.style.transition = 'none'; this.img.style.opacity = '0';
    this.img.dataset.picKey = key; this.img.src = url;
    void this.img.decode().catch(() => undefined).then(() => requestAnimationFrame(() => { this.img.style.transition = 'opacity 1.2s ease'; this.img.style.opacity = '1'; }));
    this.fadeTimer = window.setTimeout(() => this.endFade(), 1600);
  }
  private endFade() {
    window.clearTimeout(this.fadeTimer);
    this.img.style.transition = ''; this.img.style.opacity = '';
    const u = this.under;
    if (u && u.getAttribute('src')) { const was = u.getAttribute('src'); u.hidden = true; u.removeAttribute('src'); this.letGo(was); }
  }

  /** Paint an area's one picture (the player's button, or its last room described). */
  async paintArea(areaId: string, quiet = false): Promise<boolean> {
    const key = areaKey(areaId);
    if (this.busy.has(key)) return false;
    this.hasKey = await this.d.mud.geminiHasKey();
    if (!this.hasKey) { if (!quiet) this.d.notice('Add a Gemini API key in Settings → Pictures first.'); return false; }
    await this.keys();
    const rooms = this.d.rooms().filter(r => r.areaId === areaId);
    if (!rooms.length) return false;
    const name = this.d.areaName?.(areaId) ?? 'this area';
    const st = this.d.area?.(rooms[0]);
    const anchor = st?.anchor ? rooms.find(r => r.id === st.anchor) : undefined;
    // (no room's picture as a reference: the model copies it, and the area's picture comes out as that one spot)
    const refs: string[] = [];
    const s = { ...DEFAULT_PICTURES, ...(this.d.settings() ?? {}) };
    this.busy.add(key);
    this.show(this.d.shown());
    let ok = false;
    try {
      const res = await this.d.mud.imageGenerate(key, areaPrompt(name, rooms, s.style, st?.guide, anchor), s.model, undefined, refs);
      if (res.ok) {
        ok = true;
        const was = this.ready.get(key); this.ready.delete(key); this.remember(key, res.dataUrl); this.letGo(was?.getAttribute('src')); this.pictured?.add(key);
        if (!quiet) this.d.notice(`Picture of ${name} ready (${res.model}): shown as Scar walks through it.`);
      } else this.d.notice(`Couldn't paint ${name}'s picture: ${res.error}`);
    } catch (e) {
      this.d.notice(`Couldn't paint ${name}'s picture: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.busy.delete(key);
      this.show(this.d.shown());
    }
    return ok;
  }

  /** A room's write-up was saved: if it was its area's last, and the area has no picture yet, paint the area's. */
  async areaDescribed(areaId: string) {
    const rooms = this.d.rooms().filter(r => r.areaId === areaId);
    if (!rooms.length || rooms.some(r => !['described', 'nothing'].includes(exploreStatus(r)))) return;
    await this.keys();
    if (this.pictured!.has(areaKey(areaId)) || this.busy.has(areaKey(areaId))) return;
    if (!(await this.d.mud.geminiHasKey())) return;
    await this.paintArea(areaId);
  }

  /** A picture's data kept (the latest few dozen: each is a whole picture in memory). */
  private remember(key: string, url: string) {
    const was = this.cache.get(key);
    this.cache.delete(key); this.cache.set(key, url);
    if (was && was !== url) this.letGo(was);
    let urls = 0;
    for (const v of this.cache.values()) if (v) urls++;
    for (const [k, v] of this.cache) { if (urls <= 40) break; if (v && k !== key) { this.cache.delete(k); urls--; this.letGo(v); } }
  }
  /** A picture's link dropped from the caches: its bytes are let go, unless it's still shown or got ready. */
  private letGo(url: string | null | undefined) {
    if (!url || !this.d.release) return;
    if (this.img.getAttribute('src') === url) return;
    for (const v of this.cache.values()) if (v === url) return;
    for (const im of this.ready.values()) if (im.getAttribute('src') === url) return;
    this.d.release(url);
  }

  /**
   * While Scar is slow or still in a room: the pictures of the rooms next door (the view he'd see walking in each
   * way), loaded, decoded and their blurred ground made, one at a time, stopping as soon as he moves on.
   */
  private async readyNextDoor(r: Room) {
    const run = ++this.readyRun;
    const live = () => run === this.readyRun && !this.fast && this.d.shown()?.id === r.id;
    for (const [ex, to] of Object.entries(r.exits)) {
      if (!live()) return;
      const t = to ? this.d.room?.(to) : undefined;
      if (!t || t.id === r.id || r.transit?.[ex]) continue;
      const ak = t.areaId ? areaKey(t.areaId) : null;
      const key = ak && this.pictured?.has(ak) ? ak : this.pick(t, facingOf(r.implied?.[ex] ?? ex));
      if (!key || this.ready.has(key)) continue;
      let url = this.cache.get(key) ?? null;
      if (!url) { url = await this.d.mud.imageLoad(key).catch(() => null); if (!url) continue; this.remember(key, url); }
      if (!live()) return;
      const img = new Image();
      img.dataset.picKey = key;
      img.src = url;
      try { await img.decode(); } catch { continue; }
      if (!live()) return;
      this.d.prepare?.(img);
      this.ready.set(key, img);
      while (this.ready.size > 12) { const k = this.ready.keys().next().value!; const old = this.ready.get(k); this.ready.delete(k); this.letGo(old?.getAttribute('src')); }
      // (a breath between pictures: never a burst while he plays)
      await new Promise(res => window.setTimeout(res, 120));
    }
  }

  /** A room's views still without a picture (facing names; undefined = its wide view). */
  missingViews(r: Room): (string | undefined)[] {
    return viewsOf(r, this.entrances()).filter(f => !this.pictured?.has(viewKey(r.id, f)));
  }
  /** How many pictures painting these rooms would take: all their views (repaint), or only the missing ones. */
  async viewCount(rooms: Room[], repaint = false): Promise<number> {
    await this.keys();
    const ent = this.entrances();
    return rooms.reduce((n, r) => n + viewsOf(r, ent).filter(f => repaint || !this.pictured!.has(viewKey(r.id, f))).length, 0);
  }

  /**
   * The player's own "New picture": the view for the way Scar came in if it's unpainted, else another
   * unpainted view of the room, else the view shown is painted again.
   */
  async make(r: Room, quiet = false, facing?: string | null) {
    await this.keys();
    let f: string | undefined;
    if (facing !== undefined) f = facing ?? undefined;
    else {
      const views = viewsOf(r, this.entrances());
      const missing = views.filter(v => !this.pictured!.has(viewKey(r.id, v)));
      const came = this.d.facing?.(r);
      const shown = this.shownKey.get(r.id);
      f = came && missing.includes(came) ? came : missing.length ? missing[0] : shown && shown.includes('|') ? shown.split('|')[1] : views[0];
    }
    return this.paintKey(r, f, quiet);
  }

  private async paintKey(r: Room, f: string | undefined, quiet: boolean): Promise<boolean> {
    if (this.busy.has(r.id)) return false;
    this.hasKey = await this.d.mud.geminiHasKey();
    if (!this.hasKey) {
      this.errors.set(r.id, 'Add a Gemini API key in Settings → Pictures first.');
      this.show(this.d.shown());
      return false;
    }
    const s = { ...DEFAULT_PICTURES, ...(this.d.settings() ?? {}) };
    const key = viewKey(r.id, f);
    this.busy.add(r.id);
    this.errors.delete(r.id);
    this.show(this.d.shown());
    let ok = false;
    try {
      const ctx = await this.context(r, f);
      const res = await this.d.mud.imageGenerate(key, picturePrompt(r, s.style, ctx), s.model, undefined, ctx.refs);
      if (res.ok) { ok = true; const was = this.ready.get(key); this.ready.delete(key); this.remember(key, res.dataUrl); this.letGo(was?.getAttribute('src')); this.pictured?.add(key); if (!quiet) this.d.notice(`Picture of "${roomTitle(r)}"${f ? ` (coming in ${f})` : ''} ready (${res.model}).`); void this.prune(undefined, [r.id]); }
      else this.errors.set(r.id, res.error);
    } catch (e) {
      this.errors.set(r.id, e instanceof Error ? e.message : String(e));
    } finally {
      this.busy.delete(r.id);
      this.show(this.d.shown());
    }
    return ok;
  }

  /** Any picture of a room, preferring its view facing `f`, then its wide view. */
  private anyKey(id: string, f?: string): string | undefined {
    const all = this.roomKeys(id);
    return (f && all.includes(viewKey(id, f)) ? viewKey(id, f) : undefined) ?? (all.includes(id) ? id : all[0]);
  }

  /**
   * A view's paint context: its area's style guide; its neighbours' names by direction; for a view by a
   * way in, the room you come from that way (toward the area's anchor where there's a choice) and its
   * picture to carry on from; and the area's look from its nearest painted rooms and its anchor.
   */
  async context(r: Room, f?: string): Promise<PaintContext> {
    const area = this.d.area?.(r);
    const byId = new Map(this.d.rooms().map(x => [x.id, x]));
    const around = Object.entries(r.exits).flatMap(([dir, id]) => { const o = id ? byId.get(id) : undefined; return o ? [`${dir}: ${roomTitle(o)}`] : []; }).slice(0, 8).join('; ');
    await this.keys();
    const group = artGroup(r);
    const refs: string[] = [];
    let view: PaintContext['view'];
    if (f) {
      const from = (this.entrances().get(r.id) ?? []).filter(e => facingOf(e.exit) === f).map(e => e.from);
      // where there's a choice: the one one step back toward the area's anchor, else one with a picture
      let back: Room | undefined;
      if (area?.anchor && byId.has(area.anchor) && from.length > 1) {
        const dist = new Map<string, number>([[area.anchor, 0]]);
        const q = [area.anchor];
        while (q.length) { const x = byId.get(q.shift()!)!; for (const id of Object.values(x.exits)) if (id && !dist.has(id) && byId.get(id) && artGroup(byId.get(id)!) === group) { dist.set(id, dist.get(x.id)! + 1); q.push(id); } }
        back = [...from].sort((a, b) => (dist.get(a.id) ?? 1e9) - (dist.get(b.id) ?? 1e9))[0];
      }
      back ??= from.find(o => this.hasAny(o.id)) ?? from[0];
      if (back) {
        const k = this.anyKey(back.id, f);
        if (k) refs.push(k);
        view = { from: roomTitle(back), way: wayOf(f), ref: !!k };
      }
    }
    if (area) {
      // the area's look: its nearest painted rooms (two steps at most), and its anchor
      const seen = new Set([r.id]);
      let ring = [r];
      for (let step = 0; step < 2 && refs.length < 2; step++) {
        const next: Room[] = [];
        for (const x of ring) for (const id of Object.values(x.exits)) {
          const o = id ? byId.get(id) : undefined;
          if (!o || seen.has(o.id) || artGroup(o) !== area.zone) continue;
          seen.add(o.id); next.push(o);
          const k = this.anyKey(o.id, f);
          if (k && refs.length < 2 && !refs.includes(k)) refs.push(k);
        }
        ring = next;
      }
      const ak = area.anchor && area.anchor !== r.id ? this.anyKey(area.anchor) : undefined;
      if (ak && !refs.includes(ak)) refs.push(ak);
    }
    return { guide: area?.guide, around: around || undefined, refs: refs.slice(0, 3), view, wide: !f };
  }

  /**
   * Give one view of a room a picture if it has none: a near-identical room's view of the same facing
   * (or its wide view, both being wide) if there is one, else a new one. fresh: repainting (only views
   * repainted in this same pass can be lent).
   */
  private async paint(r: Room, f: string | undefined, fresh?: Set<string>): Promise<'had' | 'shared' | 'painted' | 'failed'> {
    const key = viewKey(r.id, f);
    if (!fresh && this.pictured?.has(key)) return 'had';
    try {
      const has = (k: string) => (fresh ? fresh.has(k) : !!this.pictured?.has(k));
      const twin = stockPictureFor(r, this.d.rooms(), id => has(viewKey(id, f)));
      if (twin) {
        await this.d.mud.imageDelete(key).catch(() => undefined); // (sharing never overwrites)
        const url = await this.d.mud.imageShare(key, viewKey(twin.id, f));
        if (url) {
          this.cache.set(key, url); this.ready.delete(key); this.pictured?.add(key);
          if (this.d.shown()?.id === r.id) this.show(r);
          return 'shared';
        }
      }
    } catch (e) { console.warn('stock picture lookup failed; painting instead', e); }
    return (await this.paintKey(r, f, true)) ? 'painted' : 'failed';
  }

  /** Claude finished describing a room: paint its views, if the player turned that on (it costs money). */
  async afterDescribe(r: Room) {
    const s = { ...DEFAULT_PICTURES, ...(this.d.settings() ?? {}) };
    if (s.onDescribe !== true || this.busy.has(r.id)) return;
    this.hasKey = await this.d.mud.geminiHasKey();
    if (!this.hasKey) return;
    await this.keys();
    for (const f of viewsOf(r, this.entrances())) await this.paint(r, f);
  }

  /**
   * Exploring, done with a room: one picture of it, if it has none yet (a stock picture of a room just like it
   * is lent first, which costs nothing; else Gemini paints the view for the way Scar came in).
   */
  async paintIfBare(r: Room) {
    if (this.busy.has(r.id)) return;
    this.hasKey = await this.d.mud.geminiHasKey();
    if (!this.hasKey) return;
    await this.keys();
    const views = viewsOf(r, this.entrances());
    if (views.some(v => this.pictured!.has(viewKey(r.id, v)))) return;
    const came = this.d.facing?.(r);
    await this.paint(r, came && views.includes(came) ? came : views[0]);
    if (this.d.shown()?.id === r.id) this.show(r);
  }

  private catching = false;
  /** Areas waiting their turn while another is being painted. */
  private queue: { jobs: { r: Room; f: string | undefined }[]; label: string; repaint: boolean }[] = [];

  /**
   * The order to paint an area in: its anchor first (the room that sets its look), then outward room by
   * room along the exits, so each room has a painted neighbour to match; rooms not reached that way after.
   */
  static order(rooms: Room[], starts?: string | string[]): Room[] {
    const d = depths(rooms, starts);
    return [...rooms].sort((x, y) => d.get(x.id)! - d.get(y.id)!);
  }

  /**
   * Paint these rooms' views that have no picture (repaint: all of them), area by area, each from its
   * anchor outward, the way in from the room before first. waitForGuide: leave out areas with no style
   * guide yet. Another batch asked for meanwhile waits its turn.
   */
  async catchUp(rooms: Room[], label: string, opts: { repaint?: boolean; waitForGuide?: boolean } = {}): Promise<{ started: boolean; todo: number; waiting?: string[] }> {
    if (!(await this.d.mud.geminiHasKey())) { this.d.notice('Add a Gemini API key in Settings → Pictures first.'); return { started: false, todo: 0 }; }
    await this.keys();
    const describable = (r: Room) => !this.busy.has(r.id) && (r.desc.trim() || r.name.length > 80);
    let pick = rooms.filter(describable);
    const waiting = new Set<string>();
    if (opts.waitForGuide && this.d.area) pick = pick.filter(r => { const g = artGroup(r); if (!g || this.d.area!(r)) return true; waiting.add(g); return false; });
    // area by area, each from its anchor outward; in each room, the way in from the room before first
    const groups = new Map<string, Room[]>();
    for (const r of pick) { const k = artGroup(r) ?? ''; groups.set(k, [...(groups.get(k) ?? []), r]); }
    const ent = this.entrances();
    const jobs: { r: Room; f: string | undefined }[] = [];
    for (const g of groups.values()) {
      const ordered = RoomPictures.order(g, this.startsOf(g));
      const done = new Set<string>();
      for (const r of ordered) {
        const views = viewsOf(r, ent);
        const fromDone = (ent.get(r.id) ?? []).find(e => done.has(e.from.id));
        const first = fromDone ? facingOf(fromDone.exit) : undefined;
        const sorted = [...views].sort((a, b) => (a === first ? -1 : b === first ? 1 : 0));
        for (const f of sorted) if (opts.repaint || !this.pictured!.has(viewKey(r.id, f))) jobs.push({ r, f });
        done.add(r.id);
      }
    }
    if (!jobs.length) { if (!waiting.size) this.d.notice(`Every view of every described room in ${label} already has a picture.`); return { started: false, todo: 0, waiting: [...waiting] }; }
    this.queue.push({ jobs, label, repaint: !!opts.repaint });
    if (this.catching) { this.d.notice(`Pictures for ${label} (${jobs.length} view${jobs.length === 1 ? '' : 's'}) will be painted after the ones under way.`); return { started: true, todo: jobs.length, waiting: [...waiting] }; }
    void this.drain();
    return { started: true, todo: jobs.length, waiting: [...waiting] };
  }

  private async drain() {
    this.catching = true;
    try {
      while (this.queue.length) {
        const { jobs, label, repaint } = this.queue.shift()!;
        this.d.notice(`${repaint ? 'Repainting' : 'Painting'} ${label}: ${jobs.length} view${jobs.length === 1 ? '' : 's'}, from each area's anchor outward (near-identical rooms share pictures).`);
        const n = { had: 0, shared: 0, painted: 0, failed: 0 };
        const fresh = repaint ? new Set<string>() : undefined;
        let lastError = '';
        for (const [i, { r, f }] of jobs.entries()) {
          const got = await this.paint(r, f, fresh);
          n[got]++;
          if (got === 'painted' || got === 'shared') fresh?.add(viewKey(r.id, f));
          if (got === 'failed') {
            lastError = this.errors.get(r.id) ?? '';
            if (n.failed >= 3 && n.painted + n.shared === 0) break; // the same failure three times running (quota, bad key): stop
          }
          if ((i + 1) % 10 === 0) this.d.notice(`Pictures: ${i + 1} of ${jobs.length} done.`);
        }
        this.d.notice(`Pictures in ${label} ${repaint ? 'repainted' : 'painted'}: ${n.painted} painted, ${n.shared} reused from a near-identical room${n.failed ? `, ${n.failed} failed${lastError ? ` (${lastError})` : ''}` : ''}.`);
      }
    } finally { this.catching = false; }
  }

  // ---- batch painting: unattended, half price, in waves

  job: PaintJob | null = null;
  /** A wave is being sent to Gemini right now (a few seconds): closing or reloading waits for it, or it could be sent twice. */
  sending = false;
  /** The banner's text changed (or the job ended). */
  onJob: (job: PaintJob | null) => void = () => {};
  private saveJob() { void this.d.mud.saveStore('paintjobs', { job: this.job }); this.onJob(this.job); }
  /** Pick up a batch repaint that was under way before a reload or restart. */
  async resumeJob() {
    const d = await this.d.mud.loadStore('paintjobs').catch(() => null) as { job?: PaintJob | null } | null;
    this.job = d?.job && !d.job.finishedAt && !d.job.cancelled ? d.job : null;
    this.onJob(this.job);
    if (this.job) void this.tick();
  }

  /** What a batch paint of these rooms would be: how many views, how many waves. */
  async planBatch(rooms: Room[], repaint: boolean): Promise<{ items: PaintItem[]; waves: number }> {
    await this.keys();
    const ent = this.entrances();
    const groups = new Map<string, Room[]>();
    for (const r of rooms.filter(r => r.desc.trim() || r.name.length > 80)) { const k = artGroup(r) ?? ''; groups.set(k, [...(groups.get(k) ?? []), r]); }
    const items: PaintItem[] = [];
    let waves = 0;
    for (const g of groups.values()) {
      const wave = waveOf(g, this.startsOf(g));
      for (const r of RoomPictures.order(g, this.startsOf(g))) for (const f of viewsOf(r, ent)) {
        if (!repaint && this.pictured!.has(viewKey(r.id, f))) continue;
        const w = wave.get(r.id) ?? 0;
        items.push({ roomId: r.id, ...(f ? { facing: f } : {}), wave: w, state: 'todo' });
        waves = Math.max(waves, w + 1);
      }
    }
    return { items, waves };
  }

  /** Start a batch paint (the player said yes). Only one at a time. */
  async startBatch(rooms: Room[], label: string, repaint: boolean): Promise<string | null> {
    if (this.job && !this.job.finishedAt && !this.job.cancelled) return `Another paint is under way (${this.job.label}). /area paint cancel stops it.`;
    if (!(await this.d.mud.geminiHasKey())) return 'Add a Gemini API key in Settings → Pictures first.';
    // (a main process older than this page has no batch mode: nothing is deleted, and it says what to do)
    if (typeof this.d.mud.imageBatchCreate !== 'function' || typeof this.d.mud.imageBatchGet !== 'function') return 'Batch painting needs ScottMud restarted (quit and open it again): nothing was changed.';
    const { items, waves } = await this.planBatch(rooms, repaint);
    if (!items.length) return `Every view in ${label} already has a picture.`;
    if (repaint) await this.deleteAll([...new Set(items.map(i => i.roomId))]);
    this.job = { id: `p${Date.now()}`, label, repaint, startedAt: new Date().toISOString(), waves, wave: 0, items, batches: [] };
    this.saveJob();
    void this.tick();
    return null;
  }

  /** Try again after a stop. */
  resumeStopped(): boolean { if (!this.job?.stopped) return false; this.job.stopped = undefined; this.saveJob(); void this.tick(); return true; }

  cancelJob(): boolean {
    if (!this.job || this.job.finishedAt) return false;
    this.job.cancelled = true; this.job.finishedAt = new Date().toISOString();
    this.saveJob();
    this.job = null; this.onJob(null);
    return true;
  }

  private ticking = false;
  /** Move the batch paint along: send the next wave, or ask after the one out (every minute or so). */
  async tick() {
    const job = this.job;
    if (!job || job.finishedAt || job.cancelled || job.stopped || this.ticking) return;
    this.ticking = true;
    try {
      await this.keys();
      if (job.batches.length) { await this.pollWave(job); return; }
      while (job.wave < job.waves) {
        const sent = await this.sendWave(job);
        if (sent || job.stopped) return;
        job.wave++; // (nothing to send in this wave: all reused)
        this.saveJob();
      }
      this.finish(job);
    } catch (e) {
      console.warn('batch paint', e);
      job.stopped = `something went wrong: ${e instanceof Error ? e.message : String(e)}`;
      this.d.notice(`Painting ${job.label} stopped: ${job.stopped} /area paint resume tries again.`);
      this.saveJob();
    } finally { this.ticking = false; }
  }

  private finish(job: PaintJob) {
    job.finishedAt = new Date().toISOString();
    const n = (st: PaintItem['state']) => job.items.filter(i => i.state === st).length;
    const failed = job.items.filter(i => i.state === 'failed');
    this.d.notice(`Painting ${job.label} is done: ${n('done')} painted, ${n('shared') + n('copy')} reused from a near-identical room${failed.length ? `, ${failed.length} failed (${failed[0].error ?? ''})` : ''}. It took ${ago(job.startedAt)}${job.model ? `, with ${job.model} in batch mode (half its usual price)` : ''}.`);
    this.saveJob();
    const rooms = [...new Set(job.items.map(i => i.roomId))];
    this.job = null;
    this.onJob(null);
    void this.prune(undefined, rooms);
    this.show(this.d.shown());
  }

  /** The current wave: reuse what can be reused, then send the rest to Gemini as batches. True when sent. */
  private async sendWave(job: PaintJob): Promise<boolean> {
    this.sending = true;
    try { return await this.sendWaveNow(job); } finally { this.sending = false; }
  }
  private async sendWaveNow(job: PaintJob): Promise<boolean> {
    const byId = new Map(this.d.rooms().map(r => [r.id, r]));
    const todo = job.items.filter(i => i.wave === job.wave && i.state === 'todo' && byId.has(i.roomId));
    const fresh = job.repaint ? new Set(job.items.filter(i => i.state === 'done' || i.state === 'shared' || i.state === 'copy').map(i => viewKey(i.roomId, i.facing))) : undefined;
    const has = (k: string) => (fresh ? fresh.has(k) : this.pictured!.has(k));
    const sending: PaintItem[] = [];
    for (const it of todo) {
      const r = byId.get(it.roomId)!;
      const key = viewKey(r.id, it.facing);
      // a near-identical room's view of the same facing, painted already: reused now
      const twin = stockPictureFor(r, this.d.rooms(), id => has(viewKey(id, it.facing)));
      if (twin) {
        await this.d.mud.imageDelete(key).catch(() => undefined);
        if (await this.d.mud.imageShare(key, viewKey(twin.id, it.facing))) { it.state = 'shared'; this.pictured!.add(key); this.cache.delete(key); continue; }
      }
      // one being painted in this same wave: copied from it once it's back
      const mate = stockPictureFor(r, sending.filter(x => x.facing === it.facing).map(x => byId.get(x.roomId)!), () => true);
      if (mate) { it.state = 'copy'; it.from = viewKey(mate.id, it.facing); continue; }
      sending.push(it);
    }
    this.saveJob();
    if (!sending.length) return false;
    const s = { ...DEFAULT_PICTURES, ...(this.d.settings() ?? {}) };
    const reqs: { key: string; prompt: string; refs?: string[] }[] = [];
    for (const it of sending) {
      const r = byId.get(it.roomId)!;
      const ctx = await this.context(r, it.facing);
      reqs.push({ key: viewKey(r.id, it.facing), prompt: picturePrompt(r, s.style, ctx), refs: ctx.refs });
    }
    for (let i = 0; i < reqs.length; i += BATCH_MAX) {
      const chunk = reqs.slice(i, i + BATCH_MAX);
      const res = await this.d.mud.imageBatchCreate(chunk, `ScottMud: ${job.label}, wave ${job.wave + 1}`, s.model);
      if (!res.ok) {
        // (the ones already sent stay out; the rest wait for the player)
        // what's out already still comes back (the rest are tried again after it); with nothing out, it waits for the player
        if (!job.batches.length) { job.stopped = `Gemini wouldn't take wave ${job.wave + 1}: ${res.error}`; this.d.notice(`Painting ${job.label} stopped: ${job.stopped} /area paint resume tries again; /area paint cancel ends it.`); }
        this.saveJob();
        return job.batches.length > 0;
      }
      job.batches.push({ name: res.name, keys: chunk.map(c => c.key), at: new Date().toISOString() });
      job.model = res.model;
      for (const it of sending.slice(i, i + BATCH_MAX)) it.state = 'sent';
      this.saveJob();
    }
    return true;
  }

  /** Ask after the wave's batches; when all are back, the copies are made and the next wave goes. */
  private async pollWave(job: PaintJob) {
    for (const b of job.batches) {
      if (b.state && /SUCCEEDED|FAILED|CANCELLED|EXPIRED/.test(b.state)) continue;
      const res = await this.d.mud.imageBatchGet(b.name, b.keys);
      if (!res.ok) { b.state = b.state ?? 'JOB_STATE_UNKNOWN'; this.saveJob(); continue; } // (a network hiccup: asked again next time)
      b.state = res.state;
      if (res.done && res.results) for (const r of res.results) {
        const it = job.items.find(i => viewKey(i.roomId, i.facing) === r.key);
        if (!it) continue;
        if (r.ok) { it.state = 'done'; this.pictured!.add(r.key); this.cache.delete(r.key); }
        else { it.state = 'failed'; it.error = r.error; }
      }
      this.saveJob();
    }
    if (!job.batches.every(b => b.state && /SUCCEEDED|FAILED|CANCELLED|EXPIRED/.test(b.state))) return;
    // the wave is back: copies of its twins, then on to the next
    for (const it of job.items.filter(i => i.wave === job.wave && i.state === 'copy')) {
      const key = viewKey(it.roomId, it.facing);
      await this.d.mud.imageDelete(key).catch(() => undefined);
      if (it.from && this.pictured!.has(it.from) && await this.d.mud.imageShare(key, it.from)) { it.state = 'shared'; this.pictured!.add(key); this.cache.delete(key); }
      else { it.state = 'todo'; delete it.from; } // (what it was to copy didn't come back: painted itself next round)
    }
    job.batches = [];
    // anything of this wave still to send (a copy whose twin failed, a part Gemini didn't take): another round; else the next wave
    if (!job.items.some(i => i.wave === job.wave && i.state === 'todo')) job.wave++;
    this.saveJob();
    this.show(this.d.shown());
    this.ticking = false;
    await this.tick();
  }

  /** A line for the banner: where the batch paint is. */
  jobLine(job: PaintJob): string {
    const done = job.items.filter(i => i.state === 'done' || i.state === 'shared').length;
    const failed = job.items.filter(i => i.state === 'failed').length;
    const out = job.batches.length ? ` · waiting on Gemini (sent ${ago(job.batches[0].at)} ago)` : '';
    return `🎨 Painting ${job.label} · wave ${Math.min(job.wave + 1, job.waves)} of ${job.waves} · ${done} of ${job.items.length} views${failed ? ` · ${failed} failed` : ''}${out}${job.stopped ? ' · stopped' : ''}`;
  }
  /** A fuller account (the banner's click, /area paint status). */
  jobSummary(job: PaintJob): string {
    const by = (st: PaintItem['state']) => job.items.filter(i => i.state === st).length;
    const lines = [
      `${job.repaint ? 'Repainting' : 'Painting the missing views of'} ${job.label}, started ${ago(job.startedAt)} ago, in batch mode (half price; each wave usually back within minutes to a few hours, at most a day).`,
      `Wave ${Math.min(job.wave + 1, job.waves)} of ${job.waves}. Views: ${job.items.length}; painted ${by('done')}, reused ${by('shared')}, being painted ${by('sent')}, waiting ${by('todo') + by('copy')}, failed ${by('failed')}.`,
      ...job.batches.map(b => `Batch ${b.name.replace(/^batches\//, '')}: ${b.keys.length} views, sent ${ago(b.at)} ago, ${(b.state ?? 'pending').replace(/^\w+_STATE_/, '').toLowerCase()}.`),
      ...(job.stopped ? [`Stopped: ${job.stopped}`] : []),
      'Leave ScottMud open (connected or not): it checks on Gemini every minute. /area paint cancel stops it.',
    ];
    return lines.join('\n');
  }

  /**
   * Pictures nothing shows any more, deleted from disk: a room gone from the map; a view by a way in the
   * room no longer has (or of a room that now has one wide view, once that's painted); a room's old wide
   * picture once every one of its views is painted; a broken mob picture (a whole combat line taken for its description).
   * Pictures a paint job under way is making are left alone. Only these rooms' when `ids` is given.
   */
  async prune(mobInUse?: (desc: string) => boolean, ids?: string[]): Promise<number> {
    await this.keys();
    const byId = new Map(this.d.rooms().map(r => [r.id, r]));
    const ent = this.entrances();
    const busy = new Set((this.job?.items ?? []).filter(i => i.state === 'sent' || i.state === 'todo' || i.state === 'copy').map(i => viewKey(i.roomId, i.facing)));
    const keys = [...this.pictured!].filter(k => !ids || ids.includes(k.split('|')[0]));
    const gone: string[] = [];
    for (const k of keys) {
      if (busy.has(k)) continue;
      // a mob's picture is shown by its description in any fight: only broken ones go (a whole combat line taken for a description)
      // an area's picture: gone with its area
      if (k.startsWith('area:')) { if (!ids && this.d.areaName && this.d.areaName(k.slice(5)) === null) gone.push(k); continue; }
      if (k.startsWith('mob:')) { if (!ids && (/,\s*while\b|\balso fighting\b/.test(k) || (mobInUse && false))) gone.push(k); continue; }
      const [id, f] = k.split('|');
      const r = byId.get(id);
      if (!r) { if (!ids) gone.push(k); continue; } // (a room no longer on the map)
      const views = viewsOf(r, ent);
      const wide = views.length === 1 && views[0] === undefined;
      if (f !== undefined) { if (!views.includes(f) && (!wide || this.pictured!.has(id))) gone.push(k); continue; }
      // its old wide picture, now that every view by a way in is painted
      if (!wide && views.every(v => this.pictured!.has(viewKey(id, v)))) gone.push(k);
    }
    for (const k of gone) { await this.d.mud.imageDelete(k).catch(() => undefined); this.pictured!.delete(k); this.cache.delete(k); }
    if (gone.length) this.show(this.d.shown());
    return gone.length;
  }

  /** Delete the picture shown (that one view). */
  private async remove(r: Room) {
    const k = this.shownKey.get(r.id);
    if (!k) return;
    await this.d.mud.imageDelete(k);
    this.cache.set(k, null); this.ready.delete(k); this.pictured?.delete(k);
    this.show(this.d.shown());
  }
}

/** How long ago, roughly: "5 min", "3 h 10 min", "2 days". */
function ago(iso: string): string {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  return `${Math.round(m / 1440)} days`;
}
