// The Library tab: books grouped by domain, then subject (both foldable), filterable by words and
// domain. Click a book to read its full text; the room link shows where it was found. Also renders
// the room panel's "Books found here" list.

import { byId, query } from './popouts';
import type { Library, Book } from './library';
import { passages } from './links';

export interface LibraryViewDeps {
  library: () => Library;
  showRoom(roomId: string): void;
  roomExists(roomId: string): boolean;
  /** Switch to the Library tab. */
  showTab(): void;
  connections?(ref: string): HTMLElement | null;
  connectionCount?(ref: string): number;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export class LibraryView {
  private open = new Set<string>();       // books showing their text
  private folded = new Set<string>();     // folded domains ("d:<domain>") and subjects ("s:<domain>/<subject>")

  constructor(private d: LibraryViewDeps) {
    byId('library-filter')!.addEventListener('input', () => this.render());
    byId('library-domain')!.addEventListener('change', () => this.render());
  }

  /** Open the tab with one book expanded and scrolled into view. */
  reveal(bookId: string, passage?: number) {
    const b = this.d.library().get(bookId);
    if (!b) return;
    this.open.add(b.id);
    this.folded.delete(`d:${b.domain}`);
    this.folded.delete(`s:${b.domain}/${b.subject}`);
    (byId('library-filter') as HTMLInputElement).value = '';
    this.d.showTab();
    this.render();
    const p = passage ? query(`[data-passage="${CSS.escape(`passage:${b.id}#${passage}`)}"]`) : null;
    if (p) { p.scrollIntoView({ block: 'center' }); p.classList.add('flash'); setTimeout(() => p.classList.remove('flash'), 1600); }
    else query(`[data-book="${CSS.escape(b.id)}"]`)?.scrollIntoView({ block: 'start' });
  }

  render() {
    const lib = this.d.library();
    this.fillDomains(lib);
    const text = (byId('library-filter') as HTMLInputElement).value.trim();
    const domain = (byId('library-domain') as HTMLSelectElement).value;
    const snippets = new Map<string, string>();
    let books = lib.all;
    if (text) { const hits = lib.search(text, 1000); books = hits.map(h => h.book); for (const h of hits) snippets.set(h.book.id, h.snippet); }
    if (domain) books = books.filter(b => b.domain === domain);

    const n = lib.all.length;
    byId('library-count')!.textContent = n ? `${lib.domains().length} domain${lib.domains().length === 1 ? '' : 's'} · ${n} book${n === 1 ? '' : 's'}${text || domain ? ` · showing ${books.length}` : ''}` : '';
    const box = byId('library-list')!;
    box.replaceChildren();
    if (!n) { box.append(el('p', 'muted', 'No books yet. Claude files every book it finds while describing rooms. You can also send it to a library: "go to the Sparkle library and transcribe all the books".')); return; }
    if (!books.length) { box.append(el('p', 'muted', 'No books match.')); return; }

    for (const { domain: dom, subjects } of lib.tree(books)) {
      const dKey = `d:${dom}`;
      const count = subjects.reduce((t, s) => t + s.books.length, 0);
      const { section, body } = this.fold('library-domain-group', dKey, dom, `${count} book${count === 1 ? '' : 's'}`, !!text);
      for (const { subject, books: bs } of subjects) {
        const sKey = `s:${dom}/${subject}`;
        const sub = this.fold('library-subject', sKey, subject, String(bs.length), !!text);
        for (const b of bs) sub.body.append(this.card(b, snippets.get(b.id)));
        body.append(sub.section);
      }
      box.append(section);
    }
  }

  private fold(cls: string, key: string, title: string, note: string, forceOpen: boolean) {
    const section = el('section', cls);
    const head = el('div', `${cls}-head`);
    const isFolded = !forceOpen && this.folded.has(key);
    const arrow = el('span', 'fold-arrow', isFolded ? '▸' : '▾');
    head.append(arrow, el('b', undefined, title), el('span', 'muted', ` ${note}`));
    const body = el('div', `${cls}-body`);
    body.hidden = isFolded;
    head.onclick = () => {
      if (this.folded.has(key)) this.folded.delete(key); else this.folded.add(key);
      body.hidden = this.folded.has(key);
      arrow.textContent = body.hidden ? '▸' : '▾';
    };
    section.append(head, body);
    return { section, body };
  }

  private card(b: Book, snippet?: string): HTMLElement {
    const card = el('div', 'book-card');
    card.dataset.book = b.id;
    const head = el('div', 'book-head');
    head.append(el('b', undefined, b.title));
    if (b.author) head.append(el('span', 'muted', ` by ${b.author}`));
    const nc = this.d.connectionCount?.(`book:${b.id}`) ?? 0;
    if (nc) head.append(el('span', 'cx-count', ` ${nc} link${nc === 1 ? '' : 's'}`));
    const meta = el('div', 'book-meta muted');
    meta.append(document.createTextNode('Found in '));
    meta.append(this.roomLink(b.roomId, b.roomName ?? 'an unknown room'));
    meta.append(document.createTextNode(` · ${b.pages.length} page${b.pages.length === 1 ? '' : 's'}`));
    card.append(head, meta);
    if (b.summary) card.append(el('div', 'book-summary', b.summary));
    if (snippet && !this.open.has(b.id)) card.append(el('div', 'book-snippet muted', `…${snippet}…`));
    const body = el('div', 'book-body');
    body.hidden = !this.open.has(b.id);
    const fill = () => {
      body.replaceChildren();
      const cx = this.d.connections?.(`book:${b.id}`);
      if (cx) { body.append(el('div', 'book-kw', 'Connections')); body.append(cx); }
      // the text as numbered passages (what links point at); linked ones are marked
      let page = 0;
      for (const ps of passages(b)) {
        if (b.pages.length > 1 && ps.page !== page) { page = ps.page; body.append(el('div', 'book-page-no muted', `— ${page} —`)); }
        const row = el('div', 'book-passage');
        row.dataset.passage = ps.ref;
        const n = this.d.connectionCount?.(ps.ref) ?? 0;
        row.append(el('span', `book-pn${n ? ' linked' : ''}`, `§${ps.n}`));
        if (n) row.title = `${n} connection${n === 1 ? '' : 's'}`;
        row.append(el('pre', 'book-text', ps.text));
        body.append(row);
      }
      if (b.keywords?.length) body.append(el('div', 'muted book-kw', `Keywords: ${b.keywords.join(', ')}`));
      if (b.source) body.append(el('div', 'muted book-kw', `Read with: ${b.source}`));
      body.append(el('div', 'muted book-kw', b.id));
    };
    if (!body.hidden) fill();
    head.onclick = () => {
      if (this.open.has(b.id)) this.open.delete(b.id); else this.open.add(b.id);
      body.hidden = !this.open.has(b.id);
      if (!body.hidden) fill();
    };
    card.append(body);
    return card;
  }

  private roomLink(roomId: string | undefined, label: string): HTMLElement {
    if (!roomId || !this.d.roomExists(roomId)) return el('span', undefined, label);
    const a = el('a', 'room-link', label);
    a.href = '#';
    a.onclick = e => { e.preventDefault(); e.stopPropagation(); this.d.showRoom(roomId); };
    return a;
  }

  private fillDomains(lib: Library) {
    const sel = byId('library-domain') as HTMLSelectElement;
    const want = ['', ...lib.domains()].join('|');
    if (sel.dataset.domains === want) return;
    const keep = sel.value;
    sel.replaceChildren(el('option', undefined, 'All domains'));
    (sel.firstChild as HTMLOptionElement).value = '';
    for (const dom of lib.domains()) { const o = el('option', undefined, dom); o.value = dom; sel.append(o); }
    sel.value = lib.domains().includes(keep) ? keep : '';
    sel.dataset.domains = want;
  }
}
