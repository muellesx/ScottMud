/**
 * The Spellbook panel (its button on the control bar): the spells scribed in Scar's book by chapter, which are
 * memorised and how many each chapter allows, and buttons to memorise, unmemorise, cast (with a target) and read a
 * spell's details; the spells he can cast that aren't from the book (the egg's "strength"); the effects he maintains,
 * each with its dispel; and abort. The game text it's built on: spellbook.ts.
 */
import { BookChapter, Spellbook, memorisedIn, targetKind, objectSlot } from './spellbook';
import type { Spell } from './spells';

export interface SpellbookDeps {
  book(): Spellbook | undefined;
  /** What "spells" lists: what he can cast now. */
  castable(): Record<string, Spell>;
  /** Sent as if typed (its reply in the game window). */
  send(cmd: string): void;
  /** Asked quietly (its reply only to done). */
  ask(cmd: string, done: (reply: string) => void): void;
  connected(): boolean;
  /** A spell's "Target:" (from its details), if known. */
  targetOf(name: string): string | undefined;
  /** What he carries, to cast at: each thing's name, the word a command takes for it, its Codex slot. */
  /** Cast at one of his things (named by its noun, or its ordinal when several answer to it). */
  castAt(spell: string, item: string): void;
  items(): { name: string; count: number; slot?: string; category: string }[];
}

const ago = (iso?: string) => {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export class SpellbookView {
  /** The game's last word on something done from here (a refusal, "What do you wish to target?"). */
  private note = '';
  /** The help shown open, by spell. */
  private open = new Set<string>();
  /** "spelleffects", as last asked. */
  private effects: string | null = null;
  private target = '';
  /** The spell an object is being picked for (the picker shown under it). */
  private picking: string | null = null;

  constructor(private body: HTMLElement, private d: SpellbookDeps) {}

  /** Read the book and the castable list again (quietly). */
  refresh() {
    if (!this.d.connected()) { this.say('Not connected: showing the spellbook as last read.'); return; }
    this.d.ask('read spellbook', () => this.render());
    this.d.ask('spells', () => this.render());
  }

  say(text: string) { this.note = text; this.render(); }

  render() {
    const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    const btn = (label: string, tip: string, on: () => void, cls = '') => { const b = h('button', `sb-btn ${cls}`.trim(), label); b.type = 'button'; b.title = tip; b.disabled = !this.d.connected(); b.onclick = on; return b; };
    const book = this.d.book(), castable = this.d.castable();
    const out: HTMLElement[] = [];

    // the tools: read again, the target for a cast, effects, abort
    const tools = h('div', 'sb-tools');
    const tgt = h('input', 'sb-target'); tgt.placeholder = 'Target (for spells that need one)'; tgt.value = this.target;
    tgt.oninput = () => { this.target = tgt.value; };
    tools.append(
      btn('↻ Read', 'Read the spellbook and the "spells" list again', () => this.refresh()),
      tgt,
      btn('Effects', 'The spells he maintains (spelleffects), each with a button to dispel it', () => this.d.ask('spelleffects', r => { this.effects = r.trim(); this.render(); })),
      btn('Abort', 'Stop casting (abort spell)', () => this.d.send('abort spell')),
    );
    out.push(tools);

    const meta = h('div', 'sb-meta');
    meta.textContent = book ? `Read ${ago(book.at)}.${book.lastMemorised ? ` Last memorised ${ago(book.lastMemorised)} (Arcane Focus limits how often).` : ''}` : 'Not read yet: click ↻ Read.';
    out.push(meta);
    if (this.note) out.push(h('div', 'sb-note', this.note));

    const cast = (name: string) => {
      const t = this.target.trim();
      // (a spell cast at an object, with none typed: pick one of what he carries)
      if (!t && this.wantsObject(name)) { this.picking = this.picking === name ? null : name; this.render(); return; }
      this.picking = null;
      this.d.send(`cast ${name}${t ? ` ${t}` : ''}`);
    };
    const helpBtn = (name: string) => btn('?', `Its details (help sohm ${name})`, () => {
      if (this.open.has(name)) { this.open.delete(name); this.render(); return; }
      this.open.add(name);
      if (book?.help?.[name]) { this.render(); return; }
      this.d.ask(`help sohm ${name}`, r => { const b = this.d.book(); if (b) (b.help ??= {})[name] = r.trim(); this.render(); });
    }, 'sb-help');

    // the chapters
    const inBook = new Set<string>();
    for (const c of book?.chapters ?? []) out.push(this.chapter(c, h, btn, cast, helpBtn, castable, inBook));

    // what he can cast that isn't in the book
    const other = Object.values(castable).filter(s => !inBook.has(s.name));
    if (other.length) {
      const sec = h('section', 'sb-chapter');
      sec.append(h('h4', 'sb-chapter-head', 'Other spells'));
      for (const s of other) {
        const row = h('div', 'sb-spell sb-mem');
        const name = h('div', 'sb-name'); name.append(h('strong', undefined, s.name), h('span', 'sb-desc', s.desc));
        row.append(name, h('span', 'sb-acts'));
        row.lastElementChild!.append(btn('Cast', `cast ${s.name}`, () => cast(s.name), 'sb-cast'));
        sec.append(row);
        if (this.picking === s.name) sec.append(this.picker(s.name, h, btn));
      }
      out.push(sec);
    }

    // the effects he maintains
    if (this.effects !== null) {
      const sec = h('section', 'sb-chapter');
      sec.append(h('h4', 'sb-chapter-head', 'Maintained effects'));
      const lines = this.effects.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trimEnd()).filter(l => l.trim());
      if (!lines.length) sec.append(h('div', 'sb-desc', 'None.'));
      for (const l of lines) {
        const row = h('div', 'sb-effect');
        row.append(h('span', 'sb-effect-text', l.trim()));
        const n = /^\s*\[?(\d+)[\].):]?\s/.exec(l)?.[1]; // (its number, for dispel: the list's form is a guess until seen live)
        if (n) row.append(btn('Dispel', `dispel ${n}`, () => { this.d.send(`dispel ${n}`); this.effects = null; }));
        sec.append(row);
      }
      out.push(sec);
    }
    this.body.replaceChildren(...out);
  }

  /** Whether a spell is cast at an object: its details say so, or the game asked a target of a spell not cast at the living. */
  private wantsObject(name: string): boolean {
    const k = targetKind(this.d.targetOf(name));
    return k === 'object' || (k === undefined && !!this.d.book()?.asked?.[name]);
  }

  /** The game asked what to cast it at: pick one of what he carries. */
  needsTarget(name: string) {
    const b = this.d.book();
    if (b) (b.asked ??= {})[name] = true;
    const k = targetKind(this.d.targetOf(name));
    if (k === 'living') { this.say(`${name} needs a target: type who in the Target box, then Cast again.`); return; }
    this.picking = name;
    this.say(`${name} needs a target: pick one of the things Scar carries below, or type one in the Target box.`);
  }

  /** The things he carries that the spell can be cast at, as buttons; a click casts it at that. */
  private picker(name: string, h: <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => HTMLElementTagNameMap[K],
    btn: (label: string, tip: string, on: () => void, cls?: string) => HTMLButtonElement) {
    const box = h('div', 'sb-picker');
    const target = this.d.targetOf(name), slot = objectSlot(target);
    const items = this.d.items().filter(i => !slot || i.slot === slot);
    const head = h('div', 'sb-picker-head');
    head.append(h('span', undefined, `Cast ${name} at…${target ? ` (target: ${target})` : ''}`), btn('Cancel', 'Close this list', () => { this.picking = null; this.render(); }));
    box.append(head);
    if (!items.length) box.append(h('div', 'sb-desc', slot ? `Scar carries no ${slot} it could be cast at.` : 'Scar carries nothing (read the inventory again?).'));
    // (what he wears and wields first, then the rest, as the inventory lists them)
    const order = (c: string) => /^(?:wielded|worn)$/i.test(c) ? 0 : 1;
    const groups = new Map<string, typeof items>();
    for (const i of [...items].sort((a, b) => order(a.category) - order(b.category))) { const g = groups.get(i.category) ?? []; g.push(i); groups.set(i.category, g); }
    for (const [cat, list] of groups) {
      box.append(h('div', 'sb-picker-cat', cat));
      const row = h('div', 'sb-picker-items');
      for (const i of list) row.append(btn(`${i.name}${i.count > 1 ? ` ×${i.count}` : ''}`, `cast ${name} at the ${i.name}`, () => { this.picking = null; this.d.castAt(name, i.name); this.render(); }, 'sb-item'));
      box.append(row);
    }
    return box;
  }

  private chapter(c: BookChapter, h: <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => HTMLElementTagNameMap[K],
    btn: (label: string, tip: string, on: () => void, cls?: string) => HTMLButtonElement, cast: (name: string) => void,
    helpBtn: (name: string) => HTMLButtonElement, castable: Record<string, Spell>, inBook: Set<string>) {
    const sec = h('section', 'sb-chapter');
    const used = memorisedIn(c), full = c.max !== undefined && used >= c.max;
    const head = h('h4', 'sb-chapter-head', cap(c.name));
    if (c.max !== undefined) head.append(h('span', `sb-slots${full ? ' sb-full' : ''}`, `${used} of ${c.max} memorised`));
    sec.append(head);
    if (!c.spells.length) sec.append(h('div', 'sb-desc sb-empty', 'None scribed yet.'));
    for (const s of c.spells) {
      inBook.add(s.name);
      const row = h('div', `sb-spell${s.memorised ? ' sb-mem' : ''}`);
      const name = h('div', 'sb-name');
      name.append(h('strong', undefined, s.name), h('span', 'sb-desc', castable[s.name]?.desc || s.desc));
      const acts = h('span', 'sb-acts');
      if (s.memorised) {
        acts.append(btn('Cast', `cast ${s.name} (with the target, if one is typed above)`, () => cast(s.name), 'sb-cast'),
          btn('Unmemorise', `unmemorise ${s.name}`, () => this.d.send(`unmemorise ${s.name}`)));
      } else {
        const b = btn('Memorise', full ? `Every ${c.name.replace(/s$/, '')} slot is taken: unmemorise one first` : `memorise ${s.name}`, () => this.d.send(`memorise ${s.name}`));
        if (full) b.classList.add('sb-dim');
        acts.append(b);
      }
      acts.append(helpBtn(s.name));
      row.append(name, acts);
      sec.append(row);
      if (this.picking === s.name) sec.append(this.picker(s.name, h, btn));
      if (this.open.has(s.name)) sec.append(h('pre', 'sb-helptext', this.d.book()?.help?.[s.name] ?? 'Reading…'));
    }
    return sec;
  }
}
