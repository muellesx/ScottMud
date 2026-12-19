// A quest's completion, as text to keep: the commands and the game's replies in the minute or so
// before Genesis's quest experience went up (and the moments after), without the room descriptions
// of walking about, which are already on the map. What's left is what was done and said: the NPC's
// thanks, a phrase, a name, a password.

export interface StreamEntry { cmd?: string; line?: string }

/** Commands whose replies say nothing about a quest. */
const NOISE_CMD = /^(?:stats|v|vitals|i|inv|inventory|who|score|h|health|time|date|l|look|glance|exits?|\$?bug|typo|idea|praise|sysbug)$/i;

/** At most this many lines are kept (the latest). */
const MAX_LINES = 40;

export function completionText(entries: StreamEntry[]): string {
  // split into blocks: a command and what came back (text before the first command is its own block)
  const blocks: { cmd?: string; lines: string[] }[] = [{ lines: [] }];
  for (const e of entries) {
    if (e.cmd !== undefined) blocks.push({ cmd: e.cmd.trim(), lines: [] });
    else if (e.line !== undefined) blocks[blocks.length - 1].lines.push(e.line.replace(/^(?:>\s*)+/, '').trimEnd());
  }
  const out: string[] = [];
  for (const b of blocks) {
    const text = b.lines.filter(l => l.trim());
    const roomText = text.some(l => /\bobvious exits?\b/i.test(l));
    const noise = b.cmd !== undefined && NOISE_CMD.test(b.cmd);
    if (b.cmd) out.push(`> ${b.cmd}`);
    if (roomText) {
      // walked into a room: keep only what happened there after the description (someone speaking…)
      const i = text.findIndex(l => /\bobvious exits?\b/i.test(l));
      out.push(...text.slice(i + 1).filter(l => !/^[A-Z][^.!?]*\.$/.test(l) || /\b(?:says?|tells?|asks?|howls?|shouts?|whispers?|exclaims?|smiles?|thanks?|gives?|hands?)\b/i.test(l)));
    } else if (!noise) out.push(...text);
  }
  // commands that drew no reply worth keeping are left as bare commands; trim them from the start
  while (out.length && out[0].startsWith('> ') && (out.length === 1 || out[1].startsWith('> '))) out.shift();
  return out.slice(-MAX_LINES).join('\n');
}
