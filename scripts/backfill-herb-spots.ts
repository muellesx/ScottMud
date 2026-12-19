// Herb spots from every session log: each search, put in the room the game showed when it was typed, read the way
// ScottMud reads one live (app.ts herbSearchLine): "find no herbs" or a find marks a herb spot, "nothing special" after
// a search for herbs marks a room with none. Writes herb-backfill.json, which ScottMud merges into the map on its next
// start (⌘R) and then marks applied: the map itself is the running app's to save.
//   npx tsx scripts/backfill-herb-spots.ts            (dry run)
//   npx tsx scripts/backfill-herb-spots.ts --write
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { sessionStream } from '../src/renderer/logreplay';

const dir = process.env.SCOTTMUD_DATA ?? path.join(os.homedir(), 'Library/Application Support/ScottMud');
const write = process.argv.includes('--write');
const map = JSON.parse(fs.readFileSync(path.join(dir, 'map.json'), 'utf8')) as { rooms: Record<string, { name: string }> };
const settings = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')) as { encoding?: string };
const HERBY = /\b(?:berry|berries|leaf|leaves|mushroom|moss|bark|stalk|root|flower|seeds?|bean|weed|rose|onion|herb|petal|clove|bulb|lichen|fern|grass|nut|fruit|blossom|sprig|needles?|cone|stem|tuber|fungus|thistle|bud)\b/i;

type Spot = { spot: 'spot' | 'none'; found: Record<string, { n: number; last: string }> };
const rooms: Record<string, Spot> = {};
const aliases = new Set<string>();
let unplaced = 0;
const logs = path.join(dir, 'logs');
for (const s of fs.readdirSync(logs).filter(f => f.endsWith('.raw')).map(f => f.slice(0, -4)).sort()) {
  const base = path.join(logs, s);
  if (!fs.existsSync(base + '.log') || !fs.existsSync(base + '.gmcp.log')) continue;
  const m = /^(\d{4})-(\d\d)-(\d\d)-(\d\d)-(\d\d)-(\d\d)/.exec(s);
  const start = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString() : new Date(0).toISOString();
  let p: { cmd: string; room: string | null; herb: boolean; n: number } | null = null, n = 0;
  for (const e of sessionStream({ raw: fs.readFileSync(base + '.raw'), log: fs.readFileSync(base + '.log', 'utf8'), gmcp: fs.readFileSync(base + '.gmcp.log', 'utf8'), encoding: settings.encoding })) {
    n++;
    if (e.boundary) { p = null; continue; }
    if (e.cmd !== undefined) {
      const c = e.cmd.trim().toLowerCase();
      if (aliases.has(c) || /^search\b/.test(c) || c === 'sh') p = { cmd: c, room: e.room, herb: aliases.has(c) || /\bherbs?\b/.test(c), n };
      continue;
    }
    const l = (e.line ?? '').replace(/^(?:>\s*)+/, '').trim();
    const al = /^Alias "([^"]+)" added to "([^"]+)"/.exec(l);
    if (al && /^search\b.*\bherbs?\b/i.test(al[2])) aliases.add(al[1].toLowerCase());
    if (!p || n - p.n > 60) continue;
    const at = e.time ?? start;
    const mark = (spot: boolean, found?: string) => {
      if (!p!.room || !map.rooms[p!.room]) { unplaced++; return; }
      const r = (rooms[p!.room] ??= { spot: spot ? 'spot' : 'none', found: {} });
      if (spot) r.spot = 'spot'; else if (!Object.keys(r.found).length) r.spot = 'none';
      if (found) { const f = (r.found[found] ??= { n: 0, last: '' }); f.n++; if (at > f.last) f.last = at; }
    };
    const learn = () => { if (!/\s/.test(p!.cmd) && p!.cmd !== 'search') aliases.add(p!.cmd); };
    if (/^You search everywhere, but find no herbs\.$/.test(l)) { learn(); mark(true); p = null; continue; }
    if (/^Your search reveals nothing special\.$/.test(l)) { if (p.herb) mark(false); p = null; continue; }
    const f = /^You find (?:an?|some|the) (.+?)(, but are unable to carry it with you)?!$/.exec(l);
    if (f && !/\band pick (?:it|them) up\b|\binside\b/.test(f[1]) && (p.herb || HERBY.test(f[1]))) { learn(); mark(true, f[1].toLowerCase()); p = null; }
  }
}
for (const [id, r] of Object.entries(rooms)) console.log(`${r.spot === 'spot' ? '●' : '✕'} ${map.rooms[id].name} [${id}]${Object.keys(r.found).length ? `: ${Object.entries(r.found).map(([k, v]) => `${k}${v.n > 1 ? ` ×${v.n}` : ''}`).join(', ')}` : ''}`);
console.log(`\n${Object.values(rooms).filter(r => r.spot === 'spot').length} herb spots, ${Object.values(rooms).filter(r => r.spot === 'none').length} rooms with none; ${unplaced} searches in rooms not on the map. Aliases: ${[...aliases].join(', ') || 'none'}.`);
if (write) { fs.writeFileSync(path.join(dir, 'herb-backfill.json'), JSON.stringify({ rooms, aliases: [...aliases] }, null, 1)); console.log('Wrote herb-backfill.json: ⌘R in ScottMud merges it.'); }
else console.log('Dry run. Run with --write to save.');
