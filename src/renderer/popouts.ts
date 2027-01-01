// Quests, Library, Players and Connections each open in a window of their own (a real OS window you
// can move to another screen and size past the main one). The window is opened blank by this
// renderer and the overlay's content is moved into it, so its views keep running here, with their
// listeners; when the window closes, the content comes back to its (hidden) place in the main window.
// The main process remembers each window's size and place.

export type PopName = 'quests' | 'library' | 'players' | 'connections' | 'npcs' | 'equipment' | 'numbers' | 'guilds';

const TITLES: Record<PopName, string> = { quests: 'Quests', library: 'Codex · Books', players: 'Codex · Players', connections: 'Connections', npcs: 'Codex · NPCs', equipment: 'Codex · Objects', numbers: 'Codex · Numbers', guilds: 'Codex · Guilds' };

interface Pop { win: Window; kids: Element[]; home: HTMLElement }

const pops = new Map<PopName, Pop>();

/** The documents of the open windows (to find their elements by id). */
export function popDocs(): Document[] {
  reap();
  return [...pops.values()].filter(p => !p.win.closed).map(p => p.win.document);
}

/** getElementById across the main window and the open ones. */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const here = document.getElementById(id);
  if (here) return here as T;
  for (const d of popDocs()) { const e = d.getElementById(id); if (e) return e as T; }
  return null as unknown as T;
}

/** querySelector across the main window and the open ones. */
export function query<T extends Element = Element>(sel: string): T | null {
  const here = document.querySelector<T>(sel);
  if (here) return here;
  for (const d of popDocs()) { const e = d.querySelector<T>(sel); if (e) return e; }
  return null;
}

export function isOpen(name: PopName): boolean {
  reap();
  const p = pops.get(name);
  return !!p && !p.win.closed;
}

/** All the CSS of the main window: as text where it can be read, else links to the same files. */
function css(d: Document): string {
  let out = '';
  for (const sheet of Array.from(document.styleSheets)) {
    try { for (const r of Array.from(sheet.cssRules)) out += r.cssText + '\n'; }
    catch { if (sheet.href) { const l = d.createElement('link'); l.rel = 'stylesheet'; l.href = sheet.href; d.head.append(l); } }
  }
  return out;
}

/** A window closed without its content coming home (it went before it could say so): bring it back. */
function reap() {
  for (const [name, p] of pops) if (p.win.closed) { pops.delete(name); p.home.append(...p.kids); }
}

/** Open (or bring forward) one of the windows. What's in the overlay `<dialog id=homeId>` moves into it. */
export function openPop(name: PopName, homeId: string): Window | null {
  reap();
  const have = pops.get(name);
  if (have && !have.win.closed) { have.win.focus(); return have.win; }
  const home = document.getElementById(homeId);
  if (!home) return null;
  const win = window.open('', `pop-${name}`);
  if (!win) return null;
  const d = win.document;
  d.title = `${TITLES[name]} — ScottMud`;
  const style = d.createElement('style');
  style.textContent = css(d) + `
    html, body { height: 100%; margin: 0; overflow: hidden; }
    body.popout { display: flex; flex-direction: column; background: var(--panel); color: var(--fg); }
    body.popout > .overlay-body { flex: 1; min-height: 0; }
    body.popout .overlay-head h3, body.popout .overlay-close { display: none; }
    body.popout .overlay-head:not(:has(input, select, label)) { display: none; }`;
  d.head.append(style);
  // the theme: classes and inline custom properties on <html> and <body>
  d.documentElement.className = document.documentElement.className;
  const rootStyle = document.documentElement.getAttribute('style');
  if (rootStyle) d.documentElement.setAttribute('style', rootStyle);
  d.body.className = `${document.body.className} popout`;
  const kids = Array.from(home.children);
  d.body.append(...kids); // moves them (listeners and all)
  const pop: Pop = { win, kids, home };
  pops.set(name, pop);
  // closing (or reloading) the window: its content goes back home
  win.addEventListener('pagehide', () => {
    if (pops.get(name) !== pop) return;
    pops.delete(name);
    home.append(...kids);
    window.setTimeout(() => { if (!win.closed) win.close(); }, 0);
  });
  win.focus();
  return win;
}

export function closePop(name: PopName) {
  const p = pops.get(name);
  if (p && !p.win.closed) p.win.close();
}

/** The main window is going away (closed or reloaded): close its windows with it. */
window.addEventListener('beforeunload', () => { for (const p of pops.values()) if (!p.win.closed) p.win.close(); });
