// How connections are shown: the Connections window (how many suggestions Claude has still to check, open
// questions, recent links), and the "Connections" block on a room, quest or book, all built here so
// they look and behave the same everywhere.

import { Links, Link, KIND_LABEL, refKind } from './links';
import type { Correlator } from './correlate';

export interface ConnectionsDeps {
  links: () => Links;
  cor: () => Correlator;
  /** Show a thing: a room on the map, a quest in Quests, a passage in the Library… */
  open(ref: string): void;
  /** Look through everything already saved for strong matches, keep them as suggestions; returns how many were added. */
  scanAll?(): Promise<number>;
  /** Start Claude on the waiting suggestions now. */
  resolveNow?(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const ICON: Record<string, string> = { quest: '◆', room: '⌂', book: '📖', passage: '§', question: '?', name: '•' };

export class ConnectionsView {
  constructor(private d: ConnectionsDeps) {}

  /** A clickable chip for a thing. */
  chip(ref: string): HTMLElement {
    const a = el('a', `cx-chip cx-${refKind(ref)}`);
    a.href = '#';
    a.append(el('span', 'cx-icon', ICON[refKind(ref)] ?? '•'), document.createTextNode(` ${this.d.cor().title(ref)}`));
    a.title = ref;
    a.onclick = e => { e.preventDefault(); e.stopPropagation(); this.d.open(ref); };
    return a;
  }

  private linkRow(l: Link, from?: string): HTMLElement {
    const lk = this.d.links();
    const row = el('div', `cx-link st-${l.status}`);
    const line = el('div', 'cx-line');
    if (from) {
      // seen from one side: "<kind> <other>", plus the passage if it came through one of a book's passages
      const other = lk.other(l, from);
      const via = l.a !== from && l.b !== from ? (l.a === other ? l.b : l.a) : null;
      if (via) line.append(this.chip(via), document.createTextNode(' '));
      line.append(el('span', 'cx-kind', l.status === 'suggested' ? 'may relate to' : KIND_LABEL[l.kind]), document.createTextNode(' '), this.chip(other));
    } else {
      line.append(this.chip(l.a), document.createTextNode(' '), el('span', 'cx-kind', l.status === 'suggested' ? 'may relate to' : KIND_LABEL[l.kind]), document.createTextNode(' '), this.chip(l.b));
    }
    row.append(line);
    if (l.evidence) row.append(el('blockquote', 'cx-evidence', l.evidence));
    if (l.note) row.append(el('div', 'cx-note', l.note));
    if (l.status === 'suggested') {
      // the passage's own words, so it can be judged without opening the book
      const pas = [l.a, l.b].find(r => refKind(r) === 'passage' && r !== from);
      const txt = pas ? this.d.cor().text(pas) : undefined;
      if (txt) row.append(el('blockquote', 'cx-evidence cx-preview', txt.replace(/\s+/g, ' ').slice(0, 260) + (txt.length > 260 ? '…' : '')));
      if (l.shared?.length) row.append(el('div', 'cx-shared muted', `Shared: ${l.shared.join(', ')}`));
    } else if (l.source) row.append(el('div', 'cx-source muted', `from ${l.source}`));
    return row;
  }

  /** How many connections a thing has (confirmed), for badges. */
  count(ref: string): number { return this.d.links().forRef(ref).filter(l => l.status === 'confirmed').length; }

  /** The Connections block for one thing (or null if it has none). */
  block(ref: string, opts: { emptyText?: string } = {}): HTMLElement | null {
    const lk = this.d.links();
    // (suggestions are Claude's to settle: only what it has confirmed shows here)
    const ls = lk.forRef(ref).filter(l => l.status === 'confirmed').sort((a, b) => b.at.localeCompare(a.at));
    const qs = lk.questions.filter(q => q.status === 'open' && q.about.includes(ref));
    if (!ls.length && !qs.length) return opts.emptyText ? el('p', 'muted', opts.emptyText) : null;
    const box = el('div', 'cx-block');
    for (const l of ls) box.append(this.linkRow(l, ref));
    for (const q of qs) {
      const r = el('div', 'cx-link cx-question');
      r.append(el('span', 'cx-kind', 'Open question:'), document.createTextNode(` ${q.text}`));
      box.append(r);
    }
    return box;
  }

  /** The Connections window: suggestions waiting for an answer, open questions, then recent links. */
  renderInbox(box: HTMLElement) {
    const lk = this.d.links();
    box.replaceChildren();
    const sug = lk.suggested;
    const open = lk.questions.filter(q => q.status === 'open');
    const done = lk.all.filter(l => l.status === 'confirmed').sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
    const answered = lk.questions.filter(q => q.status === 'answered').slice(-20).reverse();

    box.append(el('p', 'muted cx-intro', 'Links between quests, rooms, books (down to the passage) and open questions. Claude makes them as it reads and explores. ScottMud also suggests likely ones by shared names and rare words, and Claude checks those itself in the background whenever it is free, linking the real ones and dismissing the rest: nothing here needs you.'));
    if (this.d.scanAll) {
      const scan = el('button', 'small', 'Look for connections in everything saved so far');
      scan.title = 'Checks every book, described room, open quest and open question against the rest, and adds the strong matches below as suggestions.';
      const res = el('span', 'muted', '');
      scan.onclick = () => { scan.disabled = true; res.textContent = ' looking…'; void this.d.scanAll!().then(n => { res.textContent = n ? ` ${n} new suggestion${n === 1 ? '' : 's'}.` : ' nothing new found.'; scan.disabled = false; }); };
      const p = el('p'); p.append(scan, res); box.append(p);
    }
    const sec = (title: string, n: number) => { const h = el('h4', 'cx-h', `${title} (${n})`); box.append(h); };

    sec('Waiting for Claude to check', sug.length);
    if (!sug.length) box.append(el('p', 'muted', 'Nothing waiting.'));
    else {
      const p = el('p', 'muted', `${sug.length} suggestion${sug.length === 1 ? '' : 's'}. Claude works through them in batches when it isn't busy with something else. `);
      if (this.d.resolveNow) {
        const now = el('button', 'small', 'Check them now');
        now.title = 'Start Claude on them right away (it stops by itself if you ask Claude something).';
        now.onclick = () => this.d.resolveNow!();
        p.append(now);
      }
      box.append(p);
    }

    sec('Open questions', open.length);
    if (!open.length) box.append(el('p', 'muted', 'None. Claude records them when something unexplained turns up.'));
    for (const q of open) {
      const r = el('div', 'cx-link cx-question');
      r.append(el('div', 'cx-line', q.text));
      if (q.about.length) { const about = el('div', 'cx-about'); for (const a of q.about) about.append(this.chip(a), document.createTextNode(' ')); r.append(about); }
      const answers = lk.forRef(q.id).filter(l => l.status !== 'dismissed');
      for (const l of answers) r.append(this.linkRow(l, q.id));
      const drop = el('button', 'small', 'Drop');
      drop.title = 'It doesn\'t matter after all';
      drop.onclick = () => lk.answer(q.id, '', 'dropped');
      const btns = el('div', 'cx-buttons'); btns.append(drop); r.append(btns);
      box.append(r);
    }

    sec('Recently linked', done.length);
    if (!done.length) box.append(el('p', 'muted', 'No links yet.'));
    for (const l of done) box.append(this.linkRow(l));

    if (answered.length) {
      sec('Answered questions', answered.length);
      for (const q of answered) {
        const r = el('div', 'cx-link cx-question st-answered');
        r.append(el('div', 'cx-line', q.text));
        if (q.answer) r.append(el('blockquote', 'cx-evidence', q.answer));
        box.append(r);
      }
    }
  }

  /** For the top-bar badge: open questions (suggestions are Claude's to settle, not yours). */
  pending(): number { return this.d.links().questions.filter(q => q.status === 'open').length; }
}
