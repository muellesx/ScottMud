// Where the player has walked Scar on the map, ahead of the game: the blue dot.
//
// It used to be worked out afresh for every draw, from the room the game had him in and the commands it hadn't answered
// yet, so any slip in pairing answers with commands (a prompt lost, a room late, a room sent twice) moved the dot and
// the map with it, back and then on again. Here the dot has a place of its own. A step moves it at once; the game's
// answers only tick the steps off behind it. It is moved by the game in two cases alone: the game put him somewhere the
// steps don't go (turned back at one, fled, carried off), and then once, when everything sent has been answered; or
// nothing was waiting and he is simply elsewhere (a ship, a portal, following someone).

/** A step whose answer never came: given up on. */
export const STEP_LIMIT = 20_000;
/** An answer with no room in it, and nothing said: the room may be a moment behind its prompt. */
const LATE_ROOM = 1200;

interface Step { id: number; to: string | null; at: number; answered?: boolean }

export class Lead {
  private at: string | null = null;
  private steps: Step[] = [];
  /** The game's room when last looked at. */
  private seen: string | null = null;
  /** The game has said something the steps don't fit: no more steps on trust until it's settled. */
  private off = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  /**
   * @param here the room the game has him in
   * @param known whether a room is on the map
   * @param changed the dot, or what's waiting behind it, changed
   */
  constructor(private here: () => string | null, private known: (id: string) => boolean, private changed: () => void) {}

  /** The room the blue dot is in. */
  get room(): string | null { this.sync(); return this.at; }
  /** Steps are still waiting for the game: he's ahead of it. */
  get ahead(): boolean { this.sync(); return this.steps.length > 0; }
  /** A step went where the map can't say (unexplored, or through what may be shut): only the game can. */
  get unsure(): boolean { this.sync(); return this.steps.some(s => !s.to); }
  /** The game turned him back, or took him elsewhere: waiting for the rest of its answers. */
  get turnedBack(): boolean { this.sync(); return this.off; }

  /** A step sent. `to`: the room it leads to from the dot's, or null when that's for the game to say. */
  sent(id: number, to: string | null) {
    this.sync();
    if (this.off || this.steps.some(s => !s.to)) to = null;
    this.steps.push({ id, to, at: Date.now() });
    if (to) this.at = to;
    this.wait(STEP_LIMIT);
    this.changed();
  }

  /** The game put him in a room (its `here`), in answer to step `id` if it's known which. */
  arrived(id?: number) {
    const cur = this.here();
    const mine = id === undefined ? -1 : this.steps.findIndex(s => s.id === id);
    if (mine < 0 && cur === this.seen) return; // (the room he's in, shown again; or one taken in already: sync)
    this.seen = cur;
    if (!this.steps.length) { this.moveTo(cur); return; }
    let i = mine >= 0 && (!this.steps[mine].to || this.steps[mine].to === cur) ? mine : this.steps.findIndex(s => s.to === cur);
    if (i < 0 && mine < 0) i = this.steps.findIndex(s => !s.to); // (an unsure step, answered by a room no command was credited with)
    if (i >= 0) {
      const found = !this.steps[i].to; // (where an unsure step went, now known)
      this.steps.splice(0, i + 1);
      if (found) { if (!this.steps.length) this.at = cur; } else this.off = false;
    } else { this.steps.splice(0, mine + 1); this.off = true; }
    this.settle(0);
    this.changed();
  }

  /** The game answered step `id` with no room. `said`: it gave a reason (else its room may only be late). */
  refused(id: number, said: boolean) {
    this.sync();
    const s = this.steps.find(x => x.id === id);
    if (!s) return;
    s.answered = true;
    if (s.to) this.off = true;
    this.settle(said ? 0 : LATE_ROOM);
    this.changed();
  }

  /** Nothing sent before counts (cut off). */
  reset() { this.steps = []; this.seen = this.here(); this.moveTo(this.seen); }

  private moveTo(id: string | null) {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const was = this.at;
    this.steps = []; this.off = false; this.at = id;
    if (was !== id) this.changed();
  }
  /** Everything answered: the dot is where the game says (it nearly always is already). */
  private settle(grace: number) {
    if (this.steps.some(s => !s.answered)) { this.wait(STEP_LIMIT); return; }
    if (!this.steps.length || !grace || this.at === this.here()) this.moveTo(this.here());
    else this.wait(grace);
  }
  private wait(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.moveTo(this.here()); }, ms);
    (this.timer as unknown as { unref?: () => void }).unref?.();
  }
  /** The game's room changed with no word of it (the map edited, undone, walked offline), or the dot's is gone. */
  private sync() {
    if (this.here() !== this.seen) this.arrived();
    if (this.at && !this.known(this.at)) this.moveTo(this.here());
  }
}
