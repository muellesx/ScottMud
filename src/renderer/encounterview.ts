// The fight, on the game panel (LOTRO's target frames): the room's picture stays. Scar's own portrait and bars are the
// panel's upper left corner at all times; while he fights, the foe with his focus faces him across the top: its round
// portrait, its name and its health bar (draining toward the right), with its kills, loot and kill time under it. The
// other foes line up beside it, small, each with its own bar, in aggro order. A foe's portrait is painted by Gemini
// the first time Scar fights it, then kept.
//
// In a team: each teammate sits under Scar's portrait with their own portrait and health bar (their health is all the
// game shows him of them), and beside each, a round portrait of the foe they fight: a click on it joins that fight
// ("assist <them>").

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
  /** What a corpse of this foe is worth on average (copper), and whether some of its loot isn't valued yet. */
  worth?(f: Foe): { cc: number; partial: boolean; estimated?: boolean } | null;
  /** How many of this mob Scar has killed, ever. */
  kills?(f: Foe): number | null;
  /** How long a kill of it takes on average (ms), when timed. */
  killTime?(f: Foe): number | null;
  /** A fight began or ended (the spell bar and his specials follow it). */
  shown?(visible: boolean): void;
  /** His teammates, the leader first: their portrait, health, and the foe each fights (null: none seen). */
  team?(): TeamRow[];
  /** Join the fight of the teammate at this row (assist them). */
  assist?(i: number): void;
  /** Whether he joins a teammate's fight by himself, and the switch. */
  autoAssist?(): { on: boolean; toggle(): void } | null;
  /** The room's mobs, in the room's order, each with the foe it is if it's fighting him (the fight's other foes after). */
  roster?(): RosterMob[];
  /** Turn his attack on this one ("kill <it>"). */
  strike?(m: RosterMob): void;
}

/** A mob in the room he's fighting in: a card in the column down the right. */
export interface RosterMob {
  desc: string;
  /** Which copy of its description, counted in the room's order (1 = the first). */
  copy: number;
  /** Its ordinal among several of its description here ("second"), when it's known which is which: what a command calls it. */
  nth?: string;
  /** The foe it is, when it's fighting him. */
  foe: Foe | null;
  /** Its picture, when it has one. */
  picture: string | null;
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
  /** Kept for callers from the old screen: there is nothing to close now. */
  closed = false;

  /** `wrap`: where the target frames go (top of the game panel); `teamBox`: under Scar's portrait. */
  constructor(wrap: HTMLElement, private enc: Encounter, private d: EncounterDeps, private teamBox: HTMLElement | null = null) {
    this.box = el('div', 'enc');
    this.box.hidden = true;
    wrap.append(this.box);
  }

  /** A round portrait (a foe's, a teammate's), or its initial while there's no picture. */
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
    // his team, under his portrait: there whenever he's in one, fight or no fight
    const rows = this.d.team?.() ?? [];
    if (this.teamBox) { this.teamBox.replaceChildren(...(rows.length ? [this.teamRows(rows)] : [])); this.teamBox.hidden = !rows.length; }
    const visible = !!list.length;
    this.box.hidden = !visible;
    this.d.shown?.(visible);
    this.box.replaceChildren();
    if (!visible) return;
    const focus = this.enc.focus ?? list[0];
    // the room's mobs down the right, in the room's order (the fight's foes not among them after): the one he's on
    // glowing red under crossed swords, the others fighting him glowing red; a click on one turns his attack on it
    const roster = this.d.roster?.() ?? list.map((f, i) => ({ desc: f.desc, copy: i + 1, foe: f, picture: this.d.picture(f) }));
    const col = el('div', 'enc-col');
    for (const m of roster) col.append(this.mobCard(m, m.foe === focus));
    this.box.append(col);
  }

  /** One mob's card: its name and health bar, its round portrait at the right. */
  private mobCard(m: RosterMob, focused: boolean): HTMLElement {
    const f = m.foe;
    const label = `${m.nth ? `${m.nth} ` : ''}${f ? this.d.label(f) : m.desc}`;
    const card = el('div', `enc-mob${focused ? ' focus' : f ? ' foe' : ''}`);
    const side = el('div', 'enc-mob-side');
    side.append(el('div', 'enc-mob-name', label));
    const b = el('div', 'enc-mob-bar');
    if (f) {
      const h = f.gauge?.shown ?? f.health ?? 1, est = f.gauge?.est;
      b.append(...healthFill(h, est ?? h, 'right', 'enc-top-fill'), el('span', 'enc-word', f.word ?? '…'));
      b.title = (f.word ?? 'health not known yet') + (est !== undefined && est < h ? `\nYellow: about ${Math.round((h - est) * 100)}% of its hit points taken by blows since the game last said` : '');
    } else { b.classList.add('idle'); b.append(el('span', 'enc-word', 'not fighting')); b.title = 'Not fighting Scar'; }
    side.append(b);
    if (focused && f) {
      // lifetime kills, average loot a kill (in platinum, gold, silver, copper), how long a kill takes
      const kills = this.d.kills?.(f), worth = this.d.worth?.(f), kt = this.d.killTime?.(f);
      if ((kills !== null && kills !== undefined) || worth) {
        const ppm = worth && kt ? (worth.cc / 1728) / (kt / 60_000) : null;
        const line = el('div', 'enc-stats');
        line.title = 'Kills: how many of this mob Scar has killed (since fights were kept). Kill: how long a kill takes on average, counting only the time it had his focus. Loot: what a corpse is worth on average, its coins plus what shops offer for its loot (partly from appraised worth where no shop has quoted; +: some of it not valued at all). ppm: platinum per minute, its average loot over its average kill time.';
        const bit = (k: string, v: string) => { const x = el('span', 'enc-stat'); x.append(el('span', 'enc-stat-k', k), el('span', 'enc-stat-v', v)); return x; };
        line.append(bit('Kills', kills === null || kills === undefined ? '?' : String(kills)));
        line.append(bit('Loot', worth ? `${coins(worth.cc)}${worth.partial ? '+' : ''}` : '?'));
        line.append(bit('Kill', kt ? (kt >= 60_000 ? `${Math.floor(kt / 60_000)}m ${Math.round((kt % 60_000) / 1000)}s` : `${Math.round(kt / 1000)}s`) : '?'));
        if (ppm !== null) line.append(bit('ppm', ppm >= 10 ? ppm.toFixed(0) : ppm >= 1 ? ppm.toFixed(1) : ppm.toFixed(2)));
        side.append(line);
      }
    }
    const frame = el('div', 'enc-mob-frame');
    const pic = this.round(m.picture, label, 'enc-mob-pic');
    if (f && !m.picture) { const err = this.d.error?.(f); if (this.d.painting(f)) { pic.textContent = '…'; pic.title = 'Painting its picture…'; } else if (err) pic.title = `Couldn't paint it: ${err}. It's tried again next fight.`; }
    frame.append(pic);
    // (the one he's attacking: crossed swords to the left of its card; any other card, a click on it turns his attack on it)
    if (focused) {
      card.append(el('div', 'enc-swords'));
      card.title = `Scar is attacking the ${label}`;
    } else if (this.d.strike) {
      card.classList.add('strike');
      card.title = `Attack the ${label}${f ? '' : ' (it isn\'t fighting Scar yet)'}`;
      card.addEventListener('click', () => this.d.strike!(m));
    }
    if (focused && f && this.d.repaint && !this.d.painting(f)) {
      const again = el('button', 'enc-repaint', '↻');
      again.title = 'Paint this picture again (if it is bad or wrong)';
      again.onclick = e => { e.stopPropagation(); this.d.repaint!(f); };
      frame.append(again);
    }
    card.append(side, frame);
    return card;
  }
}