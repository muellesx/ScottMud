/**
 * Game response times: how long Genesis takes to answer each command.
 *
 * Each command is paired with the next prompt (IAC GA). The prompt isn't in genesis-mudlib (no prompt code in it:
 * the driver prints it once a command has run), and in the logs it comes once per command: "> IAC GA" after the
 * command's own output, and never after something that just happens (an NPC coughing, someone arriving), e.g.
 * logs/2026-12-27-00-24-04.raw. So the prompts, in order, answer the commands, in order.
 *
 * Measured in the main process, at the socket, so a busy window doesn't add to the time.
 */

export interface LatencySample {
  /** When the command was sent (ms since the epoch). */
  at: number;
  cmd: string;
  /** Send to the first byte of output that followed (undefined: the prompt came with nothing before it). */
  firstMs?: number;
  /** Send to the prompt: the game has finished with the command. */
  promptMs: number;
}

export interface PingSample { at: number; ms: number | null }

/** A command not answered in this long has lost its prompt (the connection hiccupped, a pager ate it): dropped. */
export const LATENCY_GIVE_UP_MS = 60_000;

export class LatencyMeter {
  private pending: { at: number; cmd: string; first?: number }[] = [];
  lost = 0;

  sent(at: number, cmd: string) {
    this.expire(at);
    this.pending.push({ at, cmd });
  }

  /** Output arrived (text, not GMCP). */
  data(at: number) {
    const head = this.pending[0];
    if (head && head.first === undefined) head.first = at;
  }

  /** A prompt arrived: the oldest command waiting is answered. A prompt with nothing waiting (the login's) is ignored. */
  prompt(at: number): LatencySample | null {
    this.expire(at);
    const head = this.pending.shift();
    if (!head) return null;
    return { at: head.at, cmd: head.cmd, firstMs: head.first === undefined ? undefined : head.first - head.at, promptMs: at - head.at };
  }

  reset() { this.pending = []; }

  private expire(now: number) {
    while (this.pending.length && now - this.pending[0].at > LATENCY_GIVE_UP_MS) { this.pending.shift(); this.lost++; }
  }
}

/** The p-th percentile (0–1) of some numbers, by nearest rank; undefined for none. */
export function percentile(xs: number[], p: number): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}

export interface LatencyVerdict { level: 'good' | 'slow' | 'bad'; who: 'network' | 'server' | 'client' | 'none'; text: string }

/**
 * Where the time goes. response: the game's median answer (send to prompt); ping: the network's median round trip;
 * client: the median delay between the socket and the window handling it. The server's share is what's left of the
 * response after one round trip.
 */
export function latencyVerdict(response?: number, ping?: number, client?: number): LatencyVerdict {
  if (response === undefined) return { level: 'good', who: 'none', text: 'No commands timed yet.' };
  const server = ping === undefined ? undefined : Math.max(0, response - ping);
  const level = response >= 1000 || (client ?? 0) >= 500 ? 'bad' : response >= 400 || (client ?? 0) >= 150 ? 'slow' : 'good';
  if ((client ?? 0) >= 150 && (client ?? 0) >= (server ?? 0)) return { level, who: 'client', text: `ScottMud itself is slow: the window takes ${Math.round(client!)} ms to handle what the game sends.` };
  if (server !== undefined && ping !== undefined) {
    if (level === 'good') return { level, who: 'none', text: `All well: the game answers in ${Math.round(response)} ms, ${Math.round(ping)} ms of it the network.` };
    return server > ping
      ? { level, who: 'server', text: `The game server is slow: it spends ${Math.round(server)} ms on each command, on top of the network's ${Math.round(ping)} ms.` }
      : { level, who: 'network', text: `The network is the slow part: ${Math.round(ping)} ms of the ${Math.round(response)} ms is the round trip.` };
  }
  return { level, who: 'none', text: `The game answers in ${Math.round(response)} ms (no network ping yet to split that up).` };
}
