// Canvas map renderer: zoom (wheel), click to select, double-click to travel. Drag on empty space
// selects the rooms in a box, with the floors above and below (⌥+drag: this level only; Shift+drag
// adds to the selection, Shift+click adds or removes one);
// dragging a room (or any selected one) moves it (the whole group). Pan with the right mouse button
// held (or Ctrl and the left); a right click that doesn't move opens the menu. Esc clears the selection.

import { type PlaceId, yes } from './roomfacts';
import { herbLabel, herbsOnlyPossible } from './herbs';
import type { Mapper, Room } from './mapper';
import { dirVector, linkMatchesExit, exploreStatus, roomTitle, hiddenExits, normalizeDir } from './mapper';

/** The "you are here" marker. */
export interface ScarMarker {
  color: 'blue' | 'purple';
  shape: 'dot' | 'arrow' | 'glass' | 'checklist' | 'anchor';
  /** For an arrow: the way he's heading (map x right, y down). */
  heading?: { dx: number; dy: number };
  /** A wizard's cap over the marker: Claude is guiding a quest. */
  cap?: boolean;
  /** Crossed swords beside the marker: grind mode (you fight, Claude watches and loots). */
  swords?: boolean;
}

/** A room's herb record for its tooltip: a herb spot and every herb found there, or that it has none. */
function herbTip(r: Room, m: Mapper, wanted: (r: Room) => string[] = () => []): string {
  const h = r.herbs;
  if (!h) return '';
  if (h.spot === 'none') return '\n✕ No herbs to search for here';
  const f = Object.entries(h.found ?? {}).sort((a, b) => b[1].n - a[1].n);
  const st = m.herbState(r);
  const at = st.until ? new Date(st.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  // (the last search found something when a herb's last find is that search)
  const lastFound = !!h.lastAt && Object.values(h.found ?? {}).some(x => x.last === h.lastAt);
  const now = st.state === 'spent' ? `\n   Searched out: worth searching again about ${at}`
    : st.state === 'picked' ? (lastFound ? '\n   One found: one more may still be there' : '\n   Searched twice, nothing found: one more try may still work')
    : st.state === 'missed' ? '\n   Searched once, nothing found: worth another try' : '';
  const want = wanted(r);
  return `${want.map(w => `\n🎯 ${w}`).join('')}\n${herbsOnlyPossible(r) ? '○ Possible herb spot' : '● Herb spot'}${f.length ? `: ${f.map(([n, x]) => `${herbLabel(n)}${x.n > 1 ? ` ×${x.n}` : ''}`).join(', ')}` : ' (nothing found here yet)'}${now}`;
}

/** How the dot, the map under it and the phantom glide (ms: the time constant of each; a step looks done in about three). */
const DOT_MS = 28, CAMERA_MS = 70, PHANTOM_MS = 60;
/** The game must be this far behind (ms) before the phantom shows. */
const PHANTOM_AFTER = 250;
/** Further than this in one go (squares) isn't glided over. */
const GLIDE_MAX = 8;

export class MapView {
  private ctx: CanvasRenderingContext2D;
  private scale = 1.3;
  private offset = { x: 0, y: 0 }; // pan offset in pixels
  follow = true;
  private viewZ: number | null = null;
  /** The zone being looked at when it isn't the one you're in (null = yours). */
  private viewZone: string | null = null;
  private drag: { x: number; y: number; moved: boolean; room: string | null; tile?: string; px: number; py: number; box: boolean; add?: boolean; alt?: boolean; sx: number; sy: number } | null = null;
  /** The selection was made with ⌥ held: this level only, so moving it leaves the floors above and below alone. */
  private levelOnly = false;
  /** Panning: the right button (or Ctrl+left) held down. A press that doesn't move opens the menu instead. */
  /** The canvas each area's shading is drawn on before it's laid on the map, blurred. */
  private areaCanvas?: HTMLCanvasElement;
  private pan: { x: number; y: number; moved: boolean; menu: { ox: number; oy: number; cx: number; cy: number } | null } | null = null;
  private pannedAt = 0;
  /** Right-click on a sub-map's tile. */
  onSubMapMenu: (zoneId: string, clientX: number, clientY: number) => void = () => {};
  selected: string | null = null;
  /** Rooms picked with Shift (box or click); dragging one of them moves them all. */
  multi = new Set<string>();
  /** Sub-map tiles picked with the rooms (by a drag box). */
  multiTiles = new Set<string>();
  /** Show exploration status dots. */
  showStatus = true;
  /** The shown room's picture, painted behind the map (dimmed so rooms and links stay readable). */
  background: HTMLImageElement | null = null;
  /** Drawn over the room's picture (the minimap on the game panel): its ground is a see-through shade, not solid. */
  onPicture = false;
  private hover: string | null = null;

  /** Why a room gets a dot (a quest tie-in, something of peculiar interest), or null for no dot. */
  marker: (room: Room) => string | null = () => null;
  /** Herbs found in a room that he's short of for a spell (a gold ring round its herb dot). */
  wantedHerbs: (room: Room) => string[] = () => [];
  onSelect: (room: Room | null) => void = () => {};
  onTravel: (room: Room) => void = () => {};
  /**
   * How to show where Scar is: blue when you have him, purple while Claude is in control; a dot, an
   * arrow along the way he's heading, a magnifying glass (examining a room), a checklist (supplies),
   * or an arrow with a wizard's cap (guiding a quest).
   */
  scarMarker: () => ScarMarker = () => ({ color: 'blue', shape: 'dot' });
  /** Right-click on a room: the rooms it applies to (the whole picked group if the room is in it) and where to show the menu. */
  onContextMenu: (rooms: Room[], clientX: number, clientY: number) => void = () => {};
  onNotice: (text: string) => void = () => {};

  constructor(private canvas: HTMLCanvasElement, private mapper: Mapper, private tooltip: HTMLElement) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.draw()).observe(canvas.parentElement!);
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const scale = Math.max(0.25, Math.min(4, this.scale * f));
      if (scale === this.scale) return;
      // zoom about the point under the mouse: it stays where it is on screen
      const { ox, oy } = this.origin();
      const gx = (e.offsetX - ox) / this.cell, gy = (e.offsetY - oy) / this.cell;
      this.scale = scale;
      const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
      const nx = e.offsetX - gx * this.cell - (w / 2 - this.anchor.x * this.cell);
      const ny = e.offsetY - gy * this.cell - (h / 2 - this.anchor.y * this.cell);
      // (following you, with the mouse on you: keep following)
      if (!this.follow || Math.abs(nx) > 1 || Math.abs(ny) > 1) { this.follow = false; this.offset = { x: nx, y: ny }; }
      this.draw();
    }, { passive: false });
    // Drag empty space to select a box of rooms; drag a room to move it to another grid square;
    // right-drag (or Ctrl+drag) to pan.
    canvas.addEventListener('mousedown', e => {
      if (e.button === 2 || (e.button === 0 && e.ctrlKey)) {
        this.drag = null;
        this.pan = { x: e.clientX, y: e.clientY, moved: false, menu: null };
        return;
      }
      if (e.button !== 0) return;
      const bb = this.backBtn;
      if (bb && Math.hypot(e.offsetX - bb.x, e.offsetY - bb.y) <= bb.r + 2) {
        e.preventDefault(); e.stopPropagation();
        this.drag = null;
        this.showOuter();
        return;
      }
      const rb = this.recenterBtn;
      if (rb && e.button === 0 && Math.hypot(e.offsetX - rb.x, e.offsetY - rb.y) <= rb.r + 2) {
        e.preventDefault(); e.stopPropagation();
        this.drag = null;
        this.center();
        return;
      }
      const r = this.roomAt(e.offsetX, e.offsetY);
      const tile = r ? undefined : this.tileAt(e.offsetX, e.offsetY)?.zone;
      this.drag = { x: e.clientX, y: e.clientY, moved: false, room: r?.id ?? null, tile, px: e.offsetX, py: e.offsetY, box: !r && !tile, add: e.shiftKey, alt: e.altKey, sx: e.offsetX, sy: e.offsetY };
    });
    window.addEventListener('mousemove', e => {
      const p = this.pan;
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (this.rotation) return; // (walk mode keeps the map on Scar)
      if (!p.moved && Math.abs(dx) + Math.abs(dy) <= 3) return;
      p.moved = true; p.menu = null;
      this.tooltip.hidden = true;
      this.canvas.style.cursor = 'grabbing';
      this.follow = false; this.offset.x += dx; this.offset.y += dy; p.x = e.clientX; p.y = e.clientY;
      this.draw();
    });
    window.addEventListener('mouseup', () => {
      const p = this.pan;
      if (p) {
        this.pan = null;
        this.canvas.style.cursor = '';
        if (p.moved) this.pannedAt = Date.now();
        else if (p.menu) this.openMenu(p.menu.ox, p.menu.oy, p.menu.cx, p.menu.cy);
        return;
      }
      const d = this.drag;
      if (d?.box && d.moved) {
        if (!d.add) { this.multi.clear(); this.multiTiles.clear(); this.levelOnly = false; }
        const boxed = this.inBox(d);
        // ⌥ held: just this level (else the floors above and below come too)
        if (d.alt) this.levelOnly = true;
        const stacked = this.levelOnly ? [] : this.stackedOver(boxed);
        for (const id of [...boxed, ...stacked]) this.multi.add(id);
        const { ox, oy } = this.origin();
        const x0 = Math.min(d.sx, d.px), x1 = Math.max(d.sx, d.px), y0 = Math.min(d.sy, d.py), y1 = Math.max(d.sy, d.py), h = this.size / 2;
        for (const t of this.tiles()) { const cx = ox + t.x * this.cell, cy = oy + t.y * this.cell; if (cx + h >= x0 && cx - h <= x1 && cy + h >= y0 && cy - h <= y1) this.multiTiles.add(t.zone); }
        // the floors above and below bring their sub-maps too: every tile on another level whose door is
        // one of the rooms picked there (or one in the box, for a tile tucked straight above or below it)
        if (!this.levelOnly) {
          const picked = new Set([...boxed, ...stacked]);
          for (const z of this.mapper.subMapsOf(this.zone)) {
            const at = this.mapper.subTile(z.id);
            if (at && at.z !== this.z && this.mapper.doorsOf(z.id).some(dr => dr.inward && picked.has(dr.outside))) this.multiTiles.add(z.id);
          }
        }
        const nt = this.multiTiles.size;
        if (this.multi.size || nt) this.onNotice(`${this.multi.size} rooms${nt ? ` and ${nt} sub-map${nt === 1 ? '' : 's'}` : ''} selected${stacked.length ? ` (${stacked.length} rooms on the levels above and below; hold ⌥ while dragging the box for this level only)` : this.levelOnly ? ' on this level only' : ''}. Drag any of them to move the group; Esc clears.`);
        this.onSelect(this.selected ? this.mapper.data.rooms[this.selected] ?? null : null);
      } else if (d?.tile && d.moved) {
        const { ox, oy } = this.origin();
        const gx = Math.round((d.px - ox) / this.cell), gy = Math.round((d.py - oy) / this.cell);
        const at = this.mapper.subTile(d.tile);
        if (this.multiTiles.has(d.tile) && (this.multi.size || this.multiTiles.size > 1) && at) this.moveGroup([...this.multi], gx - at.x, gy - at.y, this.levelOnly || !!d.alt);
        else if (!this.mapper.moveSubTile(d.tile, gx, gy)) this.onNotice('That square is taken — drop the sub-map on an empty square.');
        this.canvas.style.cursor = '';
      } else if (d?.room && d.moved) {
        const { ox, oy } = this.origin();
        const gx = Math.round((d.px - ox) / this.cell), gy = Math.round((d.py - oy) / this.cell);
        const r = this.mapper.data.rooms[d.room];
        const group = this.multi.has(d.room) && (this.multi.size > 1 || this.multiTiles.size > 0);
        if (r) this.moveGroup(group ? [...this.multi] : [d.room], gx - r.x, gy - r.y, !!d.alt || (group && this.levelOnly));
        this.canvas.style.cursor = '';
      }
      setTimeout(() => { this.drag = null; this.draw(); }, 0);
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && (this.multi.size || this.multiTiles.size) && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) { this.multi.clear(); this.multiTiles.clear(); this.draw(); this.onSelect(this.selected ? this.mapper.data.rooms[this.selected] ?? null : null); }
    });
    canvas.addEventListener('mousemove', e => {
      if (this.pan) return;
      if (this.drag && (e.buttons & 1)) {
        if (this.rotation) return; // (the map turned with walk mode: click to select, nothing to drag)
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
        if (this.drag.moved && this.drag.box) {
          this.tooltip.hidden = true;
          this.drag.px = e.offsetX; this.drag.py = e.offsetY;
          this.draw();
        } else if (this.drag.moved && (this.drag.room || this.drag.tile)) {
          this.tooltip.hidden = true;
          this.drag.px = e.offsetX; this.drag.py = e.offsetY;
          this.canvas.style.cursor = 'grabbing';
          this.draw();
        }
        return;
      }
      const r = this.roomAt(e.offsetX, e.offsetY);
      const id = r?.id ?? null;
      const ht = r ? null : this.tileAt(e.offsetX, e.offsetY)?.zone ?? null;
      if (id !== this.hover || ht !== this.hoverTile) { this.hover = id; this.hoverTile = ht; this.draw(); }
      if (r) {
        this.tooltip.hidden = false;
        const refused = Object.entries(r.blocked ?? {}).map(([e, m]) => `\n✕ ${e}: ${m}`).join('');
        this.tooltip.textContent = `[${r.id}] ${roomTitle(r)}${r.area ? ` — ${r.area}` : ''}\nExits: ${Object.keys(r.exits).join(', ') || 'none'}${refused}\n${statusLine(r)}${(w => w.length ? `\n◌ Due another look: ${w.join('; ')}` : '')(this.staleWhy(r))}${(m => m ? `\n◆ ${m}` : '')(this.marker(r))}${this.secretRooms.has(r.id) ? '\n▨ Only reached by ways the game doesn\'t list' : ''}${herbTip(r, this.mapper, this.wantedHerbs)}${yes(r, 'dangerous') ? '\n⚠ Dangerous: Claude never goes in' : ''}${r.lock ? `\n▪ Locked with ${this.mapper.lockMates(r.id).length - 1} other room${this.mapper.lockMates(r.id).length === 2 ? '' : 's'}: Arrange keeps their layout` : ''}`;
        this.tooltip.style.left = `${e.offsetX + 14}px`;
        this.tooltip.style.top = `${e.offsetY + 14}px`;
      } else if (this.backBtn && Math.hypot(e.offsetX - this.backBtn.x, e.offsetY - this.backBtn.y) <= this.backBtn.r + 2) {
        const zn = this.mapper.zone(this.zone);
        this.tooltip.hidden = false;
        this.tooltip.textContent = `Out to ${this.mapper.zoneTitle(zn?.parent) || 'the outer map'} (just the view: you stay where you are)`;
        this.tooltip.style.left = `${e.offsetX + 14}px`;
        this.tooltip.style.top = `${e.offsetY + 14}px`;
      } else if (this.recenterBtn && Math.hypot(e.offsetX - this.recenterBtn.x, e.offsetY - this.recenterBtn.y) <= this.recenterBtn.r + 2) {
        this.tooltip.hidden = false;
        this.tooltip.textContent = 'Back to where you are';
        this.tooltip.style.left = `${e.offsetX + 14}px`;
        this.tooltip.style.top = `${e.offsetY + 14}px`;
      } else if (this.tileAt(e.offsetX, e.offsetY)) {
        const t = this.tileAt(e.offsetX, e.offsetY)!;
        const z = this.mapper.zone(t.zone)!;
        const n = Object.values(this.mapper.data.rooms).filter(x => x.zone === z.id).length;
        const ways = this.mapper.doorsOf(z.id).filter(d => d.inward).map(d => `"${d.exit}" from ${roomTitle(this.mapper.data.rooms[d.outside])}`);
        this.tooltip.hidden = false;
        this.tooltip.textContent = `Sub-map: ${z.name} · ${n} room${n === 1 ? '' : 's'}\n${ways.length ? `Ways in: ${ways.join('; ')}` : 'No way in known yet'}\nDouble-click to open it; drag to move it; right-click for more.`;
        this.tooltip.style.left = `${e.offsetX + 14}px`;
        this.tooltip.style.top = `${e.offsetY + 14}px`;
      } else this.tooltip.hidden = true;
    });
    canvas.addEventListener('mouseleave', () => { this.tooltip.hidden = true; this.hover = null; this.hoverTile = null; this.draw(); });
    canvas.addEventListener('click', e => {
      if (!this.drag) return; // (the zone pill)
      if (this.drag?.moved) return;
      const r = this.roomAt(e.offsetX, e.offsetY);
      if (e.shiftKey) {
        // Shift+click adds or removes a room (the first one shown is kept in the set too).
        if (r) {
          if (this.selected && !this.multi.size) this.multi.add(this.selected);
          if (this.multi.has(r.id)) this.multi.delete(r.id); else this.multi.add(r.id);
          this.selected = r.id;
          this.onSelect(r);
        } else {
          // (a sub-map's tile: in or out of the group too)
          const t = this.tileAt(e.offsetX, e.offsetY);
          if (t) {
            if (this.selected && !this.multi.size && !this.multiTiles.size) this.multi.add(this.selected);
            if (this.multiTiles.has(t.zone)) this.multiTiles.delete(t.zone); else this.multiTiles.add(t.zone);
            const n = this.multi.size, nt = this.multiTiles.size;
            this.onNotice(`${n} room${n === 1 ? '' : 's'}${nt ? ` and ${nt} sub-map${nt === 1 ? '' : 's'}` : ''} selected. Drag any of them to move the group; Esc clears.`);
          }
        }
        this.draw();
        return;
      }
      if (!r || !this.multi.has(r.id)) { this.multi.clear(); this.multiTiles.clear(); this.levelOnly = false; }
      this.selected = r?.id ?? null;
      this.onSelect(r);
      this.draw();
    });
    // The menu waits for the button to come up (the press may turn into a pan). Where the menu event
    // comes after the button is up, it opens at once, unless that press was a pan.
    canvas.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (this.pan) { if (!this.pan.moved) this.pan.menu = { ox: e.offsetX, oy: e.offsetY, cx: e.clientX, cy: e.clientY }; return; }
      if (Date.now() - this.pannedAt < 300) return;
      this.openMenu(e.offsetX, e.offsetY, e.clientX, e.clientY);
    });
    canvas.addEventListener('dblclick', e => {
      const r = this.roomAt(e.offsetX, e.offsetY);
      if (r) this.onTravel(r);
      else { const t = this.tileAt(e.offsetX, e.offsetY); if (t) this.openSubMap(t.zone); }
    });
  }

  /** The right-click menu for whatever is at (x, y): a room (or the selected group), a sub-map's tile, or a link. */
  private openMenu(x: number, y: number, cx: number, cy: number) {
    {
      const r = this.roomAt(x, y);
      if (!r) {
        const tile = this.tileAt(x, y);
        if (tile) { this.onSubMapMenu(tile.zone, cx, cy); return; }
        // on a link or an exit stub: its own menu (delete a false exit)
        const l = this.linkAt(x, y);
        if (l) { this.hotLink = l; this.draw(); this.onLinkMenu(l.room, l.dir, cx, cy); }
        return;
      }
      const group = this.multi.has(r.id) && this.multi.size > 1;
      if (!group) { this.multi.clear(); this.multiTiles.clear(); this.selected = r.id; this.onSelect(r); this.draw(); }
      const rooms = group ? [...this.multi].map(id => this.mapper.data.rooms[id]).filter(Boolean) : [r];
      this.onContextMenu(rooms, cx, cy);
    }
  }

  private hoverTile: string | null = null;
  /** The "back to where you are" button, when the map is panned away (null otherwise). */
  private recenterBtn: { x: number; y: number; r: number } | null = null;
  /** Whether the map is showing somewhere other than where Scar is (the toolbar's recenter button shows then). */
  private offCenter = false;
  /** Told when that changes. */
  onOffCenter?: (off: boolean) => void;
  /**
   * Move rooms together with everything that belongs with them: the floors above and below (whole
   * floors, see stackedOver), the sub-map tiles picked with them, and the tiles of sub-maps whose door
   * is one of them. One Undo puts it all back.
   */
  private moveGroup(ids: string[], dx: number, dy: number, levelOnly = false) {
    if (!dx && !dy) return;
    ids = [...new Set(ids.flatMap(id => this.mapper.lockMates(id)))]; // a locked block moves whole
    const rooms = [...new Set([...ids, ...(levelOnly ? [] : this.stackedOver(ids))])];
    const set = new Set(rooms);
    const tiles = new Set(this.multiTiles);
    const soft: string[] = [];
    for (const z of this.mapper.subMapsOf(this.zone)) if (!tiles.has(z.id) && this.mapper.doorsOf(z.id).some(dr => dr.inward && set.has(dr.outside))) { tiles.add(z.id); soft.push(z.id); }
    if (!this.mapper.moveRooms(rooms, dx, dy, 0, [...tiles], soft)) {
      const b = this.mapper.lastBlock;
      const lvl = b ? (b.z === this.z ? 'on this level' : `${Math.abs(b.z - this.z)} level${Math.abs(b.z - this.z) === 1 ? '' : 's'} ${b.z > this.z ? 'up' : 'down'}, which moves with it`) : '';
      this.onNotice(b ? `Can't move there: ${b.what} is in the way (${lvl}).${b.z !== this.z ? ' Hold ⌥ while dragging to move just this level.' : ''}` : 'That square is taken — drop the room on an empty square.');
      return;
    }
    const extra = rooms.length - ids.length;
    if (extra || (tiles.size && ids.length === 1)) this.onNotice(`Moved ${ids.length === 1 ? 'the room' : `${ids.length} rooms`}${extra ? `, the ${extra} room${extra === 1 ? '' : 's'} on the floors above and below` : ''}${tiles.size ? `${extra ? ' and' : ' with'} ${tiles.size} sub-map${tiles.size === 1 ? '' : 's'}` : ''}.`);
  }

  /** The sub-maps shown as tiles on the map being looked at (its level). */
  private tiles(): { zone: string; x: number; y: number }[] {
    return this.mapper.subMapsOf(this.zone).flatMap(z => { const at = this.mapper.subTile(z.id); return at && at.z === this.z ? [{ zone: z.id, x: at.x, y: at.y }] : []; });
  }
  tileAt(qx: number, qy: number): { zone: string; x: number; y: number } | null {
    const [px, py] = this.unrotate(qx, qy);
    const { ox, oy } = this.origin();
    const off = Math.max(2, this.size * 0.18);
    return this.tiles().find(t => { const cx = ox + t.x * this.cell, cy = oy + t.y * this.cell; return px >= cx - this.size / 2 - off - 2 && px <= cx + this.size / 2 + 2 && py >= cy - this.size / 2 - off - 2 && py <= cy + this.size / 2 + 2; }) ?? null;
  }
  /** Look at a sub-map's own map: at the room just inside its door (or its first room). */
  /**
   * Look at the map a sub-map is part of, centred on the sub-map's tile (just the view: Scar stays
   * where he is).
   */
  showOuter() {
    const zn = this.mapper.zone(this.zone);
    if (zn?.kind !== 'interior' || !zn.parent || !this.mapper.zone(zn.parent)) return;
    const at = this.mapper.subTile(zn.id);
    const door = this.mapper.doorsOf(zn.id).map(d => this.mapper.data.rooms[d.outside]).find(r => r?.zone === zn.parent);
    const spot = at ?? door;
    if (!spot) { this.showZone(zn.parent); return; }
    this.viewZone = zn.parent === this.focus()?.zone ? null : zn.parent;
    this.viewZ = spot.z; this.follow = false; this.anchor = { x: spot.x, y: spot.y }; this.offset = { x: 0, y: 0 };
    this.draw();
  }
  /** The "back out to the outer map" button beside a sub-map's title (null when not on one). */
  private backBtn: { x: number; y: number; r: number } | null = null;
  /** Rooms only reached by exits the game doesn't list (worked out each draw; drawn hatched). */
  private secretRooms = new Set<string>();

  openSubMap(zoneId: string) {
    const d = this.mapper.doorsOf(zoneId).find(x => x.inward);
    const first = d?.inside ?? Object.values(this.mapper.data.rooms).find(r => r.zone === zoneId)?.id;
    if (first) this.reveal(first);
  }

  /** Right-clicked link, drawn highlighted while its menu is open. */
  hotLink: { room: Room; dir: string } | null = null;
  onLinkMenu: (room: Room, dir: string, x: number, y: number) => void = () => {};

  /**
   * A link between two rooms that don't lie the way their exits say (a twisty area) is one smooth
   * curve: it leaves each room the way that room's exit points and bends round to meet. Null when the
   * link is drawn straight (both ways point at each other, or there's no direction to follow). The
   * pair is drawn once, by `owner` (one of the two rooms, whichever exit draws it); `hidden` when every
   * exit along it is unlisted (dotted).
   */
  private bend(r: Room, ex: string, t: Room, a: { x: number; y: number }, b: { x: number; y: number }): { c1: { x: number; y: number }; c2: { x: number; y: number }; owner: boolean; hidden: boolean } | null {
    const planar = (v: [number, number, number] | null) => (v && (v[0] || v[1]) ? v : null);
    const v = planar(dirVector(r.implied?.[ex] ?? ex));
    const back = Object.entries(t.exits).find(([e2, to]) => to === r.id && !t.transit?.[e2]);
    const w = back ? planar(dirVector(t.implied?.[back[0]] ?? back[0])) : null;
    const rStraight = !v || linkMatchesExit(r, t, r.implied?.[ex] ?? ex);
    const tStraight = !back || !w || linkMatchesExit(t, r, t.implied?.[back[0]] ?? back[0]);
    if (rStraight && tStraight) return null;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const k = Math.max(this.cell * 0.45, Math.min(this.cell * 1.4, dist * 0.45));
    const unit = (u: [number, number, number]) => { const L = Math.hypot(u[0], u[1]); return [u[0] / L, u[1] / L]; };
    const toward = (p: { x: number; y: number }, q: { x: number; y: number }) => ({ x: p.x + (q.x - p.x) * 0.3, y: p.y + (q.y - p.y) * 0.3 });
    const c1 = v ? { x: a.x + unit(v)[0] * k, y: a.y + unit(v)[1] * k } : toward(a, b);
    const c2 = w ? { x: b.x + unit(w)[0] * k, y: b.y + unit(w)[1] * k } : toward(b, a);
    const owner = !back || r.id < t.id;
    const hid = (room: Room, e: string) => hiddenExits(room).has(e);
    return { c1, c2, owner, hidden: hid(r, ex) && (!back || hid(t, back[0])) };
  }

  /**
   * The exit drawn under a point: a link line, an unexplored stub or a refused one (same shapes as
   * draw()). Up/down and ship exits are markers, not lines, so they aren't found here.
   */
  linkAt(px: number, py: number): { room: Room; dir: string } | null {
    const { ox, oy } = this.origin();
    const rooms = this.mapper.data.rooms, cell = this.cell, s = this.size;
    const pos = (r: Room) => ({ x: ox + r.x * cell, y: oy + r.y * cell });
    const segDist = (x1: number, y1: number, x2: number, y2: number) => {
      const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L)) : 0;
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    };
    let best: { room: Room; dir: string; d: number } | null = null;
    for (const r of Object.values(rooms)) {
      if (!this.shown(r)) continue;
      const a = pos(r);
      for (const [ex, to] of Object.entries(r.exits)) {
        const v = dirVector(r.implied?.[ex] ?? ex);
        if ((v && v[2] !== 0) || r.transit?.[ex]) continue;
        const t = to ? rooms[to] : undefined;
        let d: number;
        if (t && this.shown(t)) {
          const b = pos(t);
          const bn = this.bend(r, ex, t, a, b);
          if (!bn) d = segDist(a.x, a.y, b.x, b.y);
          else {
            // the curve, as short straight pieces
            d = Infinity;
            let p0 = a;
            for (let i = 1; i <= 16; i++) { const p1 = cubicAt(a, bn.c1, bn.c2, b, i / 16); d = Math.min(d, segDist(p0.x, p0.y, p1.x, p1.y)); p0 = p1; }
          }
          // the two halves of a two-way link: the half nearer this room belongs to its exit
          d += Math.hypot(px - a.x, py - a.y) > Math.hypot(px - b.x, py - b.y) ? 0.5 : 0;
        } else if (v) d = segDist(a.x + v[0] * s / 2, a.y + v[1] * s / 2, a.x + v[0] * cell * 0.42, a.y + v[1] * cell * 0.42);
        else continue;
        if (d <= Math.max(5, 4 * this.scale) && (!best || d < best.d)) best = { room: r, dir: ex, d };
      }
    }
    return best ? { room: best.room, dir: best.dir } : null;
  }

  /** Why a described room is due another look (its green fades): empty when it isn't. */
  staleWhy: (r: Room) => string[] = () => [];
  /** The rooms that are a kind of place (a shop, a bank, a pier…): each has its icon beside the room, and on a sub-map holding one. */
  placeRooms: (id: PlaceId) => Set<string> = () => new Set();
  /** The room his steed was left in, while it isn't with him. */
  steedRoom: () => string | null = () => null;
  /** Walk mode's heading up: the map turned by this much (radians) around its centre, so the way Scar faces points up. */
  rotation = 0;
  /** A point on the screen as it is on the unturned map (for finding what was clicked). */
  private unrotate(px: number, py: number): [number, number] {
    if (!this.rotation) return [px, py];
    const w = this.canvas.clientWidth / 2, h = this.canvas.clientHeight / 2, c = Math.cos(-this.rotation), s = Math.sin(-this.rotation);
    const x = px - w, y = py - h;
    return [w + x * c - y * s, h + x * s + y * c];
  }
  /** Areas drawn (a tint and a name for each): the map's Areas button. */
  showAreas = localStorage.getItem('mapAreas') !== 'off';
  private get cell() { return 34 * this.scale; }
  private get size() { return 16 * this.scale; }

  /**
   * Doors known only from inside: a sub-map room's exit out to a room of this map, where that outer room has no exit
   * back in (a gate that isn't among its room's obvious exits, only ever left by). Each gives the outer room a line
   * to the sub-map's tile, as a way in would. Up and down are left to the markers, as everywhere.
   */
  private oneWayTileLinks(): { room: Room; at: { x: number; y: number; z: number } }[] {
    const k = this.kept.tileLinks;
    if (k && k.zone === this.zone && k.z === this.z) return k.links;
    const links = this.findTileLinks();
    this.kept.tileLinks = { zone: this.zone, z: this.z, links };
    return links;
  }
  private findTileLinks(): { room: Room; at: { x: number; y: number; z: number } }[] {
    const out: { room: Room; at: { x: number; y: number; z: number } }[] = [];
    const rooms = this.mapper.data.rooms;
    for (const z of this.mapper.subMapsOf(this.zone)) {
      const at = this.mapper.subTile(z.id);
      if (!at) continue;
      const seen = new Set<string>();
      for (const d of this.mapper.doorsOf(z.id)) {
        if (d.inward || seen.has(d.outside)) continue;
        const o = rooms[d.outside], i = rooms[d.inside];
        if (!o || !i || o.zone !== z.parent || o.z !== at.z || !this.shown(o)) continue;
        const v = dirVector(i.implied?.[d.exit] ?? d.exit);
        if (v && v[2] !== 0) continue;
        // (the outer room already has a way into this sub-map: that one's line is drawn)
        if (Object.values(o.exits).some(t => t && rooms[t]?.zone === z.id)) continue;
        seen.add(d.outside);
        out.push({ room: o, at });
      }
    }
    return out;
  }

  center() { this.follow = true; this.viewZ = null; this.viewZone = null; this.offset = { x: 0, y: 0 }; this.draw(); }
  /** The zone shown: the one being looked at, else the one you're in. */
  get zone(): string | undefined { return this.viewZone ?? this.focus()?.zone; }
  /** Look at another zone's map (centred on its first room), or your own (null). */
  showZone(id: string | null) {
    if (!id || id === this.focus()?.zone) { this.center(); return; }
    const rs = Object.values(this.mapper.data.rooms).filter(r => r.zone === id);
    if (!rs.length) return;
    const first = rs.sort((a, b) => b.visits - a.visits)[0];
    this.viewZone = id; this.viewZ = first.z; this.follow = false; this.anchor = { x: first.x, y: first.y }; this.offset = { x: 0, y: 0 };
    this.draw();
  }
  /** Select a room and bring it into view, whichever zone and level it's on. */
  reveal(id: string) {
    const r = this.mapper.data.rooms[id];
    this.selected = id;
    if (!r || (r.zone === this.focus()?.zone && r.z === this.focus()?.z)) { this.center(); return; }
    this.viewZone = r.zone === this.focus()?.zone ? null : r.zone ?? null;
    this.viewZ = r.z; this.follow = false; this.anchor = { x: r.x, y: r.y }; this.offset = { x: 0, y: 0 };
    this.draw();
  }
  /** Is this room on the map being shown (its zone and level)? */
  private shown(r: Room): boolean { return r.z === this.z && r.zone === this.zone; }
  changeLevel(dz: number) { this.viewZ = this.z + dz; this.draw(); }
  showLevel(z: number) { this.viewZ = z; this.draw(); }
  get z(): number { return this.viewZ ?? this.focus()?.z ?? 0; }
  /** The room the map follows: the blue dot's (lead.ts), which the player's steps move, not the game catching up. */
  private focus(): Room | null { return this.mapper.leadRoom ?? this.mapper.current; }
  private get viewingOther(): boolean { return this.viewZone !== null && this.viewZone !== this.focus()?.zone; }

  private origin(): { ox: number; oy: number } {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const cur = this.focus();
    if (this.follow && cur && !this.viewingOther) { this.offset = { x: 0, y: 0 }; this.anchor = { x: this.cam.x, y: this.cam.y }; }
    return { ox: w / 2 - this.anchor.x * this.cell + this.offset.x, oy: h / 2 - this.anchor.y * this.cell + this.offset.y };
  }
  private anchor = { x: 0, y: 0 };

  // ---- moving smoothly: the dot, the map under it and the phantom dot each glide to where they belong (grid squares)

  /** What the map is centred on while it follows him, and the blue dot: both on their way to the dot's room. */
  private cam = { x: 0, y: 0 };
  private dot = { x: 0, y: 0 };
  /** The map and level they're on: on another, they're put there, with no glide across. */
  private glideOn = '';
  private glideAt = 0;
  /** The phantom dot: where the game has him so far, when that's behind. `since`: when it fell behind. */
  private phantom: { x: number; y: number; since: number; alpha: number } | null = null;

  /** Move everything on by the time gone since the last frame. What still has some way to go. */
  private glide(now: number): { map: boolean; dots: boolean } {
    const dt = Math.min(100, now - this.glideAt);
    this.glideAt = now;
    const to = this.focus();
    if (!to) { this.phantom = null; return { map: false, dots: false }; }
    const ease = (p: { x: number; y: number }, t: { x: number; y: number }, tau: number): boolean => {
      const dx = t.x - p.x, dy = t.y - p.y, k = 1 - Math.exp(-dt / tau);
      if (Math.hypot(dx, dy) < 0.015) { p.x = t.x; p.y = t.y; return false; }
      p.x += dx * k; p.y += dy * k;
      return true;
    };
    const on = `${to.zone}|${to.z}`;
    // (another map or level, or a way that jumps across this one: there at once)
    if (on !== this.glideOn || Math.hypot(to.x - this.dot.x, to.y - this.dot.y) > GLIDE_MAX) {
      this.glideOn = on; this.cam = { x: to.x, y: to.y }; this.dot = { x: to.x, y: to.y };
    }
    const dotMoving = ease(this.dot, to, DOT_MS), map = ease(this.cam, to, CAMERA_MS);
    // the phantom: only once the game is really behind (a step answered at once would flash it at every step)
    const game = this.mapper.current;
    const behind = !!game && game.id !== to.id && game.zone === to.zone && game.z === to.z;
    let ghost = false;
    if (behind && !this.phantom) this.phantom = { x: game.x, y: game.y, since: now, alpha: 0 };
    const g = this.phantom;
    if (g) {
      if (!game || game.zone !== to.zone || game.z !== to.z) this.phantom = null;
      else {
        const going = ease(g, game, PHANTOM_MS), show = behind && now - g.since > PHANTOM_AFTER;
        g.alpha = Math.max(0, Math.min(1, g.alpha + (show ? dt : behind ? 0 : -dt) / 120));
        if (!behind && (g.alpha === 0 || !going)) this.phantom = null; // (caught up)
        else ghost = going || !behind || g.alpha < 1;
      }
    }
    return { map: map && this.follow, dots: dotMoving || map || ghost };
  }
  private lastRoom: string | null = null;

  /** Rooms on this level whose squares touch the selection box. */
  /**
   * Everything above and below these rooms: up or down their stairs, then the whole of each floor
   * that reaches (every room joined to it, and further up or down from there), on the same map. The
   * boxed rooms' own level is left alone except for the rooms in the box, so a drag takes whole
   * buildings with it but never the outdoor map around them.
   */
  private stackedOver(ids: string[]): string[] {
    const rooms = this.mapper.data.rooms;
    const box = new Set(ids);
    const base = new Set(ids.map(id => rooms[id]?.z));
    const got = new Set(ids), out: string[] = [], q = [...ids];
    const limit = Math.max(40, ids.length * 2);
    while (q.length) {
      const r = rooms[q.shift()!];
      if (!r) continue;
      for (const [ex, to] of Object.entries(r.exits)) {
        const t = to ? rooms[to] : undefined;
        if (!t || got.has(t.id) || t.zone !== r.zone || r.transit?.[ex]) continue;
        if (box.has(r.id) && ex !== 'up' && ex !== 'down') continue; // from the box: only its stairs
        if (base.has(t.z) && !box.has(t.id)) continue;               // never out into the boxed level
        // (a floor far bigger than what's boxed isn't a building's floor but the outdoor map: Solace's bridge-walks,
        // boxed, came with the whole town on the ground below them, 514 rooms, 2026-12-25)
        if (t.z !== r.z && this.floorBigger(t, limit)) continue;
        got.add(t.id); out.push(t.id); q.push(t.id);
      }
    }
    return out;
  }

  /** Whether the floor room `from` is on (the rooms joined to it on its level, on its map) has more than `limit` rooms. */
  private floorBigger(from: Room, limit: number): boolean {
    const rooms = this.mapper.data.rooms;
    const seen = new Set([from.id]), q = [from];
    while (q.length) {
      const r = q.shift()!;
      for (const [ex, to] of Object.entries(r.exits)) {
        const t = to ? rooms[to] : undefined;
        if (!t || seen.has(t.id) || t.zone !== from.zone || t.z !== from.z || r.transit?.[ex]) continue;
        seen.add(t.id); if (seen.size > limit) return true; q.push(t);
      }
    }
    return false;
  }

  private inBox(d: { sx: number; sy: number; px: number; py: number }): string[] {
    const { ox, oy } = this.origin();
    const x0 = Math.min(d.sx, d.px), x1 = Math.max(d.sx, d.px), y0 = Math.min(d.sy, d.py), y1 = Math.max(d.sy, d.py);
    const h = this.size / 2;
    return Object.values(this.mapper.data.rooms).filter(r => {
      if (!this.shown(r)) return false;
      const cx = ox + r.x * this.cell, cy = oy + r.y * this.cell;
      return cx + h >= x0 && cx - h <= x1 && cy + h >= y0 && cy - h <= y1;
    }).map(r => r.id);
  }

  private roomAt(qx: number, qy: number): Room | null {
    const [px, py] = this.unrotate(qx, qy);
    const { ox, oy } = this.origin();
    const z = this.z;
    for (const r of Object.values(this.mapper.data.rooms)) {
      if (r.z !== z || r.zone !== this.zone) continue;
      const cx = ox + r.x * this.cell, cy = oy + r.y * this.cell;
      if (Math.abs(px - cx) <= this.size / 2 + 2 && Math.abs(py - cy) <= this.size / 2 + 2) return r;
    }
    return null;
  }

  /** How visible a room is (1 = fully): every room on the map shown is drawn in full (the distance fade is gone). */
  private alphaOf(_r: Room, _cur: Room | null): number { return 1; }

  /** How visible a sub-map's tile is: it fades like a room on its square would. */
  /** Scar's marker: blue (you) or purple (Claude in control), as a dot, arrow, magnifying glass or checklist, maybe with a wizard's cap. */
  private drawMarker(ctx: CanvasRenderingContext2D, x: number, y: number, rad: number, mk: ScarMarker) {
    const fill = mk.color === 'purple' ? '#8b3fd9' : '#2f7bf5';
    const shadow = () => { ctx.shadowColor = 'rgba(0, 0, 0, 0.6)'; ctx.shadowBlur = 4; };
    const noShadow = () => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; };
    const outlineFill = (path: () => void, edge = 4) => {
      path(); shadow(); ctx.lineJoin = 'round'; ctx.lineWidth = edge; ctx.strokeStyle = '#ffffff'; ctx.stroke(); noShadow();
      path(); ctx.fillStyle = fill; ctx.fill(); ctx.lineJoin = 'miter';
    };
    if (mk.shape === 'arrow') {
      const a = Math.atan2(mk.heading?.dy ?? -1, mk.heading?.dx ?? 0);
      const R = rad * 1.55;
      const pts = [[R, 0], [-R * 0.75, R * 0.72], [-R * 0.35, 0], [-R * 0.75, -R * 0.72]].map(([px, py]) => [x + px * Math.cos(a) - py * Math.sin(a), y + px * Math.sin(a) + py * Math.cos(a)]);
      outlineFill(() => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (const q of pts.slice(1)) ctx.lineTo(q[0], q[1]); ctx.closePath(); });
    } else if (mk.shape === 'glass') {
      // a magnifying glass: a ring (the lens) and a handle down to the right
      const r = rad * 0.9, cx = x - rad * 0.25, cy = y - rad * 0.25;
      const hx = cx + r * 0.7, hy = cy + r * 0.7, ex = x + rad * 1.25, ey = y + rad * 1.25;
      ctx.lineCap = 'round';
      shadow(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = rad * 0.75;
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.lineWidth = rad * 0.6; ctx.stroke(); noShadow();
      ctx.strokeStyle = fill; ctx.lineWidth = rad * 0.42;
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.lineWidth = rad * 0.3; ctx.stroke(); // (the lens is clear: the room shows through)
      ctx.lineCap = 'butt';
    } else if (mk.shape === 'checklist') {
      // a clipboard with ticked lines
      const w = rad * 1.7, h = rad * 2.1, L = x - w / 2, T = y - h / 2, cr = rad * 0.25;
      outlineFill(() => { ctx.beginPath(); ctx.roundRect(L, T, w, h, cr); });
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, rad * 0.16); ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const ly = T + h * (0.28 + i * 0.25);
        ctx.beginPath(); ctx.moveTo(L + w * 0.18, ly); ctx.lineTo(L + w * 0.28, ly + h * 0.06); ctx.lineTo(L + w * 0.42, ly - h * 0.07); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(L + w * 0.52, ly); ctx.lineTo(L + w * 0.82, ly); ctx.stroke();
      }
      ctx.lineCap = 'butt';
    } else if (mk.shape === 'anchor') {
      // a ship's anchor: waiting for the ship, or aboard until the right port
      const r = rad * 1.25;
      shadow(); ctx.beginPath(); ctx.arc(x, y, r + 2, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); noShadow();
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = `bold ${Math.round(r * 1.35)}px -apple-system, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('⚓', x, y + r * 0.05);
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    } else {
      // a dot with a white ring
      shadow(); ctx.beginPath(); ctx.arc(x, y, rad + 2, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); noShadow();
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
    }
    if (mk.swords) {
      // crossed swords at the lower left: grind mode is on
      const sx = x - rad * 1.15, sy = y + rad * 1.05, r = rad * 0.75;
      ctx.save();
      shadow(); ctx.beginPath(); ctx.arc(sx, sy, r + 1.5, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); noShadow();
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fillStyle = '#8b3fd9'; ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = `bold ${Math.round(r * 1.4)}px -apple-system, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('⚔', sx, sy + r * 0.05);
      ctx.restore();
    }
    if (mk.cap) {
      // a wizard's cap above the marker: a tall cone on a brim, a star on it
      const bx = x + rad * 0.9, by = y - rad * 1.1, bw = rad * 1.5, ch = rad * 1.9;
      outlineFill(() => {
        ctx.beginPath();
        ctx.moveTo(bx - bw / 2, by); ctx.lineTo(bx + bw * 0.12, by - ch); ctx.lineTo(bx + bw / 2, by);
        ctx.ellipse(bx, by, bw * 0.75, rad * 0.28, 0, 0, Math.PI * 2);
      }, 3);
      ctx.fillStyle = '#ffd84a'; ctx.font = `${Math.max(6, rad * 0.8)}px -apple-system, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('★', bx + bw * 0.02, by - ch * 0.42);
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    }
  }

  private tileAlpha(t: { x: number; y: number }, cur: Room | null): number {
    return this.alphaOf({ x: t.x, y: t.y, z: this.z } as Room, cur);
  }

  private blurCache: { key: string; w: number; h: number; canvas: HTMLCanvasElement } | null = null;
  /** Blurred grounds made ahead of time or lately (by picture and size): walking back and forth, or into a room
   *  whose picture was got ready while Scar stood still, needs no blur made then. A few only (each is a full canvas). */
  private blurs = new Map<string, { key: string; w: number; h: number; canvas: HTMLCanvasElement }>();
  /** Which picture an image is (the room panel reuses one image for every room): its picture key, else its source. */
  private static picId(img: HTMLImageElement): string { const src = img.currentSrc || img.src; return img.dataset.picKey ? `${img.dataset.picKey}|${src.length}|${src.slice(-48)}` : src; } // (a repaint: another picture under the same key)
  /** Make the blurred ground for a picture now, at the map's present size (while Scar is still: none to make later). */
  prepareBackground(img: HTMLImageElement) {
    if (!img.naturalWidth) return;
    const dpr = window.devicePixelRatio || 1, w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w && h) this.blurFor(img, w, h, dpr);
  }
  private blurFor(bg: HTMLImageElement, w: number, h: number, dpr: number) {
    const W = Math.round(w * dpr), H = Math.round(h * dpr), key = MapView.picId(bg), id = `${W}x${H}|${key}`;
    const have = this.blurs.get(id);
    if (have) { this.blurs.delete(id); this.blurs.set(id, have); return have; } // (most lately used last)
    const k = Math.max(w / bg.naturalWidth, h / bg.naturalHeight);
    const bw = bg.naturalWidth * k, bh = bg.naturalHeight * k, bx = (w - bw) / 2, by = (h - bh) / 2;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const b = c.getContext('2d')!;
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    b.filter = `blur(${Math.round(10 * dpr)}px) brightness(0.32) saturate(0.5)`;
    b.drawImage(bg, bx - 20, by - 20, bw + 40, bh + 40); // overscan so the blur has no light edges
    b.filter = 'none';
    const made = { key, w: W, h: H, canvas: c };
    this.blurs.set(id, made);
    while (this.blurs.size > 10) this.blurs.delete(this.blurs.keys().next().value!);
    return made;
  }
  private maskCanvas = document.createElement('canvas');

  /**
   * The room's picture behind the map, readable whatever it shows: the picture itself, lightly dimmed,
   * and over the area the map covers (traced by `shape`) a blurred, darkened copy with soft edges,
   * so rooms and links always sit on a calm, dark ground.
   */
  private drawBackground(bg: HTMLImageElement, w: number, h: number, dpr: number, bgColor: string, shape: (m: CanvasRenderingContext2D) => void) {
    if (!w || !h || !bg.naturalWidth || !bg.naturalHeight) return;
    const ctx = this.ctx;
    const k = Math.max(w / bg.naturalWidth, h / bg.naturalHeight);
    const bw = bg.naturalWidth * k, bh = bg.naturalHeight * k, bx = (w - bw) / 2, by = (h - bh) / 2;
    ctx.drawImage(bg, bx, by, bw, bh);
    ctx.globalAlpha = 0.2; ctx.fillStyle = bgColor; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    // blurred + darkened copy: only made when the picture or the map's size changes (by which picture it is: the
    // room panel's one image shows every room's), and kept for a few, so one got ready in advance is just used
    if (!this.blurCache || this.blurCache.key !== MapView.picId(bg) || this.blurCache.w !== W || this.blurCache.h !== H) this.blurCache = this.blurFor(bg, w, h, dpr);
    this.groundUnder(shape, dpr);
  }

  /** The calm ground (the picture blurred and darkened, feathered at the edges) under whatever `shape` traces. */
  private groundUnder(shape: (m: CanvasRenderingContext2D) => void, dpr: number) {
    // (nothing to draw onto at no size: the map hidden or folded away. A canvas of no size can't be drawn from, and
    // it threw on every draw)
    if (!this.blurCache || !this.blurCache.w || !this.blurCache.h) return;
    const ctx = this.ctx;
    const W = this.blurCache.w, H = this.blurCache.h;
    // the mask: where the map is, feathered
    const mk = this.maskCanvas;
    if (mk.width !== W || mk.height !== H) { mk.width = W; mk.height = H; }
    const m = mk.getContext('2d')!;
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.clearRect(0, 0, W, H);
    m.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.rotation) { const cw = this.canvas.clientWidth / 2, ch = this.canvas.clientHeight / 2; m.translate(cw, ch); m.rotate(this.rotation); m.translate(-cw, -ch); }
    m.fillStyle = '#fff'; m.strokeStyle = '#fff';
    shape(m);
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalCompositeOperation = 'source-in';
    m.drawImage(this.blurCache.canvas, 0, 0);
    m.globalCompositeOperation = 'source-over';
    // feathered edge: the shape is padded wider than this blur, so its inside stays fully covered
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.filter = `blur(${Math.round(2.5 * dpr)}px)`;
    ctx.drawImage(mk, 0, 0);
    ctx.drawImage(mk, 0, 0); // twice: a firmer edge before it fades out
    ctx.filter = 'none';
    ctx.restore();
  }

  /**
   * Redraw, at most once a frame: hover, drags, map changes and game text can ask many times in a
   * row, and only the last picture is ever seen.
   */
  draw() { this.mapDue = true; this.moved(); }
  /** The dot or the phantom moved: the next frame glides on (the map is drawn again only if it moves with them). */
  moved() {
    if (this.drawQueued) return;
    this.drawQueued = true;
    requestAnimationFrame(() => { this.drawQueued = false; this.frame(); });
  }
  private drawQueued = false;
  private mapDue = false;

  /** Set in a replay (REPLAY.md): nothing is drawn. */
  silent = false;
  drawNow() { this.mapDue = true; this.frame(); }
  private frame() {
    // (he stepped: the map comes back to him, however it was panned, leveled or turned to another area. The game
    // catching up behind him is no step: it leaves the map as it is)
    { const cur = this.focus(); if (cur && cur.id !== this.lastRoom) { if (this.lastRoom !== null) { this.follow = true; this.viewZ = null; this.viewZone = null; } this.lastRoom = cur.id; this.mapDue = true; } }
    if (this.silent) return;
    const going = this.glide(performance.now());
    if (this.mapDue || going.map) { this.mapDue = false; this.drawMap(); }
    this.drawOverlay();
    if (going.map || going.dots) this.moved();
  }

  private overlay: HTMLCanvasElement | null = null;
  private pulsing = false;

  /**
   * Scar's marker, on a layer of its own over the map, so it can pulse while Claude is in control
   * without redrawing the whole map every frame.
   */
  private drawOverlay() {
    if (!this.overlay) {
      const o = document.createElement('canvas');
      o.style.position = 'absolute'; o.style.inset = '0'; o.style.pointerEvents = 'none';
      this.canvas.after(o);
      this.overlay = o;
    }
    const o = this.overlay, dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (o.width !== w * dpr || o.height !== h * dpr) { o.width = w * dpr; o.height = h * dpr; o.style.width = `${w}px`; o.style.height = `${h}px`; }
    const ctx = o.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, o.width, o.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const mk = this.scarMarker();
    const { ox, oy } = this.origin();
    const rad = Math.max(4, this.size * 0.24);
    // (turned with the map in walk mode)
    const spot = (p: { x: number; y: number }) => {
      const x = ox + p.x * this.cell - w / 2, y = oy + p.y * this.cell - h / 2, c = Math.cos(this.rotation), sn = Math.sin(this.rotation);
      return { x: w / 2 + x * c - y * sn, y: h / 2 + x * sn + y * c, rad };
    };
    const me = this.focus(), here = !!me && this.shown(me);
    // Ahead of the game: the phantom dot, where it has him so far, follows him along
    if (here && this.phantom && this.phantom.alpha > 0) {
      const g = spot(this.phantom);
      ctx.globalAlpha = this.phantom.alpha * 0.65;
      ctx.fillStyle = '#9fd4ff'; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(g.x, g.y, rad * 0.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const at = here ? spot(this.dot) : null;
    const pulse = mk.color === 'purple';
    if (at) {
      if (pulse) {
        // Claude at work: a soft ring swells out from the marker, and the marker breathes
        const t = (performance.now() % 1400) / 1400;
        ctx.beginPath(); ctx.arc(at.x, at.y, at.rad * (1.2 + t * 1.6), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(139, 63, 217, ${0.55 * (1 - t)})`; ctx.lineWidth = Math.max(1.5, at.rad * 0.35); ctx.stroke();
        const k = 1 + 0.1 * Math.sin(t * Math.PI * 2);
        ctx.save(); ctx.translate(at.x, at.y); ctx.scale(k, k); ctx.translate(-at.x, -at.y);
        this.drawMarker(ctx, at.x, at.y, at.rad, mk);
        ctx.restore();
      } else this.drawMarker(ctx, at.x, at.y, at.rad, mk);
    }
    // keep pulsing while Claude is in control (only the overlay is redrawn)
    if (pulse && at && !this.pulsing) {
      this.pulsing = true;
      requestAnimationFrame(() => { this.pulsing = false; this.drawOverlay(); });
    }
  }

  private kept: { rev: number; rooms: Record<string, Room> | null; frame: NonNullable<Mapper['frame']>; byZone?: Map<string | undefined, Room[]>; tileLinks?: { zone: string | undefined; z: number; links: { room: Room; at: { x: number; y: number; z: number } }[] } } = { rev: -1, rooms: null, frame: {} };
  private drawMap() {
    // (the map can't change mid-draw: what's looked up again and again in one draw is found once: mapper.ts frame; and
    // kept for the next, while the map is the same: gliding draws it every frame)
    if (this.kept.rev !== this.mapper.rev || this.kept.rooms !== this.mapper.data.rooms) this.kept = { rev: this.mapper.rev, rooms: this.mapper.data.rooms, frame: {} };
    this.mapper.frame = this.kept.frame;
    try { this.drawMapNow(); } finally { this.mapper.frame = null; }
  }
  private secretRev = -1;
  /** The rooms reached only by ways the game doesn't list: worked out from the whole map, so only when it has changed and he isn't on the move. */
  private secretNow(all: Room[]): Set<string> {
    if (this.secretRev >= 0 && (this.secretRev === this.mapper.rev || this.mapper.lead.ahead || this.cam.x !== this.focus()?.x || this.cam.y !== this.focus()?.y)) return this.secretRooms;
    const reached = new Set<string>(), plainly = new Set<string>();
    for (const r of all) {
      const hid = r.hidden?.length || r.findings?.length ? hiddenExits(r) : null;
      for (const [e, to] of Object.entries(r.exits)) {
        if (!to || to === r.id) continue;
        reached.add(to);
        if (!hid?.has(e)) plainly.add(to);
      }
    }
    this.secretRev = this.mapper.rev;
    return this.secretRooms = new Set([...reached].filter(id => !plainly.has(id)));
  }
  private drawMapNow() {
    const c = this.canvas, dpr = window.devicePixelRatio || 1;
    const w = c.parentElement!.clientWidth, h = c.parentElement!.clientHeight;
    if (c.width !== w * dpr || c.height !== h * dpr) { c.width = w * dpr; c.height = h * dpr; c.style.width = `${w}px`; c.style.height = `${h}px`; }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(document.documentElement);
    const colors = new Map<string, string>();
    const col = (n: string) => { let c = colors.get(n); if (c === undefined) { c = css.getPropertyValue(n).trim(); colors.set(n, c); } return c; };
    if (this.onPicture) ctx.clearRect(0, 0, w, h); // (the panel behind it gives the tint: ui2.css #mini)
    else { ctx.fillStyle = col('--map-bg'); ctx.fillRect(0, 0, w, h); }
    const bg = this.background && this.background.complete && this.background.naturalWidth ? this.background : null;
    const { ox, oy } = this.origin();
    const z = this.z;
    const rooms = this.mapper.data.rooms;
    const cur = this.focus();
    const s = this.size, cell = this.cell;
    const pos = (r: Room) => ({ x: ox + r.x * cell, y: oy + r.y * cell });
    const alpha = (r: Room) => this.alphaOf(r, cur);
    // The rooms on the map and level shown, those in sight, and those with a link that is: found once, so a frame costs
    // what it shows and not what the whole map holds (8,392 rooms gone over ten times took 35 ms, 2026-12-28)
    const turned = this.rotation ? Math.hypot(w, h) / 2 : 0;
    const view = turned ? { x0: w / 2 - turned, x1: w / 2 + turned, y0: h / 2 - turned, y1: h / 2 + turned } : { x0: 0, x1: w, y0: 0, y1: h };
    const inSight = (x0: number, y0: number, x1: number, y1: number, m: number) => x1 >= view.x0 - m && x0 <= view.x1 + m && y1 >= view.y0 - m && y0 <= view.y1 + m;
    const zoneShown = this.zone, all = Object.values(rooms), level = all.filter(r => r.z === z && r.zone === zoneShown);
    const near = level.filter(r => { const p = pos(r); return inSight(p.x, p.y, p.x, p.y, cell * 3); });
    const linked = level.filter(r => {
      const p = pos(r);
      let x0 = p.x, x1 = p.x, y0 = p.y, y1 = p.y;
      for (const e in r.exits) {
        const to = r.exits[e], t = to ? rooms[to] : undefined;
        if (!t || t.z !== z || t.zone !== zoneShown) continue;
        const q = pos(t);
        x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
      }
      return inSight(x0, y0, x1, y1, cell * 3);
    });
    const byZone = () => { let ix = this.kept.byZone; if (!ix) { ix = this.kept.byZone = new Map(); for (const r of all) { const l = ix.get(r.zone); if (l) l.push(r); else ix.set(r.zone, [r]); } } return ix; };
    if (bg) this.drawBackground(bg, w, h, dpr, col('--map-bg'), (m: CanvasRenderingContext2D) => {
      // the area the map covers, tightly: a slightly padded square around each room on this level and a narrow band along each link
      const pad = Math.max(4, s * 0.2);
      m.lineCap = 'round'; m.lineJoin = 'round';
      m.lineWidth = Math.max(7, s * 0.4);
      // each room and link as faded as the room itself, so the dark ground fades out with the map
      for (const r of linked) {
        if (!this.shown(r)) continue;
        const ar = alpha(r);
        if (ar <= 0.01) continue;
        const a = pos(r);
        if (a.x < -cell * 2 || a.y < -cell * 2 || a.x > w + cell * 2 || a.y > h + cell * 2) continue;
        m.globalAlpha = ar;
        m.fillRect(a.x - s / 2 - pad, a.y - s / 2 - pad, s + pad * 2, s + pad * 2);
        for (const [ex, to] of Object.entries(r.exits)) {
          const t = to ? rooms[to] : undefined;
          const v = dirVector(r.implied?.[ex] ?? ex);
          m.beginPath();
          const tz = t && !this.shown(t) ? this.mapper.zone(t.zone) : undefined;
          const at = tz?.kind === 'interior' && tz.parent === r.zone ? this.mapper.subTile(tz.id) : null;
          if (t && this.shown(t)) { m.globalAlpha = Math.min(ar, alpha(t)); const b = pos(t); m.moveTo(a.x, a.y); const bn = this.bend(r, ex, t, a, b); if (bn) m.bezierCurveTo(bn.c1.x, bn.c1.y, bn.c2.x, bn.c2.y, b.x, b.y); else m.lineTo(b.x, b.y); }
          else if (at && at.z === r.z) { m.globalAlpha = Math.min(ar, this.tileAlpha(at, cur)); m.moveTo(a.x, a.y); m.lineTo(ox + at.x * cell, oy + at.y * cell); }
          else if (v && v[2] === 0) { m.globalAlpha = ar; m.moveTo(a.x, a.y); m.lineTo(a.x + v[0] * cell * 0.45, a.y + v[1] * cell * 0.45); }
          else continue;
          m.stroke();
        }
      }
      // (doors known only from inside: the outer room's line to the tile, as for a way in)
      for (const { room, at } of this.oneWayTileLinks()) {
        m.globalAlpha = Math.min(alpha(room), this.tileAlpha(at, cur));
        if (m.globalAlpha <= 0.01) continue;
        const a = pos(room);
        m.beginPath(); m.moveTo(a.x, a.y); m.lineTo(ox + at.x * cell, oy + at.y * cell); m.stroke();
      }
      // sub-map tiles, box and all
      const off = Math.max(2, s * 0.18);
      for (const t of this.tiles()) {
        const at = this.tileAlpha(t, cur);
        if (at <= 0.01) continue;
        m.globalAlpha = at;
        const a = { x: ox + t.x * cell, y: oy + t.y * cell };
        m.fillRect(a.x - s / 2 - off - pad, a.y - s / 2 - off - pad, s + off + pad * 2, s + off + pad * 2);
      }
      m.globalAlpha = 1;
    });

    // walk mode: the map turned around its centre (Scar), the way he faces pointing up
    if (this.rotation) { ctx.translate(w / 2, h / 2); ctx.rotate(this.rotation); ctx.translate(-w / 2, -h / 2); }
    // areas: each one soft shape behind its rooms (a disc on each room, bridged to its neighbours in the area, the edge
    // blurred), not a square per room; its name inside it, near its middle (drawn last, over the rooms)
    const areaLabels: { name: string; color: string; x: number; y: number; a: number; n: number }[] = [];
    if (this.showAreas && this.mapper.data.areas) {
      type Cell = { gx: number; gy: number; x: number; y: number };
      const spots = new Map<string, { cells: Cell[]; a: number }>();
      const add = (id: string, c: Cell, a: number) => { const sp = spots.get(id) ?? { cells: [], a: 0 }; sp.cells.push(c); sp.a = Math.max(sp.a, a); spots.set(id, sp); };
      for (const r of near) {
        if (!r.areaId || !this.shown(r)) continue;
        const ar = alpha(r);
        if (ar <= 0.01) continue;
        const p = pos(r);
        if (p.x < -cell * 3 || p.y < -cell * 3 || p.x > w + cell * 3 || p.y > h + cell * 3) continue;
        add(r.areaId, { gx: r.x, gy: r.y, x: p.x, y: p.y }, ar);
      }
      // sub-maps (buildings, caves) belong to the area of the room you enter them from: their tiles take its tint
      for (const t of this.tiles()) {
        const a = this.mapper.submapArea(t.zone);
        if (!a) continue;
        const ta = this.tileAlpha(t as any, cur);
        if (ta <= 0.01) continue;
        add(a.id, { gx: t.x, gy: t.y, x: ox + t.x * cell, y: oy + t.y * cell }, ta);
      }
      if (spots.size && this.canvas.width && this.canvas.height) {
        // (drawn whole on a canvas of its own, then laid on the map blurred and see-through: one even tint per area,
        // however its discs and bridges overlap)
        const dpr = window.devicePixelRatio || 1;
        const off = (this.areaCanvas ??= document.createElement('canvas'));
        if (off.width !== this.canvas.width || off.height !== this.canvas.height) { off.width = this.canvas.width; off.height = this.canvas.height; }
        const o = off.getContext('2d')!;
        for (const [id, sp] of spots) {
          o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, off.width, off.height);
          o.setTransform(ctx.getTransform());
          o.fillStyle = o.strokeStyle = areaColor(id);
          o.lineCap = 'round'; o.lineWidth = cell * 0.95;
          const at = new Set(sp.cells.map(c => `${c.gx},${c.gy}`));
          for (const c of sp.cells) {
            o.beginPath(); o.arc(c.x, c.y, cell * 0.55, 0, Math.PI * 2); o.fill();
            // (to the neighbours east, south and the two diagonals below: each bridge drawn once)
            for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) if (at.has(`${c.gx + dx},${c.gy + dy}`)) { o.beginPath(); o.moveTo(c.x, c.y); o.lineTo(c.x + dx * cell, c.y + dy * cell); o.stroke(); }
          }
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalAlpha = 0.2 * sp.a;
          ctx.filter = `blur(${Math.max(2, cell * 0.14 * dpr)}px)`;
          ctx.drawImage(off, 0, 0);
          ctx.restore();
          // its name: in the gap below the room nearest the middle of its rooms (between that row and the next)
          const a = this.mapper.area(id);
          if (!a) continue;
          const mx = sp.cells.reduce((u, c) => u + c.x, 0) / sp.cells.length, my = sp.cells.reduce((u, c) => u + c.y, 0) / sp.cells.length;
          const mid = sp.cells.reduce((b, c) => (Math.hypot(c.x - mx, c.y - my) < Math.hypot(b.x - mx, b.y - my) ? c : b));
          areaLabels.push({ name: a.name, color: areaColor(id, 0.78), x: mid.x, y: mid.y + cell / 2, a: sp.a, n: sp.cells.length });
        }
      }
      // where a stretch was split: a short bar across the cut link
      ctx.save();
      for (const r of near) {
        if (!r.stretchCut || !this.shown(r)) continue;
        const v = dirVector(r.stretchCut) ?? dirVector(normalizeDir(r.stretchCut));
        if (!v || v[2] !== 0) continue;
        const p = pos(r), mx = p.x + v[0] * cell * 0.5, my = p.y + v[1] * cell * 0.5, k = cell * 0.22;
        const len = Math.hypot(v[0], v[1]) || 1, nx = -v[1] / len, ny = v[0] / len;
        ctx.globalAlpha = alpha(r); ctx.strokeStyle = '#e8c36a'; ctx.lineWidth = Math.max(2, 2.5 * this.scale);
        ctx.beginPath(); ctx.moveTo(mx - nx * k, my - ny * k); ctx.lineTo(mx + nx * k, my + ny * k); ctx.stroke();
      }
      ctx.restore();
    }

    // links
    const linkCol = col('--map-link');
    const stubCol = col('--map-stub');
    // links: bright and a little heavier, so they stand out on the picture behind the see-through map (a dark halo
    // was tried: each room draws its own half of a link, and the halves' halos left a notch in the middle)
    const linkWidth = Math.max(1.6, 2.2 * this.scale) + 1 / dpr;
    ctx.lineWidth = linkWidth;
    // A non-obvious exit (works, but the game doesn't list it) is dotted. Each room draws its own half of
    // a two-way link, so a way that's obvious from one side only is half solid, half dotted.
    const dotted = [Math.max(1, this.scale), Math.max(3, 3 * this.scale)];
    ctx.lineCap = 'round';
    for (const r of linked) {
      const a = pos(r);
      const hid = hiddenExits(r);
      for (const [ex, to] of Object.entries(r.exits)) {
        const given = to ? null : this.mapper.autoWay(r, ex), v = dirVector(r.implied?.[ex] ?? given ?? ex); // ("out" that goes north is drawn as north; "cabin", never entered, the way given to it)
        if (v && v[2] !== 0) continue; // up/down drawn as markers
        if (r.transit?.[ex]) continue; // to another zone: drawn as the ⚓ marker
        if (r.portals?.includes(ex)) continue; // a portal: its icon at both ends, no line
        const dash = hid.has(ex) ? dotted : [];
        // the way out of a sub-map: an arrow pointing the way you go to leave
        const outV = this.mapper.outDirection(r, ex);
        if (outV) {
          const len = Math.hypot(outV[0], outV[1]);
          const ux = outV[0] / len, uy = outV[1] / len;
          const x1 = a.x + ux * s / 2, y1 = a.y + uy * s / 2, x2 = a.x + ux * cell * 0.7, y2 = a.y + uy * cell * 0.7;
          const k = Math.max(4, 5 * this.scale);
          ctx.globalAlpha = alpha(r);
          ctx.strokeStyle = '#8a5a2b'; ctx.fillStyle = '#8a5a2b';
          ctx.lineWidth = Math.max(2, 2.2 * this.scale);
          ctx.setLineDash(dash);
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2 - ux * k, y2 - uy * k); ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - ux * k * 1.6 - uy * k, y2 - uy * k * 1.6 + ux * k); ctx.lineTo(x2 - ux * k * 1.6 + uy * k, y2 - uy * k * 1.6 - ux * k); ctx.closePath(); ctx.fill();
          ctx.lineWidth = linkWidth;
          continue;
        }
        // into a sub-map of this map: a line to its tile
        const tz = to ? this.mapper.zone(rooms[to]?.zone) : undefined;
        if (tz?.kind === 'interior' && tz.parent === r.zone && tz.id !== r.zone) {
          const at = this.mapper.subTile(tz.id);
          if (at && at.z === r.z) {
            const b = { x: ox + at.x * cell, y: oy + at.y * cell };
            ctx.globalAlpha = Math.min(alpha(r), this.tileAlpha(at, cur));
            if (ctx.globalAlpha <= 0.01) continue;
            ctx.strokeStyle = linkCol; ctx.setLineDash(dash);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            ctx.setLineDash([]);
            continue;
          }
        }
        const t = to ? rooms[to] : undefined;
        ctx.globalAlpha = Math.min(alpha(r), t && this.shown(t) ? alpha(t) : 1);
        if (ctx.globalAlpha <= 0.01) continue;
        const blocked = !!r.blocked?.[ex];
        ctx.strokeStyle = blocked ? col('--map-blocked') : linkCol;
        ctx.setLineDash([]);
        if (blocked && v && !(t && this.shown(t))) {
          // refused exit: a short, faint red stub with a small cross (there, but not shouting)
          const x1 = a.x + v[0] * s / 2, y1 = a.y + v[1] * s / 2, x2 = a.x + v[0] * cell * 0.36, y2 = a.y + v[1] * cell * 0.36;
          ctx.save();
          ctx.globalAlpha *= 0.45;
          ctx.lineWidth = Math.max(1, linkWidth * 0.7);
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
          const k = Math.max(1.5, 1.8 * this.scale);
          ctx.beginPath(); ctx.moveTo(x2 - k, y2 - k); ctx.lineTo(x2 + k, y2 + k); ctx.moveTo(x2 + k, y2 - k); ctx.lineTo(x2 - k, y2 + k); ctx.stroke();
          ctx.restore();
          continue;
        }
        if (t && this.shown(t)) {
          const b = pos(t);
          const bn = this.bend(r, ex, t, a, b);
          if (bn) {
            // twisty: one smooth curve, leaving each room the way its exit points (drawn once per pair)
            if (!bn.owner) continue;
            ctx.setLineDash(bn.hidden ? dotted : []);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.bezierCurveTo(bn.c1.x, bn.c1.y, bn.c2.x, bn.c2.y, b.x, b.y); ctx.stroke();
            ctx.setLineDash([]);
          } else if (!v || linkMatchesExit(r, t, r.implied?.[ex] ?? ex)) {
            // points the way the exit says (possibly stretched over several squares): straight line,
            // only to the middle when the other room has its own way back (it draws the other half)
            const twoWay = Object.entries(t.exits).some(([e2, back]) => back === r.id && !t.transit?.[e2] && (!dirVector(t.implied?.[e2] ?? e2) || linkMatchesExit(t, r, t.implied?.[e2] ?? e2)));
            const ex2 = twoWay ? (a.x + b.x) / 2 : b.x, ey2 = twoWay ? (a.y + b.y) / 2 : b.y;
            ctx.setLineDash(dash);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(ex2, ey2); ctx.stroke();
            ctx.setLineDash([]);
          }
        } else if (v) {
          // unexplored exit stub
          ctx.strokeStyle = stubCol;
          ctx.setLineDash(dash);
          ctx.beginPath(); ctx.moveTo(a.x + v[0] * s / 2, a.y + v[1] * s / 2); ctx.lineTo(a.x + v[0] * cell * 0.42, a.y + v[1] * cell * 0.42); ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
    // doors known only from inside (a gate only ever left by): a line from the outer room to the sub-map's tile
    ctx.strokeStyle = linkCol; ctx.setLineDash([]);
    for (const { room, at } of this.oneWayTileLinks()) {
      ctx.globalAlpha = Math.min(alpha(room), this.tileAlpha(at, cur));
      if (ctx.globalAlpha <= 0.01) continue;
      const a = pos(room);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(ox + at.x * cell, oy + at.y * cell); ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.lineCap = 'butt';
    ctx.globalAlpha = 1;
    // the link whose menu is open
    const hl = this.hotLink;
    if (hl && rooms[hl.room.id] && hl.dir in rooms[hl.room.id].exits && this.shown(hl.room)) {
      const a = pos(hl.room), v = dirVector(hl.room.implied?.[hl.dir] ?? hl.dir), to = hl.room.exits[hl.dir], t = to ? rooms[to] : undefined;
      ctx.strokeStyle = col('--map-blocked') || '#e55'; ctx.lineWidth = Math.max(3, 3.5 * this.scale);
      ctx.beginPath(); ctx.moveTo(a.x, a.y);
      if (t && this.shown(t)) { const b = pos(t); const bn = this.bend(hl.room, hl.dir, t, a, b); if (bn) ctx.bezierCurveTo(bn.c1.x, bn.c1.y, bn.c2.x, bn.c2.y, b.x, b.y); else ctx.lineTo(b.x, b.y); } else if (v) ctx.lineTo(a.x + v[0] * cell * 0.42, a.y + v[1] * cell * 0.42);
      ctx.stroke();
      ctx.lineWidth = linkWidth;
    }

    // rooms
    ctx.font = `${Math.max(9, 10 * this.scale)}px -apple-system, sans-serif`;
    // their drop shadows, all at once (a shadow per room is slow): one shape per fade step
    {
      const groups = new Map<number, Room[]>();
      for (const r of near) {
        const a = Math.round(alpha(r) * 10) / 10;
        if (a <= 0.01) continue;
        if (!groups.has(a)) groups.set(a, []);
        groups.get(a)!.push(r);
      }
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.7)'; ctx.shadowBlur = Math.max(4, s * 0.35); ctx.shadowOffsetX = 1; ctx.shadowOffsetY = 2;
      ctx.fillStyle = col('--map-room');
      for (const [a, rs] of groups) {
        ctx.globalAlpha = a;
        ctx.beginPath();
        for (const r of rs) { const p = pos(r); ctx.rect(p.x - s / 2, p.y - s / 2, s, s); }
        ctx.fill();
      }
      ctx.restore();
    }
    // rooms reached only by ways the game doesn't list (hidden exits, unlisted commands): hatched
    const secret = this.secretNow(all);
    for (const r of near) {
      const p = pos(r);
      ctx.globalAlpha = alpha(r);
      if (ctx.globalAlpha <= 0.01) continue;
      const isCur = cur?.id === r.id;
      // Exploration status is the room's shade: pale green = described, pale orange = changed since, green edge = partly explored.
      const st = this.showStatus ? exploreStatus(r) : 'none';
      const shaded = st === 'described' || st === 'nothing';
      // described rooms due another look: their green faded toward an undescribed room's
      const stale = shaded && this.staleWhy(r).length ? 1 : 0;
      const fill = r.id === this.hover ? col('--map-hover')
        : st === 'described' || st === 'nothing' ? (stale ? mixColor(col('--st-described-fill'), col('--map-room'), 0.8 * stale) : col('--st-described-fill')) : col('--map-room');
      ctx.fillStyle = fill;
      // (its soft drop shadow, which lifts it off the picture behind the map, is already drawn above)
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      if (secret.has(r.id)) {
        // diagonal hatching over the same fill
        ctx.save();
        ctx.beginPath(); ctx.rect(p.x - s / 2, p.y - s / 2, s, s); ctx.clip();
        ctx.strokeStyle = shaded && r.id !== this.hover ? 'rgba(0, 0, 0, 0.3)' : 'rgba(255, 255, 255, 0.22)'; ctx.lineWidth = Math.max(1, s * 0.07);
        const gap = Math.max(3, s / 4);
        ctx.beginPath();
        for (let k = -s; k <= s; k += gap) { ctx.moveTo(p.x - s / 2 + k, p.y + s / 2); ctx.lineTo(p.x + s / 2 + k, p.y - s / 2); }
        ctx.stroke();
        ctx.restore();
      }
      if (st === 'partial' && !isCur) { ctx.strokeStyle = col('--st-described-fill'); ctx.lineWidth = Math.max(1.5, s * 0.1); ctx.strokeRect(p.x - s / 2 + 2, p.y - s / 2 + 2, s - 4, s - 4); }
      const inGroup = this.multi.has(r.id);
      ctx.strokeStyle = inGroup ? col('--accent-2') : r.id === this.selected ? col('--fg') : col('--map-border');
      ctx.lineWidth = inGroup || r.id === this.selected ? 2 : 1;
      ctx.strokeRect(p.x - s / 2, p.y - s / 2, s, s);
      if (inGroup) { ctx.strokeRect(p.x - s / 2 - 3, p.y - s / 2 - 3, s + 6, s + 6); }
      // locked with others (Arrange keeps their layout): a small padlock-ish mark, bottom left
      if (r.lock) { ctx.save(); ctx.fillStyle = col('--accent-2'); ctx.globalAlpha *= 0.9; const k = Math.max(2.5, s * 0.15); ctx.fillRect(p.x - s / 2 + 2, p.y + s / 2 - k - 2, k, k); ctx.restore(); }
      if (yes(r, 'dangerous')) { ctx.strokeStyle = '#e0362c'; ctx.lineWidth = Math.max(2.5, s * 0.16); ctx.strokeRect(p.x - s / 2 - 1, p.y - s / 2 - 1, s + 2, s + 2); }
      // up/down/other markers
      const has = (e: string) => Object.keys(r.exits).some(x => (r.implied?.[x] ?? x) === e);
      ctx.fillStyle = shaded && r.id !== this.hover ? col('--map-mark-dark') : col('--map-mark');
      // a sub-map tucked straight below this room (no room for it beside): its way in is down; inside
      // it, the way back out is up
      // a sub-map's tile straight below (or above) this room
      const tileDz = (sign: number) => Object.entries(r.exits).some(([, to]) => { const t = to ? rooms[to] : undefined; const zz = this.mapper.zone(t?.zone); const at = zz?.kind === 'interior' && zz.parent === r.zone ? this.mapper.subTile(zz.id) : null; return !!at && at.x === r.x && at.y === r.y && Math.sign(at.z - r.z) === sign; });
      const tileBelow = tileDz(-1), tileAbove = tileDz(1);
      const outUp = Object.keys(r.exits).some(e => this.mapper.outIsUp(r, e));
      const outDown = Object.keys(r.exits).some(e => this.mapper.outIsDown(r, e));
      if ((tileAbove || outUp) && !has('up')) { ctx.save(); ctx.fillStyle = '#8a5a2b'; ctx.beginPath(); ctx.moveTo(p.x, p.y - s * 0.35); ctx.lineTo(p.x - s * 0.22, p.y - s * 0.05); ctx.lineTo(p.x + s * 0.22, p.y - s * 0.05); ctx.fill(); ctx.restore(); }
      if (outDown && !has('down')) { ctx.save(); ctx.fillStyle = '#8a5a2b'; ctx.beginPath(); ctx.moveTo(p.x, p.y + s * 0.35); ctx.lineTo(p.x - s * 0.22, p.y + s * 0.05); ctx.lineTo(p.x + s * 0.22, p.y + s * 0.05); ctx.fill(); ctx.restore(); }
      if (tileBelow && !has('down')) { ctx.save(); ctx.fillStyle = '#8a5a2b'; ctx.beginPath(); ctx.moveTo(p.x, p.y + s * 0.35); ctx.lineTo(p.x - s * 0.22, p.y + s * 0.05); ctx.lineTo(p.x + s * 0.22, p.y + s * 0.05); ctx.fill(); ctx.restore(); }
      if (has('up')) { ctx.beginPath(); ctx.moveTo(p.x, p.y - s * 0.35); ctx.lineTo(p.x - s * 0.22, p.y - s * 0.05); ctx.lineTo(p.x + s * 0.22, p.y - s * 0.05); ctx.fill(); }
      if (has('down')) { ctx.beginPath(); ctx.moveTo(p.x, p.y + s * 0.35); ctx.lineTo(p.x - s * 0.22, p.y + s * 0.05); ctx.lineTo(p.x + s * 0.22, p.y + s * 0.05); ctx.fill(); }
      if (Object.keys(r.exits).some(e => !dirVector(e) && !r.transit?.[e] && !r.implied?.[e])) { ctx.beginPath(); ctx.arc(p.x + s * 0.32, p.y - s * 0.32, Math.max(2, s * 0.12), 0, Math.PI * 2); ctx.fill(); }
      // a herb spot (searching it for herbs works here): a dot in the bottom-left corner, green fresh, amber searched
      // since it last grew back (a find or a miss), red searched out; a ring with a dark middle while no herb was ever found there
      if (r.herbs?.spot === 'spot') { const hs = this.mapper.herbState(r).state; ctx.save(); ctx.fillStyle = hs === 'spent' ? '#e5483d' : hs === 'picked' || hs === 'missed' ? '#e0a030' : '#3fbf4f'; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.x - s * 0.32, p.y + s * 0.32, Math.max(2.2, s * 0.13), 0, Math.PI * 2); if (herbsOnlyPossible(r)) { ctx.strokeStyle = ctx.fillStyle; ctx.fillStyle = '#1b1f27'; ctx.lineWidth = Math.max(1.4, s * 0.07); } ctx.fill(); ctx.stroke();
        // (a herb he's short of for a spell grows here: a gold ring round the dot)
        if (this.wantedHerbs(r).length) { ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = Math.max(1.5, s * 0.05); ctx.beginPath(); ctx.arc(p.x - s * 0.32, p.y + s * 0.32, Math.max(4, s * 0.21), 0, Math.PI * 2); ctx.stroke(); }
        ctx.restore(); }
      // (a way to another zone, a ship's berth or gangway: the anchor among the room's icons)
    }
    ctx.globalAlpha = 1;

    // sub-maps: drawn as a box (most are buildings): its base is the square on the grid, like a room,
    // and it rises toward the viewer, the roof shifted up-left, the east and south walls showing. Shaded like a room: green once every room
    // inside is described
    for (const t of this.tiles()) {
      const inside = byZone().get(t.zone) ?? [];
      const sts = this.showStatus ? inside.map(x => exploreStatus(x)) : [];
      const done = sts.length > 0 && sts.every(x => x === 'described' || x === 'nothing');
      const hov = this.hoverTile === t.zone;
      const fill = hov ? col('--map-hover') : done ? col('--st-described-fill') : col('--map-room');
      const p = { x: ox + t.x * cell, y: oy + t.y * cell };
      ctx.globalAlpha = this.tileAlpha(t, cur);
      if (ctx.globalAlpha <= 0.01) continue;
      const off = Math.max(2, s * 0.18);
      const youInside = cur?.zone === t.zone;
      const L = p.x - s / 2, T = p.y - s / 2, R = p.x + s / 2, B = p.y + s / 2;
      const poly = (pts: number[][]) => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (const q of pts.slice(1)) ctx.lineTo(q[0], q[1]); ctx.closePath(); };
      const outline = [[L - off, T - off], [R - off, T - off], [R, T], [R, B], [L, B], [L - off, B - off]];
      // the shadow is on the ground: cast from the base (where a room's would be), so it sits behind
      // the box rather than round the raised roof
      ctx.shadowColor = 'rgba(0, 0, 0, 0.7)'; ctx.shadowBlur = Math.max(4, s * 0.35); ctx.shadowOffsetX = 1; ctx.shadowOffsetY = 2;
      ctx.fillStyle = fill; ctx.fillRect(L, T, s, s);
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
      ctx.fillStyle = fill; poly(outline); ctx.fill();
      // walls: the east one in shade, the south one a little lighter
      const east = [[R - off, T - off], [R, T], [R, B], [R - off, B - off]];
      const south = [[L - off, B - off], [R - off, B - off], [R, B], [L, B]];
      for (const [face, dark] of [[east, 0.38], [south, 0.22]] as [number[][], number][]) {
        ctx.fillStyle = fill; poly(face); ctx.fill();
        ctx.fillStyle = `rgba(0, 0, 0, ${dark})`; ctx.fill();
      }
      // roof
      ctx.fillStyle = fill; ctx.fillRect(L - off, T - off, s, s);
      ctx.strokeStyle = col('--map-border'); ctx.lineWidth = 1;
      poly(east); ctx.stroke(); poly(south); ctx.stroke();
      ctx.strokeStyle = youInside ? col('--fg') : col('--map-border'); ctx.lineWidth = youInside ? 2 : 1;
      ctx.strokeRect(L - off, T - off, s, s);
      if (this.multiTiles.has(t.zone)) { ctx.strokeStyle = col('--accent-2'); ctx.lineWidth = 2; ctx.strokeRect(p.x - s / 2 - off - 3, p.y - s / 2 - off - 3, s + 6 + off, s + 6 + off); }
    }
    ctx.globalAlpha = 1;
    // a tile being dragged: where it would land
    if (this.drag?.tile && this.drag.moved) {
      const gx = Math.round((this.drag.px - ox) / cell), gy = Math.round((this.drag.py - oy) / cell);
      ctx.setLineDash([3, 3]); ctx.lineWidth = 2; ctx.strokeStyle = col('--accent');
      ctx.strokeRect(ox + gx * cell - s / 2 - 3, oy + gy * cell - s / 2 - 3, s + 6, s + 6);
      ctx.setLineDash([]);
    }

    // room (or group) being dragged: ghosts at the squares they would drop on
    if (this.drag?.room && this.drag.moved && !this.drag.box) {
      const gx = Math.round((this.drag.px - ox) / cell), gy = Math.round((this.drag.py - oy) / cell);
      const lead = rooms[this.drag.room];
      const group = lead && this.multi.has(lead.id) && this.multi.size > 1 ? [...this.multi].map(id => rooms[id]).filter(Boolean) : lead ? [lead] : [];
      const moving = new Set(group.map(r => r.id));
      const dx = lead ? gx - lead.x : 0, dy = lead ? gy - lead.y : 0;
      ctx.setLineDash([3, 3]); ctx.lineWidth = 2;
      for (const g of group) {
        const tx = g.x + dx, ty = g.y + dy;
        const taken = Object.values(rooms).some(r => r.x === tx && r.y === ty && r.z === g.z && r.zone === g.zone && !moving.has(r.id));
        ctx.strokeStyle = taken ? col('--map-blocked') : col('--accent');
        if (g.z === z) ctx.strokeRect(ox + tx * cell - s / 2 - 3, oy + ty * cell - s / 2 - 3, s + 6, s + 6);
      }
      ctx.setLineDash([]);
    }

    // selection box
    if (this.drag?.box && this.drag.moved) {
      const d = this.drag;
      ctx.setLineDash([4, 3]); ctx.lineWidth = 1; ctx.strokeStyle = col('--accent-2');
      ctx.strokeRect(Math.min(d.sx, d.px), Math.min(d.sy, d.py), Math.abs(d.px - d.sx), Math.abs(d.py - d.sy));
      ctx.setLineDash([]);
    }

    // what a room offers, as icons beside its square (a building's tile: beside its raised square), on the
    // side that's clear of its links and its neighbours: a row above or below, a column left or right, or
    // a row out from a corner; more than three become a marketplace
    {
      const halo = col('--map-bg');
      // each drawn into a box of side `sz` centred on (cx, cy)
      const icons: [Set<string>, (cx: number, cy: number, sz: number) => void][] = [
        [this.placeRooms('food'), (cx, cy, sz) => drawApple(ctx, cx, cy - sz * 0.5, sz, halo)],
        [this.placeRooms('drink'), (cx, cy, sz) => drawBottle(ctx, cx - sz * 0.06, cy - sz * 0.48, sz, halo)],
        [new Set([...this.placeRooms('bank'), ...this.placeRooms('deposit')]), (cx, cy, sz) => drawCoins(ctx, cx, cy - sz * 0.48, sz, halo)],
        [this.placeRooms('weapons'), (cx, cy, sz) => drawSword(ctx, cx, cy, sz, halo)],
        [this.placeRooms('armour'), (cx, cy, sz) => drawShield(ctx, cx, cy, sz, halo)],
        [this.placeRooms('weaponSmith'), (cx, cy, sz) => drawSmith(ctx, cx, cy, sz, halo, 'weapon')],
        [this.placeRooms('armourSmith'), (cx, cy, sz) => drawSmith(ctx, cx, cy, sz, halo, 'armour')],
        [this.placeRooms('equipment'), (cx, cy, sz) => drawLamp(ctx, cx, cy, sz, halo)],
        [this.placeRooms('gems'), (cx, cy, sz) => drawGem(ctx, cx, cy, sz, halo)],
        [this.placeRooms('healer'), (cx, cy, sz) => drawHealer(ctx, cx, cy, sz, halo)],
        [this.placeRooms('lodging'), (cx, cy, sz) => drawBed(ctx, cx, cy, sz, halo)],
        [this.placeRooms('stage'), (cx, cy, sz) => drawNote(ctx, cx, cy, sz, halo)],
        [this.placeRooms('herbs'), (cx, cy, sz) => drawHerb(ctx, cx, cy, sz, halo)],
        [this.placeRooms('post'), (cx, cy, sz) => drawPost(ctx, cx, cy, sz, halo)],
        [this.placeRooms('magic'), (cx, cy, sz) => drawPotion(ctx, cx, cy, sz, halo)],
        [this.placeRooms('trainer'), (cx, cy, sz) => drawScroll(ctx, cx, cy, sz, halo)],
        [this.placeRooms('library'), (cx, cy, sz) => drawBook(ctx, cx, cy, sz, halo)],
        [this.placeRooms('ship'), (cx, cy, sz) => drawAnchor(ctx, cx, cy, sz, halo)],
        [this.placeRooms('portal'), (cx, cy, sz) => drawPortal(ctx, cx, cy, sz, halo)],
      ];
      { const h = this.steedRoom(); if (h) icons.unshift([new Set([h]), (cx, cy, sz) => drawHorseshoe(ctx, cx, cy, sz, halo)]); }
      const market = (cx: number, cy: number, sz: number) => drawMarket(ctx, cx, cy - sz * 0.5, sz, halo);
      const shown = (mine: typeof icons) => (mine.length > 3 ? [market] : mine.map(([, d]) => d));
      // where rooms and tiles stand on this level, to keep icons off them
      const occupied = new Set<string>();
      for (const r of near) occupied.add(`${r.x},${r.y}`);
      for (const t of this.tiles()) occupied.add(`${t.x},${t.y}`);
      // below first (like a caption: area names sit above rooms), then above, right, left; corners last
      const SIDES: [number, number][] = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
      const sz = s * 0.68, gap = s * 0.1, step = sz + s * 0.06;
      // the centres of everything on this level, to check an icon is clearly nearest its own room
      const centres: [number, number][] = [...near.map(r => [r.x, r.y] as [number, number]), ...this.tiles().map(t => [t.x, t.y] as [number, number])];
      /** Where each icon would go on a side (grid units, from the room's centre). */
      const spots = (n: number, [dx, dy]: [number, number]): [number, number][] => {
        const out = (s / 2 + gap + sz / 2) / cell, st = step / cell;
        return Array.from({ length: n }, (_, i) => dx !== 0 && dy !== 0 ? [dx * (out + i * st), dy * out] : dy !== 0 ? [(i - (n - 1) / 2) * st, dy * out] : [dx * out, (i - (n - 1) / 2) * st]);
      };
      /**
       * The side for a room's icons: the first with no link going that way, nothing standing where the
       * icons would be (a corner needs all three cells around it empty), and every icon clearly nearer this
       * room than any other room or tile.
       */
      const sideFor = (gx: number, gy: number, exits: string[], n: number): [number, number] => {
        const used = new Set(exits.map(e => { const v = dirVector(normalizeDir(e)); return v && v[2] === 0 ? `${Math.sign(v[0])},${Math.sign(v[1])}` : ''; }));
        const clear = ([dx, dy]: [number, number]) => !occupied.has(`${gx + dx},${gy + dy}`) && (dx === 0 || dy === 0 || (!occupied.has(`${gx + dx},${gy}`) && !occupied.has(`${gx},${gy + dy}`)));
        const own = ([dx, dy]: [number, number]) => spots(n, [dx, dy]).every(([ix, iy]) => {
          const mine = Math.hypot(ix, iy);
          return centres.every(([cx2, cy2]) => (cx2 === gx && cy2 === gy) || Math.hypot(gx + ix - cx2, gy + iy - cy2) > mine * 1.35);
        });
        return SIDES.find(d => !used.has(`${d[0]},${d[1]}`) && clear(d) && own(d))
          ?? SIDES.find(d => !used.has(`${d[0]},${d[1]}`) && own(d))
          ?? SIDES.find(d => !used.has(`${d[0]},${d[1]}`))
          ?? SIDES[0];
      };
      const layOut = (draws: ((cx: number, cy: number, sz: number) => void)[], cx: number, cy: number, [dx, dy]: [number, number]) => {
        const n = draws.length, out = s / 2 + gap + sz / 2;
        draws.forEach((d, i) => {
          let x: number, y: number;
          if (dx !== 0 && dy !== 0) { x = cx + dx * (out + i * step); y = cy + dy * out; }        // a row out from the corner
          else if (dy !== 0) { x = cx + (i - (n - 1) / 2) * step; y = cy + dy * out; }          // a row above or below
          else { x = cx + dx * out; y = cy + (i - (n - 1) / 2) * step; }                        // a column beside it
          d(x, y, sz);
        });
      };
      const subOf = (set: Set<string>) => { const z2 = new Set<string>(); for (const id of set) { let z = this.mapper.zone(rooms[id]?.zone); for (let i = 0; z && z.kind === 'interior' && i < 8; i++) { z2.add(z.id); z = this.mapper.zone(z.parent); } } return z2; };
      const subs = icons.map(([set]) => subOf(set));
      for (const r of near) {
        if (alpha(r) <= 0.01) continue;
        const mine = icons.filter(([set]) => set.has(r.id));
        if (!mine.length) continue;
        const p = pos(r);
        ctx.globalAlpha = alpha(r);
        const draws = shown(mine);
        layOut(draws, p.x, p.y, sideFor(r.x, r.y, Object.keys(r.exits), draws.length));
      }
      const off = Math.max(2, s * 0.18);
      for (const t of this.tiles()) {
        const mine = icons.filter((_, i) => subs[i].has(t.zone));
        if (!mine.length) continue;
        const ta = this.tileAlpha(t as any, cur);
        if (ta <= 0.01) continue;
        ctx.globalAlpha = ta;
        // (the raised square: the tile's roof, shifted up and left; the rooms around it keep its icons off them)
        const draws = shown(mine);
        layOut(draws, ox + t.x * cell - off, oy + t.y * cell - off, sideFor(t.x, t.y, [], draws.length));
      }
      ctx.globalAlpha = 1;
    }

    // (no interest dot: what's of interest is Claude's to keep track of; the tooltip still says it)

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // (the buttons and the title stay put, whichever way the map is turned)
    // not showing where you are (panned, another level or another zone's map): the toolbar's "back to where you are"
    // button shows (it used to be drawn here, top left, where Scar's meters now are)
    const off = !this.follow || this.viewingOther || (!!this.focus() && z !== this.focus()!.z);
    this.recenterBtn = null;
    const show = !!(off && this.mapper.current);
    if (show !== this.offCenter) { this.offCenter = show; this.onOffCenter?.(show); }

    // area names, over everything else on the map so no room hides them: a dark halo for legibility, and
    // one that would land on another is left out (the bigger area, listed first by its rooms, keeps its name)
    if (areaLabels.length) {
      ctx.save();
      ctx.font = `600 ${Math.max(10, 11 * this.scale)}px -apple-system, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; // (inside its shading, in the gap between two rows of rooms)
      ctx.lineJoin = 'round'; ctx.lineWidth = 3.5;
      const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
      const fh = Math.max(10, 11 * this.scale);
      for (const l of areaLabels.sort((p, q) => q.n - p.n)) {
        const tw = ctx.measureText(l.name).width;
        const box = { x0: l.x - tw / 2 - 3, x1: l.x + tw / 2 + 3, y0: l.y - fh / 2 - 2, y1: l.y + fh / 2 + 2 };
        if (box.x1 < 0 || box.x0 > w || box.y1 < 0 || box.y0 > h) continue;
        if (placed.some(p => p.x0 < box.x1 && box.x0 < p.x1 && p.y0 < box.y1 && box.y0 < p.y1)) continue;
        placed.push(box);
        ctx.globalAlpha = Math.max(0.35, l.a);
        ctx.strokeStyle = 'rgba(10, 10, 12, 0.85)';
        ctx.save(); ctx.translate(l.x, l.y); ctx.rotate(-this.rotation); // (upright on a turned map)
        ctx.strokeText(l.name, 0, 0);
        ctx.fillStyle = l.color;
        ctx.fillText(l.name, 0, 0);
        ctx.restore();
      }
      ctx.restore();
    }

    // the map's title: its zone's name, centred at the bottom on the same calm ground as the map (just a
    // label: the map follows Scar). Under it, only when it isn't plain where you are: the level shown,
    // or that it's another zone.
    const zn = this.mapper.zone(this.zone);
    this.backBtn = null;
    if (zn) {
      const size = Math.round(Math.max(13, Math.min(18, w / 30)));
      const curZ = this.focus()?.z;
      const note = this.viewingOther ? `Level ${z} · not where you are` : curZ !== undefined && z !== curZ ? `Level ${z} (you're on ${curZ})` : !this.follow ? 'panned' : '';
      ctx.font = `600 ${size}px -apple-system, sans-serif`;
      let name = `${zn.kind === 'ship' ? '⚓ ' : ''}${this.mapper.zoneTitle(zn)}`;
      const full = name;
      const maxW = w - 120;
      while (name.length > 4 && ctx.measureText(name).width > maxW) name = name.slice(0, -2);
      if (name !== full) name = name.trimEnd() + '…';
      const tw = ctx.measureText(name).width;
      const small = Math.max(10, Math.round(size * 0.68));
      ctx.font = `${small}px -apple-system, sans-serif`;
      const nw = note ? ctx.measureText(note).width : 0;
      const bw = Math.max(tw, nw) + 30, bh = size * 1.4 + 8 + (note ? small + 3 : 0);
      const box = { x: w / 2 - bw / 2, y: h - bh - 4, w: bw, h: bh };
      const cx = w / 2, cy = box.y + 4 + size * 0.7;
      if (bg) this.groundUnder(m => { m.beginPath(); m.roundRect(box.x, box.y, box.w, box.h, 10); m.fill(); }, dpr);
      else {
        ctx.save(); ctx.filter = 'blur(6px)'; ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.beginPath(); ctx.roundRect(box.x, box.y, box.w, box.h, 10); ctx.fill(); ctx.restore();
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 1;
      ctx.font = `600 ${size}px -apple-system, sans-serif`;
      ctx.fillStyle = '#f2efe8';
      ctx.fillText(name, cx, cy + 1);
      if (note) {
        ctx.font = `${small}px -apple-system, sans-serif`;
        ctx.fillStyle = this.viewingOther ? '#9cc8f0' : '#c9c4b8';
        ctx.fillText(note, cx, cy + size * 0.7 + small * 0.75);
      }
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
      // a sub-map: a back arrow beside the title, out to the map it's part of
      if (zn.kind === 'interior' && zn.parent && this.mapper.zone(zn.parent)) {
        const R = 12, bx = Math.max(8 + R, box.x - R - 6), by = cy + 1;
        ctx.beginPath(); ctx.arc(bx, by, R, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'; ctx.fill();
        ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'; ctx.stroke();
        ctx.strokeStyle = '#f2efe8'; ctx.lineWidth = 1.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(bx + R * 0.45, by); ctx.lineTo(bx - R * 0.45, by); ctx.moveTo(bx - R * 0.05, by - R * 0.4); ctx.lineTo(bx - R * 0.45, by); ctx.lineTo(bx - R * 0.05, by + R * 0.4); ctx.stroke();
        ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
        this.backBtn = { x: bx, y: by, r: R };
      }
    }
  }
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function statusLine(r: Room): string {
  const st = exploreStatus(r);
  const n = r.findings?.length ?? 0;
  const found = n ? ` · ${n} finding${n === 1 ? '' : 's'}` : '';
  const who = r.explored?.by === 'claude' ? 'Claude' : 'you';
  switch (st) {
    case 'described': return `● Described by ${who}, ${fmtDate(r.explored!.at)}${found}`;
    case 'nothing': return `● Marked "nothing here" by ${who}, ${fmtDate(r.explored!.at)}`;
    case 'partial': return `○ Partly explored${found}, no write-up yet`;
    default: return 'Not explored yet';
  }
}

/** A point on a cubic Bézier curve. */
function cubicAt(p0: { x: number; y: number }, c1: { x: number; y: number }, c2: { x: number; y: number }, p1: { x: number; y: number }, t: number): { x: number; y: number } {
  const u = 1 - t;
  return { x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x, y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y };
}

/** An area's colour: a hue of its own from its id. */
function areaColor(id: string, light = 0.55): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  h = (h * 137) % 360; // (spread neighbouring ids apart)
  return `hsl(${h}, 60%, ${Math.round(light * 100)}%)`;
}

/** Two colours mixed (t: 0 = the first, 1 = the second); the first if either can't be read. */
function mixColor(a: string, b: string, t: number): string {
  const rgb = (c: string) => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim()); if (!m) { const r = /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(c); return r ? [+r[1], +r[2], +r[3]] : null; } const h = m[1].length === 3 ? m[1].split('').map(x => x + x).join('') : m[1]; return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
  const x = rgb(a), y = rgb(b);
  if (!x || !y) return a;
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(', ')})`;
}

/** A small mug of beer with a white head of foam, its top centre at (x, y), outlined for contrast. */
function drawBottle(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, halo: string) {
  const w = size * 0.5, h = size * 0.55, left = x - w / 2, top = y + size * 0.22;
  ctx.save();
  ctx.lineJoin = 'round';
  // halo: the mug, its handle and the foam
  ctx.lineWidth = Math.max(1.5, size * 0.16); ctx.strokeStyle = halo;
  ctx.strokeRect(left, top, w, h);
  ctx.beginPath(); ctx.arc(left + w, top + h * 0.45, h * 0.24, -Math.PI / 2, Math.PI / 2); ctx.stroke();
  ctx.fillStyle = halo; ctx.beginPath(); ctx.ellipse(x, top, w * 0.6, size * 0.14, 0, Math.PI, 0); ctx.fill(); ctx.stroke();
  // the mug (dark amber), the handle
  ctx.fillStyle = '#8a5a1c'; ctx.fillRect(left, top, w, h);
  ctx.lineWidth = Math.max(1, size * 0.08); ctx.strokeStyle = '#8a5a1c';
  ctx.beginPath(); ctx.arc(left + w, top + h * 0.45, h * 0.22, -Math.PI / 2, Math.PI / 2); ctx.stroke();
  // the head of foam, bright white, spilling a little over the rim
  ctx.fillStyle = '#fbf8ee';
  ctx.beginPath(); ctx.ellipse(x - w * 0.18, top, w * 0.32, size * 0.13, 0, Math.PI, 0); ctx.ellipse(x + w * 0.18, top, w * 0.34, size * 0.15, 0, Math.PI, 0); ctx.fill();
  ctx.fillRect(left - size * 0.03, top - size * 0.01, w + size * 0.06, size * 0.09);
  ctx.restore();
}

/** A silver-blue coin (a bank): a disc with a dark rim and a mark in the middle, centred below (x, y). */
function drawCoins(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, halo: string) {
  const r = size * 0.34, cy = y + size * 0.48;
  ctx.save();
  ctx.beginPath(); ctx.arc(x, cy, r + size * 0.08, 0, Math.PI * 2); ctx.fillStyle = halo; ctx.fill();
  ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.fillStyle = '#9fb8d8'; ctx.fill();
  ctx.lineWidth = Math.max(1, size * 0.07); ctx.strokeStyle = '#3e5878'; ctx.stroke();
  ctx.fillStyle = '#2e4562';
  ctx.font = `bold ${Math.max(6, Math.round(size * 0.46))}px -apple-system, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('$', x, cy + size * 0.02);
  ctx.restore();
}

/** A market stall (many kinds of business in one place): a red-and-white striped awning over a counter, centred on x, its top at y. */
function drawMarket(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, halo: string) {
  const w = size * 0.8, left = x - w / 2, awnH = size * 0.3, top = y + size * 0.08, postH = size * 0.34;
  ctx.save();
  // halo
  ctx.fillStyle = halo;
  ctx.fillRect(left - size * 0.07, top - size * 0.07, w + size * 0.14, awnH + postH + size * 0.22);
  // the awning: four stripes, red and white, with a scalloped edge
  const n = 4, sw = w / n;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i % 2 ? '#f4efe6' : '#c8402e';
    ctx.fillRect(left + i * sw, top, sw, awnH);
    ctx.beginPath(); ctx.arc(left + i * sw + sw / 2, top + awnH, sw / 2, 0, Math.PI); ctx.fill();
  }
  // posts and the counter
  ctx.fillStyle = '#7a5530';
  ctx.fillRect(left + size * 0.02, top + awnH, size * 0.08, postH);
  ctx.fillRect(left + w - size * 0.1, top + awnH, size * 0.08, postH);
  ctx.fillRect(left - size * 0.02, top + awnH + postH - size * 0.12, w + size * 0.04, size * 0.14);
  ctx.restore();
}

/** A red apple with a green leaf (food for sale), centred on x, its top at y. */
function drawApple(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, halo: string) {
  const r = size * 0.3, cy = y + size * 0.5;
  ctx.save();
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(x - r * 0.45, cy, r + size * 0.08, 0, Math.PI * 2); ctx.arc(x + r * 0.45, cy, r + size * 0.08, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d23a2c'; // the two lobes of the apple
  ctx.beginPath(); ctx.arc(x - r * 0.42, cy, r, 0, Math.PI * 2); ctx.arc(x + r * 0.42, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f08a7c'; ctx.beginPath(); ctx.arc(x - r * 0.6, cy - r * 0.35, r * 0.25, 0, Math.PI * 2); ctx.fill(); // shine
  ctx.strokeStyle = '#5a3a1a'; ctx.lineWidth = Math.max(1, size * 0.07); // stem
  ctx.beginPath(); ctx.moveTo(x, cy - r * 0.75); ctx.lineTo(x + size * 0.04, cy - r * 1.35); ctx.stroke();
  ctx.fillStyle = '#4caf50'; // leaf
  ctx.beginPath(); ctx.ellipse(x + size * 0.14, cy - r * 1.2, size * 0.12, size * 0.06, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** A sword (weapons bought and sold): a steel blade pointing up and right, a gold guard, centred on (cx, cy). */
function drawSword(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const L = size * 0.46;
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(-Math.PI / 4);
  const blade = () => { ctx.beginPath(); ctx.moveTo(-size * 0.07, -L * 0.05); ctx.lineTo(-size * 0.07, -L); ctx.lineTo(0, -L - size * 0.12); ctx.lineTo(size * 0.07, -L); ctx.lineTo(size * 0.07, -L * 0.05); ctx.closePath(); };
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.5, size * 0.12); ctx.strokeStyle = halo;
  blade(); ctx.stroke(); ctx.strokeRect(-size * 0.24, -L * 0.05 - size * 0.04, size * 0.48, size * 0.08); ctx.strokeRect(-size * 0.05, -L * 0.05, size * 0.1, L * 0.55);
  blade(); ctx.fillStyle = '#d7dde4'; ctx.fill();
  ctx.fillStyle = '#8b97a5'; ctx.fillRect(-size * 0.012, -L, size * 0.024, L * 0.9); // the fuller
  ctx.fillStyle = '#d4a52c'; ctx.fillRect(-size * 0.24, -L * 0.05 - size * 0.04, size * 0.48, size * 0.08); // guard
  ctx.fillStyle = '#5b3a1e'; ctx.fillRect(-size * 0.05, -L * 0.05 + size * 0.04, size * 0.1, L * 0.4); // grip
  ctx.fillStyle = '#d4a52c'; ctx.beginPath(); ctx.arc(0, -L * 0.05 + size * 0.04 + L * 0.42, size * 0.07, 0, Math.PI * 2); ctx.fill(); // pommel
  ctx.restore();
}

/** A shield (armour bought and sold): a heater shield, green with a gold rim and a pale stripe, centred on (cx, cy). */
function drawShield(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const w = size * 0.7, h = size * 0.82, top = cy - h / 2;
  const shape = () => {
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, top);
    ctx.lineTo(cx + w / 2, top);
    ctx.lineTo(cx + w / 2, top + h * 0.45);
    ctx.quadraticCurveTo(cx + w / 2, top + h * 0.85, cx, top + h);
    ctx.quadraticCurveTo(cx - w / 2, top + h * 0.85, cx - w / 2, top + h * 0.45);
    ctx.closePath();
  };
  ctx.save();
  ctx.lineJoin = 'round';
  shape(); ctx.lineWidth = Math.max(1.5, size * 0.16); ctx.strokeStyle = halo; ctx.stroke();
  shape(); ctx.fillStyle = '#2f7d4f'; ctx.fill();
  ctx.save(); shape(); ctx.clip(); ctx.fillStyle = '#e8e2c8'; ctx.fillRect(cx - w * 0.1, top, w * 0.2, h); ctx.restore(); // a pale stripe down it
  shape(); ctx.lineWidth = Math.max(1, size * 0.07); ctx.strokeStyle = '#d4a52c'; ctx.stroke(); // gold rim
  ctx.restore();
}

/** An anchor on a blue disc (a ship to board). */
function drawAnchor(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const r = size * 0.42;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r + size * 0.07, 0, Math.PI * 2); ctx.fillStyle = halo; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = '#1f6fb2'; ctx.fill();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, size * 0.07); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(cx, cy - r * 0.55, r * 0.14, 0, Math.PI * 2); ctx.stroke(); // ring
  ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.4); ctx.lineTo(cx, cy + r * 0.62); ctx.stroke(); // shank
  ctx.beginPath(); ctx.moveTo(cx - r * 0.32, cy - r * 0.18); ctx.lineTo(cx + r * 0.32, cy - r * 0.18); ctx.stroke(); // stock
  ctx.beginPath(); ctx.arc(cx, cy + r * 0.12, r * 0.5, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); // arms
  ctx.restore();
}

/** A lantern (lamps and oil for sale): a dark iron frame with a ring on top and warm glowing glass. */
function drawLamp(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const w = size * 0.44, h = size * 0.5, l = cx - w / 2, t = cy - h / 2 + size * 0.06;
  ctx.save();
  ctx.lineJoin = 'round';
  // halo around the whole lantern
  ctx.fillStyle = halo;
  ctx.fillRect(l - size * 0.1, t - size * 0.2, w + size * 0.2, h + size * 0.3);
  // the ring and the cap
  ctx.strokeStyle = '#2b2f35'; ctx.lineWidth = Math.max(1, size * 0.06);
  ctx.beginPath(); ctx.arc(cx, t - size * 0.13, size * 0.07, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#2b2f35';
  ctx.beginPath(); ctx.moveTo(l - size * 0.04, t); ctx.lineTo(cx, t - size * 0.08); ctx.lineTo(l + w + size * 0.04, t); ctx.closePath(); ctx.fill();
  // the glowing glass, then the frame's bars over it
  ctx.fillStyle = '#ffc64a'; ctx.fillRect(l, t, w, h);
  ctx.fillStyle = '#fff1b8'; ctx.beginPath(); ctx.ellipse(cx, t + h * 0.55, w * 0.18, h * 0.24, 0, 0, Math.PI * 2); ctx.fill(); // the flame's light
  ctx.strokeStyle = '#2b2f35'; ctx.lineWidth = Math.max(1, size * 0.06);
  ctx.strokeRect(l, t, w, h);
  ctx.beginPath(); ctx.moveTo(cx, t); ctx.lineTo(cx, t + h); ctx.stroke();
  // the base
  ctx.fillStyle = '#2b2f35'; ctx.fillRect(l - size * 0.04, t + h, w + size * 0.08, size * 0.07);
  ctx.restore();
}

/** A parchment scroll with a red seal (training). */
function drawScroll(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const w = size * 0.7, h = size * 0.6, l = cx - w / 2, t = cy - h / 2;
  ctx.save();
  ctx.fillStyle = halo; ctx.fillRect(l - size * 0.07, t - size * 0.07, w + size * 0.14, h + size * 0.14);
  ctx.fillStyle = '#efe0b4'; ctx.fillRect(l, t, w, h);
  ctx.fillStyle = '#d6c08a'; ctx.fillRect(l, t, w, size * 0.1); ctx.fillRect(l, t + h - size * 0.1, w, size * 0.1); // rolled ends
  ctx.strokeStyle = '#9c8452'; ctx.lineWidth = Math.max(0.8, size * 0.035);
  for (let i = 0; i < 3; i++) { const y = t + h * (0.33 + i * 0.16); ctx.beginPath(); ctx.moveTo(l + w * 0.14, y); ctx.lineTo(l + w * 0.62, y); ctx.stroke(); }
  ctx.fillStyle = '#b8282b'; ctx.beginPath(); ctx.arc(l + w * 0.78, t + h * 0.66, size * 0.1, 0, Math.PI * 2); ctx.fill(); // the seal
  ctx.restore();
}

/** A closed book, dark red with pale pages (a library). */
function drawBook(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const w = size * 0.6, h = size * 0.74, l = cx - w / 2, t = cy - h / 2;
  ctx.save();
  ctx.fillStyle = halo; ctx.fillRect(l - size * 0.07, t - size * 0.07, w + size * 0.14, h + size * 0.14);
  ctx.fillStyle = '#f3ecd8'; ctx.fillRect(l + size * 0.04, t + size * 0.04, w, h); // the pages, showing at the edge
  ctx.fillStyle = '#7d1f2b'; ctx.fillRect(l, t, w - size * 0.02, h - size * 0.02); // the cover
  ctx.fillStyle = '#5a1520'; ctx.fillRect(l, t, size * 0.09, h - size * 0.02); // the spine
  ctx.strokeStyle = '#d4a52c'; ctx.lineWidth = Math.max(0.8, size * 0.04); ctx.strokeRect(l + w * 0.3, t + h * 0.22, w * 0.5, h * 0.22); // a gold title panel
  ctx.restore();
}

/** A purple swirl (a portal: a way that isn't a walk). */
function drawPortal(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const r = size * 0.42;
  ctx.save();
  ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.8 + size * 0.07, r + size * 0.07, 0, 0, Math.PI * 2); ctx.fillStyle = halo; ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.8, r, 0, 0, Math.PI * 2); ctx.fillStyle = '#5b2a86'; ctx.fill();
  ctx.strokeStyle = '#d7b3ff'; ctx.lineWidth = Math.max(1, size * 0.07); ctx.lineCap = 'round';
  ctx.beginPath();
  for (let a = 0; a < Math.PI * 3.2; a += 0.2) { const k = 0.08 + a / (Math.PI * 3.2) * 0.85; const x = cx + Math.cos(a) * r * 0.75 * k, y = cy + Math.sin(a) * r * 0.95 * k; if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
  ctx.stroke();
  ctx.restore();
}

/**
 * A smith: a dark anvil with an orange spark, and above it what's worked on: a small blade (weapons
 * sharpened, waxed, repaired) or a small round shield with a boss (armour repaired).
 */
function drawSmith(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string, kind: 'weapon' | 'armour') {
  const aw = size * 0.8, top = cy + size * 0.05;
  const anvil = () => {
    ctx.beginPath();
    ctx.moveTo(cx - aw / 2, top); ctx.lineTo(cx + aw * 0.42, top);         // the face, with a horn to the left
    ctx.quadraticCurveTo(cx + aw * 0.5, top + size * 0.02, cx + aw * 0.3, top + size * 0.14);
    ctx.lineTo(cx + aw * 0.18, top + size * 0.16); ctx.lineTo(cx + aw * 0.28, top + size * 0.38);   // the waist and foot
    ctx.lineTo(cx - aw * 0.28, top + size * 0.38); ctx.lineTo(cx - aw * 0.18, top + size * 0.16);
    ctx.lineTo(cx - aw * 0.3, top + size * 0.14); ctx.quadraticCurveTo(cx - aw * 0.62, top + size * 0.06, cx - aw / 2, top);
    ctx.closePath();
  };
  ctx.save();
  ctx.lineJoin = 'round';
  anvil(); ctx.lineWidth = Math.max(1.5, size * 0.13); ctx.strokeStyle = halo; ctx.stroke();
  anvil(); ctx.fillStyle = '#3d4248'; ctx.fill();
  ctx.fillStyle = '#ff8a1f'; ctx.beginPath(); ctx.arc(cx + aw * 0.34, top - size * 0.07, size * 0.05, 0, Math.PI * 2); ctx.fill(); // a spark
  const y = top - size * 0.3;
  if (kind === 'weapon') {
    ctx.save(); ctx.translate(cx - size * 0.04, y); ctx.rotate(-Math.PI / 2.6);
    ctx.fillStyle = halo; ctx.fillRect(-size * 0.32, -size * 0.07, size * 0.64, size * 0.14);
    ctx.fillStyle = '#d7dde4'; ctx.fillRect(-size * 0.08, -size * 0.04, size * 0.36, size * 0.08); // blade
    ctx.fillStyle = '#d4a52c'; ctx.fillRect(-size * 0.11, -size * 0.09, size * 0.04, size * 0.18); // guard
    ctx.fillStyle = '#5b3a1e'; ctx.fillRect(-size * 0.27, -size * 0.03, size * 0.16, size * 0.06); // grip
    ctx.restore();
  } else {
    ctx.beginPath(); ctx.arc(cx, y, size * 0.21, 0, Math.PI * 2); ctx.fillStyle = halo; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, y, size * 0.16, 0, Math.PI * 2); ctx.fillStyle = '#2f7d4f'; ctx.fill(); // the shield's green, as on the armour icon
    ctx.lineWidth = Math.max(0.8, size * 0.04); ctx.strokeStyle = '#d4a52c'; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, y, size * 0.05, 0, Math.PI * 2); ctx.fillStyle = '#d4a52c'; ctx.fill(); // boss
  }
  ctx.restore();
}

/** A cut gem, sky blue with facets (gem shops and jewellers). */
function drawGem(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const w = size * 0.74, top = cy - size * 0.28, mid = cy - size * 0.08, bot = cy + size * 0.38;
  const shape = () => { ctx.beginPath(); ctx.moveTo(cx - w * 0.3, top); ctx.lineTo(cx + w * 0.3, top); ctx.lineTo(cx + w / 2, mid); ctx.lineTo(cx, bot); ctx.lineTo(cx - w / 2, mid); ctx.closePath(); };
  ctx.save(); ctx.lineJoin = 'round';
  shape(); ctx.lineWidth = Math.max(1.5, size * 0.14); ctx.strokeStyle = halo; ctx.stroke();
  shape(); ctx.fillStyle = '#4fb6e8'; ctx.fill();
  ctx.fillStyle = '#a9e3ff'; ctx.beginPath(); ctx.moveTo(cx - w * 0.3, top); ctx.lineTo(cx, top); ctx.lineTo(cx - w * 0.12, mid); ctx.lineTo(cx - w / 2, mid); ctx.closePath(); ctx.fill(); // a bright facet
  ctx.strokeStyle = '#1f6f9a'; ctx.lineWidth = Math.max(0.7, size * 0.035);
  ctx.beginPath(); ctx.moveTo(cx - w / 2, mid); ctx.lineTo(cx + w / 2, mid); ctx.moveTo(cx - w * 0.12, mid); ctx.lineTo(cx, bot); ctx.moveTo(cx + w * 0.12, mid); ctx.lineTo(cx, bot); ctx.stroke();
  ctx.restore();
}

/** A white cross on a red disc (a healer, or a temple that heals). */
function drawHealer(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const r = size * 0.42, a = r * 0.62, b = r * 0.22;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r + size * 0.07, 0, Math.PI * 2); ctx.fillStyle = halo; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = '#c62f36'; ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.fillRect(cx - b, cy - a, 2 * b, 2 * a); ctx.fillRect(cx - a, cy - b, 2 * a, 2 * b);
  ctx.restore();
}

/** A bed, its head to the left (lodging: a room for the night). */
function drawBed(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const w = size * 0.86, l = cx - w / 2, post = size * 0.1, top = cy - size * 0.32, mid = cy + size * 0.02, foot = cy + size * 0.34;
  const parts: [string, number, number, number, number][] = [
    ['#8a5a2b', l, top, post, foot - top], ['#8a5a2b', l + w - post, mid - size * 0.06, post, foot - mid + size * 0.06], // the posts
    ['#8a5a2b', l, mid + size * 0.16, w, size * 0.07], // the frame
    ['#4f7fc4', l + post, mid - size * 0.04, w - 2 * post, size * 0.2], // the blanket
    ['#f6f1e4', l + post, mid - size * 0.13, size * 0.24, size * 0.14], // the pillow
  ];
  ctx.save();
  ctx.fillStyle = halo; for (const [, x, y, pw, ph] of parts) ctx.fillRect(x - size * 0.06, y - size * 0.06, pw + size * 0.12, ph + size * 0.12);
  for (const [c, x, y, pw, ph] of parts) { ctx.fillStyle = c; ctx.fillRect(x, y, pw, ph); }
  ctx.restore();
}

/** A horseshoe, open end down (where his steed was left). */
function drawHorseshoe(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const r = size * 0.27, y = cy - size * 0.06;
  const draw = (c: string, w: number) => {
    ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx - r * 0.75, cy + size * 0.36); ctx.quadraticCurveTo(cx - r * 1.25, y + r * 0.4, cx - r, y);
    ctx.arc(cx, y, r, Math.PI, 0); ctx.quadraticCurveTo(cx + r * 1.25, y + r * 0.4, cx + r * 0.75, cy + size * 0.36); ctx.stroke();
  };
  ctx.save(); draw(halo, size * 0.32); draw('#d9a441', size * 0.18); ctx.restore();
}

/** Two notes under a beam (a place that takes performances). */
function drawNote(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const l = cx - size * 0.2, r = cx + size * 0.24, top = cy - size * 0.36, foot = cy + size * 0.24;
  const draw = (c: string, grow: number) => {
    ctx.strokeStyle = ctx.fillStyle = c; ctx.lineWidth = size * 0.09 + grow; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(l, foot); ctx.lineTo(l, top + size * 0.08); ctx.lineTo(r, top); ctx.lineTo(r, foot - size * 0.08); ctx.stroke();
    for (const [x, y] of [[l - size * 0.1, foot], [r - size * 0.1, foot - size * 0.08]]) { ctx.beginPath(); ctx.ellipse(x, y, size * 0.14 + grow / 2, size * 0.1 + grow / 2, -0.35, 0, Math.PI * 2); ctx.fill(); }
  };
  ctx.save(); draw(halo, size * 0.12); draw('#e8c86a', 0); ctx.restore();
}

/** A green sprig of three leaves on a stem (a herbalist). */
function drawHerb(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const leaves: [number, number, number][] = [[cx, cy - size * 0.18, 0], [cx - size * 0.16, cy + size * 0.02, -0.9], [cx + size * 0.16, cy + size * 0.02, 0.9]];
  const draw = (fill: string, grow: number) => {
    ctx.fillStyle = fill;
    for (const [x, y, rot] of leaves) { ctx.beginPath(); ctx.ellipse(x, y, size * 0.11 + grow, size * 0.2 + grow, rot, 0, Math.PI * 2); ctx.fill(); }
  };
  ctx.save();
  ctx.strokeStyle = halo; ctx.lineWidth = Math.max(2, size * 0.16); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx, cy - size * 0.05); ctx.lineTo(cx, cy + size * 0.4); ctx.stroke();
  draw(halo, size * 0.06);
  ctx.strokeStyle = '#3f7d2a'; ctx.lineWidth = Math.max(1, size * 0.06);
  ctx.beginPath(); ctx.moveTo(cx, cy - size * 0.05); ctx.lineTo(cx, cy + size * 0.4); ctx.stroke(); // the stem
  draw('#5db544', 0);
  ctx.restore();
}

/** A letter: a pale envelope with its flap and a red seal (a post office). */
function drawPost(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const w = size * 0.78, h = size * 0.52, l = cx - w / 2, t = cy - h / 2;
  ctx.save();
  ctx.fillStyle = halo; ctx.fillRect(l - size * 0.07, t - size * 0.07, w + size * 0.14, h + size * 0.14);
  ctx.fillStyle = '#f2ead6'; ctx.fillRect(l, t, w, h);
  ctx.strokeStyle = '#8a7a58'; ctx.lineWidth = Math.max(0.8, size * 0.045); ctx.strokeRect(l, t, w, h);
  ctx.beginPath(); ctx.moveTo(l, t); ctx.lineTo(cx, t + h * 0.58); ctx.lineTo(l + w, t); ctx.stroke(); // the flap
  ctx.fillStyle = '#b8282b'; ctx.beginPath(); ctx.arc(cx, t + h * 0.56, size * 0.08, 0, Math.PI * 2); ctx.fill(); // the seal
  ctx.restore();
}

/** A round potion flask with magenta liquid and a cork (a magic or alchemy shop). */
function drawPotion(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, halo: string) {
  const r = size * 0.27, by = cy + size * 0.12, nw = size * 0.12, nt = by - r - size * 0.2;
  const flask = () => { ctx.beginPath(); ctx.arc(cx, by, r, -Math.PI / 2 + 0.45, Math.PI * 1.5 - 0.45); ctx.lineTo(cx - nw / 2, nt); ctx.lineTo(cx + nw / 2, nt); ctx.closePath(); };
  ctx.save(); ctx.lineJoin = 'round';
  flask(); ctx.lineWidth = Math.max(1.5, size * 0.14); ctx.strokeStyle = halo; ctx.stroke();
  flask(); ctx.fillStyle = '#dfe9f0'; ctx.fill(); // the glass
  ctx.save(); flask(); ctx.clip(); ctx.fillStyle = '#d0329a'; ctx.fillRect(cx - r, by - r * 0.15, 2 * r, 2 * r); ctx.restore(); // the potion
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx - r * 0.4, by + r * 0.25, r * 0.13, 0, Math.PI * 2); ctx.fill(); // a bubble
  ctx.fillStyle = '#9a6a3a'; ctx.fillRect(cx - nw / 2 - size * 0.02, nt - size * 0.09, nw + size * 0.04, size * 0.1); // the cork
  ctx.restore();
}
