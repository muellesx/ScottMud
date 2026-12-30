// The overlay behind a selling flag's name in the room panel: the command that lists what the room sells of that kind
// (listings.ts), to see, try and change. It also comes up by itself when neither ScottMud nor Claude could find the
// command of a flag the player ticked.

import { roomTitle, type Room } from './mapper';
import { placeDef, type SaleId } from './roomfacts';
import { ASKS, tidyCmd } from './listings';
import { coinsShort, parseListing } from './shop';

export interface ListingDeps {
  room(id: string): Room | undefined;
  /** The command in use: null or '' when none is known. */
  command(r: Room, id: SaleId): string | null;
  /** Keep the player's command ('': take it back, for ScottMud to find its own). */
  save(r: Room, id: SaleId, cmd: string): void;
  /** Why nothing can be asked there now ('' when it can). */
  why(r: Room): string;
  ask(cmd: string): Promise<string>;
  /** Have Claude look for it. */
  find(r: Room, id: SaleId): void;
}

export class ListingDialog {
  constructor(private d: ListingDeps) {}
  private get dlg() { return document.getElementById('listing-dlg') as HTMLDialogElement; }
  get isOpen() { return this.dlg.open; }

  /** note: why he's being asked, when it opens by itself. */
  open(roomId: string, id: SaleId, note = '') {
    const r = this.d.room(roomId), body = document.getElementById('listing-dlg-body')!, dlg = this.dlg;
    if (!r) return;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    const button = (text: string, act: () => void) => { const b = el('button', '', text); b.type = 'button'; b.onclick = act; return b; };
    const had = this.d.command(r, id) ?? '', rec = r.listings?.[id];
    const input = el('input'); input.type = 'text'; input.value = had; input.placeholder = 'e.g. list equipment, read menu'; input.spellcheck = false;
    const from = !had ? (rec ? 'Looked for, and not found yet.' : 'Not known yet: ScottMud looks for it when Scar is next here.')
      : rec?.cmd !== had ? 'It has worked here before.' : { player: 'Set by you.', claude: 'Found by Claude.', seen: 'Found by ScottMud: it worked here.' }[rec.by];
    const out = el('div', 'listing-out'), no = this.d.why(r);
    const save = () => { const v = tidyCmd(input.value); if (v !== had || (v && rec?.by !== 'player')) this.d.save(r, id, v); dlg.close(); };
    const attempt = button('Try it', () => {
      const cmd = tidyCmd(input.value);
      if (!ASKS.test(cmd)) { out.textContent = cmd ? 'Only a command that looks can be tried here: list, browse, read, examine.' : 'Type a command first.'; return; }
      attempt.disabled = true; out.textContent = 'Asking…';
      void this.d.ask(cmd).then(reply => {
        attempt.disabled = false;
        const w = parseListing(cmd, reply).wares;
        out.replaceChildren(...(w.length ? [el('div', '', `Lists ${w.length} thing${w.length === 1 ? '' : 's'}:`), el('div', 'muted', w.slice(0, 12).map(x => `${x.name} (${coinsShort(x.cc)})`).join(', ') + (w.length > 12 ? '…' : ''))]
          : [el('div', '', 'Nothing with a price in the reply:'), el('pre', '', reply.trim().split('\n').slice(0, 8).join('\n') || '(no reply)')]));
      });
    });
    const find = button('Have Claude find it', () => { dlg.close(); this.d.find(r, id); });
    for (const b of [attempt, find]) if (no) { b.disabled = true; b.title = no; }
    const ok = button('Save', save); ok.classList.add('primary');
    const acts = el('div', 'listing-acts');
    acts.append(attempt, find, el('span', 'spacer'), button('Cancel', () => dlg.close()), ok);
    input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); save(); } };
    const label = el('label', 'listing-field', 'Listing command'); label.append(input);
    body.replaceChildren(el('h3', '', `How its ${placeDef(id).label.replace(/^Sells /, '').toLowerCase()} ${/s$/.test(placeDef(id).label) ? 'are' : 'is'} listed`), el('div', 'muted', roomTitle(r).replace(/\.$/, '')), ...(note ? [el('p', 'listing-note', note)] : []),
      label, el('div', 'muted', `${from} Left empty, ScottMud finds its own.`), out, acts);
    dlg.querySelector<HTMLButtonElement>('.item-close')!.onclick = () => dlg.close();
    dlg.onclick = e => { if (e.target === dlg) dlg.close(); }; // (a click outside it, on the backdrop)
    if (!dlg.open) dlg.showModal();
    input.focus(); input.select();
  }
}
