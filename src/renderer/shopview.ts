// The Shop panel: opened by itself when Scar walks into a shop (app.ts lists the shop quietly), one row per ware: its
// picture, its full name, what the Codex makes of it (to-hit and penetration, or armour class; its worth, what it
// sells back for) and its price, with a Buy button at the end. A click on a row shows the ware's whole Codex card in
// the pane at the right. At the foot: List again, and Sell all (the Sell macro).

import type { Equipment, Item } from './equipment';
import { coinsShort, type ShopListing, type ShopWare } from './shop';

export interface ShopViewDeps {
  equipment: () => Equipment | undefined;
  /** The ware's picture (its Codex · Objects one), if it has one. */
  picture: (name: string) => Promise<string | null>;
  /** The ware's whole card, drawn into the pane (the Codex's, or what's known when it isn't in the Codex). */
  detail: (box: HTMLElement, ware: ShopWare) => void;
  buy: (ware: ShopWare) => Promise<void>;
  relist: () => void;
  sellAll: () => void;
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

  constructor(private card: HTMLElement, private d: ShopViewDeps) {
    card.replaceChildren();
    const head = el('div', 'panel-head'); this.title = el('span', 'shop-title', 'Shop'); head.append(this.title);
    const body = el('div', 'shop-body');
    this.list = el('div', 'shop-list');
    this.pane = el('div', 'shop-detail'); this.pane.hidden = true;
    body.append(this.list, this.pane);
    const foot = el('div', 'shop-foot');
    this.status = el('span', 'shop-status');
    const again = el('button', 'shop-again', '↻ List again'); again.type = 'button'; again.title = 'Ask the shop for its list again ("list")'; again.onclick = () => this.d.relist();
    this.sellBtn = el('button', 'shop-sell', '💰 Sell all'); this.sellBtn.type = 'button';
    this.sellBtn.title = 'Sell all: the Sell macro (everything in his pack that isn\'t kept, as /sell does)';
    this.sellBtn.onclick = () => this.d.sellAll();
    foot.append(this.status, el('span', 'spacer'), again, this.sellBtn);
    card.append(head, body, foot);
  }

  /** A shop's list, freshly read. */
  show(shopName: string, listing: ShopListing, note?: string) {
    this.title.textContent = shopName;
    this.listing = listing;
    this.note = note ?? '';
    if (this.selected && !listing.wares.some(w => w.name === this.selected)) this.selected = null;
    this.render();
  }

  render() {
    const l = this.listing;
    this.list.replaceChildren();
    const ok = this.d.canAct();
    this.sellBtn.disabled = !ok;
    if (!l) { this.status.textContent = ''; return; }
    const n = l.wares.reduce((a, w) => a + w.count, 0);
    this.status.textContent = `${l.empty || !n ? 'Nothing for sale.' : `${n} for sale${l.truncated ? ' (the shop shows only the first 30)' : ''}`}${this.note ? ` · ${this.note}${ok ? '' : ' (not connected)'}` : ''}`;
    if (!l.wares.length) this.list.append(el('p', 'muted shop-none', l.empty ? 'The store room is empty.' : 'Nothing for sale here.'));
    const E = this.d.equipment();
    for (const w of l.wares) {
      const row = el('div', `shop-row${w.name === this.selected ? ' sel' : ''}`);
      const thumb = el('div', 'shop-thumb', w.name.charAt(0).toUpperCase());
      void this.d.picture(E?.find(w.name)?.name ?? w.name).then(url => { if (!url) return; const img = el('img', 'shop-thumb'); img.src = url; img.alt = ''; thumb.replaceWith(img); });
      const st = wareStats(E, w.name);
      const mid = el('div', 'shop-mid');
      mid.append(el('div', 'shop-name', `${cap(E?.find(w.name)?.name ?? w.name)}${w.count > 1 ? ` ×${w.count}` : ''}`), el('div', `shop-stats${st.known ? '' : ' unknown'}`, st.good));
      if (st.value) mid.append(el('div', 'shop-value', st.value));
      const price = el('div', 'shop-price', coinsShort(w.cc));
      if (w.maxCc > w.cc) { price.textContent += '+'; price.title = `From ${coinsShort(w.cc)} to ${coinsShort(w.maxCc)}: each copy is priced by its own worth.`; }
      const buy = el('button', 'shop-buy', this.busy.has(w.name) ? 'Buying…' : 'Buy'); buy.type = 'button';
      buy.disabled = !ok || this.busy.has(w.name);
      buy.title = `Buy the ${w.name}${w.maxCc > w.cc ? ' (the shop picks which copy)' : ''}: ${coinsShort(w.cc)}`;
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
