// Runs Claude Code headless (`claude -p`) from inside ScottMud, so the player can ask Claude things
// without leaving the client. Claude gets only the ScottMud MCP tools (the same server the Claude
// desktop app uses), so every game command still goes through the renderer's Agent limits.
// It uses the Claude Code login on this Mac (the player's subscription); no API key is needed.

import { spawn, ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ClaudeEvent } from '../shared/types';
import { controlSocketPath } from '../shared/control';

/** Extra instructions for runs started from the Claude tab. Read on every run, so edits apply to the next question. */
function systemPrompt(file: string): string {
  try { return fs.readFileSync(file, 'utf8').trim(); } catch { return 'You are running inside ScottMud, the player\'s Genesis MUD client. Keep messages short and plain.'; }
}

/** Where the `claude` command usually lives; an app started from the Dock doesn't get the shell's PATH. */
function findClaude(): string {
  const home = os.homedir();
  const candidates = [
    process.env.SCOTTMUD_CLAUDE,
    path.join(home, '.local', 'bin', 'claude'),
    path.join(home, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
  ];
  for (const c of candidates) { if (c && fs.existsSync(c)) return c; }
  return 'claude';
}

export class ClaudeRunner {
  private proc: ChildProcess | null = null;
  private stopped = false;

  constructor(private emit: (ev: ClaudeEvent) => void, private mcpScript: string, private systemFile: string) {}

  get running() { return !!this.proc; }

  /** Starts a turn. `sessionId` continues an earlier conversation. */
  run(prompt: string, sessionId: string | null) {
    if (this.proc) { this.emit({ type: 'error', message: 'Claude is still working. Stop it first.' }); return; }
    const mcpConfig = {
      mcpServers: {
        scottmud: {
          // Run the MCP server with ScottMud's own Electron as Node, so it doesn't depend on a Node install.
          command: process.execPath,
          args: [this.mcpScript],
          env: { ELECTRON_RUN_AS_NODE: '1', SCOTTMUD_SOCKET: controlSocketPath() },
        },
      },
    };
    const args = [
      '-p', prompt,
      '--output-format', 'stream-json', '--verbose',
      '--mcp-config', JSON.stringify(mcpConfig), '--strict-mcp-config',
      '--tools', '',                      // no file, shell or web tools
      '--allowedTools', 'mcp__scottmud',  // the ScottMud tools, and nothing else
      '--permission-mode', 'default',
      '--setting-sources', 'project',     // ignore the user's own Claude Code settings, hooks and plugins
      '--append-system-prompt', systemPrompt(this.systemFile),
    ];
    if (sessionId) args.push('--resume', sessionId);

    // A neutral working folder outside the home folder, so no CLAUDE.md files get loaded.
    const cwd = path.join(os.tmpdir(), 'scottmud-claude');
    fs.mkdirSync(cwd, { recursive: true });
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT', 'ELECTRON_RUN_AS_NODE']) delete env[k];
    const home = os.homedir();
    env.PATH = [path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', env.PATH ?? '/usr/bin:/bin'].join(':');

    this.stopped = false;
    let proc: ChildProcess;
    try {
      proc = spawn(findClaude(), args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      this.emit({ type: 'error', message: `Couldn't start Claude Code: ${(e as Error).message}` });
      return;
    }
    this.proc = proc;
    this.emit({ type: 'start' });

    let out = '';
    let err = '';
    let finished = false;
    proc.stdout!.setEncoding('utf8');
    proc.stdout!.on('data', (chunk: string) => {
      out += chunk;
      let nl: number;
      while ((nl = out.indexOf('\n')) >= 0) {
        const line = out.slice(0, nl).trim(); out = out.slice(nl + 1);
        if (!line) continue;
        let msg: Record<string, unknown>;
        try { msg = JSON.parse(line); } catch { continue; }
        if (this.handle(msg)) finished = true;
      }
    });
    proc.stderr!.setEncoding('utf8');
    proc.stderr!.on('data', (chunk: string) => { err = (err + chunk).slice(-2000); });
    proc.on('error', (e: NodeJS.ErrnoException) => {
      this.proc = null;
      finished = true;
      this.emit({ type: 'error', message: e.code === 'ENOENT'
        ? 'Claude Code isn\'t installed (or ScottMud can\'t find it). Install it from claude.com/claude-code and sign in once by running `claude` in Terminal.'
        : `Claude Code failed to start: ${e.message}` });
    });
    proc.on('close', code => {
      if (this.proc !== proc) return;
      this.proc = null;
      if (finished) return;
      if (this.stopped) this.emit({ type: 'done', stopped: true });
      else this.emit({ type: 'error', message: `Claude Code exited unexpectedly (code ${code}).${err.trim() ? ` ${err.trim().split('\n').slice(-3).join(' ')}` : ''}` });
    });
  }

  /** Returns true when the turn is over. */
  private handle(msg: Record<string, unknown>): boolean {
    switch (msg.type) {
      case 'system':
        if (msg.subtype === 'init' && typeof msg.session_id === 'string') this.emit({ type: 'session', sessionId: msg.session_id });
        return false;
      case 'assistant': {
        const content = ((msg.message as { content?: unknown[] })?.content ?? []) as Array<Record<string, unknown>>;
        for (const c of content) {
          if (c.type === 'text' && typeof c.text === 'string' && c.text.trim()) this.emit({ type: 'text', text: c.text });
          else if (c.type === 'tool_use') this.emit({ type: 'tool', name: String(c.name ?? '').replace(/^mcp__scottmud__/, ''), input: c.input as Record<string, unknown> });
        }
        return false;
      }
      case 'result': {
        const isError = !!msg.is_error || (typeof msg.subtype === 'string' && msg.subtype !== 'success');
        this.emit({
          type: 'done',
          sessionId: typeof msg.session_id === 'string' ? msg.session_id : undefined,
          stopped: this.stopped,
          error: isError && !this.stopped ? (typeof msg.result === 'string' && msg.result ? msg.result : `Claude stopped (${msg.subtype}).`) : undefined,
        });
        return true;
      }
      default: return false;
    }
  }

  stop() {
    if (!this.proc) return;
    this.stopped = true;
    this.proc.kill('SIGTERM');
    const p = this.proc;
    setTimeout(() => { if (p.exitCode === null && p.signalCode === null) p.kill('SIGKILL'); }, 3000);
  }
}
