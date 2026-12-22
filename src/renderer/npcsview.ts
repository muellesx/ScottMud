// The NPCs window: the compendium of every distinct NPC met (left), and the chosen one's entry (right):
// its names and the descriptions it has worn, how it looks and what it carries, where it's been seen
// (and whether it roams), what it has said, fights with it, and notes. At the top of the list, anyone
// seen but not examined yet (needing attention: one examine tells player from NPC).

import { TITLES, TITLE_LEVELS, titleFor } from './character';
import type { Npcs, Npc } from './npcs';
import { withoutState, RANK_LABELS, spreadText, classOf, className, type StatBands } from './npcs';
import type { Person } from './players';

export interface NpcsViewDeps {
  npcs: () => Npcs;
  /** People seen but never examined (from the Codex's Players). */
  unexamined: () => Person[];
  roomName: (id: string) => string | undefined;
  showRoom: (id: string) => void;
  /** Open someone in the Players window. */
  showPerson: (id: string) => void;
  /** The domain a room is in ("Krynn", "Sparkle"): the land map it's part of, by its continent. */
  domainOf: (roomId: string) => string | undefined;
  /** The domain Scar is in now (the domain list starts on it). */
  hereDomain: () => string | undefined;
  /** The area a room is in (the mapper's), for the list's groups under a domain. */
  areaOf: (roomId: string) => string | undefined;
  /** The area Scar is in now (its group starts open). */
  hereArea: () => string | undefined;
  /** What an item sells for (a shop's quote), copper; null when no shop has quoted. */
  sellValue?: (item: string) => number | null;
  /** What an item likely sells for from its appraised worth, when no shop has quoted. */
  estimate?: (item: string) => number | null;
  /** The picture painted of one of its descriptions (in a fight), if there is one. */
  picture?: (desc: string) => Promise<string | null>;
  /** Paint that description's picture again (it was bad or wrong); resolves to the new one. */
  repaint?: (desc: string) => Promise<string | null>;
  /** What the game's arithmetic and Scar's fights make of it (for its head): see app.ts mobFacts. */
  facts?: (n: Npc) => MobFacts;
  /** The few facts ranking every mob needs (size, experience, hit points): quicker than facts. */
  rankFacts?: (n: Npc) => MobFacts;
  /** One copy's own stats, as sized up where it was met (by the description it was opened from), if it was. */
  copyStats?: (desc: string) => StatBands | null;
}

/** A mob's head: its size, what a kill is worth, what the fights showed, what it fights with. */
export interface MobFacts {
  /** The average of its stats (what a kill's experience goes by). */
  size?: { lo: number; hi: number };
  /** Combat experience a kill gives Scar. */
  xp?: { lo: number; hi: number; /** measured from the progress words (xpmeter.ts): what he gets, one standard error, the kill's worth before brutality, and the kills it rests on */ measured?: { xp: number; margin: number; raw: number; kills: number } };
  /** Scar's brutality ("stats"), and the share of a kill's experience it leaves him. */
  brute?: { word: string; keep: number };
  /** His guild's tax on experience: the rate (given, or measured with its doubt; null: not measured yet). */
  tax?: { guild: string; pct: number | null; sd?: number; readings: number; given: boolean };
  /** Its size worked back from the measured experience (when that's sharper than "compare stats"). */
  sizeFromXp?: boolean;
  /** Scar's blows at it: how many land on average to kill one (from the share of its health a blow takes), and how sure. */
  toKill?: { weapon: string; blows: number; landed: number; sure: number; how: 'fights' | 'predicted'; others: { weapon: string; blows: number; how: 'fights' | 'predicted' }[] };
  /** Its maximum hit points (and the CON that makes them), from "compare stats" and from Scar's blows at it. */
  hp?: { hp: number; margin: number; con: number; fights?: { hp: number; margin: number; blows: number; weapons: number }; compared?: { lo: number; hi: number } };
  /** Its armour class where Scar's blows land, from how often its armour stopped them. */
  acAt?: Record<string, { ac: number; blows: number }>;
  /** Its blows at Scar: the share of his health one takes, and how many have landed. */
  itsBlow?: { pct: number; landed: number };
  /** What it fights with and wears (examined, or as the fights showed). */
  wields: string[];
  wears: string[];
  /** Special moves seen. */
  specials: [string, number][];
  /** What it has shown that isn't a move ("lacks the discipline to attack"). */
  traits?: [string, number][];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** The domain list's "every domain" choice. */
const ALL = '*';
const NOWHERE = 'Nowhere on the map', NO_AREA = 'No area';

/** Mobs are ranked by experience a kill only when that experience is at least this sure. */
const RANK_SURE = 0.7;
const erf = (x: number) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
/**
 * How sure the experience a kill gives Scar is, and only that: its chance of being within 15% of the truth (its
 * spread taken as one standard deviation; a range not measured yet as an even spread over it). 0 with nothing to go on.
 * (Hit points and title have their own margins on their own figures: they don't count here.)
 */
function confidence(f: MobFacts | null | undefined): number {
  if (!f?.xp) return 0;
  const within = (v: number, sd: number) => (v > 0 && sd > 0 ? erf(0.15 * v / (sd * Math.SQRT2)) : 1);
  return f.xp.measured ? within(f.xp.measured.xp, f.xp.measured.margin) : within((f.xp.lo + f.xp.hi) / 2, (f.xp.hi - f.xp.lo) / Math.sqrt(12));
}

export class NpcsView {
  private selected: string | null = null;
  private filter: HTMLInputElement;
  /** At the top of the list: the domain whose NPCs it shows, by area beneath. */
  private domainPick: HTMLSelectElement;
  private domainBar: HTMLElement;
  private showAttention: HTMLInputElement;
  private list: HTMLElement;
  private detail: HTMLElement;
  /** Groups opened or closed by hand (the rest: the domain Scar is in open, Needs attention closed). */
  private opened = new Map<string, boolean>();

  constructor(box: HTMLElement, private d: NpcsViewDeps) {
    box.replaceChildren();
    const tools = el('div', 'pl-tools');
    this.filter = el('input'); this.filter.placeholder = 'Search names, descriptions, what they said…';
    this.filter.oninput = () => this.render();
    // (a domain picked by hand is kept; otherwise it follows Scar, the one he's in)
    this.domainPick = el('select', 'npc-domain-pick');
    this.domainPick.title = 'The domain whose NPCs are listed, by area';
    this.domainPick.onchange = () => { localStorage.setItem('npcDomain', this.domainPick.value); this.render(); };
    this.domainBar = el('div', 'npc-domain-bar');
    this.domainBar.append(el('span', 'npc-domain-label', 'Domain'), this.domainPick);
    const lab = el('label', 'muted'); this.showAttention = el('input'); this.showAttention.type = 'checkbox';
    this.showAttention.checked = localStorage.getItem('npcAttention') === 'on';
    this.showAttention.onchange = () => { localStorage.setItem('npcAttention', this.showAttention.checked ? 'on' : 'off'); this.render(); };
    lab.title = 'People seen but never examined (one examine tells player from NPC)';
    lab.append(this.showAttention, document.createTextNode(' not examined'));
    tools.append(this.filter, lab);
    const split = el('div', 'pl-split');
    this.list = el('div', 'pl-list'); this.detail = el('div', 'pl-detail');
    split.append(this.list, this.detail);
    box.append(tools, split);
  }

  /** The description it was opened from (the copy clicked in the room or a fight): its own picture is shown first. */
  private shownAs: { id: string; desc: string } | null = null;
  reveal(id: string, desc?: string) { this.selected = id; this.shownAs = desc ? { id, desc } : null; this.render(); }

  /** The domain an NPC belongs to: where it was last seen. */
  private domain(n: Npc): string { const p = n.places[n.places.length - 1]; return (p && this.d.domainOf(p.roomId)) || NOWHERE; }
  /** The area it belongs to, also where it was last seen. */
  private area(n: Npc): string { const p = n.places[n.places.length - 1]; return (p && this.d.areaOf(p.roomId)) || NO_AREA; }

  private isOpen(key: string, byDefault: boolean) { return this.opened.get(key) ?? byDefault; }

  /** A group in the tree: a heading that folds, and its rows. */
  private group(key: string, name: string, count: number, byDefault: boolean, rows: () => HTMLElement[]): HTMLElement {
    const node = el('div', 'qt-zone');
    const open = this.isOpen(key, byDefault);
    const head = el('div', 'qt-zone-head');
    head.append(el('span', 'qt-arrow', open ? '▾' : '▸'), el('span', 'qt-zone-name', name), el('span', 'qt-zone-count', String(count)));
    head.onclick = () => { this.opened.set(key, !open); this.render(); };
    node.append(head);
    if (open) { const kids = el('div', 'qt-kids'); kids.append(...rows()); node.append(kids); }
    return node;
  }

  private npcRow(N: Npcs, n: Npc, flat: boolean): HTMLElement {
    const row = el('div', `qt-quest npc-row${n.id === this.selected ? ' sel' : ''}`);
    if (flat) row.style.paddingLeft = '6px';
    const icon = el('span', 'qt-icon', N.needsReappraisal(n) ? '⟳' : n.fights.length ? '⚔' : '•');
    icon.title = N.needsReappraisal(n) ? 'Sized up before Scar\'s appraise enemy improved: compare stats again' : n.fights.length ? `Fought ${n.fights.length}×` : '';
    const gist = n.descs.length > 1 && !n.name ? `${n.descs.length} looks` : n.name ? n.descs[0] ?? n.kind : !n.descs.length && n.body ? `${n.body.split(' ').slice(0, 8).join(' ')}…` : N.roams(n) ? 'roams' : n.kind;
    const title = el('span', 'qt-title'); title.append(document.createTextNode(N.label(n)));
    const k = N.classify(n);
    if (k.cls === 'npc') title.append(el('span', 'npc-role', ` ${k.role}`));
    if (gist && gist !== N.label(n)) title.append(el('span', 'npc-gist', ` · ${gist}`));
    // (its classes by name, with how many sized-up copies in each: a lone odd one stands out)
    const cs = N.classes(n);
    if (cs.length) { const c = el('span', 'npc-class', ` · ${cs.map(x => (cs.length > 1 ? `${x.title} ${x.readings + x.fights}` : x.title)).join(', ')}`); c.title = 'Its classes: the title a player its size would hold, and how many readings and fights fell in each.'; title.append(c); }
    row.append(icon, title);
    row.onclick = () => { this.selected = n.id; this.render(); };
    return row;
  }

  /** A single card (the NPC overlay): its list is hidden, so it isn't built. */
  card = false;
  render() {
    const N = this.d.npcs();
    if (this.card && this.selected && !this.selected.startsWith('person:')) { const n = N.get(this.selected); if (n) { this.renderDetail(n); return; } }
    const q = this.filter.value.trim();
    const npcs = N.search(q).sort((a, b) => N.label(a).localeCompare(N.label(b)));
    const scrollTop = this.list.scrollTop;
    this.list.replaceChildren(this.domainBar);
    this.list.classList.add('npc-tree');
    // the domain list: each domain with NPCs in it (Scar's first), and every domain at once
    const here = this.d.hereDomain();
    const counts = new Map<string, number>();
    for (const n of N.all) { const k = this.domain(n); counts.set(k, (counts.get(k) ?? 0) + 1); }
    const domains = [...counts.keys()].sort((a, b) => Number(b === here) - Number(a === here) || Number(a === NOWHERE) - Number(b === NOWHERE) || a.localeCompare(b));
    const kept = localStorage.getItem('npcDomain');
    const pick = kept === ALL || (kept && counts.has(kept)) ? kept : here && counts.has(here) ? here : domains[0] ?? ALL;
    this.domainPick.replaceChildren(...[[ALL, `All domains (${N.all.length})`], ...domains.map(d => [d, `${d} (${counts.get(d)})`])].map(([v, t]) => { const o = el('option', undefined, t); o.value = v; return o; }));
    this.domainPick.value = pick;
    const waiting = q || !this.showAttention.checked ? [] : this.d.unexamined();
    if (!npcs.length) this.list.append(el('p', 'muted', N.all.length ? 'None match.' : 'None yet. Every NPC Scar examines (or Claude writes up) is filed here, one entry each, however its description is dressed up.'));
    // searching: every match, whatever its domain, in one list
    if (q) for (const n of npcs) this.list.append(this.npcRow(N, n, true));
    else {
      // the domain's NPCs by area (the one Scar is in first, and open), "No area" last
      const inDomain = pick === ALL ? npcs : npcs.filter(n => this.domain(n) === pick);
      const hereArea = this.d.hereArea();
      const areaKey = (n: Npc) => (pick === ALL ? `${this.domain(n)}: ${this.area(n)}` : this.area(n));
      const hereKey = pick === ALL ? `${here}: ${hereArea}` : hereArea;
      const by = new Map<string, Npc[]>();
      for (const n of inDomain) { const k = areaKey(n); (by.get(k) ?? by.set(k, []).get(k)!).push(n); }
      const last = (k: string) => Number(k.endsWith(NO_AREA) || k.startsWith(NOWHERE));
      const keys = [...by.keys()].sort((a, b) => Number(b === hereKey) - Number(a === hereKey) || last(a) - last(b) || a.localeCompare(b));
      if (!keys.length && N.all.length) this.list.append(el('p', 'muted', 'No NPCs filed in this domain yet.'));
      // within an area: NPCs by role, then mobs, then those not yet clear (each under a small heading)
      const sorted = (list: Npc[]): HTMLElement[] => {
        const ORDER = ['innkeeper', 'merchant', 'smith', 'trainer', 'healer', 'scholar', 'official', 'guard', 'citizen'];
        const sub = new Map<string, Npc[]>();
        for (const n of list) { const c = N.classify(n); const key = c.cls === 'npc' ? `NPCs · ${c.role}` : c.cls === 'mob' ? 'Mobs' : 'Not clear yet'; (sub.get(key) ?? sub.set(key, []).get(key)!).push(n); }
        const rank = (key: string) => key.startsWith('NPCs') ? ORDER.indexOf(key.slice(7)) : key === 'Mobs' ? 50 : 60;
        return [...sub.keys()].sort((a, b) => rank(a) - rank(b)).flatMap(key => [el('div', 'npc-sub', `${key} (${sub.get(key)!.length})`), ...sub.get(key)!.map(n => this.npcRow(N, n, false))]);
      };
      for (const k of keys) this.list.append(this.group(`area:${pick}:${k}`, k, by.get(k)!.length, k === hereKey || keys.length === 1, () => sorted(by.get(k)!)));
    }
    // (at the bottom, closed until opened)
    if (waiting.length) this.list.append(this.group('attention', 'Needs attention: not examined yet', waiting.length, false, () => waiting.slice(0, 60).map(p => {
      const row = el('div', `qt-quest npc-attn${this.selected === `person:${p.id}` ? ' sel' : ''}`);
      row.title = 'Seen but not examined yet: one examine tells whether it\'s a player or an NPC.';
      row.append(el('span', 'qt-icon', '?'), el('span', 'qt-title', p.name ?? p.descs[0] ?? '?'));
      row.onclick = () => { this.selected = `person:${p.id}`; this.render(); };
      return row;
    })));
    this.list.scrollTop = scrollTop;
    if (this.selected?.startsWith('person:')) {
      const p = waiting.find(x => x.id === this.selected!.slice(7));
      if (p) { this.renderPerson(p); return; }
    }
    const cur = (this.selected ? N.get(this.selected) : undefined) ?? npcs[0];
    this.renderDetail(cur);
  }

  /** Someone seen but not examined: what's known so far, in this window. */
  private renderPerson(p: Person) {
    this.detail.replaceChildren();
    this.detail.append(el('h3', 'pl-title', p.name ?? p.descs[0] ?? '?'));
    this.detail.append(el('div', 'pl-facts muted', [
      'Not examined yet: one examine ("exa <them>") tells whether it\'s a player or an NPC, and files it',
      p.descs.length > 1 ? `Seen as: ${p.descs.map(x => `"${x}"`).join(', ')}` : '',
      `Last seen ${when(p.lastSeen)}`,
    ].filter(Boolean).join(' · ')));
    this.detail.append(el('h4', 'pl-h', 'Where'));
    const rooms = [...new Map(p.sightings.filter(s => s.roomId).reverse().map(s => [s.roomId!, s])).values()].slice(0, 25);
    if (!rooms.length) this.detail.append(el('p', 'muted', 'Nowhere on the map yet.'));
    for (const s of rooms) {
      const r = el('div', 'pl-seen');
      const a = el('a', undefined, this.d.roomName(s.roomId!) ?? s.roomId!); a.href = '#'; a.onclick = e => { e.preventDefault(); this.d.showRoom(s.roomId!); };
      r.append(a, document.createTextNode(` · ${s.how} · ${when(s.at)}`));
      this.detail.append(r);
    }
    if (p.heard?.length) {
      this.detail.append(el('h4', 'pl-h', 'Heard saying'));
      for (const h of [...p.heard].reverse().slice(0, 10)) this.detail.append(el('div', 'pl-seen', `${when(h.at)} · ${h.text}`));
    }
    const b = el('button', 'small', 'Open in Players');
    b.onclick = () => this.d.showPerson(p.id);
    const row = el('div', 'pl-buttons'); row.append(b); this.detail.append(row);
  }

  /**
   * The head, like an item's: its picture on the left; to its right, the numbers that matter in big tiles (its size,
   * the experience a kill gives, how many of Scar's blows it takes, how hard it hits him, how dangerous it looks), its
   * place among every mob for experience, what it fights with and wears, its special moves, and how it looks.
   */
  private head(N: Npcs, n: Npc) {
    const f = this.d.facts?.(n);
    const head = el('div', 'eq-picture-wrap');
    const pic = el('div', 'eq-picture-side');
    head.append(pic);
    // one picture: the copy it was opened from (the one clicked), else the first of its descriptions that has one
    // (looked for in turn); ↻ paints that one again
    const asDesc = this.shownAs?.id === n.id ? this.shownAs.desc : undefined;
    const order = asDesc ? [asDesc, ...n.descs.filter(d => d !== asDesc)] : n.descs;
    if (order.length) void (async () => {
      let dsc = order[0], url: string | null = null;
      for (const d of order) { url = (await this.d.picture?.(d).catch(() => null)) ?? null; if (this.selected !== n.id) return; if (url) { dsc = d; break; } }
      let img: HTMLElement | null = null;
      const show = (u: string | null) => { if (!u) return; const i = el('img', 'eq-picture'); i.src = u; i.alt = ''; if (img) img.replaceWith(i); else pic.prepend(i); img = i; };
      show(url);
      if (this.d.repaint) {
        const b = el('button', 'eq-repaint', url ? '↻ Repaint' : 'Paint a picture');
        b.title = `Paint its picture (again), as "${dsc}": one Gemini image`;
        b.onclick = async () => { b.disabled = true; b.textContent = 'Painting…'; const u = await this.d.repaint!(dsc).catch(() => null); show(u); b.disabled = false; b.textContent = u ? '↻ Repaint' : 'Couldn\'t paint'; };
        pic.append(b);
      }
    })();
    const right = el('div', 'eq-head-right');
    const numbers = el('div', 'eq-numbers');
    const big = el('div', 'eq-big');
    const stat = (label: string, value: string, tip: string, cls = '') => { const b = el('div', `eq-stat ${cls}${label === 'Title' ? ' eq-stat-title' : label === 'Kill/Tick' ? ' eq-stat-nowrap' : ''}`); b.append(el('div', 'eq-stat-v', value), el('div', 'eq-stat-l', label)); b.title = tip; big.append(b); return b; };
    // (its rank among the mobs whose experience a kill is at least 70% sure (RANK_SURE), as up to five stars stacked
    // at a tile's side: the top fifth five, the next four…; best first by `better`)
    const rf = this.d.rankFacts ?? this.d.facts;
    const ranked = rf ? N.all.map(x => ({ x, fx: x === n && f ? f : rf(x) })).filter(r => !!r.fx.xp && confidence(r.fx) >= RANK_SURE) : [];
    // (five stars stacked up from the bottom of a tile, those it earns lit: its rank among `pool`, the top fifth all five)
    const stars = (tile: HTMLElement, pool: { x: Npc; fx: MobFacts }[], value: (x: Npc, fx: MobFacts) => number | null, what: string, among: string) => {
      const vals = pool.map(r => ({ x: r.x, v: value(r.x, r.fx) })).filter((r): r is { x: Npc; v: number } => r.v !== null).sort((a, b) => b.v - a.v);
      const i = vals.findIndex(r => r.x === n);
      const k = i >= 0 && vals.length >= 2 ? Math.max(1, Math.ceil(5 * (1 - i / vals.length))) : 0;
      const col = el('div', 'eq-stars');
      for (let j = 0; j < 5; j++) col.append(el('span', `eq-star${j < k ? ' lit' : ''}`, '★'));
      tile.classList.add('eq-stat-starred'); tile.append(col);
      tile.title += k ? `\n\n${'★'.repeat(k)}${'☆'.repeat(5 - k)}: #${i + 1} of ${vals.length} ${among}, by ${what} (five stars: the top fifth).` : `\n\n☆☆☆☆☆: not ranked (only ${among}).`;
    };
    const span = (r: { lo: number; hi: number }) => (Math.round(r.lo) === Math.round(r.hi) ? `${Math.round(r.lo)}` : `${Math.round(r.lo)}–${Math.round(r.hi)}`);
    const d = N.difficulty(n);
    if (f?.size) {
      // its stat average as the mortal title a player that size would hold (sys/state_desc.h SD_AV_LEVELS): one title, from the middle of the estimate
      const mid = (f.size.lo + f.size.hi) / 2, t = titleFor(mid), lo = titleFor(f.size.lo), hi = titleFor(f.size.hi);
      const how = f.sizeFromXp ? 'worked back from the experience a kill of it measurably gives Scar (exp_on_kill, sys/global/formulas.c), with his own average' : 'from its last "compare stats with" against Scar\'s own (cmd/live/state.c)';
      stat('Title', t.replace(/\b\w/g, ch => ch.toUpperCase()), `The title a player of its size would hold: its stats average about ${Math.round(mid)} (${span(f.size)}), ${how}.${lo !== hi ? ` The estimate spans ${lo} to ${hi}.` : ''} Titles by stat average (sys/state_desc.h): ${TITLES.map((x, i) => `${x} ${TITLE_LEVELS[i]}`).join(', ')}. What a kill's experience goes by.`);
      big.lastElementChild?.classList.add('npc-fit');
    }
    if (f?.xp) {
      const m = f.xp.measured;
      const tx = f.tax ? (f.tax.pct === null ? `\n\nGuild tax: ${f.tax.guild} takes a share of what's left (std/living/savevars.c), at a rate the game doesn't show. Not measured yet: the numbers in brackets leave it out until kills since he joined, of foes measured before, show it ("/guildtax <percent>" if you know it).` : `\n\nGuild tax: ${f.tax.guild} takes ${f.tax.pct.toFixed(1)}% of what's left (${f.tax.given ? 'as you gave it' : `measured, ±${(f.tax.sd ?? 0).toFixed(1)}, from ${f.tax.readings} reading${f.tax.readings === 1 ? '' : 's'} since he joined`}; std/living/savevars.c). It's in the numbers in brackets.`) : '';
      const br = f.brute ? `\n\nBrutality: Scar is ${f.brute.word}, so he keeps about ${Math.round(f.brute.keep * 100)}% of a kill's experience (std/living/savevars.c: the rest is the share of his experience that came from fighting rather than quests; solving quests lowers it).` : '\n\nBrutality takes a share of every kill\'s experience: type "stats" once so it\'s known (assumed 40% until then).';
      // as kills a tick: how many of it make the "progress since you logged in" word go up one step (what Scar gets,
      // after brutality and tax, is what that counter sees; a step is 75000 / 19 experience below 1.1 million)
      const STEP = 75000 / 19;
      const kpt = (xp: number) => { const k = STEP / Math.max(1e-6, xp); return k >= 10 ? `${Math.round(k)}` : k.toFixed(1); };
      const kptTip = (what: string) => `Kill/Tick: how many kills of it move his "progress since you logged in" word up one step (${Math.round(STEP)} experience a step, std/player/stats_sec.c, below 1.1 million experience): ${what}. Fewer is better.\n\n`;
      const kt = m ? stat('Kill/Tick', kpt(m.xp), kptTip(`about ${kpt(m.xp)}, from the ${Math.round(m.xp)} experience a kill gives him`) + `The kill is worth about ${Math.round(m.raw)}; in brackets, what Scar gets of it after his brutality${f.tax?.pct ? ' and guild tax' : ''}. Combat experience a kill gives Scar: about ${Math.round(m.xp)} ±${Math.round(m.margin)}, measured (the kill itself is worth about ${Math.round(m.raw)} before his brutality takes its share). The game's "progress since you logged in" word goes up one step every ${Math.round(75000 / 19)} experience (std/player/stats_sec.c, below 1.1 million experience), and ${m.kills} kills of it fell between steps it took. Sessions recovering from a death are left out (that boost isn't known).\n\nMore steps, sharper: "stats reset", then kill only these and type "stats" now and then.${br}${tx}`, m.margin / m.xp <= 0.15 ? 'eq-stat-good' : m.margin / m.xp <= 0.35 ? 'eq-stat-mid' : 'eq-stat-low')
      : stat('Kill/Tick', f.xp.lo > 0 && kpt(f.xp.hi) !== kpt(f.xp.lo) ? `${kpt(f.xp.hi)}–${kpt(f.xp.lo)}` : kpt(f.xp.hi), kptTip(`${kpt(f.xp.hi)} to ${f.xp.lo > 0 ? kpt(f.xp.lo) : 'many'}, from the ${span(f.xp)} experience a kill is predicted to give him`) + `${f.brute ? 'What the kill is worth; in brackets, what Scar gets of it after his brutality. ' : ''}Combat experience killing it gives Scar (sys/global/formulas.c exp_on_kill, less his brutality's share${f.tax?.pct ? ' and his guild\'s tax' : ''}), predicted from its size and his: a wide guess until it is measured (the progress words, as kills of it go by).${br}${tx}`);
      stars(kt, ranked, (_x, fx) => fx.xp ? (fx.xp.lo + fx.xp.hi) / 2 : null, 'the experience a kill gives Scar', 'mobs whose experience a kill is at least 70% sure');
      // the gold a corpse is worth (coins, and what shops offered for what it carried)
      const gold = (x: Npc) => N.lootPerCorpse(x, i => this.d.sellValue?.(i) ?? null, i => this.d.estimate?.(i) ?? null)?.cc ?? null;
      const per = N.lootPerCorpse(n, i => this.d.sellValue?.(i) ?? null, i => this.d.estimate?.(i) ?? null);
      const looted = N.all.filter(x => (x.loot?.corpses ?? 0) > 0).map(x => ({ x, fx: f }));
      if (per) {
        const gc = per.cc / 144;
        const gt = stat('Gold/Kill', gc >= 10 ? `${Math.round(gc)}` : gc >= 1 ? gc.toFixed(1) : gc.toFixed(2), `Gold a kill: what a corpse of it is worth on average, coins and what shops offered for what it carried, from ${per.corpses} corpse${per.corpses === 1 ? '' : 's'} looted${per.estimated ? ` (${per.estimated} item${per.estimated === 1 ? '' : 's'} from appraised worth, no shop quote yet)` : ''}${per.unvalued ? ` (${per.unvalued} not valued yet, left out)` : ''}.`);
        stars(gt, looted, x => gold(x), 'the gold a corpse is worth', 'mobs looted');
      }
      // how sure that experience figure is, and only it (hit points and title don't count): right beside it
      const c = Math.round(100 * confidence(f));
      stat('Confidence', `${c}%`, `How sure the experience a kill gives is (the Kill/Tick figure beside this, and nothing else): the chance it's within 15% of the truth${m ? `, from ${m.kills} measured kill${m.kills === 1 ? '' : 's'} (${Math.round(m.xp)} ±${Math.round(m.margin)})` : ', from its size alone so far (no kills measured yet)'}.\n\nMore kills, each read with "stats", sharpen it. Mobs are ranked for experience only at 70% or more.`, c >= 80 ? 'eq-stat-good' : c >= 50 ? 'eq-stat-mid' : 'eq-stat-low');
    }
    // its classes: copies made at different levels, each by the title a player its size would hold, with its own stats
    {
      const cs = N.classes(n);
      if (cs.length) {
        const sc = N.scarStats?.() ?? {};
        const mid = (b?: { lo: number; hi: number }) => (b ? Math.round((b.lo + b.hi) / 2) : '?');
        const line = (c: typeof cs[number]) => {
          const d = N.difficulty(n, c.cls);
          const st = (['strength', 'dexterity', 'constitution'] as const).map(k => `${k.slice(0, 3)} ${mid(c.stats[k])}`).join(', ');
          return `${c.title[0].toUpperCase()}${c.title.slice(1)}: ${st}; ${d ? d.label : 'not rated'} for Scar now; ${c.kills} kill${c.kills === 1 ? '' : 's'}${c.killMs ? `, about ${Math.round(c.killMs / 1000)} s each` : ''} (${c.readings} reading${c.readings === 1 ? '' : 's'})`;
        };
        const cap = (t: string) => t.replace(/\b\w/g, ch => ch.toUpperCase());
        // (beside its name in the heading, not among the tiles)
        const t = this.detail.querySelector('h3.pl-title');
        if (t) { const c = el('span', 'npc-head-class', cs.map(c => (cs.length > 1 ? `${cap(c.title)} ${c.readings + c.fights}` : cap(c.title))).join(' · '));
          c.title = `${cs.length > 1 ? 'Classes' : 'Class'}: copies of it by level: each sized-up one is classed by the title a player its size would hold (sys/state_desc.h SD_AV_TITLES), and compared against its class's own stats, never another's.${cs.length > 1 ? ' The number after each is how many readings and fights fell in it.' : ''}${Object.keys(sc).length ? '' : ' (Scar\'s own stats aren\'t known yet: Danger can\'t be worked out.)'}\n\n${cs.map(line).join('\n')}`;
          t.append(c); }
      }
    }
    // copies of a kind can roll their own stats: then Danger is the range its fights met, the tooltip how often each
    const sp = N.spread(n);
    const spLevels = sp ? sp.count.map((k, i) => (k ? i : -1)).filter(i => i >= 0) : [];
    if (sp && spLevels.length > 1) {
      const lo = spLevels[0], hi = spLevels[spLevels.length - 1];
      stat('Danger', `${RANK_LABELS[lo]}–${RANK_LABELS[hi]}`, `${spreadText(sp)}\n\nA card in the room shows that very one's reading once Scar has sized it up there.${d ? `\n\nIts last sizing up: ${d.label}.\n${d.lines.join('\n')}` : ''}`, `npc-danger ${hi >= 3 ? 'eq-stat-low' : hi === 2 ? 'eq-stat-mid' : ''}`);
    } else if (d) stat('Danger', d.label, `How hard a fight it is for Scar now: its own stats, as sized up, against his${d.stale ? ' (his appraise enemy has improved since: compare stats again)' : ''}:\n${d.lines.join('\n')}`, `npc-danger ${d.level >= 3 ? 'eq-stat-low' : d.level === 2 ? 'eq-stat-mid' : 'eq-stat-good'}`);
    if (big.childElementCount) numbers.append(big);
    numbers.classList.add('npc-numbers');
    if (numbers.childElementCount) right.append(numbers);
    // what it fights with and wears
    const chips = (label: string, list: string[]) => { if (!list.length) return; const a = el('div', 'eq-answers'); a.append(el('span', 'eq-answers-l', label), ...list.map(x => el('span', 'eq-word', x))); right.append(a); };
    chips('Wields', f?.wields ?? []);
    chips('Wears', f?.wears ?? []);
    if (f?.traits?.length) chips('Traits', f.traits.map(([t, k]) => `${t} ×${k}`));
    if (f?.specials.length) chips('Special moves', f.specials.slice(0, 4).map(([m, k]) => `${m.replace(/\{foe\}/g, 'it')} ×${k}`));
    head.append(right);
    this.detail.append(head);
    // a value too long for its tile (the title): its font comes down until it fits on one line
    requestAnimationFrame(() => { for (const v of head.querySelectorAll<HTMLElement>('.npc-fit .eq-stat-v')) { let px = parseFloat(getComputedStyle(v).fontSize); while (v.scrollWidth > v.clientWidth && px > 9) { px -= 0.5; v.style.fontSize = `${px}px`; } } });
    // its description: plain text across the whole card, under the picture and the numbers
    const look = n.looks.at(-1);
    if (look) this.detail.append(el('p', 'npc-desc', withoutState(look.text).split('\n').filter(l => !/^(?:He|She|It) (?:is )?(?:wielding|wearing|carrying|holds?)\b/i.test(l.trim())).join('\n')));
  }

  private renderDetail(n: Npc | undefined) {
    const N = this.d.npcs();
    this.detail.replaceChildren();
    if (!n) return;
    this.selected = n.id;
    this.detail.append(el('h3', 'pl-title', N.label(n)));
    // the class it belongs to: its kind and place (a mob's name says both; one of many from the same code goes by its
    // template), and, for the very copy it was opened from, the level that one was made at
    {
      const key = N.kindKey(n), cls = key !== n.id ? N.kindLabel(key) : N.label(n);
      const home = N.home(n);
      const asDesc = this.shownAs?.id === n.id ? this.shownAs.desc : undefined;
      const st = asDesc ? this.d.copyStats?.(asDesc) : null;
      const lvl = st ? classOf(st) : null;
      const line = el('div', 'npc-class-line');
      line.append(el('span', 'npc-class-l', 'Class'), el('span', 'npc-class-v', cls.includes(',') || !home ? cls : `${cls}, ${home.name}`));
      if (lvl !== null) line.append(el('span', 'npc-class-lvl', `this one: ${className(lvl)}`));
      line.title = `The class: ${key !== n.id ? 'the code many of its kind are made from' : 'its examine (the made-up words aside)'}, in its territory${home ? ` (${home.name})` : ''}. The same code met in another area is another class, with numbers of its own.${lvl !== null ? `\n\nThis one (${asDesc}) was sized up as a ${className(lvl)}: copies of a class can be made at different levels, each compared on its own.` : asDesc ? `\n\nThis one (${asDesc}) hasn't been sized up: "compare stats with" it to see its level.` : ''}`;
      this.detail.append(line);
    }
    if (n.title) this.detail.append(el('div', 'pl-introduced', n.title));
    this.head(N, n);
    if (n.sells?.length) this.detail.append(el('div', 'pl-facts', `Sells: ${n.sells.join(', ')}`));

    // sized up ("compare stats with …"), and how good Scar's appraise enemy was then
    // what its corpses are worth (shared out of bank deposits)
    this.detail.append(el('h4', 'pl-h', 'Loot'));
    const per = N.lootPerCorpse(n, i => this.d.sellValue?.(i) ?? null, i => this.d.estimate?.(i) ?? null);
    const coin = (cc: number) => { const g = Math.floor(cc / 144), sv = Math.floor((cc % 144) / 12), c = Math.round(cc % 12); return [g && `${g} gc`, sv && `${sv} sc`, c && `${c} cc`].filter(Boolean).join(' ') || '0 cc'; };
    if (!per) this.detail.append(el('p', 'muted', 'Never looted.'));
    else { const gc = per.cc / 144; const avg = el('div', 'pl-facts npc-loot-avg', `Average ${gc >= 10 ? Math.round(gc) : gc >= 1 ? gc.toFixed(1) : gc.toFixed(2)} gold a corpse`);
      // (the workings, coins and what shops offered for its items, over how many corpses: on hover)
      avg.title = `About ${coin(per.cc)} a corpse, from ${per.corpses} corpse${per.corpses === 1 ? '' : 's'}: coins plus what shops offered for its items${per.estimated ? ` (${per.estimated} from appraised worth, no shop quote yet)` : ''}${per.unvalued ? ` (${per.unvalued} item${per.unvalued === 1 ? '' : 's'} not valued yet, left out)` : ''}`; this.detail.append(avg); }
    // likely drops: each item's chance a corpse has it (how often it dropped over the corpses looted), likeliest
    // first, as bars on one absolute scale (full: every corpse); more than one a corpse on average shows as ×n
    const lc = n.loot?.corpses ?? 0;
    const likely = Object.entries(n.loot?.items ?? {}).map(([item, k]) => ({ item, p: k / Math.max(1, lc) })).sort((a, b) => b.p - a.p).slice(0, 10);
    if (lc && likely.length) {
      const hist = el('div', 'npc-drops');
      hist.title = `How likely each drop is, from ${lc} corpse${lc === 1 ? '' : 's'} looted${lc < 5 ? ' (few yet: rough)' : ''}.`;
      for (const { item, p } of likely) {
        const row = el('div', 'npc-drop');
        const bar = el('span', 'npc-drop-bar'); const fill = el('span', 'npc-drop-fill'); fill.style.width = `${Math.round(Math.min(1, p) * 100)}%`; bar.append(fill);
        row.append(el('span', 'npc-drop-name', item), bar, el('span', 'npc-drop-p', p > 1 ? `×${p.toFixed(1)}` : `${Math.round(p * 100)}%`));
        hist.append(row);
      }
      this.detail.append(hist);
    }

    // notes
    this.detail.append(el('h4', 'pl-h', 'Notes'));
    const text = el('input'); text.placeholder = 'Something worth knowing (Enter adds it)…';
    text.onkeydown = e => { if (e.key === 'Enter' && text.value.trim()) { N.note(n.id, text.value, 'player'); this.render(); } };
    const add = el('div', 'pl-add'); add.append(text); this.detail.append(add);
    if (!n.notes.length) this.detail.append(el('p', 'muted', 'No notes yet.'));
    for (const t of [...n.notes].reverse()) { const row = el('div', 'pl-note'); row.append(el('div', 'pl-note-head muted', `${when(t.at)}${t.by === 'claude' ? ' · Claude' : t.by === 'player' ? ' · you' : ''}`), el('div', 'pl-note-text', t.text)); this.detail.append(row); }

    // the same NPC filed twice
    const others = N.all.filter(o => o !== n && o.kind === n.kind);
    if (others.length) {
      const m = el('div', 'pl-buttons');
      const sel = el('select'); sel.append(el('option', undefined, 'Same NPC as…'));
      for (const o of others.slice(0, 50)) { const op = el('option', undefined, N.label(o)); op.value = o.id; sel.append(op); }
      sel.onchange = () => { if (sel.value && confirm(`Merge "${N.label(n)}" into "${N.label(N.get(sel.value)!)}"?`)) { const r = N.merge(n.id, sel.value); this.selected = r.id; this.render(); } };
      m.append(sel);
      this.detail.append(m);
    }
  }
}
