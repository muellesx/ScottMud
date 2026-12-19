// The book library: exact copies of books, scrolls, signs-with-pages and other readable texts found
// in the game, filed by domain (Sparkle, Krynn, …) and then by subject, with the room each was found
// in. Built by Claude when the player asks it to record books, and kept in library.json. Mostly for
// Claude's own use when solving quests or looking for something, so the text is kept word for word.

import { terms } from './search';

export interface Book {
  /** "<domain>/<title>" made safe, e.g. "sparkle/a-history-of-sparkle". */
  id: string;
  title: string;
  author?: string;
  /** The domain it was found in, e.g. "Sparkle" (shown as the top level of the library). */
  domain: string;
  /** e.g. "History", "Religion", "Guilds" (the second level). */
  subject: string;
  /** A few lines on what it covers and why it might matter. */
  summary?: string;
  keywords?: string[];
  roomId?: string;
  roomName?: string;
  /** The commands that showed the text (e.g. "read book", "read page 2"). */
  source?: string;
  /** The text exactly as the game showed it, in reading order (one entry per page or command). */
  pages: string[];
  by: 'claude' | 'player';
  addedAt: string;
  updatedAt: string;
}

export interface LibraryData { version: 1; books: Book[] }

export const SUBJECTS = ['History', 'Geography & Maps', 'Peoples & Races', 'Religion & Myth', 'Magic', 'Guilds & Clubs',
  'Legends & Quests', 'Creatures', 'Guides & Rules', 'Poetry & Stories', 'Notices & Letters', 'Other'];

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'untitled';
const tidy = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();

export interface SaveBookInput {
  bookId?: string;
  title?: string;
  author?: string;
  domain?: string;
  subject?: string;
  summary?: string;
  keywords?: string[];
  roomId?: string;
  roomName?: string;
  source?: string;
  pages?: string[];
  /** Add the pages after the existing ones instead of replacing the text. */
  append?: boolean;
  by?: 'claude' | 'player';
}

export class Library {
  data: LibraryData;

  constructor(raw: unknown, private onChange: () => void = () => {}) {
    const d = raw as Partial<LibraryData> | null;
    this.data = { version: 1, books: Array.isArray(d?.books) ? d!.books : [] };
  }

  get all(): Book[] { return this.data.books; }
  get(id: string): Book | undefined { return this.all.find(b => b.id === id); }

  /** Domains in use, alphabetically, each with its subjects and books (sorted by title). */
  tree(books: Book[] = this.all): { domain: string; subjects: { subject: string; books: Book[] }[] }[] {
    const byDomain = new Map<string, Map<string, Book[]>>();
    for (const b of books) {
      const d = byDomain.get(b.domain) ?? new Map<string, Book[]>();
      byDomain.set(b.domain, d);
      d.set(b.subject, [...(d.get(b.subject) ?? []), b]);
    }
    return [...byDomain].sort(([a], [b]) => a.localeCompare(b)).map(([domain, subs]) => ({
      domain,
      subjects: [...subs].sort(([a], [b]) => a.localeCompare(b)).map(([subject, bs]) => ({ subject, books: bs.sort((x, y) => x.title.localeCompare(y.title)) })),
    }));
  }

  domains(): string[] { return [...new Set(this.all.map(b => b.domain))].sort(); }
  subjects(domain?: string): string[] { return [...new Set(this.all.filter(b => !domain || b.domain === domain).map(b => b.subject))].sort(); }
  forRoom(roomId: string): Book[] { return this.all.filter(b => b.roomId === roomId); }
  text(b: Book): string { return b.pages.join('\n\n'); }

  /** Domain and subject spelt the way earlier books spelt them (so "sparkle" files under "Sparkle"). */
  private canonical(value: string, existing: string[]): string {
    return existing.find(e => e.toLowerCase() === value.toLowerCase()) ?? value;
  }

  save(input: SaveBookInput): Book {
    const now = new Date().toISOString();
    let b = input.bookId ? this.get(input.bookId) : undefined;
    if (input.bookId && !b) throw new Error(`No book with id "${input.bookId}". list_books shows the ids.`);
    const pages = (input.pages ?? []).map(p => p.replace(/\r/g, '').replace(/\s+$/g, '')).filter(p => p.trim());
    if (!b) {
      const title = tidy(input.title), domain = tidy(input.domain);
      if (!title) throw new Error('A new book needs a title.');
      if (!domain) throw new Error('A new book needs the domain it was found in (e.g. "Sparkle").');
      if (!pages.length) throw new Error('A new book needs its text.');
      const dom = this.canonical(domain, this.domains());
      const id = `${slug(dom)}/${slug(title)}`;
      const same = this.get(id);
      if (same) b = same; // recording the same book again updates it
      else {
        b = { id, title, domain: dom, subject: this.canonical(tidy(input.subject) || 'Other', this.subjects()), pages: [], by: input.by ?? 'claude', addedAt: now, updatedAt: now };
        this.data.books.push(b);
      }
    }
    if (input.title && tidy(input.title)) b.title = tidy(input.title);
    if (input.author !== undefined) { const a = tidy(input.author); if (a) b.author = a; else delete b.author; }
    if (input.subject && tidy(input.subject)) b.subject = this.canonical(tidy(input.subject), this.subjects());
    if (input.summary !== undefined) { const s = String(input.summary).trim(); if (s) b.summary = s; else delete b.summary; }
    if (input.keywords) b.keywords = [...new Set(input.keywords.map(tidy).filter(Boolean))];
    if (input.roomId) { b.roomId = input.roomId; b.roomName = input.roomName ?? b.roomName; }
    if (input.source) b.source = input.append && b.source ? `${b.source}; ${tidy(input.source)}` : tidy(input.source);
    if (pages.length) b.pages = input.append ? [...b.pages, ...pages] : pages;
    b.updatedAt = now;
    this.onChange();
    return b;
  }

  remove(id: string): boolean {
    const n = this.all.length;
    this.data.books = this.all.filter(b => b.id !== id);
    if (this.all.length === n) return false;
    this.onChange();
    return true;
  }

  /** Rooms merged or deleted on the map. */
  remapRoom(fromId: string, toId: string | null, toName?: string) {
    let changed = false;
    for (const b of this.all) if (b.roomId === fromId) {
      if (toId) { b.roomId = toId; b.roomName = toName ?? b.roomName; } else delete b.roomId;
      changed = true;
    }
    if (changed) this.onChange();
  }

  /** Word search over titles, keywords, summaries and the full text, with a snippet from the text. */
  search(query: string, limit = 10): { book: Book; score: number; snippet: string }[] {
    const want = [...new Set(terms(query))];
    if (!want.length) return [];
    return this.all.map(b => {
      const fields: [string, number][] = [[b.title, 3], [(b.keywords ?? []).join(' '), 2.5], [`${b.subject} ${b.domain} ${b.author ?? ''}`, 1.5], [b.summary ?? '', 2], [this.text(b), 1]];
      let score = 0, hits = 0;
      for (const w of want) {
        let best = 0;
        for (const [text, weight] of fields) if (terms(text).includes(w)) best = Math.max(best, weight);
        if (best) { score += best; hits++; }
      }
      return { book: b, score: score * (hits / want.length), snippet: snippetOf(this.text(b), want) };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

/** About 240 characters of the text around the first line that mentions a search word. */
function snippetOf(text: string, want: string[]): string {
  const lines = text.split('\n');
  const i = lines.findIndex(l => terms(l).some(t => want.includes(t)));
  if (i < 0) return text.slice(0, 200).replace(/\s+/g, ' ');
  return lines.slice(Math.max(0, i - 1), i + 2).join(' ').replace(/\s+/g, ' ').slice(0, 240);
}
