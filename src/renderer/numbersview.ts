// The numbers, shown: one table for one thing (in its Codex entry), and the Numbers window, everything of a kind side by
// side. Every figure is drawn the same way: its value, how far off it may be, and how sure that makes it.

import { type Estimate, explain, grade, sureness } from './estimate';
import type { Figure } from './numbers';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A figure's digits: no more than its doubt leaves meaning to. */
export function digits(v: number, sd: number): string {
  if (Math.abs(v) >= 1000 && sd > 0) { const unit = 10 ** Math.max(0, Math.floor(Math.log10(sd))); return (Math.round(v / unit) * unit).toLocaleString('en-US'); }
  if (Math.abs(v) >= 1000) return Math.round(v).toLocaleString('en-US');
  return v.toFixed(sd === 0 ? (Number.isInteger(v) ? 0 : 1) : sd < 1 ? 1 : 0);
}
const off = (sd: number) => (sd >= 1000 ? digits(sd, sd / 10) : sd >= 10 ? String(Math.round(sd)) : sd.toFixed(1));
const FROM: Record<Estimate['source'], string> = { measured: 'fights', appraised: 'readings', mudlib: 'formula', guess: 'guess' };

/** One thing's numbers: each with its give or take, how sure, and what it's from. */
export function figureTable(figs: Figure[]): HTMLElement {
  const t = el('table', 'num-table'), head = el('tr');
  for (const h of ['Number', 'Value', 'Give or take', 'Accuracy', 'From']) head.append(el('th', undefined, h));
  t.append(head);
  for (const f of figs) {
    const r = el('tr'), e = f.est;
    r.title = e ? `${f.how}\n\n${explain(e)}` : f.how;
    r.append(el('td', 'num-name', f.label));
    if (!e) { const td = el('td', 'num-none', 'not known'); td.colSpan = 4; r.append(td); t.append(r); continue; }
    const s = Math.round(sureness(e) * 100), acc = el('td', 'num-acc');
    const bar = el('span', 'num-bar'), fill = el('span', `num-fill num-${grade(e)}`); fill.style.width = `${s}%`; bar.append(fill);
    acc.append(bar, el('span', `num-sure num-${grade(e)}`, e.sd === 0 ? 'exact' : `${s}%`));
    r.append(el('td', 'num-v', `${digits(e.value, e.sd)}${f.unit ?? ''}`), el('td', 'num-off', e.sd === 0 ? '' : `±${off(e.sd)}${f.unit ?? ''}`), acc,
      el('td', 'num-from', `${FROM[e.source]}${e.n > 1 && e.source !== 'mudlib' ? ` (${e.n.toLocaleString('en-US')})` : ''}`));
    t.append(r);
  }
  return t;
}

export interface NumberRow { id: string; name: string; figs: Figure[] }
export type NumbersTab = 'scar' | 'npcs' | 'weapons' | 'armour';
export interface NumbersDeps { scar: () => Figure[]; rows: (tab: Exclude<NumbersTab, 'scar'>) => NumberRow[]; open: (tab: NumbersTab, id: string) => void }

const TABS: [NumbersTab, string][] = [['scar', 'Scar'], ['npcs', 'NPCs'], ['weapons', 'Weapons'], ['armour', 'Armour']];
const COLS: Record<Exclude<NumbersTab, 'scar'>, [string, string][]> = {
  npcs: [['strength', 'STR'], ['dexterity', 'DEX'], ['constitution', 'CON'], ['intelligence', 'INT'], ['wisdom', 'WIS'], ['discipline', 'DIS'], ['average', 'Average'], ['hp', 'Hit points'], ['xp', 'Experience'], ['blow', 'Its blow']],
  weapons: [['hit', 'To-hit'], ['pen', 'Penetration'], ['blow', 'Scar\'s blow'], ['worth', 'Worth (gold)'], ['weight', 'Weight (kg)']],
  armour: [['ac', 'Armour class'], ['worth', 'Worth (gold)'], ['weight', 'Weight (kg)']],
};

export class NumbersView {
  private tab: NumbersTab = 'scar';
  private sort: { key: string; down: boolean } = { key: 'name', down: false };
  private filter = el('input');
  private bar = el('div', 'num-tabs');
  private sum = el('div', 'num-sum');
  private body = el('div', 'num-body');
  constructor(box: HTMLElement, private d: NumbersDeps) {
    this.filter.type = 'text'; this.filter.placeholder = 'Find…';
    this.filter.oninput = () => this.render();
    for (const [k, label] of TABS) { const b = el('button', 'num-tab', label); b.type = 'button'; b.dataset.tab = k; b.onclick = () => { this.tab = k; this.sort = { key: 'name', down: false }; this.render(); this.body.scrollTop = 0; }; this.bar.append(b); }
    this.bar.append(this.filter);
    box.append(this.bar, this.sum, this.body);
  }
  show(tab: NumbersTab) { this.tab = tab; this.render(); }
  render() {
    for (const b of this.bar.querySelectorAll<HTMLElement>('.num-tab')) b.classList.toggle('on', b.dataset.tab === this.tab);
    const q = this.filter.value.trim().toLowerCase();
    if (this.tab === 'scar') {
      const figs = this.d.scar().filter(f => !q || f.label.toLowerCase().includes(q));
      this.tally(figs);
      this.body.replaceChildren(figureTable(figs));
      return;
    }
    const tab = this.tab, cols = COLS[tab];
    const rows = this.d.rows(tab).filter(r => !q || r.name.toLowerCase().includes(q)).map(r => ({ ...r, by: new Map(r.figs.map(f => [f.key, f])) }));
    const { key, down } = this.sort;
    // (what isn't known goes last, whichever way it's sorted)
    rows.sort((a, b) => {
      if (key === 'name') return a.name.localeCompare(b.name) * (down ? -1 : 1);
      const x = a.by.get(key)?.est, y = b.by.get(key)?.est;
      return !x || !y ? (x ? -1 : y ? 1 : a.name.localeCompare(b.name)) : (x.value - y.value) * (down ? -1 : 1);
    });
    this.tally(rows.flatMap(r => cols.map(([k]) => r.by.get(k) ?? { key: k, label: k, est: null, how: '' })));
    const t = el('table', 'num-table num-wide'), head = el('tr');
    const th = (k: string, label: string) => { const h = el('th', 'num-sort', `${label}${key === k ? (down ? ' ▾' : ' ▴') : ''}`); h.onclick = () => { this.sort = { key: k, down: key === k ? !down : k !== 'name' }; this.render(); }; return h; };
    head.append(th('name', 'Name'), ...cols.map(([k, l]) => th(k, l)));
    t.append(head);
    for (const r of rows) {
      const tr = el('tr'), name = el('td', 'num-name num-open', r.name);
      name.onclick = () => this.d.open(tab, r.id);
      tr.append(name);
      for (const [k] of cols) {
        const f = r.by.get(k), e = f?.est, td = el('td', 'num-v');
        if (e) {
          td.append(el('span', `num-${grade(e)}`, digits(e.value, e.sd)), el('span', 'num-off', e.sd === 0 ? '' : ` ±${off(e.sd)}`));
          td.title = `${f!.how}\n\n${explain(e)}`;
        } else { td.append(el('span', 'num-none', '–')); if (f) td.title = f.how; }
        tr.append(td);
      }
      t.append(tr);
    }
    this.body.replaceChildren(t);
  }
  /** How much of what's shown is known, and how well. */
  private tally(figs: Figure[]) {
    const known = figs.filter(f => f.est), of = (g: string) => known.filter(f => grade(f.est) === g).length;
    const part = (g: string, words: string) => el('span', `num-${g}`, `${of(g).toLocaleString('en-US')} ${words}`);
    this.sum.replaceChildren(part('good', 'sure'), part('mid', 'fair'), part('low', 'rough'), el('span', 'num-none', `${(figs.length - known.length).toLocaleString('en-US')} not known`));
    this.sum.title = 'Accuracy: the chance a number is within 15% of the truth. Sure: 80% or more; fair: 50% or more; rough: less.';
  }
}
