// Rebuilds rooms' full game text from old session logs (logs/<session>.log, .raw and .gmcp.log).
// The .log has every command (">>> cmd") and the text the game sent; the .raw has the same text
// with the GMCP messages in place, so it says which room each line arrived in; the .gmcp.log gives
// each GMCP message's time. Lining the .log up against the .raw puts every command in its room.
// Genesis sends Room.Info right after the prompt that follows a move, before the new room's text,
// so a command belongs to the room the last line before it was shown in.

import type { TranscriptEntry } from '../shared/types';
import { isEvidenceCommand, isRoomTextCommand, isEmptyReply } from './transcript';

export interface SessionFiles { raw: Uint8Array; log: string; gmcp: string; encoding?: string }

interface RawLine { text: string; room: string | null; time: string | null }

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const norm = (l: string) => l.replace(/^(?:> ?)+/, '').replace(ANSI, '').trim();

/** The .raw as lines, each tagged with the room and time current when the line ended. */
export function rawLines(raw: Uint8Array, gmcpTimes: string[], encoding = 'utf-8'): RawLine[] {
  const dec = new TextDecoder(encoding === 'latin1' ? 'latin1' : 'utf-8');
  const out: RawLine[] = [];
  let room: string | null = null, time: string | null = null, k = 0;
  let partial = '';
  let chunk: number[] = [];
  const flush = () => {
    if (!chunk.length) return;
    partial += dec.decode(new Uint8Array(chunk));
    chunk = [];
    const parts = partial.split('\n');
    partial = parts.pop()!;
    for (const p of parts) out.push({ text: p.replace(/\r/g, ''), room, time });
  };
  for (let i = 0; i < raw.length; i++) {
    const b = raw[i];
    if (b !== 255) { chunk.push(b); continue; }
    const c = raw[i + 1];
    if (c === 255) { chunk.push(255); i++; continue; }
    if (c === 250) { // IAC SB … IAC SE
      let end = i + 2;
      while (end < raw.length - 1 && !(raw[end] === 255 && raw[end + 1] === 240)) end++;
      if (raw[i + 2] === 201) {
        flush();
        const msg = dec.decode(raw.subarray(i + 3, end));
        time = gmcpTimes[k++] ?? time;
        const m = /^room\.info\s+([\s\S]*)$/i.exec(msg);
        if (m) {
          try {
            const info = JSON.parse(m[1]) as Record<string, unknown>;
            const id = info.num ?? info.id ?? info.vnum ?? info.identifier ?? info.hash;
            if (id !== undefined) room = 'g' + String(id);
          } catch { /* not JSON */ }
        }
      }
      i = end + 1;
      continue;
    }
    if (c !== undefined && c >= 251 && c <= 254) { i += 2; continue; } // WILL/WONT/DO/DONT x
    i++; // GA, EOR, NOP…
  }
  flush();
  if (partial) out.push({ text: partial.replace(/\r/g, ''), room, time });
  return out;
}

/** Times of the GMCP messages, in order (one per .gmcp.log line). */
export function gmcpTimes(gmcpLog: string): string[] {
  return gmcpLog.split('\n').map(l => /^(\d{4}-\d\d-\d\dT[\d:.]+Z)\s/.exec(l)?.[1]).filter((t): t is string => !!t);
}

/**
 * Every command sent in a known room with the game's reply, as transcript entries (by "unknown":
 * the log doesn't say who sent it). Movement, channels and status commands are left out, like live.
 */
export function replaySession(f: SessionFiles, exitsOf: (roomId: string) => string[], roomName: (roomId: string) => string): TranscriptEntry[] {
  const raw = rawLines(f.raw, gmcpTimes(f.gmcp), f.encoding).map(l => ({ ...l, n: norm(l.text) })).filter(l => l.n);
  const out: TranscriptEntry[] = [];
  let p = 0;
  let last: { room: string | null; time: string | null } = { room: null, time: null };
  let cur: { cmd: string; room: string | null; time: string | null; lines: string[] } | null = null;
  const done = () => {
    if (!cur || !cur.room) return;
    const exits = exitsOf(cur.room);
    const cmd = cur.cmd.trim();
    if (!cmd || /^\*+$/.test(cmd) || !isRoomTextCommand(cmd, exits)) return;
    const reply = cur.lines.join('\n').replace(/\n+$/, '');
    if (!reply.trim()) return;
    const minor = !isEvidenceCommand(cmd, exits) || isEmptyReply(reply);
    out.push({ roomId: cur.room, roomName: roomName(cur.room), at: cur.time ?? '', by: 'unknown', cmd, reply, fromLog: true, ...(minor ? { minor: true } : {}) });
  };
  for (const line of f.log.split('\n')) {
    if (line.startsWith('### ')) { done(); cur = null; last = { room: null, time: null }; continue; } // connected / disconnected
    if (line.startsWith('>>> ')) {
      done();
      cur = { cmd: line.slice(4), room: last.room, time: last.time, lines: [] };
      continue;
    }
    const n = norm(line);
    if (!n) continue;
    // find this line in the .raw (it's usually the very next one; other text can sit in between)
    let j = -1;
    for (let q = p; q < Math.min(raw.length, p + 400); q++) if (raw[q].n === n) { j = q; break; }
    if (j >= 0) { p = j + 1; last = { room: raw[j].room, time: raw[j].time }; }
    if (cur && cur.lines.length < 300) cur.lines.push(line.replace(/^(?:> ?)+/, '').replace(ANSI, '').trimEnd());
  }
  done();
  return out;
}

/**
 * A session in order, as the game showed it: each command and each line of game text, with the room
 * it happened in and the time (from the GMCP log; null until the first GMCP message).
 */
export function sessionStream(f: SessionFiles): { cmd?: string; line?: string; room: string | null; time: string | null; boundary?: boolean }[] {
  const raw = rawLines(f.raw, gmcpTimes(f.gmcp), f.encoding).map(l => ({ ...l, n: norm(l.text) })).filter(l => l.n);
  const out: { cmd?: string; line?: string; room: string | null; time: string | null; boundary?: boolean }[] = [];
  let p = 0;
  let last: { room: string | null; time: string | null } = { room: null, time: null };
  for (const line of f.log.split('\n')) {
    if (line.startsWith('### ')) { last = { room: null, time: null }; out.push({ boundary: true, room: null, time: null }); continue; }
    if (line.startsWith('>>> ')) { out.push({ cmd: line.slice(4), room: last.room, time: last.time }); continue; }
    const n = norm(line);
    if (!n) { out.push({ line: '', room: last.room, time: last.time }); continue; }
    let j = -1;
    for (let q = p; q < Math.min(raw.length, p + 400); q++) if (raw[q].n === n) { j = q; break; }
    if (j >= 0) { p = j + 1; last = { room: raw[j].room, time: raw[j].time }; }
    out.push({ line: line.replace(ANSI, '').trimEnd(), room: last.room, time: last.time });
  }
  return out;
}

/** Leave out entries already recorded (same room, command and first line of the reply, within 15 minutes; each recorded entry covers one). */
export function withoutDuplicates(found: TranscriptEntry[], have: TranscriptEntry[]): TranscriptEntry[] {
  const key = (e: TranscriptEntry) => `${e.roomId}\u0000${e.cmd.trim().toLowerCase()}\u0000${(e.reply.split('\n').find(l => l.trim()) ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)}`;
  const pool = new Map<string, number[]>();
  for (const e of have) { const k = key(e); pool.set(k, [...(pool.get(k) ?? []), Date.parse(e.at)]); }
  return found.filter(e => {
    const ts = pool.get(key(e));
    if (!ts?.length) return true;
    const t = Date.parse(e.at);
    let best = -1;
    ts.forEach((x, i) => { if ((isNaN(t) || isNaN(x) || Math.abs(x - t) < 15 * 60_000) && (best < 0 || Math.abs(x - t) < Math.abs(ts[best] - t))) best = i; });
    if (best < 0) return true;
    ts.splice(best, 1); // that recorded entry is used up
    return false;
  });
}
