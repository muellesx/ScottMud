// Status bars, under Scar's portrait (and a few in other panels). Genesis's GMCP Char.Vitals gives words, not
// numbers ("sore", "somewhat tired"), one vital per message as it changes; each word has its place on
// that vital's ladder (worked out from the order the game goes through them), and its bar is filled
// that far. Your own regexes on text (Settings → Status bars) add bars after them.

import type { VitalRegex } from '../shared/types';

/** Genesis's intensity words, weakest first ("slightly drunk" < "drunk" < "extremely drunk"). */
const MODS = ['slightly', 'somewhat', '', 'very', 'extremely'];
const graded = (bases: string[]) => bases.flatMap(b => MODS.map(m => (m ? `${m} ${b}` : b)));
/** The intoxication words, sober first (std/living/savevars.c: SD_INTOX, graded). */
export const INTOX_LADDER = ['sober', ...graded(['tipsy', 'intoxicated', 'drunk', 'tanked', 'blitzed', 'wasted', 'toasted', 'pissed', 'stoned', 'obliviated'])];

/** A vital's ladder, from empty bar to full; `known` is everything a bar can show. */
/** Experience gained since logging in, lowest first (genesis-mudlib sys/state_desc.h: SD_NO_PROGRESS, SD_PROGRESS). */
const PROGRESS = ['no measurable', 'insignificant', 'a tiny amount of', 'minimal', 'slight', 'low', 'a little', 'some', 'modest', 'decent', 'nice', 'good', 'very good', 'major', 'great', 'extremely good', 'awesome', 'immense', 'tremendous', 'fantastic'];
/** The "stats" command's progress lines: the game doesn't always send these by GMCP as they change. */
const STATS_PROGRESS = /^You have made (.+?) progress since you logged in\.$/i;
const STATS_QUEST = /^You have received (.+?) quest experience since you logged in\.$/i;
/** The line after them. The quest line is only there once he has some (cmd/live/state.c): reaching this
 *  straight after the progress line means no quest experience since logging in. */
const STATS_EXPLORER = /^As an explorer, you have done /i;

interface Spec { key: string; label: string; color: string | ((fill: number) => string); ladder: string[] }

/** Genesis's health words, worst first: Scar's own, and what "health <it>" says of a foe. */
export const HEALTH_LADDER = ["at death's door", 'barely alive', 'terribly hurt', 'in a very bad shape', 'in agony', 'in a bad shape', 'very hurt', 'suffering', 'hurt', 'aching', 'somewhat hurt', 'slightly hurt', 'sore', 'feeling well', 'feeling very well'];

/** A health bar's colours: what's left, and what blows have taken that the game hasn't confirmed yet. */
export const HEALTH_GREEN = '#5cb85c';
export const HEALTH_PENDING = '#f0c419';

/** The load bar: a colour of its own for each of the 8 load words, greens, then yellows, then reds (no blending). */
const LOAD_COLORS = ['#1f9d55', '#3cb043', '#7ac143', '#e8d02a', '#f2a922', '#e8632b', '#d9342b', '#a61b1b'];
export const loadColor = (fill: number) => LOAD_COLORS[Math.max(0, Math.min(LOAD_COLORS.length - 1, Math.round(fill * (LOAD_COLORS.length - 1))))];
/** The stuffed bar: a colour of its own for each of the 5 hunger words, reds when hungry, yellow, then greens when full. */
const STUFFED_COLORS = ['#d9342b', '#e8632b', '#e8d02a', '#7ac143', '#1f9d55'];
const stuffedColor = (fill: number) => STUFFED_COLORS[Math.max(0, Math.min(STUFFED_COLORS.length - 1, Math.round(fill * (STUFFED_COLORS.length - 1))))];
const SPECS: Spec[] = [
  // (green however hurt: what's lost is gone from the bar; blows not yet confirmed by the game's word are yellow)
  { key: 'health', label: 'Health', color: HEALTH_GREEN, ladder: HEALTH_LADDER },
  // (genesis-mudlib sys/state_desc.h SD_MANA, lowest first)
  { key: 'mana', label: 'Mana', color: '#4a7fd9', ladder: ['in a vegetable state', 'exhausted', 'worn down', 'indisposed', 'in a bad shape', 'very degraded', 'rather degraded', 'degraded', 'somewhat degraded', 'slightly degraded', 'in full vigour'] },
  // full = rested. The game counts fatigue up through alert, weary, tired, exhausted (sys/state_desc.h SD_FATIGUE),
  // with "alert"'s modifiers reversed (cmd/live/state.c, turnindex 1: "extremely alert" is the most rested)
  { key: 'fatigue', label: 'Fatigue', color: '#e0a526', ladder: [...graded(['weary', 'tired', 'exhausted']).reverse(), ...graded(['alert'])] },
  // full = panicky. SD_PANIC: secure, calm, uneasy, worried, panicky; "secure" and "calm" have their modifiers
  // reversed (state.c turnindex 2: "extremely secure" is the least panic)
  { key: 'panic', label: 'Panic', color: '#e06c3c', ladder: [...graded(['secure']).reverse(), ...graded(['calm']).reverse(), ...graded(['uneasy', 'worried', 'panicky'])] },
  // full = as drunk as it gets
  { key: 'intoxication', label: 'Intox', color: '#a066d3', ladder: INTOX_LADDER },
  // full = full stomach ("you can barely eat more")
  { key: 'food', label: 'Food', color: stuffedColor, ladder: ['eat quite a lot more', 'eat a lot more', 'eat some more', 'eat a little more', 'barely eat more'] },
  // full = as loaded as it gets
  { key: 'encumbrance', label: 'Load', color: loadColor, ladder: ['unencumbered', 'lightly burdened', 'burdened', 'encumbered', 'loaded', 'heavily loaded', 'over taxed', 'collapsing under your load'] },
  // what the last kill (or quest) taught you
  { key: 'progress', label: 'Combat XP', color: '#5cb85c', ladder: PROGRESS },
  { key: 'progress_quest', label: 'Quest XP', color: '#d4b13a', ladder: PROGRESS },
];

/** How full a vital's bar is (0-1) for the game's word, or null for a word not on its ladder. */
/** A vital's words, lowest first (the bar's ladder). */
export function vitalLadder(key: string): string[] { return SPECS.find(s => s.key === key)?.ladder ?? []; }

export function vitalFill(key: string, word: string): number | null {
  const spec = SPECS.find(s => s.key === key);
  if (!spec) return null;
  const i = spec.ladder.indexOf(word.trim().toLowerCase());
  if (i < 0) return null;
  return spec.ladder.length > 1 ? i / (spec.ladder.length - 1) : 1;
}

interface Shown { word: string; fill: number }
interface Custom { cur: number | null; max: number | null; text: string; color: string }

export class Vitals {
  private gmcp = new Map<string, Shown>();
  private custom = new Map<string, Custom>();
  private regexes: { v: VitalRegex; re: RegExp }[] = [];
  /** The stats command's progress line was just read: its quest line may follow, or be left out. */
  private questLineDue = false;

  /** A bar running ahead of the game's word (health: the estimate after blows since): its confirmed length and the estimate. */
  gauge: (key: string) => { shown: number; est: number } | null = () => null;

  /** Bars drawn somewhere else by the app (health, on the map): not among these. */
  skip = new Set<string>();
  /** Called after the bars are drawn (for the ones drawn elsewhere). */
  onRender: () => void = () => {};

  /** More to say in a bar's tooltip (what the game's arithmetic makes of its word): set by the app. */
  tipFor: (key: string, word: string) => string | undefined = () => undefined;
  /** What a bar says in place of the game's word, if anything (the load bar: kilograms carried and what he can carry): set by the app. */
  labelFor: (key: string, word: string) => string | undefined = () => undefined;

  /** Called with the game's latest words whenever one changes (kept, so a reload doesn't lose them). */
  onChange: (words: Record<string, string>) => void = () => {};

  /** sides: some bars shown elsewhere instead (encumbrance in the Inventory panel, experience in Stats). */
  private sides: { el: HTMLElement; keys: Set<string> }[];
  constructor(private el: HTMLElement, side?: { el: HTMLElement; keys: Set<string> } | { el: HTMLElement; keys: Set<string> }[]) {
    this.sides = side ? (Array.isArray(side) ? side : [side]) : [];
  }

  /** The game's latest word for each vital ("somewhat tired", "eat a lot more"). */
  words(): Record<string, string> { return Object.fromEntries([...this.gmcp].map(([k, v]) => [k, v.word])); }

  /**
   * The words last heard. Genesis sends every vital once, at login, then only the ones that change,
   * so without these a reload would leave every bar but the busy ones (fatigue) empty.
   */
  restore(words: Record<string, string> | null) {
    if (!words) return;
    for (const [k, w] of Object.entries(words)) if (!this.gmcp.has(k) && typeof w === 'string') this.gmcp.set(k, { word: w, fill: vitalFill(k, w) ?? 0.5 });
    this.render();
  }

  setRegexes(list: VitalRegex[]) {
    this.regexes = [];
    for (const v of list) { try { this.regexes.push({ v, re: new RegExp(v.regex) }); } catch { /* ignore bad regex */ } }
  }

  /** Check a stripped line against the user's vital regexes (and the stats command's progress lines). */
  feedLine(line: string) {
    const l = line.replace(/^(?:>\s*)+/, '').trim();
    let m = STATS_PROGRESS.exec(l);
    if (m) { this.questLineDue = true; this.feedGmcp({ progress: m[1] }); return; }
    if ((m = STATS_QUEST.exec(l))) { this.questLineDue = false; this.feedGmcp({ progress_quest: m[1] }); return; }
    if (this.questLineDue && STATS_EXPLORER.test(l)) { this.questLineDue = false; this.feedGmcp({ progress_quest: 'no measurable' }); return; }
    let changed = false;
    for (const { v, re } of this.regexes) {
      const m = re.exec(line);
      if (!m) continue;
      const cur = Number(m[1]);
      const max = m[2] !== undefined ? Number(m[2]) : null;
      this.custom.set(v.name, { cur: isNaN(cur) ? null : cur, max, text: isNaN(cur) ? m[1] : '', color: v.color || '#5bc0be' });
      changed = true;
    }
    if (changed) this.render();
  }

  /** GMCP Char.Vitals: the vitals that changed, as words. Others (bulk, drink) aren't shown. */
  feedGmcp(data: unknown) {
    if (!data || typeof data !== 'object') return;
    let changed = false;
    for (const [k, val] of Object.entries(data as Record<string, unknown>)) {
      const key = k.toLowerCase();
      if (!SPECS.some(s => s.key === key) || typeof val !== 'string') continue;
      // a word not on the ladder: show it, and keep the bar where it was (half, if new)
      const fill = vitalFill(key, val) ?? this.gmcp.get(key)?.fill ?? 0.5;
      this.gmcp.set(key, { word: val.trim(), fill });
      changed = true;
    }
    if (changed) { this.render(); this.onChange(Object.fromEntries([...this.gmcp].map(([k, v]) => [k, v.word]))); }
  }

  private bar(label: string, fill: number, color: string, tip: string, est?: number): HTMLElement {
    const bar = document.createElement('div');
    bar.className = 'vital';
    bar.title = tip;
    const pc = (v: number) => `${(Math.max(0, Math.min(1, v)) * 100).toFixed(1)}%`;
    const f = document.createElement('div');
    f.className = 'vital-fill';
    f.style.width = pc(est ?? fill);
    f.style.background = color;
    bar.append(f);
    if (est !== undefined && est < fill) {
      // taken by blows since the game's last word: yellow until it confirms
      const y = document.createElement('div');
      y.className = 'vital-fill vital-pending';
      y.style.left = pc(est); y.style.width = pc(fill - est);
      y.style.background = HEALTH_PENDING;
      bar.append(y);
    }
    const l = document.createElement('div');
    l.className = 'vital-label';
    l.textContent = label;
    bar.append(l);
    return bar;
  }

  /** Draw the bars again (a bar's estimate moved). */
  refresh() { this.render(); }

  private render() {
    this.el.replaceChildren();
    for (const s of this.sides) { s.el.replaceChildren(); s.el.hidden = this.gmcp.size === 0; }
    this.el.hidden = this.gmcp.size === 0 && this.custom.size === 0;
    if (this.gmcp.size) for (const s of SPECS) {
      if (this.skip.has(s.key)) continue;
      const v = this.gmcp.get(s.key);
      const g = v ? this.gauge(s.key) : null;
      // the game's own word in the bar ("feeling very well", "slightly tired"); its name in the tooltip
      (this.sides.find(x => x.keys.has(s.key))?.el ?? this.el).append(this.bar((v ? this.labelFor(s.key, v.word) ?? v.word : undefined) ?? s.label, g?.shown ?? v?.fill ?? 0, typeof s.color === 'function' ? s.color(v?.fill ?? 0) : s.color, v ? [`${s.label}: ${v.word}`, g && g.est < g.shown ? `Yellow: about ${Math.round((g.shown - g.est) * 100)}% of his hit points taken by blows since, by what they said (the game confirms with its next word)` : '', this.tipFor(s.key, v.word)].filter(Boolean).join('\n') : `${s.label}: not heard from the game yet`, g?.est));
    }
    for (const [name, v] of this.custom) {
      const fill = v.cur !== null && v.max ? v.cur / v.max : v.cur !== null ? 1 : 0;
      this.el.append(this.bar(name, fill, v.color, `${name}: ${v.text || (v.max ? `${v.cur}/${v.max}` : v.cur ?? '')}`));
    }
    this.el.hidden = !this.el.childElementCount; // (every bar shown elsewhere: nothing left under the portrait)
    this.onRender();
  }
}
