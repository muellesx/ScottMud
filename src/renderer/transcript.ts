// Records the game's exact reply to every command sent in a room, whether you or Claude sent it,
// for the room's full game text (Room details → Game text). Replies worth keeping as evidence
// (examine, read, search, ask, push…) are what search and Claude use; the rest (look, glance,
// "You find no…", emotes, combat) is marked minor. Movement and global channels/status commands
// aren't recorded at all: rooms are stored by the mapper, and the rest isn't about the room.

import type { TranscriptEntry } from '../shared/types';
import { MOVEMENT_VERBS } from '../shared/types';
import { DELAYED, Delayed, verbOf, isTalkCommand, TALK_SETTLE, PAGER_RE } from './agent';

const SKIP_VERBS = new Set([
  ...MOVEMENT_VERBS, 'look', 'l', 'glance', // plain "look" repeats the room text (but "look at x" is kept)
  'say', "'", 'tell', 'reply', 'shout', 'whisper', 'yell', 'emote', ':', 'chat', 'talk',
  'who', 'score', 'sc', 'i', 'inventory', 'stats', 'skills', 'help', 'quit', 'save', 'password', 'alias', 'set', 'options',
  'kill', 'k', 'attack', 'fight', 'hit', 'backstab', 'bs', 'flee', 'wimpy', 'assist', 'follow',
]);

/** Is this command's reply worth keeping as evidence? */
export function isEvidenceCommand(cmd: string, roomExits: string[] = []): boolean {
  const c = cmd.trim().toLowerCase();
  if (!c || c.startsWith('/')) return false;
  const verb = verbOf(c);
  if ((verb === 'look' || verb === 'l') && /^l(?:ook)? (?:at|in|on|under|behind|inside) /.test(c)) return true;
  if (SKIP_VERBS.has(verb)) return false;
  if (roomExits.includes(c.replace(/\s+/g, ' '))) return false; // using an exit is movement
  return true;
}

/** Not about the room at all: moving, global channels, status and account commands. */
const NOT_ROOM_TEXT = new Set([
  ...MOVEMENT_VERBS, 'tell', 'reply', 'shout', 'chat', 'who', 'score', 'sc', 'i', 'inventory', 'stats', 'skills',
  'help', 'quit', 'save', 'password', 'alias', 'set', 'options', 'wimpy',
]);

/** Is this command's reply part of the room's game text at all? */
export function isRoomTextCommand(cmd: string, roomExits: string[] = []): boolean {
  const c = cmd.trim().toLowerCase();
  if (!c || c.startsWith('/')) return false;
  if (NOT_ROOM_TEXT.has(verbOf(c))) return false;
  return !roomExits.includes(c.replace(/\s+/g, ' '));
}

/** Replies that carry nothing: "What ?", "You find no rope.", "You bow." */
export function isEmptyReply(reply: string): boolean {
  const t = reply.trim();
  if (!t) return true;
  if (/^What \?$/.test(t) || /^You find no [^.]*\.$/.test(t)) return true;
  if (!t.includes('\n') && t.length < 50 && /^You \w+[^.]*\.$/.test(t) && !/\b(?:find|see|notice|discover|reveal)/i.test(t)) return true;
  return false;
}

interface Open { id: number; cmd: string; by: "claude" | "player"; roomId: string; roomName: string; lines: string[]; minor?: boolean; nextPage?: boolean; until?: Delayed; timer?: ReturnType<typeof setTimeout>; talk?: { quiet?: ReturnType<typeof setTimeout> } }

export class Transcriber {
  private open: Open[] = [];       // waiting for their prompt, in send order
  private delayed: Open[] = [];    // got their prompt, waiting for a delayed result (search)
  entries: TranscriptEntry[] = [];
  /** A reply that stopped at the game's "-- More --" pager: later pages are added to it. */
  private paging: Open | null = null;
  private pagerOpen = false;

  constructor(private promptRegex: () => string, private save: (e: TranscriptEntry) => void, private onAdd: (e: TranscriptEntry) => void = () => {}) {}

  load(entries: TranscriptEntry[]) { this.entries = entries; }

  /** A command was sent (id from the mapper). */
  sent(id: number, cmd: string, by: 'claude' | 'player', room: { id: string; name: string } | null, roomExits: string[]) {
    // An empty line (or "a", all the rest) while the pager is open asks for more of the same text.
    if (this.paging && this.pagerOpen && /^(?:|a|all|n|next)$/i.test(cmd.trim())) { // (an empty line, or "a": the rest at once)
      this.open.push({ id, cmd, by, roomId: '', roomName: '', lines: [], nextPage: true }); return; }
    if (this.paging) { const p = this.paging; this.paging = null; this.finishNow(p); } // anything else ("q"…) ends the paged text
    // A new command ends any conversation still being listened to.
    for (const d of this.delayed.filter(x => x.talk)) this.finish(d);
    // Claude's own "say" to an NPC is kept (the player's says are usually chat with real people).
    const claudeTalk = by === 'claude' && isTalkCommand(cmd);
    const evidence = claudeTalk || isEvidenceCommand(cmd, roomExits);
    if (id < 0 || !room || !(evidence || isRoomTextCommand(cmd, roomExits))) { this.open.push({ id, cmd, by, roomId: '', roomName: '', lines: [] }); return; }
    this.open.push({ id, cmd, by, roomId: room.id, roomName: room.name, lines: [], minor: !evidence });
    if (this.open.length > 50) this.open.shift();
  }

  line(plain: string, isPrompt: boolean) {
    const l = plain.replace(new RegExp(this.promptRegex()), '').trimEnd();
    if (PAGER_RE.test(l.trim())) { this.pagerOpen = true; return; }
    if (isPrompt) { this.pagerOpen = false; return; }
    const into = this.open[0]?.nextPage && this.paging ? this.paging.lines : this.open[0]?.lines;
    // blank lines inside a reply are kept (they separate a book's paragraphs); leading ones aren't
    if (!l.trim()) { if (into?.length && into[into.length - 1] !== '') into.push(''); return; }
    into?.push(l);
    for (const d of [...this.delayed]) {
      d.lines.push(l);
      if (d.talk) { clearTimeout(d.talk.quiet); d.talk.quiet = setTimeout(() => this.finish(d), TALK_SETTLE.quietMs); }
      else if (d.until!.end.test(l.trim())) this.finish(d);
    }
  }

  /** The game finished answering command `id`. */
  closed(id: number) {
    const i = this.open.findIndex(o => o.id === id);
    if (i < 0) return;
    const [o] = this.open.splice(0, i + 1).slice(-1);
    if (o.nextPage) { // a page of the paged text came in: wait for more, or that was the end
      if (!this.pagerOpen && this.paging) { const p = this.paging; this.paging = null; this.finishNow(p); }
      return;
    }
    if (!o.roomId) return;
    if (this.pagerOpen) { this.paging = o; return; } // stopped at "-- More --": the rest comes page by page
    if (isTalkCommand(o.cmd)) {
      // NPCs often answer after the prompt: keep collecting until they go quiet.
      o.talk = { quiet: setTimeout(() => this.finish(o), TALK_SETTLE.quietMs) };
      o.timer = setTimeout(() => this.finish(o), TALK_SETTLE.maxMs);
      this.delayed.push(o);
      return;
    }
    const d = DELAYED.find(x => o.lines.some(l => x.start.test(l.trim())));
    if (d && !o.lines.some(l => d.end.test(l.trim()))) {
      o.until = d;
      o.timer = setTimeout(() => this.finish(o), d.timeoutMs);
      this.delayed.push(o);
      return;
    }
    this.finish(o);
  }

  private finishNow(o: Open) { if (o.timer) clearTimeout(o.timer); this.delayed = this.delayed.filter(x => x !== o); this.finish(o); }

  private finish(o: Open) {
    if (o.timer) clearTimeout(o.timer);
    if (o.talk) clearTimeout(o.talk.quiet);
    if (!this.delayed.includes(o) && (o.talk || o.until)) return; // already finished
    this.delayed = this.delayed.filter(x => x !== o);
    const reply = o.lines.join('\n').replace(/\n+$/, '');
    if (!reply.trim()) return;
    const minor = o.minor || isEmptyReply(reply);
    const e: TranscriptEntry = { roomId: o.roomId, roomName: o.roomName, at: new Date().toISOString(), by: o.by, cmd: o.cmd, reply, ...(minor ? { minor: true } : {}) };
    this.entries.push(e);
    this.save(e);
    this.onAdd(e);
  }

  /**
   * Something an NPC said unprompted in a room ("The brawny salty seadog says: Many a treasure lost in
   * the great reef in Branchala Bay!"): kept as evidence of that room, like a reply, so searches and
   * /maintain see it. The same words again in the same room aren't kept twice (idle chatter repeats).
   */
  overheard(room: { id: string; name: string }, line: string): TranscriptEntry | null {
    const text = line.trim();
    if (this.entries.some(e => e.roomId === room.id && e.cmd === '(overheard)' && e.reply === text)) return null;
    const e: TranscriptEntry = { roomId: room.id, roomName: room.name, at: new Date().toISOString(), by: 'unknown', cmd: '(overheard)', reply: text };
    this.entries.push(e);
    this.save(e);
    this.onAdd(e);
    return e;
  }

  /** The evidence: what search and Claude use (minor entries left out). */
  get evidence(): TranscriptEntry[] { return this.entries.filter(e => !e.minor); }

  /** Every room's recorded replies at once (one pass, for checks over the whole map). */
  byRoom(all = false): Map<string, TranscriptEntry[]> {
    const m = new Map<string, TranscriptEntry[]>();
    for (const e of this.entries) if (all || !e.minor) { const l = m.get(e.roomId); if (l) l.push(e); else m.set(e.roomId, [e]); }
    return m;
  }

  /** A room's recorded replies: the evidence, or with all: true its full game text. */
  forRoom(roomId: string, all = false): TranscriptEntry[] { const l = this.indexed().get(roomId) ?? []; return all ? [...l] : l.filter(e => !e.minor); }
  /** The same, whole and as kept (not to be changed): for what asks about every room. */
  roomEntries(roomId: string): readonly TranscriptEntry[] { return this.indexed().get(roomId) ?? []; }
  /** Entries by room, kept up as they come in: asking about one room never reads through them all. */
  private index = new Map<string, TranscriptEntry[]>();
  private indexOf: TranscriptEntry[] | null = null;
  private indexed(): Map<string, TranscriptEntry[]> {
    if (this.indexOf !== this.entries || this.indexN > this.entries.length) { this.index.clear(); this.indexOf = this.entries; this.indexN = 0; }
    for (; this.indexN < this.entries.length; this.indexN++) { const e = this.entries[this.indexN], l = this.index.get(e.roomId); if (l) l.push(e); else this.index.set(e.roomId, [e]); }
    return this.index;
  }
  private indexN = 0;
}
