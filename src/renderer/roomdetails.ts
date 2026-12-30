// The room panel (panels.ts), opened by its button or from a room's right-click menu on the map. Left open, it goes with
// Scar: whenever he enters another room it shows that one, on the same tab. At its top the room's name in the game and
// the domain and area it's in, to change there; beneath, the tabs: Flags (its exits, to change or delete, and what the
// room is, a checkbox each), How it stands (roomfacts.ts too), Game text (every command and reply here, in order), Info.

import type { TranscriptEntry } from '../shared/types';
import { Mapper, Room, roomTitle, normalizeDir, isStdDir } from './mapper';
import type { Places, PlaceInfo } from './places';
import { herbLabel, herbsOnlyPossible } from './herbs';
import { CONDITIONS, whenText, tidy, type CommandInfo, type Condition } from './roomcommands';
import { TRADES, isSale, placeDef, textOf, known, said, type FactId, type FlagId, type PlaceId, type SaleId, type TextId } from './roomfacts';

export interface RoomDetailsDeps {
  mapper: () => Mapper;
  places: () => Places;
  /** Something about a room was changed here: the map and what goes by it follow. */
  changed(): void;
  transcript(roomId: string): TranscriptEntry[];
  /** Whether the panel is open; opening it. */
  isOpen(): boolean;
  setOpen(): void;
  /** Show another room (an exit's destination) on the map and in the panel. */
  showRoom(roomId: string): void;
  /** The domain a room is in, and the ones it could be; no options where it can't be changed (aboard a ship). */
  domain(r: Room): { value: string; options: string[] };
  setDomain(r: Room, domain: string): void;
  /** One of the selling flags was ticked by hand: how it's listed is found out. */
  ticked(r: Room, id: SaleId): void;
  /** The overlay with a selling flag's listing command. */
  listing(r: Room, id: SaleId): void;
  /** The commands that work in a room (roomcommands.ts). */
  commands(r: Room): CommandInfo[];
  /** Why a command can't be sent now ('' when it can: Scar is there, connected, not fighting); sending it, as typed. */
  cantSend(r: Room): string;
  /** Whether a command's condition holds now: undefined where it can't be told (Scar isn't there). */
  holds(r: Room, c: CommandInfo): boolean | undefined;
  send(cmd: string): void;
  /** Delete an exit (and the way straight back), saying so. */
  deleteExit(r: Room, exit: string): void;
  /** Whether "meditate" works there, as far as ScottMud knows. */
  meditates(r: Room): boolean;
}

type TabId = 'flags' | 'commands' | 'stands' | 'text' | 'info';

/** The Flags tab: its groups, in order down the four columns ('meditate' and the herbs that grow here aren't places: roomfacts.ts). */
const FLAGS: [string, (PlaceId | 'meditate' | 'herbSpot')[]][] = [
  ['Trading', TRADES],
  ['Hospitality', ['food', 'drink', 'healer']],
  ['Finance', ['bank', 'deposit']],
  ['Smith', ['weaponSmith', 'armourSmith']],
  ['Adventuring', ['trainer', 'meditate', 'library']],
  ['Travel', ['ship', 'portal']],
  ['Contents', ['herbSpot']],
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Where something known about a room is from, in a line. */
function whyText(i: PlaceInfo): string {
  const day = i.at ? new Date(i.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
  if (i.by === 'player') return `${i.on ? 'Set by you' : 'You said it isn\'t'}${day ? `, ${day}` : ''}.`;
  const src = { claude: 'Noted by Claude', game: 'Seen in the game', before: 'Noted earlier', seen: 'Seen in the game', read: 'From its description or write-up', name: 'Guessed from its name' }[i.by];
  return `${src}${day ? `, ${day}` : ''}${i.why ? `: “${i.why}”` : '.'}`;
}

/**
 * What ticking or unticking a flag puts on record. Back to what ScottMud finds itself, the player's word is taken off
 * again. A shop goes by what it trades in: ticking one of its trades makes the room somewhere to sell (herbs alone
 * don't: a herbalist buys nothing else), and unticking the last one makes it no shop.
 */
export function tickFacts(P: Places, r: Room, id: PlaceId, on: boolean): Partial<Record<FactId, boolean | null>> {
  const finds = (x: PlaceId) => !!P.signs(r)[x];
  const out: Partial<Record<FactId, boolean | null>> = { [id]: r.facts?.[id]?.by === 'player' && finds(id) === on ? null : on };
  if (!TRADES.includes(id)) return out;
  if (on && id !== 'herbs') { if (!P.is(r, 'shop')) out.shop = finds('shop') ? null : true; }
  else if (on) { if (said(r, 'shop') === false) out.shop = null; }
  else if (!TRADES.some(t => t !== id && P.is(r, t))) out.shop = false;
  return out;
}

/** A room's exits: compass ways first, then the rest, each by name. */
const exitNames = (r: Room) => Object.keys(r.exits).sort((a, b) => Number(!isStdDir(normalizeDir(a))) - Number(!isStdDir(normalizeDir(b))) || a.localeCompare(b));
/** What's special about an exit, a line each. */
function exitNotes(r: Room, name: string): string[] {
  const out: string[] = [], tr = r.transit?.[name];
  if (r.hidden?.includes(name)) out.push('Hidden: the game doesn\'t list it');
  if (r.portals?.includes(name)) out.push('A portal');
  if (r.doors?.includes(name)) out.push('A door');
  if (tr) out.push(tr.dests.length > 1 ? `Calls at ${tr.dests.length} places` : 'Boards or leaves a ship');
  if (r.prereq?.[name]) out.push(`First: ${r.prereq[name].join(', ')}`);
  if (r.fallback?.[name]) out.push(`If refused: ${r.fallback[name].join(', ')}`);
  if (r.blocked?.[name]) out.push(`Refused: ${r.blocked[name]}`);
  return out;
}
const fmt = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? iso : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };

export class RoomDetails {
  private at: string | null = null; // (the room Scar was in when last drawn: another now, and the panel follows him)
  private timer: number | undefined;
  private drawn = '';
  private roomId: string | null = null;
  private tab: TabId = 'flags';
  private hideMinor = false;

  constructor(private d: RoomDetailsDeps) {}

  get isOpen() { return this.d.isOpen(); }

  open(roomId: string, tab: TabId = 'flags') {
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
      if (this.typing()) return; // (never from under his typing: drawn again once he's done, see field())
      const cur = this.d.mapper().current?.id ?? null;
      if (cur && (cur !== this.at || !this.roomId)) { this.at = cur; this.roomId = cur; }
      this.render();
    }, 120);
  }

  /** Whether something is being typed or picked in the panel. */
  private typing(): boolean { const a = document.activeElement; return !!a && /^(?:INPUT|SELECT)$/.test(a.tagName) && (a as HTMLInputElement).type !== 'checkbox' && !!a.closest('#room-details'); }

  private render() {
    const r = this.roomId ? this.d.mapper().data.rooms[this.roomId] : undefined;
    const head = document.getElementById('room-details-head')!;
    if (!r) {
      this.roomId = null; this.drawn = ''; // (deleted, or not known yet: his own room next)
      head.replaceChildren();
      document.getElementById('room-details-tabs')!.replaceChildren();
      document.getElementById('room-details-body')!.replaceChildren(el('p', 'muted', 'No room to show yet.'));
      return;
    }
    head.replaceChildren(...this.head(r));
    const tabs = this.tabs(r);
    if (!tabs.some(t => t.id === this.tab)) this.tab = 'flags';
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
    const text = this.d.transcript(r.id);
    return [
      { id: 'flags', label: 'Flags', draw: () => this.flags(r) },
      { id: 'commands', label: 'Commands', count: this.d.commands(r).length, draw: () => this.commands(r) },
      { id: 'stands', label: 'How it stands', draw: () => this.stands(r) },
      { id: 'text', label: 'Game text', count: text.length, draw: () => this.gameText(text) },
      { id: 'info', label: 'Info', draw: () => this.info(r) },
    ];
  }

  // ---- the top: its name in the game, and where it belongs

  private head(r: Room): HTMLElement[] {
    const m = this.d.mapper(), at = this.d.domain(r);
    const where = (label: string, s: HTMLSelectElement, tip: string) => { const l = el('label', 'rd-where', label); l.title = tip; l.append(s); return l; };
    const dom = this.pick((at.options.length ? at.options : [at.value]).map(x => [x, x]), at.value, v => { this.d.setDomain(r, v); this.done(); });
    dom.disabled = !at.options.length;
    // (a building's room is in the area its door is in, unless it's put in one of its own)
    const areas = m.areasIn(r.zone ?? '').slice().sort((a, b) => a.name.localeCompare(b.name)), door = r.areaId ? undefined : m.areaOf(r);
    const area = this.pick([['', door ? `${door.name} (by its door)` : 'None yet'], ['-', 'None, on purpose'], ...areas.map(a => [a.id, a.name] as [string, string]), ...(r.areaByPlayer ? [['*', 'Leave it to Claude'] as [string, string]] : [])],
      r.areaId ?? (r.noArea ? '-' : ''), v => {
        if (v === '*') m.areaToClaude(r.id); else if (v === '-') m.leaveOutOfAreas([r.id]);
        else { m.assignArea([r.id], v || null); if (!v) m.areaToClaude(r.id); }
        this.done();
      });
    return [el('div', 'rd-name', roomTitle(r)),
      where('Domain', dom, at.options.length ? 'The whole map this room is on goes with it: rooms on one map are all in one domain.' : 'A ship is in no domain.'),
      where('Area', area, r.areaByPlayer ? 'You placed it: Claude leaves it where it is.' : 'Claude may move it.')];
  }

  /** Where an exit goes: the room, to click through to (on the tab he's on), or that nobody has been. */
  private leadsTo(r: Room, name: string): HTMLElement {
    const id = r.exits[name], to = id ? this.d.mapper().data.rooms[id] : undefined;
    if (!to) return el('span', 'muted', 'not explored');
    const a = el('a', 'room-link', roomTitle(to)); a.href = '#'; a.title = roomTitle(to);
    a.onclick = e => { e.preventDefault(); this.d.showRoom(to.id); this.open(to.id, this.tab); };
    return a;
  }
  /** The ways out, a row each: where it goes, and to change or delete it. What's special about one is in its editor and tooltip. */
  private exitList(r: Room): HTMLElement {
    const g = el('section', 'rd-group'), t = el('table', 'rd-table'), head = el('tr'), names = exitNames(r);
    for (const h of ['Exit', 'Leads to', '']) head.append(el('th', undefined, h));
    t.append(head);
    const icon = (path: string, tip: string, act: () => void, cls = '') => {
      const b = el('button', `rd-icon ${cls}`.trim()); b.type = 'button'; b.title = tip; b.setAttribute('aria-label', tip); b.onclick = act;
      b.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      return b;
    };
    for (const name of names) {
      const tr = el('tr'), dest = el('td'), acts = el('td', 'rd-acts'), key = `${r.id}|${name}`, open = this.exitOpen === key, way = el('td', 'mono', name);
      way.title = exitNotes(r, name).join('\n');
      dest.append(this.leadsTo(r, name));
      acts.append(
        icon('M2.5 13.5l.8-3.1 7.6-7.6a1.4 1.4 0 0 1 2 0l.3.3a1.4 1.4 0 0 1 0 2l-7.6 7.6zM9.7 4l2.3 2.3', open ? 'Done' : `Edit "${name}"`, () => { this.exitOpen = open ? null : key; this.render(); }, open ? 'on' : ''),
        icon('M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.6 9h6.8l.6-9M6.7 7v4M9.3 7v4', `Delete "${name}"${r.exits[name] ? ' and the way straight back' : ''} (Undo on the map brings it back)`, () => { if (open) this.exitOpen = null; this.d.deleteExit(r, name); this.render(); }, 'del'));
      tr.append(way, dest, acts); t.append(tr);
      if (open) { const row = el('tr'), cell = el('td'); cell.colSpan = 3; cell.append(this.exitEditor(r, name)); row.append(cell); t.append(row); }
    }
    g.append(el('h4', undefined, 'Exits'), names.length ? t : el('div', 'muted', 'None known.'));
    return g;
  }

  private exitOpen: string | null = null;

  /** What ScottMud goes by when it uses an exit. (A door, a ship: the game tells those itself.) */
  private exitEditor(r: Room, name: string): HTMLElement {
    const m = this.d.mapper(), box = el('div', 'rd-edit');
    const list = (s: string) => s.split(';').map(x => x.trim()).filter(Boolean);
    box.append(
      this.row('Do first', this.field((r.prereq?.[name] ?? []).join('; '), 'e.g. pull lever; open gate', v => m.setPrereq(r.id, name, list(v), false)), 'Sent before every move this way. Separate commands with ;'),
      this.row('If refused', this.field((r.fallback?.[name] ?? []).join('; '), 'e.g. knock', v => m.setFallback(r.id, name, list(v))), 'Sent when the game turns him back.'));
    const check = (label: string, mark: 'hidden' | 'portals', help: string) => {
      const c = el('input'); c.type = 'checkbox'; c.checked = !!r[mark]?.includes(name);
      c.onchange = () => { m.setExitMark(r.id, name, mark, c.checked); this.done(); };
      box.append(this.row(label, c, help));
    };
    check('Hidden', 'hidden', 'The game doesn\'t list it.');
    if (!isStdDir(normalizeDir(name))) check('Portal', 'portals', 'Takes him there by magic: no line is drawn on the map.');
    const no = r.blocked?.[name];
    if (no) { const b = el('button', 'small', 'Forget it'); b.type = 'button'; b.onclick = () => { m.unblock(r.id, name); this.done(); }; box.append(this.row('Refused', b, `“${no}” Routes avoid it until then.`)); }
    return box;
  }

  // ---- Flags: what the room is and how it stands

  /** Something was changed: the map and the panel follow. */
  private done() { this.d.changed(); this.render(); }
  private put(r: Room, id: FactId, v: boolean | string | null) { this.d.mapper().setFact(r.id, id, v); this.done(); }

  /** A line of the panel: what it is, the control, and a word on it. */
  private row(label: string, control: HTMLElement, help?: string, extra?: HTMLElement | null): HTMLElement {
    const x = el('div', 'rd-row'), side = el('div', 'rd-row-main');
    side.append(control); if (extra) side.append(extra);
    if (help) side.append(el('div', 'rd-why', help));
    x.append(el('div', 'rd-row-label', label), side);
    return x;
  }
  /** A text box that saves on Enter or when left, and puts back what was there on Escape. */
  private field(value: string, hint: string, save: (v: string) => void): HTMLInputElement {
    const i = el('input'); i.type = 'text'; i.value = value; i.placeholder = hint; i.spellcheck = false;
    let kept = value;
    const end = () => { const v = i.value.trim(); if (v !== kept) { kept = v; save(v); this.d.changed(); } window.setTimeout(() => this.refresh(), 0); };
    i.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { end(); i.blur(); } if (e.key === 'Escape') { i.value = kept; i.blur(); } };
    i.onblur = end;
    return i;
  }
  private pick(options: [string, string][], value: string, chosen: (v: string) => void): HTMLSelectElement {
    const s = el('select');
    for (const [v, label] of options) { const o = el('option', undefined, label); o.value = v; s.append(o); }
    s.value = value;
    s.onchange = () => { s.blur(); chosen(s.value); };
    s.onblur = () => window.setTimeout(() => this.refresh(), 0);
    return s;
  }
  /** Takes back what the player said, so ScottMud goes by what it learnt itself again. */
  private reset(r: Room, id: FactId): HTMLElement | null {
    if (r.facts?.[id]?.by !== 'player') return null;
    const b = el('button', 'small', 'Reset'); b.type = 'button'; b.title = 'Take back what you set here: ScottMud goes by what it finds itself again';
    b.onclick = () => this.put(r, id, null);
    return b;
  }

  /** Its exits, then a checkbox for each thing a room can be. Ticked as ScottMud finds it, until the player says otherwise. */
  private flags(r: Room): HTMLElement {
    const P = this.d.places(), box = el('div', 'rd-ticks');
    for (const [name, ids] of FLAGS) { const g = el('section', 'rd-group'); g.append(el('h4', undefined, name), ...ids.map(id => this.tick(P, r, id))); box.append(g); }
    const all = el('div'); all.append(this.exitList(r), box);
    return all;
  }
  private tick(P: Places, r: Room, id: PlaceId | 'meditate' | 'herbSpot'): HTMLElement {
    const line = el('label', 'rd-tick'), c = el('input'); c.type = 'checkbox';
    let label: string, tip: string, name: HTMLElement | undefined;
    if (id === 'herbSpot') {
      label = 'Has Herbs'; c.checked = r.herbs?.spot === 'spot'; c.indeterminate = c.checked && herbsOnlyPossible(r);
      tip = `Herbs grow here: the herb run comes by.\n${c.indeterminate ? 'Possibly: none found here yet.' : r.herbs?.by === 'player' ? 'Set by you.' : r.herbs ? 'From searching here.' : 'Not searched yet.'}`;
      c.onchange = () => { this.d.mapper().setHerbSpot(r.id, c.checked ? 'spot' : 'none'); this.done(); };
    } else if (id === 'meditate') {
      label = 'Meditation'; c.checked = this.d.meditates(r);
      const f = r.facts?.meditate;
      tip = `"meditate" works here, so herbs that raise a stat can be tested.${f ? `\n${whyText({ on: f.v !== false, by: f.by, why: f.why, at: f.at })}` : c.checked ? '\nGuessed from its name.' : ''}`;
      c.onchange = () => this.put(r, 'meditate', c.checked);
    } else {
      const info = P.info(r, id); label = placeDef(id).label; c.checked = info.on;
      tip = `${placeDef(id).use}${info.on || r.facts?.[id] ? `\n${whyText(info)}` : ''}`;
      c.onchange = () => { this.d.mapper().setFacts(r.id, tickFacts(P, r, id, c.checked)); if (c.checked && isSale(id)) this.d.ticked(r, id); this.done(); };
      if (info.on && isSale(id)) { // (something it sells: its name opens how that's listed)
        const a = el('a', 'room-link', label); a.href = '#'; a.title = 'The command that lists it: see or change it';
        a.onclick = e => { e.preventDefault(); e.stopPropagation(); this.d.listing(r, id); };
        name = a;
      }
    }
    line.title = tip;
    line.append(name ?? el('span', undefined, label), c);
    return line;
  }

  // ---- Commands: what can be typed here that works only here

  private cmdOpen: string | null = null;
  private icon(path: string, tip: string, act: () => void, cls = ''): HTMLButtonElement {
    const b = el('button', `rd-icon ${cls}`.trim()); b.type = 'button'; b.title = tip; b.setAttribute('aria-label', tip); b.onclick = act;
    b.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    return b;
  }
  /** A row a command: what it's for or depends on, and to send, change or remove it; at the foot, one more by hand. */
  private commands(r: Room): HTMLElement {
    const m = this.d.mapper(), box = el('div'), g = el('section', 'rd-group'), t = el('table', 'rd-table'), head = el('tr'), list = this.d.commands(r), no = this.d.cantSend(r);
    for (const h of ['Command', 'What it does, and when', '']) head.append(el('th', undefined, h));
    t.append(head);
    for (const c of list) {
      const tr = el('tr'), name = el('td', 'mono', c.cmd), what = el('td'), acts = el('td', 'rd-acts'), key = `${r.id}|${c.cmd}`, open = this.cmdOpen === key;
      const said = [c.lists?.length ? `Lists ${c.lists.map(k => (placeDef(k).name ?? placeDef(k).label).replace(/^(?:trades in|Sells) /i, '').toLowerCase()).join(' and ')}` : '', whenText(c), c.note ?? ''].filter(Boolean);
      what.append(el('div', undefined, said.join('. ') || (c.worked ? 'Works here' : 'Not tried yet')));
      if (c.when || c.unsettled) {
        const now = c.when ? this.d.holds(r, c) : undefined, first = what.firstElementChild!;
        first.classList.add('rd-needs');
        if (now !== undefined) first.append(el('span', `rd-now ${now ? 'yes' : 'no'}`, now ? 'works now' : 'not now'));
      }
      const proof = [c.worked ? `worked ${c.worked}×` : '', c.failed ? `not known ${c.failed}×` : '', c.forms ? `as ${c.forms.slice(0, 4).join(', ')}${c.forms.length > 4 ? '…' : ''}` : ''].filter(Boolean).join(', ');
      if (proof) what.append(el('div', 'rd-why', `${proof[0].toUpperCase()}${proof.slice(1)}.`));
      name.title = c.last ? `Last reply${c.last.at ? `, ${fmt(c.last.at)}` : ''}:\n${c.last.reply.trim().split('\n').slice(0, 12).join('\n')}` : '';
      const whole = !c.cmd.endsWith('…'), listing = c.lists?.[0];
      if (whole) { const b = this.icon('M4.5 3l8 5-8 5z', no || `Send "${c.cmd}"`, () => this.d.send(c.cmd), 'go'); b.disabled = !!no; acts.append(b); }
      acts.append(
        this.icon('M2.5 13.5l.8-3.1 7.6-7.6a1.4 1.4 0 0 1 2 0l.3.3a1.4 1.4 0 0 1 0 2l-7.6 7.6zM9.7 4l2.3 2.3', listing ? 'The listing command: see or change it' : open ? 'Done' : `What "${c.cmd}" depends on`, () => { if (listing) { this.d.listing(r, listing); return; } this.cmdOpen = open ? null : key; this.render(); }, open ? 'on' : ''));
      if (c.source !== 'listing' && c.source !== 'exit') acts.append(this.icon('M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.6 9h6.8l.6-9M6.7 7v4M9.3 7v4', `Not a command of this room: take "${c.cmd}" off (Undo on the map brings it back)`, () => {
        const kept = r.commands?.find(k => k.cmd === c.cmd);
        m.setCommand(r.id, c.cmd, c.worked || c.failed || !kept ? { off: true } : null); this.cmdOpen = null; this.done();
      }, 'del'));
      tr.append(name, what, acts); t.append(tr);
      if (open) {
        const row = el('tr'), cell = el('td'), edit = el('div', 'rd-edit'); cell.colSpan = 3;
        edit.append(
          this.row('Works', this.pick(CONDITIONS as [string, string][], c.when?.on ?? '', v => {
            const exits = exitNames(r), who = this.d.mapper().current?.id === r.id ? '' : '';
            const next: Condition | null = v === 'present' ? { on: 'present', what: c.when?.on === 'present' ? c.when.what : who } : v === 'refused' ? { on: 'refused', exit: c.when?.on === 'refused' ? c.when.exit : exits[0] ?? '' } : v ? { on: v as 'ship' | 'night' | 'day' } : null;
            m.setCommand(r.id, c.cmd, { when: next }); this.done();
          }), c.unsettled ? 'It has worked here and been unknown here. Say what decides, and ScottMud checks it without asking the game.' : 'Each of these ScottMud can check from what the game says anyway: nothing is sent to find out.'),
          ...(c.when?.on === 'present' ? [this.row('Who or what', this.field(c.when.what, 'e.g. weather-beaten rugged male human', v => m.setCommand(r.id, c.cmd, { when: { on: 'present', what: v } })), 'As the room lists it: part of the name is enough.')] : []),
          ...(c.when?.on === 'refused' ? [this.row('Exit', this.pick(exitNames(r).map(x => [x, x]), c.when.exit, v => { m.setCommand(r.id, c.cmd, { when: { on: 'refused', exit: v } }); this.done(); }))] : []),
          this.row('Note', this.field(c.note ?? '', 'e.g. opens the gate', v => m.setCommand(r.id, c.cmd, { note: v || null })), 'What it does.'));
        cell.append(edit); row.append(cell); t.append(row);
      }
    }
    g.append(el('h4', undefined, 'Commands that work here'), list.length ? t : el('div', 'muted', 'None known yet: they\'re noted as they work here.'));
    const add = this.field('', 'Add a command, e.g. start here', v => { if (tidy(v)) m.setCommand(r.id, v, { off: false }); });
    add.classList.add('rd-add');
    g.append(add);
    box.append(g, el('p', 'rd-why', 'Commands every player has everywhere (look, get, say) and ways to walk aren\'t listed. What a room sells is listed by its listing command: change it from the pencil, or from the flag\'s name on Flags.'));
    return box;
  }

  private stands(r: Room): HTMLElement {
    const m = this.d.mapper(), box = el('div', 'rd-flags');
    const from = (id: FlagId | TextId) => { const f = r.facts?.[id]; return f ? whyText({ on: f.v !== false, by: f.by, why: f.why, at: f.at }) : ''; };
    const danger = el('input'); danger.type = 'checkbox'; danger.checked = !!known(r, 'dangerous');
    danger.onchange = () => { m.setDangerous([r.id], danger.checked); this.done(); };
    box.append(this.row('Dangerous', danger, 'Claude never goes in, and its routes go around.'));
    const three = (label: string, id: FlagId, words: [string, string, string], help: string) => {
      const k = known(r, id);
      box.append(this.row(label, this.pick([['', words[0]], ['1', words[1]], ['0', words[2]]], k === undefined ? '' : k ? '1' : '0', v => this.put(r, id, v === '' ? null : v === '1')), [help, from(id)].filter(Boolean).join(' '), this.reset(r, id)));
    };
    three('Light', 'dark', ['Not known', 'Dark', 'Lit'], 'His lamp is lit in dark rooms and put out in lit ones.');
    three('Meditating', 'meditate', ['Not known', 'Works here', 'Doesn\'t work'], 'Herbs that raise a stat can be tested where it works.');
    const words = (label: string, id: TextId, hint: string, help: string) => box.append(this.row(label, this.field(textOf(r, id) ?? '', hint, v => { m.setFact(r.id, id, v || null); }), [help, from(id)].filter(Boolean).join(' ')));
    words('Of interest', 'interest', 'Why this room is worth remembering', 'Shown as a dot on the map.');
    words('Names herbs', 'herbNamer', 'e.g. human, herbalist', 'Who here names a herb shown to them.');
    const h = r.herbs, found = Object.entries(h?.found ?? {}).sort((a, b) => b[1].n - a[1].n).map(([n, f]) => `${herbLabel(n)} ×${f.n}`);
    box.append(this.row('Herbs grow', this.pick([['', 'Not searched'], ['spot', herbsOnlyPossible(r) ? 'Possibly: none found yet' : 'Yes, a herb spot'], ['none', 'No']], h?.spot ?? '', v => { m.setHerbSpot(r.id, (v || null) as 'spot' | 'none' | null); this.done(); }),
      [h?.by === 'player' ? 'Set by you.' : h ? 'From searching here.' : '', found.length ? `Found: ${found.join(', ')}.` : ''].filter(Boolean).join(' ')));

    if (r.lock) {
      const n = m.lockMates(r.id).length - 1, b = el('button', 'small', 'Unlock'); b.type = 'button'; b.onclick = () => { m.unlockRooms([r.id]); this.done(); };
      box.append(this.row('Layout', b, `Locked with ${n} other room${n === 1 ? '' : 's'}: Arrange keeps how they're laid out. Unlocking frees them all.`));
    }
    if (r.skillGates?.length) {
      box.append(el('h4', undefined, 'Needs more skill'));
      r.skillGates.forEach((g, i) => {
        const line = el('div', 'rd-fact'), main = el('div', 'rd-fact-main'), b = el('button', 'small', 'Remove'); b.type = 'button'; b.onclick = () => { m.removeSkillGate(r.id, i); this.done(); };
        main.append(el('div', 'rd-fact-name', `${g.skill}${g.cmd ? ` (${g.cmd})` : ''}`), el('div', 'rd-why', `“${g.text}”`)); line.append(main, b); box.append(line);
      });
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
