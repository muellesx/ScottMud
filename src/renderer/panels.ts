// The game panel's windows: Inventory, Backpack, Food, Herbs, Quests, Stats, Finances and the rest open from the
// control bar's buttons onto the room's picture. Each is a panel the player moves by its title bar and sizes by its
// lower right corner; where each sits, how big it is and whether it's open are remembered (localStorage 'gamePanels').
// A panel never sized by hand is as big as what's in it (up to most of the picture).
//
// The panels themselves are the `.side-card` sections in #character, drawn by the code that owns each; some are made
// anew whenever they're drawn (a container's panel: "pack:haversack"), so a panel is known by its key, not its element.

export interface PanelGroup {
  /** The button's key ("inventory", "backpack"…). */
  key: string;
  label: string;
  icon: string;
  tip: string;
  /** Whether a panel belongs to this button. */
  owns(card: HTMLElement): boolean;
  /** Opened from elsewhere, with no button in the bar (the Character panel: his portrait opens it). */
  noButton?: boolean;
}

interface Place { x?: number; y?: number; w?: number; h?: number }
interface Saved { open: Record<string, boolean>; place: Record<string, Place> }

const keyOf = (card: HTMLElement) => card.dataset.panel ?? card.id;

export class GamePanels {
  private saved: Saved = { open: {}, place: {} };
  private top = 10;
  private buttons = new Map<string, HTMLButtonElement>();
  /** A panel was opened, closed, moved or sized (what's in it may want laying out again). */
  onChange: (card: HTMLElement | null) => void = () => {};

  constructor(private layer: HTMLElement, bar: HTMLElement, private groups: PanelGroup[], private store: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {
    try { const s = JSON.parse(store.getItem('gamePanels') ?? 'null') as Saved | null; if (s?.open && s.place) this.saved = s; } catch { /* none */ }
    for (const g of groups) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'panel-btn'; b.dataset.group = g.key; b.dataset.tip = g.tip; // (ScottMud's own tooltip: data-tip)
      const i = document.createElement('span'); i.className = 'panel-btn-icon'; i.textContent = g.icon;
      const l = document.createElement('span'); l.className = 'panel-btn-label'; l.textContent = g.label;
      b.append(i, l);
      b.onclick = () => this.toggle(g.key);
      this.buttons.set(g.key, b);
      if (!g.noButton) bar.append(b);
    }
    // (panels made later, or made anew: taken in as they appear)
    new MutationObserver(() => this.adoptAll()).observe(layer, { childList: true });
    new ResizeObserver(() => this.clampAll()).observe(layer);
    this.adoptAll();
  }

  private cards(): HTMLElement[] { return [...this.layer.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('side-card')); }
  private groupOf(card: HTMLElement): PanelGroup | undefined { return this.groups.find(g => g.owns(card)); }
  /** The panels put away while he fights (each comes back when the fight is over), not as closed by the player. */
  private stowed = new Set<string>();
  // (saved as they were before the fight: quitting mid-fight keeps them open next time)
  private save() { const open = { ...this.saved.open }; for (const k of this.stowed) open[k] = true; this.store.setItem('gamePanels', JSON.stringify({ ...this.saved, open })); }
  /** A fight began: every open panel put away. */
  stow(keep: string[] = []) {
    let any = false;
    for (const g of this.groups) if (this.saved.open[g.key] && !keep.includes(g.key)) { this.stowed.add(g.key); this.saved.open[g.key] = false; any = true; }
    if (!any) return;
    this.adoptAll();
    this.onChange(null);
  }
  /** The fight is over: the panels put away for it, back (unless he opened or closed one himself meanwhile). */
  unstow() {
    if (!this.stowed.size) return;
    for (const k of this.stowed) this.saved.open[k] = true;
    this.stowed.clear();
    this.save();
    this.adoptAll();
    this.onChange(null);
  }

  isOpen(group: string): boolean { return !!this.saved.open[group]; }
  toggle(group: string, open = !this.isOpen(group)) {
    this.stowed.delete(group); // (his own choice, mid-fight: kept after it)
    this.saved.open[group] = open;
    this.save();
    this.adoptAll();
    if (open) for (const c of this.cards()) if (this.groupOf(c)?.key === group) this.front(c);
    this.onChange(null);
  }
  /** A button's icon (a drawing or a picture in place of its emoji) and its tooltip. */
  setButton(group: string, icon?: Node, tip?: string) {
    const b = this.buttons.get(group);
    if (!b) return;
    if (icon) b.querySelector('.panel-btn-icon')?.replaceChildren(icon);
    if (tip) b.dataset.tip = tip;
  }
  closeAll() {
    this.stowed.clear();
    for (const g of this.groups) this.saved.open[g.key] = false;
    this.save();
    this.adoptAll();
    this.onChange(null);
  }

  /** Every panel on the layer: its window chrome, its place, and whether it shows. */
  adoptAll() {
    const cards = this.cards();
    cards.forEach((c, i) => this.adopt(c, i));
    for (const g of this.groups) {
      const b = this.buttons.get(g.key)!;
      b.classList.toggle('on', this.isOpen(g.key));
      // (a button with no panel to open, a container he doesn't carry: dimmed)
      b.classList.toggle('none', !cards.some(c => g.owns(c)));
    }
  }

  private adopt(card: HTMLElement, i: number) {
    const g = this.groupOf(card);
    const open = !!g && this.isOpen(g.key);
    if (card.classList.contains('open') !== open) card.classList.toggle('open', open);
    card.classList.remove('folded', 'maxed', 'pin-bottom');
    this.chrome(card);
    this.place(card, i);
  }

  /** Its title bar moves it, a ✕ on it closes it, its corner sizes it. */
  private chrome(card: HTMLElement) {
    const head = card.firstElementChild as HTMLElement | null;
    if (!head) return;
    if (!head.querySelector(':scope > .panel-x')) {
      head.querySelector(':scope > .panel-wins')?.remove();
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'panel-x'; x.textContent = '✕'; x.title = 'Close this panel';
      x.onclick = e => { e.stopPropagation(); const g = this.groupOf(card); if (g) this.toggle(g.key, false); };
      head.append(x);
    }
    if (!card.querySelector(':scope > .panel-size')) {
      const h = document.createElement('div'); h.className = 'panel-size'; h.title = 'Drag to resize (double-click: as big as what\'s in it)';
      h.addEventListener('mousedown', e => this.drag(e, card, 'size', 'se'));
      h.addEventListener('dblclick', () => { const p = (this.saved.place[keyOf(card)] ??= {}); delete p.w; delete p.h; this.save(); this.place(card, 0); this.onChange(card); });
      card.append(h);
    }
    // (every edge and corner sizes it too: thin grab zones just inside the border)
    if (!card.querySelector(':scope > .panel-edge')) {
      for (const dir of ['n', 's', 'e', 'w', 'ne', 'nw', 'sw']) {
        const g = document.createElement('div'); g.className = `panel-edge panel-edge-${dir}`;
        g.addEventListener('mousedown', e => this.drag(e, card, 'size', dir));
        card.append(g);
      }
    }
    if (head.dataset.win) return;
    head.dataset.win = '1';
    head.classList.add('win-head');
    head.draggable = false;
    head.addEventListener('mousedown', e => {
      if ((e.target as HTMLElement).closest('button, a, input, select, [draggable="true"]')) return;
      this.drag(e, card, 'move');
    });
    card.addEventListener('mousedown', () => this.front(card), true);
  }

  private front(card: HTMLElement) { card.style.zIndex = String(++this.top); }

  /** Where it was put and how big it was made; never placed, a cascade down from under his portrait. */
  private place(card: HTMLElement, i: number) {
    const p = this.saved.place[keyOf(card)] ?? {};
    const d = this.defaultPlace(card, i);
    const x = p.x ?? d.x, y = p.y ?? d.y;
    card.style.left = `${x}px`; card.style.top = `${y}px`;
    card.style.width = p.w ? `${p.w}px` : '';
    card.style.height = p.h ? `${p.h}px` : '';
    card.classList.toggle('sized', !!p.w || !!p.h);
    this.clamp(card);
  }

  /** Where a panel never moved first opens: three columns across the picture, under his portrait. */
  private defaultPlace(card: HTMLElement, i: number): { x: number; y: number } {
    const W = this.layer.clientWidth || 1000, H = this.layer.clientHeight || 700;
    const col = (n: number) => Math.round(16 + n * Math.max(200, Math.min(330, (W - 32) / 3)));
    const at: Record<string, [number, number]> = {
      'scar-card': [col(0), 130], 'quests-card': [col(0), Math.round(H * 0.6)],
      'inventory-card': [col(1), 130],
      'mini': [Math.max(0, W - 312), 8], // (the map: top right)
      'room-details': [col(1) + 60, 90],
      'shop-card': [col(0) + 120, 40], // (the shop: top middle, wide)
      'herbs-card': [col(2), 270], 'spells-card': [col(2) - 40, 190], 'finances-card': [col(2), Math.round(H * 0.7)],
    };
    const k = keyOf(card);
    if (at[k]) return { x: at[k][0], y: at[k][1] };
    // (a container's panel: beside the inventory, each a little lower than the last)
    const n = this.cards().filter(c => c.classList.contains('pack-card')).indexOf(card);
    return n >= 0 ? { x: col(1) + 24 + n * 26, y: Math.round(H * 0.34) + n * 30 } : { x: 24 + (i % 6) * 34, y: 150 + (i % 6) * 30 };
  }

  /** Kept on the picture: its title bar always within reach. */
  private clamp(card: HTMLElement) {
    if (!card.classList.contains('open')) return;
    const W = this.layer.clientWidth, H = this.layer.clientHeight;
    if (!W || !H) return;
    const w = card.offsetWidth, x = parseFloat(card.style.left) || 0, y = parseFloat(card.style.top) || 0;
    const nx = Math.max(Math.min(0, 60 - w), Math.min(x, W - 60)), ny = Math.max(0, Math.min(y, H - 28));
    if (nx !== x) card.style.left = `${nx}px`;
    if (ny !== y) card.style.top = `${ny}px`;
    // (as big as what's in it, but never past the picture's lower edge: it scrolls inside instead)
    card.style.maxHeight = card.classList.contains('sized') ? '' : `${Math.max(120, H - ny - 6)}px`;
  }
  private clampAll() { for (const c of this.cards()) this.clamp(c); }

  private drag(e: MouseEvent, card: HTMLElement, what: 'move' | 'size', dir = 'se') {
    if (e.button !== 0) return;
    e.preventDefault();
    this.front(card);
    const sx = e.clientX, sy = e.clientY;
    const x0 = parseFloat(card.style.left) || 0, y0 = parseFloat(card.style.top) || 0, w0 = card.offsetWidth, h0 = card.offsetHeight;
    card.classList.add('win-dragging');
    const move = (m: MouseEvent) => {
      const dx = m.clientX - sx, dy = m.clientY - sy;
      if (what === 'move') { card.style.left = `${x0 + dx}px`; card.style.top = `${y0 + dy}px`; this.clamp(card); }
      else {
        // (a west or north edge moves the panel's corner as well as its size; the far edge stays put)
        if (dir.includes('e')) card.style.width = `${Math.max(160, w0 + dx)}px`;
        if (dir.includes('w')) { const w = Math.max(160, w0 - dx); card.style.width = `${w}px`; card.style.left = `${x0 + w0 - w}px`; }
        if (dir.includes('s')) card.style.height = `${Math.max(80, h0 + dy)}px`;
        if (dir.includes('n')) { const h = Math.max(80, h0 - dy); card.style.height = `${h}px`; card.style.top = `${Math.max(0, y0 + h0 - h)}px`; }
        if (!dir.includes('e') && !dir.includes('w')) card.style.width = `${w0}px`;
        if (!dir.includes('n') && !dir.includes('s')) card.style.height = `${h0}px`;
        card.classList.add('sized');
        this.onChange(card);
      }
    };
    const up = () => {
      window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
      card.classList.remove('win-dragging');
      const p = (this.saved.place[keyOf(card)] ??= {});
      p.x = Math.round(parseFloat(card.style.left) || 0); p.y = Math.round(parseFloat(card.style.top) || 0);
      if (what === 'size') { p.w = Math.round(card.offsetWidth); p.h = Math.round(card.offsetHeight); }
      this.save();
      this.onChange(card);
    };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
  }
}
