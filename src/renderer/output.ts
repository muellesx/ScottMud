// Output pane: styled lines, capped scrollback, split "live tail" when scrolled up, search.

import type { Segment } from './ansi';

/** Spans of a line to turn into links: [start, end) in the line's text, and what they point at. */
export type Linker = (text: string) => { start: number; end: number; id: string }[];

function styled(s: Segment, text: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.textContent = text;
  const st = s.style;
  if (st.fg) span.style.color = st.fg;
  if (st.bg) span.style.background = st.bg;
  if (st.bold) span.style.fontWeight = 'bold';
  if (st.dim) span.style.opacity = '0.7';
  if (st.italic) span.style.fontStyle = 'italic';
  if (st.underline) span.style.textDecoration = 'underline';
  return span;
}

function lineEl(segs: Segment[], highlight: string | null, cls?: string, linker?: Linker): HTMLDivElement {
  const div = document.createElement('div');
  div.className = 'line' + (cls ? ' ' + cls : '');
  if (highlight) { div.style.background = highlight + '33'; div.style.boxShadow = `inset 3px 0 0 ${highlight}`; }
  const ms = linker ? linker(segs.map(s => s.text).join('')) : [];
  if (ms.length) {
    // Cut the styled segments at the link boundaries; a link may span several styles.
    let pos = 0, mi = 0;
    let a: HTMLAnchorElement | null = null;
    for (const s of segs) {
      let i = 0;
      while (i < s.text.length) {
        const g = pos + i;
        while (mi < ms.length && ms[mi].end <= g) { mi++; a = null; }
        const m = ms[mi];
        const inside = !!m && g >= m.start;
        const stop = inside ? m.end : m ? m.start : Infinity;
        const n = Math.min(s.text.length - i, stop - g);
        const span = styled(s, s.text.slice(i, i + n));
        if (inside) {
          if (!a) { a = document.createElement('a'); a.className = 'person-link'; a.dataset.person = m.id; a.title = 'Open their card in Players'; div.append(a); }
          a.append(span);
        } else div.append(span);
        i += n;
      }
      pos += s.text.length;
    }
    return div;
  }
  for (const s of segs) {
    const span = document.createElement('span');
    span.textContent = s.text;
    const st = s.style;
    if (st.fg) span.style.color = st.fg;
    if (st.bg) span.style.background = st.bg;
    if (st.bold) span.style.fontWeight = 'bold';
    if (st.dim) span.style.opacity = '0.7';
    if (st.italic) span.style.fontStyle = 'italic';
    if (st.underline) span.style.textDecoration = 'underline';
    div.append(span);
  }
  if (!segs.length) div.append(document.createTextNode('​'));
  return div;
}

export class Output {
  private partial: HTMLDivElement | null = null;
  private atBottom = true;
  private tailLines = 14;
  maxLines = 20000;
  private searchHits: HTMLElement[] = [];
  private searchIdx = -1;

  /** Finds people to link in game lines (not ScottMud's own notes or echoed commands). */
  linker?: Linker;
  /** A linked person was clicked. */
  onPerson?: (id: string) => void;

  constructor(private el: HTMLElement, private tail: HTMLElement) {
    for (const box of [el, tail]) box.addEventListener('click', e => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('a.person-link');
      if (!a?.dataset.person || String(window.getSelection() ?? '')) return;
      e.preventDefault();
      this.onPerson?.(a.dataset.person);
    });
    // Following the bottom stops only when the reader scrolls up (wheel, keys, the scrollbar, a touch), never
    // because the layout moved under it: Claude's blocks growing or unfolding, a picture loading, a bar
    // opening above. Those keep it at the bottom while it's following.
    const touched = () => { this.userAt = Date.now(); };
    el.addEventListener('wheel', touched, { passive: true });
    el.addEventListener('touchmove', touched, { passive: true });
    el.addEventListener('keydown', touched);
    el.addEventListener('mousedown', e => { if (e.offsetX > el.clientWidth) touched(); }); // (on the scrollbar)
    // (the scrollbar shows while the reader scrolls, then fades; not while it follows new lines: see #output.scrolling in styles.css)
    let fade: number | undefined;
    el.addEventListener('scroll', () => { if (Date.now() - this.userAt > 1500) return; el.classList.add('scrolling'); window.clearTimeout(fade); fade = window.setTimeout(() => el.classList.remove('scrolling'), 900); });
    el.addEventListener('scroll', () => {
      const bottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
      if (bottom) this.atBottom = true;
      else if (Date.now() - this.userAt < 1500) this.atBottom = false;
      else if (this.atBottom) { el.scrollTop = el.scrollHeight; return; } // (the layout moved: back to the bottom)
      this.updateTail();
    });
    // things that grow without a line being added: Claude's words, pictures loading, the pane resizing
    el.addEventListener('output-grew', () => this.afterAppend());
    el.addEventListener('load', () => this.afterAppend(), true);
    new ResizeObserver(() => { if (this.atBottom) el.scrollTop = el.scrollHeight; }).observe(el);
  }
  /** When the reader last scrolled by hand. */
  private userAt = 0;

  /** Set in a replay (REPLAY.md): nothing is shown. */
  silent = false;
  append(segs: Segment[], highlight: string | null = null, cls?: string) {
    if (this.silent) return;
    this.clearPartial();
    this.el.append(lineEl(segs, highlight, cls, cls === 'system' || cls === 'echo' ? undefined : this.linker));
    this.trim();
    this.afterAppend();
  }

  /** Show (or replace) the unfinished last line, e.g. a prompt without newline. */
  setPartial(segs: Segment[]) {
    if (this.silent) return;
    const div = lineEl(segs, null, 'partial');
    if (this.partial) this.partial.replaceWith(div); else this.el.append(div);
    this.partial = div;
    this.afterAppend();
  }

  clearPartial() { this.partial?.remove(); this.partial = null; }

  system(text: string) { this.append([{ text, style: { fg: '#7fb3d5', italic: true } }], null, 'system'); }
  /** Echo a sent command; joins the preceding prompt line when there is one ("> north"). */
  echo(text: string) {
    if (this.silent) return;
    const last = this.el.lastElementChild;
    if (!this.partial && last?.classList.contains('prompt') && !last.classList.contains('has-echo')) {
      const span = document.createElement('span');
      span.textContent = (/\s$/.test(last.textContent ?? '') ? '' : ' ') + text;
      span.className = 'echo-inline';
      last.append(span);
      last.classList.add('has-echo');
      this.afterAppend();
    } else this.append([{ text, style: { fg: '#c5a3ff' } }], null, 'echo');
  }

  private trim() {
    let extra = this.el.childElementCount - this.maxLines;
    while (extra-- > 0 && this.el.firstElementChild) this.el.firstElementChild.remove();
  }

  /**
   * After lines are added: follow the bottom, or refresh the tail. Once a frame, not once a line: reading scrollHeight
   * lays out the whole scrollback (thousands of lines) again, and a room's arrival adds a dozen lines in one go, which
   * made walking lag (profiled live 2026-12-23: a third of the renderer's busy time).
   */
  private afterAppend() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.atBottom) this.el.scrollTop = this.el.scrollHeight;
      else this.updateTail();
    });
  }
  private frame = 0;

  scrollToBottom() { this.el.scrollTop = this.el.scrollHeight; this.atBottom = true; this.updateTail(); }
  page(dir: number) { this.userAt = Date.now(); this.el.scrollTop += dir * (this.el.clientHeight - 40); }

  private updateTail() {
    if (this.atBottom) { this.tail.hidden = true; return; }
    this.tail.hidden = false;
    const kids = Array.from(this.el.children).slice(-this.tailLines);
    this.tail.replaceChildren(...kids.map(k => k.cloneNode(true)));
    this.tail.scrollTop = this.tail.scrollHeight;
  }

  /** Character grid size, for NAWS. */
  /** How wide the pane must be to show this many columns of game text without re-wrapping it: the font's
   *  characters, the pane's padding, and the scrollbar. */
  widthFor(cols: number): number {
    const probe = document.createElement('span');
    probe.textContent = 'M'.repeat(40);
    probe.style.visibility = 'hidden';
    probe.style.whiteSpace = 'pre';
    this.el.append(probe);
    const w = probe.getBoundingClientRect().width / 40 || 8;
    probe.remove();
    const cs = getComputedStyle(this.el);
    return Math.ceil(cols * w + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 8 /* scrollbar */ + 2);
  }

  measure(): { cols: number; rows: number } {
    const probe = document.createElement('span');
    probe.textContent = 'MMMMMMMMMM';
    probe.style.visibility = 'hidden';
    this.el.append(probe);
    const w = probe.getBoundingClientRect().width / 10 || 8;
    const h = probe.getBoundingClientRect().height || 16;
    probe.remove();
    return { cols: Math.floor((this.el.clientWidth - 16) / w), rows: Math.floor(this.el.clientHeight / h) };
  }

  search(q: string, backwards = true): number {
    for (const h of this.searchHits) h.classList.remove('hit', 'hit-current');
    if (!q) { this.searchHits = []; return 0; }
    const ql = q.toLowerCase();
    const hits = Array.from(this.el.children).filter(c => (c.textContent ?? '').toLowerCase().includes(ql)) as HTMLElement[];
    const same = hits.length === this.searchHits.length && hits.every((h, i) => h === this.searchHits[i]);
    this.searchHits = hits;
    hits.forEach(h => h.classList.add('hit'));
    if (!hits.length) return 0;
    if (!same || this.searchIdx < 0) this.searchIdx = hits.length - 1;
    else this.searchIdx = (this.searchIdx + (backwards ? -1 : 1) + hits.length) % hits.length;
    const cur = hits[this.searchIdx];
    cur.classList.add('hit-current');
    this.userAt = Date.now(); this.atBottom = false;
    cur.scrollIntoView({ block: 'center' });
    return hits.length;
  }

  /** Give a class to a recent line with this text (the newest of the last few): for marks decided after it was shown, like whose blow it was. */
  markRecent(text: string, cls: string) {
    const want = text.replace(/^(?:>\s*)+/, '').trim();
    if (!want) return;
    let n = this.el.lastElementChild, i = 0;
    for (; n && i < 8; n = n.previousElementSibling, i++) if ((n.textContent ?? '').replace(/^(?:>\s*)+/, '').trim() === want) { n.classList.add(cls); return; }
  }

  /** Take a recent line with this text out of this console (the newest of the last few), for another to show. */
  takeRecent(text: string): HTMLElement | null {
    const want = text.replace(/^(?:>\s*)+/, '').trim();
    if (!want) return null;
    let n = this.el.lastElementChild, i = 0;
    for (; n && i < 8; n = n.previousElementSibling, i++) if ((n.textContent ?? '').replace(/^(?:>\s*)+/, '').trim() === want) { n.remove(); this.afterAppend(); return n as HTMLElement; }
    return null;
  }
  /** Show a line taken from another console. */
  adopt(el: HTMLElement) {
    if (this.silent) return;
    this.clearPartial(); this.el.append(el); this.trim(); this.afterAppend();
  }

  clearSearch() { for (const h of this.searchHits) h.classList.remove('hit', 'hit-current'); this.searchHits = []; this.searchIdx = -1; }
}
