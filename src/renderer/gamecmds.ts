// What Genesis understands as a command: the commands every player has (from the mudlib, see
// src/shared/genesisCommands.ts), the directions, and, learnt from play, the commands rooms and objects add
// (buy, deposit, improve, enter…, which live in the unpublished domains). When nothing understands a command
// the game answers just "What?": a verb it acted on is known; one it only ever answered "What?" to isn't.
// (A room's verb is only understood there: "open jar" is "What?" with no jar about, so a verb once accepted
// stays known.)

import { GENESIS_COMMANDS, GENESIS_DIRECTIONS, type GenesisCommand } from '../shared/genesisCommands';
import type { VerbStatus } from '../shared/types';

export interface VerbsData { version: 1; accepted: Record<string, number>; rejected: Record<string, number> }

/** The verb of a command: its first word, lower case ("Kill orc" -> "kill"). */
export const verbOf = (cmd: string) => cmd.trim().split(/\s+/)[0]?.toLowerCase().replace(/[!?.,]+$/, '') ?? '';
const WHAT = /^(?:>\s*)*What\s?\?$/;

export class GameVerbs {
  data: VerbsData;
  /** Commands sent and not yet answered (each answered by the next prompt). */
  private pending: { verb: string; what: boolean }[] = [];
  constructor(raw: unknown, private changed: () => void = () => {}) {
    const d = raw as Partial<VerbsData> | null;
    this.data = { version: 1, accepted: d?.accepted ?? {}, rejected: d?.rejected ?? {} };
  }

  /** A command went to the game. */
  sent(cmd: string) {
    const v = verbOf(cmd);
    if (!/^[a-z][a-z'-]*$/.test(v) || v === this.self) return; // (a word, not a page number, a password or the login name)
    this.pending.push({ verb: v, what: false });
    if (this.pending.length > 20) this.pending.shift();
  }
  /** Scar's name, sent to log in: not a command. */
  self = 'scar';
  /** A line of game text: "What?" answers the oldest command not yet answered. */
  line(raw: string) { if (WHAT.test(raw.trim()) && this.pending.length) this.pending[0].what = true; }
  /** A prompt: the oldest command's answer is complete. */
  prompt() {
    const p = this.pending.shift();
    if (!p) return;
    const book = p.what ? this.data.rejected : this.data.accepted;
    book[p.verb] = (book[p.verb] ?? 0) + 1;
    this.changed();
  }

  /** Whether the game understands this verb: 'game' (the mudlib has it, it's a direction, or the game acted on it), 'rejected' (it only ever said "What?"), or not known either way. */
  status(verb: string): VerbStatus {
    const v = verb.toLowerCase();
    if (GENESIS_COMMANDS[v] || GENESIS_DIRECTIONS.includes(v) || this.data.accepted[v]) return 'game';
    if (this.data.rejected[v]) return 'rejected';
    return undefined;
  }

  /** Everything known about a verb, for Claude: its forms from the mudlib, and what play has shown. */
  describe(verb: string): { verb: string; known: VerbStatus; mudlib?: GenesisCommand; direction?: boolean; accepted: number; rejected: number; note: string } {
    const v = verbOf(verb);
    const m = GENESIS_COMMANDS[v];
    const accepted = this.data.accepted[v] ?? 0, rejected = this.data.rejected[v] ?? 0;
    const note = m
      ? `A command every player has (genesis-mudlib, ${m.group}). forms are parse_command patterns: %i an item, %l a living, %s any words, %w one word, [x] optional, 'x' literal. The live game may be newer than the mudlib snapshot.`
      : GENESIS_DIRECTIONS.includes(v) ? 'A direction: moves Scar if the room has that exit.'
      : accepted ? `Not in the mudlib: a command some room or object adds (it's only understood where that room or object is). The game acted on it ${accepted} time(s)${rejected ? `, said "What?" ${rejected} time(s) (where nothing offered it)` : ''}.`
      : rejected ? `The game said "What?" every time (${rejected}): not a command anywhere Scar has tried it.`
      : 'Unknown: not in the mudlib and never sent. Rooms and objects add their own commands (a shop\'s buy, a guild\'s improve); "help <topic>" in the game may say more.';
    return { verb: v, known: this.status(v), ...(m ? { mudlib: m } : {}), ...(GENESIS_DIRECTIONS.includes(v) ? { direction: true } : {}), accepted, rejected, note };
  }
}

/** Does a mudlib command take "me" as a word of its own ("introduce me to <living>")? */
export const takesMe = (verb: string) => !!GENESIS_COMMANDS[verb.toLowerCase()]?.synopsis?.some(s => /\bme\b/.test(s));
