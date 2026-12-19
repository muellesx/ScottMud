// One-off (safe to repeat): turn quest leads into links and add strong suggested connections across
// everything saved, writing links.json. Run with ScottMud's window reloaded afterwards (⌘R).
//   npm run links            (dry run)
//   npm run links -- --write
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { Links } from '../src/renderer/links';
import { Correlator, scanAll } from '../src/renderer/correlate';
import { QuestBook } from '../src/renderer/quests';
import { Library } from '../src/renderer/library';

const dir = process.env.SCOTTMUD_DATA ?? path.join(os.homedir(), 'Library/Application Support/ScottMud');
const read = (n: string) => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch { return null; } };
const map = read('map.json');
const quests = new QuestBook(read('quests.json'));
const library = new Library(read('library.json'));
const links = new Links(read('links.json'));
const before = { links: links.all.length, suggested: links.suggested.length };
const fromLeads = links.syncLeads(quests.all);
const cor = new Correlator({ map: () => map, quests: () => quests, library: () => library, links: () => links });
const t = Date.now();
const suggested = scanAll(cor, links, { map, quests, library });
console.log(`Links before: ${before.links}. From quest leads: +${fromLeads}. New suggestions: +${suggested} (${Date.now() - t} ms). Total now: ${links.all.length} (${links.suggested.length} waiting for a decision).`);
const kinds = new Map<string, number>();
for (const l of links.suggested) { const k = [l.a, l.b].map(r => r.split(':')[0]).sort().join(' ↔ '); kinds.set(k, (kinds.get(k) ?? 0) + 1); }
console.log('Suggestions by kind:', Object.fromEntries(kinds));
if (process.argv.includes('--write')) {
  if (fs.existsSync(path.join(dir, 'links.json'))) fs.copyFileSync(path.join(dir, 'links.json'), path.join(dir, 'links.json.bak'));
  fs.writeFileSync(path.join(dir, 'links.json'), JSON.stringify(links.data, null, 2));
  console.log('Written. Press ⌘R in ScottMud.');
}
