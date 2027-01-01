/**
 * The Songbook panel (its button on the control bar): his standing with the Minstrels (title, reputation, instrument,
 * voice, the guild's four skills), the songs in his book, each to perform or put on the skill bar, the songs in effect,
 * and the guild's emotes. The game text it's built on: minstrel.ts.
 */
import { EMOTES, MUSIC_SKILLS, REPUTATION, TITLES, WAYS, Way, MinstrelData, guildTitle } from './minstrel';

export interface SongbookDeps {
  data(): MinstrelData;
  titles(): string | undefined;
  connected(): boolean;
  /** Sent as if typed. */
  send(cmd: string): void;
  /** Asked quietly (its reply only to done). */
  ask(cmd: string, done: (reply: string) => void): void;
  setWay(w: Way): void;
  perform(song: string): void;
  /** A Song of Power as it would be done now: how, why so, and why it can't be (null when it can). */
  power(song: string): { way: Way; why: string; cant: string | null };
  /** On the skill bar, or put there. */
  onBar(song: string): boolean;
  toBar(song: string): void;
  /** Why he can't tune now (no tuning fork), or null. */
  cantTune(): string | null;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const WAY_TIP: Record<Way, string> = { perform: 'Ballads and mundane songs are performed: voice and instrument together', sing: 'Ballads and mundane songs are sung: his voice alone, his instrument spared', play: 'Ballads and mundane songs are played: his instrument alone, his voice spared' };

export class SongbookView {
  private note = '';
  private find = '';
  private effects: string | null = null;
  /** The songs whose notes are open. */
  private open = new Set<string>();
  private folds = new Map<string, boolean>();
  constructor(private body: HTMLElement, private d: SongbookDeps) {}

  /** The book, his look and his skills read again (quietly). */
  refresh() {
    if (!this.d.connected()) { this.render(); return; }
    for (const c of ['read songbook', 'exa me', 'skills']) this.d.ask(c, () => this.render());
  }
  say(text: string) { this.note = text; this.render(); }

  render() {
    const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    const btn = (label: string, tip: string, on: () => void, cls = '') => { const b = h('button', `sb-btn ${cls}`.trim(), label); b.type = 'button'; b.title = tip; b.disabled = !this.d.connected(); b.onclick = on; return b; };
    const d = this.d.data(), book = d.book, way = d.way ?? 'perform', out: HTMLElement[] = [];

    const tools = h('div', 'sb-tools'), ways = h('div', 'so-ways');
    for (const w of WAYS) { const b = btn(cap(w), WAY_TIP[w], () => { this.d.setWay(w); this.render(); }, w === way ? 'on' : ''); b.disabled = false; ways.append(b); }
    const cant = this.d.cantTune(), tune = btn('Tune', cant ?? `Tune or repair his ${d.instrument?.name ?? 'instrument'} (tune)`, () => this.d.send(`tune ${d.instrument?.name ?? 'instrument'}`));
    if (cant) tune.disabled = true;
    tools.append(btn('↻ Read', 'Read the songbook, his look and his skills again', () => this.refresh()), ways,
      btn('Offer to perform', 'Offer to perform for the patrons here, for coin and reputation (at taverns and inns)', () => this.d.send('offer to perform')), tune,
      btn('Effects', 'The songs in effect now (songeffects)', () => this.d.ask('songeffects', r => { this.effects = r.trim(); this.render(); })));
    out.push(tools);
    if (this.note) out.push(h('div', 'sb-note', this.note));

    // his standing
    const st = h('div', 'so-standing');
    const row = (label: string, value: string, part?: number, tip?: string) => {
      const v = h('span', 'so-value', value), l = h('span', 'so-label', label), bar = h('span', 'so-bar');
      if (part !== undefined) { const f = h('i'); f.style.width = `${Math.round(100 * Math.max(0, Math.min(1, part)))}%`; bar.append(f); } else bar.classList.add('none');
      if (tip) for (const e of [l, v, bar]) e.title = tip;
      st.append(l, v, bar);
    };
    const t = guildTitle(this.d.titles());
    row('Title', t?.title ?? 'Not known', t ? t.at / TITLES.length : undefined, t ? `${t.at} of ${TITLES.length}${t.at < TITLES.length ? `. Next: ${TITLES[t.at]}` : ''}` : undefined);
    const r = d.reputation ? REPUTATION.indexOf(d.reputation) + 1 : 0;
    row('Reputation', r ? cap(d.reputation!) : 'Not known', r ? r / REPUTATION.length : undefined, r ? `${r} of ${REPUTATION.length}${r < REPUTATION.length ? `. Next: ${cap(REPUTATION[r])}` : ''}` : undefined);
    for (const k of MUSIC_SKILLS) {
      const s = d.skills?.[k];
      row(cap(k), s ? `${s.level}${s.max ? ` of ${s.max}` : ''}` : 'Not known', s ? s.level / (s.max ?? 100) : undefined, s?.price ? `Next level: ${s.price}` : undefined);
    }
    const muse = book?.muse ?? d.instrument?.muse;
    if (d.instrument) row(cap(d.instrument.name), cap(d.instrument.state), undefined, muse ? `Dedicated to ${muse}` : undefined);
    if (d.voice) row('Voice', cap(d.voice.replace(/^an? /, '')));
    out.push(st);

    // the songs in effect
    if (this.effects !== null) {
      const sec = h('section', 'sb-chapter');
      sec.append(h('h4', 'sb-chapter-head', 'Songs in effect'));
      const lines = this.effects.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim()).filter(Boolean);
      for (const l of lines.length ? lines : ['None.']) sec.append(h('div', 'sb-effect-text', l));
      out.push(sec);
    }

    const song = (name: string, power: boolean) => {
      const w = h('div'), line = h('div', `sb-spell${power ? ' sb-mem' : ''}`), n = h('div', 'sb-name'), acts = h('span', 'sb-acts');
      n.append(h('strong', undefined, name));
      const now = power ? this.d.power(name) : null, go = btn(cap(now?.way ?? way), now ? now.cant ?? `${now.way} ${name}\n${now.why}` : `${way} ${name}`, () => this.d.perform(name), 'sb-cast');
      if (now?.cant) go.disabled = true;
      acts.append(go);
      const on = this.d.onBar(name), b = btn(on ? '✓' : '+', on ? 'On the skill bar' : 'Put it on the skill bar', () => { this.d.toBar(name); this.render(); }); b.disabled = on; acts.append(b);
      if (power) acts.append(btn('?', `Its notes (songnotes ${name})`, () => {
        if (this.open.has(name)) { this.open.delete(name); this.render(); return; }
        this.open.add(name); this.render();
        this.d.ask(`songnotes ${name}`, x => { (this.d.data().notes ??= {})[name] = x.trim(); this.render(); });
      }, 'sb-help'));
      line.append(n, acts); w.append(line);
      if (power && this.open.has(name)) w.append(h('pre', 'sb-helptext', d.notes?.[name] ?? 'Reading…'));
      return w;
    };
    const chapter = (title: string, songs: string[], power = false) => {
      const sec = h('section', 'sb-chapter'), hd = h('h4', 'sb-chapter-head', title);
      hd.append(h('span', 'sb-slots', book ? `${songs.length}` : 'Not read')); sec.append(hd, ...songs.map(s => song(s, power)));
      return sec;
    };
    out.push(chapter('Songs of Power', book?.power ?? [], true), chapter('Mundane songs', book?.mundane ?? []));

    // (92 ballads: folded, with a box to find one)
    const fold = (key: string, title: string, count: string, fill: (box: HTMLElement) => void) => {
      const f = h('details', 'sb-chapter so-fold'), s = h('summary', 'sb-chapter-head', title); s.append(h('span', 'sb-slots', count));
      f.open = this.folds.get(key) ?? false; f.append(s);
      if (f.open) fill(f);
      f.ontoggle = () => { if (f.open === (this.folds.get(key) ?? false)) return; this.folds.set(key, f.open); this.render(); };
      out.push(f);
    };
    fold('ballads', 'Ballads', book ? `${book.ballads.length}` : 'Not read', box => {
      const q = h('input', 'sb-target so-find'), list = h('div'); q.placeholder = 'Find…'; q.value = this.find;
      const fill = () => list.replaceChildren(...(book?.ballads ?? []).filter(b => b.toLowerCase().includes(this.find.toLowerCase())).map(b => song(b, false)));
      q.oninput = () => { this.find = q.value; fill(); };
      fill(); box.append(q, list);
    });
    fold('emotes', 'Emotes', `${EMOTES.length}`, box => { const g = h('div', 'sb-picker-items'); g.append(...EMOTES.map(e => btn(cap(e), e, () => this.d.send(e)))); box.append(g); });

    // (redrawn in place: where it was scrolled to, and the box being typed in, kept)
    const top = this.body.scrollTop, typing = document.activeElement?.classList.contains('so-find');
    this.body.replaceChildren(...out);
    this.body.scrollTop = top;
    if (typing) this.body.querySelector<HTMLInputElement>('.so-find')?.focus();
  }
}
