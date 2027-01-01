// Rebuilding the Codex from the session logs: the main process's part (see REPLAY.md).
//
// `electron . --replay` opens the app with no connection to the game. Instead of the socket, each session's logs are
// read back (replaysource.ts) and fed to the window exactly as the game's output was: the same events, in the same
// order, through the same code. What the window then saves of the measured stores goes to a folder of its own;
// nothing in the data folder is written, nothing is sent anywhere, no picture is asked for and Claude isn't run.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { sessionEvents, sessionStart, type ReplayEvent } from './replaysource';

/** The stores rebuilt by a replay: what was measured in play. Only these are written, and only to the replay's folder. */
export const MEASURED = ['fights', 'npc-codex', 'equipment', 'xp', 'players'] as const;
/** The files the cutover takes out of the data folder (the measured stores as they were, their seeds, old backups). */
export const RETIRED = ['combat.json', 'npcs.json', 'equipment.json', 'xp.json', 'players.json', 'fights.json', 'npc-codex.json', 'combat-seed.json', 'xp-seed.json', 'permanent-seed.json'];
/** What a replay reads from the data folder as it is (never written): the map, quests, the library and the like. */
const REFERENCE = new Set(['character', 'quests', 'quest-aliases', 'library', 'guides', 'lore', 'links', 'artstyles', 'verbs', 'roomfixed', 'roomcontents', 'guild']);

export interface ReplayReport {
  at: string; sessions: number; events: number; commands: number; gmcp: number; lines: number;
  untimed: string[]; misaligned: string[]; failed: { session: string; error: string }[];
  stores: Record<string, number>;
  summary?: unknown;
}

/** ScottMud itself is running (not a replay, nor a preview): its newest session is still being written. */
export function liveRunning(): boolean {
  try {
    const ps = execFileSync('ps', ['-axo', 'command'], { encoding: 'utf8', maxBuffer: 16e6 });
    return ps.split('\n').some(l => /genesis-client\/node_modules\/electron\/dist\/Electron\.app\/Contents\/MacOS\/Electron\b/.test(l) && !/--replay|--preview|dist-replay|dist-preview/.test(l));
  } catch { return true; } // (not known: taken as running, so a session half written is never read)
}

export class Replay {
  private stamps: string[];
  private next = 0;
  readonly report: ReplayReport;
  private done = new Set<string>();
  /** wait: ScottMud may be running. Every finished session is replayed, then it waits for ScottMud to quit and replays what was played meanwhile (`--replay-wait`). */
  constructor(private dataDir: string, readonly outDir: string, private only?: string, private wait = false) {
    this.stamps = this.list();
    if (wait && liveRunning()) this.stamps.pop(); else this.wait = false; // (the newest is the one being played)
    fs.mkdirSync(outDir, { recursive: true });
    this.report = { at: new Date().toISOString(), sessions: 0, events: 0, commands: 0, gmcp: 0, lines: 0, untimed: [], misaligned: [], failed: [], stores: {} };
  }
  private list() { return fs.readdirSync(path.join(this.dataDir, 'logs')).filter(f => f.endsWith('.raw')).map(f => f.slice(0, -4)).filter(s => (!this.only || s.startsWith(this.only)) && !this.done.has(s)).sort(); }
  /** With `wait`: at the last finished session, holds until ScottMud has quit, then takes in the sessions since. */
  async ready(): Promise<void> {
    if (!this.wait || this.next < this.stamps.length) return;
    process.stdout.write('replay: caught up. Waiting for ScottMud to quit.\n');
    while (liveRunning()) await new Promise(r => setTimeout(r, 2000));
    await new Promise(r => setTimeout(r, 3000)); // (its last lines written)
    this.wait = false;
    const more = this.list();
    this.stamps.push(...more);
    process.stdout.write(`replay: ScottMud has quit: ${more.length} more session${more.length === 1 ? '' : 's'}.\n`);
  }
  get total() { return this.stamps.length; }

  /** A store as the replay starts with it: the reference ones as they are, everything else empty. */
  load(name: string): unknown {
    if (!REFERENCE.has(name)) return null;
    try { return JSON.parse(fs.readFileSync(path.join(this.dataDir, `${name}.json`), 'utf8')); } catch { return null; }
  }
  /** A store saved by the window: kept if it's one of the measured ones, else dropped. */
  save(name: string, data: unknown): void {
    if (!(MEASURED as readonly string[]).includes(name)) return;
    const file = path.join(this.outDir, `${name}.json`), tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  }

  /** The next session's events, or null when there are no more. */
  nextSession(): { stamp: string; start: number; index: number; total: number; events: ReplayEvent[] } | null {
    while (this.next < this.stamps.length) {
      const stamp = this.stamps[this.next++];
      this.done.add(stamp);
      const base = path.join(this.dataDir, 'logs', stamp);
      try {
        const start = sessionStart(stamp);
        const r = sessionEvents(fs.readFileSync(base + '.raw'), fs.readFileSync(base + '.gmcp.log', 'utf8'), fs.readFileSync(base + '.log', 'utf8'), start);
        const R = this.report;
        R.sessions++; R.events += r.events.length; R.commands += r.sent; R.gmcp += r.gmcp; R.lines += r.lines;
        if (r.gmcpTimed !== r.gmcp) R.untimed.push(stamp);
        if (r.misaligned) R.misaligned.push(`${stamp} (${r.misaligned})`);
        process.stdout.write(`replay ${this.next}/${this.stamps.length} ${stamp}: ${r.events.length} events, ${r.sent} commands\n`);
        return { stamp, start, index: this.next, total: this.stamps.length, events: r.events };
      } catch (err) {
        this.report.failed.push({ session: stamp, error: err instanceof Error ? err.message : String(err) });
        process.stdout.write(`replay ${this.next}/${this.stamps.length} ${stamp}: FAILED ${err instanceof Error ? err.message : err}\n`);
      }
    }
    return null;
  }

  /** The end: the report written beside the stores. */
  finish(summary: unknown): string {
    this.report.summary = summary;
    for (const n of MEASURED) { try { this.report.stores[n] = fs.statSync(path.join(this.outDir, `${n}.json`)).size; } catch { this.report.stores[n] = 0; } }
    const file = path.join(this.outDir, 'replay-report.json');
    fs.writeFileSync(file, JSON.stringify(this.report, null, 2));
    return file;
  }
}
