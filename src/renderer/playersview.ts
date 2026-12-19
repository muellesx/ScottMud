// The Players window: everyone in the dossier on the left (players, then suspected players; NPCs
// only when asked), and the chosen person's file on the right: names and descriptions, how they look
// and what they carry (with earlier looks), notes, and where they've been seen.

import type { Players, Person, PersonNote, Affiliations } from './players';
import { identity } from './players';

export interface PlayersViewDeps {
  players: () => Players;
  roomName: (id: string) => string | undefined;
  showRoom: (id: string) => void;
  /** Their portrait, if one has been painted (never paints one). */
  picture?: (p: Person) => Promise<string | null>;
}

const cap = (s: string) => s.replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const NOTE_LABEL: Record<PersonNote['kind'], string> = { interaction: 'Interaction', document: 'Mentioned in', note: 'Note', event: 'Event' };
const STATUS_LABEL = { player: 'Player', likely: 'Likely a player', suspected: 'Maybe a player', npc: 'Not a player' };
const RANK = { player: 0, likely: 1, suspected: 2, npc: 3 };
/** Seen but never examined, and not settled: needs one examine to tell player from NPC. */
const attn = (p: Person) => p.status !== 'player' && p.status !== 'npc' && !p.looks.length;

export class PlayersView {
  private selected: string | null = null;
  private filter: HTMLInputElement;
  private showNpcs: HTMLInputElement;
  private list: HTMLElement;
  private detail: HTMLElement;

  constructor(box: HTMLElement, private d: PlayersViewDeps) {
    box.replaceChildren();
    const tools = el('div', 'pl-tools');
    this.filter = el('input'); this.filter.placeholder = 'Search names, descriptions, notes…';
    this.filter.oninput = () => this.render();
    const lab = el('label', 'muted'); this.showNpcs = el('input'); this.showNpcs.type = 'checkbox';
    this.showNpcs.onchange = () => this.render();
    lab.append(this.showNpcs, document.createTextNode(' show people marked as not players'));
    tools.append(this.filter, lab);
    const split = el('div', 'pl-split');
    this.list = el('div', 'pl-list'); this.detail = el('div', 'pl-detail');
    split.append(this.list, this.detail);
    box.append(tools, split);
  }

  /** The Needs attention list at the bottom: closed until opened. */
  private attnOpen = false;

  reveal(id: string) { this.selected = id; const p = this.d.players().find(id); if (p && attn(p)) this.attnOpen = true; this.render(); }

  render() {
    const P = this.d.players();
    const q = this.filter.value.trim().toLowerCase();
    const people = P.all.filter(p => (this.showNpcs.checked || p.status !== 'npc') && (!q || JSON.stringify([p.name, p.title, p.descs, p.notes.map(n => n.text), p.looks.at(-1)?.text]).toLowerCase().includes(q)))
      .sort((a, b) => Number(attn(a)) - Number(attn(b)) || RANK[a.status] - RANK[b.status] || b.lastSeen.localeCompare(a.lastSeen));
    this.list.replaceChildren();
    if (!people.length) this.list.append(el('p', 'muted', P.all.length ? 'No one matches.' : 'No one yet. Players you meet are filed here: as their description until they introduce themselves, then by name.'));
    const waiting = people.filter(attn).length;
    const row = (p: Person) => {
      const r = el('div', `pl-row st-${p.status}${attn(p) ? ' npc-attn' : ''}${p.id === this.selected ? ' sel' : ''}`);
      const conf = p.status === 'likely' || p.status === 'suspected' ? ` (${P.confidence(p)}%)` : '';
      if (attn(p)) r.title = 'Seen but not examined yet: one examine tells whether it\'s a player or an NPC.';
      r.append(el('div', 'pl-name', P.label(p)), el('div', 'pl-sub muted', `${attn(p) ? 'not examined' : `${STATUS_LABEL[p.status]}${conf}`} · seen ${when(p.lastSeen)}`));
      r.onclick = () => { this.selected = p.id; this.render(); };
      return r;
    };
    for (const p of people) if (!attn(p)) this.list.append(row(p));
    // the ones not examined yet: at the bottom, closed until opened
    if (waiting) {
      const head = el('div', 'npc-h pl-attn-head', `${this.attnOpen ? '▾' : '▸'} Needs attention: not examined yet (${waiting})`);
      head.style.cursor = 'pointer';
      head.onclick = () => { this.attnOpen = !this.attnOpen; this.render(); };
      this.list.append(head);
      if (this.attnOpen) for (const p of people) if (attn(p)) this.list.append(row(p));
    }
    const cur = this.selected ? P.find(this.selected) : people.find(p => !attn(p)) ?? people[0];
    this.renderDetail(cur);
  }

  /** The portrait, large, and beside it their name, who they are (gender, race, level) and their guilds, one a line. */
  private header(p: Person): HTMLElement {
    const P = this.d.players();
    const head = el('div', 'pl-head');
    const pic = el('div', 'pl-portrait');
    pic.append(el('div', 'pl-portrait-none', (p.name ?? p.descs[0] ?? '?').slice(0, 1).toUpperCase()));
    pic.title = 'No portrait yet: examining them in codex mode paints one';
    head.append(pic);
    if (this.d.picture) { const want = p.id; void this.d.picture(p).then(url => { if (!url || this.selected !== want) return; const img = el('img'); img.src = url; img.alt = ''; pic.replaceChildren(img); pic.title = ''; }); }
    const side = el('div', 'pl-head-side');
    const nm = el('div', 'pl-head-name');
    nm.append(el('span', 'pl-big-name', p.name ?? P.label(p)));
    const id = identity(p);
    const who = [[id.gender, id.race].filter(Boolean).map(x => cap(x!)).join(' '), id.level ? cap(id.level) : ''].filter(Boolean).join(', ');
    if (who) nm.append(el('span', 'pl-who', `, ${who}`));
    side.append(nm);
    const a = p.affiliations;
    const line = (label: string, key: keyof Omit<Affiliations, 'by' | 'at'>) => {
      const row = el('div', 'pl-aff');
      const val = key === 'other' ? (a?.other ?? []).join('; ') : (a?.[key] as string | undefined) ?? '';
      row.append(el('span', 'pl-aff-label', label));
      const v = el('span', `pl-aff-val${val ? '' : ' muted'}`, val || (a ? 'none seen' : 'not read yet'));
      v.title = 'Click to change';
      v.onclick = () => {
        const box = el('input'); box.value = val; box.placeholder = key === 'other' ? 'Several: separate with ;' : 'Guild name (empty: none)';
        const save = () => { P.setAffiliations(p.id, key === 'other' ? { other: box.value.split(/\s*;\s*/) } : { [key]: box.value }, 'player'); this.render(); };
        box.onkeydown = e => { if (e.key === 'Enter') save(); else if (e.key === 'Escape') this.render(); };
        box.onblur = () => this.render();
        v.replaceWith(box); box.focus();
      };
      row.append(v);
      side.append(row);
    };
    line('Occupational', 'occupational');
    line('Layman', 'layman');
    line('Racial', 'racial');
    if (a?.craft) line('Craft', 'craft');
    line('Other', 'other');
    if (a) side.append(el('div', 'pl-aff-by muted', `${a.by === 'player' ? 'Set by you' : 'Read from their look by Claude'} · ${when(a.at)}`));
    head.append(side);
    return head;
  }

  private renderDetail(p: Person | undefined) {
    const P = this.d.players();
    this.detail.replaceChildren();
    if (!p) return;
    this.selected = p.id;
    this.detail.append(this.header(p));
    if (p.title) this.detail.append(el('div', 'pl-introduced', p.title));
    const facts = el('div', 'pl-facts muted');
    facts.textContent = [
      `${STATUS_LABEL[p.status]}${p.status === 'likely' || p.status === 'suspected' ? `, ${P.confidence(p)}% sure` : ''}${p.statusWhy ? ` (${p.statusWhy})` : ''}`,
      p.descs.length ? `Looks like: ${p.descs.map(x => `"${x}"`).join(', ')}` : '',
      `First seen ${when(p.firstSeen)}, last seen ${when(p.lastSeen)}`,
      p.lastOnline ? `Last in the who list ${when(p.lastOnline)}` : '',
    ].filter(Boolean).join(' · ');
    this.detail.append(facts);

    // what the confidence is made of
    if (p.signs?.length) {
      const det = el('details', 'pl-older');
      det.append(el('summary', undefined, `Why we think so (${p.signs.length})`));
      for (const x of [...p.signs].sort((a, b) => b.points - a.points)) {
        det.append(el('div', `pl-sign${x.points < 0 ? ' neg' : ''}`, `${x.points > 0 ? '+' : ''}${x.points} ${x.kind}: ${x.text}`));
      }
      this.detail.append(det);
    }

    // corrections
    const btns = el('div', 'pl-buttons');
    const mark = (label: string, status: Person['status']) => { const b = el('button', 'small', label); b.onclick = () => { P.update(p.id, { status }, 'player'); this.render(); }; return b; };
    if (p.status !== 'player') btns.append(mark('Is a player', 'player'));
    if (p.status !== 'npc') btns.append(mark('Not a player (NPC)', 'npc'));
    const nameBox = el('input'); nameBox.placeholder = p.name ? 'Rename…' : 'Their name, if you know it…';
    nameBox.onkeydown = e => { if (e.key === 'Enter' && nameBox.value.trim()) { const r = P.update(p.id, { name: nameBox.value.trim() }, 'player'); this.selected = r.id; this.render(); } };
    btns.append(nameBox);
    this.detail.append(btns);

    // appearance and possessions
    const look = p.looks.at(-1);
    this.detail.append(el('h4', 'pl-h', 'Appearance'));
    if (!look) this.detail.append(el('p', 'muted', 'Not examined yet.'));
    else {
      this.detail.append(el('div', 'muted pl-when', `${when(look.at)}${look.roomId ? ` · ${this.d.roomName(look.roomId) ?? ''}` : ''}`));
      this.detail.append(el('pre', 'pl-look', look.text));
      this.detail.append(el('h4', 'pl-h', 'Possessions'));
      if (!look.possessions.length) this.detail.append(el('p', 'muted', 'Nothing shown wielded, worn or carried.'));
      else { const ul = el('ul', 'pl-poss'); for (const x of look.possessions) ul.append(el('li', undefined, x)); this.detail.append(ul); }
      if (p.looks.length > 1) {
        const det = el('details', 'pl-older');
        det.append(el('summary', undefined, `Earlier looks (${p.looks.length - 1})`));
        for (const o of p.looks.slice(0, -1).reverse()) { det.append(el('div', 'muted pl-when', when(o.at)), el('pre', 'pl-look', o.text)); }
        this.detail.append(det);
      }
    }

    // notes: interactions, mentions in documents, events
    this.detail.append(el('h4', 'pl-h', 'Notes'));
    const add = el('div', 'pl-add');
    const kind = el('select');
    for (const [v, t] of [['interaction', 'Interaction'], ['note', 'Note']]) { const o = el('option', undefined, t); o.value = v; kind.append(o); }
    const text = el('input'); text.placeholder = 'Something significant (Enter adds it)…';
    text.onkeydown = e => { if (e.key === 'Enter' && text.value.trim()) { P.note(p.id, text.value, kind.value as PersonNote['kind'], 'player'); this.render(); } };
    add.append(kind, text);
    this.detail.append(add);
    if (!p.notes.length) this.detail.append(el('p', 'muted', 'None yet.'));
    for (const n of [...p.notes].sort((a, b) => b.at.localeCompare(a.at))) {
      const row = el('div', `pl-note k-${n.kind}`);
      row.append(el('div', 'pl-note-head muted', `${NOTE_LABEL[n.kind]}${n.source ? ` ${n.source}` : ''} · ${when(n.at)}${n.by === 'claude' ? ' · Claude' : n.by === 'player' ? ' · you' : ''}`), el('div', 'pl-note-text', n.text));
      this.detail.append(row);
    }

    if (p.heard?.length) {
      const det = el('details', 'pl-older');
      det.append(el('summary', undefined, `Heard them say (${p.heard.length})`));
      for (const h of [...p.heard].reverse().slice(0, 80)) det.append(el('div', 'pl-seen', `${when(h.at)} · ${h.text}`));
      this.detail.append(det);
    }

  }
}
