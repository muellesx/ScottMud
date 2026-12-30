// The Shop panel: opened by itself when Scar walks into a shop (app.ts lists the shop quietly), one row per ware: its
// picture, its full name, what the Codex makes of it (to-hit and penetration, or armour class; its worth, what it
// sells back for) and its price, with a Buy button at the end. A click on a row shows the ware's whole Codex card in
// the pane at the right. At the foot: List again, and Sell all (the Sell macro; in a herb shop, the
// herbs marked sellable).

import type { Equipment, Item } from './equipment';
import { coinsShort, type ShopListing, type ShopWare } from './shop';
import { WEAPON_WORD, ARMOUR_WORD } from './places';

export interface ShopViewDeps {
  equipment: () => Equipment | undefined;
  /** The ware's picture (its Codex · Objects one), if it has one. */
  picture: (name: string) => Promise<string | null>;
  /** The ware's whole card, drawn into the pane (the Codex's, or what's known when it isn't in the Codex). */
  detail: (box: HTMLElement, ware: ShopWare) => void;
  buy: (ware: ShopWare) => Promise<void>;
  relist: () => void;
  sellAll: () => void;
  /** Whether the room buys anything (a pub doesn't: no Sell all). */
  buys: () => boolean;
  /** In a herb shop: how many stacks of herbs he marked sellable he has (Sell all sells those, nothing else); null in any other shop. */
  herbStacks: () => number | null;
  /** Can Scar act now (connected, not fighting)? */
  canAct: () => boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What the Codex knows of a ware as numbers, for sorting: weapon, armour or other (null: not in the Codex), its
 *  to-hit and penetration or its armour class. */
export interface WareNumbers { kind: 'weapon' | 'armour' | 'other' | null; hit?: number; pen?: number; ac?: number }
export function wareNumbers(E: Equipment | undefined, ware: ShopWare): WareNumbers {
  const it: Item | undefined = E?.find(ware.name) ?? undefined;
  if (!E || !it) {
    // (not in the Codex: the shop's own category, where its table has one, or the ware's name says which it is;
    // when neither does, it's left unknown rather than called "other")
    const c = ware.category ?? '';
    if (WEAPON_CATEGORY.test(c)) return { kind: 'weapon' };
    if (ARMOUR_CATEGORY.test(c)) return { kind: 'armour' };
    if (WEAPON_WORD.test(ware.name)) return { kind: 'weapon' };
    if (ARMOUR_WORD.test(ware.name)) return { kind: 'armour' };
    return { kind: ware.menu || (c && !/^general$/i.test(c)) ? 'other' : null };
  }
  if (it.slot === 'weapon') {
    const w = E.worth(it);
    if (!w) return { kind: 'weapon' };
    const even = Math.sqrt(Math.max(0, w.cc - 20)), split = E.weaponSplit(it);
    return { kind: 'weapon', hit: split?.hit ?? even, pen: split?.pen ?? even };
  }
  if (it.slot === 'armour') { const cb = E.combat(it); return { kind: 'armour', ac: cb ? cb.value : undefined }; }
  return { kind: 'other' };
}
const WEAPON_CATEGORY = /\b(?:weapons?|swords?|axes?|knives|knife|daggers?|clubs?|maces?|polearms?|spears?|halberds?|bows?|missiles?)\b/i;
const ARMOUR_CATEGORY = /\b(?:armou?rs?|helms?|helmets?|shields?|gloves?|gauntlets?|boots?|greaves?|bracers?|mail|robes?|cloaks?)\b/i;

/** How the list is ordered: as the shop lists it, best weapons first (others hidden), best armour first (others hidden),
 *  or cheapest first. */
export type ShopSort = 'shop' | 'hitpen' | 'ac' | 'price';
/**
 * The wares to show, in order. Hit/pen shows only weapons, best first by to-hit + penetration; AC only armour, highest
 * first. Wares the Codex hasn't measured (and whose kind the shop's category doesn't rule out) come last, in the shop's
 * order, since they may well be what's wanted.
 */
export function sortWares(wares: ShopWare[], sort: ShopSort, num: (w: ShopWare) => WareNumbers): ShopWare[] {
  if (sort === 'shop') return wares;
  if (sort === 'price') return [...wares].sort((a, b) => a.cc - b.cc);
  const want = sort === 'hitpen' ? 'weapon' : 'armour';
  const score = (n: WareNumbers) => sort === 'hitpen' ? (n.hit !== undefined && n.pen !== undefined ? n.hit + n.pen : undefined) : n.ac;
  const rows = wares.map(w => ({ w, n: num(w) })).filter(r => r.n.kind === want || r.n.kind === null);
  const known = rows.filter(r => score(r.n) !== undefined).sort((a, b) => score(b.n)! - score(a.n)! || a.w.cc - b.w.cc);
  return [...known, ...rows.filter(r => score(r.n) === undefined)].map(r => r.w);
}

/** What the Codex makes of a ware, in a line or two: how good it is, and what it's worth. */
export function wareStats(E: Equipment | undefined, name: string): { good: string; value: string; known: boolean } {
  const it: Item | undefined = E?.find(name) ?? undefined;
  if (!E || !it) return { good: 'Not in the Codex yet: click it to have it shown and appraised.', value: '', known: false };
  let good = '';
  const w = E.worth(it);
  if (it.slot === 'weapon' && w) {
    // (to-hit × penetration ≤ worth - 20, split by comparisons when there are any: as the Codex card has it)
    const even = Math.sqrt(Math.max(0, w.cc - 20)), split = E.weaponSplit(it);
    good = `${cap(it.classWord ?? it.kind ?? 'weapon')} · to-hit ≈${Math.round(split?.hit ?? even)} · pen ≈${Math.round(split?.pen ?? even)}`;
  } else if (it.slot === 'armour') {
    const cb = E.combat(it), wt = E.weight(it);
    good = [cap(it.kind || 'armour'), cb ? `AC ≈${Math.round(cb.value)}` : '', wt ? `${wt.kg >= 10 ? Math.round(wt.kg) : wt.kg.toFixed(1)} kg` : ''].filter(Boolean).join(' · ');
  } else good = cap(it.kind || 'other');
  const sells = E.sellValue(it.name) ?? E.estimatedSellValue(it.name);
  const value = [w ? `worth ≈${coinsShort(w.cc)}` : '', sells !== null && sells !== undefined ? `sells back for ≈${coinsShort(Math.round(sells))}` : ''].filter(Boolean).join(' · ');
  return { good, value, known: true };
}

export class ShopView {
  private title: HTMLElement;
  private list: HTMLElement;
  private pane: HTMLElement;
  private status: HTMLElement;
  private sellBtn: HTMLButtonElement;
  private listing: ShopListing | null = null;
  private selected: string | null = null;
  private busy = new Set<string>();
  /** Where the list came from when it isn't fresh ("Last listed 2 h ago"). */
  private note = '';
  private headings = new Map<string, string>();
  private sort: ShopSort = (localStorage.getItem('shopSort') as ShopSort | null) ?? 'shop';
  private sortBar: HTMLElement;

  constructor(private card: HTMLElement, private d: ShopViewDeps) {
    card.replaceChildren();
    const head = el('div', 'panel-head'); this.title = el('span', 'shop-title', 'Shop'); head.append(this.title);
    this.sortBar = el('div', 'shop-sort');
    this.sortBar.append(el('span', 'shop-sort-label', 'Sort'));
    const sorts: [ShopSort, string, string][] = [
      ['shop', 'As listed', 'In the shop\'s own order'],
      ['hitpen', 'Hit/Pen', 'Weapons only, best first (to-hit + penetration, as the Codex reckons them)'],
      ['ac', 'AC', 'Armour only, highest armour class first'],
      ['price', 'Price', 'Cheapest first'],
    ];
    for (const [k, label, tip] of sorts) {
      const b = el('button', 'shop-sort-btn', label); b.type = 'button'; b.title = tip; b.dataset.sort = k;
      b.onclick = () => { this.sort = k; localStorage.setItem('shopSort', k); this.render(); };
      this.sortBar.append(b);
    }
    const body = el('div', 'shop-body');
    this.list = el('div', 'shop-list');
    this.pane = el('div', 'shop-detail'); this.pane.hidden = true;
    body.append(this.list, this.pane);
    const foot = el('div', 'shop-foot');
    this.status = el('span', 'shop-status');
    const again = el('button', 'shop-again', '↻ List again'); again.type = 'button'; again.title = 'Ask the shop for its list again'; again.onclick = () => this.d.relist();
    this.sellBtn = el('button', 'shop-sell', '💰 Sell all'); this.sellBtn.type = 'button';
    this.sellBtn.onclick = () => this.d.sellAll();
    foot.append(this.status, el('span', 'spacer'), again, this.sellBtn);
    card.append(head, this.sortBar, body, foot);
  }

  /** What the shop has, as last listed. */
  wares(): ShopWare[] { return this.listing?.wares ?? []; }

  /** What the room has for sale: one list, or several as one, each under its heading (by the command that listed it). */
  show(shopName: string, listing: ShopListing, note?: string, headings?: Map<string, string>) {
    this.headings = headings ?? new Map();
    this.title.textContent = shopName;
    this.listing = listing;
    this.note = note ?? '';
    if (this.selected && !listing.wares.some(w => w.name === this.selected)) this.selected = null;
    this.render();
  }

  /** The Sell button for the kind of shop this is: herbs where herbs are bought, else his loot. */
  sellState() {
    const n = this.d.herbStacks(), ok = this.d.canAct();
    this.sellBtn.hidden = !this.d.buys();
    this.sellBtn.textContent = n === null ? '💰 Sell all' : '💰 Sell all herbs';
    this.sellBtn.disabled = !ok || n === 0;
    this.sellBtn.title = n === null ? 'Sell all: the Sell macro (everything in his pack that isn\'t kept, as /sell does)'
      : n ? `Sell every herb marked sellable (${n} stack${n === 1 ? '' : 's'}), and nothing else` : 'No herb he has is marked sellable (right-click one in Herbs to mark it)';
  }

  render() {
    const l = this.listing;
    this.list.replaceChildren();
    const ok = this.d.canAct();
    this.sellState();
    if (!l) { this.status.textContent = ''; return; }
    const n = l.wares.reduce((a, w) => a + w.count, 0), menu = !!n && l.wares.every(w => w.menu);
    this.status.textContent = `${l.empty || !n ? 'Nothing for sale.' : `${n} ${menu ? 'on the menu' : 'for sale'}${l.truncated ? ' (the shop shows only the first 30)' : ''}`}${this.note ? ` · ${this.note}${ok ? '' : ' (not connected)'}` : ''}`;
    if (!l.wares.length) this.list.append(el('p', 'muted shop-none', l.empty ? 'The store room is empty.' : 'Nothing for sale here.'));
    const E = this.d.equipment();
    // (weapons only, or armour only, says nothing of a herbalist's list or a pub's menu: as listed there)
    const gear = this.d.herbStacks() === null && l.wares.some(w => !w.menu || ['weapon', 'armour'].includes(wareNumbers(E, w).kind ?? ''));
    for (const b of this.sortBar.querySelectorAll<HTMLElement>('[data-sort=hitpen], [data-sort=ac]')) b.hidden = !gear;
    const sort = !gear && this.sort !== 'price' ? 'shop' : this.sort;
    for (const b of this.sortBar.querySelectorAll<HTMLElement>('.shop-sort-btn')) b.classList.toggle('on', b.dataset.sort === sort);
    const shown = sortWares(l.wares, sort, w => wareNumbers(E, w));
    if (l.wares.length && !shown.length) this.list.append(el('p', 'muted shop-none', sort === 'hitpen' ? 'No weapons for sale here.' : 'No armour for sale here.'));
    else if (shown.length < l.wares.length) this.status.textContent += ` · showing ${sort === 'hitpen' ? 'weapons' : 'armour'} only`;
    const several = sort === 'shop' && new Set(shown.map(w => w.list)).size > 1;
    let under: string | undefined;
    for (const w of shown) {
      if (several && w.list !== under) { under = w.list; this.list.append(el('h4', 'shop-heading', this.headings.get(under ?? '') ?? 'For sale')); }
      const row = el('div', `shop-row${w.name === this.selected ? ' sel' : ''}`);
      const thumb = el('div', 'shop-thumb', w.name.charAt(0).toUpperCase());
      void this.d.picture(E?.find(w.name)?.name ?? w.name).then(url => { if (!url) return; const img = el('img', 'shop-thumb'); img.src = url; img.alt = ''; thumb.replaceWith(img); });
      const st = w.menu && !E?.find(w.name) ? { good: '', value: '', known: true } : wareStats(E, w.name);
      const mid = el('div', 'shop-mid');
      mid.append(el('div', 'shop-name', `${cap(E?.find(w.name)?.name ?? w.name)}${w.count > 1 ? ` ×${w.count}` : ''}`), el('div', `shop-stats${st.known ? '' : ' unknown'}`, st.good));
      if (st.value) mid.append(el('div', 'shop-value', st.value));
      const price = el('div', 'shop-price', coinsShort(w.cc));
      if (w.maxCc > w.cc) { price.textContent += '+'; price.title = `From ${coinsShort(w.cc)} to ${coinsShort(w.maxCc)}: ${w.menu ? 'by size.' : 'each copy is priced by its own worth.'}`; }
      const buy = el('button', 'shop-buy', this.busy.has(w.name) ? 'Buying…' : 'Buy'); buy.type = 'button';
      buy.disabled = !ok || this.busy.has(w.name);
      buy.title = `Buy the ${w.name}${w.maxCc > w.cc && !w.menu ? ' (the shop picks which copy)' : ''}: ${coinsShort(w.cc)}`;
      buy.onclick = e => {
        e.stopPropagation();
        this.busy.add(w.name); this.render();
        void this.d.buy(w).finally(() => { this.busy.delete(w.name); this.render(); });
      };
      row.append(thumb, mid, price, buy);
      row.onclick = () => { this.selected = this.selected === w.name ? null : w.name; this.render(); };
      this.list.append(row);
    }
    const sel = this.selected ? l.wares.find(w => w.name === this.selected) : undefined;
    this.pane.hidden = !sel;
    const wide = this.card.classList.contains('shop-with-detail');
    this.card.classList.toggle('shop-with-detail', !!sel);
    if (sel) this.d.detail(this.pane, sel);
    // (grown wider for the card: moved left as far as it takes to stay on the picture)
    if (!!sel !== wide) requestAnimationFrame(() => {
      const layer = this.card.parentElement;
      if (!layer) return;
      const over = this.card.offsetLeft + this.card.offsetWidth - (layer.clientWidth - 6);
      if (over > 0) this.card.style.left = `${Math.max(0, this.card.offsetLeft - over)}px`;
    });
  }
}
