// The Claude tab: ask Claude (run by ScottMud through Claude Code) without leaving the client.
// Claude's messages and a one-line note per tool call appear here; its game commands still show
// in the main output as "[Claude] …", and still go through the Agent's limits and Allow prompts.

import type { ClaudeEvent, ClientApi, PromptJob } from '../shared/types';

export interface ClaudePanelDeps {
  mud: ClientApi;
  /** Gets Claude control ready for a run the player asked for; returns an error message if it can't run. */
  prepare(job: PromptJob): string | null;
  /** Shows the Claude tab. */
  show(): void;
  /** Claude started or finished a run. */
  onBusy?(busy: boolean): void;
  /** A run ended early: an error, or it was stopped. */
  onInterrupted?(): void;
  /** A line that's really a game command ("n", "kill orc"): sends it to the game and returns true. */
  passthrough?(text: string): boolean;
  /** While typing: if what's typed so far is plainly a game command, move it (and you) to the game input. */
  redirect?(text: string): boolean;
  /** A fresh session (Clear): Claude no longer has anything it was sent. */
  cleared?(): void;
  /** Claude's slash commands (shown when you type "/"), and running one. */
  commands?: { name: string; desc: string }[];
  command?(name: string): void;
  /** Any other "/command" (the client's own: /map, /flag, /help…); returns false if there's no such command. */
  clientCommand?(line: string): boolean;
  /** The room the player is in. */
  currentRoomId?(): string | undefined;
  /** A room's name for messages ("Taking you to Lake path…"). */
  roomName?(roomId: string): string | undefined;
  /** While Claude is guiding you through a quest, a chat message goes to it mid-run; returns true if delivered. */
  guideMessage?(text: string): boolean;
  /** A follow-up message started a new guide run: it's the player's own request (they may hand Claude the wheel). */
  guideAsked?(): void;
  /** Exploring: Stop asks Claude to finish the room it's in first (true), or takes that back (false). */
  stopAfterRoom?(on: boolean, ended?: boolean): void;
  /** Claude's control of the client (it can be paused by a stop pattern, your typing, a failed move…): the button beside the input resumes or stops it too. */
  /** The player clicked Stop on a run of this job. */
  onStopped?(job: PromptJob | null): void;
  /** A mode was armed or disarmed (the Claude Control panel shows it). */
  armedChanged?(): void;
  /** A message was sent to Claude from its input: the input goes back to the game. */
  afterSubmit?(): void;
  /** A run of this job ended (finished or stopped). */
  onFinished?(job: PromptJob | null): void;
  control?: {
    state(): { state: 'off' | 'idle' | 'working' | 'paused'; reason: string }; resume(): void; pause(): void; settings(): void;
    /** What Claude (or ScottMud for it) is doing with Scar outside a run, such as "taking Scar to Newports" or "waiting for the ship" (null: nothing). */
    inControl?(): string | null;
    /** Stop all of that: hand Scar back to the player. */
    stopControl?(): void;
  };
}

export interface Choice { id: string; title: string; detail?: string; meta?: string }

/** Jobs that run in a fresh conversation of their own and leave yours as it was. */
const OWN_SESSION = new Set<PromptJob | null>(['connections', 'maintain']);

/** When the player last pressed a key anywhere. */
let lastKeyAt = 0;
document.addEventListener('keydown', () => { lastKeyAt = Date.now(); }, true);

export class ClaudePanel {
  private sessionId: string | null = null;
  private busy = false;
  private log: HTMLElement;
  private input: HTMLInputElement;
  private current: HTMLElement | null = null;   // the turn being written
  /** Claude has written something to the player since this was last reset (guiding: speak before watching). */
  spokeSinceMark = false;
  /** The kind of the run in progress (null when idle). */
  job: PromptJob | null = null;
  /** The kind of the last run: follow-up messages to a quest guide stay guiding. */
  private lastJob: PromptJob | null = null;
  private menu!: HTMLElement;
  private menuIndex = 0;

  constructor(private d: ClaudePanelDeps) {
    const $ = (id: string) => document.getElementById(id)!;
    // Claude writes into its own pane above the game text, so its advice isn't scrolled away by the game's lines
    // (always there; the gap between the two is dragged to share the height)
    this.log = $('claude-log');
    const pane = $('claude-console');
    const h = localStorage.getItem('claudeConsoleH');
    if (h) pane.style.setProperty('--cc-h', h);
    $('cc-size').addEventListener('mousedown', ev => {
      ev.preventDefault();
      const split = $('cc-size'), y0 = ev.clientY, r = pane.getBoundingClientRect();
      // (both keep a few lines: what the two have between them, less the game output's least)
      const most = r.height + $('output-wrap').getBoundingClientRect().height - 120;
      split.classList.add('dragging');
      const move = (e: MouseEvent) => { const px = Math.max(90, Math.min(most, r.height + e.clientY - y0)); pane.style.setProperty('--cc-h', `${Math.round(px)}px`); };
      const up = () => { split.classList.remove('dragging'); document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); localStorage.setItem('claudeConsoleH', pane.style.getPropertyValue('--cc-h')); };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    });
    this.input = $('claude-input') as HTMLInputElement;
    // One button beside the input for everything about Claude: Resume when it's paused, Stop while it
    // works, Clear (a fresh session) when it's idle, and Settings when Claude control is off.
    $('claude-stop').onclick = e => {
      const c = this.d.control?.state();
      if (c?.state === 'paused' && !e.altKey) {
        if (this.busy) { this.d.control!.resume(); return; } // Claude is mid-run: it just carries on
        if (this.interrupted) {
          // the run ended because of the pause: resuming means asking Claude to pick it back up
          this.d.control!.resume();
          this.ask('You were paused, and I\'ve resumed you. Carry on exactly where you left off: don\'t redo what\'s already done.', this.lastJob ?? 'plain', { focus: false });
          return;
        }
      }
      if (this.busy) {
        // exploring: Stop lets Claude finish describing the room it's in; clicking again (Stopping) takes it back
        if (this.job === 'explore' && this.d.stopAfterRoom && c?.state !== 'paused') { this.setStopping(!this.stopping); return; }
        // Stop ends quest guidance for good (a later message is an ordinary one, not more guiding)
        if (this.job === 'guide') { this.lastJob = null; this.note('Quest guidance ended. Start it again from the quest\'s page when you like.'); }
        this.d.onStopped?.(this.job);
        this.stop();
        return;
      }
      if (c?.state === 'working') { this.d.control!.pause(); return; }
      if (this.d.control?.inControl?.()) { this.d.control.stopControl?.(); this.refreshButton(); return; }
      if (c?.state === 'paused') this.d.control!.resume(); // a leftover pause with nothing to resume: clear it along with the session
      if (c?.state === 'off') { this.d.control!.settings(); return; }
      this.reset();
    };
    // "/" shows Claude's commands above the input; arrows/Tab/Enter pick one, Esc closes.
    this.menu = document.createElement('div');
    this.menu.id = 'claude-cmds';
    this.menu.hidden = true;
    $('claude-input-row').append(this.menu);
    this.input.addEventListener('input', () => {
      const v = this.input.value;
      if (!v.startsWith('/') && this.input.selectionStart === v.length && this.d.redirect?.(v)) { this.input.value = ''; this.menu.hidden = true; return; }
      this.renderMenu();
    });
    this.input.addEventListener('blur', () => setTimeout(() => { this.menu.hidden = true; }, 150));
    this.input.addEventListener('keydown', e => {
      if (this.pickKey(e)) { e.preventDefault(); return; }
      const items = this.menuItems();
      if (!this.menu.hidden && items.length) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.menuIndex = (this.menuIndex + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; this.renderMenu(); return; }
        if (e.key === 'Tab' || (e.key === 'Enter' && this.input.value.trim() !== items[this.menuIndex].name)) { e.preventDefault(); this.input.value = items[this.menuIndex].name; this.renderMenu(); if (e.key === 'Enter') this.submit(); return; }
        if (e.key === 'Escape') { e.preventDefault(); this.menu.hidden = true; return; }
      }
      if (this.armed && e.key === 'Escape') { e.preventDefault(); this.disarm(); this.d.afterSubmit?.(); return; }
      if (this.armed && e.key === 'Enter' && !e.isComposing && !this.input.value.trim().startsWith('/')) {
        e.preventDefault();
        const a = this.armed, notes = this.input.value.trim();
        this.disarm();
        const prompt = notes ? `${a.prompt}\n\nWhat the player wants you to know before you start (it comes first where it differs from the above):\n${notes}` : a.prompt;
        if (this.ask(prompt, a.job)) { this.input.value = ''; this.d.afterSubmit?.(); }
        return;
      }
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); this.submit(); }
      // Tab (with no command list open to complete from): back to the game input
      else if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) { e.preventDefault(); (document.getElementById('input') as HTMLInputElement | null)?.focus(); }
    });
    d.mud.onClaudeEvent(ev => this.onEvent(ev));
    this.setBusy(false);
    this.note('Ask Claude anything about the game or your map. Claude stays inside ScottMud\'s limits: it asks before anything risky, and stops when you type in the game.');
  }

  get running() { return this.busy; }

  /**
   * A mode about to start, waiting for the player's notes first (clicking Explore): the input says so; Enter
   * starts it with what's typed added to its instructions (an empty Enter: just start), Esc calls it off.
   */
  private armed: { job: PromptJob; prompt: string; label: string; placeholder: string } | null = null;
  get armedJob() { return this.armed?.job ?? null; }
  arm(job: PromptJob, prompt: string, label: string) {
    if (this.busy) return;
    this.armed = { job, prompt, label, placeholder: this.input.placeholder };
    this.input.placeholder = `Anything Claude should know before ${label}? Enter to start · Esc to cancel`;
    this.input.classList.add('armed');
    this.input.focus();
    this.d.armedChanged?.();
  }
  disarm() {
    if (!this.armed) return;
    this.input.placeholder = this.armed.placeholder;
    this.input.classList.remove('armed');
    this.armed = null;
    this.d.armedChanged?.();
  }

  /** A message for Claude typed somewhere else (the game's input, while logged off): as if typed here. */
  sendFromGame(text: string) { this.input.value = text; this.submit(); }

  /** Start typing a "/" command here (the game prompt hands a "/" over). */
  startSlash() {
    this.input.value = '/';
    this.input.focus();
    this.input.setSelectionRange(1, 1);
    this.menuIndex = 0;
    this.renderMenu();
  }

  private menuItems() {
    const v = this.input.value.trim().toLowerCase();
    if (!v.startsWith('/') || /\s/.test(v)) return [];
    return (this.d.commands ?? []).filter(c => c.name.startsWith(v));
  }

  private renderMenu() {
    const items = this.menuItems();
    this.menu.hidden = !items.length;
    if (!items.length) return;
    this.menuIndex = Math.min(this.menuIndex, items.length - 1);
    this.menu.replaceChildren(...items.map((c, i) => {
      const row = document.createElement('div');
      row.className = `claude-cmd${i === this.menuIndex ? ' active' : ''}`;
      const n = document.createElement('b'); n.textContent = c.name;
      const d = document.createElement('span'); d.textContent = c.desc;
      row.append(n, d);
      row.onmousedown = e => { e.preventDefault(); this.input.value = c.name; this.submit(); };
      return row;
    }));
  }

  private submit() {
    const text = this.input.value.trim();
    if (!text) return;
    this.menu.hidden = true;
    window.setTimeout(() => { if (!this.pick && !this.armed) this.d.afterSubmit?.(); }, 0); // (said to Claude: the input goes back to the game)
    // Claude's own commands
    if (text.startsWith('/')) {
      const cmd = (this.d.commands ?? []).find(c => c.name === text.toLowerCase());
      if (cmd) { this.input.value = ''; this.d.command?.(cmd.name); return; }
      if (this.d.clientCommand?.(text)) { this.input.value = ''; return; }
      this.note(`No command "${text}". Type / to see Claude's commands (${(this.d.commands ?? []).map(c => c.name).join(', ')}); /help lists the client's.`, 'error');
      return;
    }
    // Typed "n" or "kill orc" here by mistake: it goes to the game, and Claude isn't run at all.
    if (this.d.passthrough?.(text)) { this.input.value = ''; this.note(`Sent to the game: ${text}`); return; }
    // Guiding a quest: a message reaches Claude while it watches you play.
    if (this.busy && this.job === 'guide' && this.d.guideMessage?.(text)) {
      this.input.value = '';
      const you = document.createElement('div');
      you.className = 'claude-you';
      you.textContent = text;
      this.sink().append(you);
      this.scroll();
      return;
    }
    // a message after guiding stays guiding, and after exploring stays exploring ("finish Bree")
    // (and a message asking to explore, in the player's own words, runs as exploring: the fights, retreats,
    // sub-maps and write-up checks that go with it, and the Explore toggle lit)
    const asksExplore = /\b(?:explor(?:e|ing|ation)|map out|go describe|describe (?:every|all|the (?:rest|zone|area)))\b/i.test(text) && !/^(?:what|why|how|when|where|who|did|does|is|are|can|could|should|would)\b.*\?\s*$/i.test(text);
    const job = this.lastJob === 'guide' ? 'guide' : this.lastJob === 'explore' || asksExplore ? 'explore' : 'plain';
    if (this.ask(text, job)) { this.input.value = ''; if (job === 'guide') this.d.guideAsked?.(); }
  }

  /** A list to pick from with the keyboard (↑/↓ and Enter, or its number; Esc dismisses). */
  private pick: { items: Choice[]; index: number; el: HTMLElement; onPick: (c: Choice) => void } | null = null;
  /** A list is waiting for the player to pick from (Claude is asking). */
  get picking() { return !!this.pick; }
  /** The list being asked now (for the Claude Control panel's buttons), or null. */
  get question(): { title: string; items: Choice[]; index: number } | null { return this.pick ? { title: this.pick.el.dataset.title ?? '', items: this.pick.items, index: this.pick.index } : null; }
  /** Pick an option of the list asked now (a click in the Claude Control panel), as if by keyboard. */
  choose(i: number) {
    const p = this.pick;
    if (!p || i < 0 || i >= p.items.length) return;
    const c = p.items[i];
    p.index = i;
    this.renderPick();
    this.endPick(`Picked: ${c.title}`);
    p.onPick(c);
  }
  /** Set the list aside without picking. */
  dismissQuestion() { this.endPick('Dismissed.'); }
  /** The question changed (asked, picked, dismissed): the Claude Control panel follows. */
  onQuestion: () => void = () => {};

  /** Show a list in the chat to choose from with the arrow keys (e.g. quests). */
  choices(title: string, items: Choice[], onPick: (c: Choice) => void) {
    this.endPick();
    if (this.input.value === 'yes') this.input.value = ''; // (a pick list answers to Enter on an empty box)
    const el = document.createElement('div');
    el.className = 'claude-pick';
    this.sink().append(el);
    this.pick = { items, index: 0, el, onPick };
    this.renderPick(title);
    if (!(Date.now() - lastKeyAt < 2000 && document.activeElement !== this.input)) this.input.focus(); // (Enter picks the first)
    this.scroll();
  }

  private renderPick(title?: string) {
    const p = this.pick;
    if (!p) return;
    const head = title ?? p.el.dataset.title ?? '';
    p.el.dataset.title = head;
    const rows = p.items.map((c, i) => {
      const row = document.createElement('div');
      row.className = `claude-pick-row${i === p.index ? ' active' : ''}`;
      const t = document.createElement('div');
      t.textContent = `${i === p.index ? '›' : ' '} ${c.title}`;
      row.append(t);
      if (c.meta) { const m = document.createElement('div'); m.className = 'claude-pick-meta'; m.textContent = c.meta; row.append(m); }
      if (c.detail) { const d = document.createElement('div'); d.className = 'claude-pick-detail'; d.textContent = c.detail; row.append(d); }
      return row;
    });
    const h = document.createElement('div'); h.className = 'claude-pick-title'; h.textContent = head;
    const help = document.createElement('div'); help.className = 'claude-pick-help'; help.textContent = '↑/↓ to choose, Enter to pick, Esc to dismiss';
    p.el.replaceChildren(h, ...rows, help);
    this.onQuestion();
  }

  /** Keys for an open pick list; returns true if the key was used. */
  private pickKey(e: KeyboardEvent): boolean {
    const p = this.pick;
    if (!p || this.input.value.trim()) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { p.index = (p.index + (e.key === 'ArrowDown' ? 1 : -1) + p.items.length) % p.items.length; this.renderPick(); return true; }
    if (e.key === 'Escape') { this.endPick('Dismissed.'); return true; }
    const n = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : e.key === 'Enter' ? p.index : -1;
    if (n >= 0 && n < p.items.length) {
      const c = p.items[n];
      p.index = n;
      this.renderPick();
      this.endPick(`Picked: ${c.title}`);
      p.onPick(c);
      return true;
    }
    return false;
  }

  private endPick(note?: string) {
    const p = this.pick;
    if (!p) return;
    this.pick = null;
    p.el.classList.add('done');
    p.el.querySelector('.claude-pick-help')?.remove();
    if (note) { const n = document.createElement('div'); n.className = 'claude-pick-help'; n.textContent = note; p.el.append(n); }
    this.onQuestion();
  }

  /** Starts a turn; returns false if it couldn't start. */
  /** focus: false keeps the current tab (it still switches to Claude if the run can't start, to show why). */
  ask(prompt: string, job: PromptJob = 'plain', opts: { focus?: boolean } = {}): boolean {
    if (opts.focus !== false) this.d.show();
    const fail = (msg: string) => { this.d.show(); this.note(msg, 'error'); return false; };
    this.lastText = '';
    // Claude is only settling connections in the background: that gives way to anything else
    if (this.busy && this.job === 'connections' && job !== 'connections') {
      this.stop();
      const t0 = Date.now();
      const wait = window.setInterval(() => {
        if (this.busy && Date.now() - t0 < 15_000) return;
        window.clearInterval(wait);
        if (this.busy) fail('Claude is still working on the last request. Click Stop first.');
        else this.ask(prompt, job, opts);
      }, 200);
      return true;
    }
    if (this.busy) return fail('Claude is still working on the last request. Click Stop first.');
    const problem = this.d.prepare(job);
    if (problem) return fail(problem);
    const turn = document.createElement('div');
    turn.className = 'claude-turn';
    const you = document.createElement('div');
    you.className = 'claude-you';
    you.textContent = prompt;
    turn.append(you);
    this.log.append(turn);
    this.current = turn;
    this.scroll();
    this.job = job;
    if (job !== 'connections') this.interrupted = false;
    if (!OWN_SESSION.has(job)) this.lastJob = job; // a follow-up carries on what you last asked, not the background job
    this.spokeSinceMark = false;
    this.setBusy(true);
    // the background job and maintenance run in a conversation of their own, so they don't crowd yours
    this.d.mud.claudeRun(prompt, OWN_SESSION.has(job) ? null : this.sessionId);
    return true;
  }

  stop() { if (this.busy) this.d.mud.claudeStop(); }

  private reset() {
    if (this.busy) return;
    this.sessionId = null;
    this.lastJob = null;
    this.interrupted = false;
    this.d.cleared?.();
    this.note('New session. Claude won\'t remember the earlier conversation, but everything saved on the map is still there.');
    this.input.focus();
  }

  private onEvent(ev: ClaudeEvent) {
    switch (ev.type) {
      case 'start': break;
      case 'session': if (!OWN_SESSION.has(this.job!)) this.sessionId = ev.sessionId; break;
      case 'text': this.add('claude-text', ev.text); if (ev.text.trim()) { this.spokeSinceMark = true; this.lastText = ev.text; } break;
      case 'tool': this.toolNote(ev.name, ev.input); break;
      case 'done':
        if (ev.sessionId && !OWN_SESSION.has(this.job!)) this.sessionId = ev.sessionId;
        if (ev.error) this.add('claude-error', ev.error);
        else if (ev.stopped) this.add('claude-note', 'Stopped.');
        if (ev.error || ev.stopped) this.d.onInterrupted?.();
        const asked = !ev.error && !ev.stopped && /\?\s*$/.test(this.lastText.trim());
        this.finish();
        // Claude ended on a question ("Do a shop run now?"): the answer box is ready, "yes" in it, so Enter says yes
        if (asked) this.answerReady();
        break;
      case 'error':
        this.add('claude-error', ev.message);
        this.d.onInterrupted?.();
        this.finish();
        break;
    }
  }

  /** A guide step from Claude, shown as its words (prominently). */
  say(text: string) {
    this.lookingNote = null;
    this.add('claude-text claude-step', text);
    this.spokeSinceMark = true;
  }

  /** A quest guide's entry, word for word and with its own line breaks. */
  postGuide(title: string, text: string) {
    const el = document.createElement('div');
    el.className = 'claude-guide';
    const head = document.createElement('div'); head.className = 'claude-guide-title'; head.textContent = title;
    const pre = document.createElement('pre'); pre.textContent = text;
    el.append(head, pre);
    this.lookingNote = null;
    this.sink().append(el);
    this.spokeSinceMark = true;
    this.scroll();
  }

  /** The last line written was a guide-mode "Looking for clues…" (so a run of look-ups shows it once). */
  private lookingNote: HTMLElement | null = null;

  /**
   * One line per tool call, except while guiding a quest: then look-ups collapse into a single
   * "Looking for clues…", watching the player shows nothing (the pulsing Stop says Claude is following
   * along), and only walking is mentioned.
   */
  private toolNote(name: string, input: Record<string, unknown> = {}) {
    if (this.job !== 'guide') { this.lookingNote = null; this.add('claude-tool', describeTool(name, input)); return; }
    if (name === 'wait_for_player') return;
    if (name === 'guide_step') {
      this.lookingNote = null;
      const to = String(input.go_to_room_id ?? '');
      if (to && to !== this.d.currentRoomId?.()) this.add('claude-tool', `🚶 Taking you to ${this.d.roomName?.(to) ?? 'the next place'}…`);
      return;
    }
    if (name === 'walk_to') { this.lookingNote = null; this.add('claude-tool', `🚶 Taking you to ${this.d.roomName?.(String(input.room_id ?? '')) ?? 'the next place'}…`); return; }
    if (name === 'take_wheel') { this.lookingNote = null; this.add('claude-tool', `🚗 Claude has the wheel: ${String(input.task ?? '')}. Type a game command to take it back.`); return; }
    if (name === 'send_command') { this.lookingNote = null; this.add('claude-tool', describeTool(name, input)); return; }
    // everything else is Claude looking things up or making notes
    if (this.lookingNote && this.lookingNote === this.sink().lastElementChild) return;
    this.add('claude-tool', '· Looking for clues…');
    this.lookingNote = this.sink().lastElementChild as HTMLElement;
  }

  /** When Claude last finished a run (for starting background work only after a quiet spell). */
  idleSince = Date.now();
  /** The last run ended because Claude was paused (so Resume has something to pick up). */
  private interrupted = false;
  /** Claude's last words in this run. */
  private lastText = '';
  /** Ready for the player's answer: the Claude input focused with "yes" selected (Enter sends it, typing replaces it). Not while they're typing a game command. */
  private answerReady() {
    if (Date.now() - lastKeyAt < 2000 && document.activeElement !== this.input) return; // (typing elsewhere just now: not taken from them)
    if (this.input.value.trim()) { this.input.focus(); return; }
    this.input.value = 'yes';
    this.input.focus();
    this.input.select();
  }
  private finish() { const job = this.job; this.current = null; this.setBusy(false); this.job = null; this.idleSince = Date.now(); try { this.d.onFinished?.(job); } catch (e) { console.warn(e); } }

  private add(cls: string, text: string) {
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    this.sink().append(el);
    this.scroll();
  }

  /** ✕ was clicked: ScottMud's routine lines don't open the pane again (Claude's words and warnings do). */
  private statusLines: HTMLElement[] = [];
  /** ScottMud's own word on what it's doing (app.ts tell). Only the last few hundred are kept: they come all session. */
  status(text: string) {
    const warn = text.startsWith('⚠');
    const el = document.createElement('div');
    el.className = `${warn ? 'claude-error' : 'claude-note'} scottmud-status`;
    el.textContent = text;
    this.log.append(el);
    this.statusLines.push(el);
    if (this.statusLines.length > 400) this.statusLines.shift()!.remove();
    this.scroll();
  }

  note(text: string, kind: 'note' | 'error' = 'note') {
    const el = document.createElement('div');
    el.className = kind === 'error' ? 'claude-error' : 'claude-note';
    el.textContent = text;
    this.log.append(el);
    this.scroll();
  }

  /** A question with two buttons in the chat (Claude's offers, e.g. adding a shortcut). Resolves false on "no" or after 2 minutes. */
  offer(text: string, yes: string, no: string): Promise<boolean> {
    return new Promise(resolve => {
      const box = document.createElement('div');
      box.className = 'claude-offer';
      const q = document.createElement('div');
      q.textContent = text;
      const y = document.createElement('button'), n = document.createElement('button');
      y.textContent = yes; n.textContent = no;
      const btns = document.createElement('div');
      btns.className = 'claude-offer-buttons';
      btns.append(y, n);
      box.append(q, btns);
      this.sink().append(box);
      this.scroll();
      let timer = 0;
      const done = (ok: boolean, why: string) => { window.clearTimeout(timer); btns.replaceChildren(Object.assign(document.createElement('span'), { className: 'muted', textContent: why })); resolve(ok); };
      y.onclick = () => done(true, 'Added.');
      n.onclick = () => done(false, 'Not added.');
      timer = window.setTimeout(() => done(false, 'No answer, so not added.'), 120_000);
    });
  }

  /**
   * Where Claude's next words go: its current turn while that's still the last thing in the output; once
   * game lines have come after it, a new block at the end (so the window reads in order).
   */
  private sink(): HTMLElement {
    if (this.current && this.current === this.log.lastElementChild) return this.current;
    if (!this.current) return this.log;
    const more = document.createElement('div');
    more.className = 'claude-turn claude-more';
    this.log.append(more);
    this.current = more;
    return more;
  }
  /** Something of ScottMud's own put in the Claude window (a folded check: "Checking Qarraba"): kept at the bottom if
   *  the reader is there; the pane isn't opened for it. */
  adopt(el: HTMLElement) {
    const near = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 80;
    this.log.append(el);
    if (near) this.log.scrollTop = this.log.scrollHeight;
  }
  /** Kept at the bottom after something it holds grew (a fold opened or given a line), if the reader was there. */
  keepDown() { const near = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 160; if (near) this.log.scrollTop = this.log.scrollHeight; }
  private scroll() {
    // (it follows the bottom unless the reader has scrolled up in it)
    const near = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 80;
    if (near || this.log.lastElementChild?.classList.contains('claude-turn')) this.log.scrollTop = this.log.scrollHeight;
  }

  /** Exploring and asked to stop after the current room. */
  private stopping = false;
  private setStopping(on: boolean) {
    this.stopping = on;
    this.d.stopAfterRoom?.(on);
    this.refreshButton();
    this.note(on ? 'Stopping after this room: Claude finishes describing the room it\'s in first. (Click Stopping to carry on exploring.)' : 'Carrying on exploring.');
  }

  private setBusy(busy: boolean) {
    // a run that ends while Claude is paused was cut short by the pause: Resume can pick it up again
    if (!busy && this.busy) this.interrupted = this.job !== 'connections' && this.d.control?.state().state === 'paused';
    if (!busy) { if (this.stopping) document.getElementById('claude-stop')?.classList.remove('stopping'); this.stopping = false; this.d.stopAfterRoom?.(false, true); } // the run ended: nothing carries over
    this.busy = busy;
    this.refreshButton();
    this.d.onBusy?.(busy);
  }

  /** The button beside the input, for what Claude is doing now (also called when Claude control changes state). */
  refreshButton() {
    const b = document.getElementById('claude-stop') as HTMLButtonElement | null;
    if (!b) return;
    const c = this.d.control?.state() ?? { state: 'idle' as const, reason: '' };
    let text: string, title: string, cls = '';
    if (c.state === 'paused' && (this.busy || this.interrupted)) {
      text = 'Resume'; cls = 'paused';
      title = `Paused: ${c.reason}\nClick to let Claude carry on. ⌥-click to stop it instead.`;
    } else if (this.busy && this.stopping) {
      text = 'Stopping'; cls = 'working stopping';
      title = 'Claude is finishing the room it\'s in, then stops. Click to keep exploring instead.';
    } else if (this.busy) {
      text = 'Stop'; cls = 'working'; // pulses red while Claude works
      title = this.job === 'explore' && this.d.stopAfterRoom ? 'Stop: Claude finishes describing the room it\'s in, then stops' : 'Stop Claude now';
    } else if (c.state === 'working') {
      text = 'Stop'; cls = 'working';
      title = `${c.reason}\nClick to stop Claude.`;
    } else if (this.d.control?.inControl?.()) {
      text = 'Stop'; cls = 'working';
      title = `Claude has Scar: ${this.d.control.inControl()}.\nClick to stop and take him back.`;
    } else if (c.state === 'off') {
      text = 'Claude off'; cls = 'off';
      title = 'Claude control is off. Click to open Settings.';
    } else {
      text = 'Clear';
      title = 'Clear: end this session and start a fresh one (Claude forgets the conversation; the map keeps everything)';
    }
    b.textContent = text;
    b.title = title;
    b.className = cls;
  }
}

/** One short line per tool call, so the player can follow along. */
export function describeTool(name: string, input: Record<string, unknown> = {}): string {
  const s = (k: string) => (typeof input[k] === 'string' ? input[k] as string : '');
  switch (name) {
    case 'send_command': return `› ${s('command')}`;
    case 'record_finding': return `✎ Noted on the map: ${s('item')}`;
    case 'save_book': return `📖 Filed "${s('title') || s('book_id')}"${s('domain') ? ` under ${s('domain')}${s('subject') ? ` › ${s('subject')}` : ''}` : ''}${input.append === true ? ' (more pages)' : ''}`;
    case 'list_books': return s('query') ? `· Searching the library for "${s('query')}"` : '· Checking the library';
    case 'get_book': return `· Reading ${s('book_id')} from the library`;
    case 'set_room_commands': return `· Room commands saved: ${(Array.isArray(input?.commands) ? input.commands as { command?: unknown }[] : []).map(c => String(c?.command ?? '')).join(', ')}`;
    case 'set_listing_command': return `· Listing command saved: ${s('command')}`;
    case 'flag_room': return input.clear === true ? '· Removed the room\'s interest flag' : `◆ Flagged as interesting: ${s('reason')}`;
    case 'offer_quests': return `◆ Picked ${Array.isArray(input.quests) ? input.quests.length : ''} quests for you to choose from`;
    case 'wait_for_player': return '· Watching what you do…';
    case 'find_connections': return `· Checking connections for ${s('ref') || s('quest_id') || s('room_id') || s('book_id')}`;
    case 'link': return `⇄ Linked ${s('from')} → ${s('to')} (${s('kind')})`;
    case 'update_link': return `· ${s('status') === 'dismissed' ? 'Dismissed' : 'Confirmed'} connection ${s('link_id')}`;
    case 'add_question': return `? Open question: ${s('question')}`;
    case 'answer_question': return `✓ Answered ${s('question_id')}`;
    case 'offer_chat_shortcut': return `· Offering a chat shortcut: ${s('pattern')}`;
    case 'walk_to': return `🚶 Walking to ${s('room_id')}`;
    case 'probe_exits': return '· Testing unlisted directions for hidden exits (walking back from any that work)';
    case 'set_room_short': return `✎ Short description: ${s('short')}`;
    case 'set_room_summary': return '✓ Saved the room write-up';
    case 'get_room': return '· Reading the room from the map';
    case 'search_map': return `· Searching the map for "${s('query')}"`;
    case 'get_transcript': return '· Reading recorded game text';
    case 'nearest_unexplored': return '· Looking for rooms not yet described';
    case 'list_quests': return '· Checking the quest list';
    case 'find_guides': return s('query') ? `· Searching the quest guides for "${s('query')}"` : '· Checking the quest guides';
    case 'get_guide': return `· Reading the guide ${s('guide_id')}`;
    case 'post_guide': return '· Posting the guide';
    case 'get_quest': return `· Reading quest ${s('quest_id')}`;
    case 'save_quest': return `⚑ Quest ${s('quest_id') || `${s('zone')} #${s('number') || s('name')}`.trim()}${s('status') ? ` (${s('status')})` : ''}${s('hint') ? ' + hint' : ''}`;
    case 'add_quest_lead': return `⚑ Lead for ${s('quest_id')}: ${s('text').slice(0, 80)}`;
    case 'remove_quest_lead': return `· Removed a lead from ${s('quest_id')}`;
    case 'save_quest_source': return `⚑ Saved the ${s('zone')} quest orb (${s('orb')})`;
    case 'get_output': return '· Reading recent game output';
    case 'status': return '· Checking ScottMud status';
    default: return `· ${name}`;
  }
}
