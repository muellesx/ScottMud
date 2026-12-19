// A health bar that runs ahead of the game. The game only gives health as a word ("sore", "in a bad shape"),
// and only now and then: Scar's when the word changes (GMCP), a foe's when asked ("health <it>"). But every
// landed blow says how much it took, as a share of the target's maximum hit points (std/combat/cbase.c
// cb_did_hit: "pound" is 6-9%, "seriously cut" 20-39%…). So between words, each blow takes its share off an
// estimate, drawn yellow between what was last confirmed and the estimate; the next word confirms it: the
// estimate is kept as far as the word allows (each word covers a fifteenth of the bar: get_num_desc in
// sys/global/language.c), the yellow goes, and the bar shows that. The word is asked for ("health") the moment
// the estimate crosses into a lower word than the one confirmed: once per word crossed.

import { HEALTH_LADDER } from './vitals';

const N = HEALTH_LADDER.length;

/** The share of maximum hit points a health word stands for: [low, high]. */
export function healthBand(word: string): [number, number] | null {
  const i = HEALTH_LADDER.indexOf(word.trim().toLowerCase());
  return i < 0 ? null : [i / N, (i + 1) / N];
}

export class HealthGauge {
  /** What was last confirmed (0-1): the bar's full length, green and yellow together. */
  shown = 1;
  /** The estimate since then, after the blows seen (≤ shown): green up to here. */
  est = 1;
  word?: string;
  private band: [number, number] | null = null;
  /** When the last word came, and the word (index) last asked about since. */
  private confirmedAt = 0;
  private asked = -1;

  /**
   * @param wordFirst the game's word can arrive just before the blow's line (Scar's own: his hit points drop,
   * the game sends the new word, then says what hit him): a blow straight after a word is already in it, so
   * it doesn't take the estimate under that word.
   */
  constructor(private wordFirst = false) {}

  /** Blows taken since the last word: the estimate is behind what's confirmed. */
  get pending(): boolean { return this.est < this.shown - 1e-6; }

  /** The game's word: keep the estimate as far as the word allows; nothing is pending any more. */
  confirm(word: string): boolean {
    const b = healthBand(word);
    if (!b) return false;
    const fresh = this.word === undefined && !this.pending;
    this.word = word.trim().toLowerCase();
    this.band = b;
    const top = b[1] >= 1;
    // never estimated: the top word is a full bar, any other the middle of its band
    const v = fresh ? (top ? 1 : (b[0] + b[1]) / 2) : Math.min(top ? 1 : b[1] - 1e-3, Math.max(b[0] + 1e-6, this.est));
    this.shown = this.est = v;
    this.confirmedAt = Date.now();
    this.asked = -1;
    return true;
  }

  /** A landed blow that took `pct` % of maximum hit points (the middle of its band). */
  hit(pct: number) {
    let e = this.est - pct / 100;
    if (this.wordFirst && this.band && Date.now() - this.confirmedAt < 600) e = Math.max(this.band[0], e);
    this.est = Math.max(0, e);
  }

  /** The word (its place on the ladder) the estimate falls in, and the one last confirmed (full, if none yet). */
  get estIndex(): number { return Math.min(N - 1, Math.max(0, Math.floor(this.est * N - 1e-9))); }
  get wordIndex(): number { return this.word ? HEALTH_LADDER.indexOf(this.word) : N - 1; }

  /** The estimate has crossed into a lower word than the one confirmed: time to ask. True once per word crossed. */
  shouldAsk(): boolean {
    const p = this.estIndex;
    if (p >= this.wordIndex || p === this.asked) return false;
    this.asked = p;
    return true;
  }

  /** As it stands now (for a bar): the confirmed length, and the estimate inside it. */
  get bar(): { shown: number; est: number } { return { shown: this.shown, est: this.est }; }
}
