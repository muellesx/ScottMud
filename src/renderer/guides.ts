// Quest walkthroughs copied from a guide site (scripts/import-guides.py), kept in guides.json line for line as their
// authors wrote them. Each entry names the quests of ours it belongs to. ScottMud only reads them: Claude finds the one
// asked for, and ScottMud itself puts its text in the chat, so what the player reads is never retyped.

import { terms } from './search';

export interface Guide {
  /** "<page>/<title>", e.g. "earthsea/apple-quest". */
  id: string;
  title: string;
  page: string;
  /** The quest zones its page covers, e.g. ["Ansalon", "Krynn"]. */
  zones: string[];
  /** The part of the land its page files it under, e.g. "Gont". */
  section?: string;
  url: string;
  text: string;
  /** Our quests it is for; `likely`: the best match, not a certain one. */
  quests: { id: string; likely?: boolean }[];
}

export interface GuideData {
  version: 1;
  site: string;
  url: string;
  fetchedAt: string;
  entries: Guide[];
  /** The site's other pages (its own notes, links to maps). */
  pages: { id: string; url: string; text: string }[];
}

export class Guides {
  readonly data: GuideData | null;
  constructor(raw: unknown) {
    const d = raw as Partial<GuideData> | null;
    this.data = d?.version === 1 && Array.isArray(d.entries) ? { site: '', url: '', fetchedAt: '', pages: [], ...d } as GuideData : null;
  }

  get all(): Guide[] { return this.data?.entries ?? []; }
  get(id: string): Guide | undefined { return this.all.find(g => g.id === id); }

  /** The entries for a quest, the certain ones first. */
  forQuest(questId: string): { guide: Guide; likely: boolean }[] {
    return this.all.flatMap(guide => guide.quests.filter(q => q.id === questId).map(q => ({ guide, likely: !!q.likely })))
      .sort((a, b) => Number(a.likely) - Number(b.likely));
  }

  /** Entries holding the words, those with them in the title first; `zone` keeps to one land. */
  search(query: string, zone = '', limit = 20): Guide[] {
    const want = [...new Set(terms(query))], z = zone.trim().toLowerCase();
    const pool = this.all.filter(g => !z || g.page === z || g.zones.some(x => x.toLowerCase() === z));
    if (!want.length) return pool.slice(0, limit);
    return pool.map(guide => {
      const title = new Set(terms(guide.title)), rest = new Set(terms(`${guide.section ?? ''} ${guide.zones.join(' ')} ${guide.text}`));
      const hits = want.filter(w => title.has(w) || rest.has(w)).length;
      return { guide, score: (hits + 2 * want.filter(w => title.has(w)).length) * (hits / want.length) };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map(x => x.guide);
  }
}
