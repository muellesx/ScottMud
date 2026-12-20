// Soft alert sounds (made with Web Audio, so there is no sound file to ship).
// The chime: a Claude run in progress got interrupted. The ask tone: Claude is waiting for your answer.
// The arrival tone: travel mode ("take me to…") got you there.
// The fanfare: Scar looted something rare ("unusual", "peculiar", "exotic"…).
// The cha-ching: a sale is done.
// The alarm: you're under attack (Claude stopped because something hit you, or you fled or died).

import { REPLAY } from './replayclock';

// (a replay of old sessions is silent: it reads hours of play in minutes, and none of it is happening now)
let ctx: AudioContext | null = null;
let last = 0, lastAsk = 0;

/** Claude's run was interrupted: a rising two-note chime (A5, E6). */
export function chime() {
  const now = Date.now();
  if (now - last < 3000) return; // one chime per interruption, even if several things report it
  last = now;
  play([[880, 0], [1318.5, 0.16]]);
}

/** Claude is waiting for you to answer (Allow / Skip, or an offer): three quick rising notes, distinct from the chime. */
export function askTone() {
  const now = Date.now();
  if (now - lastAsk < 1500) return;
  lastAsk = now;
  play([[659.3, 0], [784, 0.09], [987.8, 0.18]], 0.5);
}

let lastArrive = 0;
/** Travel mode is over: you've arrived. A bright four-note rising arpeggio (C, E, G, C), unlike the other two. */
export function arrivedTone() {
  const now = Date.now();
  if (now - lastArrive < 3000) return;
  lastArrive = now;
  play([[523.25, 0], [659.25, 0.14], [783.99, 0.28], [1046.5, 0.42]], 1.2);
}

let lastCheer = 0;
/** A rare find: a bright fanfare (a rising major arpeggio, then a held high chord), nothing like the others. */
export function celebrate() {
  const now = Date.now();
  if (now - lastCheer < 2000) return;
  lastCheer = now;
  play([[523.25, 0], [659.25, 0.1], [783.99, 0.2], [1046.5, 0.3], [1318.5, 0.42], [1046.5, 0.62], [1318.5, 0.62], [1568, 0.62]], 1.4, 'triangle', 0.16);
}

let lastAlarm = 0;
/** Under attack: a harsh, urgent two-tone klaxon (low-high, three times), nothing like the soft chimes. */
export function alarm() {
  const now = Date.now();
  if (now - lastAlarm < 4000) return;
  lastAlarm = now;
  last = now; // (no chime on top of it)
  const notes: [number, number][] = [];
  for (let i = 0; i < 3; i++) notes.push([440, i * 0.36], [622.25, i * 0.36 + 0.18]);
  play(notes, 0.17, 'sawtooth', 0.12, true);
}

let lastCash = 0;
/** A sale is done: a cash register's cha-ching (a short metallic "cha", then a bright ringing "ching"). */
export function chaChing() {
  const now = Date.now();
  if (now - lastCash < 1500) return;
  lastCash = now;
  if (REPLAY) return;
  // the cha: a quick burst of noise, like the drawer's rattle
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime + 0.02, len = 0.09;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; hp.type = 'highpass'; hp.frequency.value = 2500; g.gain.value = 0.22;
    src.connect(hp).connect(g).connect(ctx.destination);
    src.start(t0);
  } catch { /* no audio device */ }
  // the ching: a bell, two inharmonic partials ringing out
  play([[2093, 0.11], [2637, 0.11], [3136, 0.13], [4186, 0.13]], 1.1, 'sine', 0.09);
}

function play(notes: readonly (readonly [number, number])[], length = 0.9, wave: OscillatorType = 'sine', peak = 0.18, flat = false) {
  if (REPLAY) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime + 0.02;
    for (const [freq, at] of notes) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t0 + at);
      gain.gain.linearRampToValueAtTime(peak, t0 + at + 0.015);
      // a klaxon holds its note and cuts off; a chime fades out
      if (flat) { gain.gain.setValueAtTime(peak, t0 + at + length - 0.02); gain.gain.linearRampToValueAtTime(0, t0 + at + length); }
      else gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + length + 0.1);
    }
  } catch { /* no audio device */ }
}
