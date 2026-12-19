// A session log turned back into what the game sent, in order, for the replay (see REPLAY.md).
//
// Each session leaves three files (main.ts SessionLog):
//   <stamp>.raw       every byte the game sent, telnet and GMCP included, exactly as it came
//   <stamp>.gmcp.log  each GMCP message with the time it arrived
//   <stamp>.log       the text as shown, with every command sent written in as "\n>>> <command>\n"
// The raw file gives the true order of text, prompts and GMCP (the same parser reads it as read the socket). The
// GMCP log gives the times: the n-th GMCP message in the raw file is its n-th line. The text log gives the commands
// and where in the text they were sent. Nothing here is judged: the three are only laid over each other.
//
// What isn't in any of them: when each line of text arrived. Text between two prompts came together, so each such
// stretch takes the time of the first GMCP message in it; a stretch with none is placed evenly between its
// neighbours. A fight replayed this way is marked as such (FightRecord.limited).

import { TelnetParser, Negotiator, TextStream } from './telnet';
import type { TelnetEvent } from '../shared/types';

export type ReplayEvent = { t: number; ev: TelnetEvent | { type: 'sent'; line: string } };
export interface SessionEvents {
  events: ReplayEvent[];
  /** How it went, for the replay's report. */
  gmcp: number; gmcpTimed: number; sent: number; lines: number;
  /** Characters of the text log that didn't line up with the raw text (0 when the two agree throughout). */
  misaligned: number;
}

const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
const INSERT = /^\n(>>>|###) /;

/** A session's start, from its files' name ("2026-12-19-00-11-37": UTC, as SessionLog stamps it). */
export function sessionStart(stamp: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-(\d{2})/.exec(stamp);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
}

export function sessionEvents(raw: Buffer, gmcpLog: string, textLog: string, start: number, encoding: 'utf-8' | 'latin1' = 'utf-8'): SessionEvents {
  // 1. the raw bytes, through the same parser as the socket's
  type Item = { ev: ReplayEvent['ev']; t?: number };
  const items: Item[] = [];
  const text = new TextStream(encoding);
  const neg = new Negotiator({
    write: () => {},
    echo: on => items.push({ ev: { type: 'echo', serverEchoes: on } }),
    gmcp: (pkg, data) => items.push({ ev: { type: 'gmcp', pkg, data } }),
    gmcpEnabled: () => items.push({ ev: { type: 'gmcpEnabled' } }),
  }, { name: 'ScottMud', version: 'replay', gmcpSupports: [] });
  const parser = new TelnetParser({
    data: b => { const s = text.decode(b); if (s) items.push({ ev: { type: 'text', text: s } }); },
    prompt: () => items.push({ ev: { type: 'prompt' } }),
    command: (c, o) => neg.onCommand(c, o),
    sub: (o, p) => neg.onSub(o, p),
  });
  parser.feed(raw);

  // 2. the GMCP log's times, one a message, in order
  const times = gmcpLog.split('\n').filter(Boolean).map(l => Date.parse(l.slice(0, l.indexOf(' '))));
  const gm = items.filter(i => i.ev.type === 'gmcp');
  const timed = gm.length === times.length;
  if (timed) gm.forEach((i, k) => { if (Number.isFinite(times[k])) i.t = times[k]; });

  // 3. the commands sent, from the text log: walked alongside the raw text, each "\n>>> …\n" that isn't the game's is one
  const out: Item[] = [];
  let i = 0, misaligned = 0, sent = 0, lost = false;
  const L = textLog;
  const pending: Item[] = []; // commands sent at the end of a piece of text: they go after the prompt that follows it
  const insertAt = (s: string, j: number): string | null | undefined => {
    const m = INSERT.exec(L.slice(i, i + 5));
    if (!m || s.startsWith(L.slice(i, i + 5), j)) return undefined;
    const end = L.indexOf('\n', i + 1);
    const line = L.slice(i + 5, end < 0 ? L.length : end);
    i = end < 0 ? L.length : end + 1;
    return m[1] === '>>>' ? line : null;
  };
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    if (it.ev.type !== 'text') {
      out.push(it);
      // (a command sent once the text stopped: after its prompt, before anything the game sent next)
      if (pending.length && items[k + 1]?.ev.type !== 'prompt') out.push(...pending.splice(0));
      continue;
    }
    if (pending.length) out.push(...pending.splice(0));
    const full = it.ev.text, s = stripAnsi(full);
    if (lost) { out.push(it); continue; }
    // (positions are counted in the stripped text; a command falling inside this piece splits it there, which can only
    // be between whole lines' worth of what was shown, so the colours are left with the first part)
    let j = 0, from = 0;
    const cut: { at: number; line: string }[] = [];
    while (j < s.length) {
      const ins = insertAt(s, j);
      if (ins !== undefined) { if (ins !== null) cut.push({ at: j, line: ins }); continue; }
      if (L[i] === s[j]) { i++; j++; continue; }
      // out of step (an escape sequence split across two reads was written to the log unstripped): find the place again
      const probe = s.slice(j, j + 16), near = L.indexOf(probe, i);
      if (probe.length >= 4 && near >= 0 && near - i < 400) { misaligned += near - i; i = near; continue; }
      misaligned++; j++;
      if (misaligned > 20000) { lost = true; break; }
    }
    if (!cut.length || full !== s) { out.push(it); for (const c of cut) { pending.push({ ev: { type: 'sent', line: c.line } }); sent++; } }
    else {
      for (const c of cut) {
        if (c.at > from) out.push({ ev: { type: 'text', text: s.slice(from, c.at) } });
        out.push({ ev: { type: 'sent', line: c.line } }); sent++; from = c.at;
      }
      if (from < s.length) out.push({ ev: { type: 'text', text: s.slice(from) } });
    }
    // commands written right after this text
    for (;;) { const ins = insertAt('', 0); if (ins === undefined) break; if (ins !== null) { pending.push({ ev: { type: 'sent', line: ins } }); sent++; } }
    if (pending.length && items[k + 1]?.ev.type !== 'prompt') out.push(...pending.splice(0));
  }
  out.push(...pending.splice(0));

  // 4. times: each stretch up to a prompt takes its first GMCP message's; one with none, evenly between its neighbours
  const segOf: number[] = []; let seg = 0;
  for (const it of out) { segOf.push(seg); if (it.ev.type === 'prompt') seg++; }
  const segT: (number | undefined)[] = new Array(seg + 1).fill(undefined);
  out.forEach((it, k) => { if (it.t !== undefined && segT[segOf[k]] === undefined) segT[segOf[k]] = it.t; });
  let prevK = -1, prevT = start;
  for (let k = 0; k <= seg; k++) {
    if (segT[k] === undefined) continue;
    for (let m = prevK + 1; m < k; m++) segT[m] = prevT + ((segT[k]! - prevT) * (m - prevK)) / (k - prevK);
    prevK = k; prevT = segT[k]!;
  }
  for (let m = prevK + 1; m <= seg; m++) segT[m] = prevT;
  let last = start;
  const events = out.map((it, k) => { last = Math.max(last, it.t ?? segT[segOf[k]] ?? last); return { t: Math.round(last), ev: it.ev }; });
  return {
    events, gmcp: gm.length, gmcpTimed: timed ? gm.length : 0, sent, misaligned,
    lines: events.reduce((n, e) => n + (e.ev.type === 'text' ? (e.ev.text.match(/\n/g)?.length ?? 0) : 0), 0),
  };
}
