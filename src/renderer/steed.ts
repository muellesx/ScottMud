/**
 * His steed's saddlebag as "hpack" lists it (a domain's command, Bree's stable: seen live 2026-12-25): a boxed table,
 * "| augmented mail hauberk | Torso | 2 |" under "| Name | Category | Qty. |", or "The leather saddlebag (open) is empty."
 * Null when the reply is neither.
 */
export function parseSaddlebag(reply: string): { bag?: string; contents: { name: string; count: number }[] } | null {
  const lines = reply.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim());
  const empty = lines.map(l => /^The (.+?)(?: \(open\))? is empty\.$/i.exec(l)).find(Boolean);
  const rows = lines.map(l => /^\|\s*(.+?)\s*\|\s*[\w ,'-]+?\s*\|\s*(\d+)\s*\|/.exec(l)).filter((m): m is RegExpExecArray => !!m && !/^name$/i.test(m[1]));
  if (!empty && !rows.length) return null;
  return { bag: empty?.[1].toLowerCase(), contents: rows.map(m => ({ name: m[1], count: +m[2] })) };
}
