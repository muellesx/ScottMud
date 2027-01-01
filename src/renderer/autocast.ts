/**
 * The skills that go by themselves in a fight: each special attack spell and combat Song of Power is a toggle on the
 * skill bar, and those that are on take turns. A spell and a song can't be under way together ("You are too busy casting
 * a spell to vibrato.", and the other way about: Scar's fight of 2026-12-31), so one goes at a time, the next the moment
 * the last lands. A spell must recover between casts (prismatic spray: about 15 s) and Vibrato needn't, so a spell that's
 * ready goes first and the songs fill the time it recovers in.
 */
export interface AutoSkill { id: string; kind: 'spell' | 'song'; ready: boolean; /** When it last went (ms; 0: not yet). */ last: number }

/** What goes now, of the toggles that are on: a ready spell before any song, and the one that has waited longest. */
export function nextAuto(on: AutoSkill[]): AutoSkill | null {
  const ready = on.filter(x => x.ready).sort((a, b) => (a.kind === b.kind ? a.last - b.last : a.kind === 'spell' ? -1 : 1));
  return ready[0] ?? null;
}

/** The toggles as he left them, kept from fight to fight and over a restart. */
export class Toggles {
  private set: Record<string, boolean>;
  /** @param fresh what one he has never touched is */
  constructor(private store: { getItem(k: string): string | null; setItem(k: string, v: string): void }, private key: string, private fresh: (id: string) => boolean) {
    try { this.set = JSON.parse(store.getItem(key) ?? '{}') ?? {}; } catch { this.set = {}; }
  }
  on(id: string): boolean { return this.set[id] ?? this.fresh(id); }
  flip(id: string): boolean { const v = !this.on(id); this.set[id] = v; this.store.setItem(this.key, JSON.stringify(this.set)); return v; }
}

/** How long a song the game refused is left before it's tried again: longer each time in a row. */
export const songRestMs = (refusals: number) => Math.min(120_000, 15_000 * 2 ** Math.max(0, refusals - 1));
