// ANSI SGR parser -> styled segments. Stateful across lines, like a terminal.

export interface Style {
  fg?: string; bg?: string;
  bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean; inverse?: boolean;
}
export interface Segment { text: string; style: Style }

const BASE = ['#1c1f24', '#cd3131', '#0dbc79', '#e5e510', '#2472c8', '#bc3fbc', '#11a8cd', '#cccccc'];
const BRIGHT = ['#666666', '#f14c4c', '#23d18b', '#f5f543', '#3b8eea', '#d670d6', '#29b8db', '#ffffff'];

function xterm256(n: number): string {
  if (n < 8) return BASE[n];
  if (n < 16) return BRIGHT[n - 8];
  if (n < 232) {
    n -= 16;
    const c = [0, 95, 135, 175, 215, 255];
    return `rgb(${c[Math.floor(n / 36)]},${c[Math.floor(n / 6) % 6]},${c[n % 6]})`;
  }
  const g = 8 + (n - 232) * 10;
  return `rgb(${g},${g},${g})`;
}

// eslint-disable-next-line no-control-regex
const ESC_RE = /\x1b\[([0-9;?]*)([ -/]*)([@-~])|\x1b[@-Z\\-_]|[\x00-\x08\x0b-\x1f\x7f]/g;

export function stripAnsi(s: string): string {
  return s.replace(ESC_RE, m => (m === '\t' ? '    ' : ''));
}

export class AnsiParser {
  private st: Style = {};
  private fgIndex: number | null = null; // basic colour index for bold->bright mapping

  reset() { this.st = {}; this.fgIndex = null; }

  /** Copy of the current state (to render a partial line without committing styles). */
  clone(): AnsiParser { const p = new AnsiParser(); p.st = { ...this.st }; p.fgIndex = this.fgIndex; return p; }

  parse(line: string): Segment[] {
    const out: Segment[] = [];
    let last = 0;
    ESC_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    const push = (t: string) => { if (t) out.push({ text: t, style: this.resolved() }); };
    while ((m = ESC_RE.exec(line))) {
      push(line.slice(last, m.index));
      last = ESC_RE.lastIndex;
      if (m[0] === '\t') { push('    '); continue; }
      if (m[3] === 'm' && m[2] === '') this.sgr(m[1]);
    }
    push(line.slice(last));
    return out;
  }

  private resolved(): Style {
    const s: Style = { ...this.st };
    if (s.bold && this.fgIndex !== null && this.fgIndex < 8) s.fg = BRIGHT[this.fgIndex];
    if (s.inverse) { const fg = s.fg ?? 'var(--fg)'; s.fg = s.bg ?? 'var(--bg)'; s.bg = fg; }
    return s;
  }

  private sgr(params: string) {
    const p = params === '' ? [0] : params.split(';').map(x => (x === '' ? 0 : parseInt(x, 10)));
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      if (c === 0) { this.st = {}; this.fgIndex = null; }
      else if (c === 1) this.st.bold = true;
      else if (c === 2) this.st.dim = true;
      else if (c === 3) this.st.italic = true;
      else if (c === 4) this.st.underline = true;
      else if (c === 7) this.st.inverse = true;
      else if (c === 22) { this.st.bold = false; this.st.dim = false; }
      else if (c === 23) this.st.italic = false;
      else if (c === 24) this.st.underline = false;
      else if (c === 27) this.st.inverse = false;
      else if (c >= 30 && c <= 37) { this.st.fg = BASE[c - 30]; this.fgIndex = c - 30; }
      else if (c === 39) { delete this.st.fg; this.fgIndex = null; }
      else if (c >= 40 && c <= 47) this.st.bg = BASE[c - 40];
      else if (c === 49) delete this.st.bg;
      else if (c >= 90 && c <= 97) { this.st.fg = BRIGHT[c - 90]; this.fgIndex = null; }
      else if (c >= 100 && c <= 107) this.st.bg = BRIGHT[c - 100];
      else if (c === 38 || c === 48) {
        let color: string | undefined;
        if (p[i + 1] === 5) { color = xterm256(p[i + 2] ?? 0); i += 2; }
        else if (p[i + 1] === 2) { color = `rgb(${p[i + 2] ?? 0},${p[i + 3] ?? 0},${p[i + 4] ?? 0})`; i += 4; }
        if (color) { if (c === 38) { this.st.fg = color; this.fgIndex = null; } else this.st.bg = color; }
      }
    }
  }
}
