// The skill grid above the prompt: 15 slots by 2, as LOTRO's quickslot bars. Anything Scar can do with a click is a
// skill: a spell, a stance (afocus), his lamp, a mode (Grind, Loot), one of Claude's jobs, a macro. Skills are dragged
// between slots to rearrange them, dragged off the grid to take them off, and put in from a slot's right-click menu.
//
// A slot shows its skill's state the way LOTRO did: a cooldown as a dark sweep running clockwise off the icon with the
// seconds left; a cast under way as the icon shaded over, the shade drawing back as it goes; a toggle that's on with a
// lit inner rim; a queued skill with a pulsing rim; one that can't be used now dark and grey.

export interface SkillState {
  /** Can't be used now (wrong for a fight or out of one, nothing to cast it with, not connected). */
  disabled?: boolean;
  /** A toggle that's on (a stance, a mode, a lit lamp). */
  active?: boolean;
  /** A toggle wearing off (focus fading). */
  fading?: boolean;
  /** Being cast: how far along, 0 to 1. */
  casting?: number;
  /** Queued, to go when the cast under way lands. */
  queued?: boolean;
  /** Cooling down: what's left of it, 0 to 1, and seconds left (null: not known yet). */
  cooldown?: { frac: number; secs: number | null };
  /** A small count in the corner (casts his components allow). */
  badge?: string;
  /** Cast by itself whenever it's ready (the special): a gold mark. */
  auto?: boolean;
}

export interface Skill {
  id: string;
  name: string;
  icon: string;
  /** What kind it is, for the menu that puts skills in a slot. */
  group: string;
  tip: () => string;
  state: () => SkillState;
  use: () => void;
  /** More it can do, on its right-click menu. */
  menu?: () => { label: string; run: () => void }[];
}

export const COLS = 15, ROWS = 2;

export class SkillBar {
  private slots: (string | null)[];
  private cells: HTMLElement[] = [];
  private dragFrom: number | null = null;
  constructor(private box: HTMLElement, private skills: () => Skill[], private extraMenu: (slot: number) => { label: string; run: () => void }[], private defaults: () => string[]) {
    let saved: unknown = null;
    try { saved = JSON.parse(localStorage.getItem('skillSlots') ?? 'null'); } catch { /* none */ }
    this.slots = Array.isArray(saved) && saved.length === COLS * ROWS ? (saved as (string | null)[]) : Array(COLS * ROWS).fill(null);
    if (!Array.isArray(saved)) this.defaults().slice(0, COLS * ROWS).forEach((id, i) => { this.slots[i] = id; });
    this.build();
    this.save();
  }

  private save() { localStorage.setItem('skillSlots', JSON.stringify(this.slots)); }
  /** A skill put in a slot (the first free one when none is named). */
  place(id: string, slot?: number) {
    const i = slot ?? this.slots.findIndex(s => s === null);
    if (i < 0) return;
    this.slots[i] = id; this.save(); this.render();
  }
  has(id: string) { return this.slots.includes(id); }

  private build() {
    this.box.replaceChildren();
    this.box.classList.add('skill-grid');
    this.cells = [];
    for (let i = 0; i < COLS * ROWS; i++) {
      const c = document.createElement('div');
      c.className = 'skill-slot';
      c.dataset.i = `${i}`;
      c.addEventListener('click', () => { const sk = this.at(i); if (sk && !sk.state().disabled) sk.use(); window.setTimeout(() => this.render(), 30); });
      c.addEventListener('contextmenu', ev => { ev.preventDefault(); this.menu(i, ev.clientX, ev.clientY); });
      c.addEventListener('dragstart', ev => { if (!this.slots[i]) { ev.preventDefault(); return; } this.dragFrom = i; ev.dataTransfer?.setData('text/x-skill-slot', `${i}`); c.classList.add('dragging'); });
      c.addEventListener('dragend', ev => {
        c.classList.remove('dragging');
        // (dropped off the grid: taken off the bar, as in LOTRO)
        if (this.dragFrom === i && ev.dataTransfer?.dropEffect === 'none') { this.slots[i] = null; this.save(); this.render(); }
        this.dragFrom = null;
      });
      c.addEventListener('dragover', ev => { if (this.dragFrom !== null) { ev.preventDefault(); c.classList.add('drop'); } });
      c.addEventListener('dragleave', () => c.classList.remove('drop'));
      c.addEventListener('drop', ev => {
        ev.preventDefault(); c.classList.remove('drop');
        const from = this.dragFrom;
        if (from === null || from === i) return;
        [this.slots[from], this.slots[i]] = [this.slots[i], this.slots[from]]; // (a swap: what was here goes where it came from)
        this.dragFrom = null; this.save(); this.render();
      });
      this.cells.push(c);
      this.box.append(c);
    }
    this.render();
  }

  private at(i: number): Skill | undefined { const id = this.slots[i]; return id ? this.skills().find(s => s.id === id) : undefined; }

  /** Each slot drawn from its skill's state now (cheap: called a few times a second). */
  render() {
    const all = new Map(this.skills().map(s => [s.id, s]));
    this.cells.forEach((c, i) => {
      const id = this.slots[i], sk = id ? all.get(id) : undefined;
      const st = sk?.state() ?? {};
      const sig = sk ? `${sk.id}|${sk.icon}|${st.disabled ? 1 : 0}|${st.active ? 1 : 0}|${st.fading ? 1 : 0}|${st.casting === undefined ? '' : st.casting.toFixed(2)}|${st.queued ? 1 : 0}|${st.cooldown ? `${st.cooldown.frac.toFixed(2)}:${st.cooldown.secs}` : ''}|${st.badge ?? ''}|${st.auto ? 1 : 0}` : id ? `missing:${id}` : '';
      if (c.dataset.sig === sig) { if (sk) c.title = sk.tip(); return; }
      c.dataset.sig = sig;
      c.draggable = !!id;
      c.className = 'skill-slot';
      c.replaceChildren();
      if (!sk) { if (id) { c.classList.add('missing'); c.title = `${id}: not known now (right-click to take it off)`; } else c.title = 'An empty slot: right-click to put a skill in it.'; return; }
      c.classList.toggle('disabled', !!st.disabled);
      c.classList.toggle('active', !!st.active);
      c.classList.toggle('fading', !!st.fading);
      c.classList.toggle('queued', !!st.queued);
      c.classList.toggle('auto', !!st.auto);
      const icon = document.createElement('span'); icon.className = 'skill-icon'; icon.textContent = sk.icon;
      c.append(icon);
      if (st.casting !== undefined) {
        // (shaded over, the shade drawing back as the cast goes)
        const sh = document.createElement('span'); sh.className = 'skill-cast'; sh.style.setProperty('--p', `${Math.round(st.casting * 100)}%`); c.append(sh); c.classList.add('casting');
      }
      if (st.cooldown) {
        const cd = document.createElement('span'); cd.className = 'skill-cd'; cd.style.setProperty('--p', `${Math.round((1 - st.cooldown.frac) * 360)}deg`);
        if (st.cooldown.secs !== null) cd.textContent = `${st.cooldown.secs}`;
        c.append(cd);
      }
      if (st.badge) { const b = document.createElement('span'); b.className = 'skill-badge'; b.textContent = st.badge; c.append(b); }
      c.title = sk.tip();
    });
  }

  private menu(i: number, x: number, y: number) {
    document.querySelector('.skill-menu')?.remove();
    const m = document.createElement('div'); m.className = 'ctx-menu skill-menu';
    const title = document.createElement('div'); title.className = 'ctx-title';
    const sk = this.at(i);
    title.textContent = sk ? sk.name : 'Put a skill here';
    m.append(title);
    const item = (label: string, run: () => void, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (cls) b.className = cls; b.onclick = () => { m.remove(); run(); this.render(); }; m.append(b); };
    if (sk) {
      for (const it of sk.menu?.() ?? []) item(it.label, it.run);
      item('Take it off the bar', () => { this.slots[i] = null; this.save(); }, 'danger');
    } else if (this.slots[i]) item('Clear this slot', () => { this.slots[i] = null; this.save(); }, 'danger');
    // (what isn't on the bar yet, by kind)
    const free = this.skills().filter(s => !this.slots.includes(s.id));
    const groups = [...new Set(free.map(s => s.group))];
    for (const g of groups) {
      const h = document.createElement('div'); h.className = 'ctx-title skill-menu-group'; h.textContent = g; m.append(h);
      for (const s of free.filter(x => x.group === g)) item(`${s.icon}  ${s.name}`, () => { this.slots[i] = s.id; this.save(); });
    }
    for (const it of this.extraMenu(i)) item(it.label, it.run);
    document.body.append(m);
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.min(x, window.innerWidth - r.width - 8)}px`;
    m.style.top = `${Math.max(8, y - r.height)}px`;
    const close = (ev: MouseEvent) => { if (!m.contains(ev.target as Node)) { m.remove(); document.removeEventListener('mousedown', close, true); } };
    window.setTimeout(() => document.addEventListener('mousedown', close, true), 0);
  }
}
