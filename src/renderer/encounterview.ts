// Encounter mode: while Scar fights, the map panel shows the fight over the room's picture. Across the
// top, two health bars facing each other like a fighting game: Scar on the left (draining toward the
// left), the foe with his focus on the right (draining toward the right). In the middle, that foe's
// square portrait; below it, the other foes in aggro order, small, each with its own bar (scrolling if
// there are many). A foe's portrait is painted by Gemini the first time Scar fights it, then kept.
//
// In a team (LOTRO's party frames): Scar's round portrait beside his bars, each teammate under him with their own
// portrait and health bar (their health is all the game shows him of them), and beside each, a round portrait of the
// foe they fight: a click on it joins that fight ("assist <them>").
//
// The ✕ closes the screen (the fight goes on; nothing is sent to the game); while the fight lasts, a
// button on the map brings it back.

import type { Encounter, Foe } from './combat';
import { HEALTH_GREEN, HEALTH_PENDING } from './vitals';

export interface EncounterDeps {
  /** A foe's picture (data URL), or null while there is none (yet). */
  picture(f: Foe): string | null;
  /** What to call it: its name if it has one, else its description. */
  label(f: Foe): string;
  /** Painting its picture right now. */
  painting(f: Foe): boolean;
  /** Paint its picture again (it's bad or wrong). */
  repaint?(f: Foe): void;
  /** Why its picture couldn't be painted, if it couldn't. */
  error?(f: Foe): string | undefined;
  /** The room's picture, shown behind the fight (null: none). */
  backdrop?(): string | null;
  /** Scar's health: how full (0-1) as last confirmed, the estimate after blows since, and the game's word. */
  scar?(): { fill: number; est?: number; word: string } | null;
  /** Scar's mana: how full (0-1) and the game's word. */
  mana?(): { fill: number; word: string } | null;
  /** His fatigue, under his mana: how rested (0-1), the game's word, and its tooltip. */
  fatigue?(): { fill: number; word: string; tip: string } | null;
  /** What a corpse of this foe is worth on average (copper), and whether some of its loot isn't valued yet. */
  worth?(f: Foe): { cc: number; partial: boolean; estimated?: boolean } | null;
  /** How many of this mob Scar has killed, ever. */
  kills?(f: Foe): number | null;
  /** How long a kill of it takes on average (ms), when timed. */
  killTime?(f: Foe): number | null;
  /** The ways out of the room Scar is fighting in: each exit, where it leads (null: not explored), and why it's barred if it is. */
  exits?(): { dir: string; cmd?: string; to: string | null; barred?: string }[] | null;
  /** Walk out that way (flee). */
  go?(dir: string): void;
  /** The screen was shown or hidden (the map's toolbar goes while it's up). */
  shown?(visible: boolean): void;
  /** Scar's portrait (data URL), or null while there is none. */
  portrait?(): string | null;
  /** His teammates, the leader first: their portrait, health, and the foe each fights (null: none seen). */
  team?(): TeamRow[];
  /** Join the fight of the teammate at this row (assist them). */
  assist?(i: number): void;
  /** Whether he joins a teammate's fight by himself, and the switch. */
  autoAssist?(): { on: boolean; toggle(): void } | null;
}

export interface TeamRow {
  name: string;
  leader: boolean;
  portrait: string | null;
  /** Their health in the game's words and how full (0-1), if asked. */
  word?: string;
  fill?: number;
  /** The foe they fight: what to call it, its picture, and whether it's the one Scar is fighting too. */
  foe?: { label: string; picture: string | null; mine: boolean } | null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
/** Copper as platinum, gold, silver and copper, the ones that aren't zero: "3g 9s 8c". */
const coins = (cc: number) => {
  const n = Math.round(cc);
  const parts: [number, string][] = [[Math.floor(n / 1728), 'p'], [Math.floor((n % 1728) / 144), 'g'], [Math.floor((n % 144) / 12), 's'], [n % 12, 'c']];
  return parts.filter(([k]) => k > 0).map(([k, u]) => `${k}${u}`).join(' ') || '0c'; // (no denomination that's zero)
};
/**
 * A health bar's insides: green for what's left, yellow for what blows have taken since the game last said
 * (until it confirms). `toward` is the end it's anchored to: the yellow sits between the green and the empty part.
 */
/** Scar's mana bar, under his health (on the map and in an encounter): blue, the game's word inside. */
export function manaBar(fill: number, word: string): HTMLElement { return vitalBar(fill, word, '#4a7fd9', `Mana: ${word}`); }
/** A bar under his health (mana, fatigue): its colour, the game's word inside. */
export function vitalBar(fill: number, word: string, color: string, tip: string): HTMLElement {
  const b = el('div', 'enc-top-bar enc-mana');
  const f = el('div', 'enc-top-fill'); f.style.width = `${(Math.max(0, Math.min(1, fill)) * 100).toFixed(1)}%`; f.style.background = color;
  b.append(f, el('span', 'enc-word', word));
  b.title = tip;
  return b;
}

export function healthFill(shown: number, est: number, toward: 'left' | 'right', cls: string): HTMLElement[] {
  const pc = (v: number) => `${(Math.max(0, Math.min(1, v)) * 100).toFixed(1)}%`;
  const g = el('div', cls); g.style.width = pc(Math.min(est, shown)); g.style.background = HEALTH_GREEN;
  if (est >= shown - 1e-6) return [g];
  const y = el('div', `${cls} enc-pending`); y.style.width = pc(shown - est); y.style.background = HEALTH_PENDING;
  return toward === 'left' ? [g, y] : [y, g];
}

export class EncounterView {
  private box: HTMLElement;
  private reopen: HTMLButtonElement;
  /** Closed by the player: stays closed until this fight is over. */
  closed = false;

  constructor(wrap: HTMLElement, private enc: Encounter, private d: EncounterDeps) {
    this.box = el('div', 'enc');
    this.box.hidden = true;
    this.reopen = el('button', 'enc-reopen', '⚔ Encounter');
    this.reopen.title = 'Show the fight';
    this.reopen.hidden = true;
    this.reopen.onclick = () => { this.closed = false; this.render(); };
    wrap.append(this.box, this.reopen);
  }

  /** A small bar over a foe's card. */
  private bar(f: Foe): HTMLElement {
    const b = el('div', 'enc-bar');
    const g = f.gauge?.bar ?? { shown: 1, est: 1 };
    b.append(...healthFill(g.shown, g.est, 'left', 'enc-fill'));
    b.title = (f.word ?? 'health not known yet') + (g.est < g.shown ? `\nYellow: about ${Math.round((g.shown - g.est) * 100)}% of its hit points taken since, by what Scar's blows said` : '');
    return b;
  }

  /** One of the two facing bars at the top: `side` left drains toward the right, right toward the left. */
  private topBar(name: string, fill: number | undefined, word: string | undefined, side: 'left' | 'right', est?: number): HTMLElement {
    const wrap = el('div', `enc-top-side ${side}`);
    const label = el('div', 'enc-top-name', name); // (its health word is inside the bar)
    const b = el('div', 'enc-top-bar');
    const h = fill ?? 1;
    b.append(...healthFill(h, est ?? h, side, 'enc-top-fill'), el('span', 'enc-word', word ?? '…'));
    if (est !== undefined && est < h) b.title = `About ${Math.round((h - est) * 100)}% of ${side === 'left' ? 'his' : 'its'} hit points taken by blows since the game last said (yellow), by what they said`;
    wrap.append(label, b);
    return wrap;
  }

  private picture(f: Foe, cls: string): HTMLElement {
    const url = this.d.picture(f);
    if (url) { const i = el('img', cls); i.src = url; i.alt = this.d.label(f); return i; }
    const err = this.d.error?.(f);
    const ph = el('div', `${cls} enc-ph`, this.d.painting(f) ? 'painting…' : err && cls === 'enc-img' ? `no picture: ${err.slice(0, 120)}` : (this.d.label(f)[0] ?? '?').toUpperCase());
    if (err) ph.title = `Couldn't paint it: ${err}. It's tried again next fight.`;
    return ph;
  }

  /** A small map of the room's surroundings: the compass exits around Scar's square, up and down beside it, other ways out below. */
  private miniMap(): HTMLElement | null {
    const exits = this.d.exits?.();
    if (!exits) return null;
    const box = el('div', 'enc-mini');
    box.title = 'Ways out of this room (click one to go that way)';
    const ns = 'http://www.w3.org/2000/svg';
    const C = 22, P = 6, W = C * 3 + P * 2;
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', String(W)); svg.setAttribute('height', String(W)); svg.setAttribute('viewBox', `0 0 ${W} ${W}`);
    const mk = (tag: string, a: Record<string, string | number>) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); return e; };
    const POS: Record<string, [number, number]> = { northwest: [0, 0], north: [1, 0], northeast: [2, 0], west: [0, 1], east: [2, 1], southwest: [0, 2], south: [1, 2], southeast: [2, 2] };
    const ABBR: Record<string, string> = { north: 'N', south: 'S', east: 'E', west: 'W', northeast: 'NE', northwest: 'NW', southeast: 'SE', southwest: 'SW', up: 'U', down: 'D' };
    const ctr = (i: number) => P + C * i + C / 2;
    const tip = (x: { dir: string; to: string | null; barred?: string }) => `${x.dir}: ${x.to ?? 'not explored yet'}${x.barred ? ` (barred: ${x.barred})` : ''}`;
    const click = (g: Element, cmd: string) => { if (!this.d.go) return; g.setAttribute('class', 'enc-mini-go'); g.addEventListener('click', () => this.d.go!(cmd)); };
    const compass = exits.filter(x => x.dir in POS);
    for (const x of compass) { const [cx, cy] = POS[x.dir]; svg.append(mk('line', { x1: ctr(1), y1: ctr(1), x2: ctr(cx), y2: ctr(cy), stroke: x.barred ? '#a33' : '#d8cfb8', 'stroke-width': 2, 'stroke-dasharray': x.to ? '' : '3 2' })); }
    for (const x of compass) {
      const [cx, cy] = POS[x.dir];
      const g = mk('g', {});
      const t = mk('title', {}); t.textContent = tip(x); g.append(t);
      g.append(mk('rect', { x: ctr(cx) - 8, y: ctr(cy) - 8, width: 16, height: 16, rx: 3, fill: x.barred ? '#5a1d1d' : x.to ? '#3d4a5e' : '#2a2a2a', stroke: x.barred ? '#d9534f' : x.to ? '#9fb4d8' : '#888', 'stroke-dasharray': x.to ? '' : '2 2' }));
      const lab = mk('text', { x: ctr(cx), y: ctr(cy) + 3.5, 'text-anchor': 'middle', 'font-size': 9, fill: '#f2efe8' }); lab.textContent = ABBR[x.dir]; g.append(lab);
      click(g, x.cmd ?? x.dir); svg.append(g);
    }
    svg.append(mk('rect', { x: ctr(1) - 8, y: ctr(1) - 8, width: 16, height: 16, rx: 3, fill: '#e0b050', stroke: '#fff' }));
    box.append(svg);
    // up, down and the other ways out (enter, climb tree…), as chips
    const others = exits.filter(x => !(x.dir in POS));
    if (others.length) {
      const list = el('div', 'enc-mini-other');
      for (const x of others) {
        const b = el('button', `enc-mini-chip${x.barred ? ' barred' : ''}${x.to ? '' : ' unknown'}`, ABBR[x.dir] ? `${x.dir === 'up' ? '▲' : '▼'} ${ABBR[x.dir]}` : x.dir);
        b.title = tip(x);
        if (this.d.go) b.onclick = () => this.d.go!(x.cmd ?? x.dir); else b.disabled = true;
        list.append(b);
      }
      box.append(list);
    }
    if (!exits.length) box.append(el('div', 'enc-mini-none', 'no exits known'));
    return box;
  }

  /** A round portrait (Scar's, a teammate's, a foe's), or its initial while there's no picture. */
  private round(url: string | null, label: string, cls: string): HTMLElement {
    if (url) { const i = el('img', `enc-round ${cls}`); i.src = url; i.alt = label; return i; }
    return el('div', `enc-round enc-round-ph ${cls}`, (label.replace(/^(?:an?|the)\s+/i, '')[0] ?? '?').toUpperCase());
  }

  /** His teammates, under his bars: portrait, name, health; and the foe each fights, a click to join them. */
  private teamRows(rows: TeamRow[]): HTMLElement {
    const box = el('div', 'enc-team');
    rows.forEach((r, i) => {
      const row = el('div', 'enc-mate');
      const who = this.round(r.portrait, r.name, 'enc-mate-pic');
      who.title = `${r.name}${r.leader ? ' (leader)' : ''}`;
      const mid = el('div', 'enc-mate-mid');
      mid.append(el('div', 'enc-mate-name', `${r.leader ? '★ ' : ''}${r.name}`));
      const b = el('div', 'enc-mate-bar');
      const h = r.fill ?? 1;
      b.append(...healthFill(h, h, 'left', 'enc-top-fill'), el('span', 'enc-word', r.word ?? '…'));
      b.title = r.word ? `${r.name}: ${r.word} (the game's word, from "health team")` : `${r.name}'s health isn't known yet: it's asked while they fight`;
      mid.append(b);
      row.append(who, mid);
      if (r.foe) {
        const foe = this.round(r.foe.picture, r.foe.label, `enc-mate-foe${r.foe.mine ? ' mine' : ''}`);
        foe.title = r.foe.mine ? `${r.name} and Scar are both fighting the ${r.foe.label}` : `${r.name} is fighting the ${r.foe.label}. Click to join them (assist ${r.name}).`;
        if (!r.foe.mine && this.d.assist) { foe.classList.add('go'); foe.addEventListener('click', () => this.d.assist!(i)); }
        row.append(foe);
      }
      box.append(row);
    });
    const auto = this.d.autoAssist?.();
    if (auto) {
      const t = el('button', `enc-auto${auto.on ? ' on' : ''}`, `Auto-assist: ${auto.on ? 'on' : 'off'}`);
      t.title = auto.on ? 'When a teammate starts a fight and Scar is idle, he joins it (assist). Click to turn this off.' : 'Scar joins a teammate\'s fight only when you click their foe. Click to have him join by himself.';
      t.onclick = () => auto.toggle();
      box.append(t);
    }
    return box;
  }

  render() {
    const list = this.enc.list;
    const rows = this.d.team?.() ?? [];
    // (a teammate's fight shows too, Scar not in it yet: their foe to click)
    const teamFight = rows.some(r => r.foe);
    if (!list.length && !teamFight) this.closed = false; // the fight is over: the next one shows again
    const visible = (!!list.length || teamFight) && !this.closed;
    this.box.hidden = !visible;
    this.reopen.hidden = (!list.length && !teamFight) || !this.closed;
    this.d.shown?.(visible);
    this.box.replaceChildren();
    if (!visible) return;
    const bg = this.d.backdrop?.();
    this.box.style.backgroundImage = bg ? `linear-gradient(rgba(10, 6, 6, 0.55), rgba(10, 6, 6, 0.75)), url("${bg}")` : '';
    const [focus, ...rest] = list;
    const portrait = this.d.portrait?.() ?? null;

    const close = el('button', 'enc-close', '✕');
    close.title = 'Close the encounter screen (the fight goes on; the map shows a button to bring it back)';
    close.onclick = () => { this.closed = true; this.render(); };

    const top = el('div', 'enc-top');
    const scar = this.d.scar?.();
    // Scar on the left (draining toward the left), the foe with his focus on the right (draining toward the right)
    const scarSide = this.topBar('Scar', scar?.fill, scar?.word, 'left', scar?.est);
    const mana = this.d.mana?.();
    if (mana) scarSide.append(manaBar(mana.fill, mana.word));
    const tired = this.d.fatigue?.();
    if (tired) scarSide.append(vitalBar(tired.fill, tired.word, '#e0a526', tired.tip));
    // (in a team: his round portrait beside his bars, his teammates under him)
    let left: HTMLElement = scarSide;
    if (rows.length) {
      const col = el('div', 'enc-party');
      const me = el('div', 'enc-me');
      me.append(this.round(portrait, 'Scar', 'enc-me-pic'), scarSide);
      col.append(me, this.teamRows(rows));
      left = col;
    }
    top.append(left);
    if (focus) top.append(el('div', 'enc-vs', 'vs'), this.topBar(this.d.label(focus), focus.gauge?.shown ?? focus.health, focus.word, 'right', focus.gauge?.est));
    else top.append(el('div', 'enc-top-side right enc-idle', 'Not fighting: click a teammate\'s foe to join them'));

    if (!focus) { this.box.append(close, top); return; }
    const main = el('div', 'enc-main');
    // the portrait, with what a kill of it is worth on average in its upper right corner
    const frame = el('div', 'enc-frame');
    frame.append(this.picture(focus, 'enc-img'));
    if (this.d.repaint && !this.d.painting(focus)) {
      const again = el('button', 'enc-repaint', '↻');
      again.title = 'Paint this picture again (if it is bad or wrong)';
      again.onclick = () => this.d.repaint!(focus);
      frame.append(again);
    }
    // one translucent panel: lifetime kills and average loot per kill (in platinum, gold, silver, copper)
    const kills = this.d.kills?.(focus);
    const worth = this.d.worth?.(focus);
    if ((kills !== null && kills !== undefined) || worth) {
      const panel = el('div', 'enc-stats');
      panel.title = 'Kills: how many of this mob Scar has killed (since fights were kept). Avg Kill: how long a kill takes, counting only the time it had his focus. PPM: platinum per minute, its average loot over its average kill time (time spent fighting it, not walking or resting). Avg Loot: what a corpse is worth on average, its coins plus what shops offer for its loot (partly from appraised worth where no shop has quoted; +: some of it not valued at all)';
      const row = (k: string, v: string) => { const r = el('div', 'enc-stat'); r.append(el('span', 'enc-stat-k', k), el('span', 'enc-stat-v', v)); return r; };
      panel.append(row('Kills:', kills === null || kills === undefined ? '?' : String(kills)));
      panel.append(row('Avg Loot:', worth ? `${coins(worth.cc)}${worth.partial ? '+' : ''}` : '?'));
      const kt = this.d.killTime?.(focus);
      panel.append(row('Avg Kill:', kt ? (kt >= 60_000 ? `${Math.floor(kt / 60_000)}m ${Math.round((kt % 60_000) / 1000)}s` : `${Math.round(kt / 1000)}s`) : '?'));
      // platinum per minute: its average loot over its average kill time (fighting time only)
      const ppm = worth && kt ? (worth.cc / 1728) / (kt / 60_000) : null;
      panel.append(row('PPM:', ppm === null ? '?' : ppm >= 10 ? ppm.toFixed(0) : ppm >= 1 ? ppm.toFixed(1) : ppm.toFixed(2)));
      frame.append(panel);
    }
    main.append(frame);
    this.box.append(close, top, main);
    const mini = this.miniMap();
    if (mini) this.box.append(mini);
    if (rest.length) {
      const strip = el('div', 'enc-strip');
      for (const f of rest) {
        const c = el('div', 'enc-card');
        c.append(this.bar(f), this.picture(f, 'enc-thumb'), el('div', 'enc-small', this.d.label(f)));
        strip.append(c);
      }
      this.box.append(strip);
    }
  }
}
