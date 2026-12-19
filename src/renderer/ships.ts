// Ships at a dock, from what the game says: whether one is in now (the room's contents list it,
// "A large merchant ship and Genesis ShipLines sign.", or one has just come in), when it leaves, and,
// aboard, when it has reached a port ("We have arrived at Gelan! Disembark!").

const VESSEL = '(?:ship|boat|sloop|longboat|ferry|galley|warship|corvette|vessel|barge|raft|schooner|cog|carrack|longship|trawler)';

/** A ship in the room's contents ("A large merchant ship and Genesis ShipLines sign.", "There is a military ship here."). */
export const SHIP_PRESENT = new RegExp(`^(?:(?:an?|two|three|some)\\s[^.!?]*\\b${VESSEL}\\b[^.!?]*\\.|There (?:is|are) (?:an?|two|some)\\s[^.]*\\b${VESSEL}s?\\b[^.]* here\\.)$`, 'i');
/** One coming in, or a shipline crier saying it's here and leaving soon. */
export const SHIP_COMING = new RegExp(`\\b${VESSEL}\\b[^.]*\\b(?:navigates in|arrives|docks|lands|pulls in|moors|comes in|sails in)\\b|Welcome to Genesis ShipLines!|Last Call from Genesis ShipLines!`, 'i');
/** It has gone. */
export const SHIP_GONE = new RegExp(`\\b${VESSEL}\\b[^.]*\\b(?:starts moving away|sails away|sails off|departs|leaves (?:port|the (?:dock|pier|harbou?r|quay)))`, 'i');
/** Aboard: the ship is at a port and you can get off. */
export const SHIP_DOCKED = /\bwe have arrived at\b[^!.]*[!.]\s*disembark\b|\bthrows the anchor\b|\b(?:ship|boat) (?:has )?(?:arrived|docked) (?:at|in)\b/i;
/** A room's exits line (a fresh look at a room: its contents follow). */
const EXITS = /\bobvious exits?\b|^There (?:is|are) no obvious exits?\b/i;
/** A dock with a Genesis ShipLines sign, even before anyone has boarded there. */
const SHIPLINES_SIGN = /Genesis ShipLines sign/i;

export class ShipWatch {
  /** A ship is in at the dock you're on (as far as the game has said). */
  shipIn = false;
  /** The room you're looking at has a Genesis ShipLines sign. */
  shiplineSign = false;
  private afterExits = false;

  /** Feed every game line; returns what happened: 'in' (a ship came), 'gone', 'docked' (aboard, at a port), or null. */
  line(raw: string): 'in' | 'gone' | 'docked' | null {
    const l = raw.replace(/^(?:>\s*)+/, '').trim();
    if (!l) return null;
    if (EXITS.test(l)) { this.shipIn = false; this.shiplineSign = false; this.afterExits = true; return null; }
    if (this.afterExits) {
      // the line after the exits: what's here
      this.afterExits = false;
      if (SHIPLINES_SIGN.test(l)) this.shiplineSign = true;
      const rest = l.replace(SHIPLINES_SIGN, '');
      if (SHIP_PRESENT.test(l) && new RegExp(`\\b${VESSEL}\\b`, 'i').test(rest)) { this.shipIn = true; return 'in'; }
      if (SHIP_PRESENT.test(l) || SHIPLINES_SIGN.test(l)) return null;
    }
    if (SHIP_DOCKED.test(l)) return 'docked';
    if (SHIP_GONE.test(l)) { const was = this.shipIn; this.shipIn = false; return was ? 'gone' : null; }
    if (SHIP_COMING.test(l)) { const was = this.shipIn; this.shipIn = true; return was ? null : 'in'; }
    return null;
  }
}
