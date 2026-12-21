// Scar's team: who is in it (GMCP char.team, std/player/getmsg_sec.c gmcp_team: the leader, "You" when he leads, and
// the other members, each as the game names them to him: "Drorik", or "a red-haired red-eyed female hobbit" until
// introduced), how each is holding up, and whom each is fighting.
//
// What the game lets him know of a teammate: their health in its words, from "health team" (cmd/live/state.c health:
// "Drorik is sore.", one line each after his own) or "health all"; whom they fight, from their attack ("Drorik attacks
// the savage big orc."), their blows ("Drorik grazes the wild strong orc's body with her sybarun falcata."), a foe's
// blows on them ("The wild strong orc batters Drorik's body with his left foot.", "The wild strong orc charges Drorik!"),
// and his own assist ("You assist Drorik and attack the savage big orc.", cmd/live/social.c assist). A foe's death
// ("The wild strong orc died." / "Drorik killed him.") ends it. Their mana and fatigue the game doesn't show him.

import { HEALTH_LADDER } from './vitals';

export interface Mate {
  /** As the game names them to him: "Drorik", or "a red-haired red-eyed female hobbit". */
  name: string;
  leader: boolean;
  /** Their health in the game's words, and how full that is (0-1). */
  word?: string;
  fill?: number;
  healthAt?: number;
  /** The foe they're fighting (its description: "savage big orc"), and when that was last seen. */
  target?: string;
  targetAt?: number;
}

const the = (s: string) => s.trim().replace(/^(?:the|an?)\s+/i, '').replace(/[.!]+$/, '').toLowerCase();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class Team {
  /** The leader ("You" when he leads), or null when he's in no team. */
  leader: string | null = null;
  follow: 'follow' | 'stay' | null = null;
  /** His teammates, the leader first. */
  mates: Mate[] = [];
  onChange: () => void = () => {};
  private names: { re: RegExp; m: Mate }[] = [];

  get active(): boolean { return this.mates.length > 0; }
  /** Teammates fighting something now (seen at it within the last 40 s). */
  fighting(now = Date.now()): Mate[] { return this.mates.filter(m => m.target && now - (m.targetAt ?? 0) < 40_000); }

  /** GMCP char.team: { leader: "Drorik" | "You" | 0, members: [...], follow }. */
  gmcp(data: unknown) {
    const d = (data ?? {}) as { leader?: unknown; members?: unknown; follow?: unknown };
    const leader = typeof d.leader === 'string' && d.leader ? d.leader : null;
    const members = Array.isArray(d.members) ? d.members.filter((x): x is string => typeof x === 'string') : [];
    const names = [...(leader && leader !== 'You' ? [leader] : []), ...members];
    const old = new Map(this.mates.map(m => [m.name.toLowerCase(), m]));
    this.leader = leader;
    this.follow = d.follow === 'stay' ? 'stay' : d.follow === 'follow' ? 'follow' : null;
    this.mates = names.map(n => ({ ...(old.get(n.toLowerCase()) ?? { name: n }), name: n, leader: n === leader }));
    this.index();
    this.onChange();
  }

  /** How a teammate is named in a line: "Drorik", or "the red-haired red-eyed female hobbit". */
  private index() {
    this.names = this.mates.map(m => {
      const named = /^[A-Z]/.test(m.name) && !/^(?:A|An|The)\s/.test(m.name);
      const pat = named ? esc(m.name) : `[Tt]he ${esc(the(m.name))}`;
      return { re: new RegExp(`^(?:${pat})$`), m };
    });
  }
  /** The teammate these words name, if any. */
  mate(words: string): Mate | undefined { const w = words.trim(); return this.names.find(n => n.re.test(w))?.m; }

  private aim(m: Mate, foe: string, now: number) {
    const f = the(foe);
    if (!f || this.mate(foe)) return false; // (not one of his own team)
    const changed = m.target !== f;
    m.target = f; m.targetAt = now;
    return changed;
  }

  /** A line of game text. True when what's shown changed. */
  line(raw: string, now = Date.now()): boolean {
    if (!this.mates.length) return false;
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    if (!l) return false;
    let m: RegExpExecArray | null;
    // their health ("Drorik is sore."): a word of the game's health ladder
    if ((m = /^(.+?) is (.+?)\.$/.exec(l))) {
      const who = this.mate(m[1]);
      const word = who ? HEALTH_LADDER.find(w => w === m![2].toLowerCase()) : undefined;
      if (who && word) { who.word = word; who.fill = HEALTH_LADDER.indexOf(word) / (HEALTH_LADDER.length - 1); who.healthAt = now; this.onChange(); return true; }
    }
    // his assist: "You assist Drorik and attack the savage big orc."
    if ((m = /^You assist (.+?) and attack (.+?)\.$/.exec(l))) { const who = this.mate(m[1]); if (who && this.aim(who, m[2], now)) { this.onChange(); return true; } return false; }
    // their attack: "Drorik attacks the savage big orc."
    if ((m = /^(.+?) attacks (the [^,.!]+?|an? [^,.!]+?)[.!]$/.exec(l))) { const who = this.mate(m[1]); if (who && this.aim(who, m[2], now)) { this.onChange(); return true; } if (who) return false; }
    // their kill: "Drorik killed him."
    if ((m = /^(.+?) killed (?:him|her|it)\.$/.exec(l))) { const who = this.mate(m[1]); if (who && who.target) { who.target = undefined; this.onChange(); return true; } }
    // a death: whoever was fighting it isn't any more
    if ((m = /^The (.+?) died\.$/.exec(l))) {
      const d = the(m[1]); let ch = false;
      for (const x of this.mates) if (x.target === d) { x.target = undefined; ch = true; }
      if (ch) this.onChange();
      return ch;
    }
    // a blow of theirs: "Drorik grazes the wild strong orc's body…", "Drorik swings at the savage big orc's legs…"
    for (const { m: who, re } of this.names) {
      const src = re.source.slice(4, -2); // (the name's pattern, without ^(?: and )$)
      const blow = new RegExp(`^(?:${src}) (?:[a-z]+ ){1,3}?(the [a-z][\\w' -]{2,60}?)'s\\b`).exec(l);
      if (blow) { if (this.aim(who, blow[1], now)) { this.onChange(); return true; } who.targetAt = now; return false; }
      // a foe's blow on them: "The wild strong orc batters Drorik's body…", "The wild strong orc charges Drorik!",
      // "The savage big orc swings at Drorik's head…"
      const hit = new RegExp(`^The ([a-z][\\w' -]{2,60}?) (?:[a-z]+ly )?(?:[a-z]+s)(?: at)? (?:${src})(?:'s\\b|[.!,]|\\s)`).exec(l);
      if (hit && !this.mate(`the ${hit[1]}`)) {
        // (theirs to fight: the one they're on stays theirs while it's still at it; one hitting them with none, theirs)
        if (!who.target || now - (who.targetAt ?? 0) > 8_000) { if (this.aim(who, hit[1], now)) { this.onChange(); return true; } }
        return false;
      }
    }
    return false;
  }

  /** He left the room or the fight ended: no one's target is known to be here any more. */
  clearTargets() { let ch = false; for (const m of this.mates) if (m.target) { m.target = undefined; ch = true; } if (ch) this.onChange(); }
}
