/**
 * The game's response times: a small indicator in the left toolbar (the median of the last few commands) and, on
 * a click, the breakdown: how much is the network (a ping to the host), how much the game server (the rest of the
 * answer), and how much ScottMud itself (the window's delay in handling what arrived, and its stalls).
 * The timing is done in the main process at the socket (shared/latency.ts).
 */
import { LatencySample, PingSample, latencyVerdict, percentile } from '../shared/latency';

interface Timed extends LatencySample { clientMs: number }
interface Stall { at: number; ms: number }

const KEEP = 2000;
/** A stall of the window: a 250 ms timer firing this much late. */
const STALL_MS = 100;

const fmt = (ms?: number) => ms === undefined ? '—' : ms >= 10_000 ? `${(ms / 1000).toFixed(0)} s` : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export class LatencyView {
  private samples: Timed[] = [];
  private pings: PingSample[] = [];
  private stalls: Stall[] = [];
  private readonly started = Date.now();
  private timer: number | null = null;

  constructor(private btn: HTMLButtonElement, private dlg: HTMLDialogElement) {
    btn.onclick = () => this.open();
    dlg.querySelector<HTMLButtonElement>('.overlay-close')!.onclick = () => dlg.close();
    dlg.addEventListener('close', () => { if (this.timer !== null) { clearInterval(this.timer); this.timer = null; } });
    // the window's own stalls: a timer that fires late means ScottMud was busy (or the Mac was)
    let last = performance.now();
    window.setInterval(() => {
      const now = performance.now(), late = now - last - 250;
      last = now;
      if (late >= STALL_MS) { this.stalls.push({ at: Date.now(), ms: late }); if (this.stalls.length > KEEP) this.stalls.shift(); }
    }, 250);
    this.paint();
  }

  latency(sample: LatencySample, sentAt: number) {
    this.samples.push({ ...sample, clientMs: Math.max(0, Date.now() - sentAt) });
    if (this.samples.length > KEEP) this.samples.shift();
    this.paint();
  }

  ping(p: PingSample) {
    this.pings.push(p);
    if (this.pings.length > KEEP) this.pings.shift();
    this.paint();
  }

  private since(ms: number) {
    const from = Date.now() - ms;
    return {
      s: this.samples.filter(x => x.at >= from),
      p: this.pings.filter(x => x.at >= from && x.ms !== null).map(x => x.ms!),
      st: this.stalls.filter(x => x.at >= from),
    };
  }

  /** The figures the indicator and the verdict go by: the last 10 commands, the last 10 pings. */
  private recent() {
    const s = this.samples.slice(-10), p = this.pings.filter(x => x.ms !== null).slice(-10).map(x => x.ms!);
    return { response: percentile(s.map(x => x.promptMs), 0.5), ping: percentile(p, 0.5), client: percentile(s.map(x => x.clientMs), 0.5) };
  }

  private paint() {
    const r = this.recent(), v = latencyVerdict(r.response, r.ping, r.client);
    this.btn.textContent = r.response === undefined ? '● —' : `● ${fmt(r.response)}`;
    this.btn.className = `lat-${r.response === undefined ? 'none' : v.level}`;
    this.btn.title = `Game response time (median of the last ${Math.min(10, this.samples.length)} commands). ${v.text} Click for the details.`;
    if (this.dlg.open) this.render();
  }

  open() {
    this.render();
    if (!this.dlg.open) this.dlg.showModal();
    if (this.timer === null) this.timer = window.setInterval(() => this.render(), 2000);
  }

  private render() {
    const body = this.dlg.querySelector<HTMLElement>('.overlay-body')!;
    const keep = body.scrollTop;
    const r = this.recent(), v = latencyVerdict(r.response, r.ping, r.client);
    const h = (tag: string, cls?: string, text?: string) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    const out: HTMLElement[] = [];

    const verdict = h('div', `lat-verdict lat-${v.level}`);
    verdict.append(h('strong', undefined, v.level === 'good' ? 'Fine. ' : v.level === 'slow' ? 'Slow. ' : 'Very slow. '), document.createTextNode(v.text));
    out.push(verdict);
    out.push(h('p', 'lat-note', 'Response: from sending a command to the game\'s prompt after it. Network: a ping to the game\'s host every 30 seconds. Server: the response less one network round trip. ScottMud: how long the window took to handle the answer after it arrived; stalls are moments the window froze for 0.1 s or more.'));

    // the windows of time
    const table = h('table', 'lat-table');
    const head = h('tr');
    for (const c of ['', 'Commands', 'Response (median)', 'Response (90%)', 'Slowest', 'Network', 'Server (est.)', 'ScottMud', 'Stalls']) head.append(h('th', undefined, c));
    table.append(head);
    const sessionMs = Date.now() - this.started + 1;
    for (const [label, ms] of [['Last minute', 60_000], ['Last 10 minutes', 600_000], ['Since ScottMud loaded', sessionMs]] as const) {
      const { s, p, st } = this.since(ms);
      const resp = s.map(x => x.promptMs), med = percentile(resp, 0.5), ping = percentile(p, 0.5);
      const row = h('tr');
      row.append(h('th', undefined, label), h('td', undefined, String(s.length)), h('td', undefined, fmt(med)), h('td', undefined, fmt(percentile(resp, 0.9))),
        h('td', undefined, fmt(resp.length ? Math.max(...resp) : undefined)), h('td', undefined, fmt(ping)),
        h('td', undefined, med === undefined || ping === undefined ? '—' : fmt(Math.max(0, med - ping))),
        h('td', undefined, fmt(percentile(s.map(x => x.clientMs), 0.5))),
        h('td', undefined, st.length ? `${st.length} (worst ${fmt(Math.max(...st.map(x => x.ms)))})` : 'none'));
      table.append(row);
    }
    out.push(table);

    // pings that got no answer: the network dropping packets
    const lostPings = this.pings.filter(x => x.ms === null).length;
    if (lostPings) out.push(h('p', 'lat-warn', `${lostPings} of ${this.pings.length} pings got no answer: the network is dropping packets.`));

    // the slowest commands lately, and the latest ones
    const list = (title: string, rows: Timed[]) => {
      out.push(h('h4', undefined, title));
      if (!rows.length) { out.push(h('p', 'lat-note', 'None yet.')); return; }
      const t = h('table', 'lat-table lat-cmds');
      const hr = h('tr');
      for (const c of ['Sent', 'Command', 'First output', 'Prompt', 'ScottMud']) hr.append(h('th', undefined, c));
      t.append(hr);
      for (const x of rows) {
        const tr = h('tr');
        tr.append(h('td', undefined, clock(x.at)), h('td', 'lat-cmd', x.cmd || '(Enter)'), h('td', undefined, fmt(x.firstMs)), h('td', undefined, fmt(x.promptMs)), h('td', undefined, fmt(x.clientMs)));
        t.append(tr);
      }
      out.push(t);
    };
    list('Slowest commands in the last 10 minutes', [...this.since(600_000).s].sort((a, b) => b.promptMs - a.promptMs).slice(0, 8));
    list('Latest commands', this.samples.slice(-15).reverse());

    body.replaceChildren(...out);
    body.scrollTop = keep;
  }
}
