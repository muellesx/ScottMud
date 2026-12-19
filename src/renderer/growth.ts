// Watching Scar grow, for quests that are blocked: when something a blocker depends on may have
// changed, the quest is flagged to be looked at again. What it watches:
//   - GMCP Char.Status: his stat words (strength "weak" → "strong"…), level, race, alignment
//   - training at a guild: "learn climb" / "improve climb" that the game accepts
//   - getting things: "You get/buy/receive …" for item blockers, coins for money ones
//   - joining a guild
// (A quest a blocker waits on being solved is caught in the quest book itself.)

import type { QuestBook, Quest, Blocker } from './quests';

export const STATS = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'discipline'];
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
/** Does a blocker's "what" name this (a stat key, a skill)? Blank matches anything of its kind. */
const names = (b: Blocker, x: string) => !b.what || norm(b.what) === norm(x) || norm(b.what).includes(norm(x)) || norm(x).includes(norm(b.what));

const LEARN_CMD = /^(?:learn|improve|train|study|practi[cs]e)\b\s*(.*)$/i;
/** The game turning a lesson down. */
const LEARN_NO = /\b(?:you (?:can(?:no|')t|cannot|are not able|don't have|do not have|lack)|not enough|no one here|there is no(?:one)?|what\s*\?|you need|isn't|is not (?:taught|available)|too (?:many|much))\b/i;
const GOT = /^You (?:get|buy|take|pick up|receive|are given|find|now have|bought)\b(.*)$/i;
const COINS = /^You (?:get|receive|withdraw|are paid|sell|find)\b.*\b(?:coins?|copper|silver|gold|platinum)\b/i;
const JOINED = /^You (?:join|have joined|are now a member of|are accepted into)\b(.*)$/i;

export class GrowthWatch {
  /** Scar's last known Char.Status (kept across sessions, so a change while away is noticed at login). */
  status: Record<string, string> = {};
  private learning: { what: string; at: number } | null = null;

  constructor(private book: () => QuestBook, private notify: (text: string, quests: Quest[]) => void, private save: (s: Record<string, string>) => void = () => {}) {}

  restore(saved: unknown) {
    if (saved && typeof saved === 'object') for (const [k, v] of Object.entries(saved as Record<string, unknown>)) if (typeof v === 'string') this.status[k] = v;
  }

  private flag(hit: (b: Blocker) => boolean, why: string) {
    const qs = this.book().flagRecheck(b => hit(b), why);
    if (qs.length) this.notify(why, qs);
  }

  /** GMCP Char.Status: the whole set at login, then whatever changed. */
  onStatus(data: unknown) {
    if (!data || typeof data !== 'object') return;
    const changes: [string, string, string][] = [];
    for (const [k0, v0] of Object.entries(data as Record<string, unknown>)) {
      const k = k0.toLowerCase(), v = String(v0).trim();
      const was = this.status[k];
      if (was !== undefined && was !== v) changes.push([k, was, v]);
      this.status[k] = v;
    }
    this.save(this.status);
    for (const [k, was, v] of changes) {
      if (STATS.includes(k)) this.flag(b => b.kind === 'stat' && names(b, k), `Scar's ${k} changed: ${was} → ${v}`);
      else if (k === 'level') this.flag(b => b.kind === 'level' || b.kind === 'stat', `Scar's level changed: ${was} → ${v}`);
      else if (k === 'race') this.flag(b => b.kind === 'race', `Scar's race changed: ${was} → ${v}`);
      else if (k === 'alignment') this.flag(b => b.kind === 'other' && /\balign|\bgood\b|\bevil\b/i.test(`${b.what ?? ''} ${b.reason}`), `Scar's alignment changed: ${was} → ${v}`);
    }
  }

  /** A lesson went through ("learn appraise enemy"): what was trained. */
  onTrained: (what: string) => void = () => {};

  /** A command the player (or Claude) sent. */
  onCommand(cmd: string) {
    const m = LEARN_CMD.exec(cmd.trim());
    this.learning = m ? { what: m[1].trim(), at: Date.now() } : this.learning && Date.now() - this.learning.at < 8000 ? this.learning : null;
  }

  /** A line from the game. */
  onLine(raw: string) {
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    if (!l) return;
    if (this.learning && Date.now() - this.learning.at < 8000) {
      const what = this.learning.what;
      this.learning = null;
      if (!LEARN_NO.test(l)) {
        // (a count of lessons per skill: rooms where that skill stood in the way become due another look)
        if (what) { const k = `trained:${norm(what)}`; this.status[k] = String((Number(this.status[k]) || 0) + 1); this.save(this.status); }
        this.flag(b => b.kind === 'skill' && (!what || names(b, what)), `Scar trained${what ? ` ${what}` : ''} at a guild`); this.onTrained(what);
      }
      return;
    }
    let m: RegExpExecArray | null;
    if ((m = GOT.exec(l))) {
      const got = norm(m[1]);
      this.flag(b => b.kind === 'item' && !!b.what && got.includes(norm(b.what)), `Scar got ${m![1].trim().replace(/\.$/, '')}`);
    }
    if (COINS.test(l)) this.flag(b => b.kind === 'money', 'Scar has more money now');
    if ((m = JOINED.exec(l))) this.flag(b => b.kind === 'guild', `Scar joined${m[1].replace(/\.$/, '')}`);
  }

  /** How many lessons Scar has had in a skill (any lesson whose name contains it, or it theirs). */
  trained(skill: string): number {
    let n = 0;
    for (const [k, v] of Object.entries(this.status)) if (k.startsWith('trained:') && (k.slice(8).includes(norm(skill)) || norm(skill).includes(k.slice(8)))) n += Number(v) || 0;
    return n;
  }

  /** Scar's measure for a new blocker of this kind ("weak", "apprentice"), to see it change later. */
  baseline(kind: string, what?: string): string | undefined {
    if (kind === 'stat' && what) { const k = STATS.find(s => norm(what).includes(s) || s.startsWith(norm(what).slice(0, 3))); return k ? this.status[k] : undefined; }
    if (kind === 'level') return this.status.level;
    if (kind === 'race') return this.status.race;
    return undefined;
  }
}
