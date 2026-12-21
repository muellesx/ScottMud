// Active effects: what's on Scar for a while (a spell's protection, a herb's boost), each known by the game's own
// lines for it: how it starts, the warning that it's fading, how it ends, and what "exa me" says while it's on.
//
// An effect is on from its start line (or from "exa me" showing it), fading from its warning, off from its end line,
// or from an "exa me" that doesn't show it. How long it lasted is learnt (start to end, each time both are seen), and
// what's left is estimated from that. Kept over a reload (⌘R while he stays connected: the game says nothing of it
// again until it fades); forgotten at a new login.
//
// Fights record the effects on when they began (FightContext.effects, combatlog.ts), so a fight's measurements can be
// told apart by them (stone skin's armour, say).
//
// The lines are the guild's, not the mudlib's (the Elemental Arts are domain code): every one from Scar's session
// log of 2026-12-20/21, lithodermu cast at Mount Kyrus.

export interface EffectDef {
  id: string;
  name: string;
  /** Its icon under his health bars. */
  icon: string;
  /** What it does, for the tooltip. */
  what: string;
  /** The spell that brings it, if a spell does. */
  spell?: string;
  start: RegExp[];
  fading?: RegExp[];
  end: RegExp[];
  /** The line "exa me" shows while it's on. */
  self?: RegExp;
  /** Lines saying it's on, though it didn't start just now ("You are already elementally focused!"). */
  confirm?: RegExp[];
  /** Lines saying it's not on ("…you have to be elementally focused."). */
  denied?: RegExp[];
}

export const EFFECTS: EffectDef[] = [
  {
    id: 'lithodermu', name: 'Stone skin', icon: '🪨', spell: 'lithodermu',
    what: 'Lithodermu: his skin hard as stone (earth energies).',
    // "You take the onyx and press it towards your chest. … making your entire skin hard as stone."
    start: [/^You take the onyx and press it towards your chest\b/i, /making your entire skin hard as stone\.?$/i],
    fading: [/^You feel the earthly elemental energy slowly begin to seep out of your skin\b/i],
    end: [/^Your skin gradually transforms back to normal, losing the hardness it possessed while under the effect of lithodermu\b/i],
    self: /^Your skin is infused with earth energies and is as hard as a rock\.?$/i,
  },
  {
    // elemental focus: the guild's afocus. "You calm yourself and prepare to focus yourself elementally." … "You find
    // yourself fully elementally focused." It fades ("You can sense yourself losing your elemental focus.") and ends
    // ("You feel a sense of loss as your elemental focus dissipates."); "exa me" doesn't show it. Scar's logs, 2026-12-20.
    id: 'afocus', name: 'Elemental focus', icon: '🧘', spell: 'afocus',
    what: 'Elementally focused (afocus): the guild\'s spells that need it can be cast (cheiropoto).',
    start: [/^You find yourself fully elementally focused\b/i],
    fading: [/^You can sense yourself losing your elemental focus\b/i],
    end: [/\byour elemental focus dissipates\b/i],
    confirm: [/^You are already elementally focused\b/i],
    denied: [/^In order to cast \w+, you have to be elementally focused\b/i],
  },
];

export interface EffectState {
  since: number;
  fading?: number;
  /** When it was last seen to be on ("exa me"), when the start wasn't. */
  seenAt?: number;
  /** Known from its start line (its duration can be learnt from it). */
  fromStart: boolean;
}

const STORE = 'activeEffects', LASTED = 'effectLasted';

export class Effects {
  readonly on = new Map<string, EffectState>();
  private lasted: Record<string, number[]>;
  /** Called whenever one comes or goes. */
  onChange: (id: string, on: boolean) => void = () => {};

  constructor(private store: Pick<Storage, 'getItem' | 'setItem'> = localStorage, private now = () => Date.now()) {
    try { this.lasted = JSON.parse(store.getItem(LASTED) ?? '{}') as Record<string, number[]>; } catch { this.lasted = {}; }
    try {
      const saved = JSON.parse(store.getItem(STORE) ?? '{}') as Record<string, EffectState>;
      for (const [id, st] of Object.entries(saved)) {
        const def = EFFECTS.find(d => d.id === id);
        // (not one that's long over: older than its longest, or than an hour when that isn't known)
        if (def && this.now() - st.since < (this.longest(id) ?? 3600_000) * 1.5) this.on.set(id, st);
      }
    } catch { /* none */ }
  }

  /** A game line: an effect starting, fading or ending. The effect's id when it was one. */
  line(raw: string): string | null {
    const t = raw.replace(/^(?:>\s*)+/, '').trim();
    if (!t) return null;
    for (const d of EFFECTS) {
      if (d.end.some(r => r.test(t))) { this.off(d.id, true); return d.id; }
      if (d.denied?.some(r => r.test(t))) { this.off(d.id, false); return d.id; }
      if (d.confirm?.some(r => r.test(t))) { const st = this.on.get(d.id); if (st) st.seenAt = this.now(); else { this.on.set(d.id, { since: this.now(), seenAt: this.now(), fromStart: false }); this.onChange(d.id, true); } this.save(); return d.id; }
      if (d.fading?.some(r => r.test(t))) { const st = this.on.get(d.id) ?? { since: this.now(), fromStart: false }; st.fading = this.now(); this.on.set(d.id, st); this.save(); this.onChange(d.id, true); return d.id; }
      if (d.start.some(r => r.test(t))) {
        const st = this.on.get(d.id);
        // (one start told in two sentences on one line, or a second line of it: the same start)
        if (st?.fromStart && !st.fading && this.now() - st.since < 5000) return d.id;
        this.on.set(d.id, { since: this.now(), fromStart: true });
        this.save(); this.onChange(d.id, true); return d.id;
      }
    }
    return null;
  }

  /** What "exa me" said (its lines): what it shows is on; what it doesn't, off. */
  selfExamined(lines: string[]) {
    const ts = lines.map(l => l.replace(/^(?:>\s*)+/, '').trim());
    for (const d of EFFECTS) {
      if (!d.self) continue;
      const shown = ts.some(t => d.self!.test(t));
      const st = this.on.get(d.id);
      if (shown && !st) { this.on.set(d.id, { since: this.now(), seenAt: this.now(), fromStart: false }); this.save(); this.onChange(d.id, true); }
      else if (shown && st) { st.seenAt = this.now(); this.save(); }
      else if (!shown && st) this.off(d.id, false);
    }
  }

  /** Known to be on by other means (an older record of it): on, its start not known. */
  assume(id: string) { if (this.on.has(id) || !EFFECTS.some(d => d.id === id)) return; this.on.set(id, { since: this.now(), fromStart: false }); this.save(); this.onChange(id, true); }
  /** Durations measured elsewhere before this module kept them (seconds): taken when it has none of its own. */
  seedLasted(id: string, secs: number[]) { if (!this.lasted[id]?.length && secs.length) { this.lasted[id] = secs.slice(-12); this.store.setItem(LASTED, JSON.stringify(this.lasted)); } }
  /** A new login: nothing from before is known to be on still. */
  loggedIn() { for (const id of [...this.on.keys()]) this.off(id, false); }

  private off(id: string, ended: boolean) {
    const st = this.on.get(id);
    if (!st) return;
    // (start to end, both seen: how long it lasts)
    if (ended && st.fromStart) { const l = (this.lasted[id] ??= []); l.push(Math.round((this.now() - st.since) / 1000)); if (l.length > 12) l.shift(); this.store.setItem(LASTED, JSON.stringify(this.lasted)); }
    this.on.delete(id); this.save(); this.onChange(id, false);
  }
  private save() { this.store.setItem(STORE, JSON.stringify(Object.fromEntries(this.on))); }

  /** How long it has lasted, the middle of the times measured (ms); null until one's been. */
  typical(id: string): number | null {
    const l = [...(this.lasted[id] ?? [])].sort((a, b) => a - b);
    return l.length ? l[Math.floor(l.length / 2)] * 1000 : null;
  }
  longest(id: string): number | null { const l = this.lasted[id] ?? []; return l.length ? Math.max(...l) * 1000 : null; }
  /** About how long it has left (ms), when its start was seen and its duration is known. */
  left(id: string): number | null {
    const st = this.on.get(id), ty = this.typical(id);
    if (!st?.fromStart || ty === null) return null;
    return Math.max(0, st.since + ty - this.now());
  }
  /** The ids on now: what a fight records it began with. */
  active(): string[] { return [...this.on.keys()].sort(); }
  def(id: string) { return EFFECTS.find(d => d.id === id); }
  timesMeasured(id: string) { return this.lasted[id]?.length ?? 0; }
}
