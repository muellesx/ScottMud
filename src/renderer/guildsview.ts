// The Codex's Guilds: each guild by kind on the left; on the right its entry: where it is, what its book says, the players
// known to be in it, the titles it gives (who has had each), and notes. As a card (one guild, opened from a player's
// entry), the entry alone. Titles whose guild isn't known are listed last, to be placed.
import { KIND_LABEL, SLOTS, type Guild, type GuildKind, type Guilds, type Slot } from './guilds';
import type { Person } from './players';

export interface GuildsViewDeps {
  guilds: () => Guilds;
  /** Players and likely players, by name. */
  players: () => Person[];
  online: (p: Person) => boolean;
  book: (g: Guild) => { id: string; title: string; where?: string; about?: string } | null;
  openBook: (id: string) => void;
  openPlayer: (id: string) => void;
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const KINDS: GuildKind[] = ['occupational', 'layman', 'racial', 'craft', 'club'];
const UNPLACED = '?';

export class GuildsView {
  /** One guild's entry alone, in a card over the main window. */
  card = false;
  private selected = '';
  private filter = el('input');
  private list = el('div', 'pl-list');
  private detail = el('div', 'pl-detail');

  constructor(box: HTMLElement, private d: GuildsViewDeps) {
    const tools = el('div', 'pl-tools'), split = el('div', 'pl-split');
    this.filter.placeholder = 'Search guilds and titles…'; this.filter.oninput = () => this.render();
    tools.append(this.filter); split.append(this.list, this.detail); box.replaceChildren(tools, split);
  }
  reveal(id: string) { this.selected = id; this.filter.value = ''; this.render(); this.detail.scrollTop = 0; }

  /** Who is in it now, by their titles. */
  private members(g: Guild) {
    const G = this.d.guilds(), out: { p: Person; title: string }[] = [];
    for (const p of this.d.players()) { const r = G.of(p); if (!r) continue; const x = [...SLOTS.map(s => r.by[s]), ...r.loose].find(y => y?.guild?.id === g.id); if (x) out.push({ p, title: x.title }); }
    return out.sort((a, b) => a.p.name!.localeCompare(b.p.name!));
  }

  render() {
    const G = this.d.guilds(), q = this.filter.value.trim().toLowerCase(), loose = G.unplaced();
    if (!this.card) {
      this.list.replaceChildren();
      const row = (id: string, name: string, sub: string) => {
        const r = el('div', `pl-row${id === this.selected ? ' sel' : ''}`);
        r.append(el('div', 'pl-name', name), el('div', 'pl-sub muted', sub));
        r.onclick = () => { this.selected = id; this.render(); this.detail.scrollTop = 0; };
        this.list.append(r);
      };
      for (const k of KINDS) {
        const gs = G.all.filter(g => g.kinds[0] === k && (!q || `${g.name} ${G.titlesOf(g).map(t => t.title).join(' ')}`.toLowerCase().includes(q))).sort((a, b) => a.name.localeCompare(b.name));
        if (!gs.length) continue;
        this.list.append(el('div', 'npc-h', KIND_LABEL[k]));
        for (const g of gs) { const n = this.members(g).length; row(g.id, g.name, n ? `${n} member${n === 1 ? '' : 's'} known` : 'no members known'); }
      }
      if (loose.length && !q) { this.list.append(el('div', 'npc-h', 'Guild not known')); row(UNPLACED, 'Titles to place', `${new Set(loose.map(x => x.title)).size}`); }
    }
    this.detail.replaceChildren();
    if (this.selected === UNPLACED && loose.length) { this.unplaced(); return; }
    const g = G.get(this.selected) ?? (this.card ? undefined : G.all.filter(x => x.kinds[0] === 'occupational').sort((a, b) => a.name.localeCompare(b.name))[0]);
    if (g) { this.selected = g.id; this.entry(g); }
  }

  private person(p: Person, title: string): HTMLElement {
    const r = el('div', 'gd-member'), n = el('button', 'gd-link', p.name!);
    n.type = 'button'; n.onclick = () => this.d.openPlayer(p.id);
    r.append(n, el('span', undefined, title.replace(/^of /, 'Of ')));
    if (this.d.online(p)) r.append(el('span', 'gd-on', 'online'));
    return r;
  }

  private entry(g: Guild) {
    const G = this.d.guilds(), b = this.d.book(g), D = this.detail;
    D.append(el('div', 'pl-title npc-titlebar', g.name));
    const fact = (l: string, v: string) => { const r = el('div', 'npc-fact-line'); r.append(el('span', 'npc-fact-l', l), el('span', undefined, v)); D.append(r); };
    fact('Kind', g.kinds.map(k => KIND_LABEL[k]).join(' or '));
    if (b?.where) fact('Where', b.where);
    const about = b?.about ?? g.about;
    if (about) D.append(el('p', 'gd-about', about));
    if (b) { const o = el('button', 'gd-link', `Read "${b.title}"`); o.type = 'button'; o.onclick = () => this.d.openBook(b.id); D.append(o); }

    const now = this.members(g), titles = G.titlesOf(g);
    D.append(el('h4', 'pl-h', 'Members'));
    if (!now.length) D.append(el('p', 'muted', 'None known.'));
    for (const m of now) D.append(this.person(m.p, m.title));
    const left = [...new Set(titles.map(t => t.who))].filter(w => !now.some(m => m.p.name === w));
    if (left.length) D.append(el('p', 'muted', `Had its title before: ${left.join(', ')}`));

    if (g.kinds[0] !== 'club') {
      D.append(el('h4', 'pl-h', g.ladder ? 'Titles, lowest first' : 'Titles seen'));
      const by = new Map<string, string[]>();
      for (const t of g.ladder ?? []) by.set(t, []);
      for (const t of titles) { const k = [...by.keys()].find(x => x.toLowerCase() === t.title.toLowerCase()) ?? t.title; by.set(k, [...new Set([...(by.get(k) ?? []), t.who])]); }
      if (!by.size) D.append(el('p', 'muted', 'None yet.'));
      for (const [t, who] of by) { const r = el('div', `gd-title${who.length ? ' had' : ''}`); r.append(el('span', undefined, t.replace(/^of /, 'Of '))); if (who.length) r.append(el('span', 'muted', who.join(', '))); D.append(r); }
    }

    D.append(el('h4', 'pl-h', 'Notes'));
    const add = el('input', 'gd-note'); add.placeholder = 'Add a note…';
    add.onkeydown = e => { if (e.key === 'Enter' && add.value.trim()) { G.note(g.id, add.value, 'player'); this.render(); } };
    D.append(add);
    for (const n of [...G.notesOf(g)].reverse()) D.append(el('div', 'pl-note-text', n.text));
  }

  /** Titles whose guild isn't known: what kind each can be by where it stood, and the guild it's from, picked. */
  private unplaced() {
    const G = this.d.guilds(), D = this.detail, by = new Map<string, string[]>();
    for (const s of G.unplaced()) by.set(s.title, [...(by.get(s.title) ?? []), s.who]);
    D.append(el('div', 'pl-title npc-titlebar', 'Titles to place'));
    for (const [title, who] of by) {
      const p = this.d.players().find(x => x.name === who[0] && x.title?.includes(title)), slots: Slot[] = p ? G.read(p.name!, p.title!)?.find(x => x.title === title)?.slots ?? [...SLOTS] : [...SLOTS];
      const r = el('div', 'gd-place'), sel = el('select');
      r.append(el('b', undefined, title), el('span', 'muted', `${who.join(', ')}${slots.length < 4 ? ` · ${slots.map(s => KIND_LABEL[s].toLowerCase()).join(' or ')}` : ''}`));
      sel.append(new Option('Which guild?', ''));
      for (const g of G.all.filter(g => g.kinds.some(k => (slots as string[]).includes(k))).sort((a, b) => a.name.localeCompare(b.name))) sel.append(new Option(g.name, g.id));
      sel.append(new Option('A new guild…', '+'));
      sel.onchange = () => {
        if (sel.value && sel.value !== '+') { G.place(title, sel.value, 'player'); this.render(); return; }
        if (sel.value !== '+') return;
        const name = el('input'), kind = el('select'); name.placeholder = 'Its name';
        for (const s of slots) kind.append(new Option(KIND_LABEL[s], s));
        name.onkeydown = e => { if (e.key === 'Enter' && name.value.trim()) { G.place(title, name.value, 'player', kind.value as Slot); this.render(); } };
        sel.replaceWith(kind, name); name.focus();
      };
      r.append(sel); D.append(r);
    }
  }
}
