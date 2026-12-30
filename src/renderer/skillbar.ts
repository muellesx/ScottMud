// The skill grid above the prompt: 10 slots by 2, as LOTRO's quickslot bars. Anything Scar can do with a click is a
// skill: a spell, a stance (afocus), his lamp, a mode (Grind, Loot), one of Claude's jobs, a macro. Skills are dragged
// between slots to rearrange them, dragged off the grid to take them off, and put in from a slot's right-click menu.
//
// A slot shows its skill's state the way LOTRO did: a cooldown as a dark sweep running clockwise off the icon,
// smoothly; a cast under way as the icon shaded over, the shade drawing back as it goes; a toggle that's on with a
// lit inner rim; a queued skill with a pulsing rim; one that can't be used now dark and grey.

/** Something under way: when it began (ms since the epoch) and how long it lasts (ms), null when that isn't known. */
export interface Timer { start: number; total: number | null }

export interface SkillState {
  /** Can't be used now (wrong for a fight or out of one, nothing to cast it with, not connected). */
  disabled?: boolean;
  /** Can't be used at the moment, though it looks as it would (a memorised spell for a fight, out of one). */
  blocked?: boolean;
  /** Why it can't be used, for its information. */
  why?: string;
  /** A toggle that's on (a stance, a mode, a lit lamp), or a memorised spell. */
  active?: boolean;
  /** A toggle wearing off (focus fading). */
  fading?: boolean;
  /** Being cast: since when, and how long a cast of it takes (ms; null: not known yet). */
  casting?: Timer;
  /** Queued, to go when the cast under way lands. */
  queued?: boolean;
  /** Cooling down: since when, and how long it takes (ms; null: not known yet). */
  cooldown?: Timer;
  /** The cooldown drawn as the icon greyed, its colour coming back in a clockwise sweep (a herb's), not a dark one. */
  greyCool?: boolean;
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
  /** What its information calls it, where that isn't its group (a spell that's a special attack). */
  kind?: string;
  tip: () => string;
  state: () => SkillState;
  use: () => void;
  /** The last line of its information, in place of how to move it and take it off. */
  foot?: string;
  /** More it can do, on its right-click menu. */
  menu?: () => { label: string; run: () => void }[];
}

export const COLS = 10, ROWS = 2; // (15 until 2026-12-27: a saved layout of another width is carried over, fitLayout)

/**
 * A saved layout of another width (15 a row, before) made this one's: each skill at its row and column where the row
 * still has that column, the rest in the first free slots, in order; any that don't fit are left off (put back from a
 * slot's menu).
 */
export function fitLayout(saved: (string | null)[]): (string | null)[] {
  if (saved.length === COLS * ROWS) return saved;
  const was = saved.length % ROWS === 0 ? saved.length / ROWS : saved.length;
  const out: (string | null)[] = Array(COLS * ROWS).fill(null), rest: string[] = [];
  saved.forEach((id, i) => {
    if (!id) return;
    const r = Math.floor(i / was), c = i % was;
    if (r < ROWS && c < COLS && out[r * COLS + c] === null) out[r * COLS + c] = id; else rest.push(id);
  });
  for (const id of rest) { const j = out.indexOf(null); if (j < 0) break; out[j] = id; }
  return out;
}

export class SkillBar {
  private slots: (string | null)[];
  private cells: HTMLElement[] = [];
  private dragFrom: number | null = null;
  /** Something dragged in from elsewhere (a herb from the Herbs panel): its drag type, and the skill it puts in the slot. */
  external: { type: string; toId: (data: string) => string | null } | null = null;
  constructor(private box: HTMLElement, private skills: () => Skill[], private extraMenu: (slot: number) => { label: string; run: () => void }[], private defaults: () => string[],
    /** The bar as it should be, given what's in its slots (a new spell put on it): asked each time it's drawn. */
    private arrange: (slots: (string | null)[]) => (string | null)[] = s => s) {
    let saved: unknown = null;
    try { saved = JSON.parse(localStorage.getItem('skillSlots') ?? 'null'); } catch { /* none */ }
    this.slots = Array.isArray(saved) ? fitLayout(saved as (string | null)[]) : Array(COLS * ROWS).fill(null);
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
  /** Every slot holding this skill emptied (a herb's shortcut once the last of it is used). */
  remove(id: string) { if (!this.slots.includes(id)) return; this.slots = this.slots.map(x => (x === id ? null : x)); this.save(); this.render(); }
  /** The skills on the bar. */
  placed(): string[] { return this.slots.filter((x): x is string => !!x); }

  private build() {
    this.box.replaceChildren();
    this.box.classList.add('skill-grid');
    this.cells = [];
    for (let i = 0; i < COLS * ROWS; i++) {
      const c = document.createElement('div');
      c.className = 'skill-slot';
      c.dataset.i = `${i}`;
      // (its information on the mouse: ScottMud's own tooltip reads data-tip, filled when the mouse comes over it)
      c.addEventListener('mouseenter', () => this.tipFor(i));
      c.addEventListener('click', () => { const sk = this.at(i); const st = sk?.state(); if (sk && !st!.disabled && !st!.blocked) sk.use(); window.setTimeout(() => this.render(), 30); });
      c.addEventListener('contextmenu', ev => { ev.preventDefault(); this.menu(i, ev.clientX, ev.clientY); });
      c.addEventListener('dragstart', ev => { if (!this.slots[i]) { ev.preventDefault(); return; } this.dragFrom = i; ev.dataTransfer?.setData('text/x-skill-slot', `${i}`); c.classList.add('dragging'); this.box.classList.add('arranging'); });
      c.addEventListener('dragend', ev => {
        c.classList.remove('dragging');
        this.box.classList.remove('arranging'); // (the grid behind the skills shows only while they're being moved)
        // (dropped off the grid: taken off the bar, as in LOTRO)
        if (this.dragFrom === i && ev.dataTransfer?.dropEffect === 'none') { this.slots[i] = null; this.save(); this.render(); }
        this.dragFrom = null;
      });
      c.addEventListener('dragover', ev => { if (this.dragFrom !== null || (this.external && ev.dataTransfer?.types.includes(this.external.type))) { ev.preventDefault(); if (ev.dataTransfer && this.dragFrom === null) ev.dataTransfer.dropEffect = 'copy'; c.classList.add('drop'); } });
      c.addEventListener('dragleave', () => c.classList.remove('drop'));
      c.addEventListener('drop', ev => {
        ev.preventDefault(); c.classList.remove('drop');
        const from = this.dragFrom;
        if (from === null && this.external && ev.dataTransfer?.types.includes(this.external.type)) {
          // (from outside the grid: a shortcut made in this slot, taken from wherever else it was on the bar)
          const id = this.external.toId(ev.dataTransfer.getData(this.external.type));
          if (id) { this.slots = this.slots.map(x => (x === id ? null : x)); this.slots[i] = id; this.save(); this.render(); }
          return;
        }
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
    if (this.dragFrom === null) { const want = this.arrange(this.slots); if (want.some((x, i) => x !== this.slots[i])) { this.slots = want; this.save(); } }
    const all = new Map(this.skills().map(s => [s.id, s]));
    this.cells.forEach((c, i) => {
      const id = this.slots[i], sk = id ? all.get(id) : undefined;
      const st = sk?.state() ?? {};
      const sig = sk ? `${sk.id}|${sk.icon}|${st.disabled ? 1 : 0}|${st.active ? 1 : 0}|${st.fading ? 1 : 0}|${st.casting ? `${st.casting.start}:${st.casting.total}` : ''}|${st.queued ? 1 : 0}|${st.cooldown ? `${st.cooldown.start}:${st.cooldown.total}` : ''}|${st.badge ?? ''}|${st.auto ? 1 : 0}|${st.greyCool ? 1 : 0}` : id ? `missing:${id}` : '';
      if (c.dataset.sig === sig) { if (c.matches(':hover')) this.tipFor(i); return; }
      c.dataset.sig = sig;
      c.draggable = !!id;
      c.className = 'skill-slot';
      c.replaceChildren();
      if (!sk && id) c.classList.add('missing');
      if (!sk) { c.dataset.tip = id ? `${id}: not known now (right-click to take it off)` : 'An empty slot: right-click to put a skill in it.'; return; }
      c.classList.toggle('disabled', !!st.disabled);
      c.classList.toggle('active', !!st.active);
      c.classList.toggle('fading', !!st.fading);
      c.classList.toggle('queued', !!st.queued);
      c.classList.toggle('auto', !!st.auto);
      const icon = document.createElement('span'); icon.className = 'skill-icon';
      // (a drawn icon, a picture (a herb's, painted), or an emoji)
      if (sk.icon.startsWith('<svg')) icon.innerHTML = sk.icon;
      else if (/^(?:data:|blob:|https?:|[a-z][\w+.-]*:\/\/)/i.test(sk.icon)) { const img = document.createElement('img'); img.src = sk.icon; img.alt = ''; img.draggable = false; img.className = 'skill-pic'; icon.append(img); }
      else icon.textContent = sk.icon;
      c.append(icon);
      // (each runs by itself, smoothly, as a CSS animation started where it stands now: nothing to redraw as it goes)
      const run = (el: HTMLElement, t: Timer) => {
        if (t.total === null) { el.classList.add('unknown'); return; }
        el.style.animationDuration = `${t.total}ms`;
        el.style.animationDelay = `${-Math.min(t.total, Math.max(0, Date.now() - t.start))}ms`;
      };
      if (st.casting) {
        // (shaded over, the shade drawing back from the bottom as the cast goes)
        const sh = document.createElement('span'); sh.className = 'skill-cast'; run(sh, st.casting); c.append(sh); c.classList.add('casting');
      }
      if (st.cooldown) {
        // (a dark sweep running clockwise off the icon)
        if (st.greyCool) {
          // (a herb's: its icon greyed, and a full-colour copy over it uncovered by a clockwise sweep as the cooldown runs)
          icon.classList.add('greyed');
          const col = icon.cloneNode(true) as HTMLElement; col.classList.remove('greyed'); col.classList.add('skill-recolor'); run(col, st.cooldown); c.append(col);
        } else { const cd = document.createElement('span'); cd.className = 'skill-cd'; run(cd, st.cooldown); c.append(cd); }
      }
      if (st.badge) { const b = document.createElement('span'); b.className = 'skill-badge'; b.textContent = st.badge; c.append(b); }
      if (c.matches(':hover')) this.tipFor(i);
    });
  }

  /** A slot's information, as LOTRO's tooltip had it: its name and kind, what it does, and its state now. */
  private tipFor(i: number) {
    const c = this.cells[i], sk = this.at(i);
    if (!c) return;
    if (!sk) { c.dataset.tip = this.slots[i] ? `${this.slots[i]}: not known now (right-click to take it off)` : 'An empty slot: right-click to put a skill in it.'; return; }
    const st = sk.state();
    const now = (st.disabled || st.blocked) && st.why ? st.why : st.disabled || st.blocked ? 'Can\'t be used now.' : st.casting ? 'Being cast.' : st.queued ? 'Queued: goes as soon as it can.' : st.cooldown ? `Cooling down${st.cooldown.total !== null ? `: ready in ${Math.max(0, Math.ceil((st.cooldown.start + st.cooldown.total - Date.now()) / 1000))} s` : ''}.` : st.active ? (st.fading ? 'On, wearing off.' : 'On.') : '';
    c.dataset.tip = `${sk.name}  ·  ${sk.kind ?? sk.group.replace(/s$/, '')}\n\n${sk.tip()}${now ? `\n\n${now}` : ''}\n\n${sk.foot ?? 'Drag to move it; drag it off the grid to take it off; right-click for more.'}`;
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
      for (const s of free.filter(x => x.group === g)) item(s.icon.startsWith('<svg') ? s.name : `${s.icon}  ${s.name}`, () => { this.slots[i] = s.id; this.save(); });
    }
    for (const it of this.extraMenu(i)) item(it.label, it.run);
    document.body.append(m);
    this.box.classList.add('arranging');
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.min(x, window.innerWidth - r.width - 8)}px`;
    m.style.top = `${Math.max(8, y - r.height)}px`;
    const done = () => { this.box.classList.remove('arranging'); };
    const close = (ev: MouseEvent) => { if (!m.contains(ev.target as Node)) { m.remove(); done(); document.removeEventListener('mousedown', close, true); } };
    for (const b of m.querySelectorAll('button')) b.addEventListener('click', done);
    window.setTimeout(() => document.addEventListener('mousedown', close, true), 0);
  }
}
