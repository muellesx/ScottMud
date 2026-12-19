// The quest library, organised by zone: each zone (Sparkle, …) has its quest orb and the orb's
// commands, and every quest belongs to one zone. Quests carry their hints and leads connecting
// them to rooms, NPCs, items or clues on the map, with the evidence. Built by Claude ("discover
// quests" at an orb, and while describing rooms) and kept in quests.json.
//
// Quest ids are readable and unique across zones: "sparkle-17" is quest 17 in Sparkle.

import { terms } from './search';

export type QuestStatus = 'unsolved' | 'solved' | 'in_progress' | 'unknown';
export type LeadKind = 'room' | 'npc' | 'item' | 'clue' | 'step' | 'note';
export const LEAD_KINDS: LeadKind[] = ['room', 'npc', 'item', 'clue', 'step', 'note'];
export const QUEST_STATUSES: QuestStatus[] = ['unsolved', 'in_progress', 'solved', 'unknown'];

export interface QuestLead {
  id: string;
  kind: LeadKind;
  text: string;
  roomId?: string;
  roomName?: string;
  /** Exact game wording that supports this lead, and the command that produced it. */
  evidence?: string;
  source?: string;
  by: 'claude' | 'player';
  at: string;
}

export interface Quest {
  /** "<zone>-<number>" (or "<zone>-<name>" for quests without a number). */
  id: string;
  zone: string;
  /** How the orb lists it (e.g. "3"), so a re-listing updates the same quest. */
  number?: string;
  name?: string;
  /** A short stand-in name (about 30 characters) while the real one hasn't been revealed. */
  alias?: string;
  status: QuestStatus;
  orbRoomId?: string;
  orbRoomName?: string;
  /** The orb's own line for this quest, exactly as listed. */
  listing?: string;
  hints: { text: string; at: string; source?: string }[];
  /** Claude's current understanding: what the quest seems to need and where to start. */
  summary?: string;
  leads: QuestLead[];
  /** What stands in the way right now (not strong enough, a skill not learnt…). Empty or missing: not blocked. */
  blocked?: Blocker[];
  created: string;
  updated: string;
}

/**
 * Something that stops Scar doing a quest for now. Each says what kind of thing it is, so ScottMud can
 * notice when it may have changed (his strength went up, he learnt a skill at a guild, levelled up,
 * the quest it waits on got solved…) and call the quest out to be looked at again.
 */
export type BlockKind = 'stat' | 'skill' | 'level' | 'race' | 'guild' | 'item' | 'money' | 'quest' | 'access' | 'other';
export const BLOCK_KINDS: BlockKind[] = ['stat', 'skill', 'level', 'race', 'guild', 'item', 'money', 'quest', 'access', 'other'];
export const BLOCK_LABEL: Record<BlockKind, string> = {
  stat: 'Stat', skill: 'Skill', level: 'Level', race: 'Race', guild: 'Guild', item: 'Item', money: 'Money', quest: 'Another quest', access: 'Can\'t get in', other: 'Other',
};
export interface Blocker {
  id: string;
  kind: BlockKind;
  /** Which one, where it matters: the stat ("strength"), the skill ("climb"), the item, the quest id it waits on. */
  what?: string;
  /** In plain words: what Scar can't do yet and why ("too weak to lift the boulder"). */
  reason: string;
  /** The game's own words that showed it, and the command. */
  evidence?: string;
  source?: string;
  /** Scar's measure of it then ("weak", "apprentice"), to see it change. */
  baseline?: string;
  by: 'claude' | 'player';
  at: string;
  /** Something that may have changed it since: look again. */
  recheck?: { why: string; at: string };
}

export interface Zone {
  /** Slug, e.g. "sparkle". */
  id: string;
  name: string;
  orb?: string;
  orbRoomId?: string;
  orbRoomName?: string;
  /** How to use the orb: the commands to list quests and ask for hints, word for word. */
  usage?: string;
  notes?: string;
  listedAt?: string;
}

/**
 * A quest solved: what the game said around the moment (Genesis's quest experience going up). Kept
 * word for word, since later quests can ask for phrases, names or passwords given at another's end.
 * `questId` is the quest it belongs to, once known.
 */
export interface Completion {
  id: string;
  at: string;
  roomId?: string;
  roomName?: string;
  /** Quest experience since login after it ("great"), as the game put it. */
  amount?: string;
  text: string;
  questId?: string;
  /** Caught as it happened, or recovered from the session logs. */
  how: 'live' | 'log';
}

export interface QuestData { version: 2; zones: Record<string, Zone>; quests: Record<string, Quest>; completions?: Completion[] }

export const emptyQuests = (): QuestData => ({ version: 2, zones: {}, quests: {} });

export interface QuestInput {
  quest_id?: string;
  zone?: string;
  number?: string;
  name?: string;
  alias?: string;
  status?: string;
  listing?: string;
  hint?: string;
  summary?: string;
  orbRoom?: { id: string; name: string };
  source?: string;
}

const now = () => new Date().toISOString();
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
export const slug = (s: string) => s.trim().toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'unknown';

// ------------------------------------------------------------------ migration from v1 (no zones)
interface V1Quest extends Omit<Quest, 'zone'> { area?: string }
interface V1Data { version: 1; quests: Record<string, V1Quest>; sources?: Record<string, { roomId: string; roomName: string; orb: string; usage: string; notes?: string; listedAt: string }> }

/** v1 kept the zone only as free text ("area") and used ids like "q27": give every quest a zone and a readable id. */
export function migrateQuests(raw: unknown): QuestData {
  const d = raw as Partial<QuestData> | V1Data | null;
  if (!d || typeof d !== 'object') return emptyQuests();
  if (d.version === 2) return { ...emptyQuests(), ...(d as QuestData) };
  if (d.version !== 1) return emptyQuests();
  const v1 = d as V1Data;
  const out = emptyQuests();
  const quests = Object.values(v1.quests ?? {});
  // The zone each orb room covers: the area most of its quests were filed under.
  const orbZone = new Map<string, string>();
  for (const src of Object.values(v1.sources ?? {})) {
    const areas = quests.filter(q => q.orbRoomId === src.roomId && q.area).map(q => q.area!);
    const name = mostCommon(areas) ?? src.roomName;
    orbZone.set(src.roomId, name);
    const z: Zone = { id: slug(name), name, orb: src.orb, orbRoomId: src.roomId, orbRoomName: src.roomName, usage: src.usage, notes: src.notes, listedAt: src.listedAt };
    out.zones[z.id] = z;
  }
  for (const q of quests) {
    const zoneName = q.area ?? (q.orbRoomId ? orbZone.get(q.orbRoomId) : undefined) ?? 'Unknown';
    const zid = slug(zoneName);
    if (!out.zones[zid]) out.zones[zid] = { id: zid, name: zoneName };
    const id = uniqueId(out, zid, q.number, q.name);
    const { area: _area, ...rest } = q;
    out.quests[id] = { ...rest, id, zone: zid, leads: q.leads.map((l, i) => ({ ...l, id: `${id}.${i + 1}` })) };
  }
  return out;
}

function mostCommon(xs: string[]): string | undefined {
  const c = new Map<string, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function uniqueId(d: QuestData, zone: string, number?: string, name?: string): string {
  const base = `${zone}-${number?.trim() ? slug(number) : name?.trim() ? slug(name) : 'quest'}`;
  let id = base;
  for (let n = 2; d.quests[id]; n++) id = `${base}-${n}`;
  return id;
}

// ------------------------------------------------------------------ the book
export class QuestBook {
  data: QuestData;
  /** Quests flagged to look at again from inside the book (the quest they wait on got solved). */
  onRecheck: (why: string, quests: Quest[]) => void = () => {};

  constructor(data: unknown, private onChange: () => void = () => {}) {
    this.data = migrateQuests(data);
  }

  get all(): Quest[] { return Object.values(this.data.quests); }
  get zones(): Zone[] { return Object.values(this.data.zones).sort((a, b) => a.name.localeCompare(b.name)); }
  get(id: string): Quest | undefined { return this.data.quests[id]; }
  inZone(zoneId: string): Quest[] { return this.all.filter(q => q.zone === zoneId); }

  /** A zone by id or name (case-insensitive). */
  zone(ref: string | undefined): Zone | undefined {
    if (!ref?.trim()) return undefined;
    return this.data.zones[ref.trim()] ?? this.data.zones[slug(ref)] ?? this.zones.find(z => norm(z.name) === norm(ref));
  }

  /** The zone whose orb is in this room. */
  zoneAtOrb(roomId: string | undefined): Zone | undefined {
    return roomId ? this.zones.find(z => z.orbRoomId === roomId) : undefined;
  }

  /** Finds the zone for a new or updated quest, creating it when a name is given. */
  private resolveZone(input: QuestInput, existing?: Quest): Zone {
    if (input.zone?.trim()) {
      const z = this.zone(input.zone);
      if (z) return z;
      const nz: Zone = { id: slug(input.zone), name: input.zone.trim() };
      this.data.zones[nz.id] = nz;
      return nz;
    }
    if (existing) return this.data.zones[existing.zone];
    const atOrb = this.zoneAtOrb(input.orbRoom?.id);
    if (atOrb) return atOrb;
    throw new Error(`Which zone is this quest in? Pass "zone" (e.g. "Sparkle"). Known zones: ${this.zones.map(z => z.name).join(', ') || 'none yet'}.`);
  }

  /** Finds the quest this input is about: by id, then by zone + number, then by zone + name. */
  find(input: QuestInput): Quest | undefined {
    if (input.quest_id) return this.data.quests[input.quest_id];
    const z = this.zone(input.zone) ?? this.zoneAtOrb(input.orbRoom?.id);
    const pool = z ? this.inZone(z.id) : this.all;
    const num = input.number?.trim();
    if (num && z) { const hit = pool.find(q => q.number === num); if (hit) return hit; }
    if (input.name?.trim()) {
      const named = pool.filter(q => q.name && norm(q.name) === norm(input.name!));
      if (named.length === 1) return named[0];
    }
    return undefined;
  }

  /** Creates or updates a quest. Hints are added (never replaced); other fields overwrite when given. */
  save(input: QuestInput): { quest: Quest; created: boolean } {
    if (input.quest_id && !this.data.quests[input.quest_id]) throw new Error(`No quest with id "${input.quest_id}". Leave quest_id out (and give zone + number) to create one.`);
    let q = this.find(input);
    const created = !q;
    const zone = this.resolveZone(input, q);
    if (!q) {
      if (!input.number?.trim() && !input.name?.trim()) throw new Error('A new quest needs a number (as the orb lists it) or a name.');
      const id = uniqueId(this.data, zone.id, input.number, input.name);
      q = { id, zone: zone.id, status: 'unknown', hints: [], leads: [], created: now(), updated: now() };
      this.data.quests[id] = q;
    }
    if (input.number?.trim()) q.number = input.number.trim();
    if (input.name?.trim()) q.name = input.name.trim();
    if (input.alias?.trim()) q.alias = input.alias.trim().slice(0, 40);
    if (input.status && (QUEST_STATUSES as string[]).includes(input.status)) {
      const was = q.status;
      q.status = input.status as QuestStatus;
      if (was !== 'solved' && q.status === 'solved') this.solvedNow(q);
    }
    if (input.listing?.trim()) q.listing = input.listing.trim();
    if (input.summary?.trim()) q.summary = input.summary.trim();
    if (!q.orbRoomId) {
      const orb = zone.orbRoomId ? { id: zone.orbRoomId, name: zone.orbRoomName ?? '' } : input.orbRoom;
      if (orb) { q.orbRoomId = orb.id; q.orbRoomName = orb.name; }
    }
    const hint = input.hint?.trim();
    if (hint && !q.hints.some(h => norm(h.text) === norm(hint))) q.hints.push({ text: hint, at: now(), source: input.source });
    q.updated = now();
    this.onChange();
    return { quest: q, created };
  }

  /** Records a zone's quest orb and how to use it. */
  saveZone(z: { zone: string; orb: string; usage: string; notes?: string; roomId: string; roomName: string }): Zone {
    if (!z.zone.trim()) throw new Error('zone is required (e.g. "Sparkle").');
    const existing = this.zone(z.zone);
    const zone: Zone = { ...(existing ?? { id: slug(z.zone), name: z.zone.trim() }), orb: z.orb, usage: z.usage, notes: z.notes ?? existing?.notes, orbRoomId: z.roomId, orbRoomName: z.roomName, listedAt: now() };
    this.data.zones[zone.id] = zone;
    this.onChange();
    return zone;
  }

  /** Adds a lead. The same kind + room + text again replaces the earlier one (newer evidence wins). */
  addLead(questId: string, lead: Omit<QuestLead, 'id' | 'at'>): QuestLead {
    const q = this.data.quests[questId];
    if (!q) throw new Error(`No quest with id "${questId}".`);
    if (!lead.text.trim()) throw new Error('The lead needs some text.');
    const same = q.leads.findIndex(l => l.kind === lead.kind && l.roomId === lead.roomId && norm(l.text) === norm(lead.text));
    const nextNo = 1 + Math.max(0, ...q.leads.map(l => Number(l.id.split('.').pop()) || 0));
    const full: QuestLead = { ...lead, text: lead.text.trim(), id: same >= 0 ? q.leads[same].id : `${q.id}.${nextNo}`, at: now() };
    if (same >= 0) q.leads[same] = full; else q.leads.push(full);
    q.updated = now();
    this.onChange();
    return full;
  }

  removeLead(questId: string, leadId: string): boolean {
    const q = this.data.quests[questId];
    if (!q) return false;
    const n = q.leads.length;
    q.leads = q.leads.filter(l => l.id !== leadId);
    if (q.leads.length === n) return false;
    q.updated = now();
    this.onChange();
    return true;
  }

  forRoom(roomId: string): { quest: Quest; leads: QuestLead[] }[] {
    const out: { quest: Quest; leads: QuestLead[] }[] = [];
    for (const q of this.all) {
      const leads = q.leads.filter(l => l.roomId === roomId);
      if (leads.length) out.push({ quest: q, leads });
    }
    return out;
  }

  /** Rooms deleted or merged on the map: keep leads and orbs pointing at the surviving room. */
  remapRoom(fromId: string, toId: string | null, toName?: string) {
    let changed = false;
    for (const q of this.all) {
      for (const l of q.leads) {
        if (l.roomId === fromId) { if (toId) { l.roomId = toId; l.roomName = toName ?? l.roomName; } else delete l.roomId; changed = true; }
      }
      if (q.orbRoomId === fromId) { if (toId) { q.orbRoomId = toId; q.orbRoomName = toName ?? q.orbRoomName; } else delete q.orbRoomId; changed = true; }
    }
    for (const z of this.zones) {
      if (z.orbRoomId === fromId) { if (toId) { z.orbRoomId = toId; z.orbRoomName = toName ?? z.orbRoomName; } else delete z.orbRoomId; changed = true; }
    }
    if (changed) this.onChange();
  }

  /** Word search over zone, names, hints, listings, summaries and leads. */
  search(query: string, limit = 10): { quest: Quest; score: number; matched: string[] }[] {
    const want = [...new Set(terms(query))];
    if (!want.length) return [];
    const scored = this.all.map(q => {
      const fields: [string, number][] = [
        [`${q.name ?? ''} ${q.alias ?? ''}`, 3], [q.hints.map(h => h.text).join(' '), 2.5], [q.listing ?? '', 2], [q.summary ?? '', 1.5],
        [this.data.zones[q.zone]?.name ?? q.zone, 1.5], [q.leads.map(l => `${l.text} ${l.roomName ?? ''} ${l.evidence ?? ''}`).join(' '), 1],
        [this.completionsFor(q.id).map(c => c.text).join(' '), 2],
      ];
      let score = 0;
      const matched: string[] = [];
      for (const w of want) {
        let best = 0;
        for (const [text, weight] of fields) if (terms(text).includes(w)) best = Math.max(best, weight);
        if (best) { score += best; matched.push(w); }
      }
      return { quest: q, score: score * (matched.length / want.length), matched };
    }).filter(x => x.score > 0);
    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  // ---------------------------------------------------------------- completions
  get completions(): Completion[] { return this.data.completions ?? []; }
  completionsFor(questId: string): Completion[] { return this.completions.filter(c => c.questId === questId); }

  /** Save a quest's completion; with a quest, it's attached and the quest marked solved. */
  addCompletion(c: Omit<Completion, 'id'>): Completion {
    const list = (this.data.completions ??= []);
    // the same moment recovered twice (live and from the log): keep one
    const dup = list.find(x => Math.abs(Date.parse(x.at) - Date.parse(c.at)) < 20_000);
    if (dup) { if (c.questId && !dup.questId) this.attachCompletion(dup.id, c.questId); return dup; }
    let n = list.length + 1;
    while (list.some(x => x.id === `done-${n}`)) n++;
    const done: Completion = { ...c, id: `done-${n}`, questId: c.questId && this.data.quests[c.questId] ? c.questId : undefined };
    list.push(done);
    if (done.questId) this.markSolved(done.questId);
    this.onChange();
    return done;
  }

  attachCompletion(id: string, questId: string | null): Completion {
    const c = this.completions.find(x => x.id === id);
    if (!c) throw new Error(`No completion "${id}".`);
    if (questId && !this.data.quests[questId]) throw new Error(`No quest with id "${questId}".`);
    c.questId = questId ?? undefined;
    if (questId) this.markSolved(questId);
    this.onChange();
    return c;
  }

  private markSolved(questId: string) {
    const q = this.data.quests[questId];
    if (q && q.status !== 'solved') { q.status = 'solved'; q.updated = now(); this.solvedNow(q); }
  }

  /** A quest got solved: quests waiting on it are worth another look. */
  private solvedNow(q: Quest) {
    const why = `"${this.label(q)}" is solved now`;
    const qs = this.flagRecheck(b => b.kind === 'quest' && !!b.what && (b.what === q.id || norm(b.what) === norm(q.name ?? '') || norm(b.what) === norm(this.label(q))), why);
    if (qs.length) this.onRecheck(why, qs);
  }

  /** Completions whose text has these words (all of them), newest first. */
  searchCompletions(query: string, limit = 5): Completion[] {
    const want = [...new Set(terms(query))];
    if (!want.length) return [];
    return this.completions.filter(c => { const t = terms(c.text); return want.every(w => t.includes(w)); }).reverse().slice(0, limit);
  }

  // ---------------------------------------------------------------- blockers
  isBlocked(q: Quest): boolean { return q.status !== 'solved' && !!q.blocked?.length; }
  /** Blocked, but something has changed that may have cleared it. */
  needsRecheck(q: Quest): boolean { return this.isBlocked(q) && q.blocked!.some(b => !!b.recheck); }

  block(questId: string, b: Omit<Blocker, 'id' | 'at'>): Blocker {
    const q = this.data.quests[questId];
    if (!q) throw new Error(`No quest with id "${questId}".`);
    if (!b.reason.trim()) throw new Error('Say what blocks it (reason).');
    if (!(BLOCK_KINDS as string[]).includes(b.kind)) throw new Error(`kind must be one of: ${BLOCK_KINDS.join(', ')}.`);
    const list = (q.blocked ??= []);
    // the same kind of thing again (same stat, skill, item…) replaces the earlier one
    const same = list.findIndex(x => x.kind === b.kind && norm(x.what ?? '') === norm(b.what ?? '') && (b.what || norm(x.reason) === norm(b.reason)));
    const nextNo = 1 + Math.max(0, ...list.map(x => Number(x.id.split('#').pop()) || 0));
    const full: Blocker = { ...b, reason: b.reason.trim(), what: b.what?.trim() || undefined, id: same >= 0 ? list[same].id : `${q.id}#b${nextNo}`, at: now() };
    if (same >= 0) list[same] = full; else list.push(full);
    q.updated = now();
    this.onChange();
    return full;
  }

  /** Clear one blocker (or all of them, with no id): it can be done now. */
  unblock(questId: string, blockerId?: string): number {
    const q = this.data.quests[questId];
    if (!q?.blocked?.length) return 0;
    const n = q.blocked.length;
    q.blocked = blockerId ? q.blocked.filter(b => b.id !== blockerId) : [];
    if (!q.blocked.length) delete q.blocked;
    const gone = n - (q.blocked?.length ?? 0);
    if (gone) { q.updated = now(); this.onChange(); }
    return gone;
  }

  /** Looked again: still blocked (the recheck flag goes, the blocker stays, with the new measure). */
  stillBlocked(questId: string, blockerId?: string, baseline?: string) {
    const q = this.data.quests[questId];
    for (const b of q?.blocked ?? []) if (!blockerId || b.id === blockerId) { delete b.recheck; if (baseline) b.baseline = baseline; }
    if (q) { q.updated = now(); this.onChange(); }
  }

  /** Flag every open blocker that `hit` picks as worth another look, saying why. Returns the quests newly flagged. */
  flagRecheck(hit: (b: Blocker, q: Quest) => boolean, why: string): Quest[] {
    const out: Quest[] = [];
    let changed = false;
    for (const q of this.all) {
      if (!this.isBlocked(q)) continue;
      let fresh = false, any = false;
      for (const b of q.blocked!) if (hit(b, q)) { if (!b.recheck) fresh = true; b.recheck = { why, at: now() }; any = true; }
      if (fresh) out.push(q); // (already flagged ones just get the newer reason)
      if (any) changed = true;
    }
    if (changed) this.onChange();
    return out;
  }

  zoneName(q: Quest): string { return this.data.zones[q.zone]?.name ?? q.zone; }

  /** "Sparkle #3 Dwarfheim King", or for an unnamed quest "Sparkle #17: Find the magic map…". */
  /** Give stand-in names to quests that have neither a name nor one yet. Returns how many were given. */
  applyAliases(aliases: Record<string, string>): number {
    let n = 0;
    for (const q of this.all) if (!q.name && !q.alias && aliases[q.id]) { q.alias = aliases[q.id].trim().slice(0, 40); n++; }
    if (n) this.onChange();
    return n;
  }

  /** Just the quest's name: the real one, or the stand-in until it's revealed. */
  title(q: Quest): string {
    if (q.name) return q.name;
    if (q.alias) return q.alias;
    const hint = q.hints[0]?.text;
    return hint ? (hint.length > 40 ? hint.slice(0, 37).trimEnd() + '…' : hint) : `Quest ${q.number ?? q.id}`;
  }

  label(q: Quest, withZone = true): string {
    const z = withZone ? `${this.zoneName(q)} ` : '';
    const num = q.number ? `#${q.number}` : '';
    if (q.name || q.alias) return `${z}${num}${num ? ' ' : ''}${q.name ?? q.alias}`.trim();
    const hint = q.hints[0]?.text;
    return `${z}${num}${hint ? `: ${hint.length > 70 ? hint.slice(0, 67).trimEnd() + '…' : hint}` : ` (${q.status})`}`.trim();
  }

  counts(zoneId?: string) {
    const list = zoneId ? this.inZone(zoneId) : this.all;
    const solved = list.filter(q => q.status === 'solved').length;
    return { total: list.length, solved, open: list.length - solved };
  }
}

// ------------------------------------------------------------------ progress and know-how

/** Where a quest stands: 0 not started, 1 researching (something known), 2 under way, 3 solved. */
export const STAGES = ['Not started', 'Researching', 'Under way', 'Solved'] as const;

/** The status to show: "blocked" while anything blocks it (the status underneath is kept for when it's cleared). */
export function shownStatus(q: Quest): QuestStatus | 'blocked' {
  return q.status !== 'solved' && q.blocked?.length ? 'blocked' : q.status;
}

export function questStage(q: Quest, linked = 0): number {
  if (q.status === 'solved') return 3;
  if (q.status === 'in_progress') return 2;
  return q.leads.length || linked ? 1 : 0;
}

export type StepState = 'done' | 'current' | 'todo';
/** A step lead's state, from how it's written ("Step 2 (done): …", "Step 1 (started): …"). */
export function stepState(l: QuestLead): StepState {
  const t = l.text.slice(0, 80).toLowerCase();
  if (/\((?:done|completed?|finished|solved)\)|^(?:done|completed?|finished)\b|\bstep \d+ (?:done|completed?)\b|✓/.test(t)) return 'done';
  if (/\((?:started|current|in progress|now|next)\)|^(?:started|current|next)\b/.test(t)) return 'current';
  return 'todo';
}

/** What else is known about a quest, outside its own record (from Connections). */
export interface QuestExtras {
  /** Book passages confirmed to be a hint for it or to answer it (a written guide). */
  guides: number;
  /** Other confirmed book passages about it. */
  readings: number;
  /** Rooms confirmed to be connected to it. */
  places: number;
  /** Open questions about it. */
  openQuestions: number;
  /** Someone confirmed to give the quest. */
  giverKnown: boolean;
}
export const NO_EXTRAS: QuestExtras = { guides: 0, readings: 0, places: 0, openQuestions: 0, giverKnown: false };

export interface KnowCheck { ok: boolean; label: string; points: number }
export interface Knowhow { score: number; level: 'solved' | 'none' | 'low' | 'fair' | 'good' | 'strong'; label: string; checks: KnowCheck[] }

/**
 * How likely it is that we already know enough to finish a quest (0-100): a checklist of the things
 * a solve usually needs (the orb's hint, what it's about, where it starts, who's involved, the steps,
 * the items, a written guide), each worth some points, less for questions still open.
 */
export function questKnowhow(q: Quest, x: QuestExtras = NO_EXTRAS): Knowhow {
  const n = (k: LeadKind) => q.leads.filter(l => l.kind === k).length;
  const steps = n('step'), done = q.leads.filter(l => l.kind === 'step' && stepState(l) === 'done').length;
  const startKnown = q.leads.some(l => !!l.roomId) || x.places > 0;
  const people = n('npc') + (x.giverKnown ? 1 : 0);
  const plural = (k: number, one: string, many = one + 's') => `${k} ${k === 1 ? one : many}`;
  const checks: KnowCheck[] = [
    { ok: q.hints.length > 0, label: q.hints.length ? 'The orb\'s hint' : 'No hint from the orb yet', points: 10 },
    { ok: !!q.summary, label: q.summary ? 'What it seems to need is worked out' : 'Nobody has worked out what it needs yet', points: 10 },
    { ok: startKnown, label: startKnown ? 'Where it happens is on the map' : 'Where it starts isn\'t known', points: 15 },
    { ok: people > 0, label: people ? `${plural(people, 'person', 'people')} involved known` : 'Nobody involved known yet', points: 15 },
    { ok: steps > 0, label: steps ? `${plural(steps, 'step')} worked out${done ? ` (${done} done)` : ''}` : 'No steps worked out yet', points: steps >= 2 ? 20 : 10 },
    { ok: n('item') + n('clue') > 0, label: n('item') + n('clue') ? `${plural(n('item'), 'item')}, ${plural(n('clue'), 'clue')}` : 'No items or clues found yet', points: 10 },
    { ok: x.guides > 0 || x.readings > 0, label: x.guides ? `A written guide in the library (${plural(x.guides, 'passage')})` : x.readings ? `${plural(x.readings, 'library passage')} about it` : 'Nothing in the library about it', points: x.guides ? 20 : x.readings ? 8 : 20 },
  ];
  let score = checks.reduce((s, c) => s + (c.ok ? c.points : 0), 0);
  if (x.openQuestions) {
    const minus = Math.min(15, x.openQuestions * 5);
    checks.push({ ok: false, label: `${plural(x.openQuestions, 'question')} still open`, points: -minus });
    score -= minus;
  }
  score = Math.max(0, Math.min(100, score));
  if (q.status === 'solved') return { score: 100, level: 'solved', label: 'Solved', checks };
  const level = score < 15 ? 'none' : score < 35 ? 'low' : score < 60 ? 'fair' : score < 80 ? 'good' : 'strong';
  const label = { none: 'Next to nothing known', low: 'Little known: mostly exploring', fair: 'Partly known: gaps to fill', good: 'Good: probably enough to try', strong: 'Strong: likely enough to finish' }[level];
  return { score, level, label, checks };
}
