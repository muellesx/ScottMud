// The Quests window: a split view. On the left, a tree of zones and their quests (filter by words
// and status, sort by number, by how much we know, or by latest news), each quest with its status
// and a small know-how meter. On the right, the selected quest: where it stands (a stage track and
// its steps), how likely it is that we know enough to finish it (a checklist of what's known and
// what's missing), the orb's hint, what it seems to need, and everything gathered, grouped: people,
// places, items, clues, notes (each with the game's own words and a link to its room), the library
// and connections, and what the game said when it was solved.

import { byId } from './popouts';
import {
  QuestBook, Quest, QuestLead, LeadKind, shownStatus, BLOCK_KINDS, BLOCK_LABEL, BlockKind, Blocker, QuestExtras, NO_EXTRAS, STAGES, questStage, questKnowhow, stepState, QUEST_STATUSES,
} from './quests';

export interface QuestViewDeps {
  book: () => QuestBook;
  /** Show a room (select it on the map). */
  showRoom(roomId: string): void;
  roomExists(roomId: string): boolean;
  /** The Connections block for a ref, and how many it has (for the badge). */
  connections?(ref: string): HTMLElement | null;
  connectionCount?(ref: string): number;
  /** What Connections know about a quest (guides in the library, rooms, open questions). */
  extras?(questId: string): QuestExtras;
  /** Start Claude guiding this quest (it walks Scar to where it picks up). */
  /** A hint for this quest. */
  guide?(questId: string): void;
  /** Scar's measure for a blocker of this kind now (his strength word, level…). */
  baseline?(kind: string, what?: string): string | undefined;
}

const STATUS_LABEL: Record<string, string> = { unsolved: 'Unsolved', in_progress: 'In progress', solved: 'Solved', unknown: 'Unknown', blocked: 'Blocked' };
const STATUS_ICON: Record<string, string> = { unsolved: '○', in_progress: '◐', solved: '●', unknown: '◌', blocked: '⛔' };
const GROUPS: { kind: LeadKind; title: string }[] = [
  { kind: 'npc', title: 'People' }, { kind: 'room', title: 'Places' }, { kind: 'item', title: 'Items' },
  { kind: 'clue', title: 'Clues' }, { kind: 'note', title: 'Notes' },
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const byNumber = (a: Quest, b: Quest) => {
  const x = Number(a.number), y = Number(b.number);
  if (!isNaN(x) && !isNaN(y) && x !== y) return x - y;
  return (a.number ?? a.name ?? '').localeCompare(b.number ?? b.name ?? '');
};

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export class QuestView {
  private collapsed = new Set<string>();  // collapsed zones
  private selected: string | null = null;
  private $ = (id: string) => byId(id)!;

  constructor(private d: QuestViewDeps) {
    this.$('quest-filter').addEventListener('input', () => this.render());
    this.$('quest-status').addEventListener('change', () => this.render());
    this.$('quest-sort').addEventListener('change', () => this.render());
    const group = this.$('quest-group') as HTMLSelectElement;
    group.value = localStorage.getItem('questGroup') ?? 'domain';
    if (!group.value) group.value = 'domain';
    group.addEventListener('change', () => { localStorage.setItem('questGroup', group.value); this.render(); });
    const hide = this.$('quest-hide-blocked') as HTMLInputElement;
    hide.checked = localStorage.getItem('questHideBlocked') === 'on';
    hide.addEventListener('change', () => { localStorage.setItem('questHideBlocked', hide.checked ? 'on' : 'off'); this.render(); });
    this.$('quest-tree').addEventListener('keydown', e => this.key(e as KeyboardEvent));
  }

  private extras(q: Quest): QuestExtras { return this.d.extras?.(q.id) ?? NO_EXTRAS; }

  render() {
    const book = this.d.book();
    const text = (this.$('quest-filter') as HTMLInputElement).value.trim();
    const status = (this.$('quest-status') as HTMLSelectElement).value;
    const sort = (this.$('quest-sort') as HTMLSelectElement).value;
    const grouping = (this.$('quest-group') as HTMLSelectElement).value || 'domain';

    let list: Quest[] = text ? book.search(text, 1000).map(h => h.quest) : [...book.all];
    const blocked = (q: Quest) => book.isBlocked(q), recheck = (q: Quest) => book.needsRecheck(q);
    if (status === 'blocked') list = list.filter(blocked);
    else if ((this.$('quest-hide-blocked') as HTMLInputElement).checked) list = list.filter(q => !blocked(q) || recheck(q));
    if (status === 'open' || status === 'blocked') list = list.filter(q => q.status !== 'solved');
    else if (status !== 'all') list = list.filter(q => shownStatus(q) === status);

    const c = book.counts();
    this.$('quest-count').textContent = c.total ? `${book.zones.length} zones · ${c.total} quests · ${c.solved} solved · ${c.open} open` : '';

    const tree = this.$('quest-tree');
    tree.replaceChildren();
    if (!c.total) {
      tree.append(el('p', 'muted', 'No quests yet. Walk to a quest orb (the tower in Sparkle) and type /discover.'));
      this.renderMain();
      return;
    }
    if (!list.length) tree.append(el('p', 'muted', 'No quests match.'));

    const know = new Map(list.map(q => [q.id, questKnowhow(q, this.extras(q))]));
    const order = (qs: Quest[]) => {
      if (text && sort === 'number') return qs; // search order: best match first
      if (sort === 'known') return qs.sort((a, b) => (a.status === 'solved' ? 1 : 0) - (b.status === 'solved' ? 1 : 0) || know.get(b.id)!.score - know.get(a.id)!.score || byNumber(a, b));
      if (sort === 'recent') return qs.sort((a, b) => b.updated.localeCompare(a.updated));
      // by number: within a domain just the number; across domains, domain first
      return qs.sort((a, b) => (grouping === 'domain' ? 0 : book.zoneName(a).localeCompare(book.zoneName(b))) || byNumber(a, b));
    };
    // with a search, groups with hits are open; otherwise as left
    const open = (key: string) => (text ? true : !this.collapsed.has(`${grouping}:${key}`));
    const showZone = grouping !== 'domain';
    if (grouping === 'none') {
      const flat = el('div', 'qt-kids qt-flat');
      for (const q of order(list)) flat.append(this.questRow(book, q, know.get(q.id)!, showZone));
      tree.append(flat);
    } else if (grouping === 'progress') {
      const total = book.all.length;
      // blocked ones flagged to look at again first, then what's moving: under way, researching, not
      // started; then the blocked ones; solved last
      const group = (key: string, name: string, qs: Quest[], all: number, tip: string) => {
        if (qs.length) tree.append(this.groupNode(book, key, name, order(qs), open(key), know, showZone, { count: `${all}`, fill: total ? all / total : 0, tip }));
      };
      group('recheck', '⟳ Look again', list.filter(recheck), book.all.filter(recheck).length, 'Blocked quests where something has changed (Scar grew stronger, learnt a skill…): worth another try');
      const free = list.filter(q => !blocked(q) || q.status === 'solved');
      for (const stage of [2, 1, 0, 3]) {
        if (stage === 3) group('blocked', '⛔ Blocked', list.filter(q => blocked(q) && !recheck(q)), book.all.filter(q => blocked(q) && !recheck(q)).length, 'Quests Scar can\'t do yet (too weak, a skill not learnt…)');
        const qs = free.filter(q => questStage(q, (x => x.guides + x.readings + x.places)(this.extras(q))) === stage);
        if (!qs.length) continue;
        const all = book.all.filter(q => questStage(q, (x => x.guides + x.readings + x.places)(this.extras(q))) === stage).length;
        tree.append(this.groupNode(book, `stage-${stage}`, STAGES[stage], order(qs), open(`stage-${stage}`), know, showZone,
          { count: `${all}`, fill: total ? all / total : 0, tip: `${STAGES[stage]}: ${all} of ${total} quests${qs.length !== all ? ` (showing ${qs.length})` : ''}` }));
      }
    } else {
      for (const zone of book.zones) {
        const qs = list.filter(q => q.zone === zone.id);
        if (!qs.length) continue;
        const c = book.counts(zone.id);
        tree.append(this.groupNode(book, zone.id, zone.name, order(qs), open(zone.id), know, false,
          { count: `${c.solved}/${c.total}`, fill: c.total ? c.solved / c.total : 0, tip: `${zone.name}: ${c.solved} of ${c.total} solved${qs.length !== c.total ? ` (showing ${qs.length})` : ''}` }));
      }
    }
    if (!this.selected || !book.get(this.selected)) {
      const pick = list.find(q => q.status === 'in_progress') ?? list[0];
      this.selected = pick?.id ?? null;
      if (pick) tree.querySelector(`[data-quest="${CSS.escape(pick.id)}"]`)?.classList.add('sel');
    }
    this.renderMain();
  }

  // ---------------------------------------------------------------- tree

  /** One group in the tree (a domain, or a stage of progress), foldable, with a count and a bar. */
  private groupNode(book: QuestBook, key: string, name: string, qs: Quest[], isOpen: boolean, know: Map<string, ReturnType<typeof questKnowhow>>,
    showZone: boolean, head0: { count: string; fill: number; tip: string }): HTMLElement {
    const node = el('div', 'qt-zone');
    const head = el('div', 'qt-zone-head');
    const arrow = el('span', 'qt-arrow', isOpen ? '▾' : '▸');
    const bar = el('span', 'qt-zone-bar');
    const fill = el('span'); fill.style.width = `${Math.round(head0.fill * 100)}%`; bar.append(fill);
    head.append(arrow, el('span', 'qt-zone-name', name), el('span', 'qt-zone-count', head0.count), bar);
    head.title = head0.tip;
    const kids = el('div', 'qt-kids');
    kids.hidden = !isOpen;
    const grouping = (this.$('quest-group') as HTMLSelectElement).value || 'domain';
    head.onclick = () => {
      kids.hidden = !kids.hidden;
      arrow.textContent = kids.hidden ? '▸' : '▾';
      if (kids.hidden) this.collapsed.add(`${grouping}:${key}`); else this.collapsed.delete(`${grouping}:${key}`);
    };
    for (const q of qs) kids.append(this.questRow(book, q, know.get(q.id)!, showZone));
    node.append(head, kids);
    return node;
  }

  private questRow(book: QuestBook, q: Quest, k: ReturnType<typeof questKnowhow>, showZone = false): HTMLElement {
    const shown = shownStatus(q);
    const row = el('div', `qt-quest st-${shown}${q.id === this.selected ? ' sel' : ''}`);
    row.dataset.quest = q.id;
    const meter = el('span', `qt-know lv-${k.level}`);
    const f = el('span'); f.style.width = `${k.score}%`; meter.append(f);
    meter.title = `Know-how ${k.score}%: ${k.label}`;
    const icon = el('span', 'qt-icon', STATUS_ICON[shown] ?? '○');
    if (shown === 'blocked') icon.title = `Blocked: ${q.blocked!.map(x => x.reason).join('; ')}`;
    row.append(icon);
    if (book.needsRecheck(q)) { const b = el('span', 'qt-block recheck', '⟳'); b.title = `Blocked, but worth another look: ${q.blocked!.filter(x => x.recheck).map(x => x.recheck!.why).join('; ')}`; row.append(b); }
    if (showZone) row.append(el('span', 'qt-domain', book.zoneName(q)));
    row.append(el('span', 'qt-num', q.number ? `#${q.number}` : ''), el('span', 'qt-title', book.title(q)), meter);
    row.title = `${book.label(q)} · ${STATUS_LABEL[shown] ?? shown}${shown === 'blocked' ? ` (was ${STATUS_LABEL[q.status] ?? q.status})` : ''}`;
    row.onclick = () => this.select(q.id);
    return row;
  }

  private select(id: string) {
    this.selected = id;
    for (const r of this.$('quest-tree').querySelectorAll('.qt-quest.sel')) r.classList.remove('sel');
    const row = this.$('quest-tree').querySelector(`[data-quest="${CSS.escape(id)}"]`);
    row?.classList.add('sel');
    (row as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
    this.renderMain();
  }

  /** ↑/↓ move through the visible quests. */
  private key(e: KeyboardEvent) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...this.$('quest-tree').querySelectorAll<HTMLElement>('.qt-quest')].filter(r => r.offsetParent !== null);
    if (!rows.length) return;
    e.preventDefault();
    const i = rows.findIndex(r => r.dataset.quest === this.selected);
    const next = rows[Math.max(0, Math.min(rows.length - 1, i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1)))];
    this.select(next.dataset.quest!);
  }

  /** Show one quest: filters cleared, its zone opened, selected. */
  reveal(questId: string) {
    const q = this.d.book().get(questId);
    if (!q) return;
    // open whichever group it's in
    this.collapsed.delete(`domain:${q.zone}`);
    for (const k of [...this.collapsed]) if (k.startsWith('progress:')) this.collapsed.delete(k);
    (this.$('quest-filter') as HTMLInputElement).value = '';
    (this.$('quest-status') as HTMLSelectElement).value = 'all';
    this.selected = q.id;
    this.render();
    this.$('quest-tree').querySelector(`[data-quest="${CSS.escape(q.id)}"]`)?.scrollIntoView({ block: 'center' });
  }

  // ---------------------------------------------------------------- the quest

  private renderMain() {
    const main = this.$('quest-main');
    const scroll = main.scrollTop, same = main.dataset.quest === (this.selected ?? '');
    main.replaceChildren();
    main.dataset.quest = this.selected ?? '';
    const book = this.d.book();
    const q = this.selected ? book.get(this.selected) : undefined;
    if (!q) { main.append(el('p', 'muted qm-empty', 'Pick a quest on the left.')); return; }
    const x = this.extras(q);
    const k = questKnowhow(q, x);

    // header
    const head = el('div', 'qm-head');
    const titleBox = el('div', 'qm-titlebox');
    titleBox.append(el('div', 'qm-zone', `${book.zoneName(q)}${q.number ? ` · quest #${q.number}` : ''}`), el('h2', 'qm-title', book.title(q)));
    if (!q.name && q.alias) titleBox.append(el('div', 'muted qm-alias', 'A stand-in name: the real one hasn\'t been revealed.'));
    const shown = shownStatus(q);
    const st = el('select', `qm-status st-${shown}`);
    for (const s of [...QUEST_STATUSES, 'blocked']) { const o = el('option', undefined, STATUS_LABEL[s]); o.value = s; st.append(o); }
    st.value = shown;
    st.title = shown === 'blocked' ? `Blocked (underneath: ${STATUS_LABEL[q.status]}). Pick another status to clear what blocks it.` : 'Change its status';
    st.onchange = () => {
      if (st.value === 'blocked') {
        // blocking needs a reason: open the form for it
        st.value = shown;
        const add = byId('quest-main').querySelector<HTMLDetailsElement>('.qm-block-add');
        if (add) { add.open = true; add.querySelector<HTMLInputElement>('input:last-of-type')?.focus(); add.scrollIntoView({ block: 'nearest' }); }
        return;
      }
      if (shown === 'blocked') {
        if (!(st.ownerDocument.defaultView ?? window).confirm(`Clear what blocks "${book.title(q)}" and mark it ${STATUS_LABEL[st.value]}?`)) { st.value = shown; return; }
        book.unblock(q.id);
      }
      book.save({ quest_id: q.id, status: st.value });
      this.render();
    };
    const side = el('div', 'qm-actions');
    if (this.d.guide && q.status !== 'solved') {
      const go = el('button', 'primary qm-guide', '💡 Hint');
      go.title = 'Claude works out where Scar is in this quest and gives you the one next thing to do';
      go.onclick = () => this.d.guide!(q.id);
      side.append(go);
    }
    side.append(st);
    head.append(titleBox, side);
    main.append(head);
    main.append(this.blockedBox(book, q));

    // where it stands, and how much we know
    const cards = el('div', 'qm-cards');
    cards.append(this.progressCard(q, x), this.knowCard(k));
    main.append(cards);

    if (q.hints.length) {
      main.append(this.section('The orb\'s hint'));
      for (const h of q.hints) main.append(el('blockquote', 'qm-hint', h.text));
    }
    if (q.summary) { main.append(this.section('What it seems to need')); main.append(el('div', 'qm-summary', q.summary)); }

    const steps = q.leads.filter(l => l.kind === 'step');
    if (steps.length) {
      main.append(this.section(`Steps (${steps.length})`));
      const ol = el('ol', 'qm-steps');
      for (const s of steps) {
        const state = stepState(s);
        const li = el('li', `step-${state}`);
        li.append(el('span', 'qm-step-mark', state === 'done' ? '✓' : state === 'current' ? '▶' : '○'));
        li.append(this.leadBody(s));
        ol.append(li);
      }
      main.append(ol);
    }

    for (const g of GROUPS) {
      const ls = q.leads.filter(l => l.kind === g.kind);
      if (!ls.length) continue;
      main.append(this.section(`${g.title} (${ls.length})`));
      const box = el('div', 'qm-leads');
      for (const l of ls) { const row = el('div', 'qm-lead'); row.append(this.leadBody(l)); box.append(row); }
      main.append(box);
    }
    if (!q.leads.length && q.status !== 'solved') main.append(el('p', 'muted', 'Nothing gathered yet. Describing rooms, reading and talking to people adds to it.'));

    const cx = this.d.connections?.(`quest:${q.id}`);
    if (cx) { main.append(this.section('Books and connections')); main.append(cx); }

    // what the game said when it was solved (kept word for word: later quests can ask for it)
    for (const c of book.completionsFor(q.id)) {
      main.append(this.section(`What the game said when solved · ${day(c.at)}${c.roomName ? ` · ${c.roomName}` : ''}`));
      main.append(el('pre', 'quest-solved-text', c.text));
    }
    if (q.listing) main.append(el('div', 'muted qm-listing', `Orb listing: ${q.listing}`));
    main.append(el('div', 'muted qm-foot', `${q.id} · added ${day(q.created)} · last news ${day(q.updated)}`));
    if (same) main.scrollTop = scroll;
  }

  private section(title: string): HTMLElement { return el('h4', 'qm-sec', title); }

  /** What blocks the quest (each with why, the game's words and Scar's measure then), and marking it blocked by hand. */
  private blockedBox(book: QuestBook, q: Quest): HTMLElement {
    const box = el('div', 'qm-blocked');
    const list = q.status === 'solved' ? [] : q.blocked ?? [];
    if (list.length) {
      box.classList.add('on');
      box.append(el('div', 'qm-blocked-title', book.needsRecheck(q) ? '⟳ Blocked, but worth another look' : '⛔ Blocked for now'));
      for (const b of list) box.append(this.blockerRow(book, q, b));
    }
    // mark it blocked by hand
    const add = el('details', 'qm-block-add');
    add.append(el('summary', undefined, list.length ? '+ Another blocker' : '⛔ Mark blocked…'));
    const form = el('div', 'qm-block-form');
    const kind = el('select');
    for (const k of BLOCK_KINDS) { const o = el('option', undefined, BLOCK_LABEL[k]); o.value = k; kind.append(o); }
    const what = el('input'); what.placeholder = 'Which (strength, climb, a rope, …)';
    const reason = el('input'); reason.placeholder = 'Why: what Scar can\'t do yet';
    const save = el('button', 'primary', 'Block');
    save.onclick = () => {
      if (!reason.value.trim()) { reason.focus(); return; }
      const k = kind.value as BlockKind, w = what.value.trim() || undefined;
      book.block(q.id, { kind: k, what: w, reason: reason.value, baseline: this.d.baseline?.(k, w), by: 'player' });
      this.render();
    };
    form.append(kind, what, reason, save);
    add.append(form);
    if (q.status !== 'solved') box.append(add);
    return box;
  }

  private blockerRow(book: QuestBook, q: Quest, b: Blocker): HTMLElement {
    const row = el('div', `qm-blocker${b.recheck ? ' recheck' : ''}`);
    const head = el('div', 'qm-blocker-head');
    head.append(el('span', 'qm-blocker-kind', `${BLOCK_LABEL[b.kind] ?? b.kind}${b.what ? `: ${b.what}` : ''}`), el('span', 'qm-blocker-reason', b.reason));
    row.append(head);
    const meta: string[] = [];
    if (b.baseline) meta.push(`Scar then: ${b.baseline}`);
    meta.push(`${b.by === 'player' ? 'you' : 'Claude'}, ${day(b.at)}`);
    row.append(el('div', 'qm-blocker-meta muted', meta.join(' · ')));
    if (b.recheck) row.append(el('div', 'qm-blocker-recheck', `⟳ Look again: ${b.recheck.why}`));
    if (b.evidence || b.source) {
      const det = el('details', 'qm-evidence');
      det.append(el('summary', undefined, 'What the game said'));
      if (b.evidence) det.append(el('blockquote', undefined, b.evidence));
      if (b.source) det.append(el('code', undefined, b.source));
      row.append(det);
    }
    const acts = el('div', 'qm-blocker-acts');
    const clear = el('button', undefined, '✓ Not blocked any more');
    clear.onclick = () => { book.unblock(q.id, b.id); this.render(); };
    acts.append(clear);
    if (b.recheck) {
      const keep = el('button', undefined, 'Still blocked');
      keep.title = 'Tried again, and it still doesn\'t work: clears the ⟳ flag';
      keep.onclick = () => { book.stillBlocked(q.id, b.id, this.d.baseline?.(b.kind, b.what)); this.render(); };
      acts.append(keep);
    }
    row.append(acts);
    return row;
  }

  private progressCard(q: Quest, x: QuestExtras): HTMLElement {
    const card = el('div', 'qm-card');
    card.append(el('div', 'qm-card-title', 'Progress'));
    const stage = questStage(q, x.guides + x.readings + x.places);
    const track = el('div', `qm-track${shownStatus(q) === 'blocked' ? ' blocked' : ''}`);
    STAGES.forEach((s, i) => track.append(el('span', i < stage ? 'past' : i === stage ? 'now' : '', s)));
    card.append(track);
    if (shownStatus(q) === 'blocked') card.append(el('div', 'qm-card-note qm-blocked-note', `⛔ Blocked here: ${q.blocked!.map(b => b.reason).join('; ')}`));
    const steps = q.leads.filter(l => l.kind === 'step');
    const done = steps.filter(s => stepState(s) === 'done').length;
    const cur = steps.find(s => stepState(s) === 'current');
    if (steps.length) {
      const bar = el('div', 'qm-bar');
      const f = el('span'); f.style.width = `${q.status === 'solved' ? 100 : Math.round((done / steps.length) * 100)}%`; bar.append(f);
      card.append(bar, el('div', 'qm-card-note', q.status === 'solved' ? `All done (${steps.length} steps known)` : `${done} of ${steps.length} known steps done${cur ? ` · now: ${cur.text.replace(/^step \d+\s*\([^)]*\):\s*/i, '').slice(0, 90)}${cur.text.length > 90 ? '…' : ''}` : ''}`));
    } else card.append(el('div', 'qm-card-note', q.status === 'solved' ? 'Solved.' : 'No steps worked out yet, so how far along it is can\'t be measured.'));
    return card;
  }

  private knowCard(k: ReturnType<typeof questKnowhow>): HTMLElement {
    const card = el('div', `qm-card lv-${k.level}`);
    card.append(el('div', 'qm-card-title', 'Know-how: do we know enough to finish it?'));
    const top = el('div', 'qm-know-top');
    top.append(el('span', 'qm-know-pct', `${k.score}%`), el('span', 'qm-know-label', k.label));
    const bar = el('div', 'qm-bar know');
    const f = el('span'); f.style.width = `${k.score}%`; bar.append(f);
    const ul = el('ul', 'qm-checks');
    for (const c of k.checks) { const li = el('li', c.ok ? 'ok' : 'miss'); li.append(el('span', 'qm-check-mark', c.ok ? '✓' : c.points < 0 ? '?' : '–'), document.createTextNode(c.label)); ul.append(li); }
    card.append(top, bar, ul);
    return card;
  }

  private leadBody(l: QuestLead): HTMLElement {
    const box = el('div', 'qm-lead-body');
    const line = el('div', 'qm-lead-text');
    line.append(document.createTextNode(l.text));
    if (l.roomId || l.roomName) { line.append(document.createTextNode(' ')); line.append(this.roomLink(l.roomId, l.roomName ?? l.roomId ?? '')); }
    box.append(line);
    if (l.evidence || l.source) {
      const det = el('details', 'qm-evidence');
      det.append(el('summary', undefined, 'What the game said'));
      if (l.evidence) det.append(el('blockquote', undefined, l.evidence));
      if (l.source) det.append(el('code', undefined, l.source));
      box.append(det);
    }
    return box;
  }

  private roomLink(roomId: string | undefined, label: string): HTMLElement {
    if (!roomId || !this.d.roomExists(roomId)) return el('span', 'qm-room muted', `📍 ${label}`);
    const a = el('a', 'room-link qm-room', `📍 ${label}`);
    a.href = '#';
    a.title = 'Show this room on the map';
    a.onclick = e => { e.preventDefault(); e.stopPropagation(); this.d.showRoom(roomId); };
    return a;
  }
}
