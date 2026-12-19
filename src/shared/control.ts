// Local control channel between the MCP server (started by the Claude app) and the running
// ScottMud client. Newline-delimited JSON over a Unix socket (named pipe on Windows) that only
// the current user can open.

import * as os from 'node:os';
import * as path from 'node:path';
import * as net from 'node:net';

export interface ControlRequest { id: number; method: string; params?: Record<string, unknown> }
export interface ControlResponse { id: number; result?: unknown; error?: string }

export function controlSocketPath(): string {
  if (process.env.SCOTTMUD_SOCKET) return process.env.SCOTTMUD_SOCKET;
  if (process.platform === 'win32') return '\\\\.\\pipe\\scottmud-control';
  const base = process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support', 'ScottMud')
    : path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'), 'ScottMud');
  return path.join(base, 'control.sock');
}

/** Serve requests on the socket; `handle` returns the result or throws an Error. */
export function serveControl(socketPath: string, handle: (method: string, params: Record<string, unknown>) => Promise<unknown>): net.Server {
  const server = net.createServer(sock => {
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('data', chunk => {
      buf += chunk;
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        let req: ControlRequest;
        try { req = JSON.parse(line); } catch { continue; }
        handle(req.method, req.params ?? {})
          .then(result => ({ id: req.id, result }), (e: unknown) => ({ id: req.id, error: e instanceof Error ? e.message : String(e) }))
          .then(res => { if (!sock.destroyed) sock.write(JSON.stringify(res) + '\n'); });
      }
    });
    sock.on('error', () => {});
  });
  return server;
}

/** One request/response round-trip to the running client. */
export function callControl(method: string, params: Record<string, unknown> = {}, timeoutMs = 180_000, socketPath = controlSocketPath()): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const sock = net.connect(socketPath);
    let buf = '';
    const timer = setTimeout(() => { sock.destroy(); reject(new Error('ScottMud did not answer in time.')); }, timeoutMs);
    sock.setEncoding('utf8');
    sock.on('connect', () => sock.write(JSON.stringify({ id: 1, method, params }) + '\n'));
    sock.on('data', d => {
      buf += d;
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      clearTimeout(timer);
      sock.end();
      try {
        const res = JSON.parse(buf.slice(0, nl)) as ControlResponse;
        if (res.error) reject(new Error(res.error)); else resolve(res.result);
      } catch (e) { reject(e as Error); }
    });
    sock.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(new Error(e.code === 'ENOENT' || e.code === 'ECONNREFUSED'
        ? 'ScottMud is not running. Start it with `npm start` in the genesis-client folder and connect to the game.'
        : `Could not reach ScottMud: ${e.message}`));
    });
  });
}
