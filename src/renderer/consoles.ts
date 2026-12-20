// Extra consoles above the main one, in the console column. The main console is where every line goes that no other
// console's filter takes; a line a filter takes moves to that console instead. Each console's filter is its own:
// the combat mechanics as ScottMud reads them (a blow it counted, a miss, a kill, a spell's or special's line) and/or
// patterns of text, and it shows either always or only while a fight is on. Kept between sessions (localStorage
// 'consoles').

import { Output } from './output';

export interface ConsoleDef {
  id: string;
  name: string;
  /** Take the combat mechanics (see isCombatLine and the line handler's blow marks). */
  combat: boolean;
  /** Lines whose text matches any of these (regular expressions, case ignored) move here. */
  patterns: string[];
  /** 'combat': on screen only during a fight (and a little after); 'always': always. */
  show: 'always' | 'combat';
  /** Its share of the console column's height, 0 to 1. */
  size: number;
}

/** None but the main one to start with (a Combat console was tried, 2026-12-20, and taken away: everything in one). */
export const DEFAULT_CONSOLES: ConsoleDef[] = [];

/**
 * Combat lines that can be told from their text alone, as they come (a blow is marked only once the combat log has
 * read it: see Consoles.moveRecent). From the game's own wording: std/combat/cbase.c's kill and attack messages,
 * the guild's spell timing lines as Scar's logs have them.
 */
const COMBAT_TEXT: RegExp[] = [
  /^You killed\b/,
  /\bkilled you\b/,
  /^You attack\b/,
  /\battacks you[.!]?$/,
  /\b(?:died|dies)\.$/,
  /^You (?:panic|flee|wimp)/i,
  /\btoo busy casting\b/,
  // (a spell's opening and its price: Scar's logs of 2026-12-20)
  /\bfocus on building up the \w+ energy within you\b/,
  /^(?:Solidly anchored with|Overflowing with the nature of) the element of\b/,
  /^You summon your inner reserves of power and focus your mind\b/,
  /\bgathering the power of the moisture in the air\b/,
  /^You sacrifice\b/,
  /\bfeel ready again to invoke\b/,
  /^You are already fighting\b/,
  /^You (?:stop|cease) fighting\b/,
  // (Scar's log of 2026-12-20: the lines that stayed in the main console)
  /^(?:Solidly anchored with|Overflowing with the nature of|Suffused with) the element of\b/,
  /^You twirl your arms in a circular motion\b/,
  /^You stomp your feet, sending surges\b/,
  /^Flying past (?:him|her|it) at tremendous speeds\b/,
  /, but your .+ protects you\.$/,
  /^You are too stunned\b/,
  /^You are now hunted by\b/,
  /\breleases (?:his|her|its) grip on you\b/,
  /^You turn to attack\b/,
];
/** A fight's commands: attacking, casting, the guild's focus, fleeing and stopping. */
const COMBAT_CMD = /^\s*(?:kill|k|attack|assist|cast|afocus|stop\s+(?:fight|fighting|afocus)|flee|wimpy|retreat)\b/i;
export const isCombatText = (plain: string) => COMBAT_TEXT.some(re => re.test(plain));

/** How long a fight's console stays up after its last combat line, so the killing blow can be read. */
const LINGER_MS = 8000;

interface Pane { def: ConsoleDef; box: HTMLElement; out: Output; res: RegExp[]; lastAt: number }

export class Consoles {
  private panes: Pane[] = [];
  defs: ConsoleDef[];
  /** Whether a fight is on (the encounter). */
  inFight: () => boolean = () => false;

  constructor(private host: HTMLElement, private anchor: HTMLElement, private main: Output, mainEl: HTMLElement) {
    try { this.defs = JSON.parse(localStorage.getItem('consoles') ?? 'null') as ConsoleDef[] ?? DEFAULT_CONSOLES; } catch { this.defs = DEFAULT_CONSOLES; }
    // (the Combat console the first version put up by itself: gone)
    if (this.defs.some(d => d.id === 'combat')) { this.defs = this.defs.filter(d => d.id !== 'combat'); this.save(); }
    this.build();
    window.setInterval(() => this.layout(), 1000);
    // (right-click the main console: a new console)
    mainEl.addEventListener('contextmenu', ev => {
      if (String(window.getSelection() ?? '')) return; // (a selection: the usual menu, to copy)
      ev.preventDefault();
      this.menu(ev, [['＋ New console…', () => this.edit()]]);
    });
  }

  private save() { localStorage.setItem('consoles', JSON.stringify(this.defs)); }

  private build() {
    for (const p of this.panes) p.box.remove();
    this.panes = [];
    for (const def of this.defs) {
      const box = document.createElement('div'); box.className = 'console-pane'; box.dataset.console = def.id;
      const head = document.createElement('div'); head.className = 'console-head'; head.textContent = def.name;
      head.title = `${def.name}: ${[def.combat ? 'the combat mechanics' : '', ...def.patterns.map(p => `/${p}/`)].filter(Boolean).join(', ') || 'nothing yet'}${def.show === 'combat' ? '\nShown during fights.' : ''}\nRight-click to change it.`;
      head.addEventListener('contextmenu', ev => { ev.preventDefault(); ev.stopPropagation(); this.menu(ev, [['✎ Edit filter…', () => this.edit(def)], ['＋ New console…', () => this.edit()], ['🗑 Remove', () => this.remove(def)]]); });
      const body = document.createElement('div'); body.className = 'console-body output-like';
      const tail = document.createElement('div'); tail.hidden = true; tail.className = 'console-tail';
      box.append(head, body, tail);
      this.host.insertBefore(box, this.anchor);
      const out = new Output(body, tail);
      out.linker = this.main.linker; out.onPerson = this.main.onPerson; out.maxLines = 3000;
      this.panes.push({ def, box, out, res: def.patterns.flatMap(p => { try { return [new RegExp(p, 'i')]; } catch { return []; } }), lastAt: 0 });
    }
    this.layout();
  }

  /** Show or hide each console, and size them: the main console takes what's left. */
  layout() {
    const fight = this.inFight(), now = Date.now();
    for (const p of this.panes) {
      const on = p.def.show === 'always' || fight || now - p.lastAt < LINGER_MS;
      if (p.box.hidden === on) { p.box.hidden = !on; if (on) p.out.scrollToBottom(); }
      p.box.style.flex = `0 0 ${Math.round(Math.max(0.1, Math.min(0.8, p.def.size)) * 100)}%`;
    }
  }

  /** The console whose filter takes this line, if any (patterns first, then a combat line's). */
  private paneFor(plain: string, combat: boolean): Pane | undefined {
    return this.panes.find(p => p.res.some(re => re.test(plain))) ?? (combat ? this.panes.find(p => p.def.combat) : undefined);
  }

  /** A line as it comes: the console to show it in, or the main one. Misses come here too (combat, never shown in
   *  the main console). Returns whether another console took it. */
  route(plain: string, append: (out: Output) => void, combat = false): boolean {
    const p = this.paneFor(plain, combat || isCombatText(plain));
    if (!p) return false;
    append(p.out); p.lastAt = Date.now(); this.layout();
    return true;
  }

  /** A line already shown in the main console that turned out to be a combat mechanic (a blow, read after it was
   *  shown): moved to the console that takes those. */
  moveRecent(plain: string) {
    const p = this.panes.find(x => x.def.combat);
    if (!p) return;
    const el = this.main.takeRecent(plain);
    if (!el) return;
    p.out.adopt(el); p.lastAt = Date.now(); this.layout();
  }

  /** A command sent (by him, ScottMud or Claude): a fight's (kill, cast…) is echoed in the console that takes the
   *  combat mechanics, and it comes up. Returns whether it took it. */
  echo(text: string): boolean {
    if (!COMBAT_CMD.test(text.replace(/^\[(?:ScottMud|Claude)\]\s*/, ''))) return false;
    const p = this.panes.find(x => x.def.combat);
    if (!p) return false;
    p.out.echo(text); p.lastAt = Date.now(); this.layout();
    return true;
  }

  /** Every console, the main one too: for things that apply to all (the replay's silence). */
  all(): Output[] { return [this.main, ...this.panes.map(p => p.out)]; }

  private remove(def: ConsoleDef) {
    this.defs = this.defs.filter(d => d !== def); this.save(); this.build();
  }

  private menu(ev: MouseEvent, items: [string, () => void][]) {
    document.getElementById('console-menu')?.remove();
    const m = document.createElement('div'); m.id = 'console-menu'; m.className = 'inv-menu';
    for (const [label, act] of items) { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = () => { m.remove(); act(); }; m.append(b); }
    document.body.append(m);
    m.style.left = `${Math.min(ev.clientX, window.innerWidth - m.offsetWidth - 8)}px`; m.style.top = `${Math.min(ev.clientY, window.innerHeight - m.offsetHeight - 8)}px`;
    const close = (e: MouseEvent) => { if (!m.contains(e.target as Node)) { m.remove(); document.removeEventListener('mousedown', close, true); } };
    document.addEventListener('mousedown', close, true);
  }

  /** A console's filter, in a small form: name, the combat mechanics or not, patterns, when shown, how tall. */
  private edit(def?: ConsoleDef) {
    document.getElementById('console-form')?.remove();
    const f = document.createElement('form'); f.id = 'console-form'; f.className = 'console-form';
    const d: ConsoleDef = def ?? { id: `c${Date.now()}`, name: 'New console', combat: false, patterns: [], show: 'always', size: 0.25 };
    f.innerHTML = `
      <h3>${def ? 'Console filter' : 'New console'}</h3>
      <label>Name <input name="name"></label>
      <label class="check"><input type="checkbox" name="combat"> The combat mechanics (blows, misses, kills, spells and specials)</label>
      <label>Lines matching any of these (one regular expression a line, case ignored)<textarea name="patterns" rows="5" spellcheck="false" placeholder="^\\[Newbie\\]&#10;tells you"></textarea></label>
      <label>Shown <select name="show"><option value="always">always</option><option value="combat">only during fights</option></select></label>
      <label>Height <input name="size" type="range" min="10" max="80" step="5"> <span class="size-val"></span></label>
      <p class="muted">A line this filter takes moves here from the main console. The main console keeps every line no filter takes.</p>
      <div class="row"><span class="spacer"></span><button type="button" name="cancel">Cancel</button><button type="submit" class="primary">Save</button></div>`;
    const el = <T extends HTMLElement>(n: string) => f.querySelector(`[name="${n}"]`) as T;
    el<HTMLInputElement>('name').value = d.name;
    el<HTMLInputElement>('combat').checked = d.combat;
    el<HTMLTextAreaElement>('patterns').value = d.patterns.join('\n');
    el<HTMLSelectElement>('show').value = d.show;
    const size = el<HTMLInputElement>('size'), sv = f.querySelector('.size-val')!;
    size.value = `${Math.round(d.size * 100)}`; sv.textContent = `${size.value}%`;
    size.oninput = () => { sv.textContent = `${size.value}%`; };
    el<HTMLButtonElement>('cancel').onclick = () => f.remove();
    f.onsubmit = ev => {
      ev.preventDefault();
      const pats = el<HTMLTextAreaElement>('patterns').value.split('\n').map(s => s.trim()).filter(Boolean);
      const bad = pats.filter(p => { try { new RegExp(p); return false; } catch { return true; } });
      if (bad.length) { alert(`Not a valid pattern: ${bad.join(', ')}`); return; }
      Object.assign(d, { name: el<HTMLInputElement>('name').value.trim() || 'Console', combat: el<HTMLInputElement>('combat').checked, patterns: pats, show: el<HTMLSelectElement>('show').value as ConsoleDef['show'], size: Number(size.value) / 100 });
      if (!def) this.defs.push(d);
      this.save(); this.build(); f.remove();
    };
    document.body.append(f);
    el<HTMLInputElement>('name').focus();
  }
}
