// Conversations with other players, cut out of the room's noise. In a busy square, what Scar and the people
// he's talking with say and do is a handful of lines among passers-by, shouts, carts and birds; this keeps
// just those lines, one conversation per stretch of talk in one room, for /maintain to read and file: what
// was learnt (advice, places, items) as lore, what happened (gifts, help, offers) on the people's files.
//
// A conversation opens when Scar says something in a room or a player (not an NPC) speaks there; it takes in
// what the people in it say, what they do (emotes, giving things), and what Scar says and does to them. It
// closes when Scar leaves the room or nobody has spoken for five minutes. One with no one else speaking, or
// fewer than three things said, isn't kept. Kept in conversations.json.

import { SPEECH_RE } from './players';

export interface ConvLine { at: string; text: string; /** who: the speaker or doer ('' for a line about someone else) */ who: string }

export interface Conversation {
  id: string;
  roomId?: string;
  roomName?: string;
  start: string;
  end: string;
  /** Everyone else in it (their names, or descriptions if not introduced), and their ids in the Codex's Players. */
  people: string[];
  personIds: string[];
  lines: ConvLine[];
  /** Read and filed by /maintain: when, and its summary. */
  filed?: { at: string; summary: string };
}

export interface ConversationsData { version: 1; list: Conversation[]; next: number }

/** Someone speaking: a person (a player or maybe one: their label and id), or null (an NPC, or Scar himself). */
export type PersonLookup = (who: string) => { label: string; id?: string } | null;

const IDLE_MS = 5 * 60_000;
const KEEP = 400;
const now = () => new Date().toISOString();

/** "You say: hello" / "You ask Yanvar: …" / "You say to Floki: …" / "You exclaim: …" */
const SELF_SPEECH = /^You ((?:[a-z]+ly )?(?:say|ask|exclaim|reply|whisper|shout|sing|mutter|murmur|answer|cry|yell)(?: to [^:]+)?(?: [A-Z][a-z']+)?):\s*(.+)$/;
const COMES_GOES = /^(?:An?|The)?\s*[\w' -]+? (?:arrives|leaves|has arrived|enters|appears|disappears|rides|flies|walks|wanders|stumbles|follows|is leaving)\b/i;

export class Conversations {
  data: ConversationsData;
  private open: Conversation | null = null;
  private lastSpoke = 0;
  /** Who's speaking: a person (player or maybe one) or not (an NPC, Scar). */
  person: PersonLookup = () => null;
  /** Scar's name. */
  self: () => string = () => 'Scar';
  clock: () => string = now;

  constructor(raw: unknown, private notify: () => void = () => {}) {
    const d = raw as Partial<ConversationsData> | null;
    this.data = { version: 1, list: Array.isArray(d?.list) ? d!.list : [], next: Number(d?.next) || 1 };
  }

  get all() { return this.data.list; }
  find(id: string) { return this.all.find(c => c.id === id); }
  /** The conversation going on right now, if any. */
  get current() { return this.open; }

  private join(c: Conversation, who: { label: string; id?: string }) {
    if (!c.people.includes(who.label)) c.people.push(who.label);
    if (who.id && !c.personIds.includes(who.id)) c.personIds.push(who.id);
  }

  private start(roomId?: string, roomName?: string): Conversation {
    const t = this.clock();
    const c: Conversation = { id: `c${this.data.next++}`, roomId, roomName, start: t, end: t, people: [], personIds: [], lines: [] };
    this.data.list.push(c);
    if (this.data.list.length > KEEP) this.data.list.splice(0, this.data.list.length - KEEP);
    this.open = c;
    return c;
  }

  private add(c: Conversation, who: string, text: string) {
    const t = this.clock();
    c.lines.push({ at: t, who, text });
    c.end = t;
  }

  /** Close the open conversation; dropped if nobody else spoke or too little was said. */
  close() {
    const c = this.open;
    if (!c) return;
    this.open = null;
    const me = this.self();
    const said = c.lines.filter(l => l.who && SPEECH_RE.test(l.text) || SELF_SPEECH.test(l.text));
    const others = said.filter(l => l.who !== me);
    if (!others.length || said.length < 3) this.data.list = this.all.filter(x => x !== c);
    this.notify();
  }

  /** Scar is somewhere else now: the conversation (if any) is over. */
  moved(roomId?: string) { if (this.open && this.open.roomId !== roomId) this.close(); }

  /** Called now and then: a conversation nobody has spoken in for a while is over. */
  tick() { if (this.open && Date.parse(this.clock()) - this.lastSpoke > IDLE_MS) this.close(); }

  /** A line of game text, in the room Scar is in. True when it was part of a conversation. */
  line(raw: string, roomId?: string, roomName?: string): boolean {
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    if (!l) return false;
    if (this.open && this.open.roomId !== roomId) this.close();
    const me = this.self();
    const t = Date.parse(this.clock());

    // Scar talking (to the room or someone in it)
    const ss = SELF_SPEECH.exec(l);
    if (ss) {
      const c = this.open ?? this.start(roomId, roomName);
      this.add(c, me, l);
      this.lastSpoke = t;
      this.notify();
      return true;
    }

    // someone talking: a person opens or joins the conversation; an NPC's patter isn't part of it
    const sp = SPEECH_RE.exec(l);
    if (sp && !/\btells you$/.test(sp[3])) {
      const who = this.person(sp[1] ?? sp[2]);
      if (!who) return false;
      const c = this.open ?? this.start(roomId, roomName);
      this.join(c, who);
      this.add(c, who.label, l);
      this.lastSpoke = t;
      this.notify();
      return true;
    }

    const c = this.open;
    if (!c || COMES_GOES.test(l)) return false;
    // what the people in it do: "Yanvar gives you many little blue berries.", "Yanvar smiles happily.", "The
    // stocky thoughtful female hobbit nods solemnly." (and anyone handing Scar something joins it)
    const lead = /^(?:The ([a-z][\w' -]+?)|([A-Z][a-z']+)) [a-z]+s?\b/.exec(l);
    if (lead) {
      const who = this.person(lead[1] ?? lead[2]);
      if (who && (c.people.includes(who.label) || /\bgives? you\b/.test(l))) { this.join(c, who); this.add(c, who.label, l); this.notify(); return true; }
    }
    // what Scar does to them: "You thank Yanvar gratefully.", "You wave happily in Yanvar's direction.", and
    // things he's given ("You give …")
    if (/^You\b/.test(l) && c.people.some(p => p.length > 2 && new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(l))) { this.add(c, me, l); this.notify(); return true; }
    return false;
  }

  /** /maintain read and filed it: its summary. */
  file(id: string, summary: string): Conversation {
    const c = this.find(id);
    if (!c) throw new Error(`No conversation ${id}. list_conversations shows them.`);
    c.filed = { at: this.clock(), summary: summary.trim() };
    this.notify();
    return c;
  }

  /** Someone's id changed (two files merged): their conversations follow. */
  remapPerson(fromId: string, toId: string, label?: string) {
    for (const c of this.all) {
      const i = c.personIds.indexOf(fromId);
      if (i < 0) continue;
      c.personIds = [...new Set(c.personIds.map(x => x === fromId ? toId : x))];
      if (label && !c.people.includes(label)) c.people.push(label);
    }
    this.notify();
  }
}

/** Lore: what someone told Scar about the world (advice, where to find things, what items do), with who said it. */
export interface LoreEntry {
  id: string;
  topic: string;
  text: string;
  /** The things, places and people it's about (for finding it again): "strange moss", "Raumdor". */
  about: string[];
  /** Who said it, and the conversation it came from. */
  saidBy?: string;
  conversation?: string;
  at: string;
  /** A player's word, not the game's: may be wrong or out of date. */
  hearsay?: boolean;
}

export interface LoreData { version: 1; list: LoreEntry[]; next: number }

export class Lore {
  data: LoreData;
  constructor(raw: unknown, private notify: () => void = () => {}) {
    const d = raw as Partial<LoreData> | null;
    this.data = { version: 1, list: Array.isArray(d?.list) ? d!.list : [], next: Number(d?.next) || 1 };
  }
  get all() { return this.data.list; }

  /** Save (or, with the same topic and words, update) an entry. */
  save(e: Omit<LoreEntry, 'id' | 'at'>): LoreEntry {
    const topic = e.topic.trim(), text = e.text.trim();
    if (!topic || !text) throw new Error('Lore needs a topic and the text.');
    const same = this.all.find(x => x.topic.toLowerCase() === topic.toLowerCase() && x.text === text);
    if (same) return same;
    const x: LoreEntry = { id: `l${this.data.next++}`, at: new Date().toISOString(), ...e, topic, text, about: [...new Set(e.about.map(a => a.trim()).filter(Boolean))] };
    this.data.list.push(x);
    this.notify();
    return x;
  }

  search(q: string): LoreEntry[] {
    const words = q.toLowerCase().split(/\s+/).filter(w => w.length > 2);
    if (!words.length) return [...this.all];
    return this.all.filter(x => { const hay = [x.topic, x.text, ...x.about, x.saidBy ?? ''].join(' ').toLowerCase(); return words.some(w => hay.includes(w)); });
  }

  remove(id: string): boolean { const n = this.all.length; this.data.list = this.all.filter(x => x.id !== id); if (n !== this.all.length) { this.notify(); return true; } return false; }
}
