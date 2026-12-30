// Full-text search over the whole map: room names, descriptions, findings, write-ups, notes and
// the recorded game text. BM25 ranking with per-field weights; results grouped by room.
// "quoted phrases" must appear exactly; -word excludes.

import { textOf } from './roomfacts';
import type { MapData } from './mapper';
import type { TranscriptEntry } from '../shared/types';

export type Field = 'name' | 'description' | 'finding' | 'summary' | 'notes' | 'game text';

interface Doc { roomId: string; field: Field; label: string; text: string; terms: Map<string, number>; len: number }

export interface Match { field: Field; label: string; snippet: string }
export interface RoomHit { roomId: string; score: number; matches: Match[] }

const WEIGHT: Record<Field, number> = { name: 3, finding: 2.5, notes: 2, summary: 1.5, description: 1.2, 'game text': 1 };
/** Words that say nothing about where or what: never worth searching the map for. */
const GENERIC = new Set(['very', 'some', 'luck', 'might', 'able', 'find', 'need', 'want', 'know', 'think', 'come', 'look', 'seem', 'just', 'like', 'much', 'many', 'more', 'most', 'only', 'also', 'here', 'there', 'where', 'what', 'when', 'which', 'would', 'could', 'should', 'with', 'your', 'about', 'rare', 'good', 'great', 'little', 'small', 'large', 'thing', 'something', 'someone', 'please', 'thank', 'help', 'quest', 'task', 'says', 'tell', 'ask', 'said']);
const STOP = new Set('a an and are as at be but by for from has have he her his i in into is it its of on or she that the their there they this to was were will with you your'.split(' '));

/** Lowercase words, light stemming so "keys"/"key", "carved"/"carve" meet. */
export function terms(text: string): string[] {
  const out: string[] = [];
  for (const w of text.toLowerCase().match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? []) {
    if (w.length < 2 || STOP.has(w)) continue;
    out.push(stem(w.replace(/'s$/, '')));
  }
  return out;
}

function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ied')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && w.endsWith('ie')) return w.slice(0, -2) + 'y'; // ("zombie" meets "zombies")
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('es') && /(?:sh|ch|x|z|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

function snippet(text: string, words: string[], phrases: string[], width = 160): string {
  const low = text.toLowerCase();
  let at = -1;
  for (const p of phrases) { at = low.indexOf(p); if (at >= 0) break; }
  if (at < 0) for (const w of words) {
    const re = new RegExp(`\\b${w.replace(/[^a-z0-9]/g, '')}`, 'i');
    const m = re.exec(text);
    if (m) { at = m.index; break; }
  }
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
  if (text.length <= width) return flat(text);
  if (at < 0) at = 0;
  const start = Math.max(0, at - Math.floor(width / 3));
  return (start > 0 ? '…' : '') + flat(text.slice(start, start + width)) + (start + width < text.length ? '…' : '');
}

export class MapSearch {
  private docs: Doc[] = [];
  private df = new Map<string, number>();
  private avgLen: Record<string, number> = {};
  private dirty = true;

  constructor(private map: () => MapData, private transcripts: () => TranscriptEntry[]) {}

  /** Call when the map or transcripts change; the index rebuilds on the next search. */
  invalidate() { this.dirty = true; }

  private add(roomId: string, field: Field, label: string, text: string) {
    if (!text?.trim()) return;
    const ts = terms(text);
    const tf = new Map<string, number>();
    for (const t of ts) tf.set(t, (tf.get(t) ?? 0) + 1);
    this.docs.push({ roomId, field, label, text, terms: tf, len: ts.length || 1 });
  }

  private rebuild() {
    this.docs = [];
    const rooms = this.map().rooms;
    for (const r of Object.values(rooms)) {
      this.add(r.id, 'name', 'room name', r.name);
      if (r.short) this.add(r.id, 'name', 'short description', r.short);
      { const why = textOf(r, 'interest'); if (why) this.add(r.id, 'finding', 'flagged as interesting', why); }
      this.add(r.id, 'description', 'description', r.desc);
      this.add(r.id, 'summary', 'write-up', r.summary ?? '');
      this.add(r.id, 'notes', 'your notes', r.notes ?? '');
      for (const f of r.findings ?? []) this.add(r.id, 'finding', `${f.kind === 'hidden_exit' ? 'hidden exit' : f.kind}: ${f.item}`, `${f.item}. ${f.description}`);
    }
    for (const e of this.transcripts()) if (rooms[e.roomId]) this.add(e.roomId, 'game text', `> ${e.cmd}`, e.reply);
    this.df = new Map();
    const lens: Record<string, number[]> = {};
    for (const d of this.docs) {
      for (const t of d.terms.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      (lens[d.field] ??= []).push(d.len);
    }
    this.avgLen = Object.fromEntries(Object.entries(lens).map(([f, l]) => [f, l.reduce((a, b) => a + b, 0) / l.length]));
    this.dirty = false;
  }

  /**
   * The words of a piece of text worth searching for: ones that appear somewhere on the map, but
   * not everywhere (rarest first). "The black lotus … near the lake" gives lake, lotus-if-known…,
   * not black, need or find.
   */
  keyTerms(text: string, limit = 5, exceptRoom?: string): string[] {
    if (this.dirty) this.rebuild();
    const cand = [...new Set(terms(text))].filter(t => t.length >= 4 && !GENERIC.has(t));
    // in how many rooms (other than the one the text came from) each word appears
    const rooms = new Map<string, Set<string>>(cand.map(t => [t, new Set<string>()]));
    const all = new Set<string>();
    for (const d of this.docs) {
      all.add(d.roomId);
      if (d.roomId === exceptRoom) continue;
      for (const t of cand) if (d.terms.has(t)) rooms.get(t)!.add(d.roomId);
    }
    const max = Math.max(6, all.size * 0.12);
    return cand.map(t => [t, rooms.get(t)!.size] as const).filter(([, n]) => n > 0 && n <= max)
      .sort((a, b) => a[1] - b[1]).slice(0, limit).map(([t]) => t);
  }

  search(query: string, limit = 10): RoomHit[] {
    if (this.dirty) this.rebuild();
    const phrases = [...query.matchAll(/"([^"]+)"/g)].map(m => m[1].toLowerCase().replace(/\s+/g, ' ').trim()).filter(Boolean);
    const rest = query.replace(/"[^"]*"/g, ' ');
    const excluded = new Set(terms(rest.split(/\s+/).filter(w => w.startsWith('-')).map(w => w.slice(1)).join(' ')));
    const words = [...new Set([...terms(rest.split(/\s+/).filter(w => !w.startsWith('-')).join(' ')), ...phrases.flatMap(p => terms(p))])].filter(w => !excluded.has(w));
    if (!words.length && !phrases.length) return [];
    const N = this.docs.length || 1, k1 = 1.2, b = 0.75;
    const byRoom = new Map<string, { score: number; docs: { d: Doc; s: number }[]; excluded: boolean; phraseOk: Set<string> }>();
    for (const d of this.docs) {
      let s = 0;
      for (const w of words) {
        const tf = d.terms.get(w);
        if (!tf) continue;
        const idf = Math.log(1 + (N - (this.df.get(w) ?? 0) + 0.5) / ((this.df.get(w) ?? 0) + 0.5));
        s += idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * d.len / (this.avgLen[d.field] || 1)));
      }
      const low = phrases.length ? d.text.toLowerCase().replace(/\s+/g, ' ') : '';
      const hasPhrases = phrases.filter(p => low.includes(p));
      const hasExcluded = [...excluded].some(w => d.terms.has(w));
      if (s <= 0 && !hasPhrases.length && !hasExcluded) continue;
      const r = byRoom.get(d.roomId) ?? { score: 0, docs: [], excluded: false, phraseOk: new Set<string>() };
      if (hasExcluded) r.excluded = true;
      hasPhrases.forEach(p => r.phraseOk.add(p));
      if (s > 0 || hasPhrases.length) { s = (s + hasPhrases.length * 3) * WEIGHT[d.field]; r.score += s; r.docs.push({ d, s }); }
      byRoom.set(d.roomId, r);
    }
    const hits: RoomHit[] = [];
    for (const [roomId, r] of byRoom) {
      if (r.excluded || r.phraseOk.size < phrases.length || !r.docs.length) continue;
      // Rooms matching more of the query words rank higher than rooms matching one word many times.
      const covered = new Set(r.docs.flatMap(x => words.filter(w => x.d.terms.has(w))));
      const coverage = words.length ? covered.size / words.length : 1;
      const matches = r.docs.sort((a, b2) => b2.s - a.s).slice(0, 3)
        .map(x => ({ field: x.d.field, label: x.d.label, snippet: snippet(x.d.text, words, phrases) }));
      hits.push({ roomId, score: r.score * (0.5 + coverage), matches });
    }
    return hits.sort((a, b2) => b2.score - a.score).slice(0, limit);
  }
}
