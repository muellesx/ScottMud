// Telnet protocol handling: a pure byte-level parser plus option negotiation.
// Kept free of sockets/Electron so it can be unit-tested.

export const IAC = 255, DONT = 254, DO = 253, WONT = 252, WILL = 251, SB = 250,
  GA = 249, SE = 240, EOR = 239;

export const OPT = {
  ECHO: 1, SGA: 3, TTYPE: 24, EOR: 25, NAWS: 31, CHARSET: 42,
  MSDP: 69, MSSP: 70, MCCP2: 86, MXP: 91, GMCP: 201,
} as const;

const TTYPE_IS = 0, TTYPE_SEND = 1;

export interface ParserHandlers {
  data(bytes: Buffer): void;
  prompt(): void; // IAC GA / IAC EOR
  command(cmd: number, opt: number): void; // WILL/WONT/DO/DONT
  sub(opt: number, payload: Buffer): void; // IAC SB opt ... IAC SE
}

const enum S { Data, Iac, Opt, Sb, SbData, SbIac }

/** Stateful parser; feed it arbitrary chunks, it handles sequences split across chunks. */
export class TelnetParser {
  private state = S.Data;
  private cmd = 0;
  private sbOpt = 0;
  private sbBuf: number[] = [];

  constructor(private h: ParserHandlers) {}

  feed(chunk: Buffer): void {
    let start = 0; // start of the current run of plain data
    const flush = (end: number) => { if (end > start) this.h.data(chunk.subarray(start, end)); };
    for (let i = 0; i < chunk.length; i++) {
      const b = chunk[i];
      switch (this.state) {
        case S.Data:
          if (b === IAC) { flush(i); this.state = S.Iac; }
          continue;
        case S.Iac:
          if (b === IAC) { this.h.data(Buffer.from([IAC])); this.state = S.Data; }
          else if (b === WILL || b === WONT || b === DO || b === DONT) { this.cmd = b; this.state = S.Opt; }
          else if (b === SB) { this.state = S.Sb; }
          else { if (b === GA || b === EOR) this.h.prompt(); this.state = S.Data; }
          break;
        case S.Opt:
          this.h.command(this.cmd, b); this.state = S.Data; break;
        case S.Sb:
          this.sbOpt = b; this.sbBuf = []; this.state = S.SbData; break;
        case S.SbData:
          if (b === IAC) this.state = S.SbIac; else this.sbBuf.push(b);
          break;
        case S.SbIac:
          if (b === SE) { this.h.sub(this.sbOpt, Buffer.from(this.sbBuf)); this.state = S.Data; }
          else if (b === IAC) { this.sbBuf.push(IAC); this.state = S.SbData; }
          else { this.state = S.SbData; } // malformed; ignore
          break;
      }
      start = i + 1;
    }
    if (this.state === S.Data) flush(chunk.length);
  }
}

/** Escape IAC bytes in outgoing data. */
export function escapeIac(buf: Buffer): Buffer {
  if (!buf.includes(IAC)) return buf;
  const out: number[] = [];
  for (const b of buf) { out.push(b); if (b === IAC) out.push(IAC); }
  return Buffer.from(out);
}

export function subneg(opt: number, payload: Buffer): Buffer {
  return Buffer.concat([Buffer.from([IAC, SB, opt]), escapeIac(payload), Buffer.from([IAC, SE])]);
}

export interface NegotiatorEvents {
  write(buf: Buffer): void;
  echo(serverEchoes: boolean): void; // true => password mode (hide local echo)
  gmcp(pkg: string, data: unknown, raw: string): void;
  gmcpEnabled(): void;
}

export interface ClientInfo { name: string; version: string; gmcpSupports: string[] }

/**
 * Handles option negotiation: accepts GMCP, EOR, ECHO (server side), SGA,
 * offers TTYPE and NAWS; refuses everything else (incl. MCCP compression).
 */
export class Negotiator {
  private cols = 100;
  private rows = 40;
  private nawsOn = false;
  private gmcpOn = false;
  private ttypeCount = 0;

  constructor(private ev: NegotiatorEvents, private info: ClientInfo) {}

  get gmcpActive(): boolean { return this.gmcpOn; }

  private send(...bytes: number[]) { this.ev.write(Buffer.from(bytes)); }

  onCommand(cmd: number, opt: number): void {
    if (cmd === WILL) {
      switch (opt) {
        case OPT.GMCP:
          if (!this.gmcpOn) { this.gmcpOn = true; this.send(IAC, DO, opt); this.helloGmcp(); this.ev.gmcpEnabled(); }
          return;
        case OPT.EOR: case OPT.SGA:
          this.send(IAC, DO, opt); return;
        case OPT.ECHO:
          this.send(IAC, DO, opt); this.ev.echo(true); return;
        default:
          this.send(IAC, DONT, opt); return;
      }
    }
    if (cmd === WONT) {
      if (opt === OPT.ECHO) this.ev.echo(false);
      if (opt === OPT.GMCP) this.gmcpOn = false;
      this.send(IAC, DONT, opt);
      return;
    }
    if (cmd === DO) {
      switch (opt) {
        case OPT.TTYPE: this.send(IAC, WILL, opt); return;
        case OPT.NAWS: this.send(IAC, WILL, opt); this.nawsOn = true; this.sendNaws(); return;
        default: this.send(IAC, WONT, opt); return;
      }
    }
    if (cmd === DONT) {
      if (opt === OPT.NAWS) this.nawsOn = false;
      this.send(IAC, WONT, opt);
    }
  }

  onSub(opt: number, payload: Buffer): void {
    if (opt === OPT.GMCP) {
      const raw = payload.toString('utf8');
      const sp = raw.indexOf(' ');
      const pkg = sp < 0 ? raw : raw.slice(0, sp);
      const body = sp < 0 ? '' : raw.slice(sp + 1).trim();
      let data: unknown = body;
      if (body) { try { data = JSON.parse(body); } catch { data = body; } }
      this.ev.gmcp(pkg, data, raw);
    } else if (opt === OPT.TTYPE && payload[0] === TTYPE_SEND) {
      // MTTS-style cycling: client name, terminal type, then capability bits.
      const names = [this.info.name.toUpperCase(), 'ANSI-256COLOR', 'MTTS 13'];
      const name = names[Math.min(this.ttypeCount++, names.length - 1)];
      this.ev.write(subneg(OPT.TTYPE, Buffer.concat([Buffer.from([TTYPE_IS]), Buffer.from(name, 'ascii')])));
    }
  }

  setSize(cols: number, rows: number): void {
    this.cols = Math.max(20, Math.min(cols, 500));
    this.rows = Math.max(5, Math.min(rows, 300));
    if (this.nawsOn) this.sendNaws();
  }

  private sendNaws() {
    const p = Buffer.from([this.cols >> 8, this.cols & 255, this.rows >> 8, this.rows & 255]);
    this.ev.write(subneg(OPT.NAWS, p));
  }

  sendGmcp(pkg: string, data?: unknown): void {
    if (!this.gmcpOn) return;
    const text = data === undefined ? pkg : `${pkg} ${JSON.stringify(data)}`;
    this.ev.write(subneg(OPT.GMCP, Buffer.from(text, 'utf8')));
  }

  private helloGmcp() {
    this.sendGmcp('Core.Hello', { client: this.info.name, version: this.info.version });
    this.sendGmcp('Core.Supports.Set', this.info.gmcpSupports);
  }
}

/** Streaming text decoder: drops CR, handles utf-8 split across chunks. */
export class TextStream {
  private dec: TextDecoder | null;
  constructor(encoding: 'utf-8' | 'latin1') {
    this.dec = encoding === 'utf-8' ? new TextDecoder('utf-8', { fatal: false }) : null;
  }
  decode(buf: Buffer): string {
    const s = this.dec ? this.dec.decode(buf, { stream: true }) : buf.toString('latin1');
    return s.replace(/\r/g, '').replace(/\x00/g, '');
  }
}
