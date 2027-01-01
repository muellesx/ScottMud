// The room panel (panels.ts), opened by its button or from a room's right-click menu on the map. Left open, it goes with
// Scar: whenever he enters another room it shows that one, on the same tab. At its top the room's name in the game and
// the domain and area it's in, its light and whether it's dangerous, to change there; beneath, the tabs: General (why it's
// of interest, its exits and commands, and what the room is, a checkbox each), Herbs (what has been found here, where
// herbs grow), Game text (every command and reply here, in order), Info.

import type { TranscriptEntry } from '../shared/types';
import { Mapper, Room, roomTitle, normalizeDir, isStdDir, abbreviate, STD_DIRS } from './mapper';
import type { Places, PlaceInfo } from './places';
import { herbsOnlyPossible } from './herbs';
import { resultChoices, resultText, type Has } from './commandresult';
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
  /** What a room is known to be, for what its commands do (commandresult.ts). */
  has(r: Room): Has;
  /** Who and what has been seen in a room, as it lists them: what a command can depend on. */
  met(r: Room): string[];
  /** The Codex's objects by name, those Scar holds now first: what a command can need him to hold. */
  objects(): string[];
  /** The overlay with a selling flag's listing command. */
  listing(r: Room, id: SaleId): void;
  /** The commands that work in a room (roomcommands.ts). */
  commands(r: Room): CommandInfo[];
  /** Whether a command's condition holds now: undefined where it can't be told (Scar isn't there). */
  holds(r: Room, c: CommandInfo): boolean | undefined;
  /** The herbs found in a room, each as the Herbs panel's card with how many times on it: to look at, not to use. */
  herbs(r: Room): HTMLElement[];
  /** Delete an exit (and the way straight back), saying so. */
  deleteExit(r: Room, exit: string): void;
  /** Whether "meditate" works there, as far as ScottMud knows. */
  meditates(r: Room): boolean;
}

type TabId = 'general' | 'herbs' | 'text' | 'info';

/** The General tab's flags: their groups, in order down the four columns ('meditate' and the herbs that grow here aren't places: roomfacts.ts). */
const FLAGS: [string, (PlaceId | 'meditate' | 'herbSpot')[]][] = [
  ['Trading', TRADES],
  ['Hospitality', ['food', 'drink', 'lodging', 'stage', 'healer']],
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
  private tab: TabId = 'general';
  private hideMinor = false;

  constructor(private d: RoomDetailsDeps) {}

  get isOpen() { return this.d.isOpen(); }

  open(roomId: string, tab: TabId = 'general') {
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
    const head = document.getElementById('room-details-head')!, name = document.getElementById('room-details-name')!;
    name.textContent = r ? roomTitle(r).replace(/\.$/, '') : 'Room'; name.title = r ? name.textContent : ''; // (the panel's own bar: the name in one line, all of it on hover)
    if (!r) {
      this.roomId = null; this.drawn = ''; // (deleted, or not known yet: his own room next)
      head.replaceChildren();
      document.getElementById('room-details-tabs')!.replaceChildren();
      document.getElementById('room-details-body')!.replaceChildren(el('p', 'muted', 'No room to show yet.'));
      return;
    }
    head.replaceChildren(...this.head(r));
    const tabs = this.tabs(r);
    if (!tabs.some(t => t.id === this.tab)) this.tab = 'general';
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
      { id: 'general', label: 'General', draw: () => this.general(r) },
      ...(r.herbs?.spot === 'spot' ? [{ id: 'herbs' as TabId, label: 'Herbs', draw: () => this.herbs(r) }] : []),
      { id: 'text', label: 'Game text', count: text.length, draw: () => this.gameText(text) },
      { id: 'info', label: 'Info', draw: () => this.info(r) },
    ];
  }

  // ---- the top: its name in the game, and where it belongs

  private head(r: Room): HTMLElement[] {
    const m = this.d.mapper(), at = this.d.domain(r);
    const where = (label: string, s: HTMLElement, tip: string) => { const l = el('label', 'rd-where'); l.title = tip; l.append(el('span', undefined, label), s); return l; };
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
    const dark = known(r, 'dark'), light = this.pick([['', 'Not known'], ['1', 'Dark'], ['0', 'Lit']], dark === undefined ? '' : dark ? '1' : '0', v => this.put(r, 'dark', v === '' ? null : v === '1'));
    const danger = el('input'); danger.type = 'checkbox'; danger.checked = !!known(r, 'dangerous');
    danger.onchange = () => { m.setDangerous([r.id], danger.checked); this.done(); };
    return [
      where('Domain', dom, at.options.length ? 'The whole map this room is on goes with it: rooms on one map are all in one domain.' : 'A ship is in no domain.'),
      where('Lighting', light, ['His lamp is lit in dark rooms and put out in lit ones.', this.from(r, 'dark')].filter(Boolean).join('\n')),
      where('Dangerous', danger, ['Claude never goes in, and its routes go around.', this.from(r, 'dangerous')].filter(Boolean).join('\n')),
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
    const g = el('section', 'rd-group'), t = el('table', 'rd-table rd-exits'), head = el('tr'), names = exitNames(r), m = this.d.mapper();
    for (const h of ['Command', 'Direction', 'Leads to', '']) head.append(el('th', undefined, h));
    t.append(head);
    const icon = (path: string, tip: string, act: () => void, cls = '') => {
      const b = el('button', `rd-icon ${cls}`.trim()); b.type = 'button'; b.title = tip; b.setAttribute('aria-label', tip); b.onclick = act;
      b.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      return b;
    };
    for (const name of names) {
      const tr = el('tr'), dest = el('td', 'rd-dest'), acts = el('td', 'rd-acts'), key = `${r.id}|${name}`, open = this.exitOpen === key, cmd = el('td', 'mono', abbreviate(name));
      const on = m.exitWay(r, name), way = el('td', on ? 'mono' : 'mono muted', on ? abbreviate(on) : '—');
      cmd.title = exitNotes(r, name).join('\n');
      way.title = on ? `Goes ${on} on the map${r.wayByPlayer?.includes(name) ? ' (you set it)' : m.autoWay(r, name) ? ' (a free direction given to it: its real one isn\'t known)' : ''}` : 'No direction on the map: set one with the pencil';
      dest.append(this.leadsTo(r, name));
      acts.append(
        icon('M2.5 13.5l.8-3.1 7.6-7.6a1.4 1.4 0 0 1 2 0l.3.3a1.4 1.4 0 0 1 0 2l-7.6 7.6zM9.7 4l2.3 2.3', open ? 'Done' : `Edit "${name}"`, () => { this.exitOpen = open ? null : key; this.render(); }, open ? 'on' : ''),
        icon('M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.6 9h6.8l.6-9M6.7 7v4M9.3 7v4', `Delete "${name}"${r.exits[name] ? ' and the way straight back' : ''} (Undo on the map brings it back)`, () => { if (open) this.exitOpen = null; this.d.deleteExit(r, name); this.render(); }, 'del'));
      tr.append(cmd, way, dest, acts); t.append(tr);
      if (open) { const row = el('tr'), cell = el('td'); cell.colSpan = 4; cell.append(this.exitEditor(r, name)); row.append(cell); t.append(row); }
    }
    g.append(names.length ? t : el('div', 'muted', 'No exits known.'));
    return g;
  }

  private exitOpen: string | null = null;

  /** What ScottMud goes by when it uses an exit. (A door, a ship: the game tells those itself.) */
  private exitEditor(r: Room, name: string): HTMLElement {
    const m = this.d.mapper(), box = el('div', 'rd-edit');
    const list = (s: string) => s.split(';').map(x => x.trim()).filter(Boolean);
    const mine = !!r.wayByPlayer?.includes(name), now = m.exitWay(r, name);
    const ways: [string, string][] = [['', mine || !now ? 'Automatic' : `Automatic (${abbreviate(now)})`], ...STD_DIRS.map((d): [string, string] => [d, abbreviate(d)])];
    box.append(
      this.row('Direction', this.pick(ways, mine ? r.implied?.[name] ?? '' : '', v => { m.setExitWay(r.id, name, v || null); this.done(); }), `Which way "${abbreviate(name)}" goes on the map. Typing that direction here sends "${abbreviate(name)}", unless another exit has it as its command.`),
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
  /** Its exits, the commands that work in it, then a checkbox for each thing a room can be. Ticked as ScottMud finds it, until the player says otherwise. */
  private general(r: Room): HTMLElement {
    const P = this.d.places(), box = el('div', 'rd-ticks');
    for (const [name, ids] of FLAGS) { const g = el('section', 'rd-group'); g.append(el('h4', undefined, name), ...ids.map(id => this.tick(P, r, id))); box.append(g); }
    const all = el('div'); all.append(this.interest(r), this.exitList(r), this.commands(r), box);
    return all;
  }
  private tick(P: Places, r: Room, id: PlaceId | 'meditate' | 'herbSpot'): HTMLElement {
    const line = el('label', 'rd-tick'), c = el('input'); c.type = 'checkbox';
    let label: string, tip: string, name: HTMLElement | undefined;
    if (id === 'herbSpot') {
      label = 'Has Herbs'; c.checked = r.herbs?.spot === 'spot'; c.indeterminate = c.checked && herbsOnlyPossible(r);
      if (!r.herbs) c.className = 'rd-unknown'; // (a question mark in the box: nobody has looked)
      tip = `Herbs grow here: the herb run comes by.\n${c.indeterminate ? 'Possibly: none found here yet.' : r.herbs?.by === 'player' ? 'Set by you.' : r.herbs ? 'From searching here.' : 'Not checked for herbs yet.'}`;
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
  /** The room whose + was clicked: a line to type the new command in. */
  private cmdAdding: string | null = null;
  /** A row a command: its words, what it does, what it depends on; to change or remove it; and one more by hand. None known: just the +. */
  private commands(r: Room): HTMLElement {
    const m = this.d.mapper(), g = el('section', 'rd-group'), t = el('table', 'rd-table rd-cmds'), list = this.d.commands(r), has = this.d.has(r), head = el('tr');
    for (const h of ['Command', 'Expected Result', 'Dependencies', '']) head.append(el('th', undefined, h));
    t.append(head);
    for (const c of list) {
      const tr = el('tr'), name = el('td', 'mono', c.cmd), what = el('td', 'rd-what'), dep = el('td', 'rd-dep'), acts = el('td', 'rd-acts'), key = `${r.id}|${c.cmd}`, open = this.cmdOpen === key;
      const reply = c.last?.reply.trim() ?? '', listing = c.lists?.[0];
      // (what it does, by what's on record about the room; where nothing says, what the game last answered)
      const does = c.result ? resultText(c.result, has, c.lists) : '';
      what.textContent = does || (reply.split('\n').find(l => l.trim())?.trim() ?? '');
      if (!does) what.classList.add('muted');
      const now = c.when && (c.when.on !== 'present' || c.when.what) ? this.d.holds(r, c) : undefined;
      dep.textContent = c.when?.on === 'present' && !c.when.what ? 'Not known yet' : c.when ? whenText({ when: c.when }) : c.unsettled ? 'Not known yet' : '';
      if (now !== undefined) dep.classList.add(now ? 'yes' : 'no');
      dep.title = [now === undefined ? '' : now ? 'It works now.' : 'It doesn\'t work now.', c.learnt || c.unsettled ? `It has worked ${c.worked}× here and not ${c.failed}×.` : ''].filter(Boolean).join(' ');
      name.title = c.forms ? `Typed as ${c.forms.join(', ')}` : c.worked ? `Worked ${c.worked}× here` : '';
      what.title = [does, reply ? `Last reply${c.last!.at ? `, ${fmt(c.last!.at)}` : ''}:\n${reply.split('\n').slice(0, 12).join('\n')}` : ''].filter(Boolean).join('\n\n');
      acts.append(
        this.icon('M2.5 13.5l.8-3.1 7.6-7.6a1.4 1.4 0 0 1 2 0l.3.3a1.4 1.4 0 0 1 0 2l-7.6 7.6zM9.7 4l2.3 2.3', open ? 'Done' : `Edit "${c.cmd}"`, () => { if (listing) { this.d.listing(r, listing); return; } this.cmdOpen = open ? null : key; this.render(); }, open ? 'on' : ''),
        this.icon('M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.6 9h6.8l.6-9M6.7 7v4M9.3 7v4', `Delete "${c.cmd}": ScottMud stops sending it here too (Undo on the map brings it back)`, () => {
          m.removeCommand(r.id, c.cmd, !!(c.worked || c.failed || listing || c.source === 'exit')); this.cmdOpen = null; this.done();
        }, 'del'));
      tr.append(name, what, dep, acts); t.append(tr);
      if (open) { const row = el('tr'), cell = el('td'); cell.colSpan = 4; cell.append(this.commandEditor(r, c)); row.append(cell); t.append(row); }
    }
    if (list.length) g.append(t);
    if (this.cmdAdding === r.id) {
      const add = this.field('', 'e.g. start here', v => { if (tidy(v)) { this.cmdAdding = null; this.cmdOpen = `${r.id}|${tidy(v)}`; m.setCommand(r.id, v, { off: false }); } });
      add.classList.add('rd-add'); g.append(add);
      window.setTimeout(() => { if (add.isConnected && !this.typing()) add.focus(); }, 0);
    }
    const plus = this.icon('M8 3v10M3 8h10', 'Add a command', () => { this.cmdAdding = this.cmdAdding === r.id ? null : r.id; this.render(); }, this.cmdAdding === r.id ? 'on' : ''), foot = el('div', 'rd-plus');
    foot.append(plus); g.append(foot);
    return g;
  }
  private commandEditor(r: Room, c: CommandInfo): HTMLElement {
    const m = this.d.mapper(), edit = el('div', 'rd-edit'), exits = exitNames(r), has = this.d.has(r), ways = resultChoices(r, has);
    const mine = r.commands?.find(k => k.cmd === c.cmd)?.result, at = mine ? ways.findIndex(x => x.is === mine.is && x.exit === mine.exit) : -1;
    const held = c.when?.on === 'holding' ? c.when.what : '', objects = [...new Set([...(held ? [held] : []), ...this.d.objects()])];
    const what = c.when?.on === 'present' ? c.when.what : '', met = [...new Set([...(what ? [what] : []), ...this.d.met(r)])];
    // (one he added himself can be put in other words; one the game knows is what it is)
    if (c.source === 'player' && !c.worked && !c.failed) edit.append(this.row('Command', this.field(c.cmd, 'e.g. start here', v => { if (m.renameCommand(r.id, c.cmd, v)) this.cmdOpen = `${r.id}|${tidy(v)}`; })));
    edit.append(
      this.row('Expected Result', this.pick([['', 'Automatic'], ...ways.map((x, i): [string, string] => [String(i), resultText(x, has)])], at < 0 ? '' : String(at), v => { m.setCommand(r.id, c.cmd, { result: v ? ways[Number(v)] : null }); this.done(); })),
      this.row('Dependencies', this.pick((CONDITIONS as [string, string][]).filter(([v]) => (v !== 'present' || met.length) && (v !== 'holding' || objects.length) && (v !== 'refused' || exits.length) && (v !== 'ship' || r.transit || c.when?.on === 'ship')), c.when?.on ?? '', v => {
        const next: Condition | null = v === 'present' ? { on: 'present', what: what || met[0] } : v === 'holding' ? { on: 'holding', what: held || objects[0] } : v === 'refused' ? { on: 'refused', exit: c.when?.on === 'refused' ? c.when.exit : exits[0] ?? '' } : v ? { on: v as 'ship' | 'night' | 'day' } : null;
        m.setCommand(r.id, c.cmd, { when: next }); this.done();
      })));
    if (c.when?.on === 'present') edit.append(this.row('Who or what', this.pick(met.map(x => [x, x]), what, v => { m.setCommand(r.id, c.cmd, { when: { on: 'present', what: v } }); this.done(); })));
    if (c.when?.on === 'holding') edit.append(this.row('Object', this.pick(objects.map(x => [x, x]), held, v => { m.setCommand(r.id, c.cmd, { when: { on: 'holding', what: v } }); this.done(); })));
    if (c.when?.on === 'refused') edit.append(this.row('Exit', this.pick(exits.map(x => [x, abbreviate(x)]), c.when.exit, v => { m.setCommand(r.id, c.cmd, { when: { on: 'refused', exit: v } }); this.done(); })));
    return edit;
  }

  /** Who said a thing about the room, and when: '' when nobody has. */
  private from(r: Room, id: FlagId | TextId): string { const f = r.facts?.[id]; return f ? whyText({ on: f.v !== false, by: f.by, why: f.why, at: f.at }) : ''; }
  /** Something about the room in words, to type. */
  private words(r: Room, label: string, id: TextId, hint: string, help: string): HTMLElement {
    const row = this.row(label, this.field(textOf(r, id) ?? '', hint, v => { this.d.mapper().setFact(r.id, id, v || null); }));
    row.title = [help, this.from(r, id)].filter(Boolean).join('\n');
    return row;
  }
  /** Why the room is worth remembering: at the top of the General tab. */
  private interest(r: Room): HTMLElement {
    const g = el('section', 'rd-group rd-interest'); g.append(this.words(r, 'Of Interest', 'interest', 'Why this room is worth remembering', 'Shown as a dot on the map.'));
    return g;
  }

  // ---- Herbs: what has been found here

  private herbs(r: Room): HTMLElement {
    const box = el('div', 'rd-herbs'), cards = this.d.herbs(r);
    box.append(...(cards.length ? cards : [el('div', 'muted', 'No herb has been found here yet.')]));
    return box;
  }

  /** What's seldom needed of how a room stands: who names herbs there, its layout's lock, what Scar lacks the skill for. */
  private rest(r: Room): HTMLElement {
    const m = this.d.mapper(), box = el('div', 'rd-flags');
    box.append(this.words(r, 'Names herbs', 'herbNamer', 'e.g. human, herbalist', 'Who here names a herb shown to them.'));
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
    const box = el('div'); box.append(this.kv(rows), this.rest(r));
    return box;
  }

  private kv(rows: [string, string][]): HTMLElement {
    const t = el('table', 'rd-kv');
    for (const [k, v] of rows) { const tr = el('tr'); tr.append(el('th', undefined, k), el('td', undefined, v)); t.append(tr); }
    return t;
  }
}
