// Aliases, triggers and speedwalk expansion. Pure logic, no DOM.

import type { Alias, Trigger } from '../shared/types';
import { normalizeDir, isStdDir } from './mapper';

function compile(pattern: string, isRegex: boolean, flags = ''): RegExp | null {
  try { return isRegex ? new RegExp(pattern, flags) : null; } catch { return null; }
}

function substitute(template: string, groups: string[], all: string): string {
  return template
    .replace(/\$\*/g, all)
    .replace(/\$(\d)/g, (_, d) => groups[Number(d)] ?? '');
}

/** "#3n2e" or ".3n2e" -> ["n","n","n","e","e"]. Returns null when not a speedwalk. */
export function expandSpeedwalk(cmd: string): string[] | null {
  const m = /^[#.]((?:\d*(?:ne|nw|se|sw|n|s|e|w|u|d))+)$/i.exec(cmd.trim());
  if (!m) return null;
  const out: string[] = [];
  for (const [, n, d] of m[1].toLowerCase().matchAll(/(\d*)(ne|nw|se|sw|n|s|e|w|u|d)/g)) {
    const count = Math.min(n ? parseInt(n, 10) : 1, 50);
    for (let i = 0; i < count; i++) out.push(d);
  }
  return out;
}

export class Automation {
  private aliases: { a: Alias; re: RegExp | null }[] = [];
  private triggers: { t: Trigger; re: RegExp | null }[] = [];

  constructor(aliases: Alias[], triggers: Trigger[], private separator = ';') {
    this.setAliases(aliases);
    this.setTriggers(triggers);
  }

  setAliases(list: Alias[]) { this.aliases = list.filter(a => a.enabled && a.pattern).map(a => ({ a, re: compile(a.pattern, a.isRegex) })); }
  setTriggers(list: Trigger[]) { this.triggers = list.filter(t => t.enabled && t.pattern).map(t => ({ t, re: compile(t.pattern, t.isRegex) })); }
  setSeparator(s: string) { this.separator = s || ';'; }

  /** Split on the separator (a doubled separator is a literal). */
  split(input: string): string[] {
    const sep = this.separator;
    const parts: string[] = [];
    let cur = '';
    for (let i = 0; i < input.length; i++) {
      if (input.startsWith(sep, i)) {
        if (input.startsWith(sep, i + sep.length)) { cur += sep; i += sep.length * 2 - 1; continue; }
        parts.push(cur); cur = ''; i += sep.length - 1; continue;
      }
      cur += input[i];
    }
    parts.push(cur);
    return parts.map(p => p.trim());
  }

  /** Expand one user input line into final MUD commands (aliases recurse up to depth 10). */
  expand(input: string, depth = 0): string[] {
    if (depth > 10) return [input];
    const out: string[] = [];
    for (const cmd of this.split(input)) {
      if (cmd === '' && depth === 0 && input.trim() === '') { out.push(''); continue; }
      const sw = expandSpeedwalk(cmd);
      if (sw) { out.push(...sw); continue; }
      const hit = this.matchAlias(cmd);
      if (hit !== null) out.push(...this.expand(hit, depth + 1));
      else out.push(cmd);
    }
    return out;
  }

  matchAlias(cmd: string): string | null {
    for (const { a, re } of this.aliases) {
      if (a.isRegex) {
        if (!re) continue;
        const m = re.exec(cmd);
        if (m) return substitute(a.expansion, [...m].map(x => x ?? ''), cmd.slice(m[0].length).trim());
      } else {
        const [word, ...rest] = cmd.split(/\s+/);
        if (word === a.pattern) {
          const args = rest.join(' ');
          return substitute(a.expansion, [cmd, ...rest], args);
        }
      }
    }
    return null;
  }

  /** Run triggers against a stripped line. */
  matchTriggers(line: string): { commands: string[]; highlight: string | null; gag: boolean } {
    const commands: string[] = [];
    let highlight: string | null = null;
    let gag = false;
    for (const { t, re } of this.triggers) {
      let groups: string[] | null = null;
      if (t.isRegex) { if (re) { const m = re.exec(line); if (m) groups = [...m].map(x => x ?? ''); } }
      else if (line.includes(t.pattern)) groups = [t.pattern];
      if (!groups) continue;
      if (t.highlight) highlight = t.highlight;
      if (t.gag) gag = true;
      if (t.commands.trim()) commands.push(...this.expand(substitute(t.commands, groups, groups[0])));
    }
    return { commands, highlight, gag };
  }
}

export const isMovement = (cmd: string) => isStdDir(normalizeDir(cmd));
