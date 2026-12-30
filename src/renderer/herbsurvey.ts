// "Create herb run": ScottMud walks the rooms of this map that were never searched for herbs, nearest first, and
// searches each once. That settles a room (std/room/description.c search_for_herbs): "Your search reveals nothing
// special." only where no herbs grow at all; a find, or "You search everywhere, but find no herbs.", where they do.
// (That last one is only a "possible": a room with an empty list of herbs says it too. herbs.ts herbsOnlyPossible.)
// The reply marks the room (herbSearchLine, app.ts), and the rooms marked are the ones a herb run then walks.

import { yes } from './roomfacts';
import { herbsOnlyPossible } from './herbs';
import type { Room } from './mapper';

/** Never searched, and safe to walk into. (A mark the player set by hand counts as known.) */
export const needsHerbCheck = (r: Room): boolean => !r.herbs && !yes(r, 'dangerous');

export interface SurveyGame {
  /** The nearest room wanted, from where he stands (his own room first, with no steps), by safe ways only. */
  nearest(want: (r: Room) => boolean): { room: Room; path: string[] } | undefined;
  /** Walks there: 'there', 'refused' (a step didn't move him), or 'taken over' (the player stopped it or walked elsewhere). */
  walk(to: { room: Room; path: string[] }): Promise<'there' | 'refused' | 'taken over'>;
  /** One search here, and what comes of a find: done, or given up on. */
  search(room: Room): Promise<void>;
  /** Why it must stop now, if it must: a click, a fight, the connection. */
  halt(): string | null;
  hereId(): string | undefined;
}
export interface SurveyResult { checked: number; spots: Room[]; possible: Room[]; skipped: Room[]; ended: string }

/** So many rooms in a row that couldn't be reached, or gave no answer: something is wrong, so it stops. */
const FAILS_MAX = 3;
/** Rooms further than this (in steps) aren't walked to, unless he picked them himself. */
export const SURVEY_REACH = 40;

export async function herbSurvey(game: SurveyGame, zone: string | undefined, picked: Set<string> | null, onRoom: (r: SurveyResult) => void = () => {}): Promise<SurveyResult> {
  const out: SurveyResult = { checked: 0, spots: [], possible: [], skipped: [], ended: '' };
  const tried = new Set<string>();
  let fails = 0;
  const end = (why: string) => { out.ended = why; return out; };
  for (;;) {
    const stop = game.halt();
    if (stop) return end(stop);
    const next = game.nearest(r => r.zone === zone && !tried.has(r.id) && (!picked || picked.has(r.id)) && needsHerbCheck(r));
    if (!next || (!picked && next.path.length > SURVEY_REACH)) return end(picked ? 'every room you selected that can be reached is done' : 'no unchecked rooms left nearby');
    const { room } = next;
    tried.add(room.id);
    if (next.path.length) {
      const got = await game.walk(next);
      const why = game.halt();
      if (why) return end(why);
      if (got === 'taken over') return end('you took over');
      if (got === 'refused') {
        out.skipped.push(room);
        if (++fails >= FAILS_MAX) return end(`${FAILS_MAX} rooms in a row couldn't be reached`);
        continue;
      }
    }
    await game.search(room);
    if (room.herbs) {
      fails = 0;
      out.checked++;
      if (herbsOnlyPossible(room)) out.possible.push(room); else if (room.herbs.spot === 'spot') out.spots.push(room);
    } else if (!game.halt()) {
      out.skipped.push(room);
      if (++fails >= FAILS_MAX) return end(`${FAILS_MAX} searches in a row got no answer (too dark to search?)`);
    }
    onRoom(out);
    if (!game.halt() && game.hereId() !== room.id) return end('you took over');
  }
}
