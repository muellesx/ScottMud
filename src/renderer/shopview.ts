// The Shop panel: opened by itself when Scar walks into a shop (app.ts lists the shop quietly), one row per ware: its
// picture, its full name, what the Codex makes of it (to-hit and penetration, or armour class; its worth, what it
// sells back for) and its price, with a Buy button at the end, and one that buys several (ten, or what the shop allows). A click on a row shows the ware's whole Codex card in
// the pane at the right. At the foot: List again, and Sell all (the Sell macro; in a herb shop, the
// herbs marked sellable).

import type { Equipment, Item } from './equipment';
import { coinsShort, type ShopListing, type ShopWare } from './shop';
import { WEAPON_WORD, ARMOUR_WORD } from './places';
import { kindLabel, wareTabs, type WareKind } from './warekinds';

export interface ShopViewDeps {
  equipment: () => Equipment | undefined;
  /** The ware's picture (its Codex · Objects one), if it has one. */
  picture: (name: string) => Promise<string | null>;
  /** The ware's whole card, drawn into the pane (the Codex's, or what's known when it isn't in the Codex). */
  detail: (box: HTMLElement, ware: ShopWare) => void;
  buy: (ware: ShopWare, n?: number) => Promise<void>;
  /** How many a bulk buy asks for in this shop, whether the player set it, and the most the shop says it sells (null: it hasn't said). */
  bulk: () => { n: number; set: boolean; limit: number | null };
  setBulk: (n: number | null) => void;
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

/** How a tab is ordered: cheapest first, best weapons first, or best armour first. */
export type ShopSort = 'price' | 'hitpen' | 'ac';
/**
 * The wares of a tab in order: by price; weapons best first by to-hit + penetration; armour highest class first. Those the
 * Codex hasn't measured come last, cheapest first, since they may well be what's wanted.
 */
export function sortWares(wares: ShopWare[], sort: ShopSort, num: (w: ShopWare) => WareNumbers): ShopWare[] {
  const cheap = [...wares].sort((a, b) => a.cc - b.cc || a.name.localeCompare(b.name));
  if (sort === 'price') return cheap;
  const score = (w: ShopWare) => { const n = num(w); return sort === 'hitpen' ? (n.hit !== undefined && n.pen !== undefined ? n.hit + n.pen : undefined) : n.ac; };
  const rows = cheap.map(w => ({ w, n: score(w) }));
  return [...rows.filter(x => x.n !== undefined).sort((a, b) => b.n! - a.n!), ...rows.filter(x => x.n === undefined)].map(x => x.w);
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
  private bulkBox: HTMLInputElement;
  private listing: ShopListing | null = null;
  private selected: string | null = null;
  private busy = new Set<string>();
  /** Where the list came from when it isn't fresh ("Last listed 2 h ago"). */
  private note = '';
  private kinds = new Map<string, WareKind>();
  /** The tab shown (a room that sells one kind of thing has no tabs). */
  private tab: WareKind | null = null;
  private tabBar: HTMLElement;
  private sort: ShopSort = 'price';
  private sortBar: HTMLElement;

  constructor(private card: HTMLElement, private d: ShopViewDeps) {
    card.replaceChildren();
    const head = el('div', 'panel-head'); this.title = el('span', 'shop-title', 'Shop'); head.append(this.title);
    this.tabBar = el('div', 'shop-tabs');
    this.sortBar = el('div', 'shop-sort');
    this.sortBar.append(el('span', 'shop-sort-label', 'Sort'));
    const sorts: [ShopSort, string, string][] = [
      ['price', 'Price', 'Cheapest first'],
      ['hitpen', 'Hit/Pen', 'Best first (to-hit + penetration, as the Codex reckons them)'],
      ['ac', 'AC', 'Highest armour class first'],
    ];
    for (const [k, label, tip] of sorts) {
      const b = el('button', 'shop-sort-btn', label); b.type = 'button'; b.title = tip; b.dataset.sort = k;
      b.onclick = () => { this.sort = k; this.render(); };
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
    this.bulkBox = el('input', 'shop-bulk'); this.bulkBox.type = 'number'; this.bulkBox.min = '1'; this.bulkBox.max = '99';
    this.bulkBox.onchange = () => { const v = this.bulkBox.value.trim(), n = Number(v); this.d.setBulk(v && n >= 1 && n <= 99 ? n : null); this.bulkBox.blur(); this.render(); };
    this.bulkBox.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') this.bulkBox.blur(); };
    const bulk = el('label', 'shop-bulk-label', 'Bulk'); bulk.append(this.bulkBox);
    foot.append(this.status, el('span', 'spacer'), bulk, again, this.sellBtn);
    card.append(head, this.tabBar, this.sortBar, body, foot);
  }

  /** What the shop has, as last listed. */
  wares(): ShopWare[] { return this.listing?.wares ?? []; }

  /** What the room has for sale, all its lists as one: a tab for each kind of thing (warekinds.ts), where there's more than one. */
  show(shopName: string, listing: ShopListing, note?: string, kinds?: Map<string, WareKind>) {
    this.kinds = kinds ?? new Map();
    if (shopName !== this.title.textContent) { this.tab = null; this.sort = 'price'; }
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
    const ok = this.d.canAct(), bulk = this.d.bulk();
    this.sellState();
    if (document.activeElement !== this.bulkBox) this.bulkBox.value = String(bulk.n);
    (this.bulkBox.parentElement as HTMLElement).title = `How many the second Buy button buys in this shop${bulk.set ? ' (set by you; empty it to have it worked out)' : ''}.${bulk.limit ? ` The shop sells at most ${bulk.limit} at a time.` : ''}`;
    if (!l) { this.status.textContent = ''; return; }
    const n = l.wares.reduce((a, w) => a + w.count, 0), menu = !!n && l.wares.every(w => w.menu);
    this.status.textContent = `${l.empty || !n ? 'Nothing for sale.' : `${n} ${menu ? 'on the menu' : 'for sale'}${l.truncated ? ' (the shop shows only the first 30)' : ''}`}${this.note ? ` · ${this.note}${ok ? '' : ' (not connected)'}` : ''}`;
    if (!l.wares.length) this.list.append(el('p', 'muted shop-none', l.empty ? 'The store room is empty.' : 'Nothing for sale here.'));
    const E = this.d.equipment();
    const tabs = wareTabs(l.wares, this.kinds), tab = tabs.find(t => t.kind === this.tab) ?? tabs[0];
    this.tabBar.hidden = tabs.length < 2;
    this.tabBar.replaceChildren(...(tabs.length < 2 ? [] : tabs.map(t => {
      const b = el('button', t === tab ? 'active' : undefined, kindLabel(t.kind)); b.type = 'button'; b.append(el('span', 'count', String(t.wares.length)));
      b.onclick = () => { this.tab = t.kind; this.selected = null; this.render(); this.list.scrollTop = 0; };
      return b;
    })));
    // (by price; weapons and armour by how good they are too)
    const by: ShopSort | null = tab?.kind === 'weapons' ? 'hitpen' : tab?.kind === 'armour' ? 'ac' : null, sort = by && this.sort === by ? by : 'price';
    this.sortBar.hidden = !by;
    for (const b of this.sortBar.querySelectorAll<HTMLElement>('.shop-sort-btn')) { b.hidden = b.dataset.sort !== 'price' && b.dataset.sort !== by; b.classList.toggle('on', b.dataset.sort === sort); }
    for (const w of sortWares(tab?.wares ?? [], sort, x => wareNumbers(E, x))) {
      const row = el('div', `shop-row${w.name === this.selected ? ' sel' : ''}`);
      const thumb = el('div', 'shop-thumb', w.name.charAt(0).toUpperCase());
      void this.d.picture(E?.find(w.name)?.name ?? w.name).then(url => { if (!url) return; const img = el('img', 'shop-thumb'); img.src = url; img.alt = ''; thumb.replaceWith(img); });
      const st = w.menu && !E?.find(w.name) ? { good: '', value: '', known: true } : wareStats(E, w.name);
      const mid = el('div', 'shop-mid');
      mid.append(el('div', 'shop-name', `${cap(E?.find(w.name)?.name ?? w.name)}${w.count > 1 ? ` ×${w.count}` : ''}`), el('div', `shop-stats${st.known ? '' : ' unknown'}`, st.good));
      if (st.value) mid.append(el('div', 'shop-value', st.value));
      const price = el('div', 'shop-price', w.unpriced ? '?' : coinsShort(w.cc)); if (w.unpriced) price.title = 'What it costs isn\'t known yet';
      if (w.maxCc > w.cc) { price.textContent += '+'; price.title = `From ${coinsShort(w.cc)} to ${coinsShort(w.maxCc)}: ${w.menu ? 'by size.' : 'each copy is priced by its own worth.'}`; }
      const buy = el('button', 'shop-buy', this.busy.has(w.name) ? 'Buying…' : 'Buy'); buy.type = 'button';
      buy.disabled = !ok || this.busy.has(w.name);
      buy.title = `Buy the ${w.name}${w.maxCc > w.cc && !w.menu ? ' (the shop picks which copy)' : ''}${w.unpriced ? '' : `: ${coinsShort(w.cc)}`}`;
      buy.onclick = e => {
        e.stopPropagation();
        this.busy.add(w.name); this.render();
        void this.d.buy(w).finally(() => { this.busy.delete(w.name); this.render(); });
      };
      // (off a shelf, no more than there are)
      const many = w.menu ? bulk.n : Math.min(bulk.n, w.count), lots = el('button', 'shop-buy shop-buy-many', `Buy ${many > 1 ? many : bulk.n}`); lots.type = 'button';
      lots.disabled = buy.disabled || many < 2;
      lots.title = many < 2 ? (w.count < 2 && !w.menu ? 'There\'s only one here' : 'This shop sells one at a time') : `Buy ${many} of the ${w.name}: about ${coinsShort(w.cc * many)}`;
      lots.onclick = e => {
        e.stopPropagation();
        this.busy.add(w.name); this.render();
        void this.d.buy(w, many).finally(() => { this.busy.delete(w.name); this.render(); });
      };
      if (tab?.kind === 'lodging') lots.style.visibility = 'hidden'; // (one bed is enough)
      row.append(thumb, mid, price, buy, lots);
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
