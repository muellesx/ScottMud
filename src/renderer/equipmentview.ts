// The Codex · Objects window: every item type read so far (left), grouped weapons by class and armour
// by where it's worn, sorted by how good each looks (or worth, weight, how long it lasts, name); the
// chosen one's entry (right): what it is, its readings with Scar's appraise skill then, and comparisons.
// Strength is shown as a bar with its margin: wide while Scar's appraise object is untrained.

import { skillLevel, Equipment, type Item } from './equipment';
import { effectivePen, penMod, strFactor } from './mechanics';

export interface EquipmentViewDeps {
  equipment: () => Equipment;
  /** What Scar wields and wears now (marked in the list). */
  wielded: () => string[];
  /** Its picture (painted in describe mode), if it has one. */
  picture?: (name: string) => Promise<string | null>;
  /** Paint its picture again (the player's ↻). */
  repaint?: (name: string) => Promise<boolean>;
  /** Paint a picture by itself when one opens without one (an object's own window: not while browsing the list). */
  autoPaint?: boolean;
  /** What it has done in Scar's fights. */
  combat?: () => import('./combatlog').CombatLog | undefined;
  /** A foe's name, from how the combat log files it. */
  foeLabel?: (key: string) => string;
  /** Whether the creature it was looted from had it on ("wielded", "wore"), from its NPC Codex entry; undefined if not known. */
  carriedBy?: (item: string, from: string) => string | undefined;
  /** One of Scar's stats as the Stats panel has it (bounds), for what he gets out of a weapon. */
  scarStat?: (k: 'strength' | 'dexterity') => { lo: number; hi: number } | null;
  /** A weapon's penetration as Scar's fights measured it (by the bare-hand yardstick), against its appraised one. */
  measuredPen?: (name: string) => { pen: number; appraised: number; blows: number } | null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const coins = (cc?: number) => {
  if (cc === undefined) return '?';
  const g = Math.floor(cc / 144), s = Math.floor((cc % 144) / 12), c = cc % 12;
  return [g && `${g} gc`, s && `${s} sc`, c && `${c} cc`].filter(Boolean).join(' ') || '0 cc';
};
type SortBy = 'strength' | 'sells' | 'worth' | 'weight' | 'lasts' | 'name';

/** Objects painted by themselves this session (tried once each). */
const autoPainted = new Set<string>();

export class EquipmentView {
  private selected: string | null = null;
  private filter: HTMLInputElement;
  private sortBy: HTMLSelectElement;
  private list: HTMLElement;
  private detail: HTMLElement;
  private opened = new Map<string, boolean>();

  constructor(private box: HTMLElement, private d: EquipmentViewDeps) {
    box.replaceChildren();
    const tools = el('div', 'pl-tools');
    this.filter = el('input'); this.filter.placeholder = 'Search items…';
    this.filter.oninput = () => this.render();
    this.sortBy = el('select');
    for (const [v, t] of [['strength', 'Sort by strength'], ['sells', 'Sort by what it sells for'], ['worth', 'Sort by worth'], ['weight', 'Sort by weight'], ['lasts', 'Sort by how long it lasts'], ['name', 'Sort by name']]) { const o = el('option', undefined, t); o.value = v; this.sortBy.append(o); }
    this.sortBy.value = localStorage.getItem('equipSort') ?? 'strength';
    this.sortBy.onchange = () => { localStorage.setItem('equipSort', this.sortBy.value); this.render(); };
    tools.append(this.filter, this.sortBy);
    const split = el('div', 'pl-split');
    this.list = el('div', 'pl-list npc-tree'); this.detail = el('div', 'pl-detail');
    split.append(this.list, this.detail);
    box.append(tools, split);
  }

  private latest(it: Item) { return it.readings.at(-1); }

  private sortKey(E: Equipment, it: Item): number | string {
    const r = this.latest(it);
    switch (this.sortBy.value as SortBy) {
      case 'strength': return (E.battleTested(it) ? 0 : 1000) - (E.strength(it)?.score ?? -99); // (battle tested first: only they rank)
      case 'worth': return -(r?.worthCc ?? -1);
      case 'sells': return -(E.sellValue(it.name) ?? -1);
      case 'weight': return -(r?.weightKg ?? -1);
      case 'lasts': return -(r?.lastMaxDays ?? -1);
      default: return it.name;
    }
  }

  private groupOf(it: Item): string {
    if (it.slot === 'weapon') return `Weapons · ${it.kind || 'unknown'}`;
    if (it.slot === 'armour') return `Armour · ${it.kind || 'unknown'}`;
    return 'Other';
  }

  /** Show this entry (from the room panel's "In this room"). */
  /** Open one entry. compact: the entry alone, no list or search (opened by clicking an item); the Codex button shows it all again. */
  reveal(id: string, compact = true) { this.selected = id; this.box.classList.toggle('eq-compact', compact); this.render(); }
  /** The whole Codex again: the list and the search. */
  full() { this.box.classList.remove('eq-compact'); this.render(); }

  render() {
    const E = this.d.equipment();
    const q = this.filter.value.trim().toLowerCase();
    const items = E.all.filter(i => !q || `${i.name} ${i.kind} ${i.desc ?? ''}`.toLowerCase().includes(q));
    const mine = new Set(this.d.wielded().map(n => E.find(n)?.id).filter(Boolean));
    const scroll = this.list.scrollTop;
    this.list.replaceChildren();
    // the item card (compact): the list is hidden, so only the scale for its strength bar is needed
    if (this.box.classList.contains('eq-compact')) {
      const scores = items.map(i => E.strength(i)).filter((x): x is { score: number; margin: number } => !!x);
      const lo = Math.min(...scores.map(s => s.score - s.margin), 0), hi = Math.max(...scores.map(s => s.score + s.margin), 1);
      this.renderDetail((this.selected ? E.get(this.selected) : undefined) ?? items[0], lo, hi);
      return;
    }
    if (!items.length) this.list.append(el('p', 'muted', E.all.length ? 'None match.' : 'Nothing yet. Items Scar loots or picks up are appraised quietly and filed here; your own "appraise …" and "compare … with …" are read too.'));
    const by = new Map<string, Item[]>();
    for (const it of items) { const g = this.groupOf(it); const l = by.get(g); if (l) l.push(it); else by.set(g, [it]); }
    // the scale for strength bars: across everything shown
    const scores = items.map(i => E.strength(i)).filter((x): x is { score: number; margin: number } => !!x);
    const lo = Math.min(...scores.map(s => s.score - s.margin), 0), hi = Math.max(...scores.map(s => s.score + s.margin), 1);
    for (const g of [...by.keys()].sort((a, b) => Number(a === 'Other') - Number(b === 'Other') || a.localeCompare(b))) {
      const list = by.get(g)!.sort((a, b) => { const x = this.sortKey(E, a), y = this.sortKey(E, b); return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y)); });
      const open = this.opened.get(g) ?? true;
      const node = el('div', 'qt-zone');
      const head = el('div', 'qt-zone-head');
      head.append(el('span', 'qt-arrow', open ? '▾' : '▸'), el('span', 'qt-zone-name', g), el('span', 'qt-zone-count', String(list.length)));
      head.onclick = () => { this.opened.set(g, !open); this.render(); };
      node.append(head);
      if (open) {
        const kids = el('div', 'qt-kids');
        for (const it of list) {
          const row = el('div', `qt-quest${it.id === this.selected ? ' sel' : ''}`);
          row.append(el('span', 'qt-icon', mine.has(it.id) ? '★' : '•'));
          const rare = /\b(unusual|peculiar|exotic)\b/i.exec(it.name)?.[1].toLowerCase();
          if (rare) row.classList.add(`rare-${rare}`);
          const t = el('span', 'qt-title', it.name);
          row.append(t, this.bar(E, it, lo, hi));
          if (mine.has(it.id)) row.title = 'Scar has this on now';
          row.onclick = () => { this.selected = it.id; this.render(); };
          kids.append(row);
        }
        node.append(kids);
      }
      this.list.append(node);
    }
    this.list.scrollTop = scroll;
    this.renderDetail((this.selected ? E.get(this.selected) : undefined) ?? items[0], lo, hi);
  }

  /** Strength as a bar: the estimate, with its margin shaded around it. */
  private bar(E: Equipment, it: Item, lo: number, hi: number): HTMLElement {
    const s = E.strength(it);
    const b = el('span', 'eq-bar');
    if (!s) { b.title = 'nothing to judge it by yet'; return b; }
    const pos = (v: number) => `${Math.round(((v - lo) / (hi - lo || 1)) * 100)}%`;
    const range = el('span', 'eq-range'); range.style.left = pos(s.score - s.margin); range.style.width = `calc(${pos(s.score + s.margin)} - ${pos(s.score - s.margin)})`;
    const mark = el('span', 'eq-mark'); mark.style.left = pos(s.score);
    b.append(range, mark);
    b.title = `Estimated strength ${s.score.toFixed(1)} ± ${s.margin.toFixed(1)} (within its kind)`;
    return b;
  }

  private renderDetail(it: Item | undefined, lo: number, hi: number) {
    const E = this.d.equipment();
    this.detail.replaceChildren();
    if (!it) return;
    this.selected = it.id;
    this.detail.append(el('h3', 'pl-title', it.name));
    // what it answers to in commands: right under its name
    { const names = [...new Set([...(it.words ?? []), ...(it.classWord ? [it.classWord] : [])])];
      if (names.length) { const a = el('div', 'eq-answers'); a.append(el('span', 'eq-answers-l', 'Answers to'), ...names.map(n => el('span', 'eq-word', n))); if (it.notWords?.length) a.title = `Not to: ${it.notWords.join(', ')}`; this.detail.append(a); } }
    // the head: its picture, with what matters most beside it in big type (to-hit and penetration, or armour class;
    // what it sells for; and how sure Scar's own fights make the Codex)
    const head = el('div', 'eq-picture-wrap');
    const big = el('div', 'eq-big');
    const stat = (label: string, value: string, tip: string, cls = '', note?: string) => { const b = el('div', `eq-stat ${cls}`); b.append(el('div', 'eq-stat-v', value), el('div', 'eq-stat-l', label)); if (note) b.append(el('div', 'eq-stat-note', note)); b.title = tip; big.append(b); };
    {
      const w = E.worth(it), split = E.weaponSplit(it), cb = E.combat(it);
      if (it.slot === 'weapon' && w) {
        const even = Math.sqrt(Math.max(0, w.cc - 20));
        const meas = this.d.measuredPen?.(it.name) ?? null;
        const hit = split?.hit ?? even, pen = meas?.pen ?? split?.pen ?? even;
        const how = meas ? `measured in his fights: ${meas.blows} blows on foes whose hit points his bare hands pinned (their penetration is the mudlib's own), each doing about half the attack's penetration. Its worth put it at ${Math.round(meas.appraised)}${Math.abs(meas.pen / meas.appraised - 1) > 0.15 ? `: its maker priced it ${meas.pen < meas.appraised ? 'above' : 'below'} what it does` : ''}` : split ? `its worth (to-hit × penetration ≤ worth - 20), split by ${split.compares} comparison${split.compares === 1 ? '' : 's'} with other weapons` : 'its worth (to-hit × penetration ≤ worth - 20), split evenly until a comparison with another weapon says how';
        const hitHow = split ? `its worth (to-hit × penetration ≤ worth - 20), split by ${split.compares} comparison${split.compares === 1 ? '' : 's'} with other weapons` : 'its worth (to-hit × penetration ≤ worth - 20), split evenly until a comparison with another weapon says how';
        const offPrice = !!meas && Math.abs(meas.pen / meas.appraised - 1) > 0.15;
        stat('To-hit', `≈${Math.round(hit)}`, `To-hit about ${Math.round(hit)}: ${hitHow}. An estimate: it holds only if the maker priced it at the formula's floor${offPrice ? `, and the fights say this one wasn't (its penetration is ${Math.round(meas!.pen)}, not the ${Math.round(meas!.appraised)} its worth implied), so its to-hit may be off as much` : ''}. Fights will measure it once enough misses are seen (the game's gagmisses off).\n\nFor Scar it's the same number: his skill doesn't change to-hit (std/combat/cbase.c cb_tohit). His DEX against the foe's, and how loaded each is, do, fight by fight.`);
        // penetration as Scar delivers it: his skill with this kind of weapon, and his strength (F_PENMOD, F_STR_FACTOR)
        const skillWord = E.weaponSkill(it);
        const sk = skillLevel(skillWord), str = this.d.scarStat?.('strength');
        const penV = (x: string) => `${meas || split ? '' : '≈'}${x}`;
        const penNote = meas ? 'measured' : undefined;
        const ceiling = meas ? '' : ' A ceiling, likewise.';
        if (sk !== null && skillWord && str) {
          const mid = (str.lo + str.hi) / 2, eff = effectivePen(pen, sk, mid);
          const skillPart = penMod(pen, pen) > 0 ? penMod(pen, sk) / penMod(pen, pen) : 0;
          stat('To-pen', penV(`${Math.round(pen)}${Math.round(eff) !== Math.round(pen) ? ` (${Math.round(eff)})` : ''}`), `Penetration about ${Math.round(pen)}: ${how}.${ceiling}\n\nIn brackets, Scar's: about ${Math.round(eff)}: his ${(it.classWord ?? it.kind)} skill (${skillWord}, level ${sk}) lets him use ${Math.round(skillPart * 100)}% of it (F_PENMOD), and his strength (STR ${str.lo === str.hi ? str.lo : `${str.lo}–${str.hi}`}) puts ${Math.round(strFactor(mid))}% behind it, against STR 100 (F_STR_FACTOR). Training ${(it.classWord ?? it.kind)} raises it up to the weapon's own ${Math.round(pen)}.`, '', penNote);
        } else stat('To-pen', penV(`${Math.round(pen)}`), `Penetration about ${Math.round(pen)}: ${how}.${ceiling}\n\nWhat Scar gets out of it depends on his skill with ${it.classWord ?? it.kind ?? 'this weapon'} and his strength: type "skills" once and it shows here.`, '', penNote);
      } else if (cb && it.slot === 'armour') {
        stat('Armour class', `${Math.round(cb.value)}`, `Armour class about ${Math.round(cb.value)} (${Math.round(cb.lo)}–${Math.round(cb.hi)}), from its worth: 20 + ac × (ac + 21) / 3 (sys/formulas.h). A ceiling: a maker may price it higher.`);
        // its weight: armour's other price, what it costs him to carry (std/living/inventory.c: he can carry STR + 10 kg)
        const wt = E.weight(it), str = this.d.scarStat?.('strength');
        if (wt) stat('Weight', wt.kg >= 10 ? `${Math.round(wt.kg)} kg` : `${wt.kg.toFixed(1)} kg`, `About ${wt.kg.toFixed(1)} kg (${wt.lo.toFixed(1)}–${wt.hi.toFixed(1)}), from its appraisals, each corrected for the game's known bias at the skill it was read at.${str ? ` About ${Math.round(wt.kg / ((str.lo + str.hi) / 2 + 10) * 100)}% of the ${Math.round((str.lo + str.hi) / 2 + 10)} kg Scar can carry (STR + 10 kg).` : ''}`);
      }
      const sells = E.sellValue(it.name) ?? E.estimatedSellValue(it.name);
      if (sells !== null) stat('Sells for', sells >= 72 ? `${Math.round(sells / 144)} gold` : '< 1 gold', E.sellValue(it.name) !== null ? 'What shops have paid for it (or offered) at Scar\'s trading now.' : 'Estimated from its worth and what shops pay: not sold or quoted yet.', 'eq-stat-money');
      // one Confidence: how sure the Codex is of how good it is (within 15%), from everything it rests on: fights where
      // there are any (they count most), appraisals and comparisons where not
      const erfc = (x: number) => { const t = 1 / (1 + 0.3275911 * x); return 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); };
      const sv = E.strength(it);
      if (sv && (it.slot === 'weapon' || it.slot === 'armour')) {
        // (strength is in doublings of worth; worth goes with about the square of fighting value: 15% of that is 2·log2(1.15))
        const sure = Math.round(100 * erfc((2 * Math.log2(1.15) / Math.max(1e-6, sv.margin)) / Math.SQRT2));
        const fought = it.slot === 'weapon' ? E.combatOf?.(it) ?? null : null;
        const basis = fought && fought.blows >= 5 ? `mostly Scar's fights with it (${fought.blows} blows, each foe's armour and hit points and his own skill and strength taken out), with its appraisals and comparisons behind them` : `its appraisals and comparisons with others of its kind (no fights with it yet: wield it for a few and this rises fast)`;
        stat('Confidence', `${sure}%`, `How sure the Codex is of how good it is: a ${sure}% chance it's within 15% of where it's put. Resting on ${basis}.`, sure >= 80 ? 'eq-stat-good' : sure >= 50 ? 'eq-stat-mid' : 'eq-stat-low');
      }
    }
    // the Codex ranking: where it stands among every weapon (or every piece of armour) in the Codex, by its strength
    // (its worth new, from appraisals and sales, moved by comparisons: worth is set from to-hit × penetration, or from
    // armour class, the same way for every kind, so it ranks across kinds)
    const rankBox = (() => {
      if (it.slot === 'other') return null;
      // (only what has been battle tested ranks: an estimate from worth alone doesn't earn a place)
      if (!E.battleTested(it)) {
        const need = it.slot === 'weapon' ? Equipment.TESTED_WEAPON_BLOWS : Equipment.TESTED_ARMOUR_BLOWS, have = E.fightBlows(it);
        const box = el('div', 'eq-rank eq-rank-untested');
        box.append(el('div', 'eq-rank-top', 'Unranked'), el('div', 'eq-rank-of', `not battle tested (${have}/${need} blows)`));
        box.title = it.slot === 'weapon'
          ? `Only battle-tested weapons are ranked: ${need}+ blows struck with it. ${have} so far.`
          : `Only battle-tested armour is ranked: ${need}+ blows landed on him where it was worn. ${have} so far.`;
        return box;
      }
      const ranked = E.all.filter(x => x.slot === it.slot && E.battleTested(x)).map(x => ({ x, s: E.strength(x) })).filter((r): r is { x: Item; s: { score: number; margin: number } } => !!r.s).sort((a, b) => b.s.score - a.s.score);
      const i = ranked.findIndex(r => r.x === it);
      if (i < 0) return null;
      const me = ranked[i].s;
      // how far it could move: the places its margin spans
      const best = ranked.filter(r => r.s.score > me.score + me.margin).length + 1, worst = ranked.filter(r => r.s.score >= me.score - me.margin).length;
      const box = el('div', 'eq-rank');
      const top = el('div', 'eq-rank-top');
      top.append(el('span', 'eq-rank-v', `#${i + 1}`), el('span', 'eq-rank-of', `of ${ranked.length} battle-tested ${it.slot === 'weapon' ? 'weapons' : 'pieces of armour'}`));
      const bar = el('div', 'eq-rank-bar');
      // (the best at the right: #1 the far end)
      const pos = (k: number) => `${ranked.length > 1 ? ((ranked.length - k) / (ranked.length - 1)) * 100 : 100}%`;
      const span = el('div', 'eq-rank-span'); span.style.left = pos(worst); span.style.width = `calc(${pos(best)} - ${pos(worst)})`;
      const mark = el('div', 'eq-rank-mark'); mark.style.left = pos(i + 1);
      bar.append(span, mark);
      box.append(top, bar);
      box.title = `#${i + 1} of every battle-tested ${it.slot === 'weapon' ? 'weapon' : 'piece of armour'} in the Codex, best first, by its strength: what Scar's fights measured, where there are enough of them, else its worth new (appraisals and sales, read through the game's own arithmetic), moved by comparisons.${best !== worst ? ` Sure enough to place it between #${best} and #${worst}.` : ''}`;
      return box;
    })();
    const right = el('div', 'eq-head-right');
    const numbers = el('div', 'eq-numbers');
    numbers.append(big);
    if (rankBox) numbers.append(rankBox);
    // (its description wraps where the tiles end)
    if (it.desc) numbers.append(el('p', 'eq-head-desc', it.desc));
    right.append(numbers);
    head.append(right);
    this.detail.append(head);
    const r = this.latest(it);
    this.detail.append(el('div', 'pl-facts muted', [
      it.slot === 'weapon' ? `${it.kind || 'weapon'}${it.hands ? `, wielded in ${it.hands}` : ''}${it.damage?.length ? `, ${it.damage.join(' and ')}` : ''}` : it.slot === 'armour' ? `armour: ${it.kind}` : 'not known to be gear yet',
      `Scar's appraise object: ${E.skill}`,
    ].join(' · ')));
    if (it.imbuements?.length) this.detail.append(el('div', 'pl-facts eq-imbued', `✦ Imbued: ${it.imbuements.map(x => `${x.effect} (${x.stone}${x.strength ? `, ${x.strength}` : ''})`).join('; ')}. Never sold.`));
    if (it.marks?.length) this.detail.append(el('div', 'pl-seen muted', `Possibly imbued, not known yet: ${it.marks.join(' ')}`));
    // where it was found last (most often a kill: who had it)
    { const x = [...(it.sources ?? [])].sort((a, b) => b.last.localeCompare(a.last))[0];
      if (x) {
        const place = x.room ? ` at ${x.room}` : '';
        const wielder = x.how === 'looted' && x.from ? this.d.carriedBy?.(it.name, x.from) : undefined;
        const text = x.how === 'looted' ? `Last found on ${/^[A-Z]/.test(x.from ?? '') ? '' : 'a '}${x.from ?? 'corpse'}${wielder ? `, who ${wielder} it` : ''}${place}`
          : x.how === 'bought' ? `Last bought${place}${x.from ? ` from the ${x.from}` : ''}${x.cc ? ` for ${coins(x.cc)}` : ''}`
          : x.how === 'for sale' ? `Last seen for sale${place}${x.cc ? `, ${coins(x.cc)}` : ''}`
          : x.how === 'given' ? `Last given by ${x.from ?? 'someone'}${place}`
          : x.how === 'container' ? `Last taken from the ${x.from ?? 'container'}${place}`
          : `Last picked up${x.room ? ` at ${x.room}` : ' off the ground'}`;
        const row = el('div', 'pl-facts'); row.append(document.createTextNode(text), el('span', 'muted', ` · ${when(x.last)}${x.times > 1 ? ` · found ${x.times} times there` : ''}`));
        this.detail.append(row);
      } }
    // what following its hints found (describe mode): "exa carvings", "read carvings"
    for (const d of it.details ?? []) { const p = el('p', 'pl-look'); p.append(el('span', 'muted', `${d.cmd}: `), document.createTextNode(d.text)); this.detail.append(p); }
    // its picture, at the top, if it has one
    if (this.d.picture) { const want = it.id; void this.d.picture(it.name).then(url => {
      if (this.selected !== want) return;
      const wrap = el('div', 'eq-picture-side');
      if (url) { const img = el('img', 'eq-picture'); img.src = url; img.alt = ''; wrap.append(img); }
      if (this.d.repaint) {
        const b = el('button', 'eq-repaint', url ? '↻ Repaint' : 'Paint a picture');
        b.title = 'Paint this object\'s picture (again): one Gemini image';
        b.onclick = async () => { b.disabled = true; b.textContent = 'Painting…'; try { await this.d.repaint!(it.name); } finally { if (b.isConnected) this.render(); } };
        wrap.append(b);
        // no picture yet: painted now, once a session for each (a failed paint isn't tried again on every redraw)
        if (!url && this.d.autoPaint && !autoPainted.has(it.name)) { autoPainted.add(it.name); b.click(); }
      }
      head.prepend(wrap);
    }); }
    // the kind (every copy alike: worth, weight, size), then the copy last looked at (its wear)
    if (r) this.detail.append(el('div', 'pl-facts', [
      r.weightKg !== undefined ? `${r.weightKg} kg` : '', r.volumeL !== undefined ? `${r.volumeL < 1 ? `${Math.round(r.volumeL * 1000)} ml` : `${r.volumeL} l`}` : '',
    ].filter(Boolean).join(' · ')));
    if (r && (r.condition || r.lastMaxDays !== undefined)) this.detail.append(el('div', 'pl-seen muted', `The copy last looked at: ${[r.condition ? `${r.condition} condition` : '', r.lastMaxDays !== undefined ? `lasts ${r.lastMinDays}–${r.lastMaxDays} days` : ''].filter(Boolean).join(', ')} (${when(r.at)})`));
    if (it.variants?.length) this.detail.append(el('div', 'pl-seen muted', `Also seen as: ${it.variants.join(', ')} (the same kind of object)`));
  }
}
