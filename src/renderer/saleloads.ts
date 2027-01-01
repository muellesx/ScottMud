/**
 * A sale's loads: everything in his pack (on the floor) and his steed's saddlebag, sold a load at a time. Each gives only
 * what Scar can lift now ("The deadly steel broadsword is too heavy."; "empty saddlebag on horse" says nothing of what stayed
 * behind), so each is asked again after a sale, until it has nothing more to give.
 */
export interface LoadDeps {
  act(cmd: string): Promise<string>;
  /** His pack's noun; null when he has none. */
  pack: string | null;
  /** What empties the saddlebag onto him; null when his steed isn't here. */
  steed: string | null;
  connected(): boolean;
  /** The kind the shop said it only buys, once it has. */
  only(): string | undefined;
  /** What came out checked before anything is sold: rare and better things kept, new ones into the Codex. False: nobody here buys. */
  ready(): Promise<boolean>;
  /** A sale's reply read: the copper it made. */
  sale(reply: string): number;
  /** Whether "sell" isn't understood here. */
  refused(reply: string): boolean;
  /** Whether the saddlebag's command was refused (the steed isn't here). */
  steedRefused(reply: string): boolean;
  /** His pack has given all it will: back on him, before the saddlebag's loads and their coins. */
  packDone?(): Promise<void>;
  /** After a load from the saddlebag was sold (its reply), and when nothing more came (''): his coins banked if they're what
   *  stops him. True: banked and back in the shop, so the bags are asked again. */
  bank?(came: string): Promise<boolean>;
}
/**
 * Whether it's time to bank: his coins weigh a fair bit, more is waiting, and what he can lift has shrunk to a thing or
 * two at a time (one flask of oil a go, by the end of 2026-12-29's sale: 54 kg of coins).
 */
export const BANK_KG = 10;
export function timeToBank(x: { coinKg: number; waiting: number; came: number }): boolean {
  return x.coinKg >= BANK_KG && x.waiting > 0 && x.came < 3 && x.came < x.waiting;
}
/** Steps on foot between two rooms by the map, never through one to avoid; null when there's no way (within most). */
export function stepsBetween(rooms: Record<string, { exits: Record<string, string | null>; transit?: Record<string, unknown> }>, from: string, to: string, avoid: (id: string) => boolean, most = 80): number | null {
  if (from === to) return 0;
  let edge = [from]; const seen = new Set(edge);
  for (let n = 1; n <= most && edge.length; n++) {
    const next: string[] = [];
    for (const id of edge) for (const [e, t] of Object.entries(rooms[id]?.exits ?? {})) {
      if (!t || seen.has(t) || !rooms[t] || rooms[id].transit?.[e] || avoid(t)) continue;
      if (t === to) return n;
      seen.add(t); next.push(t);
    }
    edge = next;
  }
  return null;
}
const CAME = /^\s*(?:>\s*)*You (?:get|take|pick up|retrieve|empty)\b/im;
const MOST = 60; // (loads: 7 for a full saddlebag, 2026-12-29)

/** Sells it all; false when nobody here buys. */
export async function sellLoads(d: LoadDeps): Promise<boolean> {
  let pack = !!d.pack, steed = !!d.steed;
  for (let load = 0; load < MOST && d.connected(); load++) {
    // (his pack first: what's sold from it makes room for the saddlebag's)
    let came = false, fromSteed = '';
    if (pack) {
      came = CAME.test(await d.act(`get ${d.only() ?? 'all'} from ${d.pack}`));
      if (!came && load > 0) { pack = false; await d.packDone?.(); } // (the first time he may only be too loaded: what he has in hand is sold first)
    }
    if (!came && !pack && steed) {
      const r = await d.act(d.steed!);
      if (d.steedRefused(r)) steed = false;
      came = CAME.test(r);
      if (came) fromSteed = r;
    }
    if (!came && load > 0) {
      if (!d.bank || !await d.bank('')) return true;
      pack = !!d.pack; continue; // (what stayed in his pack for want of room, too)
    }
    if (!await d.ready()) return false;
    for (let k = 0; k < 10; k++) { // (a shop takes 20 things a time: lib/shop.c query_max_sell)
      const r = await d.act('sell all');
      if (d.refused(r)) return false;
      if (!d.sale(r)) break;
    }
    if (fromSteed && d.bank) await d.bank(fromSteed);
  }
  return true;
}
