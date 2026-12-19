// Rebuilds rooms' full game text from the session logs and adds what wasn't recorded live to
// transcripts.jsonl (marked fromLog). Safe to run again: entries already there are skipped.
//   npm run backfill            (dry run: prints what it would add)
//   npm run backfill -- --write (adds them; then press ⌘R in ScottMud)
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { replaySession, withoutDuplicates } from '../src/renderer/logreplay';
import type { TranscriptEntry } from '../src/shared/types';

const dir = process.env.SCOTTMUD_DATA ?? path.join(os.homedir(), 'Library/Application Support/ScottMud');
const write = process.argv.includes('--write');
const map = JSON.parse(fs.readFileSync(path.join(dir, 'map.json'), 'utf8')) as { rooms: Record<string, { name: string; short?: string; exits: Record<string, string | null> }> };
const settings = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')) as { encoding?: string };
const tfile = path.join(dir, 'transcripts.jsonl');
const have: TranscriptEntry[] = fs.existsSync(tfile) ? fs.readFileSync(tfile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];

const logs = path.join(dir, 'logs');
const sessions = fs.readdirSync(logs).filter(f => f.endsWith('.raw')).map(f => f.slice(0, -4)).sort();
let all: TranscriptEntry[] = [];
for (const s of sessions) {
  const base = path.join(logs, s);
  if (!fs.existsSync(base + '.log') || !fs.existsSync(base + '.gmcp.log')) continue;
  const found = replaySession(
    { raw: fs.readFileSync(base + '.raw'), log: fs.readFileSync(base + '.log', 'utf8'), gmcp: fs.readFileSync(base + '.gmcp.log', 'utf8'), encoding: settings.encoding },
    id => Object.keys(map.rooms[id]?.exits ?? {}),
    id => map.rooms[id]?.name ?? id,
  ).filter(e => map.rooms[e.roomId]); // only rooms still on the map
  console.log(`${s}: ${found.length} commands in mapped rooms`);
  all = all.concat(found);
}
const fresh = withoutDuplicates(all, [...have.filter(e => !e.fromLog), ...have.filter(e => e.fromLog)]);
const rooms = new Set(fresh.map(e => e.roomId));
console.log(`\n${all.length} found, ${all.length - fresh.length} already recorded, ${fresh.length} to add across ${rooms.size} rooms (${fresh.filter(e => !e.minor).length} of them evidence).`);
if (process.env.SHOW_ROOM) for (const e of [...have, ...fresh].filter(e => e.roomId === process.env.SHOW_ROOM).sort((a, b) => a.at.localeCompare(b.at))) console.log(`${e.at} ${e.fromLog ? 'LOG' : 'REC'}${e.minor ? ' (minor)' : ''} > ${e.cmd}\n    ${e.reply.split('\n')[0].slice(0, 100)}`);
if (write && fresh.length) {
  fs.copyFileSync(tfile, tfile + '.before-backfill');
  fs.appendFileSync(tfile, fresh.map(e => JSON.stringify(e)).join('\n') + '\n');
  console.log(`Added. (A copy of the old file is in transcripts.jsonl.before-backfill.) Press ⌘R in ScottMud.`);
}
