// Connections between everything ScottMud knows: quests, rooms, books (and their passages), names
// (people, places, things) and open questions. Each link says how two things relate, with the exact
// words that show it and where they came from. Suggested links (found automatically) wait for Claude
// or the player to confirm or dismiss them. Kept in links.json.
//
// Things are named by a ref:
//   quest:<questId>   room:<roomId>   book:<bookId>   passage:<bookId>#<n>   question:<n>   name:<text>

import type { Book } from './library';

export type LinkKind = 'hint_for' | 'answers' | 'mentions' | 'located_in' | 'gives_quest' | 'needs' | 'related';
export const LINK_KINDS: LinkKind[] = ['hint_for', 'answers', 'mentions', 'located_in', 'gives_quest', 'needs', 'related'];
export const KIND_LABEL: Record<LinkKind, string> = {
  hint_for: 'is a hint for', answers: 'answers', mentions: 'mentions', located_in: 'is in', gives_quest: 'gives the quest', needs: 'needs', related: 'relates to',
};

export interface Link {
  id: string;
  a: string;
  b: string;
  kind: LinkKind;
  /** The exact words that show the connection (from a book, an NPC, a room…). */
  evidence?: string;
  /** Where they came from: a command, or a passage ref. */
  source?: string;
  note?: string;
  status: 'suggested' | 'confirmed' | 'dismissed';
  by: 'claude' | 'player' | 'auto';
  /** For suggestions: the words both sides share. */
  shared?: string[];
  /** Made from a quest lead ("<questId>/<leadId>"): kept in step with it. */
  lead?: string;
  at: string;
}

export interface Question {
  id: string;           // "question:<n>"
  text: string;
  status: 'open' | 'answered' | 'dropped';
  /** What it's about (refs). */
  about: string[];
  answer?: string;
  at: string;
  answeredAt?: string;
  by: 'claude' | 'player';
}

export interface LinksData { version: 1; links: Link[]; questions: Question[]; next: number }

export interface Passage { ref: string; n: number; page: number; text: string }

/**
 * A book split into numbered passages (its paragraphs, across all pages), so a link can point at the
 * exact text. Blank lines separate paragraphs when the text has them; older recordings lost them, so a
 * paragraph also ends at a short line that finishes a sentence, before a heading, or after 12 lines.
 */
const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

export function passages(b: Book): Passage[] {
  const out: Passage[] = [];
  let n = 0;
  const push = (lines: string[], page: number) => {
    const text = lines.join('\n').replace(/\s+$/g, '').replace(/^\n+/, '');
    if (!text.trim()) return;
    n++;
    out.push({ ref: `passage:${b.id}#${n}`, n, page, text });
  };
  b.pages.forEach((page, pi) => {
    const lines = page.split('\n');
    const long = lines.map(l => l.trimEnd().length).filter(x => x >= 40).sort((a, b) => a - b);
    const width = long.length ? long[Math.floor(long.length / 2)] : 70;
    let cur: string[] = [];
    lines.forEach((raw, i) => {
      const l = raw.trimEnd();
      if (!l.trim()) { push(cur, pi + 1); cur = []; return; }
      const next = (lines[i + 1] ?? '').trim();
      // a heading ("* Food" followed by "------"): starts a new passage
      if (/^[=\-~_*]{3,}$/.test(next) && cur.length) { push(cur, pi + 1); cur = []; }
      cur.push(l);
      const endsSentence = /[.!?:"')]$/.test(l.trim());
      if ((endsSentence && l.length < width * 0.8 && cur.length >= 2) || cur.length >= 12) { push(cur, pi + 1); cur = []; }
    });
    push(cur, pi + 1);
  });
  return out;
}

export const refKind = (ref: string) => ref.slice(0, ref.indexOf(':'));
export const refId = (ref: string) => ref.slice(ref.indexOf(':') + 1);
/** "passage:sparkle/x#3" -> "book:sparkle/x" */
export const bookOf = (ref: string) => refKind(ref) === 'passage' ? `book:${refId(ref).replace(/#\d+$/, '')}` : refKind(ref) === 'book' ? ref : null;
export const normName = (t: string) => t.toLowerCase().replace(/[^a-z0-9' -]+/g, ' ').replace(/\s+/g, ' ').trim();

export class Links {
  data: LinksData;

  private quiet = 0;
  /** Make many changes with one update at the end. */
  batch<T>(fn: () => T): T { this.quiet++; try { return fn(); } finally { this.quiet--; this.changed(); } }
  private changed() { if (!this.quiet) this.notify(); }

  constructor(raw: unknown, private notify: () => void = () => {}) {
    const d = raw as Partial<LinksData> | null;
    this.data = { version: 1, links: Array.isArray(d?.links) ? d!.links : [], questions: Array.isArray(d?.questions) ? d!.questions : [], next: Number(d?.next) || 1 };
  }

  get all() { return this.data.links; }
  get questions() { return this.data.questions; }

  private same(l: Link, a: string, b: string, kind: LinkKind) {
    return l.kind === kind && ((l.a === a && l.b === b) || (l.a === b && l.b === a));
  }
  /** Any link at all between two things (suggested, confirmed or dismissed): don't suggest it again. */
  between(a: string, b: string): Link | undefined {
    // indexed by pair (scans ask this millions of times); rebuilt when links come or go or are re-pointed
    if (!this.pairs || this.pairsFor !== this.data.links || this.pairsLen !== this.data.links.length || this.pairsRev !== this.rev) {
      this.pairs = new Map();
      for (const l of this.data.links) { const k = pairKey(l.a, l.b); if (!this.pairs.has(k)) this.pairs.set(k, l); }
      this.pairsFor = this.data.links; this.pairsLen = this.data.links.length; this.pairsRev = this.rev;
    }
    return this.pairs.get(pairKey(a, b));
  }
  private pairs: Map<string, Link> | null = null;
  private pairsFor: Link[] | null = null;
  private pairsLen = 0;
  private pairsRev = -1;
  /** Bumped when a link's ends change in place. */
  private rev = 0;

  /** Add or update a link (the same two things with the same kind are one link). */
  add(input: Omit<Link, 'id' | 'at' | 'status' | 'by'> & { status?: Link['status']; by?: Link['by'] }): Link {
    const a = input.a.trim(), b = input.b.trim();
    if (!a || !b || a === b) throw new Error('A link needs two different things.');
    const now = new Date().toISOString();
    let l = this.all.find(x => this.same(x, a, b, input.kind));
    if (!l && (input.status ?? 'confirmed') === 'confirmed') {
      // confirming what was only suggested (perhaps with a different kind): upgrade that one
      l = this.all.find(x => x.status === 'suggested' && ((x.a === a && x.b === b) || (x.a === b && x.b === a)));
      if (l) l.kind = input.kind;
    }
    if (l) {
      if (input.evidence) l.evidence = input.evidence;
      if (input.source) l.source = input.source;
      if (input.note) l.note = input.note;
      if (input.shared) l.shared = input.shared;
      // a suggestion never downgrades a confirmed or dismissed link
      if (input.status && !(input.status === 'suggested' && l.status !== 'suggested')) l.status = input.status;
      else if (!input.status && l.status === 'suggested') l.status = 'confirmed';
      if (input.by && input.by !== 'auto') l.by = input.by;
      l.at = now;
    } else {
      l = { id: `L${this.data.next++}`, a, b, kind: input.kind, evidence: input.evidence, source: input.source, note: input.note, shared: input.shared,
        status: input.status ?? 'confirmed', by: input.by ?? 'claude', at: now };
      this.data.links.push(l);
    }
    this.changed();
    return l;
  }

  get(id: string) { return this.all.find(l => l.id === id); }

  setStatus(id: string, status: Link['status'], by: Link['by'] = 'player'): Link {
    const l = this.get(id);
    if (!l) throw new Error(`No link "${id}".`);
    l.status = status; l.by = by; l.at = new Date().toISOString();
    this.changed();
    return l;
  }

  /** Links touching a thing. A book also gathers its passages' links. Dismissed ones are left out unless asked. */
  forRef(ref: string, withDismissed = false): Link[] {
    const book = refKind(ref) === 'book' ? `passage:${refId(ref)}#` : null;
    return this.all.filter(l => (withDismissed || l.status !== 'dismissed') &&
      (l.a === ref || l.b === ref || (book !== null && (l.a.startsWith(book) || l.b.startsWith(book)))));
  }
  /** The other end of a link, seen from `ref` (or from the book a passage belongs to). */
  other(l: Link, ref: string): string {
    if (l.a === ref || bookOf(l.a) === ref) return l.b;
    return l.a;
  }

  get suggested() { return this.all.filter(l => l.status === 'suggested'); }

  // ---------------------------------------------------------------- open questions

  ask(text: string, about: string[] = [], by: Question['by'] = 'claude'): Question {
    const t = text.replace(/\s+/g, ' ').trim();
    if (!t) throw new Error('The question is empty.');
    const dup = this.questions.find(q => q.status === 'open' && q.text.toLowerCase() === t.toLowerCase());
    if (dup) { dup.about = [...new Set([...dup.about, ...about])]; this.changed(); return dup; }
    const q: Question = { id: `question:${this.data.next++}`, text: t, status: 'open', about: [...new Set(about)], at: new Date().toISOString(), by };
    this.data.questions.push(q);
    this.changed();
    return q;
  }

  question(id: string) { return this.questions.find(q => q.id === id || q.id === `question:${id}`); }

  answer(id: string, answer: string, status: 'answered' | 'dropped' = 'answered'): Question {
    const q = this.question(id);
    if (!q) throw new Error(`No open question "${id}".`);
    q.status = status;
    if (answer.trim()) q.answer = answer.trim();
    q.answeredAt = new Date().toISOString();
    this.changed();
    return q;
  }

  // ---------------------------------------------------------------- upkeep

  /**
   * Quest leads that point at a room are connections too: keep one link per lead (room → quest),
   * adding new ones and dropping those whose lead was removed. Returns how many were added.
   */
  syncLeads(quests: { id: string; leads: { id: string; kind: string; text: string; roomId?: string; evidence?: string; source?: string; by: 'claude' | 'player'; at: string }[] }[]): number {
    const want = new Map<string, { q: string; l: (typeof quests)[number]['leads'][number] }>();
    for (const q of quests) for (const l of q.leads) if (l.roomId) want.set(`${q.id}/${l.id}`, { q: q.id, l });
    const have = new Set(this.all.filter(x => x.lead).map(x => x.lead!));
    let added = 0;
    const before = this.all.length;
    this.data.links = this.all.filter(x => !x.lead || want.has(x.lead));
    let changed = this.all.length !== before;
    for (const [key, { q, l }] of want) {
      if (have.has(key)) continue;
      const kind: LinkKind = l.kind === 'note' || l.kind === 'room' ? 'related' : 'hint_for';
      const a = `room:${l.roomId}`, b = `quest:${q}`;
      const existing = this.all.find(x => this.same(x, a, b, kind) && !x.lead);
      if (existing) { existing.lead = key; changed = true; continue; }
      this.data.links.push({ id: `L${this.data.next++}`, a, b, kind, evidence: l.evidence ?? l.text, note: l.evidence ? l.text : undefined, source: l.source,
        status: 'confirmed', by: l.by, lead: key, at: l.at });
      added++; changed = true;
    }
    if (changed) this.changed();
    return added;
  }

  /** A room merged into another (or deleted): move or drop its links and question refs. */
  remapRoom(fromId: string, toId: string | null) {
    const from = `room:${fromId}`, to = toId ? `room:${toId}` : null;
    let changed = false;
    for (const l of this.all) {
      if (l.a === from) { if (to) l.a = to; changed = true; this.rev++; }
      if (l.b === from) { if (to) l.b = to; changed = true; this.rev++; }
    }
    if (!to) this.data.links = this.all.filter(l => l.a !== from && l.b !== from);
    for (const q of this.questions) if (q.about.includes(from)) { q.about = q.about.map(r => r === from ? to : r).filter((r): r is string => !!r); changed = true; }
    if (changed) this.changed();
  }
}
