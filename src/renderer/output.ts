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
  /** The scrollback, in lines: what the reader can scroll (or search) back through. */
  maxLines = 20000;
  /**
   * How many of those are in the page at once while following the bottom. Every line in the page costs style and
   * layout at every frame something changes, so a long session's scrollback made walking lag more and more (measured
   * in the preview, 2026-12-23: a 6-second walk dropped 2.7–3.7 s of frames at 20 000 lines, 0.24 s at 5 000).
   * The older ones wait in `held`, out of the page, and come back as the reader scrolls up to them or searches.
   */
  liveLines = 3000;
  private held: HTMLElement[] = [];
  private static CHUNK = 500;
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
      if (bottom) { if (!this.atBottom) { this.atBottom = true; this.trim(); } }
      else if (Date.now() - this.userAt < 1500) this.atBottom = false;
      else if (this.atBottom) { el.scrollTop = el.scrollHeight; return; } // (the layout moved: back to the bottom)
      // reading up near the top of what's in the page: the lines before it come back
      if (!this.atBottom && this.held.length && el.scrollTop < el.clientHeight && Date.now() - this.userAt < 1500) this.restore(Output.CHUNK);
      this.updateTail();
    });
    // things that grow without a line being added: Claude's words, pictures loading, the pane resizing
    el.addEventListener('output-grew', () => this.afterAppend());
    el.addEventListener('load', () => this.afterAppend(), true);
    new ResizeObserver(() => { if (this.atBottom) this.stick(); }).observe(el);
  }
  /** When the reader last scrolled by hand. */
  private userAt = 0;

  /** Set in a replay (REPLAY.md): nothing is shown. */
  silent = false;
  append(segs: Segment[], highlight: string | null = null, cls?: string) {
    if (this.silent) return;
    this.clearPartial();
    const el = lineEl(segs, highlight, cls, cls === 'system' || cls === 'echo' ? undefined : this.linker);
    // (a bare prompt nothing was typed at, the game going on under it: the new line takes its place, in one step, so
    // no stray "> " is left between lines (a folded check's, or a fight's) and nothing jumps as one is taken away later.
    // One typed at ("> north") stays, and the last one stays while nothing follows it)
    const last = this.el.lastElementChild;
    if (!/\bprompt\b/.test(cls ?? '') && last?.classList.contains('prompt') && !last.classList.contains('has-echo') && !(last.textContent ?? '').replace(/^(?:>\s*)+/, '').trim()) last.replaceWith(el);
    else this.el.append(el);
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
  /** Something of ScottMud's own that mustn't be missed. */
  warn(text: string) { this.append([{ text, style: { fg: '#ff6b5e', bold: true } }], null, 'system'); }
  /**
   * A folded block: one line ("Checking Qarraba") that a click opens to show what's under it (a check's command and
   * its reply, kept out of the way). Lines added go inside it.
   */
  fold(title: string, host?: { adopt: (el: HTMLElement) => void; keepDown: () => void }): { add: (segs: Segment[], highlight?: string | null, cls?: string) => void; title: (t: string) => void } {
    const d = document.createElement('details'); d.className = 'line fold';
    const sm = document.createElement('summary'); sm.textContent = title; sm.title = title;
    const body = document.createElement('div'); body.className = 'fold-body';
    d.append(sm, body);
    // (somewhere else (the Claude window), or here in the game's output)
    const down = () => { if (host) host.keepDown(); else if (this.atBottom) this.scrollToBottom(); };
    if (host) host.adopt(d);
    else if (!this.silent) { this.clearPartial(); this.el.append(d); this.trim(); this.afterAppend(); }
    d.addEventListener('toggle', () => { if (d.open) down(); });
    return { add: (segs, highlight = null, cls) => { body.append(lineEl(segs, highlight, cls, cls === 'echo' ? undefined : this.linker)); down(); }, title: t => { sm.textContent = t; sm.title = t; } };
  }
  /**
   * The bare prompt at the end of the output taken away: a command folded elsewhere was sent at it, and its echo,
   * which would have joined it ("> north"), went with the fold, leaving a lone "> " behind.
   */
  dropBarePrompt() {
    const last = this.el.lastElementChild;
    if (!this.partial && last?.classList.contains('prompt') && !last.classList.contains('has-echo') && !(last.textContent ?? '').replace(/^(?:>\s*)+/, '').trim()) last.remove();
  }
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

  /**
   * Keep the page small: following the bottom, the oldest lines past `liveLines` (a chunk at a time) are taken out
   * of the page and held; scrolled up, nothing moves under the reader until the page holds the whole scrollback.
   * Held and shown together never pass `maxLines`.
   */
  private trim() {
    const n = this.el.childElementCount;
    const limit = this.atBottom ? Math.min(this.maxLines, this.liveLines) + Output.CHUNK : this.maxLines;
    if (n > limit) {
      const out = n - (this.atBottom ? Math.min(this.maxLines, this.liveLines) : this.maxLines);
      const before = this.atBottom ? 0 : this.el.scrollHeight;
      for (let i = 0; i < out && this.el.firstElementChild; i++) { const c = this.el.firstElementChild as HTMLElement; c.remove(); this.held.push(c); }
      if (!this.atBottom) this.el.scrollTop -= before - this.el.scrollHeight; // (what the reader is looking at stays put)
    }
    const over = this.held.length + this.el.childElementCount - this.maxLines;
    if (over > 0) this.held.splice(0, over);
  }
  /** Bring back the `k` held lines just before the page's first (or all of them from `from` on), keeping the view where it is. */
  private restore(k: number, from = Math.max(0, this.held.length - k)) {
    const back = this.held.splice(from);
    if (!back.length) return;
    const before = this.el.scrollHeight;
    this.el.prepend(...back);
    this.el.scrollTop += this.el.scrollHeight - before;
  }
  /** Empty it (the /clear command): shown and held alike. */
  clear() { this.held = []; this.clearPartial(); this.el.replaceChildren(); this.clearSearch(); }
  /** How many lines there are to scroll back through, in the page and held. */
  get lineCount() { return this.held.length + this.el.childElementCount; }

  /**
   * After lines are added: follow the bottom, or refresh the tail. Once a frame, not once a line: reading scrollHeight
   * lays out the whole scrollback (thousands of lines) again, and a room's arrival adds a dozen lines in one go, which
   * made walking lag (profiled live 2026-12-23: a third of the renderer's busy time).
   */
  private afterAppend() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.atBottom) this.stick();
      else this.updateTail();
    });
  }
  private frame = 0;
  /**
   * To the bottom, and again over the next frames until it holds. Lines out of sight skip layout with a guessed
   * height (content-visibility in styles.css); the newest ones get their real height only once scrolled into view,
   * a frame later, and a wrapped one is taller than the guess, so one scroll stopped a line or so short (seen live
   * 2026-12-23: 17 px short while following).
   */
  private stick(tries = 6) {
    const el = this.el;
    el.scrollTop = el.scrollHeight;
    if (!tries) return;
    requestAnimationFrame(() => { if (this.atBottom && el.scrollTop + el.clientHeight < el.scrollHeight - 1) this.stick(tries - 1); });
  }

  scrollToBottom() { this.atBottom = true; this.stick(); this.updateTail(); }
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
    // (the held lines too: the whole scrollback is searched)
    const hits = [...this.held, ...Array.from(this.el.children) as HTMLElement[]].filter(c => (c.textContent ?? '').toLowerCase().includes(ql));
    const same = hits.length === this.searchHits.length && hits.every((h, i) => h === this.searchHits[i]);
    this.searchHits = hits;
    hits.forEach(h => h.classList.add('hit'));
    if (!hits.length) return 0;
    if (!same || this.searchIdx < 0) this.searchIdx = hits.length - 1;
    else this.searchIdx = (this.searchIdx + (backwards ? -1 : 1) + hits.length) % hits.length;
    const cur = hits[this.searchIdx];
    if (!cur.isConnected) { const i = this.held.indexOf(cur); if (i >= 0) { this.atBottom = false; this.restore(0, i); } }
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
