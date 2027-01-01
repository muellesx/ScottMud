// Encounters: who Scar is fighting, in aggro order, and how hurt each one is.
//
// The aggro list: the mob you attack goes on top; mobs that join in ("The mangy grey wolf attacks you!")
// go on the bottom; attacking another mob mid-fight puts it on top and moves the one you were fighting
// down one; when the one on top dies, you turn to the next one down. The top one has your focus.
//
// From the game's words: "You attack the orcish warrior." / "The X attacks you!" (and hits, bites…) /
// "You killed the X." / "The X died." / fleeing, dying. A foe's health comes from "health <it>", whose
// reply uses the same words as Scar's own health ("in a bad shape", "barely alive"…).

import { HEALTH_LADDER } from './vitals';
import { singular } from './plural';
import { blowShare, blowWho } from './combatlog';
import { HealthGauge } from './healthgauge';

export interface Foe {
  /** Its short description as the game names it in combat ("orcish warrior"). */
  desc: string;
  /** How healthy (1 = feeling very well, 0 = at death's door), and the game's word; undefined until asked. */
  health?: number;
  word?: string;
  /** Its bar: what was last confirmed, and the estimate after Scar's blows since (drawn yellow between). */
  gauge?: HealthGauge;
  /** When it joined the fight. */
  since: number;
  /** The last time it was seen fighting (a blow either way, its health): a foe gone quiet has left the fight. */
  active?: number;
  /** How long it has had Scar's focus (ms), and since when it has it now. */
  focusMs?: number;
  focusSince?: number;
  /** It announced itself ("The X attacks you!"): a second announcement under the same description is a second foe. */
  announced?: boolean;
  /** Scar attacked it ("You attack the X."). */
  attacked?: boolean;
  /** Which of the room's look-alikes it is (1 = the first of its description in the room's order), when known: from the
   *  ordinal Scar attacked it by ("kill second watching orc"). Shifts down when one before it dies. */
  copy?: number;
  /** "compare stats with <it>": the game's words, and what they add up to. */
  compare?: string;
  size?: 'weaker' | 'even' | 'stronger';
}

/**
 * What "compare stats with <it>" adds up to: is it weaker than Scar, about even, or stronger? Each
 * phrase putting Scar ahead ("you are stronger", "he is weaker") counts one way, the reverse the other.
 */
export function judgeCompare(text: string): Foe['size'] | undefined {
  const t = text.toLowerCase();
  const UP = '(?:stronger|bigger|tougher|larger|heavier|better|superior|mightier|more \\w+|healthier|quicker|faster|smarter|wiser|braver)';
  const DOWN = '(?:weaker|smaller|frailer|lighter|worse|inferior|less \\w+|feebler|slower|dumber|duller)';
  const count = (re: string) => (t.match(new RegExp(re, 'g')) ?? []).length;
  const ahead = count(`\\byou(?: are|'re| seem| look)[^.;,]*\\b${UP}`) + count(`\\b(?:he|she|it|they|the [a-z' -]+?) (?:is|are|seems?|looks?)[^.;,]*\\b${DOWN}`) + count('\\b(?:no match for you|easy prey|easy kill|pushover)\\b');
  const behind = count(`\\byou(?: are|'re| seem| look)[^.;,]*\\b${DOWN}`) + count(`\\b(?:he|she|it|they|the [a-z' -]+?) (?:is|are|seems?|looks?)[^.;,]*\\b${UP}`) + count('\\b(?:no match for (?:him|her|it)|outclass)\\b');
  if (!ahead && !behind) return /\b(?:equal|evenly matched|about the same|similar)\b/.test(t) ? 'even' : undefined;
  return ahead > behind ? 'weaker' : behind > ahead ? 'stronger' : 'even';
}

const the = (s: string) => s.trim().replace(/^(?:the|an?)\s+/i, '').replace(/[.!]+$/, '').toLowerCase();
/**
 * Who a blow came from, when the line names the blow rather than the foe: "The attack from the wicked yellow-eyed orc
 * strikes you, but the impact seems to be deadened…" (his stoneskin taking a hit, 2026-12-21) is the orc's, not a foe
 * called "attack from the wicked yellow-eyed orc".
 */
export const attacker = (d: string) => d.replace(/^(?:attack|blow|strike|swing|charge|assault|hit)s? (?:from|of|by) (?:the |an? )?/i, '').replace(/ (?:tries|tried|manages|attempts) to$/i, ''); // ("The raggedy scarecrow tries to kick you and falls to the ground.")

/** Joining a teammate's fight (cmd/live/social.c assist): "You assist Drorik and attack the savage big orc." */
export const YOU_ASSIST = /^You assist .+? and attack ([^,.!]+?)[.!]?$/;
export const YOU_ATTACK = /^You attack ([^,.!]+?)(?:,.*)?[.!]?$/; // ("You attack the small legion guard, while a small legion guard is also fighting you.")
/** A mob joining in, or hitting you: on the list if it isn't yet. */
export const ATTACKS_YOU = /^(?:The |An? )?([a-z][\w' -]{2,60}?) attacks you!?$/;
// (a foe's name never holds " you": "The testy broad male orc charges you headlong and hurts you slightly." is the orc's,
// not a foe called "testy broad male orc charges you headlong and", 2026-12-21)
export const HITS_YOU = /^The ((?:(?! you\b)[a-z\w' -]){3,61}?) (?:hits?|hurts?|kicks?|bites?|claws?|stabs?|slashes|smashes|strikes?|wounds?|tackles?|punches?|misses|swings? at) you\b/;
/** A newcomer in the room: "A sand marauder arrives from the southeast." */
export const ARRIVES = /^([A-Z][\w' -]+?) arrives\b/;
export const YOU_KILLED = /^You killed (.+?)\.?$/;
export const IT_DIED = /^The (.+?) died\.?$/;
export const SCAR_GONE = /^(?:You (?:flee|panic and flee|die|are dead)\b|Your legs run away with you!)/i; // (the last: his panic took him out of the room, std/combat/cbase.c)
/** He left, and these didn't follow (std/combat/cbase.c): he's out of the fight with them ("You are now hunted by a dirty guard."). */
export const HUNTED_BY = /^You are now hunted by (.+?)\.?$/;
/** A foe running off or leaving: "The half-frozen male kobold panics and flees northwest." */
export const FOE_GONE = /^The ([a-z][\w' -]{2,60}?) (?:panics and flees|flees|runs away|escapes|leaves|has left|disappears)\b/;
/** In a room's contents, or on looking: "A puny male kobold is fighting you." / "You are in combat with the stunted male kobold." */
export const FIGHTING_YOU = /^(?:The |An? )?([a-z][\w' -]{2,60}?) is fighting you\.?$/;
/** "You are in combat with the lethargic male kobold, while a meager male kobold and a puny male kobold are also fighting you."
 *  (", assisted by Drorik" when a teammate fights it too: std/living/description.c) */
export const IN_COMBAT_WITH = /^You are in combat with ([^,.]+?)(?:, assisted by [^,]+?)?(?:, while (.+?) (?:is|are) also fighting you)?\.?$/;
/** Scar attacking one that isn't fighting back (std/living/description.c): "You are fighting the fierce male orc." */
export const YOU_ARE_FIGHTING = /^You are fighting (?!anyone)([^,.]+?)(?:, assisted by [^,]+?)?(?:, while .+? (?:is|are) also fighting you)?\.?$/;
/** The game's answer when he has no one to fight (cmd/live/state.c, "compare stats with enemy", "health enemy"…): out of combat. */
export const NOT_FIGHTING = /^You are not fighting anyone\.?$/;
/** Leaving with foes that cling on (std/combat/cbase.c): they come along, and the fight goes on in the next room. */
export const DRAGGED = /^As you try to leave, you can not get rid of /;
/** After a kill, Scar turns to the next one: "You turn to attack the lethargic male kobold." */
export const TURN_TO = /^You turn to attack ([^,.!]+?)[.!]?$/;
/** Any blow on Scar by a foe ("The puny male kobold barely scrapes your body…", "… lightly bruises your head…"): it's fighting him. */
export const BLOWS_YOU = /^The ([a-z][\w' -]{2,60}?) (?:[a-z]+ly |just |barely |nearly |almost )?(?:[a-z]+s) your\b/;
/** One of Scar's blows on a foe: "You stab the stunted male kobold's body with…", "You swing at the X's …". */
export const YOU_HIT = /^You (?:[\w-]+ ){1,4}?the ([a-z][\w' -]{2,60}?)'s\b/;
/** The reply to "health <it>": "The lethargic male kobold is feeling very well." */
export const HEALTH_REPLY = /^The ([a-z][\w' -]{2,60}?) (?:is|seems to be|looks) (.+?)\.?$/;

/**
 * A mob's name without its gender word. The game lists a group of mobs by the plural the mob was given, which for
 * many drops the gender ("Two nasty orcs."), but names one alone, and every one in a fight, by its short ("a nasty male
 * orc", "You attack the nasty male orc."): std/object.c plural_short, sys/global/composite.c desc_same. Seen live
 * 2026-12-24 in the orc camp by the Sarn Ford.
 */
export const ungender = (d: string) => d.replace(/\b(?:male|female) /g, '');
/** A description from the room's list and one from the fight's words: the same mob. */
export const sameMob = (a: string, b: string) => a === b || ungender(a) === ungender(b);

/** The health word in a "health" reply: the longest of Scar's own that it holds ("very hurt" before "hurt"). */
export const healthWord = (reply: string) => {
  const text = HEALTH_REPLY.exec(reply.replace(/^(?:>\s*)+/, '').trim())?.[2].toLowerCase();
  return text ? [...HEALTH_LADDER].sort((a, b) => b.length - a.length).find(w => text.includes(w)) : undefined;
};

export class Encounter {
  list: Foe[] = [];
  private lastDeath: { desc: string; kind: 'killed' | 'died'; at: number } | null = null;
  /** The last time anything was said about the fight (it's over when nothing has been for a while). */
  lastAt = 0;
  /** When foes last clung on as he left ("you can not get rid of"): the room change that follows doesn't end the fight. */
  draggedAt = 0;

  /** The look-alike his last kill command named ("kill second watching orc": its description and copy). */
  private aimed: { desc: string; copy: number; at: number } | null = null;

  /** How many of a description are in the room, when that's known. */
  here: (desc: string) => number | undefined = () => undefined;

  constructor(private changed: () => void = () => {}) {}

  /** He's about to attack this copy of a description (a click on its card, or "kill <ordinal> <words>" typed). */
  aim(desc: string, copy: number) { this.aimed = { desc: the(desc), copy, at: Date.now() }; }
  private takeAim(d: string): number | undefined {
    const a = this.aimed;
    if (!a || ungender(a.desc) !== ungender(d) || Date.now() - a.at > 10_000) return undefined;
    this.aimed = null;
    return a.copy;
  }
  /** Every foe of a description seen still in it (a blow at him from "the watching small male orc": either of two). */
  private touch(d: string) { const t = Date.now(); for (const f of this.list) if (f.desc === d) f.active = t; }

  /** A foe joined the fight, or left it and how: killed, fled (it ran), lost (Scar died), escaped (Scar fled). */
  onFoe: (desc: string, what: 'joined' | 'killed' | 'fled' | 'lost' | 'escaped', focusMs?: number) => void = () => {};

  /** Keep each foe's time with Scar's focus: the one on top is being fought, the others wait their turn. */
  private refocus() {
    const t = Date.now();
    for (const f of this.list) if (f.focusSince && f !== this.list[0]) { f.focusMs = (f.focusMs ?? 0) + (t - f.focusSince); f.focusSince = undefined; }
    const top = this.list[0];
    if (top && !top.focusSince) top.focusSince = t;
  }
  private focusTime(f: Foe) { return (f.focusMs ?? 0) + (f.focusSince ? Date.now() - f.focusSince : 0); }

  get active() { return this.list.length > 0; }
  get focus(): Foe | undefined { return this.list[0]; }

  /**
   * The foe with this description: the one with Scar's focus if it has it (two "thin male orcs" are two
   * foes; the game's words for either are the same, and the one he's fighting is the one they're about).
   */
  private find(desc: string) { const d = the(desc); return this.list[0]?.desc === d ? this.list[0] : this.list.find(f => f.desc === d); }
  /** How many foes have this description. */
  count(desc: string) { const d = the(desc); return this.list.filter(f => f.desc === d).length; }
  private add(desc: string, announced = false) {
    const f: Foe = { desc: the(desc), since: Date.now(), active: Date.now(), announced };
    this.list.push(f);
    this.onFoe(f.desc, 'joined');
    return f;
  }

  /** A line of game text. Returns true when the list changed. */
  onLine(raw: string): boolean {
    const changed = this.read(raw);
    // one of his blows landed: its share comes off that foe's estimate until "health <it>" confirms it
    const b = blowShare(raw);
    if (b?.dir === 'out') {
      const f = this.find(b.who);
      if (f) { (f.gauge ??= new HealthGauge()).hit(b.pct); if (!changed) this.changed(); }
    }
    return changed;
  }

  private read(raw: string): boolean {
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    if (!l) return false;
    let m: RegExpExecArray | null;
    // another of a foe's kind comes in: the game puts a newcomer first in the room's order (2026-12-31, two sand
    // marauders: "health all" named the one just come before the one he was on), so those here are each one further down
    if ((m = ARRIVES.exec(l))) {
      const { n, desc } = counted(m[1]);
      for (const f of this.list) if (f.copy && sameMob(f.desc, desc)) f.copy += n;
      return false;
    }
    if (NOT_FIGHTING.test(l)) return this.end(); // (the game's own word: nobody is fighting him)
    if (DRAGGED.test(l)) { this.draggedAt = Date.now(); this.lastAt = Date.now(); return false; }
    if ((m = HUNTED_BY.exec(l))) {
      // the ones left behind: out of his fight (each "a dirty guard", "two thin male orcs" as many as it says)
      let gone = false;
      for (const part of m[1].split(/,\s*|\s+and\s+/)) {
        const { n, desc } = counted(part);
        for (let i = 0; i < n; i++) { const f = this.list.find(x => x.desc === desc); if (!f) break; this.list = this.list.filter(x => x !== f); this.onFoe(f.desc, 'escaped'); gone = true; }
      }
      if (!gone) return false;
      this.refocus();
      this.changed();
      return true;
    }
    if ((m = YOU_ATTACK.exec(l))) { const r = this.attackAnew(m[1]); if (this.list[0]) this.list[0].attacked = true; return r; }
    if ((m = YOU_ASSIST.exec(l))) return this.attack(m[1]);
    if ((m = YOU_ARE_FIGHTING.exec(l))) { const f = this.find(m[1]); if (f && this.list[0] === f) { f.active = Date.now(); this.lastAt = Date.now(); return false; } return this.attack(m[1]); }
    // a blow either way, hit or miss, in the game's combat words: a fight, whether or not one was known
    const bw = blowWho(l);
    if (bw) {
      this.lastAt = Date.now();
      const who = attacker(the(bw.who));
      const f = this.find(who);
      if (f && bw.dir === 'in') this.touch(f.desc); // (which of its look-alikes struck, the words don't say)
      if (f) { f.active = Date.now(); if (bw.dir === 'in' || this.list[0] === f) return false; }
      if (bw.dir === 'out') return this.attack(who); // (his blows name the one he's fighting: on top)
      this.add(who);
      this.refocus();
      this.changed();
      return true;
    }
    if ((m = IN_COMBAT_WITH.exec(l))) {
      // what the game says Scar is fighting: that one has his focus; the others named are on the list too
      let changed = false;
      const others = (m[2] ?? '').split(/,\s*|\s+and\s+/).map(x => x.trim()).filter(Boolean);
      for (const o of others) {
        const { n, desc } = counted(o);
        // as many of them as the game says (one is on top if it's the one he fights: counted too)
        const have = this.list.filter(f => f.desc === desc);
        for (const f of have) f.active = Date.now();
        const need = n + (the(m[1]) === desc ? 1 : 0);
        for (let i = have.length; i < need; i++) { this.add(desc); changed = true; }
      }
      const f = this.find(m[1]);
      if (f && this.list[0] === f) { f.active = Date.now(); this.lastAt = Date.now(); if (changed) this.changed(); return changed; }
      return this.attack(m[1]) || changed;
    }
    if ((m = TURN_TO.exec(l))) return this.attack(m[1]);
    if ((m = FOE_GONE.exec(l))) {
      const f = this.find(m[1]);
      if (!f) return false;
      this.list = this.list.filter(x => x !== f); // (it fled: not fighting any more, even if it comes back later)
      this.onFoe(f.desc, 'fled');
      this.refocus();
      this.lastAt = Date.now();
      this.changed();
      return true;
    }
    if ((m = YOU_HIT.exec(l))) {
      // Scar's own blows name the one he's fighting: that one has his focus, whatever the list thought
      // (a mob that was already "fighting you" in the room can be listed first while Scar answers another that attacked)
      const f = this.find(m[1]);
      this.lastAt = Date.now();
      if (f) { f.active = Date.now(); if (this.list[0] === f) return false; }
      else if (!this.list.length) return false; // (outside a fight, "You pat the dog's head." isn't a blow)
      return this.attack(m[1]);
    }
    // any line of a foe doing something to Scar ("The skinny male kobold lightly bruises your legs…"): still in it
    if (/^The /.test(l) && /\byour?\b/i.test(l)) { const f = this.list.find(x => l.toLowerCase().startsWith(`the ${x.desc} `)); if (f && !ATTACKS_YOU.test(l) && !HITS_YOU.test(l)) { this.touch(f.desc); this.lastAt = Date.now(); return false; } }
    if ((m = ATTACKS_YOU.exec(l))) {
      // "The thin male orc attacks you!": one not yet announced under that description is this one; if all have, it's another
      this.lastAt = Date.now();
      const d = attacker(the(m[1]));
      const quiet = this.list.find(f => f.desc === d && !f.announced);
      // (one he attacked himself has no need to say so: with more of them here than are fighting him, it's another
      // joining in. "The ugly warrior says: Hey! Stop attacking my friends!", 2026-12-17)
      const another = !!quiet?.attacked && (this.here(d) ?? 0) > this.count(d);
      if (quiet && !another) { quiet.announced = true; quiet.active = Date.now(); return false; }
      this.add(d, true);
      this.refocus();
      this.changed();
      return true;
    }
    // "X is fighting you." in a room's description: only its attack pointer, still on Scar after a fight he walked out
    // of (it hunts him): seen on arrival again and again with no blow struck and the game saying "You are not
    // fighting anyone" (a troll, 2026-12-13; orcs, 2026-12-12 and 14). It starts no fight; in one, it's another foe joining.
    if ((m = FIGHTING_YOU.exec(l))) {
      const who = attacker(m[1]), f = this.find(who);
      if (f) { f.active = Date.now(); this.lastAt = Date.now(); return false; }
      if (!this.list.length) return false;
      this.lastAt = Date.now();
      this.add(who);
      this.refocus();
      this.changed();
      return true;
    }
    // the loose "The X …s your …": in all the logs nearly always not a blow ("The road hinders your…", "The uplifting
    // melody astoundingly refreshes your body", a teammate's song, made a foe of the melody, 2026-12-21): it keeps a
    // known foe in the fight, it adds none (real blows are blowWho's, above)
    if ((m = BLOWS_YOU.exec(l))) { const f = this.find(attacker(m[1])); if (f) { f.active = Date.now(); this.lastAt = Date.now(); } return false; }
    if ((m = HITS_YOU.exec(l))) {
      this.lastAt = Date.now();
      const who = attacker(m[1]);
      const had = this.find(who);
      if (had) { had.active = Date.now(); return false; }
      this.add(who);
      this.refocus();
      this.changed();
      return true;
    }
    if ((m = YOU_KILLED.exec(l)) || (m = IT_DIED.exec(l))) {
      // "The thin male orc died." then "You killed the thin male orc.": one death told twice (with two of them, not both gone)
      const d = the(m[1]), kind = YOU_KILLED.test(l) ? 'killed' : 'died';
      if (this.lastDeath && this.lastDeath.desc === d && this.lastDeath.kind !== kind && Date.now() - this.lastDeath.at < 2000) { this.lastDeath = null; return false; }
      this.lastDeath = { desc: d, kind, at: Date.now() };
      const f = this.find(m[1]);
      if (!f) return false;
      this.list = this.list.filter(x => x !== f); // the next one down has your focus now
      // (a look-alike after it in the room's order is one place further up now)
      if (f.copy) for (const x of this.list) if (x.desc === f.desc && x.copy && x.copy > f.copy) x.copy--;
      this.onFoe(f.desc, 'killed', this.focusTime(f));
      this.refocus();
      this.lastAt = Date.now();
      this.prune(12_000); // anyone left who hasn't been in it for a while isn't fighting (it fled unseen, or wandered off)
      this.changed();
      return true;
    }
    if (SCAR_GONE.test(l)) { const what = /\b(?:die|dead)\b/i.test(l) ? 'lost' : 'escaped'; for (const f of this.list) this.onFoe(f.desc, what); return this.end(); }
    return false;
  }

  /** Foes not seen fighting for `ms` are off the list. True when any went. */
  prune(ms: number): boolean {
    const keep = this.list.filter(f => Date.now() - (f.active ?? f.since) < ms);
    if (keep.length === this.list.length) return false;
    this.list = keep;
    return true;
  }

  /** You attacked it: on top (moving whoever was there down one). */
  /**
   * "You attack the X.": he turned on X. The game says "Yes, yes." to an attack on the one he's already fighting
   * (cmd/live/social.c kill), so when X is the description of the one he's on, it can be another of its look-alikes:
   * taken as one only with something to show for it, an attack aimed at another copy than his ("kill second watching
   * orc", his on the first) or another of them already fighting him. Otherwise it's the same one: the game's word
   * comes when the fight it was in had ended unseen too ("You are in combat with the half-frozen male kobold." then
   * "You attack the half-frozen male kobold.", alone in the room, 2026-12-12).
   */
  private attackAnew(desc: string): boolean {
    const d = the(desc), copy = this.takeAim(d), top = this.list[0];
    if (top?.desc !== d) {
      const r = this.attack(d);
      if (copy !== undefined && this.list[0]) this.list[0].copy = copy;
      return r;
    }
    const others = this.list.filter(f => f !== top && f.desc === d);
    const another = copy !== undefined && top.copy !== undefined ? copy !== top.copy : copy === undefined ? others.length > 0 : others.some(x => x.copy === undefined || x.copy === copy);
    if (!another) { const r = this.attack(d); if (copy !== undefined) top.copy = copy; return r; }
    const f = (copy !== undefined ? others.find(x => x.copy === copy) : undefined) ?? others.find(x => x.copy === undefined || x.copy === copy) ?? others[0]
      ?? (() => { const n: Foe = { desc: d, since: Date.now(), active: Date.now() }; this.onFoe(d, 'joined'); return n; })();
    if (copy !== undefined) f.copy = copy;
    f.active = top.active = Date.now();
    this.list = [f, ...this.list.filter(x => x !== f)];
    this.refocus();
    this.lastAt = Date.now();
    this.changed();
    return true;
  }

  attack(desc: string): boolean {
    const d = the(desc);
    const had = this.find(d);
    if (had) had.active = Date.now();
    this.list = [had ?? { desc: d, since: Date.now(), active: Date.now() }, ...this.list.filter(x => x !== had)];
    if (!had) this.onFoe(d, 'joined');
    this.refocus();
    this.lastAt = Date.now();
    this.changed();
    return true;
  }

  /** "health <it>": its condition in the game's words, from the reply (which must name it: the game answers about whichever matches first). */
  health(desc: string, reply: string): boolean {
    const f = this.find(desc);
    if (!f) return false;
    const m = HEALTH_REPLY.exec(reply.replace(/^(?:>\s*)+/, '').trim());
    if (!m || the(m[1]) !== f.desc) return false;
    const word = healthWord(reply);
    if (!word) return false;
    this.confirm(f, word);
    this.changed();
    return true;
  }

  /**
   * The answer to "health all" about one description: a line for each of them here, in the room's order, fighting him or
   * not. Each line goes to the foe it fits best: at the place in the order it was last known at, and nearest the health it
   * last had (a wound doesn't close, nor a fresh one drop to death's door, between two checks). "health enemy" is the
   * game's own word for the one he's on, so what that said tells which line is his.
   */
  healthAll(desc: string, replies: string[]): boolean {
    const d = the(desc), foes = this.list.filter(f => f.desc === d);
    const words = replies.map(healthWord);
    if (!foes.length || !words.length || words.some(w => !w)) return false;
    const top = HEALTH_LADDER.length - 1;
    const at = (f: Foe) => (f.gauge ? f.gauge.estIndex : (f.health ?? 1) * top);
    const cost = (f: Foe, i: number) => Math.abs(HEALTH_LADDER.indexOf(words[i]!) - at(f)) + (f.copy && f.copy !== i + 1 ? 1.5 : 0);
    let best: { c: number; pick: number[] } | null = null, next = Infinity;
    const said = (pick: number[]) => pick.map(i => words[i]).join('|');
    const n = Math.min(foes.length, words.length);
    const tries: { c: number; pick: number[] }[] = [];
    const walk = (pick: number[], c: number) => {
      if (tries.length > 5000) return;
      if (pick.length === n) { tries.push({ c, pick }); return; }
      for (let i = 0; i < words.length; i++) if (!pick.includes(i)) walk([...pick, i], c + cost(foes[pick.length], i));
    };
    walk([], 0);
    for (const t of tries) if (!best || t.c < best.c) best = t;
    for (const t of tries) if (said(t.pick) !== said(best!.pick)) next = Math.min(next, t.c);
    // their places in the order, learnt when the fit is a clear one and no two lines read the same
    const sure = next - best!.c >= 2 && new Set(words).size === words.length;
    best!.pick.forEach((i, k) => { this.confirm(foes[k], words[i]!); if (sure) foes[k].copy = i + 1; });
    this.changed();
    return true;
  }
  private confirm(f: Foe, word: string) {
    f.word = word;
    f.active = Date.now();
    f.health = HEALTH_LADDER.indexOf(word) / (HEALTH_LADDER.length - 1);
    (f.gauge ??= new HealthGauge()).confirm(word);
  }

  /** The fight is over (Scar fled, died, left, or nothing has happened for a while). */
  end(): boolean {
    if (!this.list.length) return false;
    this.list = [];
    this.changed();
    return true;
  }
}

const COUNT: Record<string, number> = { a: 1, an: 1, one: 1, the: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
/** "two thin male orcs" -> 2 × "thin male orc"; "a meager male kobold" -> 1 × "meager male kobold". */
export function counted(text: string): { n: number; desc: string } {
  const t = text.trim().toLowerCase().replace(/[.!]+$/, '');
  const m = /^(\w+)\s+(.+)$/.exec(t);
  const n = m ? COUNT[m[1]] ?? (/^\d+$/.test(m[1]) ? Number(m[1]) : undefined) : undefined; // ("17 lambent moonstones": the game's figures past twelve)
  if (!m || !n) return { n: 1, desc: the(t) };
  if (n === 1) return { n: 1, desc: m[2] };
  const w = m[2].split(' ');
  // the plural is on the head noun: the last word, or the one before "of" ("two corpses of orcish runts")
  const sing = singular; // (the game's own plural undone: "bracerses" is bracers, not "bracerse")
  const of = w.indexOf('of');
  // (a corpse's "of" names whose it was, and that one's plural is undone too, with its article: "corpse of an orcish
  // runt"; anyone else's names where they're from, left as it is: "six elite guardsmen of Kabal" is "elite guardsman
  // of kabal", not "of a kabal", 2026-12-26)
  if (of > 0 && /^corpses?$/.test(w[of - 1])) { w[of - 1] = sing(w[of - 1]); return { n, desc: w.join(' ').replace(/\bof (?!an? |the )(\w)/, (_, c: string) => `of ${/[aeiou]/.test(c) ? 'an' : 'a'} ${c}`).replace(/ (\w+)s$/, (m0, x: string) => ` ${sing(`${x}s`)}`) }; }
  if (of > 0) { w[of - 1] = sing(w[of - 1]); return { n, desc: w.join(' ') }; }
  w[w.length - 1] = sing(w[w.length - 1]);
  return { n, desc: w.join(' ') };
}

/** A short label for a foe, for matching what was said of it (never for a command: naming.ts): its first adjective and its noun ("stunted male kobold" -> "stunted kobold"). */
export const foeWord = (f: Foe) => { const w = headWords(f.desc); return w.length > 1 ? `${w[0]} ${w[w.length - 1]}` : w[0]; };
/** A description's words up to its head noun: "elite guardsman of kabal" -> elite, guardsman (what it's called is before "of"). */
export function headWords(desc: string): string[] { const w = desc.split(' '); const of = w.indexOf('of'); return of > 0 ? w.slice(0, of) : w; }
