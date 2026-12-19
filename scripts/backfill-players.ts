// Builds the player dossier (players.json) from every session log: replays each session's game text
// and commands, in order, through the same code ScottMud uses live (sightings, introductions, tells,
// who lists, examining people, names in things read), at the times they happened.
//   npm run players            (dry run: prints what it found)
//   npm run players -- --write (writes players.json, keeping a backup of any existing one; then ⌘R)
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { sessionStream } from '../src/renderer/logreplay';
import { Players, PlayerWatcher, descKey, dossierFromCommand } from '../src/renderer/players';

const dir = process.env.SCOTTMUD_DATA ?? path.join(os.homedir(), 'Library/Application Support/ScottMud');
const write = process.argv.includes('--write');
const map = JSON.parse(fs.readFileSync(path.join(dir, 'map.json'), 'utf8')) as { rooms: Record<string, { name: string; short?: string; findings?: { kind: string; item: string; description: string }[] }> };
const settings = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')) as { encoding?: string; mapper?: { exitsRegex?: string[] } };
const exitsRes = (settings.mapper?.exitsRegex ?? ['^There (?:is|are) .* obvious exits?:', '^There are no obvious exits']).map(s => new RegExp(s));
const pfile = path.join(dir, 'players.json');
const existing = fs.existsSync(pfile) ? JSON.parse(fs.readFileSync(pfile, 'utf8')) : null;

// Rebuilt from the logs every time (so running it again doesn't double anything); what you or Claude
// added by hand to the existing file (notes, names, player/NPC corrections) is carried over below.
const P = new Players(null);
let clock = new Date(0).toISOString();
P.clock = () => clock;
P.self = () => 'scar';
const npcText = Object.values(map.rooms).flatMap(r => (r.findings ?? []).filter(f => f.kind === 'npc').map(f => descKey(`${f.item} ${f.description}`)));
P.isKnownNpc = d => npcText.some(t => t.includes(d));
let room: string | undefined;
const w = new PlayerWatcher(() => P, () => room);
const place = (id?: string) => (id && map.rooms[id] ? map.rooms[id].name : 'an unknown room');

const logs = path.join(dir, 'logs');
const starts: string[] = [];
/** Everything read or examined, to look through again once we know everyone's names. */
const reads: { cmd: string; reply: string; room?: string; at: string }[] = [];
const sessions = fs.readdirSync(logs).filter(f => f.endsWith('.raw')).map(f => f.slice(0, -4)).sort();
for (const s of sessions) {
  const base = path.join(logs, s);
  if (!fs.existsSync(base + '.log') || !fs.existsSync(base + '.gmcp.log')) continue;
  // the session started at the time in its file name (local time)
  const m = /^(\d{4})-(\d\d)-(\d\d)-(\d\d)-(\d\d)-(\d\d)/.exec(s);
  const start = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString() : new Date(0).toISOString();
  clock = start;
  starts.push(start);
  const before = P.all.length;
  const stream = sessionStream({ raw: fs.readFileSync(base + '.raw'), log: fs.readFileSync(base + '.log', 'utf8'), gmcp: fs.readFileSync(base + '.gmcp.log', 'utf8'), encoding: settings.encoding });
  let inRoom = false;
  let cmd: { text: string; room?: string; at: string; lines: string[] } | null = null;
  const finishCmd = () => {
    if (cmd) {
      const at = clock; clock = cmd.at;
      const reply = cmd.lines.join('\n').replace(/\n+$/, '');
      dossierFromCommand(P, cmd.text, reply, cmd.room, 'player', place(cmd.room));
      if (/^(?:exa|examine|x|read|mread|browse|study)\s|^(?:look|l) at\s/i.test(cmd.text.trim())) reads.push({ cmd: cmd.text.trim(), reply, room: cmd.room, at: cmd.at });
      clock = at;
    }
    cmd = null;
  };
  for (const x of stream) {
    if (x.time && x.time > clock) clock = x.time;
    room = x.room ?? room;
    if (x.boundary) { finishCmd(); w.line('', false, true); inRoom = false; continue; }
    if (x.cmd !== undefined) { finishCmd(); w.line('', false, true); inRoom = false; cmd = { text: x.cmd, room: x.room ?? undefined, at: clock, lines: [] }; continue; }
    let l = x.line ?? '';
    // a prompt at the start of a line ("> The elf arrives.") ends the previous reply
    if (/^>\s/.test(l)) { w.line('', false, true); inRoom = false; l = l.replace(/^(?:>\s*)+/, ''); }
    if (cmd && cmd.lines.length < 300) cmd.lines.push(l.trim());
    const t = l.trim();
    const exitsLine = exitsRes.some(re => re.test(t));
    w.line(l, inRoom && !exitsLine, false);
    if (exitsLine) inRoom = true;
  }
  finishCmd();
  w.line('', false, true);
  const added = P.all.length - before;
  if (added) console.log(`${s}: ${added} new`);
}

// boards and books read before we knew someone's name: look again now that we know them all
let late = 0;
for (const r of reads) { clock = r.at; late += P.mentionsIn(r.reply, `"${r.cmd}" in ${place(r.room)}`, r.room).length; }
console.log(`${late} mentions found in things read before the person was known.`);

// people who stand about in one place across visits are set aside as NPCs (the same rule as live)
let parked = 0;
for (const p of P.all) if (P.standsAbout(p)) { p.status = 'npc'; p.statusWhy = 'always in the same place on separate visits, like an NPC'; parked++; }
console.log(`\n${parked} more look like NPCs (seen on separate visits, always in the same place).`);

// carry over the hand-made parts of the existing dossier
if (existing) {
  const old = new Players(existing);
  let kept = 0;
  for (const o of old.all) {
    const manualNotes = o.notes.filter(n => n.by !== 'auto');
    const manualStatus = o.statusWhy?.startsWith('marked by');
    if (!manualNotes.length && !manualStatus && !o.name) continue;
    const n = (o.name && P.find(o.name)) || o.descs.map(d => P.find(d)).find(Boolean);
    if (!n) { P.data.people.push({ ...o, id: `p${P.data.next++}` }); kept++; continue; }
    for (const x of manualNotes) if (!n.notes.some(y => y.at === x.at && y.text === x.text)) n.notes.push(x);
    n.notes.sort((a, b) => a.at.localeCompare(b.at));
    if (manualStatus) { n.status = o.status; n.statusWhy = o.statusWhy; }
    if (o.name && !n.name) n.name = o.name;
    for (const d of o.descs) if (!n.descs.includes(d)) n.descs.push(d);
    kept++;
  }
  console.log(`Kept what was added by hand for ${kept} people from the existing dossier.`);
}

const RANK = { player: 0, likely: 1, suspected: 2, npc: 3 };
const rows = [...P.all].sort((a, b) => RANK[a.status] - RANK[b.status] || b.lastSeen.localeCompare(a.lastSeen));
console.log(`\n${P.all.length} people (${P.all.filter(p => p.status === 'player').length} players for certain, ${P.all.filter(p => p.status === 'likely').length} likely, ${P.all.filter(p => p.status === 'suspected').length} suspected), ${Object.keys(P.data.who).length} names from who lists.\n`);
for (const p of rows) console.log(`${p.status.padEnd(9)} ${P.label(p).padEnd(40)} looks:${p.looks.length} notes:${p.notes.length} seen:${p.sightings.length} last ${p.lastSeen.slice(0, 16)}${p.title ? `  — ${p.title.slice(0, 70)}` : ''}`);
if (process.env.SIGNS) for (const p of rows) if (p.signs?.length) console.log(P.label(p), JSON.stringify(p.signs.map(s => [s.points, s.kind, s.text.slice(0, 90)])));
if (write) {
  if (existing) fs.copyFileSync(pfile, pfile + '.before-backfill');
  fs.writeFileSync(pfile, JSON.stringify(P.data, null, 1));
  console.log(`\nWrote ${pfile}. Press ⌘R in ScottMud.`);
} else console.log('\nDry run. Run with -- --write to save.');
