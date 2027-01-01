#!/usr/bin/env node
// The cutover: the Codex rebuilt by a replay takes the place of the measured data collected before the refactor.
// See REPLAY.md. Run with ScottMud quit:   npm run cutover            (the newest replay)
//                                          npm run cutover -- <folder> (a named one)
//                                          npm run cutover -- --dry-run (says what it would do; changes nothing,
//                                                                        and may be run with ScottMud open)
//
// It needs no judgment and decides nothing: every check either passes or stops it with a line saying why.
//   1. ScottMud must not be running (it would write its stores back over these).
//   2. The replay must have finished with no failed session and all five stores written.
//   3. The old measured stores, their seeds and every "*.before-*" backup are MOVED (not deleted) to
//      ~/ScottMud/archive/<date>/, outside the data folder.
//   4. The replay's five stores are copied into the data folder.
//   5. Pictures are reconnected. Rooms, mobs and objects are kept under their own names and need nothing. Templates
//      and players are kept under ids, which the replay gives out afresh: each old id's picture is renamed to the
//      new id of the same template (the same shared examine text) or player (the same name or description).
//   6. Descriptions, words and notes the logs can't give back are carried over by name; conversations are linked to
//      their people again.
// Run again after it has finished, it finds nothing to do and says so.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const DATA = path.join(os.homedir(), 'Library', 'Application Support', 'ScottMud');
const REPLAYS = path.join(os.homedir(), 'ScottMud', 'replay');
const MEASURED = ['fights', 'npc-codex', 'equipment', 'xp', 'players'];
const RETIRED = ['combat.json', 'npcs.json', 'equipment.json', 'xp.json', 'players.json', 'fights.json', 'npc-codex.json', 'combat-seed.json', 'xp-seed.json', 'permanent-seed.json'];
const DRY = process.argv.includes('--dry-run');
const stop = msg => { console.error(`cutover: STOPPED. ${msg}`); process.exit(1); };
const say = msg => console.log(`cutover: ${msg}`);
const json = f => JSON.parse(fs.readFileSync(f, 'utf8'));

// 1. not while ScottMud runs
let running = '';
try { running = execFileSync('pgrep', ['-fl', 'genesis-client/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'], { encoding: 'utf8' }); } catch { /* none */ }
if (running.trim() && !DRY) stop('ScottMud (or a replay) is running. Quit it and run this again.');

// 2. the replay
const arg = process.argv.slice(2).find(a => !a.startsWith('--'));
const dir = arg ? path.resolve(arg) : (() => { try { const all = fs.readdirSync(REPLAYS).filter(d => fs.existsSync(path.join(REPLAYS, d, 'replay-report.json'))).sort(); return all.length ? path.join(REPLAYS, all.at(-1)) : null; } catch { return null; } })();
if (!dir || !fs.existsSync(path.join(dir, 'replay-report.json'))) stop(`No finished replay found${arg ? ` at ${arg}` : ` under ${REPLAYS}`}. Run "npm run replay" first.`);
const report = json(path.join(dir, 'replay-report.json'));
if (report.failed?.length || report.summary?.failed?.length) stop(`The replay in ${dir} had failed sessions (see its replay-report.json). Nothing was changed.`);
for (const n of MEASURED) { const f = path.join(dir, `${n}.json`); if (!fs.existsSync(f) || fs.statSync(f).size < 20) stop(`The replay in ${dir} has no ${n}.json. Nothing was changed.`); json(f); }
if (json(path.join(dir, 'fights.json')).version !== 2 || json(path.join(dir, 'npc-codex.json')).version !== 4) stop('The replay\'s stores are not of the version this code reads. Nothing was changed.');
say(`replay ${dir}: ${report.sessions} sessions, ${report.events} events`);

// already done?
// (objects and NPCs aren't compared: step 6 adds to them)
const same = n => { try { return fs.readFileSync(path.join(DATA, `${n}.json`)).equals(fs.readFileSync(path.join(dir, `${n}.json`))); } catch { return false; } };
const leftovers = fs.readdirSync(DATA).filter(f => /\.before-/.test(f) || ['combat.json', 'npcs.json', 'combat-seed.json', 'xp-seed.json', 'permanent-seed.json'].includes(f));
if (['fights', 'xp', 'players'].every(same) && !leftovers.length) { say('already done: the data folder holds this replay\'s stores and nothing old is left. Nothing to do.'); process.exit(0); }

// (the old stores' ids, read before anything moves: the pictures kept under them are renamed below)
const oldNpcs = fs.existsSync(path.join(DATA, 'npcs.json')) ? json(path.join(DATA, 'npcs.json')) : fs.existsSync(path.join(DATA, 'npc-codex.json')) ? json(path.join(DATA, 'npc-codex.json')) : null;
const oldEquip = fs.existsSync(path.join(DATA, 'equipment.json')) ? json(path.join(DATA, 'equipment.json')) : null;
const oldPlayers = fs.existsSync(path.join(DATA, 'players.json')) ? json(path.join(DATA, 'players.json')) : null;

// 3. archive
const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const archive = path.join(os.homedir(), 'ScottMud', 'archive', stamp);
if (!DRY) fs.mkdirSync(archive, { recursive: true });
const move = f => { const from = path.join(DATA, f), to = path.join(archive, f); try { fs.renameSync(from, to); } catch { fs.cpSync(from, to, { recursive: true }); fs.rmSync(from, { recursive: true }); } };
const retired = fs.readdirSync(DATA).filter(f => RETIRED.includes(f) || /\.before-/.test(f));
if (!DRY) for (const f of retired) move(f);
say(`${DRY ? 'would archive' : 'archived'} ${retired.length} files to ${archive}`);

// 4. the new stores
if (!DRY) for (const n of MEASURED) fs.copyFileSync(path.join(dir, `${n}.json`), path.join(DATA, `${n}.json`));
say(`${DRY ? 'would install' : 'installed'} ${MEASURED.map(n => `${n}.json`).join(', ')}`);

// 5. pictures
const images = path.join(DATA, 'images');
const fileOf = key => path.join(images, Buffer.from(key).toString('hex') + '.png');
const renames = []; // [oldKey, newKey]
const newNpcs = json(path.join(dir, 'npc-codex.json'));
const newTpl = new Map(Object.values(newNpcs.templates ?? {}).map(t => [t.key, t.id]));
let tplLost = 0;
for (const t of Object.values(oldNpcs?.templates ?? {})) {
  if (!fs.existsSync(fileOf(`tpl:${t.id}`))) continue;
  const to = newTpl.get(t.key);
  if (to) renames.push([`tpl:${t.id}`, `tpl:${to}`]); else { tplLost++; renames.push([`tpl:${t.id}`, `unconnected:tpl:${t.name}`]); }
}
const newPlayers = json(path.join(dir, 'players.json'));
const who = p => (p.name ? `name:${String(p.name).toLowerCase()}` : p.descs?.[0] ? `desc:${p.descs[0]}` : null);
const newWho = new Map();
for (const p of newPlayers.people ?? []) { const k = who(p); if (k) newWho.set(k, newWho.has(k) ? null : p.id); } // (null: more than one fits, so none is chosen)
let plLost = 0;
for (const p of oldPlayers?.people ?? []) {
  if (!fs.existsSync(fileOf(`player:${p.id}`))) continue;
  const k = who(p), to = k ? newWho.get(k) : null;
  if (to) renames.push([`player:${p.id}`, `player:${to}`]); else { plLost++; renames.push([`player:${p.id}`, `unconnected:player:${p.name ?? p.descs?.[0] ?? p.id}`]); }
}
// (in two passes, through names nothing else has, so one picture's new id being another's old one loses neither)
if (!DRY) renames.forEach(([from], i) => fs.renameSync(fileOf(from), path.join(images, `cutover-${i}.tmp`)));
if (!DRY) renames.forEach(([, to], i) => fs.renameSync(path.join(images, `cutover-${i}.tmp`), fileOf(to)));
const kept = renames.length - tplLost - plLost;
say(`pictures: ${kept} template and player pictures ${DRY ? 'would be ' : ''}renamed to their new ids${tplLost + plLost ? `; ${tplLost + plLost} whose template or player the replay didn't rebuild ${DRY ? "would be" : "were"} set aside under "unconnected:" (still in the images folder, not deleted)` : ''}`);

// 6. what the logs can't give back, carried over by name: what was described or written up (never described twice), and
//    only where the rebuilt entry lacks it
const installed = n => path.join(DATA, `${n}.json`);
const empty = v => v === undefined || v === null || (Array.isArray(v) && !v.length);
{
  const old = oldEquip?.items ?? [], fresh = json(path.join(dir, 'equipment.json')), by = new Map((fresh.items ?? []).map(i => [i.name, i]));
  let n = 0;
  for (const o of old) { const i = by.get(o.name); if (!i) continue; let any = false;
    for (const k of ['desc', 'describedAt', 'describedSkill', 'details', 'imbuements', 'words', 'notWords']) if (empty(i[k]) && !empty(o[k])) { i[k] = o[k]; any = true; }
    if (any) n++; }
  if (n && !DRY) fs.writeFileSync(installed('equipment'), JSON.stringify(fresh, null, 2));
  say(`objects: ${n} ${DRY ? 'would keep' : 'kept'} descriptions or words the logs don't have; ${old.filter(o => !by.has(o.name)).length} old entries aren't in the rebuild (they're in the archive)`);
}
{
  const fresh = newNpcs, find = o => (fresh.npcs ?? []).find(n => (n.descs ?? []).some(d => (o.descs ?? []).includes(d)));
  let n = 0;
  for (const o of oldNpcs?.npcs ?? []) for (const note of o.notes ?? []) { const i = find(o); if (i && !(i.notes ??= []).some(x => x.text === note.text)) { i.notes.push(note); n++; } }
  if (n && !DRY) fs.writeFileSync(installed('npc-codex'), JSON.stringify(fresh, null, 2));
  say(`NPCs: ${n} note${n === 1 ? '' : 's'} ${DRY ? 'would be ' : ''}carried over; ${(oldNpcs?.npcs ?? []).filter(o => !find(o)).length} old entries aren't in the rebuild (they're in the archive)`);
}

{
  // (players: notes written by Claude or by hand, guilds read or set, the face their portraits are painted with, and a
  //  look where the rebuild has none; and anyone with such things whom the rebuild didn't file at all)
  const fresh = newPlayers, find = o => { const k = who(o), id = k ? newWho.get(k) : null; return id ? fresh.people.find(p => p.id === id) : (fresh.people ?? []).find(p => o.id === 'self' ? p.id === 'self' : (p.descs ?? []).some(d => (o.descs ?? []).includes(d)) && (!p.name || !o.name)); };
  let notes = 0, faces = 0, looks = 0, whole = 0;
  for (const o of oldPlayers?.people ?? []) {
    const said = (o.notes ?? []).filter(n => n.by !== 'auto');
    if (!said.length && !o.face && !o.affiliations && !(o.looks?.length && o.status !== 'npc')) continue;
    const p = find(o);
    if (!p) { if (o.status !== 'npc') { fresh.people.push({ ...o, id: o.id === 'self' ? 'self' : `p${fresh.next++}` }); whole++; } continue; }
    for (const n of said) if (!(p.notes ??= []).some(x => x.text === n.text)) { p.notes.push(n); notes++; }
    if (o.face && !p.face) { p.face = o.face; faces++; }
    if (o.affiliations && !p.affiliations) p.affiliations = o.affiliations;
    if (o.looks?.length && !p.looks?.length) { p.looks = o.looks; looks++; }
  }
  if (!DRY) fs.writeFileSync(installed('players'), JSON.stringify(fresh, null, 2));
  say(`players: ${notes} notes, ${faces} faces and ${looks} looks ${DRY ? 'would be ' : ''}carried over; ${whole} the rebuild didn't file ${DRY ? 'would be ' : ''}kept whole`);
}

// 7. conversations name the people in them, and hold their ids: found again by name, as the rebuild gave them out
{
  const file = path.join(DATA, 'conversations.json');
  if (fs.existsSync(file)) {
    const c = json(file), list = Array.isArray(c) ? c : Object.values(c).find(Array.isArray) ?? [], ids = new Map();
    const add = (k, id) => { if (k) ids.set(k.toLowerCase(), ids.has(k.toLowerCase()) && ids.get(k.toLowerCase()) !== id ? null : id); };
    for (const p of newPlayers.people ?? []) { add(p.name, p.id); for (const d of p.descs ?? []) add(d, p.id); }
    let linked = 0, lost = 0;
    for (const x of list) { const got = (x.people ?? []).map(l => ids.get(String(l).toLowerCase())); linked += got.filter(Boolean).length; lost += got.filter(g => !g).length; x.personIds = [...new Set(got.filter(Boolean))]; }
    if (!DRY) { fs.copyFileSync(file, path.join(archive, 'conversations.json')); fs.writeFileSync(file, JSON.stringify(c, null, 2)); }
    say(`conversations: ${linked} people ${DRY ? 'would be ' : ''}linked again by name; ${lost} with no one certain left unlinked`);
  }
}
const names = new Set([...(newNpcs.npcs ?? []).flatMap(n => n.descs ?? []), ...(json(path.join(dir, 'equipment.json')).items ?? []).map(i => i.name)]);
const byName = fs.readdirSync(images).filter(f => /^[0-9a-f]+\.png$/.test(f)).map(f => Buffer.from(f.slice(0, -4), 'hex').toString()).filter(k => /^(?:mob|obj):/.test(k));
const orphan = byName.filter(k => !names.has(k.replace(/^(?:mob|obj):/, '')));
say(`pictures: ${byName.length - orphan.length} of ${byName.length} mob and object pictures belong to entries the replay rebuilt; the other ${orphan.length} stay where they are and show again when that mob or object is next met`);
if (DRY) { say('dry run: nothing was changed.'); process.exit(0); }
fs.writeFileSync(path.join(archive, 'cutover-report.json'), JSON.stringify({ at: new Date().toISOString(), replay: dir, archived: retired, renamed: renames, picturesWaiting: orphan }, null, 2));
say(`done. Report: ${path.join(archive, 'cutover-report.json')}`);
say('Start ScottMud as usual (npm start).');
