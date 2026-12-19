// Rebuilding the Codex from the session logs: the main process's part (see REPLAY.md).
//
// `electron . --replay` opens the app with no connection to the game. Instead of the socket, each session's logs are
// read back (replaysource.ts) and fed to the window exactly as the game's output was: the same events, in the same
// order, through the same code. What the window then saves of the measured stores goes to a folder of its own;
// nothing in the data folder is written, nothing is sent anywhere, no picture is asked for and Claude isn't run.

import fs from 'node:fs';
import path from 'node:path';
import { sessionEvents, sessionStart, type ReplayEvent } from './replaysource';

/** The stores rebuilt by a replay: what was measured in play. Only these are written, and only to the replay's folder. */
export const MEASURED = ['fights', 'npc-codex', 'equipment', 'xp', 'players'] as const;
/** The files the cutover takes out of the data folder (the measured stores as they were, their seeds, old backups). */
export const RETIRED = ['combat.json', 'npcs.json', 'equipment.json', 'xp.json', 'players.json', 'fights.json', 'npc-codex.json', 'combat-seed.json', 'xp-seed.json', 'permanent-seed.json'];
/** What a replay reads from the data folder as it is (never written): the map, quests, the library and the like. */
const REFERENCE = new Set(['character', 'quests', 'quest-aliases', 'library', 'lore', 'links', 'artstyles', 'verbs', 'roomfixed', 'roomcontents', 'guild']);

export interface ReplayReport {
  at: string; sessions: number; events: number; commands: number; gmcp: number; lines: number;
  untimed: string[]; misaligned: string[]; failed: { session: string; error: string }[];
  stores: Record<string, number>;
  summary?: unknown;
}

export class Replay {
  private stamps: string[];
  private next = 0;
  readonly report: ReplayReport;
  constructor(private dataDir: string, readonly outDir: string, only?: string) {
    const dir = path.join(dataDir, 'logs');
    this.stamps = fs.readdirSync(dir).filter(f => f.endsWith('.raw')).map(f => f.slice(0, -4)).filter(s => !only || s.startsWith(only)).sort();
    fs.mkdirSync(outDir, { recursive: true });
    this.report = { at: new Date().toISOString(), sessions: 0, events: 0, commands: 0, gmcp: 0, lines: 0, untimed: [], misaligned: [], failed: [], stores: {} };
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
