import { app, BrowserWindow, ipcMain, Menu, screen, shell } from 'electron';
import { Replay } from './replay';
import { AutoLogin } from './autologin';
import * as net from 'node:net';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { TelnetParser, Negotiator, TextStream, escapeIac } from './telnet';
import { DEFAULT_SETTINGS, Settings, ClaudeEvent, TelnetEvent, migrateAgent } from '../shared/types';
import { controlSocketPath, serveControl } from '../shared/control';
import { sectionId, sectionTitle } from '../shared/mapsection';
import { ClaudeRunner } from './claude';
import { execFile } from 'node:child_process';
import { LatencyMeter } from '../shared/latency';
import { Gemini } from './gemini';

const APP_NAME = 'ScottMud';
const VERSION = '0.1.0';

let win: BrowserWindow | null = null;

// A replay (`electron . --replay`, see REPLAY.md and replay.ts): no game, nothing written to the data folder.
const REPLAY = process.argv.includes('--replay');
// A preview (`npm run preview`): a second ScottMud beside the one being played, for looking at the window's layout. It
// has a data folder of its own (a copy), a control socket of its own, and nothing that reaches outside: it never
// connects to the game, sends it nothing, paints no pictures, runs no Claude.
const PREVIEW = process.argv.includes('--preview');
/** A preview whose every painting is Scar's portrait, never saved and nothing asked of Gemini: for a check of what paints and when. */
const FAKE_PAINT = PREVIEW && process.argv.includes('--preview-fake-paint');
const argOf = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
let replay: Replay | null = null;
/** The data folder (in a replay: fixed before Electron's own files are pointed elsewhere, so a running ScottMud isn't disturbed). */
let realDataDir: string | null = null;
const dataDir = () => realDataDir ?? app.getPath('userData');
const logsDir = () => path.join(dataDir(), 'logs');
const settingsFile = () => path.join(dataDir(), 'settings.json');
const mapFile = () => path.join(dataDir(), 'map.json');
/** One JSON object per line: the game's exact replies, appended as they happen (never rewritten). */
const transcriptFile = () => path.join(dataDir(), 'transcripts.jsonl');

function loadTranscripts(): unknown[] {
  let text = '';
  try { text = fs.readFileSync(transcriptFile(), 'utf8'); } catch { return []; }
  const out: unknown[] = [];
  for (const line of text.split('\n')) { if (line.trim()) { try { out.push(JSON.parse(line)); } catch { /* skip a torn line */ } } }
  return out;
}

function readJson<T>(file: string): T | null {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch { return null; }
}
function writeJsonAtomic(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

function loadSettings(): Settings {
  const s = readJson<Partial<Settings>>(settingsFile()) ?? {};
  return { ...DEFAULT_SETTINGS, ...s, mapper: { ...DEFAULT_SETTINGS.mapper, ...(s.mapper ?? {}) }, agent: migrateAgent({ ...DEFAULT_SETTINGS.agent, ...(s.agent ?? {}) }) };
}

// ---------------------------------------------------------------- logging
const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);

class SessionLog {
  private text: fs.WriteStream;
  private raw: fs.WriteStream | null;
  private gmcp: fs.WriteStream;
  constructor(rawCapture: boolean) {
    fs.mkdirSync(logsDir(), { recursive: true });
    const base = path.join(logsDir(), stamp());
    this.text = fs.createWriteStream(base + '.log', { flags: 'a' });
    this.gmcp = fs.createWriteStream(base + '.gmcp.log', { flags: 'a' });
    this.raw = rawCapture ? fs.createWriteStream(base + '.raw', { flags: 'a' }) : null;
  }
  incoming(text: string) { this.text.write(stripAnsi(text)); }
  outgoing(line: string) { this.text.write(`\n>>> ${line}\n`); }
  note(line: string) { this.text.write(`\n### ${line}\n`); }
  rawBytes(b: Buffer) { this.raw?.write(b); }
  gmcpMsg(raw: string) { this.gmcp.write(`${new Date().toISOString()} ${raw}\n`); }
  close() { this.text.end(); this.gmcp.end(); this.raw?.end(); }
}

// ---------------------------------------------------------------- connection
class Connection {
  private sock: net.Socket | null = null;
  private neg: Negotiator | null = null;
  private log: SessionLog | null = null;
  private size = { cols: 100, rows: 40 };
  /** Game response times (shared/latency.ts), and a network ping alongside to split them into network and server. */
  private meter = new LatencyMeter();
  private pingTimer: NodeJS.Timeout | null = null;

  constructor(private emit: (ev: TelnetEvent) => void) {}

  /** The network's round trip to the game's host: one ICMP ping (macOS /sbin/ping; -t is its overall timeout in seconds). */
  private ping(host: string) {
    execFile('/sbin/ping', ['-c', '1', '-t', '3', host], { timeout: 5000 }, (err, out) => {
      const m = /time[=<]([\d.]+) ms/.exec(String(out ?? ''));
      this.emit({ type: 'ping', at: Date.now(), ms: !err && m ? Number(m[1]) : null });
    });
  }

  connect(host: string, port: number) {
    this.disconnect();
    const settings = loadSettings();
    const log = new SessionLog(settings.rawCapture);
    this.log = log;
    const text = new TextStream(settings.encoding);
    const sock = net.connect({ host, port });
    this.sock = sock;
    sock.setNoDelay(true);
    sock.setKeepAlive(true, 60_000);

    const neg = new Negotiator({
      write: b => { if (!sock.destroyed) sock.write(b); },
      echo: on => { this.emit({ type: 'echo', serverEchoes: on }); if (on) autoLogin.passwordPrompt(); },
      gmcp: (pkg, data, raw) => { log.gmcpMsg(raw); this.emit({ type: 'gmcp', pkg, data }); if (pkg.toLowerCase() === 'char.login') autoLogin.loggedIn(); },
      gmcpEnabled: () => this.emit({ type: 'gmcpEnabled' }),
    }, {
      name: APP_NAME, version: VERSION,
      gmcpSupports: ['Core 1', 'Char 1', 'Char.Vitals 1', 'Char.Status 1', 'Room 1', 'Room.Info 1', 'Comm 1', 'Comm.Channel 1'],
    });
    neg.setSize(this.size.cols, this.size.rows);
    this.neg = neg;

    const parser = new TelnetParser({
      data: b => { this.meter.data(Date.now()); const t = text.decode(b); if (t) { log.incoming(t); this.emit({ type: 'text', text: t }); autoLogin.text(t); autoLogin.promptText(t); } },
      prompt: () => { const s = this.meter.prompt(Date.now()); if (s) this.emit({ type: 'latency', sample: s, sentAt: Date.now() }); this.emit({ type: 'prompt' }); },
      command: (c, o) => neg.onCommand(c, o),
      sub: (o, p) => neg.onSub(o, p),
    });

    this.emit({ type: 'status', connected: false, message: `Connecting to ${host}:${port}…` });
    sock.on('connect', () => {
      log.note(`connected to ${host}:${port}`);
      autoLogin.connected();
      this.meter.reset();
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.ping(host);
      this.pingTimer = setInterval(() => { if (this.sock === sock) this.ping(host); }, 30_000);
      this.emit({ type: 'status', connected: true, message: `Connected to ${host}:${port}` });
    });
    sock.on('data', (chunk: Buffer) => { log.rawBytes(chunk); parser.feed(chunk); });
    sock.on('error', err => this.emit({ type: 'status', connected: false, message: `Error: ${err.message}` }));
    sock.on('close', () => {
      if (this.sock !== sock) return;
      log.note('connection closed');
      if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
      log.close();
      this.sock = null; this.neg = null; this.log = null;
      this.emit({ type: 'status', connected: false, message: 'Disconnected' });
    });
  }

  disconnect() {
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.sock) { const s = this.sock; this.sock = null; s.destroy(); this.log?.close(); this.log = null; this.emit({ type: 'status', connected: false, message: 'Disconnected' }); }
  }

  send(line: string, secret: boolean) {
    if (!this.sock) return;
    this.log?.outgoing(secret ? '********' : line);
    autoLogin.sent(line, secret);
    this.meter.sent(Date.now(), secret ? '********' : line);
    this.sock.write(Buffer.concat([escapeIac(Buffer.from(line, 'utf8')), Buffer.from('\r\n')]));
  }

  sendGmcp(pkg: string, data?: unknown) { this.neg?.sendGmcp(pkg, data); }
  resize(cols: number, rows: number) { this.size = { cols, rows }; this.neg?.setSize(cols, rows); }
  note(t: string) { this.log?.note(t); }
}

// ---------------------------------------------------------------- window
function createWindow() {
  // the main window where and as big as it was last time (windows.json, "main"), if that's still on a screen
  const was = mainBounds();
  win = new BrowserWindow({
    width: was?.width ?? 1400, height: was?.height ?? 900, ...(was ? { x: was.x, y: was.y } : {}), minWidth: 800, minHeight: 500,
    title: `${APP_NAME} — Genesis`,
    backgroundColor: '#17130e',
    ...(REPLAY ? { show: false } : {}),
    ...(PREVIEW ? { width: 1680, height: 1000, x: 40, y: 40, title: `${APP_NAME} — PREVIEW (not connected to the game)`, show: !process.argv.includes('--preview-hidden') } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, ...(REPLAY ? { backgroundThrottling: false } : {}) },
  });
  if (was?.maximized) win.maximize();
  if (was?.fullScreen) win.setFullScreen(true);
  // (the window's errors to the terminal: a startup that stops partway leaves an empty window and no other trace)
  if (!REPLAY) win.webContents.on('console-message', (e: unknown, level?: unknown, message?: unknown) => {
    const ev = e as { level?: unknown; message?: unknown };
    const lv = ev.level ?? level, msg = ev.message ?? message;
    if (lv === 3 || lv === 'error') process.stderr.write(`renderer error: ${String(msg)}\n`);
  });
  if (REPLAY) win.loadFile(path.join(__dirname, 'index.html'), { search: 'replay' }); else win.loadFile(path.join(__dirname, 'index.html'));
  if (!REPLAY) {
    const w = win;
    // (its normal bounds, so un-maximizing after the next start goes back to them; whether it was maximized or full screen besides)
    const keep = () => {
      if (w.isDestroyed() || w.isMinimized()) return;
      const all = popBounds();
      all.main = { ...(w.isMaximized() || w.isFullScreen() ? w.getNormalBounds() : w.getBounds()), maximized: w.isMaximized(), fullScreen: w.isFullScreen() } as Electron.Rectangle;
      writeJsonAtomic(popBoundsFile(), all);
    };
    let t: NodeJS.Timeout | undefined;
    const later = () => { clearTimeout(t); t = setTimeout(keep, 400); };
    for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'] as const) w.on(ev as 'resize', later);
    w.on('close', () => { clearTimeout(t); keep(); });
  }
  win.on('closed', () => { win = null; });
  // Quests, Library, Players and Connections open as windows of their own (window.open "pop-<name>"):
  // ordinary OS windows, placed and sized where they were last time.
  win.webContents.setWindowOpenHandler(({ frameName }) => {
    if (!frameName.startsWith('pop-')) return { action: 'allow' };
    const b = popBounds()[frameName];
    return { action: 'allow', overrideBrowserWindowOptions: {
      width: b?.width ?? 1100, height: b?.height ?? 800, ...(b ? { x: b.x, y: b.y } : {}),
      minWidth: 420, minHeight: 300, backgroundColor: '#17130e', autoHideMenuBar: true,
    } };
  });
  win.webContents.on('did-create-window', (child, { frameName }) => {
    if (!frameName.startsWith('pop-')) return;
    const keep = () => { if (child.isDestroyed() || child.isMinimized() || child.isFullScreen()) return; const all = popBounds(); all[frameName] = child.getBounds(); writeJsonAtomic(popBoundsFile(), all); };
    let t: NodeJS.Timeout | undefined;
    const later = () => { clearTimeout(t); t = setTimeout(keep, 400); };
    child.on('resize', later); child.on('move', later); child.on('close', keep);
  });
}

const popBoundsFile = () => path.join(dataDir(), 'windows.json');
/** The main window's last place and size, or null when there's none or it would be mostly off every screen now (a display unplugged). */
function mainBounds(): (Electron.Rectangle & { maximized?: boolean; fullScreen?: boolean }) | null {
  const b = popBounds().main as (Electron.Rectangle & { maximized?: boolean; fullScreen?: boolean }) | undefined;
  if (!b || !(b.width > 0) || !(b.height > 0)) return null;
  const area = screen.getDisplayMatching(b).workArea;
  const ox = Math.min(b.x + b.width, area.x + area.width) - Math.max(b.x, area.x);
  const oy = Math.min(b.y + b.height, area.y + area.height) - Math.max(b.y, area.y);
  return ox >= Math.min(200, b.width) && oy >= Math.min(100, b.height) ? b : null;
}
function popBounds(): Record<string, Electron.Rectangle> {
  try { return JSON.parse(fs.readFileSync(popBoundsFile(), 'utf8')) ?? {}; } catch { return {}; }
}

// What the window needs to know to pick up a live connection after View → Reload (⌘R):
// the game connection lives here in the main process, so reloading the window doesn't drop it.
const session = { status: null as Extract<TelnetEvent, { type: 'status' }> | null, echo: null as TelnetEvent | null, gmcpEnabled: false, gmcp: new Map<string, TelnetEvent>() };
function recordSession(ev: TelnetEvent) {
  switch (ev.type) {
    case 'status':
      session.status = ev;
      if (!ev.connected) { session.echo = null; session.gmcpEnabled = false; session.gmcp.clear(); }
      break;
    case 'echo': session.echo = ev; break;
    case 'gmcpEnabled': session.gmcpEnabled = true; break;
    case 'gmcp': if (ev.pkg.toLowerCase().startsWith('char.')) session.gmcp.set(ev.pkg.toLowerCase(), ev); break; // vitals, status
  }
}
/** The window (re)loaded: tell it about the live connection, and drop anything tied to the old page. */
function replaySession() {
  const send = (ev: TelnetEvent) => win?.webContents.send('telnet', ev);
  claude.stop();
  for (const [id, p] of agentPending) { clearTimeout(p.timer); p.reject(new Error('The ScottMud window was reloaded.')); agentPending.delete(id); }
  if (!session.status?.connected) return;
  send({ ...session.status, message: `${session.status.message} (still connected after reload)` });
  if (session.echo) send(session.echo);
  if (session.gmcpEnabled) send({ type: 'gmcpEnabled' });
  for (const ev of session.gmcp.values()) send(ev);
}

const conn = new Connection(ev => { recordSession(ev); win?.webContents.send('telnet', ev); });
const autoLogin = new AutoLogin(dataDir, (line, secret) => conn.send(line, secret), message => win?.webContents.send('telnet', { type: 'note', message }));
const claude = new ClaudeRunner(ev => win?.webContents.send('claude', ev), path.join(__dirname, 'mcp.js'), path.join(__dirname, 'claude-system.md'));

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { label: 'File', submenu: [
      { label: 'Open Logs Folder', click: () => { fs.mkdirSync(logsDir(), { recursive: true }); shell.openPath(logsDir()); } },
      { label: 'Open Data Folder', click: () => shell.openPath(dataDir()) },
      { type: 'separator' }, isMac ? { role: 'close' } : { role: 'quit' },
    ] },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------- Claude control channel
// The MCP server that the Claude app starts connects here; requests are handled by the
// renderer (which owns the command queue, mapper and safety limits).
let controlServer: net.Server | null = null;
let nextAgentId = 1;
const agentPending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();

function startControlServer() {
  const sockPath = controlSocketPath();
  if (process.platform !== 'win32') {
    fs.mkdirSync(path.dirname(sockPath), { recursive: true });
    try { fs.unlinkSync(sockPath); } catch { /* not there */ }
  }
  controlServer = serveControl(sockPath, (method, params) => new Promise((resolve, reject) => {
    if (!win) { reject(new Error('The ScottMud window is not open.')); return; }
    // (for looking at the window while working on it: a picture of it, or a question put to the page)
    if (method === '__capture') { const p = (params as { path?: string })?.path; win.webContents.capturePage().then(img => { if (p) fs.writeFileSync(p, img.toPNG()); resolve({ ok: true, size: img.getSize() }); }, reject); return; }
    // (where the window's time goes: start a CPU profile, then stop it and write it as a Chrome .cpuprofile)
    if (method === '__profile') {
      const { action, path: out } = (params ?? {}) as { action?: string; path?: string };
      const dbg = win.webContents.debugger;
      (async () => {
        if (action === 'start') { if (!dbg.isAttached()) dbg.attach('1.3'); await dbg.sendCommand('Profiler.enable'); await dbg.sendCommand('Profiler.setSamplingInterval', { interval: 500 }); await dbg.sendCommand('Profiler.start'); return { ok: true }; }
        const p = await dbg.sendCommand('Profiler.stop') as { profile: unknown };
        if (out) fs.writeFileSync(out, JSON.stringify(p.profile));
        dbg.detach();
        return { ok: true };
      })().then(resolve, reject);
      return;
    }
    // (a preview only: game text, GMCP and what Claude's run reports, fed to the window as if they had come, to see a fight or a team drawn)
    if (PREVIEW && method === '__feed') { for (const ev of ((params as { events?: TelnetEvent[] })?.events ?? [])) win.webContents.send('telnet', ev); for (const ev of ((params as { claude?: ClaudeEvent[] })?.claude ?? [])) win.webContents.send('claude', ev); resolve({ ok: true }); return; }
    if (method === '__eval') { win.webContents.executeJavaScript(String((params as { js?: string })?.js ?? '')).then(resolve, reject); return; }
    const id = nextAgentId++;
    const timer = setTimeout(() => { agentPending.delete(id); reject(new Error('ScottMud did not answer in time.')); }, 170_000);
    agentPending.set(id, { resolve, reject, timer });
    win.webContents.send('agent-request', { id, method, params });
  }));
  controlServer.on('error', err => console.error('control socket:', err.message));
  controlServer.listen(sockPath, () => { if (process.platform !== 'win32') fs.chmodSync(sockPath, 0o600); });
  ipcMain.on('agent-response', (_e, res: { id: number; result?: unknown; error?: string }) => {
    const p = agentPending.get(res.id);
    if (!p) return;
    agentPending.delete(res.id);
    clearTimeout(p.timer);
    if (res.error) p.reject(new Error(res.error)); else p.resolve(res.result);
  });
}

app.setName(APP_NAME);
if (REPLAY) {
  realDataDir = app.getPath('userData');
  const out = path.resolve(argOf('replay-out') ?? path.join(realDataDir, '..', '..', '..', 'ScottMud', 'replay', new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)));
  replay = new Replay(realDataDir, out, argOf('replay-only'), process.argv.includes('--replay-wait'));
  app.setPath('userData', path.join(out, 'electron')); // (Electron's own files: away from a ScottMud that may be running)
  process.stdout.write(`replay: ${replay.total} sessions from ${path.join(realDataDir, 'logs')}\nreplay: writing to ${out}\n`);
}
if (PREVIEW) {
  const dir = path.resolve(argOf('preview-data') ?? path.join(app.getPath('home'), 'ScottMud', 'preview', 'data'));
  fs.mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
  process.env.SCOTTMUD_SOCKET = path.join(dir, 'control.sock'); // (never the played ScottMud's socket)
}
// (no Dock icon for one that shows no window: it was taken for a stray app and quit, 2026-12-31)
if (REPLAY || (PREVIEW && process.argv.includes('--preview-hidden'))) app.dock?.hide();
app.whenReady().then(() => {
  if (replay) { replayIpc(replay); createWindow(); return; }
  if (PREVIEW) {
    // (nothing reaches the game or Claude from a preview)
    for (const ch of ['connect', 'disconnect', 'send', 'sendGmcp', 'resize', 'logNote', 'claude-run', 'claude-stop']) ipcMain.on(ch, () => {});
  } else {
  ipcMain.on('connect', (_e, host: string, port: number) => conn.connect(host, port));
  ipcMain.on('disconnect', () => conn.disconnect());
  ipcMain.on('send', (_e, line: string, secret: boolean) => conn.send(line, !!secret));
  ipcMain.on('sendGmcp', (_e, pkg: string, data: unknown) => conn.sendGmcp(pkg, data));
  ipcMain.on('resize', (_e, cols: number, rows: number) => conn.resize(cols, rows));
  ipcMain.on('logNote', (_e, t: string) => conn.note(t));
  ipcMain.on('claude-run', (_e, prompt: string, sessionId: string | null) => claude.run(String(prompt), sessionId ? String(sessionId) : null));
  ipcMain.on('claude-stop', () => claude.stop());
  }
  ipcMain.on('openLogs', () => { fs.mkdirSync(logsDir(), { recursive: true }); shell.openPath(logsDir()); });
  ipcMain.on('replay-session', () => replaySession());
  const gemini = new Gemini(dataDir);
  ipcMain.handle('autologin-status', () => autoLogin.status());
  ipcMain.handle('autologin-set', (_e, on: boolean) => PREVIEW ? autoLogin.status() : autoLogin.set(!!on));
  ipcMain.handle('gemini-has-key', () => PREVIEW ? FAKE_PAINT : gemini.hasKey());
  ipcMain.handle('gemini-set-key', (_e, key: string | null) => { if (!PREVIEW) gemini.setKey(key ? String(key) : null); });
  ipcMain.handle('image-load', (_e, roomId: string) => gemini.load(String(roomId)));
  ipcMain.handle('image-delete', (_e, roomId: string) => PREVIEW ? undefined : gemini.remove(String(roomId)));
  ipcMain.handle('image-list', () => gemini.list());
  ipcMain.handle('image-share', (_e, roomId: string, fromRoomId: string) => PREVIEW ? undefined : gemini.share(String(roomId), String(fromRoomId)));
  if (PREVIEW) { const no = { ok: false, error: 'No pictures are made in a preview.' }; for (const ch of ['image-batch-create', 'image-batch-get']) ipcMain.handle(ch, () => no);
    ipcMain.handle('image-generate', async () => { const dataUrl = FAKE_PAINT ? gemini.load('char:scar') : null; if (!dataUrl) return no; await new Promise(r => setTimeout(r, 700)); return { ok: true, dataUrl, model: 'none (preview)' }; }); }
  else {
  ipcMain.handle('image-generate', async (_e, roomId: string, prompt: string, model: string, aspect?: string, refs?: string[], imageSize?: string) => {
    try { return { ok: true, ...(await gemini.generate(String(roomId), String(prompt), model ? String(model) : undefined, aspect ? String(aspect) : undefined, Array.isArray(refs) ? refs.map(String) : undefined, imageSize ? String(imageSize) : undefined)) }; }
    catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; }
  });
  }
  ipcMain.handle('loadSettings', () => loadSettings());
  ipcMain.handle('saveSettings', (_e, s: Settings) => writeJsonAtomic(settingsFile(), s));
  ipcMain.handle('loadMap', () => readJson(mapFile()));
  ipcMain.handle('sectionsFromLogs', () => sectionsFromLogs());
  ipcMain.handle('saveMap', (_e, d: unknown) => writeJsonAtomic(mapFile(), d));
  ipcMain.handle('loadTranscripts', () => loadTranscripts());
  // Named JSON stores in the data folder (quests.json, …). New stores need no change here.
  const storeFile = (name: string) => { if (!/^[a-z][a-z0-9-]{0,40}$/.test(name) || name === 'settings' || name === 'map') throw new Error(`Bad store name "${name}".`); return path.join(dataDir(), `${name}.json`); };
  ipcMain.handle('loadStore', (_e, name: string) => readJson(storeFile(String(name))));
  ipcMain.handle('saveStore', (_e, name: string, d: unknown) => writeJsonAtomic(storeFile(String(name)), d));
  ipcMain.on('appendTranscript', (_e, entry: unknown) => {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.appendFile(transcriptFile(), JSON.stringify(entry) + '\n', err => { if (err) console.error('transcript:', err.message); });
  });
  buildMenu();
  createWindow();
  startControlServer();
  app.on('activate', () => { if (!win) createWindow(); });
});

/**
 * The window's calls during a replay. Reading is from the data folder; the measured stores are written to the
 * replay's own folder; everything that would reach outside (the game, Gemini, Claude) or change the data folder
 * answers as if it had been done and does nothing.
 */
function replayIpc(r: Replay) {
  for (const ch of ['connect', 'disconnect', 'send', 'sendGmcp', 'resize', 'openLogs', 'logNote', 'claude-run', 'claude-stop', 'replay-session', 'appendTranscript', 'agent-response']) ipcMain.on(ch, () => {});
  ipcMain.handle('autologin-status', () => ({ on: false }));
  ipcMain.handle('autologin-set', () => ({ on: false }));
  ipcMain.handle('gemini-has-key', () => false);
  ipcMain.handle('gemini-set-key', () => false);
  ipcMain.handle('image-load', () => null);
  ipcMain.handle('image-delete', () => false);
  ipcMain.handle('image-list', () => []);
  ipcMain.handle('image-share', () => false);
  const refused = { ok: false, error: 'No pictures are made during a replay.' };
  ipcMain.handle('image-generate', () => refused);
  ipcMain.handle('image-batch-create', () => refused);
  ipcMain.handle('image-batch-get', () => refused);
  ipcMain.handle('loadSettings', () => loadSettings());
  ipcMain.handle('saveSettings', () => {});
  ipcMain.handle('loadMap', () => readJson(mapFile()));
  ipcMain.handle('sectionsFromLogs', () => sectionsFromLogs());
  ipcMain.handle('saveMap', () => {});
  ipcMain.handle('loadTranscripts', () => []);
  ipcMain.handle('loadStore', (_e, name: string) => r.load(String(name)));
  ipcMain.handle('saveStore', (_e, name: string, d: unknown) => r.save(String(name), d));
  // (--replay-profile: where the window's time goes, as a Chrome CPU profile beside the report)
  const profiling = process.argv.includes('--replay-profile');
  let profileStarted = false;
  const startProfile = async () => { if (!profiling || profileStarted || !win) return; profileStarted = true; win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Profiler.enable'); await win.webContents.debugger.sendCommand('Profiler.start'); };
  ipcMain.handle('replay-next', async () => { await startProfile(); await r.ready(); return r.nextSession(); });
  ipcMain.handle('replay-finish', async (_e, summary: unknown) => {
    if (profileStarted && win) { const p = await win.webContents.debugger.sendCommand('Profiler.stop') as { profile: unknown }; fs.writeFileSync(path.join(r.outDir, 'replay.cpuprofile'), JSON.stringify(p.profile)); }
    const file = r.finish(summary);
    process.stdout.write(`replay: done. ${r.report.sessions} sessions, ${r.report.events} events, ${r.report.commands} commands${r.report.failed.length ? `, ${r.report.failed.length} FAILED` : ''}\nreplay: report ${file}\n`);
    setTimeout(() => app.exit(r.report.failed.length ? 1 : 0), 200);
  });
  win?.webContents.on('console-message', () => {});
}

/** Each room's game map section, from the session logs' GMCP: a room giving an x, y is on the section whose art
 *  room.map sent last (std/room/description.c sends the art before the room's info). For the map's rooms met before
 *  ScottMud kept sections. */
function sectionsFromLogs(): { rooms: Record<string, string>; titles: Record<string, string> } {
  const rooms: Record<string, string> = {}, titles: Record<string, string> = {};
  let files: string[] = [];
  try { files = fs.readdirSync(logsDir()).filter(f => f.endsWith('.gmcp.log')).sort(); } catch { return { rooms, titles }; }
  for (const f of files) {
    let cur: string | undefined;
    let text = '';
    try { text = fs.readFileSync(path.join(logsDir(), f), 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      const a = line.indexOf(' '), b = a < 0 ? -1 : line.indexOf(' ', a + 1);
      if (b < 0) continue;
      const pkg = line.slice(a + 1, b);
      if (pkg !== 'room.map' && pkg !== 'room.info') continue;
      let j: Record<string, unknown>;
      try { j = JSON.parse(line.slice(b + 1)) as Record<string, unknown>; } catch { continue; }
      if (pkg === 'room.map') {
        if (typeof j.map !== 'string') continue;
        cur = sectionId(j.map);
        const t = sectionTitle(j.map);
        if (t) titles[cur] = t;
      } else if (cur && typeof j.x === 'number' && j.id !== undefined) rooms['g' + String(j.id)] = cur;
    }
  }
  return { rooms, titles };
}

app.on('window-all-closed', () => { claude.stop(); conn.disconnect(); app.quit(); });
app.on('will-quit', () => {
  controlServer?.close();
  if (process.platform !== 'win32') { try { fs.unlinkSync(controlSocketPath()); } catch { /* gone */ } }
});
