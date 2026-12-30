// Finds likely connections between quests, rooms, book passages and open questions, so Claude (and
// the player) don't have to think of searching. Two things match when they share names (people,
// places and things ScottMud knows by name: quest names, NPCs, book titles and keywords, items and
// features found in rooms, names used in links) or several rare words. Common words (anything in
// more than a few percent of everything, like the "orb" in every quest hint) don't count.

import { textOf } from './roomfacts';
import type { MapData, Room } from './mapper';
import { roomTitle } from './mapper';
import type { QuestBook } from './quests';
import type { Library } from './library';
import { Links, passages, refKind, refId, normName } from './links';
import { terms } from './search';

export type DocKind = 'quest' | 'room' | 'passage' | 'question';
interface Doc { ref: string; kind: DocKind; title: string; text: string; terms: Set<string>; names: Set<string> }

export interface Suggestion { ref: string; kind: DocKind; title: string; score: number; shared: string[]; snippet: string; /** the passage it matched, when suggesting for a whole book */ from?: string }

export interface CorrelateSources {
  map: () => MapData; quests: () => QuestBook; library: () => Library; links: () => Links;
  /** What NPCs said unprompted in each room (overheard), as evidence of that room. */
  heard?(): Map<string, string[]>;
}

/** Which kinds of thing are worth connecting to which. */
const PARTNERS: Record<DocKind, DocKind[]> = {
  passage: ['quest', 'question', 'room'],
  quest: ['passage', 'room', 'question'],
  room: ['passage', 'quest', 'question'],
  question: ['passage', 'room', 'quest'],
};

const flat = (t: string) => t.replace(/\s+/g, ' ').trim();

export class Correlator {
  /**
   * The documents, kept from one build to the next: a document whose text hasn't changed keeps its words and names
   * (working those out for everything was the slow part, and it grew with every write-up, quest and book), and the
   * indexes below are updated by what changed rather than rebuilt.
   */
  private docs = new Map<string, Doc & { norm: string }>();
  private stale = true;
  /** The known names as of the last build (a change to them touches only the documents mentioning what came or went). */
  private names = new Set<string>();
  /** Which documents have each word / name (so a match is looked for only among those sharing one); a set's size is how many. */
  private byTerm = new Map<string, Set<Doc>>();
  private byName = new Map<string, Set<Doc>>();
  private df = { get: (t: string) => this.byTerm.get(t)?.size };
  private nameDf = { get: (n: string) => this.byName.get(n)?.size };

  constructor(private s: CorrelateSources) {}

  /** Something changed: brought up to date on next use. */
  invalidate() { this.stale = true; }

  private build() {
    const fresh = new Map<string, { kind: DocKind; title: string; text: string }>();
    const add = (ref: string, kind: DocKind, title: string, text: string) => fresh.set(ref, { kind, title, text });
    const rooms = this.s.map().rooms;
    const nameSet = new Set<string>();
    const addName = (n?: string) => { const t = normName(n ?? ''); if (t.length >= 4 && t.split(' ').length <= 5 && !/^\d+$/.test(t)) nameSet.add(t); };

    const heard = this.s.heard?.() ?? new Map<string, string[]>();
    for (const r of Object.values(rooms)) {
      const f = (r.findings ?? []).map(x => `${x.item}: ${x.description}`).join('\n');
      const said = (heard.get(r.id) ?? []).join('\n');
      if (!r.summary && !f && !textOf(r, 'interest') && !said) continue; // nothing learnt there beyond the description
      add(`room:${r.id}`, 'room', roomTitle(r), [r.short ?? '', r.desc, r.summary ?? '', f, textOf(r, 'interest') ?? '', said].join('\n'));
      for (const x of r.findings ?? []) if (x.kind === 'npc' || x.kind === 'item' || x.kind === 'feature') addName(x.item);
    }
    const qb = this.s.quests();
    for (const q of qb.all) {
      add(`quest:${q.id}`, 'quest', qb.label(q), [q.name ?? '', ...q.hints.map(h => h.text), q.summary ?? '', ...q.leads.map(l => `${l.text} ${l.evidence ?? ''}`)].join('\n'));
      addName(q.name);
    }
    for (const b of this.s.library().all) {
      addName(b.title);
      for (const k of b.keywords ?? []) addName(k);
      for (const p of passages(b)) add(p.ref, 'passage', `${b.title} §${p.n}`, p.text);
    }
    const lk = this.s.links();
    for (const q of lk.questions) if (q.status === 'open') add(q.id, 'question', q.text, q.text);
    for (const l of lk.all) for (const r of [l.a, l.b]) if (refKind(r) === 'name') addName(refId(r));

    const put = (m: Map<string, Set<Doc>>, k: string, d: Doc) => { const l = m.get(k); if (l) l.add(d); else m.set(k, new Set([d])); };
    const take = (m: Map<string, Set<Doc>>, k: string, d: Doc) => { const l = m.get(k); if (l) { l.delete(d); if (!l.size) m.delete(k); } };
    const unindex = (d: Doc) => { for (const t of d.terms) take(this.byTerm, t, d); for (const n of d.names) take(this.byName, n, d); };
    // the names that came and went since the last build
    const added = [...nameSet].filter(n => !this.names.has(n)), gone = [...this.names].filter(n => !nameSet.has(n));
    this.names = nameSet;
    for (const [ref, d] of this.docs) if (!fresh.has(ref)) { unindex(d); this.docs.delete(ref); }
    for (const [ref, x] of fresh) {
      const old = this.docs.get(ref);
      if (old && old.text === x.text) {
        old.kind = x.kind; old.title = x.title;
        for (const n of gone) if (old.names.delete(n)) take(this.byName, n, old);
        for (const n of added) if (old.norm.includes(` ${n} `)) { old.names.add(n); put(this.byName, n, old); }
        continue;
      }
      if (old) unindex(old);
      const norm = normName(x.text);
      const d: Doc & { norm: string } = { ref, ...x, terms: new Set(), names: new Set(), norm: ` ${norm} ` };
      for (const t of terms(d.text)) if (t.length >= 4 && !/^\d+$/.test(t)) d.terms.add(t);
      // known names (up to five words) in the text: every run of one to five words, looked up
      const w = norm.split(' ');
      for (let i = 0; i < w.length; i++) {
        let run = '';
        for (let k = 0; k < 5 && i + k < w.length; k++) { run = k ? `${run} ${w[i + k]}` : w[i]; if (nameSet.has(run)) d.names.add(run); }
      }
      for (const t of d.terms) put(this.byTerm, t, d);
      for (const n of d.names) put(this.byName, n, d);
      this.docs.set(ref, d);
    }
    this.stale = false;
  }

  private all(): Map<string, Doc & { norm: string }> { if (this.stale) this.build(); return this.docs; }

  /** A short label for any ref (also refs that aren't documents, like books and names). */
  title(ref: string): string {
    const id = refId(ref);
    switch (refKind(ref)) {
      case 'room': { const r: Room | undefined = this.s.map().rooms[id]; return r ? roomTitle(r) : `room ${id}`; }
      case 'quest': { const q = this.s.quests().get(id); return q ? this.s.quests().label(q) : `quest ${id}`; }
      case 'book': return this.s.library().get(id)?.title ?? `book ${id}`;
      case 'passage': { const b = this.s.library().get(id.replace(/#\d+$/, '')); return b ? `${b.title} §${id.split('#')[1]}` : id; }
      case 'question': return this.s.links().question(ref)?.text ?? ref;
      case 'name': return id;
      default: return ref;
    }
  }

  /** Does this ref point at something that exists? */
  exists(ref: string): boolean {
    const id = refId(ref);
    switch (refKind(ref)) {
      case 'room': return !!this.s.map().rooms[id];
      case 'quest': return !!this.s.quests().get(id);
      case 'book': return !!this.s.library().get(id);
      case 'passage': { const b = this.s.library().get(id.replace(/#\d+$/, '')); const n = Number(id.split('#')[1]); return !!b && n >= 1 && n <= passages(b).length; }
      case 'question': return !!this.s.links().question(ref);
      case 'name': return normName(id).length >= 2;
      default: return false;
    }
  }

  /** The text of a passage (or any document). */
  text(ref: string): string | undefined { return this.all().get(ref)?.text; }

  /**
   * Likely connections for a thing (a book means all its passages), best first, leaving out pairs that
   * are already linked or were dismissed. minScore keeps out weak matches.
   */
  suggest(ref: string, opts: { limit?: number; minScore?: number } = {}): Suggestion[] {
    const docs = this.all();
    const N = docs.size || 1;
    const common = Math.max(8, N * 0.015); // a word in more than ~1.5% of everything is too common to mean anything
    // the room a book was found in is linked to it already (it's where the book is)
    const home = refKind(ref) === 'book' ? this.s.library().get(refId(ref))?.roomId : refKind(ref) === 'passage' ? this.s.library().get(refId(ref).replace(/#\d+$/, ''))?.roomId : undefined;
    const sources = refKind(ref) === 'book' ? [...docs.values()].filter(d => d.ref.startsWith(`passage:${refId(ref)}#`)) : docs.get(ref) ? [docs.get(ref)!] : [];
    const lk = this.s.links();
    const best = new Map<string, Suggestion>();
    for (const src of sources) {
      const wanted = new Set(PARTNERS[src.kind]);
      // only documents that share a name or a rare word can score at all
      const cands = new Set<Doc>();
      for (const n of src.names) if ((this.nameDf.get(n) ?? 0) <= common) for (const d of this.byName.get(n) ?? []) cands.add(d);
      for (const t of src.terms) if ((this.df.get(t) ?? 0) <= common) for (const d of this.byTerm.get(t) ?? []) cands.add(d);
      for (const d of cands) {
        if (d.ref === src.ref || !wanted.has(d.kind) || (home && d.ref === `room:${home}`)) continue;
        if (lk.between(src.ref, d.ref) || (refKind(ref) === 'book' && lk.between(ref, d.ref))) continue;
        const sharedNames = [...src.names].filter(n => d.names.has(n) && (this.nameDf.get(n) ?? 0) <= common);
        const sharedTerms = [...src.terms].filter(t => d.terms.has(t) && (this.df.get(t) ?? 0) <= common && !sharedNames.some(n => n.includes(t)));
        let score = 0;
        for (const n of sharedNames) score += 3 + Math.log(N / (this.nameDf.get(n) ?? 1));
        for (const t of sharedTerms) score += Math.log(N / (this.df.get(t) ?? 1));
        // shared names are strong evidence; without one, it takes several rare words
        const min = opts.minScore ?? 15; // about one shared name plus one rare word
        if (sharedNames.length ? score < min : (sharedTerms.length < 4 || score < min * 2)) continue;
        const prev = best.get(d.ref);
        if (prev && prev.score >= score) continue;
        // (rarest first, then alphabetical: the same however the index was built up)
        const rare = (df: { get: (k: string) => number | undefined }) => (a: string, b: string) => (df.get(a) ?? 0) - (df.get(b) ?? 0) || (a < b ? -1 : a > b ? 1 : 0);
        const shared = [...sharedNames.sort(rare(this.nameDf)), ...sharedTerms.sort(rare(this.df))].slice(0, 8);
        best.set(d.ref, { ref: d.ref, kind: d.kind, title: d.title, score: Math.round(score * 10) / 10, shared, snippet: snippetFor(d.text, shared), from: src.ref });
      }
    }
    return [...best.values()].sort((a, b) => b.score - a.score || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0)).slice(0, opts.limit ?? 8);
  }

  /** Known names that appear in a thing's text. */
  namesIn(ref: string): string[] { return [...(this.all().get(ref)?.names ?? [])]; }

  /** Every known name with where it's mentioned (the names index). */
  name(name: string): { name: string; mentions: { ref: string; title: string }[] } {
    const n = normName(name);
    const mentions = [...this.all().values()].filter(d => d.names.has(n) || d.norm.includes(` ${n} `)).map(d => ({ ref: d.ref, title: d.title }));
    return { name: n, mentions };
  }
}

function snippetFor(text: string, words: string[]): string {
  const t = flat(text);
  const low = t.toLowerCase();
  let at = -1;
  for (const w of words) { const i = low.indexOf(w.toLowerCase().slice(0, Math.max(4, w.length - 1))); if (i >= 0 && (at < 0 || i < at)) at = i; }
  if (at < 0) return t.slice(0, 200);
  const start = Math.max(0, at - 80);
  return (start ? '…' : '') + t.slice(start, start + 220) + (start + 220 < t.length ? '…' : '');
}

/**
 * Look through everything saved (books, rooms with a write-up or findings, open quests, open
 * questions) for strong matches not linked or dismissed yet, and keep them as suggestions.
 * Returns how many were added.
 */
export function scanAll(cor: Correlator, links: Links, src: { map: MapData; quests: QuestBook; library: Library }, minScore = 25): number {
  const refs = scanRefs(links, src);
  return keepFound(links, refs.flatMap(ref => cor.suggest(ref, { limit: 5, minScore }).map(s => ({ from: s.from ?? ref, s }))));
}

/** The same scan, a few things at a time, letting the window carry on between them (for the app). */
export async function scanAllAsync(cor: Correlator, links: Links, src: { map: MapData; quests: QuestBook; library: Library }, minScore = 25): Promise<number> {
  const refs = scanRefs(links, src);
  const found: { from: string; s: Suggestion }[] = [];
  let t = performance.now();
  for (const ref of refs) {
    for (const s of cor.suggest(ref, { limit: 5, minScore })) found.push({ from: s.from ?? ref, s });
    if (performance.now() - t > 30) { await new Promise(r => setTimeout(r, 0)); t = performance.now(); }
  }
  return keepFound(links, found);
}

function scanRefs(links: Links, src: { map: MapData; quests: QuestBook; library: Library }): string[] {
  return [
    ...src.library.all.map(b => `book:${b.id}`),
    ...Object.values(src.map.rooms).filter(r => r.summary || r.findings?.length).map(r => `room:${r.id}`),
    ...src.quests.all.filter(q => q.status !== 'solved').map(q => `quest:${q.id}`),
    ...links.questions.filter(q => q.status === 'open').map(q => q.id),
  ];
}

function keepFound(links: Links, found: { from: string; s: Suggestion }[]): number {
  return links.batch(() => {
    let n = 0;
    for (const { from, s } of found) {
      if (links.between(from, s.ref)) continue;
      links.add({ a: from, b: s.ref, kind: 'related', shared: s.shared, status: 'suggested', by: 'auto' });
      n++;
    }
    return n;
  });
}
