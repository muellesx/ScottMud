// "Room details": everything known about one room, in a panel on the game picture (panels.ts), opened
// by its button or from a room's right-click menu on the map. Left open, it goes with Scar: whenever he enters another
// room it shows that one, on the same tab. Overview has what matters at a glance: status and
// flag, quest tie-ins, Claude's write-up laid out by its sections and bullets (quest mentions
// highlighted), the items/features and people found, and the game's description. The other tabs:
// Exits, Books, Quests (full detail), Game text (every command and reply in the room, in order)
// and Info. Tabs with nothing in them are left out.

import type { TranscriptEntry } from '../shared/types';
import { Mapper, Room, Finding, roomTitle, exploreStatus, normalizeDir, isStdDir } from './mapper';
import { statusLine } from './mapview';
import type { QuestBook } from './quests';
import type { Library } from './library';

export interface RoomDetailsDeps {
  mapper: () => Mapper;
  quests: () => QuestBook;
  library: () => Library;
  transcript(roomId: string): TranscriptEntry[];
  /** Open a book in the Library tab. */
  revealBook(bookId: string): void;
  /** Whether the panel is open; opening it. */
  isOpen(): boolean;
  setOpen(): void;
  /** Show another room (an exit's destination) on the map and in the panel. */
  showRoom(roomId: string): void;
  connections?(ref: string): HTMLElement | null;
  connectionCount?(ref: string): number;
}

type TabId = 'overview' | 'exits' | 'links' | 'books' | 'quests' | 'text' | 'info';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const KIND_LABEL: Record<Finding['kind'], string> = { feature: 'Features', item: 'Items', hidden_exit: 'Hidden exits', note: 'Notes', npc: 'People' };
const fmt = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? iso : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };

export class RoomDetails {
  private at: string | null = null; // (the room Scar was in when last drawn: another now, and the panel follows him)
  private timer: number | undefined;
  private drawn = '';
  private roomId: string | null = null;
  private tab: TabId = 'overview';
  private hideMinor = false;

  constructor(private d: RoomDetailsDeps) {}

  get isOpen() { return this.d.isOpen(); }

  open(roomId: string, tab: TabId = 'overview') {
    this.roomId = roomId;
    this.tab = tab;
    this.at = this.d.mapper().current?.id ?? null; // (the room asked for stays until he next moves)
    this.d.setOpen();
    this.render();
  }

  /** Redraw if open (the map or the room changed, or Scar moved): once, a moment later, so walking never waits on it. */
  refresh() {
    if (!this.isOpen || this.timer !== undefined) return;
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      if (!this.isOpen) return;
      const cur = this.d.mapper().current?.id ?? null;
      if (cur && (cur !== this.at || !this.roomId)) { this.at = cur; this.roomId = cur; }
      this.render();
    }, 120);
  }

  private render() {
    const r = this.roomId ? this.d.mapper().data.rooms[this.roomId] : undefined;
    const title = document.getElementById('room-details-title')!;
    if (!r) {
      this.roomId = null; this.drawn = ''; // (deleted, or not known yet: his own room next)
      title.textContent = 'Room';
      document.getElementById('room-details-tabs')!.replaceChildren();
      document.getElementById('room-details-body')!.replaceChildren(el('p', 'muted', 'No room to show yet.'));
      return;
    }
    title.textContent = roomTitle(r);
    const tabs = this.tabs(r);
    if (!tabs.some(t => t.id === this.tab)) this.tab = 'overview';
    const nav = document.getElementById('room-details-tabs')!;
    nav.replaceChildren(...tabs.map(t => {
      const b = el('button', t.id === this.tab ? 'active' : undefined, t.label);
      b.type = 'button';
      if (t.count) b.append(el('span', 'count', String(t.count)));
      b.onclick = () => { this.tab = t.id; this.render(); };
      return b;
    }));
    const body = document.getElementById('room-details-body')!;
    const was = body.scrollTop;
    body.replaceChildren(tabs.find(t => t.id === this.tab)!.draw());
    // (drawn again where it was read to; from the top for another room or tab)
    const key = `${r.id}|${this.tab}`;
    body.scrollTop = key === this.drawn ? was : 0;
    this.drawn = key;
  }

  private tabs(r: Room): { id: TabId; label: string; count?: number; draw: () => HTMLElement }[] {
    const books = this.d.library().forRoom(r.id);
    const qb = this.d.quests();
    const leads = qb.forRoom(r.id).reduce((n, x) => n + x.leads.length, 0);
    const orb = qb.zoneAtOrb(r.id);
    const text = this.d.transcript(r.id);
    const out: { id: TabId; label: string; count?: number; draw: () => HTMLElement }[] = [
      { id: 'overview', label: 'Overview', draw: () => this.overview(r) },
      { id: 'exits', label: 'Exits', count: Object.keys(r.exits).length, draw: () => this.exits(r) },
    ];
    const nc = this.d.connectionCount?.(`room:${r.id}`) ?? 0;
    if (nc || this.d.connections?.(`room:${r.id}`)) out.push({ id: 'links', label: 'Connections', count: nc, draw: () => this.d.connections?.(`room:${r.id}`) ?? el('p', 'muted', 'Nothing linked yet.') });
    if (books.length) out.push({ id: 'books', label: 'Books', count: books.length, draw: () => this.books(books) });
    if (leads || orb) out.push({ id: 'quests', label: 'Quests', count: leads + (orb ? 1 : 0), draw: () => this.quests(r) });
    out.push({ id: 'text', label: 'Game text', count: text.length, draw: () => this.gameText(text) });
    out.push({ id: 'info', label: 'Info', draw: () => this.info(r) });
    return out;
  }

  private overview(r: Room): HTMLElement {
    const box = el('div', 'rd-overview');
    const st = exploreStatus(r);
    const status = el('div', `rd-status st-${st}`);
    status.append(el('span', undefined, statusLine(r)));
    if (st !== 'none' && st !== 'partial') {
      const b = el('button', 'small', 'Clear status');
      b.title = 'Mark it as not described, so Describe does it again';
      b.onclick = () => { this.d.mapper().markExplored(r.id, null); };
      status.append(b);
    }
    box.append(status);
    if (r.interest) {
      const f = el('div', 'rd-interest');
      f.append(el('span', 'dot'), el('span', undefined, `Of interest: ${r.interest}`));
      const b = el('button', 'small', 'Remove flag');
      b.onclick = () => { this.d.mapper().setInterest(r.id, null); };
      f.append(b);
      box.append(f);
    }

    // Quest tie-ins first: leads recorded for this room, and the quest orb if it's here.
    const qb = this.d.quests();
    const orb = qb.zoneAtOrb(r.id);
    const rel = qb.forRoom(r.id);
    if (orb || rel.length) {
      const q = el('div', 'rd-quests');
      q.append(el('h4', undefined, 'Quest tie-ins'));
      if (orb) { const c = qb.counts(orb.id); q.append(el('div', 'rd-quest-line', `${orb.name} quest orb: ${c.total} quests, ${c.solved} solved.`)); }
      for (const { quest, leads } of rel) for (const l of leads) {
        const line = el('div', 'rd-quest-line');
        line.append(el('b', undefined, `${qb.label(quest)}`), el('span', 'muted', ` (${quest.status.replace('_', ' ')}) `), document.createTextNode(l.text));
        if (l.evidence) line.append(el('div', 'rd-quote', `“${l.evidence}”`));
        q.append(line);
      }
      box.append(q);
    }

    // Links to books, quests and open questions
    const cx = this.d.connections?.(`room:${r.id}`);
    if (cx) { box.append(el('h4', undefined, 'Connections')); box.append(cx); }

    // Claude's write-up, laid out by its own structure.
    if (r.summary) { box.append(el('h4', undefined, "Claude's write-up")); box.append(writeUp(r.summary)); }
    else box.append(el('p', 'muted', 'No write-up yet. Stand here and click the magnifying glass on the map to have Claude describe it.'));

    // What exploring turned up, as separate records.
    const things = (r.findings ?? []).filter(f => f.kind !== 'npc');
    const people = (r.findings ?? []).filter(f => f.kind === 'npc');
    if (things.length) { box.append(el('h4', undefined, `Items, features and hidden exits (${things.length})`)); box.append(this.findings(things)); }
    if (people.length) { box.append(el('h4', undefined, `People (${people.length})`)); box.append(this.findings(people)); }

    box.append(el('h4', undefined, 'The game\'s description'));
    if (r.short) box.append(el('div', 'rd-short', r.short));
    box.append(el('p', 'rd-desc', r.desc || r.name));
    if (r.notes) box.append(el('h4', undefined, 'Notes'), el('div', 'rd-summary', r.notes));
    return box;
  }

  private exits(r: Room): HTMLElement {
    const rooms = this.d.mapper().data.rooms;
    const t = el('table', 'rd-table');
    const head = el('tr');
    for (const h of ['Exit', 'Leads to', '']) head.append(el('th', undefined, h));
    t.append(head);
    const names = Object.keys(r.exits).sort((a, b) => Number(!isStdDir(normalizeDir(a))) - Number(!isStdDir(normalizeDir(b))) || a.localeCompare(b));
    for (const name of names) {
      const tr = el('tr');
      tr.append(el('td', 'mono', name));
      const to = r.exits[name];
      const dest = el('td');
      if (to && rooms[to]) { const a = el('a', 'room-link', roomTitle(rooms[to])); a.href = '#'; a.onclick = e => { e.preventDefault(); this.d.showRoom(to); this.open(to, 'exits'); }; dest.append(a); }
      else dest.append(el('span', 'muted', 'not explored'));
      tr.append(dest);
      const notes: string[] = [];
      if (r.hidden?.includes(name)) notes.push('hidden (not listed by the game)');
      if (r.blocked?.[name]) notes.push(`refused: ${r.blocked[name]}`);
      tr.append(el('td', 'muted', notes.join(' · ')));
      t.append(tr);
    }
    const box = el('div');
    box.append(t);
    if (r.probed?.length) box.append(el('p', 'muted', `Tested with nothing there: ${r.probed.join(', ')}`));
    return box;
  }

  private findings(list: Finding[]): HTMLElement {
    const box = el('div');
    const groups = new Map<string, Finding[]>();
    for (const f of list) groups.set(KIND_LABEL[f.kind] ?? f.kind, [...(groups.get(KIND_LABEL[f.kind] ?? f.kind) ?? []), f]);
    for (const [label, fs] of groups) {
      if (groups.size > 1) box.append(el('h4', undefined, label));
      for (const f of fs) {
        const card = el('div', 'rd-card');
        const head = el('div', 'rd-card-head');
        head.append(el('b', undefined, f.item));
        if (f.kind === 'hidden_exit' && f.exit) head.append(el('span', 'muted', ` · exit: ${f.exit}`));
        if (f.revealedBy) head.append(el('code', undefined, f.revealedBy));
        card.append(head, el('div', 'rd-card-text', f.description));
        box.append(card);
      }
    }
    return box;
  }

  private books(books: ReturnType<Library['forRoom']>): HTMLElement {
    const box = el('div');
    for (const b of books) {
      const card = el('div', 'rd-card');
      const head = el('div', 'rd-card-head');
      const a = el('a', 'room-link', b.title);
      a.href = '#';
      a.onclick = e => { e.preventDefault(); this.d.revealBook(b.id); };
      head.append(a, el('span', 'muted', ` · ${b.subject} · ${b.pages.length} page${b.pages.length === 1 ? '' : 's'}`));
      card.append(head);
      if (b.summary) card.append(el('div', 'rd-card-text', b.summary));
      box.append(card);
    }
    return box;
  }

  private quests(r: Room): HTMLElement {
    const qb = this.d.quests();
    const box = el('div');
    const orb = qb.zoneAtOrb(r.id);
    if (orb) {
      const c = qb.counts(orb.id);
      const card = el('div', 'rd-card');
      card.append(el('div', 'rd-card-head', `${orb.name} quest orb`), el('div', 'rd-card-text', `${c.total} quests, ${c.solved} solved.${orb.usage ? ` ${orb.usage}` : ''}`));
      box.append(card);
    }
    for (const { quest, leads } of qb.forRoom(r.id)) {
      const card = el('div', 'rd-card');
      card.append(el('div', 'rd-card-head', `${qb.label(quest)} (${quest.status.replace('_', ' ')})`));
      for (const l of leads) card.append(el('div', 'rd-card-text', `${l.kind}: ${l.text}`));
      box.append(card);
    }
    return box;
  }

  private gameText(entries: TranscriptEntry[]): HTMLElement {
    const box = el('div', 'rd-text');
    if (!entries.length) { box.append(el('p', 'muted', 'Nothing recorded in this room yet.')); return box; }
    const minor = entries.filter(e => e.minor).length;
    const bar = el('div', 'rd-text-bar muted');
    bar.append(document.createTextNode(`Every command sent here and the game's reply, oldest first. ${entries.length} in all.`));
    if (minor) {
      const lab = el('label', 'check');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = !this.hideMinor;
      cb.onchange = () => { this.hideMinor = !cb.checked; this.render(); };
      lab.append(cb, document.createTextNode(` show look, glance and "nothing" replies (${minor})`));
      bar.append(lab);
    }
    box.append(bar);
    let day = '';
    for (const e of [...entries].sort((a, b) => a.at.localeCompare(b.at))) {
      if (e.minor && this.hideMinor) continue;
      const d = e.at ? new Date(e.at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Unknown date';
      if (d !== day) { day = d; box.append(el('h4', undefined, d)); }
      const row = el('div', `rd-cmd${e.minor ? ' minor' : ''}`);
      const head = el('div', 'rd-cmd-head');
      const who = e.by === 'claude' ? 'Claude' : e.by === 'player' ? 'you' : '';
      head.append(el('code', undefined, `> ${e.cmd}`), el('span', 'muted', `${who ? `${who} · ` : ''}${e.at ? new Date(e.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : ''}`));
      row.append(head, el('pre', 'rd-pre', e.reply));
      box.append(row);
    }
    return box;
  }

  private info(r: Room): HTMLElement {
    const rows: [string, string][] = [
      ['Map id', r.id],
      ['Area', (() => { const m = this.d.mapper(); const a = m.areaOf(r); if (a) return a.name; const st = m.stretchOf(r.id); return st ? `— (on a stretch: ${m.stretchName(st)}, ${st.rooms.length} rooms)` : r.area ?? '— (/area <name> puts it in one)'; })()],
      ['Position', `x ${r.x}, y ${r.y}, level ${r.z}`],
      ['Visits', String(r.visits)],
    ];
    if (r.explored) rows.push(['Described', `${fmt(r.explored.at)} by ${r.explored.by === 'claude' ? 'Claude' : 'you'}`]);
    if (r.name !== r.desc && r.name.length <= 120) rows.push(['Game name', r.name]);
    return this.kv(rows);
  }

  private kv(rows: [string, string][]): HTMLElement {
    const t = el('table', 'rd-kv');
    for (const [k, v] of rows) { const tr = el('tr'); tr.append(el('th', undefined, k), el('td', undefined, v)); t.append(tr); }
    return t;
  }
}

/**
 * Claude's write-ups are plain text with a loose structure: an opening paragraph, "Heading:" lines,
 * and "- item: detail" bullets. Lay that out as headings and lists, with the lead-in of each bullet
 * in bold, and highlight anything that mentions a quest.
 */
export function writeUp(text: string): HTMLElement {
  const box = el('div', 'rd-writeup');
  let list: HTMLUListElement | null = null;
  const quest = /\bquests?\b/i;
  const inline = (parent: HTMLElement, t: string) => {
    const m = /^([^:.!?]{1,60}):\s+(.+)$/s.exec(t);
    if (m) { parent.append(el('b', undefined, `${m[1]}: `), document.createTextNode(m[2])); }
    else parent.append(document.createTextNode(t));
    if (quest.test(t)) parent.classList.add('rd-questy');
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) { list = null; continue; }
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    if (bullet) {
      if (!list) { list = el('ul'); box.append(list); }
      const li = el('li');
      inline(li, bullet[1]);
      list.append(li);
      continue;
    }
    list = null;
    const head = /^#*\s*([A-Z][A-Za-z '&/-]{1,40}):\s*$/.exec(line);
    if (head) { box.append(el('div', 'rd-sub', head[1])); continue; }
    const p = el('p');
    inline(p, line);
    box.append(p);
  }
  return box;
}
