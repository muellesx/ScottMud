// The game panel's picture, painted by Google Gemini, saved by the main process.
//
// Two kinds (2026-12-21, the player's design):
// - an area's one picture ("area:a3"), standing for the whole of it: painted by itself once the last of its rooms is
//   described, or earlier by the player's button. While Scar walks, it's the only picture shown.
// - a room's own picture ("roomId"), painted only when the player asks (the paint button, /room repaint, /picture),
//   for a room he spends time in. It fades in over the area's once he has stood in the room AREA_DWELL_MS.
// A room's own picture shows only once it's switched on (2026-12-23, the player's wish: every room's own picture was
// switched off, none deleted). Painting one switches it on; "paint this room" where a room has one switched off
// switches it back on rather than painting it again. Kept in localStorage 'roomPicsOn'.
// (Rooms painted before this may still have their old views, "roomId|north": one of them is shown as the room's
// picture; /picture cleanup leaves each room one.)

import type { ClientApi, PictureSettings } from '../shared/types';
import { DEFAULT_PICTURES } from '../shared/types';
import { Room, roomTitle, exploreStatus } from './mapper';

export interface PictureDeps {
  /** A picture's link no longer kept here: its bytes can go (app.ts picUrlDone). */
  release?: (url: string) => void;
  mud: ClientApi;
  settings(): PictureSettings | undefined;
  /** The room the panel shows now. */
  shown(): Room | null;
  notice(text: string): void;
  /** Every room on the map. */
  rooms(): Room[];
  /** The picture behind the map was changed (null = none). */
  background(img: HTMLImageElement | null): void;
  /** A map area's name (null: no such area any more). */
  areaName?(id: string): string | null;
  /** The art style guide of the area a room is in (its map area, else its zone; written by Claude in /maintain), keyed by artGroup, and the room that sets its look. */
  area?(r: Room): { zone: string; guide: string; anchor?: string } | undefined;
}

/** Which art group a room's style guide comes from: its area ("area:a3") if it's in one, else its stretch or zone. */
export const artGroup = (r: Room): string | undefined => (r.areaId ? `area:${r.areaId}` : stretchGroup?.(r) ?? r.zone);
/** The stretch a room in no area belongs to ("stretch:<id>"), set by the app (it knows the map). */
let stretchGroup: ((r: Room) => string | undefined) | null = null;
export function setStretchGroup(f: (r: Room) => string | undefined) { stretchGroup = f; }

/** What a room's picture is painted with besides its own text: its area's look, what's around it, its area's picture. */
export interface PaintContext { guide?: string; around?: string; areaRef?: boolean }

/**
 * Areas: each has one picture standing for the whole of it ("area:a3"). While Scar walks, the room panel shows only
 * his area's picture (the same picture from room to room: nothing to load or redraw); once he has stood in one room
 * AREA_DWELL_MS, it cross-fades to that room's own picture, where it has one.
 */
export const areaKey = (areaId: string) => `area:${areaId}`;
export const AREA_DWELL_MS = 10_000;

/** A room indoors, by its title or the start of its description. */
const INDOORS = /\b(?:inside|indoors|interior|bedroom|living room|kitchen|room|office|shop|store|bank|post office|tavern|inn|jail(?:house)?|guild|chamber|cellar|attic|smithy|warehouse)\b/i;

/**
 * Said near the start and at the end of a place's prompt: a place described direction by direction (a crossing of two halls) came back
 * as a view of each, tiled into one picture (the Entrance Hall, 2026-12-31).
 */
const ONE_SCENE = 'Paint ONE single continuous scene, seen from one spot at one moment, filling the whole square edge to edge. Never a collage, grid, tiles, split screen, comic panels, diptych, triptych, inset or several views in one image: no dividing lines, borders or frames.';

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
    ONE_SCENE,
    guide ? `The look of this whole area: ${flat(guide)}` : '',
    `This one picture stands for the whole of ${name}, not any one spot in it. Show its main parts together in a single scene, laid out as the places below say they lie, so that someone who knows ${name} would recognise all of it at a glance.`,
    'Viewpoint: from a rise, hillside, tower or other high ground at its edge, looking out over the whole place in a wide view; near things at the bottom, the far side of it toward the horizon. A painting, not a map: no labels, no plan or diagram, no straight-down view.',
    `Area: ${name}.`,
    list ? `What it is made of (kinds of place, with how many there are): ${list}.` : '',
    inside.length ? `Buildings in it (seen from outside): ${inside.slice(0, 30).join('; ')}.` : '',
    lines.length ? `What its parts look like (all in the one view, never a picture of each):\n${lines.join('\n')}` : '',
    ONE_SCENE,
  ].filter(Boolean).join('\n\n');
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
    ONE_SCENE,
    ctx.guide ? `The look of this whole area (every place in it is painted to match): ${flat(ctx.guide)}` : '',
    'Viewpoint: a first-person view at eye level from this place, facing one way: the one that shows its most striking feature. What lies behind the viewer or out of sight to the sides is left out, even where the description tells of it.',
    // (said outright: left to itself, the model paints a high, wide establishing shot)
    'Camera: exactly what a person of ordinary height sees standing on the ground here, eyes about 1.6 metres up, looking straight ahead, not down. The horizon sits near the middle of the picture; the ground starts at the bottom edge, close to the viewer. A natural field of view, like a first-person game. Never a high, overhead, bird\'s-eye, isometric, three-quarter or cutaway view, and never a view from above or from outside the place.',
    ctx.areaRef ? 'The attached picture is of the whole area this place is in, already painted. Match its style, colours, light, time of day and materials exactly, so they look like one world, but not its camera: this is one place in it, close up and at eye level. Paint this place as described below, not a copy of it.' : '',
    `Place: ${roomTitle(r)}.`,
    `Description: ${text}`,
    seen ? `Details here: ${seen.slice(0, 900)}` : '',
    ctx.around ? `Around it (only what would be seen from here, through an opening or in the distance; the rest left out): ${ctx.around}` : '',
    ONE_SCENE,
  ].filter(Boolean).join('\n\n');
}

export class RoomPictures {
  /** Picture keys saved (rooms', areas', and others such as mobs'), loaded once, then kept up to date. */
  private pictured: Set<string> | null = null;
  private cache = new Map<string, string | null>();
  private busy = new Set<string>();
  private errors = new Map<string, string>();
  /**
   * Pace: moving fast (each room left within FAST_MS of reaching it: a route, a speedwalk), rooms' own pictures
   * aren't loaded or shown; once he stops, the room he's in shows. An area's picture shows whatever the pace.
   */
  static readonly FAST_MS = 900;
  private lastRoom: string | null = null;
  private lastMoveAt = 0;
  private fast = false;
  private settleTimer: number | undefined;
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

  private async keys(): Promise<Set<string>> {
    try { this.pictured ??= new Set(await this.d.mud.imageList()); } catch { this.pictured ??= new Set(); }
    return this.pictured;
  }
  /** Every picture key of a room: its own ("roomId"), and any old views ("roomId|north"). */
  private roomKeys(id: string): string[] { return [...(this.pictured ?? [])].filter(k => k === id || k.startsWith(`${id}|`)).sort(); }

  /** Rooms whose own picture is switched on (the rest are kept, not shown). */
  private on: Set<string> = (() => { try { return new Set(JSON.parse(localStorage.getItem('roomPicsOn') ?? '[]') as string[]); } catch { return new Set<string>(); } })();
  private setOn(id: string, v: boolean) {
    if (v) this.on.add(id); else this.on.delete(id);
    try { localStorage.setItem('roomPicsOn', JSON.stringify([...this.on])); } catch { /* (no storage: tests) */ }
  }
  /** It has a picture of its own, switched off (painting it switches it back on). */
  isOff(r: Room): boolean { return !this.on.has(r.id) && !!this.pictured && !!this.pick(r); }
  /** The room's own picture, if it has one and it's switched on. */
  private shownPick(r: Room): string | null { return this.on.has(r.id) ? this.pick(r) : null; }
  /** The room's own picture (switched on or not): "roomId", else one of its old views. */
  private pick(r: Room): string | null {
    const all = this.roomKeys(r.id);
    return all.includes(r.id) ? r.id : all[0] ?? null;
  }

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
      window.clearTimeout(this.settleTimer);
      // (stood here long enough: from the area's picture to the room's own, fading)
      window.clearTimeout(this.dwellTimer); this.fadeFor = null;
      this.dwellTimer = window.setTimeout(() => { if (this.d.shown()?.id === id) { this.fadeFor = id; this.show(this.d.shown()); } }, AREA_DWELL_MS);
      // (stopped here: show it)
      if (this.fast) this.settleTimer = window.setTimeout(() => { this.fast = false; if (this.d.shown()?.id === id) this.show(this.d.shown()); }, RoomPictures.FAST_MS);
    }
    const aKey = r.areaId ? areaKey(r.areaId) : null;
    const hasArea = !!aKey && !!this.pictured?.has(aKey);
    const roomKey = this.pictured ? this.shownPick(r) : null;
    // walking: the area's picture; stood here AREA_DWELL_MS: the room's own (if it has one)
    const key = hasArea && (Date.now() - this.lastMoveAt < AREA_DWELL_MS || !roomKey) ? aKey : roomKey;
    const isArea = !!key && key === aKey;
    // moving fast: no room's own picture is loaded. The area's is the same from room to room.
    for (const k of new Set([key, hasArea ? aKey : null])) {
      if (!k || this.cache.has(k) || (this.fast && k !== aKey)) continue;
      this.cache.set(k, null);
      void this.d.mud.imageLoad(k).then(url => { if (url && !this.cache.get(k)) { this.remember(k, url); if (this.d.shown()?.id === id) this.show(r); } });
    }
    let url = key && (!this.fast || isArea) ? this.cache.get(key) ?? null : null;
    let showKey = key;
    // (the room's own still loading: the area's stays up meanwhile)
    if (!url && hasArea && !isArea) { url = this.cache.get(aKey!) ?? null; showKey = aKey; }
    if (url && showKey) {
      const cur = this.img.getAttribute('src');
      // (the dwell's switch, from the area's picture to the room's own: faded)
      if (this.fadeFor === id && showKey !== aKey && !this.img.hidden && cur && cur !== url) { this.fadeFor = null; this.fadeTo(url, showKey); }
      else if (cur !== url) { this.endFade(); this.img.hidden = false; this.img.dataset.picKey = showKey; this.img.src = url; this.letGo(cur); } // the load event hands it to the map
      else if (this.img.complete) this.d.background(this.img);
    } else { this.endFade(); const was = this.img.getAttribute('src'); this.img.hidden = true; this.img.removeAttribute('src'); this.letGo(was); this.d.background(null); }
    const busy = this.busy.has(id);
    const make = this.$('room-picture-make') as HTMLButtonElement;
    const off = !!this.pictured && !roomKey && !!this.pick(r);
    make.title = busy ? 'Painting…' : off ? 'Show this room\'s own picture again (it has one, switched off: nothing is painted)' : 'Paint this room\'s own picture (Google Gemini): shown once Scar has stood here a while';
    make.setAttribute('aria-label', busy ? 'Painting' : 'Paint this room');
    make.classList.toggle('busy', busy);
    make.disabled = busy || !r.desc.trim() && r.name.length <= 80;
    // Delete: the room's own picture if it has one, else its area's
    const del = this.$('room-picture-del') as HTMLButtonElement;
    const delKey = this.deleteKey(r);
    del.hidden = !delKey || busy || (delKey === aKey && this.busy.has(aKey));
    del.title = delKey === aKey ? 'Delete this area\'s picture' : 'Delete this room\'s picture';
    // (the area's one picture: painted when its last room is described, or now, by hand)
    const ab = document.getElementById('room-picture-area') as HTMLButtonElement | null;
    const aBusy = !!aKey && this.busy.has(aKey);
    const aName = r.areaId ? this.d.areaName?.(r.areaId) ?? 'this area' : '';
    if (ab) {
      ab.hidden = !r.areaId || !(aBusy || (this.hasKey && !hasArea)); // (none once the area has its picture)
      ab.disabled = aBusy;
      ab.classList.toggle('busy', aBusy);
      ab.title = aBusy ? `Painting the picture of ${aName}…` : `Paint ${aName}'s picture now (Google Gemini). Otherwise it's painted when the last of its rooms is described.`;
    }
    // (none once the room has a picture of its own: Delete it to paint another)
    make.hidden = !(busy || this.errors.has(id) || ((this.hasKey || off) && !roomKey));
    // (the lower right of the picture: paint the room, paint the area, Delete; with no picture, the paint button larger)
    this.$('room-picture-actions').hidden = make.hidden && (!ab || ab.hidden) && del.hidden;
    this.$('room-picture-actions').classList.toggle('no-pic', !url);
    const status = this.$('room-picture-status');
    status.textContent = busy ? 'Gemini is painting this room (usually 10–30 s). You can keep playing.' : aBusy ? `Gemini is painting ${aName}'s picture. You can keep playing.` : this.errors.get(id) ?? '';
    status.classList.toggle('error', !busy && this.errors.has(id));
    status.hidden = !status.textContent;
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
        this.remember(key, res.dataUrl); this.pictured?.add(key);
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
  /** A picture's link dropped from the caches: its bytes are let go, unless it's still shown. */
  private letGo(url: string | null | undefined) {
    if (!url || !this.d.release) return;
    if (this.img.getAttribute('src') === url) return;
    for (const v of this.cache.values()) if (v === url) return;
    if (this.under?.getAttribute('src') === url) return;
    this.d.release(url);
  }

  /** The player's own "paint this room": its one picture, painted (again, if it had one). */
  async make(r: Room, quiet = false): Promise<boolean> {
    if (this.busy.has(r.id)) return false;
    // (it has a picture of its own, switched off: switched back on, nothing painted)
    await this.keys();
    if (!this.on.has(r.id) && this.pick(r)) {
      this.setOn(r.id, true);
      this.lastMoveAt = 0; // (shown now, not after the dwell)
      if (!quiet) this.d.notice(`The picture of "${roomTitle(r)}" is shown again.`);
      this.show(this.d.shown());
      return true;
    }
    this.hasKey = await this.d.mud.geminiHasKey();
    if (!this.hasKey) {
      this.errors.set(r.id, 'Add a Gemini API key in Settings → Pictures first.');
      this.show(this.d.shown());
      return false;
    }
    await this.keys();
    const s = { ...DEFAULT_PICTURES, ...(this.d.settings() ?? {}) };
    this.busy.add(r.id);
    this.errors.delete(r.id);
    this.show(this.d.shown());
    let ok = false;
    try {
      const ctx = this.context(r);
      const refs = ctx.areaRef && r.areaId ? [areaKey(r.areaId)] : undefined;
      const res = await this.d.mud.imageGenerate(r.id, picturePrompt(r, s.style, ctx), s.model, undefined, refs);
      if (res.ok) {
        ok = true; this.remember(r.id, res.dataUrl); this.pictured?.add(r.id); this.setOn(r.id, true);
        if (!quiet) this.d.notice(`Picture of "${roomTitle(r)}" ready (${res.model}).`);
        void this.prune(undefined, [r.id]); // (its old views, if it had any: it has its one picture now)
      } else this.errors.set(r.id, res.error);
    } catch (e) {
      this.errors.set(r.id, e instanceof Error ? e.message : String(e));
    } finally {
      this.busy.delete(r.id);
      this.show(this.d.shown());
    }
    return ok;
  }

  /** A room's paint context: its area's style guide, its neighbours' names by direction, and its area's picture to match. */
  context(r: Room): PaintContext {
    const byId = new Map(this.d.rooms().map(x => [x.id, x]));
    const around = Object.entries(r.exits).flatMap(([dir, id]) => { const o = id ? byId.get(id) : undefined; return o ? [`${dir}: ${roomTitle(o)}`] : []; }).slice(0, 8).join('; ');
    return { guide: this.d.area?.(r)?.guide, around: around || undefined, areaRef: !!r.areaId && !!this.pictured?.has(areaKey(r.areaId)) };
  }

  /**
   * Pictures nothing shows any more, deleted from disk: a room gone from the map, an area gone, a room's old views
   * past the one it keeps (its own picture if it has one, else its first view), a broken mob picture (a whole
   * combat line taken for its description). Only these rooms' when `ids` is given.
   */
  async prune(_mobInUse?: (desc: string) => boolean, ids?: string[]): Promise<number> {
    await this.keys();
    const byId = new Map(this.d.rooms().map(r => [r.id, r]));
    const keys = [...this.pictured!].filter(k => !ids || ids.includes(k.split('|')[0]));
    const gone: string[] = [];
    for (const k of keys) {
      // an area's picture: gone with its area
      if (k.startsWith('area:')) { if (!ids && this.d.areaName && this.d.areaName(k.slice(5)) === null) gone.push(k); continue; }
      // a mob's picture is shown by its description in any fight: only broken ones go
      if (k.startsWith('mob:')) { if (!ids && /,\s*while\b|\balso fighting\b/.test(k)) gone.push(k); continue; }
      if (/^[a-z]+:/.test(k)) continue; // (other kinds, kept by their own code: objects, players, portraits, templates…)
      const id = k.split('|')[0];
      const r = byId.get(id);
      if (!r) { if (!ids) gone.push(k); continue; } // (a room no longer on the map)
      if (k !== this.pick(r)) gone.push(k); // (one picture a room)
    }
    for (const k of gone) { await this.d.mud.imageDelete(k).catch(() => undefined); this.pictured!.delete(k); this.cache.delete(k); }
    if (gone.length) this.show(this.d.shown());
    return gone.length;
  }

  /** What Delete deletes: the room's own picture if it has one, else its area's. */
  private deleteKey(r: Room): string | null {
    if (!this.pictured) return null;
    const own = this.shownPick(r);
    if (own) return own;
    const a = r.areaId ? areaKey(r.areaId) : null;
    return a && this.pictured.has(a) ? a : null;
  }
  private async remove(r: Room) {
    const k = this.deleteKey(r);
    if (!k) return;
    await this.d.mud.imageDelete(k);
    this.cache.set(k, null); this.pictured?.delete(k);
    this.show(this.d.shown());
  }
}
