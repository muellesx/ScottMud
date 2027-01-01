// The who list: the players Scar knows who are in the game now, each a card (portrait, name, mortal level, titles) that opens
// their Codex entry. Read from "who f" (genesis-mudlib cmd/live/social.c, who and print_who): the title line of each
// player he has met, his own among them, then the names of those he hasn't. After a name, "*" is linkdead and "+" a
// newbie helper; the markers go on the name itself, which for a wizard is the second word ("Chancellor Santetra+ the…").
import { SELF, type Person, type Players } from './players';

/** What a wizard's name comes after: the ranks (secure/master/fob.c), and others seen in the who list. Any other line's first word is the name. */
const WIZARD = /^(?:Squire|Maid|Some|Brother|Sister|Mister|Miss|Sir|Dame|It|Honourable|Warden|Lord|Lady|Liege|Proctor|Master|Mistress|Sensei|Chancellor)$/;

export interface WhoLine { name: string; /** The whole line, without the markers. */ title: string; linkdead: boolean }
/** One title line of "who f", or null when it isn't one. */
export function whoLine(raw: string): WhoLine | null {
  const l = raw.trim(), w = l.split(/\s+/);
  if (w.length < 2 || /[:]$/.test(l)) return null;
  // (a table of names is no title line: "Oden           Yanvar+        Cotillion")
  if (/\S\s{2,}\S/.test(l)) return null;
  const at = WIZARD.test(w[0]) ? 1 : 0, m = /^([A-Z][A-Za-z'-]*)([*+]*)(,?)$/.exec(w[at]);
  if (!m || !/, [^,]+$/.test(l) || /^(?:The|An?|You|Your)$/.test(m[1])) return null;
  w[at] = m[1] + m[3];
  return { name: m[1], title: w.join(' '), linkdead: m[2].includes('*') };
}
/** One he hasn't met: the list gives the name alone. */
export interface WhoName { name: string; linkdead: boolean }
export interface WhoReply { total: number; known: WhoLine[]; unknown: WhoName[] }
/** The reply to "who f"; null when it isn't one (or came with names only). */
export function parseWho(reply: string): WhoReply | null {
  const lines = reply.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trimEnd());
  const i = lines.findIndex(l => /^There are \d+ players in the game|^You are the only player present\./.test(l));
  if (i < 0) return null;
  const total = Number(/\d+/.exec(lines[i])?.[0] ?? 1), n = /, of which (\d+) fits? your selection/.exec(lines[i])?.[1];
  const known: WhoLine[] = [];
  for (const l of lines.slice(i + 1)) {
    if (/^Players in the realms who are not known to you/.test(l) || (n && known.length >= Number(n))) break;
    const w = whoLine(l);
    if (w) known.push(w);
  }
  const unknown: WhoName[] = [], from = lines.findIndex((l, k) => k > i && /^Players in the realms who are not known to you/.test(l));
  if (from >= 0) for (const l of lines.slice(from + 1)) {
    if (!l.trim() || /^\s*\*/.test(l)) break;
    const names = l.trim().split(/\s+/).map(w => /^([A-Z][a-z'-]*)([*+]*)$/.exec(w));
    if (!names.every(Boolean)) break;
    for (const m of names) unknown.push({ name: m![1], linkdead: m![2].includes('*') });
  }
  return known.length || total === 1 || /none of which are known/.test(lines[i]) ? { total, known, unknown } : null;
}

/** The mortal levels (sys/state_desc.h SD_AV_TITLES), and what a wizard may have in their place. */
const LEVELS = /^(?:novice|greenhorne|beginner|apprentice|wanderer|adventurer|adept|great adventurer|veteran|expert|rising hero|hero|titan|heroine|champion|legend|myth|immortal)$/i;
export interface WhoParts { name: string; level: string | null; titles: string[] }
/**
 * A title line as its card shows it: the name (a wizard's with what comes before it, a family name after), the mortal
 * level, and each title by itself. The game joins a mortal's titles, one from each guild, as "a, b and c", then the level,
 * then gender and race, which the card leaves out (std/living/savevars.c query_title, description.c). One in no guild has
 * the level for a title ("Alkor the Beginner, male elf"). A wizard's title is free text ("The Liege of Web and Promotion"),
 * so it's parted only where another title plainly begins ("…and Archwizard of Domains").
 */
export function whoParts(p: Pick<Person, 'name' | 'title'>): WhoParts {
  const name = p.name ?? '', t = (p.title ?? '').replace(new RegExp(`\\b${name}[*+]+`), name);
  const at = t.indexOf(name);
  if (!name || at < 0) return { name, level: null, titles: [] };
  const m = /^(?: (?!The\b)[A-Z][\w'-]*)*/.exec(t.slice(at + name.length))![0], end = at + name.length + m.length;
  let rest = t.slice(end).replace(/^[,\s]+/, '').replace(/(?:^|,\s*)[^,]*$/, ''), level: string | null = null;
  const lv = /(?:^|,\s*)([^,]+)$/.exec(rest);
  if (lv && LEVELS.test(lv[1])) { level = lv[1]; rest = rest.slice(0, lv.index); }
  else if (LEVELS.test(rest.replace(/^the /, ''))) { level = rest.replace(/^the /, '').toLowerCase(); rest = ''; }
  // ("Specialist and Free Agent of the Mercenary Guild" is one title: the game puts its own "and" after it)
  const parts = WIZARD.test(t.split(' ')[0])
    ? rest.split(/(?:, and |, | and )(?=(?:[Tt]he )?[A-Z][\w'-]*(?: [A-Z][\w'-]*)* of )/)
    : rest.split(/(?:, and |, | and )(?!Free Agent of the Mercenary Guild)(?=(?:the )?[A-Z])/);
  return { name: t.slice(0, end), level, titles: parts.map(x => x.replace(/^the /i, '').trim()).filter(Boolean).map(x => x[0].toUpperCase() + x.slice(1)) };
}

export interface WhoState { total: number; online: Map<string, { linkdead: boolean }>; unknown?: WhoName[] }
export interface WhoCard { p: Person; linkdead: boolean; offline?: boolean }
/** The cards: the players he knows who are in the game now, by name, he himself before them all. */
export function whoCards(players: Players, now: WhoState | null): WhoCard[] {
  return players.all.filter(p => p.name && now?.online.has(p.id))
    .map(p => ({ p, linkdead: !!now?.online.get(p.id)?.linkdead }))
    .sort((a, b) => Number(b.p.id === SELF) - Number(a.p.id === SELF) || a.p.name!.localeCompare(b.p.name!));
}

/** Whom the list has besides the mortals he knows who are in the game now: each of these adds its own when on. */
export interface WhoFilter { offline: boolean; immortals: boolean; unknown: boolean }
export const WHO_FILTER: WhoFilter = { offline: false, immortals: false, unknown: false };
/**
 * The cards (his own first, then those online, then the offline, by name), and the names of those he hasn't met, of whom
 * the game says nothing more (not even whether they're immortal). One not met and offline needs both "unknown" and "offline".
 */
export function whoFiltered(players: Players, now: WhoState | null, f: WhoFilter): { cards: WhoCard[]; names: (WhoName & { offline?: boolean })[] } {
  const on = whoCards(players, now), here = new Set(on.map(c => c.p.id)), list = now?.unknown ?? [];
  const rest = players.all.filter(p => p.name && !here.has(p.id) && (p.status === 'player' || p.id === SELF))
    .sort((a, b) => Number(b.id === SELF) - Number(a.id === SELF) || a.name!.localeCompare(b.name!))
    .map((p): WhoCard => { const n = list.find(x => x.name === p.name); return { p, linkdead: !!n?.linkdead, offline: !n }; })
    // (someone on file whom the game doesn't count as known to him, online: one of the unknown)
    .filter(c => (c.offline ? f.offline : f.unknown));
  const filed = new Set(players.all.map(p => p.name));
  const names: (WhoName & { offline?: boolean })[] = f.unknown ? list.filter(n => !filed.has(n.name)) : [];
  if (f.unknown && f.offline) for (const name of Object.keys(players.data.who).sort()) if (!filed.has(name) && !list.some(n => n.name === name)) names.push({ name, linkdead: false, offline: true });
  return { cards: [...on, ...rest].filter(c => f.immortals || !isImmortal(c.p)), names };
}

/** A wizard, by their title line: a wizard's rank before the name, or "immortal" where a mortal's level goes. */
export function isImmortal(p: Pick<Person, 'name' | 'title'>): boolean {
  return WIZARD.test((p.title ?? '').trim().split(/\s+/)[0]) || whoParts(p).level === 'immortal';
}

export interface WhoViewDeps {
  players: () => Players;
  now: () => WhoState | null;
  filter: () => WhoFilter;
  picture: (p: Person) => Promise<string | null>;
  open: (p: Person) => void;
  /** Right-click on their card. */
  menu: (ev: MouseEvent, p: Person) => void;
}
export class WhoView {
  private pics = new Map<string, string>();
  private sig = '';
  constructor(private box: HTMLElement, private d: WhoViewDeps) {}

  render() {
    const now = this.d.now(), { cards, names } = whoFiltered(this.d.players(), now, this.d.filter());
    // (drawn again only when something shows differently: his place in the list and the pointer's hover stay)
    const sig = JSON.stringify(cards.map(c => [c.p.id, c.p.name, c.p.title, c.linkdead, c.offline]).concat(names.map(n => [n.name, n.linkdead, n.offline] as never)));
    if (sig === this.sig) { this.pictures(cards); return; }
    this.sig = sig;
    // (the immortals, then the mortals; a part with no one in it isn't shown)
    const parts: [string, WhoCard[]][] = [['Immortals', cards.filter(c => isImmortal(c.p))], ['Mortals', cards.filter(c => !isImmortal(c.p))]];
    this.box.replaceChildren(...parts.filter(([, cs]) => cs.length).map(([title, cs]) => {
      const part = document.createElement('section'), head = document.createElement('div');
      part.className = 'who-part'; head.className = 'who-part-head'; head.textContent = title;
      part.append(head, ...cs.map(c => this.card(c)));
      return part;
    }));
    if (names.length) {
      const part = document.createElement('section'), head = document.createElement('div');
      part.className = 'who-part'; head.className = 'who-part-head'; head.textContent = 'Unknown';
      part.append(head, ...names.map(n => {
        const e = document.createElement('div'); e.className = `who-lone${n.linkdead ? ' linkdead' : ''}${n.offline ? ' offline' : ''}`; e.textContent = n.name;
        if (n.linkdead) e.title = 'Linkdead';
        return e;
      }));
      this.box.append(part);
    }
    this.pictures(cards);
  }

  private card(c: WhoCard): HTMLElement {
    const h = (cls: string, text?: string) => { const e = document.createElement('span'); e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    const { name, level, titles } = whoParts(c.p);
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.id = c.p.id; b.className = `who-card${c.linkdead ? ' linkdead' : ''}${c.offline ? ' offline' : ''}`;
    if (c.linkdead) b.title = 'Linkdead'; else if (c.offline) b.title = 'Not online';
    const pic = h('who-pic', name.replace(/^(?:\S+ )(?=\S)/, m => (WIZARD.test(m.trim()) ? '' : m)).slice(0, 1).toUpperCase());
    const side = h('who-side'); const top = h('who-top'); top.append(h('who-name', name)); if (level) top.append(h('who-level', level));
    side.append(top, ...titles.map(x => h('who-title', x)));
    b.append(pic, side);
    b.onclick = () => this.d.open(c.p);
    b.oncontextmenu = ev => this.d.menu(ev, c.p);
    this.show(pic, this.pics.get(c.p.id));
    return b;
  }
  private show(pic: HTMLElement, url: string | undefined) {
    if (!url || pic.querySelector('img')?.getAttribute('src') === url) return;
    const img = document.createElement('img'); img.src = url; img.alt = ''; img.draggable = false; pic.replaceChildren(img);
  }
  /** Each portrait there is, put in when it's read (one painted since the card was drawn, too). */
  private pictures(cards: WhoCard[]) {
    for (const c of cards) void this.d.picture(c.p).then(url => {
      if (!url) return;
      this.pics.set(c.p.id, url);
      const pic = this.box.querySelector<HTMLElement>(`[data-id="${CSS.escape(c.p.id)}"] .who-pic`);
      if (pic) this.show(pic, url);
    });
  }
}
