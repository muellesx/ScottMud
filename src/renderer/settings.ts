// Settings dialog: General, Aliases, Triggers, Status bars, Mapper and raw JSON.

import type { ClientApi, Alias, Settings, Trigger, VitalRegex } from '../shared/types';
import { DEFAULT_SETTINGS, DEFAULT_PICTURES, DEFAULT_CHAT_PASSTHROUGH } from '../shared/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
declare global { interface Window { mud: ClientApi } }
const uid = () => Math.random().toString(36).slice(2, 9);

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else (el as unknown as Record<string, unknown>)[k] = v;
  }
  el.append(...kids);
  return el;
}

function validRegex(s: string): boolean { try { new RegExp(s); return true; } catch { return false; } }

export class SettingsDialog {
  private draft!: Settings;
  private tab = 'general';
  private dlg = $<HTMLDialogElement>('settings');
  private body = $('settings-body');
  private err = $('settings-error');

  constructor(private onSave: (s: Settings) => void) {
    $('settings-tabs').addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b?.dataset.stab) return;
      if (!this.commitJson()) return;
      this.tab = b.dataset.stab;
      this.render();
    });
    $('settings-cancel').addEventListener('click', () => this.dlg.close());
    $('settings-save').addEventListener('click', () => {
      if (!this.commitJson()) return;
      const bad = this.validate();
      if (bad) { this.err.textContent = bad; return; }
      this.onSave(this.draft);
      this.dlg.close();
    });
  }

  open(s: Settings, tab = 'general') {
    this.draft = structuredClone(s);
    this.tab = tab;
    this.err.textContent = '';
    this.render();
    this.dlg.showModal();
  }

  private validate(): string | null {
    for (const a of this.draft.aliases) if (a.isRegex && !validRegex(a.pattern)) return `Alias regex is invalid: ${a.pattern}`;
    for (const t of this.draft.triggers) if (t.isRegex && !validRegex(t.pattern)) return `Trigger regex is invalid: ${t.pattern}`;
    for (const v of this.draft.vitals) if (!validRegex(v.regex)) return `Status bar regex is invalid: ${v.regex}`;
    const m = this.draft.mapper;
    for (const r of [...m.exitsRegex, ...m.failRegex, m.exitsStart, m.promptRegex]) if (!validRegex(r)) return `Mapper regex is invalid: ${r}`;
    for (const r of this.draft.agent.stopRegex) if (!validRegex(r)) return `Claude stop pattern is invalid: ${r}`;
    return null;
  }

  private commitJson(): boolean {
    if (this.tab !== 'json') return true;
    const ta = this.body.querySelector('textarea') as HTMLTextAreaElement | null;
    if (!ta) return true;
    try { this.draft = { ...DEFAULT_SETTINGS, ...JSON.parse(ta.value) }; this.err.textContent = ''; return true; }
    catch (e) { this.err.textContent = `JSON error: ${(e as Error).message}`; return false; }
  }

  private render() {
    document.querySelectorAll('#settings-tabs button').forEach(b => b.classList.toggle('active', (b as HTMLElement).dataset.stab === this.tab));
    this.body.replaceChildren(({
      general: () => this.general(),
      aliases: () => this.aliases(),
      triggers: () => this.triggers(),
      vitals: () => this.vitals(),
      mapper: () => this.mapper(),
      claude: () => this.claude(),
      pictures: () => this.pictures(),
      json: () => h('textarea', { class: 'json', value: JSON.stringify(this.draft, null, 2), spellcheck: false }),
    } as Record<string, () => HTMLElement>)[this.tab]());
  }

  private field(label: string, input: HTMLElement, hint?: string): Node[] {
    const out: Node[] = [h('label', {}, label), input];
    if (hint) out.push(h('div', { class: 'hint' }, hint));
    return out;
  }

  private general(): HTMLElement {
    const d = this.draft;
    const text = (k: 'host' | 'commandSeparator') => h('input', { type: 'text', value: d[k], oninput: (e: Event) => { d[k] = (e.target as HTMLInputElement).value; } });
    const num = (k: 'port' | 'scrollbackLines' | 'fontSize') => h('input', { type: 'number', value: String(d[k]), oninput: (e: Event) => { d[k] = Number((e.target as HTMLInputElement).value); } });
    const chk = (k: 'echoCommands' | 'keepInput' | 'rawCapture') => h('input', { type: 'checkbox', checked: d[k], onchange: (e: Event) => { d[k] = (e.target as HTMLInputElement).checked; } });
    const enc = h('select', { onchange: (e: Event) => { d.encoding = (e.target as HTMLSelectElement).value as Settings['encoding']; } },
      h('option', { value: 'utf-8', selected: d.encoding === 'utf-8' }, 'UTF-8'),
      h('option', { value: 'latin1', selected: d.encoding === 'latin1' }, 'Latin-1'));
    return h('div', { class: 'form-grid' },
      ...this.field('Host', text('host')),
      ...this.field('Port', num('port'), 'Genesis: mud.genesismud.org port 3011'),
      ...this.field('Text encoding', enc, 'Applies on next connect.'),
      ...this.field('Font size (px)', num('fontSize')),
      ...this.field('Scrollback lines', num('scrollbackLines')),
      ...this.field('Command separator', text('commandSeparator'), 'Type it twice to send it literally.'),
      ...this.field('Echo my commands', chk('echoCommands')),
      ...this.field('Keep command in input', chk('keepInput'), 'Leaves the last command selected so Enter repeats it.'),
      ...this.field('Raw protocol capture', chk('rawCapture'), 'Saves raw bytes (.raw) next to each session log — handy for debugging the protocol.'),
    );
  }

  private table<T extends { [k: string]: unknown }>(rows: T[], cols: { key: keyof T; label: string; kind: 'text' | 'check' | 'color'; width?: string }[], make: () => T, help: string): HTMLElement {
    const wrap = h('div', {});
    const draw = () => {
      const tbody = h('tbody', {});
      rows.forEach((row, i) => {
        const tr = h('tr', {});
        for (const c of cols) {
          let inp: HTMLInputElement;
          if (c.kind === 'check') inp = h('input', { type: 'checkbox', checked: !!row[c.key], onchange: (e: Event) => { (row as Record<string, unknown>)[c.key as string] = (e.target as HTMLInputElement).checked; } });
          else if (c.kind === 'color') {
            const clear = !row[c.key];
            inp = h('input', { type: 'color', value: (row[c.key] as string) || '#ffd75f', title: clear ? 'No colour (click to set)' : String(row[c.key]), oninput: (e: Event) => { (row as Record<string, unknown>)[c.key as string] = (e.target as HTMLInputElement).value; } });
            if (clear) inp.style.opacity = '0.35';
          } else inp = h('input', { type: 'text', value: String(row[c.key] ?? ''), spellcheck: false, oninput: (e: Event) => { (row as Record<string, unknown>)[c.key as string] = (e.target as HTMLInputElement).value; } });
          tr.append(h('td', c.width ? { style: `width:${c.width}` } as Record<string, unknown> : {}, inp));
        }
        tr.append(h('td', { style: 'width:30px' } as Record<string, unknown>, h('button', { type: 'button', title: 'Remove', onclick: () => { rows.splice(i, 1); draw(); } }, '✕')));
        tbody.append(tr);
      });
      const table = h('table', { class: 'edit' }, h('thead', {}, h('tr', {}, ...cols.map(c => h('th', {}, c.label)), h('th', {}))), tbody);
      const helpEl = h('p', { class: 'help' }); helpEl.innerHTML = help; // static, trusted text
      wrap.replaceChildren(helpEl, table, h('p', {}, h('button', { type: 'button', onclick: () => { rows.push(make()); draw(); } }, '+ Add')));
    };
    draw();
    return wrap;
  }

  private aliases(): HTMLElement {
    return this.table<Alias & { [k: string]: unknown }>(this.draft.aliases as (Alias & { [k: string]: unknown })[], [
      { key: 'enabled', label: 'On', kind: 'check', width: '34px' },
      { key: 'pattern', label: 'Alias', kind: 'text', width: '22%' },
      { key: 'isRegex', label: 'Regex', kind: 'check', width: '46px' },
      { key: 'expansion', label: 'Expands to', kind: 'text' },
    ], () => ({ id: uid(), pattern: '', isRegex: false, expansion: '', enabled: true }),
    'A plain alias matches the first word: <code>ka goblin</code> with alias <code>ka</code> → <code>kill $*</code> sends <code>kill goblin</code>. ' +
    '<code>$1</code>…<code>$9</code> are words (or regex groups), <code>$*</code> is everything after the alias. Separate multiple commands with <code>;</code>.');
  }

  private triggers(): HTMLElement {
    return this.table<Trigger & { [k: string]: unknown }>(this.draft.triggers as (Trigger & { [k: string]: unknown })[], [
      { key: 'enabled', label: 'On', kind: 'check', width: '34px' },
      { key: 'pattern', label: 'Pattern', kind: 'text', width: '30%' },
      { key: 'isRegex', label: 'Regex', kind: 'check', width: '46px' },
      { key: 'commands', label: 'Send', kind: 'text' },
      { key: 'highlight', label: 'Colour', kind: 'color', width: '46px' },
      { key: 'gag', label: 'Gag', kind: 'check', width: '40px' },
    ], () => ({ id: uid(), pattern: '', isRegex: false, commands: '', highlight: '', gag: false, enabled: true }),
    'Triggers test each line of game text (colour codes removed). Plain patterns are case-sensitive substrings. ' +
    'In <b>Send</b>, <code>$0</code> is the match and <code>$1</code>… are regex groups. <b>Gag</b> hides the line. Example: <code>^(\\w+) arrives\\.$</code> → <code>bow $1</code>.');
  }

  private vitals(): HTMLElement {
    return this.table<VitalRegex & { [k: string]: unknown }>(this.draft.vitals as (VitalRegex & { [k: string]: unknown })[], [
      { key: 'name', label: 'Name', kind: 'text', width: '18%' },
      { key: 'regex', label: 'Regex (group 1 = current, group 2 = max)', kind: 'text' },
      { key: 'color', label: 'Colour', kind: 'color', width: '46px' },
    ], () => ({ name: 'HP', regex: 'HP:(\\d+)/(\\d+)', color: '#d9534f' }),
    'Bars appear automatically if the server sends GMCP <code>Char.Vitals</code>. Otherwise add a regex here that matches your prompt or a status line. ' +
    'A text-only group 1 (e.g. Genesis health words) shows as a label.');
  }

  private claude(): HTMLElement {
    this.draft.agent = { ...DEFAULT_SETTINGS.agent, ...(this.draft.agent ?? {}) };
    const a = this.draft.agent;
    a.alwaysAllow = a.alwaysAllow ?? [];
    const words = (key: 'allowVerbs' | 'denyVerbs' | 'alwaysAllow') => h('textarea', { class: 'list-edit', value: (a[key] ?? []).join(' '), spellcheck: false,
      oninput: (e: Event) => { a[key] = (e.target as HTMLTextAreaElement).value.split(/[\s,]+/).map(s => s.trim().toLowerCase()).filter(Boolean); } });
    const num = (key: 'presenceMinutes' | 'typingWpm') => h('input', { type: 'number', value: String(a[key] ?? DEFAULT_SETTINGS.agent[key] ?? 0), oninput: (e: Event) => { a[key] = Math.max(0, Number((e.target as HTMLInputElement).value) || 0); } });
    const stops = h('textarea', { class: 'list-edit', value: a.stopRegex.join('\n'), spellcheck: false,
      oninput: (e: Event) => { a.stopRegex = (e.target as HTMLTextAreaElement).value.split('\n').map(s => s.trim()).filter(Boolean); } });
    const help = h('p', { class: 'help' });
    help.innerHTML = 'Claude can control ScottMud through the <b>ScottMud MCP server</b> (see the README to add it to the Claude app). ' +
      'These limits are enforced by ScottMud, not by Claude. Commands whose first word is in neither list need you to click <b>Allow</b>. ' +
      'Claude stops at once when you type anything, when a stop pattern matches, or when you click the Claude button in the toolbar.';
    return h('div', {}, help, h('div', { class: 'form-grid' },
      ...this.field('Allow Claude to control', h('input', { type: 'checkbox', checked: a.enabled, onchange: (e: Event) => { a.enabled = (e.target as HTMLInputElement).checked; } })),
      ...this.field('Sent without asking', words('allowVerbs'), 'First words of commands, separated by spaces. Emotes (smell, listen, touch, feel…) always ask, because other players can see them.'),
      ...this.field('Always allowed by you', words('alwaysAllow'), 'Verbs you clicked "Always allow" for, including emotes and talking to NPCs. Remove a word to be asked again. The refused list still wins.'),
      ...this.field('Always refused', words('denyVerbs'), 'Fighting, giving things away, talking to other players (tell, whisper, shout, emotes), following/fleeing and account commands.'),
      ...this.field('Stop when the game says', stops, 'One regex per line, case-insensitive.'),
      ...this.field('Sent to the game from the Claude chat', h('textarea', { class: 'list-edit', value: (a.chatPassthrough ?? DEFAULT_CHAT_PASSTHROUGH).join('\n'), spellcheck: false,
        oninput: (e: Event) => { a.chatPassthrough = (e.target as HTMLTextAreaElement).value.split('\n').map(x => x.trim()).filter(Boolean); } }),
        'One command per line; * stands for anything (e.g. "kill *"). Typing one of these in the Claude chat sends it straight to the game, without running Claude.'),
      ...this.field('Test for hidden exits', h('input', { type: 'checkbox', checked: a.probeExits !== false, onchange: (e: Event) => { a.probeExits = (e.target as HTMLInputElement).checked; } }),
        'At the end of "describe this room", Claude tries each compass direction the room doesn\'t list. If one works, it walks straight back; you\'re only told if it can\'t. Turn off in dangerous areas.'),
      ...this.field('Claude\'s typing speed (words per minute)', num('typingWpm'), 'Each of Claude\'s commands takes as long to go out as typing it would at this speed (40 is an average typist; 0 = at once). Ship commands always go at once.'),
      ...this.field('Stop if idle for (minutes)', num('presenceMinutes'), 'No keyboard or mouse activity in ScottMud for this long pauses Claude (0 = never).'),
    ), h('p', {}, h('button', { type: 'button', onclick: () => { this.draft.agent = structuredClone(DEFAULT_SETTINGS.agent); this.render(); } }, 'Reset Claude limits to defaults')));
  }

  private pictures(): HTMLElement {
    const p = this.draft.pictures = { ...DEFAULT_PICTURES, ...(this.draft.pictures ?? {}) };
    const mud = window.mud;
    const keyState = h('span', { class: 'muted' }, 'checking…');
    const keyInput = h('input', { type: 'password', placeholder: 'Paste a Gemini API key', autocomplete: 'off', spellcheck: false });
    const refresh = () => mud.geminiHasKey().then(has => { keyState.textContent = has ? 'A key is saved (encrypted in your keychain).' : 'No key saved yet.'; removeBtn.hidden = !has; });
    const saveBtn = h('button', { type: 'button', onclick: async () => {
      const k = keyInput.value.trim();
      if (!k) { keyState.textContent = 'Paste the key first.'; return; }
      try { await mud.geminiSetKey(k); keyInput.value = ''; refresh(); } catch (e) { keyState.textContent = String(e instanceof Error ? e.message : e); }
    } }, 'Save key');
    const removeBtn = h('button', { type: 'button', hidden: true, onclick: async () => { await mud.geminiSetKey(null); refresh(); } }, 'Remove key');
    refresh();
    const help = h('p', { class: 'help' });
    help.innerHTML = 'The <b>Picture</b> button under a room\'s description asks Google Gemini to paint the room from its text. ' +
      'You need a Gemini API key from <b>aistudio.google.com/apikey</b>. Image generation is a paid feature, billed by Google to that key. ' +
      'Only the room\'s own text is sent to Google (its title, description and the things found in it): never your character, notes, NPC conversations, quests or anything else. Each picture is saved in ScottMud\'s data folder.';
    return h('div', {}, help, h('div', { class: 'form-grid' },
      ...this.field('API key', h('div', { class: 'row' }, keyInput, saveBtn, removeBtn), 'Saved at once, separately from the other settings, and never shown again.'),
      ...this.field('', keyState),
      ...this.field('Model', h('input', { type: 'text', value: p.model, placeholder: 'automatic', spellcheck: false, oninput: (e: Event) => { p.model = (e.target as HTMLInputElement).value.trim(); } }),
        'Leave empty to use the best image model your key offers. Or type a Gemini model id.'),
      ...this.field('Paint when described', h('input', { type: 'checkbox', checked: p.onDescribe === true, onchange: (e: Event) => { p.onDescribe = (e.target as HTMLInputElement).checked; } }),
        'Off (recommended): nothing is painted unless you ask (/room repaint, /area repaint missing, /area repaint all). On: Gemini paints a room as soon as Claude finishes describing it (this spends money). Rooms that already have a picture keep it (use New picture to repaint).'),
      ...this.field('Art style', h('textarea', { rows: 5, value: p.style, oninput: (e: Event) => { p.style = (e.target as HTMLTextAreaElement).value; } }),
        'Put in front of every room\'s description. Change it to restyle new pictures: watercolour, pixel art, ink sketch…'),
    ), h('p', {}, h('button', { type: 'button', onclick: () => { this.draft.pictures = structuredClone(DEFAULT_PICTURES); this.render(); } }, 'Reset style and model')));
  }

  private mapper(): HTMLElement {
    const m = this.draft.mapper;
    const list = (key: 'exitsRegex' | 'failRegex') => h('textarea', { class: 'list-edit', value: m[key].join('\n'), spellcheck: false, oninput: (e: Event) => { m[key] = (e.target as HTMLTextAreaElement).value.split('\n').map(s => s.trim()).filter(Boolean); } });
    const one = (key: 'exitsStart' | 'promptRegex') => h('input', { type: 'text', value: m[key], spellcheck: false, style: 'width:100%;font-family:var(--font-mono);font-size:12px', oninput: (e: Event) => { m[key] = (e.target as HTMLInputElement).value; } } as Record<string, unknown>);
    const help = h('p', { class: 'help' });
    help.innerHTML = 'If Genesis sends GMCP <code>Room.Info</code>, the mapper uses it. Otherwise it reads text: the first line after the prompt is the room name, then the description, ending with the exits line. A move counts only if a room appears in the game\'s reply to it; otherwise the exit is marked as refused. Adjust these patterns if rooms are not detected (check the session log to see the exact text).';
    return h('div', {}, help, h('div', { class: 'form-grid' },
      ...this.field('Exit line regexes', list('exitsRegex'), 'One per line. Group 1 = comma/"and" separated exit list.'),
      ...this.field('Exit line start', one('exitsStart'), 'Detects an exits line that wraps onto the next line.'),
      ...this.field('Failed move regexes', list('failRegex'), 'Optional. A move only counts when a new room appears before the next prompt, so any refusal message works without listing it here. These are only needed if the game sends no prompt.'),
      ...this.field('Prompt regex', one('promptRegex'), 'Prompt text stripped from the start of lines.'),
    ), h('p', {}, h('button', { type: 'button', onclick: () => { this.draft.mapper = structuredClone(DEFAULT_SETTINGS.mapper); this.render(); } }, 'Reset mapper patterns to defaults')));
  }
}
