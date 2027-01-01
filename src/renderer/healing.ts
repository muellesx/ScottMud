/**
 * Whether his next turn in a fight goes to healing himself or to the attack (Soothe among the toggles of autocast.ts).
 *
 * Only one cast or song goes at a time, so a heal costs the attack that turn. Soothe is all he spends mana on: his spray
 * and Vibrato take none (9 and 14 of them in two fights, his mana "in full vigour" throughout, 2026-12-31). It never pays to heal in a
 * fight for the health's own sake: the same song after it costs the same mana and nothing hits him meanwhile. It pays
 * only when he'd not see the fight out otherwise. So:
 *  - what the fight will still take from him is worked out: each foe's harm a second for as long as it will live, the
 *    foes one after another, with a margin for how unevenly blows fall;
 *  - if his health covers that, he attacks;
 *  - if not, each heal is worth what it gives less what they do to him while he plays it. Worth nothing: healing only
 *    puts the end off, and he attacks. Else so many heals are needed (his attacks take no mana: it's all for these);
 *  - those are left as late as is safe, since a foe may die sooner than expected: he heals when another attack first
 *    would leave him in danger before the heal after it could land. Or sooner, when his mana is being drained away.
 */
export interface FoeAhead { /** Its health left, 0 to 1. */ left: number; /** Seconds of attacking it takes to kill one from full health. */ killS: number; /** The share of his health it takes a second. */ harm: number }
export interface HealFacts {
  /** His health and mana, 0 to 1. */
  health: number; mana: number;
  foes: FoeAhead[];
  /** What one heal gives (share of his health), how long it takes, and its mana (share of his most). */
  heal: { gain: number; secs: number; mana: number };
  /** How long the attack that would go now takes. */
  attackS: number;
  /** Mana lost to the foe, a second (a salt marauder's bite). */
  drain?: number;
}
export interface HealChoice { heal: boolean; /** Heals he needs to see the fight out. */ need: number; /** The fight can't be won at this rate, healing or not. */ losing: boolean; why: string }

/** Blows come one at a time, and each takes about a health word (7% of his health a drop, Scar's 104 won fights of 2026-12-29 to 31). */
export const BLOW = 0.07;
/** Never below this if it can be helped ("terribly hurt" is 13 to 20%). */
export const FLOOR = 0.15;
/** How far the harm may run over what's expected: this many deviations over the whole fight, and over the next moments. */
const Z_FIGHT = 1, Z_NEXT = 1.65;
/** How much more than expected `harm` may well come to, by the unevenness of blows (their number and their size vary). */
const swing = (harm: number, z: number) => z * Math.sqrt(harm * BLOW * 1.5);
const pct = (x: number) => `${Math.round(100 * x)}%`;

/** What the foes still to be killed will take from him, attacking all the while. */
export function harmAhead(foes: FoeAhead[]): number {
  let t = 0, sum = 0;
  for (const f of foes) { t += Math.max(0, f.left) * f.killS; sum += t * f.harm; }
  return sum;
}

export function chooseHeal(f: HealFacts): HealChoice {
  const rate = f.foes.reduce((t, x) => t + x.harm, 0), ahead = harmAhead(f.foes), wants = ahead + swing(ahead, Z_FIGHT) + FLOOR;
  if (!f.foes.length || f.health >= wants) return { heal: false, need: 0, losing: false, why: `His health covers the fight: about ${pct(ahead)} more of it to lose.` };
  const net = f.heal.gain - rate * f.heal.secs, can = Math.floor(f.mana / f.heal.mana + 1e-9);
  // (they do as much to him while he plays as the song gives back)
  if (net <= 0.01) return { heal: false, need: 0, losing: f.health < ahead, why: 'They hurt him faster than he can heal: attacking is the better use of the turn.' };
  const need = Math.ceil((wants - f.health) / net), losing = f.health + can * net < ahead;
  if (!can) return { heal: false, need, losing, why: 'He needs healing, and hasn\'t the mana for it.' };
  // (one now would run over his full health)
  if (1 - f.health < f.heal.gain * 0.8) return { heal: false, need, losing, why: `He'll need ${need}, but is too healthy yet for one to do its whole work.` };
  const next = rate * (f.attackS + f.heal.secs), late = f.health - next - swing(next, Z_NEXT) < FLOOR;
  if (late) return { heal: true, need, losing, why: `Another attack first could leave him under ${pct(FLOOR)}.` };
  // (what a foe takes of his mana can't heal him later)
  const until = Math.max(0, (f.health - FLOOR) / Math.max(rate, 1e-6));
  if (f.drain && f.mana - f.drain * until < Math.min(need, can) * f.heal.mana) return { heal: true, need, losing, why: 'His mana is being drained: used while he has it.' };
  return { heal: false, need, losing, why: `He'll need about ${need} before it's over, but not yet.` };
}

// ---- what it goes by, learnt as he fights

interface Kind { /** Seconds spent attacking it, and how much of its health went (1 = one killed). */ s: number; took: number; /** Seconds fought, and the share of his health lost. */ hs: number; lost: number }
export interface HealLearnt { kinds?: Record<string, Kind>; gains?: number[]; secs?: number[] }
/** Before anything is known of a kind: the middle of his 104 fights (60 s a kill, 0.35% of his health a second), worth this many seconds of fighting. */
const FRESH = { killS: 60, harm: 0.0035, worthS: 40 };
/** Three Soothes out of a fight, 2026-12-31: hurt to feeling very well, 5 to 8 s each, about a word of mana each (eleven words). */
export const SOOTHE = { gain: 0.13, secs: 7, mana: 0.09, worth: 3 };

export class HealRates {
  constructor(public data: HealLearnt = {}, private changed: () => void = () => {}) {}
  /** A stretch of fight over (or a while of it): seconds, seconds of them attacking, health it lost and he lost. */
  add(kind: string, x: { secs: number; attackS: number; took: number; lost: number }) {
    if (!(x.secs > 0)) return;
    const k = ((this.data.kinds ??= {})[kind] ??= { s: 0, took: 0, hs: 0, lost: 0 });
    k.s += x.attackS; k.took += Math.max(0, x.took); k.hs += x.secs; k.lost += Math.max(0, x.lost);
    // (his latest fights say most: he gets stronger)
    if (k.hs > 900) { const c = 900 / k.hs; k.s *= c; k.took *= c; k.hs *= c; k.lost *= c; }
    this.changed();
  }
  /** What's expected of a kind, with what this fight has shown so far. */
  of(kind: string, now?: { secs: number; attackS: number; took: number; lost: number }): { killS: number; harm: number } {
    const k = this.data.kinds?.[kind], w = FRESH.worthS;
    // (this fight counts twice: copies of a kind differ)
    const s = w + (k?.s ?? 0) + 2 * (now?.attackS ?? 0), took = w / FRESH.killS + (k?.took ?? 0) + 2 * Math.max(0, now?.took ?? 0);
    const hs = w + (k?.hs ?? 0) + 2 * (now?.secs ?? 0), lost = w * FRESH.harm + (k?.lost ?? 0) + 2 * Math.max(0, now?.lost ?? 0);
    return { killS: Math.max(5, Math.min(600, s / took)), harm: lost / hs };
  }
  healed(gain: number, secs: number) {
    if (gain >= 0 && gain < 0.6) { (this.data.gains ??= []).push(+gain.toFixed(3)); if (this.data.gains.length > 20) this.data.gains.shift(); }
    if (secs > 1 && secs < 15) { (this.data.secs ??= []).push(+secs.toFixed(1)); if (this.data.secs.length > 20) this.data.secs.shift(); }
    this.changed();
  }
  get heal(): { gain: number; secs: number; mana: number } {
    const mix = (xs: number[] | undefined, d: number) => ((xs ?? []).reduce((a, b) => a + b, 0) + d * SOOTHE.worth) / ((xs?.length ?? 0) + SOOTHE.worth);
    return { gain: mix(this.data.gains, SOOTHE.gain), secs: mix(this.data.secs, SOOTHE.secs), mana: SOOTHE.mana };
  }
}
