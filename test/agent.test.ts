import { textOf } from '../src/renderer/roomfacts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { classify, talkTarget, isConversationReply, fixAsk } from '../src/renderer/agent';
import { serveControl } from '../src/shared/control';
import { DEFAULT_SETTINGS, migrateAgent, WHISPERED } from '../src/shared/types';
import { QuestBook } from '../src/renderer/quests';
const quests = new QuestBook(null);

const cfg = DEFAULT_SETTINGS.agent;

test('classify: examine-type commands go straight through', () => {
  for (const c of ['look', 'exa altar', 'examine the runes', 'search here', 'read sign', 'x pew'])
    assert.equal(classify(c, cfg).kind, 'allow', c);
});

test('classify: actions that change things need approval', () => {
  for (const c of ['push stone', 'move tapestry', 'pull lever', 'open chest', 'get key', 'bow', 'knock on door', 'smell', 'listen', 'touch stone'])
    assert.equal(classify(c, cfg).kind, 'confirm', c);
  assert.equal(classify('push stone', cfg, new Set(['push'])).kind, 'allow', 'after "always allow"');
});

test('classify: emotes ask even if an old settings file allows them', () => {
  const old = { ...cfg, allowVerbs: [...cfg.allowVerbs, 'smell', 'listen', 'touch'] };
  for (const c of ['smell', 'listen', 'touch stone']) assert.equal(classify(c, old).kind, 'confirm', c);
  assert.equal(classify('smell', old, new Set(['smell'])).kind, 'allow', 'unless the player chose Always allow');
});

test('classify: fighting, speech, giving, following, stacking are refused', () => {
  for (const c of ['kill monk', 'k rat', ':waves', 'tell bob hi', 'whisper bob hi', 'shout hi', 'give key to monk', 'drop sword', 'follow bob', 'flee', 'quit', 'exa altar;n', '/goto x', '#3n', 'cast fireball'])
    assert.equal(classify(c, cfg).kind, 'deny', c);
});

test('classify: movement goes through; risky moves ask unless they are a listed exit', () => {
  for (const c of ['n', 'north', 'se', 'up', 'd', 'enter', 'enter passage', 'out', 'go north'])
    assert.equal(classify(c, cfg).kind, 'allow', c);
  for (const c of ['climb tree', 'jump', 'swim'])
    assert.equal(classify(c, cfg).kind, 'confirm', c);
  assert.equal(classify('climb tree', cfg, new Set(), ['south', 'climb tree']).kind, 'allow', 'a listed exit is movement');
});

test('saved settings from before are upgraded: movement allowed, emotes no longer safe', () => {
  const old = { ...cfg, rulesVersion: undefined,
    allowVerbs: ['look', 'exa', 'search', 'smell', 'listen'],
    denyVerbs: ['kill', 'say', 'n', 'north', 'enter', 'climb', 'follow', 'flee'] };
  const up = migrateAgent(old);
  assert.equal(up.rulesVersion, 7);
  assert.deepEqual(up.denyVerbs, ['kill', 'follow', 'flee']);
  assert.ok(up.allowVerbs.includes('north') && up.allowVerbs.includes('enter'));
  assert.ok(!up.allowVerbs.includes('smell'));
  assert.equal(classify('n', up).kind, 'allow');
  assert.equal(migrateAgent(up), up, 'already current: unchanged');
});

// ---------------------------------------------------------------- MCP server over stdio

function mcp(sock: string) {
  const p = spawn(process.execPath, [path.resolve('dist/mcp.js')], { env: { ...process.env, SCOTTMUD_SOCKET: sock }, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '';
  const waiters = new Map<number, (v: any) => void>();
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, nl)); buf = buf.slice(nl + 1); waiters.get(m.id)?.(m); }
  });
  let n = 0;
  const call = (method: string, params: unknown = {}) => new Promise<any>(res => { const id = ++n; waiters.set(id, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  return { call, notify: (method: string) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n'), close: () => p.kill() };
}

test('MCP server: handshake, tool list, and calls forwarded to the client', async () => {
  const sock = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'smud-')), 'c.sock');
  const seen: [string, unknown][] = [];
  const server = serveControl(sock, async (method, params) => {
    seen.push([method, params]);
    if (method === 'send_command') return { command: params.command, reply: 'A block of grey stone.', room: { id: 'r1', name: 'Chapel' } };
    if (method === 'get_room') throw new Error('No room with id "zz" on the map.');
    return { ok: true };
  });
  await new Promise<void>(r => server.listen(sock, r));
  const c = mcp(sock);
  try {
    const init = await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    assert.equal(init.result.protocolVersion, '2025-06-18');
    assert.equal(init.result.serverInfo.name, 'scottmud');
    assert.match(init.result.instructions, /describe this room/);
    c.notify('notifications/initialized');
    const list = await c.call('tools/list');
    assert.deepEqual(list.result.tools.map((t: any) => t.name), ['status', 'send_command', 'get_room', 'search_map', 'get_transcript', 'nearest_unexplored', 'test_exits', 'get_output', 'record_finding', 'save_book', 'list_books', 'get_book', 'find_connections', 'link', 'update_link', 'add_question', 'answer_question', 'list_questions', 'offer_quests', 'locate_clue', 'list_suggestions', 'find_name', 'walk_to', 'take_me_to', 'board_ship', 'wait_for_game', 'list_zones', 'name_zone', 'exit_needs', 'move_to_outer_map', 'make_submap', 'list_players', 'get_player', 'note_player', 'update_player', 'list_conversations', 'get_conversation', 'file_conversation', 'save_lore', 'game_command', 'list_lore', 'npc_is_player', 'list_guilds', 'set_guild', 'set_player_affiliations', 'offer_chat_shortcut', 'list_areas', 'define_area', 'leave_out_of_areas', 'remove_area', 'list_art_areas', 'get_art_area', 'set_art_style', 'supply_status', 'note_supplier', 'grind_status', 'inventory_check', 'herbs', 'take_herb', 'stash_herbs', 'sell_here', 'grind_start', 'find_npc', 'get_npc', 'note_npc', 'rename_template', 'place_submap_tile', 'place_room', 'delete_room', 'flag_room', 'set_listing_command', 'set_room_commands', 'probe_exits', 'set_room_short', 'set_room_summary', 'list_quests', 'get_quest', 'find_guides', 'get_guide', 'post_guide', 'save_quest', 'add_quest_lead', 'list_quest_completions', 'attach_quest_completion', 'block_quest', 'unblock_quest', 'remove_quest_lead', 'save_quest_source']);
    const sent = await c.call('tools/call', { name: 'send_command', arguments: { command: 'exa altar' } });
    assert.equal(sent.result.isError, undefined);
    assert.match(sent.result.content[0].text, /^> exa altar\nA block of grey stone\./);
    assert.deepEqual(seen[0], ['send_command', { command: 'exa altar' }]);
    const bad = await c.call('tools/call', { name: 'get_room', arguments: { room_id: 'zz' } });
    assert.equal(bad.result.isError, true);
    assert.match(bad.result.content[0].text, /No room/);
    const unknown = await c.call('tools/call', { name: 'nope', arguments: {} });
    assert.equal(unknown.error.code, -32602);
  } finally { c.close(); server.close(); }
});

test('MCP server: clear message when ScottMud is not running', async () => {
  const c = mcp(path.join(os.tmpdir(), 'definitely-not-here.sock'));
  try {
    await c.call('initialize', { protocolVersion: '2025-06-18' });
    const r = await c.call('tools/call', { name: 'status', arguments: {} });
    assert.equal(r.result.isError, true);
    assert.match(r.result.content[0].text, /ScottMud is not running/);
  } finally { c.close(); }
});

test('saved settings lose the arrival patterns (people coming and going no longer pause Claude)', () => {
  const old = { ...cfg, rulesVersion: 2, stopRegex: ['\\btells you\\b', '^[A-Z][^.!?]* (?:steps|walks|comes|enters) in(?:to)?\\b'] };
  assert.deepEqual(migrateAgent(old).stopRegex, ['\\btells you\\b', WHISPERED]); // (and v7 adds whispers)
  const v4 = { ...cfg, rulesVersion: 4, stopRegex: ['\\btells you\\b', '^[A-Z][^.!?]* arrives?(?: from [^.]+| through [^.]+)?\\.$',
    '^[A-Z][^.!?]* (?:steps|walks|comes|wanders|strolls) in(?: from [^.]+)?\\.$', 'my own'] };
  const up = migrateAgent(v4);
  assert.equal(up.rulesVersion, 7);
  assert.deepEqual(up.stopRegex, ['\\btells you\\b', 'my own', WHISPERED]);
});

test('default stop patterns', () => {
  const res = cfg.stopRegex.map(r => new RegExp(r, 'i'));
  const stops = (l: string) => res.some(r => r.test(l));
  for (const l of ['The orc attacks you!', 'Gandalf tells you: hi', 'Mary asks you about the key.', 'A rat bites you.'])
    assert.ok(stops(l), l);
  for (const l of ['A hooded monk arrives.', 'Bob arrives.', 'A guard arrives from the north.', 'A guard walks in.', 'Bob steps in from the north.',
    'Bob leaves north.', 'A hooded monk leaves east.', 'Bob leaves.'])
    assert.ok(!stops(l), l);
  for (const l of ['The Great Sparkle Library has been intentionally built just to the south of the church so that when new adventurers to the lands make their first steps into the city, they might have the chance to encounter this treasure trove of useful information.',
    'Light comes in through the window.', 'The road enters into the forest here.'])
    assert.ok(!stops(l), l);
  for (const l of ['A narrow opening appears in the north wall!', 'The runes read: "Seek behind the weave."', 'You search the chapel but find nothing obvious.', 'Riders with spears chase a white stag.'])
    assert.ok(!stops(l), l);
});

// ---------------------------------------------------------------- pacing

import { Agent, batchStoppers, commandTarget } from '../src/renderer/agent';
Agent.TYPING_SCALE = 0; // (typing time is tested on its own)
import { Mapper } from '../src/renderer/mapper';

function rig(over: Partial<typeof cfg>, replyMs = 30) {
  const config = { ...cfg, ...over };
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  const sent: number[] = [];
  const done: number[] = [];
  const agent: Agent = new Agent({
    config: () => config, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: cmd => {
      sent.push(Date.now());
      const id = mapper.noteCommand(cmd);
      setTimeout(() => { agent.onLine('You see nothing special.', false); mapper.feedLine('You see nothing special.'); done.push(Date.now()); mapper.feedLine('> ', true); }, replyMs);
      return id;
    },
    ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  mapper.ev = { responded() {}, recovered() {}, notice() {}, closed: id => agent.onClosed(id) };
  return { agent, sent, done };
}

test('presence: no activity in the window pauses Claude', async () => {
  const { agent } = rig({ presenceMinutes: 1 });
  (agent as unknown as { lastPresenceAt: number }).lastPresenceAt = Date.now() - 61_000;
  await assert.rejects(agent.handle('send_command', { command: 'exa altar' }), /unattended/);
  assert.equal(agent.status.state, 'paused');
});

test('search: waits for the delayed result that arrives after the prompt', async () => {
  try {
    const config = { ...cfg, minIntervalMs: 0, jitterMs: 0 };
    const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
    const agent: Agent = new Agent({
      config: () => config, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
      mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
      send: cmd => {
        const id = mapper.noteCommand(cmd);
        const say = (l: string) => { agent.onLine(l, false); mapper.feedLine(l); };
        setTimeout(() => { say('You start to search.'); mapper.feedLine('> ', true); }, 20);
        setTimeout(() => say('A seagull cries overhead.'), 60);
        setTimeout(() => say('Your search reveals a small crack in the wall.'), 250);
        return id;
      },
      ask: async () => 'once', onState: () => {}, notice: () => {},
    });
    mapper.ev = { responded() {}, recovered() {}, notice() {}, closed: id => agent.onClosed(id) };
    const r = await agent.handle('send_command', { command: 'search here' }) as { reply: string };
    assert.match(r.reply, /You start to search\.\nA seagull cries overhead\.\nYour search reveals a small crack in the wall\./);
  } finally { /* nothing to restore */ }
});

test('talking to NPCs needs the player\'s Allow (unless always-allowed), never refused', () => {
  for (const c of ['ask man about church', 'ask old woman about the ring', 'say hello', "'hello", 'talk to guard'])
    assert.equal(classify(c, cfg).kind, 'confirm', c);
  assert.equal(classify('ask man about church', cfg, new Set(['ask'])).kind, 'allow');
  // even an old settings file that listed them as allowed still asks
  assert.equal(classify('say hi', { ...cfg, allowVerbs: [...cfg.allowVerbs, 'say'] }).kind, 'confirm');
});

test('saved settings from v3 stop refusing NPC talk', () => {
  const up = migrateAgent({ ...cfg, rulesVersion: 3, denyVerbs: ['kill', 'say', "'", 'ask', 'talk', 'tell'] });
  assert.equal(up.rulesVersion, 7);
  assert.deepEqual(up.denyVerbs, ['kill', 'tell']);
});

test('who a talk command is addressed to', () => {
  assert.equal(talkTarget('ask man about church'), 'man');
  assert.equal(talkTarget('ask the old man about the library'), 'man');
  assert.equal(talkTarget('ask 2 guard about quest'), 'guard');
  assert.equal(talkTarget('talk to librarian'), 'librarian');
  assert.equal(talkTarget('say hello'), null);
});

test('the addressed NPC answering is not an interruption; others still are', () => {
  assert.ok(isConversationReply('The old man tells you: The church is very old.', 'man'));
  assert.ok(isConversationReply('The old man asks you: Why do you want to know?', 'man'));
  assert.ok(!isConversationReply('Bob tells you: hi', 'man'));
  assert.ok(!isConversationReply('The guard tells you: move along.', 'man'));
  assert.ok(!isConversationReply('The old man smiles.', 'man'), 'not speech: nothing to exempt');
  assert.ok(isConversationReply('The innkeeper says to you: Welcome!', null));
  assert.ok(!isConversationReply('Gandalf says to you: hello', null));
});

test('"Always allow" saved in settings lets a verb through, but never past the refused list', () => {
  const saved = { ...cfg, alwaysAllow: ['ask', 'push', 'kill'] };
  assert.equal(classify('ask man about church', saved).kind, 'allow');
  assert.equal(classify('push stone', saved).kind, 'allow');
  assert.equal(classify('kill monk', saved).kind, 'deny');
  assert.equal(classify('pull lever', saved).kind, 'confirm');
});

test('plain "glance" is sent freely; "glance at x" is an emote and asks', () => {
  assert.equal(classify('glance', cfg).kind, 'allow');
  assert.equal(classify('Glance', cfg).kind, 'allow');
  assert.equal(classify('glance at bob', cfg).kind, 'confirm');
});

// ---------------------------------------------------------------- probing for hidden exits

import { normalizeDir } from '../src/renderer/mapper';

/** A tiny text world: `listed` is what the game shows, `real` is where you can actually go. */
function probeRig(world: Record<string, { listed: string[]; real: Record<string, string> }>, over: Partial<typeof cfg> = {}) {
  const config = { ...cfg, ...over };
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  let at = 'A';
  const notices: string[] = [];
  const sent: string[] = [];
  const show = (say: (l: string) => void, id: string) => {
    say(`Room ${id}.`); say(`This is room ${id}.`);
    const l = world[id].listed;
    say(l.length === 0 ? 'There are no obvious exits.' : l.length === 1 ? `The only obvious exit is ${l[0]}.` : `There are ${l.length} obvious exits: ${l.slice(0, -1).join(', ')} and ${l.at(-1)}.`);
  };
  const agent: Agent = new Agent({
    config: () => config, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: cmd => {
      sent.push(cmd);
      const id = mapper.noteCommand(cmd);
      const say = (l: string) => { agent.onLine(l, false); mapper.feedLine(l); };
      setTimeout(() => {
        const to = world[at].real[normalizeDir(cmd)];
        // (a listed exit that goes nowhere refuses with its own message; one not there at all gets std/room/move.c unq_no_move's)
        if (to) { at = to; show(say, at); } else say(world[at].listed.includes(normalizeDir(cmd)) ? 'A strong magical force stops you.' : `There is no obvious exit ${normalizeDir(cmd)}.`);
        mapper.feedLine('> ', true);
      }, 5);
      return id;
    },
    ask: async () => 'once', onState: () => {}, notice: t => notices.push(t),
  });
  mapper.ev = { responded() {}, recovered() {}, notice() {}, closed: id => agent.onClosed(id) };
  const look = () => { const say = (l: string) => mapper.feedLine(l); show(say, at); mapper.feedLine('> ', true); };
  look();
  return { agent, mapper, notices, sent, where: () => at };
}

test('probe_exits: finds a hidden exit, walks back by itself, remembers what was tested', async () => {
  try {
    const { agent, mapper, notices, where, sent } = probeRig({
      A: { listed: ['north'], real: { north: 'B', east: 'C' } },
      B: { listed: ['south'], real: { south: 'A' } },
      C: { listed: ['west'], real: { west: 'A' } },
    });
    const a = mapper.current!;
    const r = await agent.handle('probe_exits', {}) as { hidden_exits: string[]; tried: { direction: string; result: string }[]; stuck?: string };
    assert.deepEqual(r.hidden_exits, ['east']);
    assert.equal(r.stuck, undefined);
    assert.equal(where(), 'A');
    assert.equal(mapper.current!.id, a.id);
    assert.equal(r.tried.length, 9, 'every unlisted direction');
    assert.ok(a.hidden?.includes('east') && a.exits.east, 'kept as a hidden exit, linked');
    assert.equal(a.probed?.length, 8);
    assert.equal(a.blocked, undefined, 'unlisted directions are not "refused" exits');
    assert.ok(a.findings?.some(f => f.kind === 'hidden_exit' && f.exit === 'east'));
    assert.deepEqual(notices, [], 'the player is not bothered when the way back works');
    assert.equal(agent.status.state === 'paused', false);
    // the game resending the room's exit list doesn't drop the hidden exit
    mapper.noteCommand('l'); for (const l of ['Room A.', 'This is room A.', 'The only obvious exit is north.']) mapper.feedLine(l); mapper.feedLine('> ', true);
    assert.ok(a.exits.east);
    // nothing left to test the second time
    const n = sent.length;
    const again = await agent.handle('probe_exits', {}) as { tried: unknown[] };
    assert.equal(again.tried.length, 0);
    assert.equal(sent.length, n);
  } finally { /* nothing to restore */ }
});

test('probe_exits: a one-way exit pauses Claude and tells the player', async () => {
  try {
    const { agent, notices, where } = probeRig({
      A: { listed: ['north'], real: { north: 'B', down: 'P' } },
      B: { listed: ['south'], real: { south: 'A' } },
      P: { listed: [], real: {} },
    });
    const r = await agent.handle('probe_exits', {}) as { hidden_exits: string[]; stuck?: string };
    assert.deepEqual(r.hidden_exits, ['down']);
    assert.match(r.stuck!, /Could not return/);
    assert.equal(where(), 'P');
    assert.equal(agent.status.state, 'paused');
    assert.equal(notices.length, 1);
    assert.match(notices[0], /couldn't get back/);
  } finally { /* nothing to restore */ }
});

test('probe_exits: off in settings means no commands at all', async () => {
  const { agent, sent } = probeRig({ A: { listed: ['north'], real: { north: 'A' } } }, { probeExits: false });
  const r = await agent.handle('probe_exits', {}) as { skipped?: string };
  assert.match(r.skipped!, /turned exit probing off/);
  assert.equal(sent.length, 0);
});

test('saving a room write-up tells ScottMud the room was described (for its picture)', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Hall', desc: 'A hall.', exits: ['north'] });
  const described: string[] = [];
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {}, roomDescribed: id => described.push(id),
  });
  await agent.handle('set_room_summary', { summary: 'A plain hall.', skipped: 'a bare test room with nothing named in it: no search needed; hall, pub, road: the room itself' });
  assert.deepEqual(described, [mapper.current!.id]);
});

test('probe_exits does not wait between probes', async () => {
  const { agent } = probeRig({
    A: { listed: ['north'], real: { north: 'B', east: 'C' } },
    B: { listed: ['south'], real: { south: 'A' } },
    C: { listed: ['west'], real: { west: 'A' } },
  });
  const t = Date.now();
  const r = await agent.handle('probe_exits', {}) as { tried: unknown[]; hidden_exits: string[] };
  assert.equal(r.tried.length, 9);
  assert.deepEqual(r.hidden_exits, ['east']);
  assert.ok(Date.now() - t < 1500, `10 moves took ${Date.now() - t} ms`);
});

test('flag_room: sets, replaces and clears a room\'s interest flag; get_room shows it', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Chapel', desc: 'A chapel.', exits: ['north'] });
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  await assert.rejects(agent.handle('flag_room', {}), /Give a reason/);
  await agent.handle('flag_room', { reason: 'Altar inscription reads like a riddle.' });
  assert.equal(textOf(mapper.current, 'interest'), 'Altar inscription reads like a riddle.');
  assert.equal((await agent.handle('get_room', {}) as { of_interest?: string }).of_interest, 'Altar inscription reads like a riddle.');
  await agent.handle('flag_room', { reason: 'Altar has a keyhole.' });
  assert.equal(textOf(mapper.current, 'interest'), 'Altar has a keyhole.');
  await agent.handle('flag_room', { clear: true });
  // (what the player wrote is the player's: Claude neither replaces nor clears it)
  assert.equal(textOf(mapper.current, 'interest'), undefined);
  mapper.setInterest(mapper.current!.id, 'Meet Dave here.');
  await assert.rejects(agent.handle('flag_room', { reason: 'Altar.' }), /stays as they put it/);
  await assert.rejects(agent.handle('flag_room', { clear: true }), /stays as they put it/);
  assert.equal(textOf(mapper.current, 'interest'), 'Meet Dave here.');
});

test('there is no per-room command limit, and no throttle: Claude paces itself', async () => {
  try {
    const { agent } = probeRig({ A: { listed: ['north'], real: {} } });
    for (let i = 0; i < 60; i++) await agent.handle('send_command', { command: i % 2 ? `exa thing${i}` : `read page ${i}` });
  } finally { /* nothing to restore */ }
});

test('exploring: walk_to waits for the room\'s herb search (twice after a find); no room picture is asked for', async () => {
  const { agent, mapper } = probeRig({ A: { listed: ['north'], real: { north: 'B' } }, B: { listed: ['south'], real: { south: 'A' } } });
  const a = mapper.current!.id;
  await agent.handle('send_command', { command: 'n' });
  const b = mapper.current!.id;
  await agent.handle('send_command', { command: 's' });
  const painted: string[] = [];
  (agent as unknown as { d: { paintRoom(id: string): void } }).d.paintRoom = id => painted.push(id);
  agent.setExploring(true);
  await assert.rejects(agent.handle('walk_to', { room_id: b }), /searched for herbs/);
  // (a trip the player asked for, "take me to…", isn't held for it: a follow-up after an explore runs as one)
  await agent.handle('take_me_to', { room_id: b }).catch((e: Error) => assert.doesNotMatch(e.message, /herbs/));
  // (the game's answer, as the app files it while the search runs: a find)
  const search = () => { setTimeout(() => mapper.herbSearched(a, true, 'attanar'), 1); return agent.handle('send_command', { command: 'search here for herbs' }); };
  await search();
  await assert.rejects(agent.handle('walk_to', { room_id: b }), /second time/);
  // (nor by a plain step, once the room is written up: what the first real run did)
  mapper.setSummary(a, 'Room A. Nothing much.');
  await assert.rejects(agent.handle('send_command', { command: 'north' }), /second time/);
  assert.equal(mapper.current!.id, a);
  assert.deepEqual(painted, []);
  await search();
  await agent.handle('walk_to', { room_id: b });
  assert.equal(mapper.current!.id, b, 'walked on once searched twice');
  agent.setExploring(false);
  assert.deepEqual(painted, [], 'exploring paints no room pictures');
});

test('walk_to follows the map\'s route and stops at a step that goes wrong', async () => {
  try {
    const world = {
      A: { listed: ['north'], real: { north: 'B' } },
      B: { listed: ['south', 'east'], real: { south: 'A', east: 'C' } },
      C: { listed: ['west'], real: { west: 'B' } },
    };
    const { agent, mapper, where } = probeRig(world);
    const a = mapper.current!.id;
    await agent.handle('send_command', { command: 'n' });
    await agent.handle('send_command', { command: 'e' });
    const c = mapper.current!.id;
    await agent.handle('send_command', { command: 'w' });
    await agent.handle('send_command', { command: 's' });
    assert.equal(where(), 'A');
    const t = Date.now();
    const r = await agent.handle('walk_to', { room_id: c }) as { arrived: boolean; steps_taken: string[] };
    assert.equal(r.arrived, true);
    assert.deepEqual(r.steps_taken, ['north', 'east']);
    assert.equal(where(), 'C');
    assert.ok(Date.now() - t < 1000, 'steps go as soon as each reply is in');
    // the way back is blocked now: walk_to reports the failed step
    world.B.real = { east: 'C' } as typeof world.B.real;
    const back = await agent.handle('walk_to', { room_id: a }) as { arrived: boolean; problem?: string };
    assert.equal(back.arrived, false);
    assert.match(back.problem!, /didn't go where the map said/);
    await assert.rejects(agent.handle('walk_to', { room_id: 'nope' }), /No such room/);
  } finally { /* nothing to restore */ }
});

test('ask: "about" is dropped (Genesis would say it out loud), and the NPC is still recognised', async () => {
  assert.equal(fixAsk('ask dwarf about gold'), 'ask dwarf gold');
  assert.equal(fixAsk('ask old man about the church'), 'ask old man the church');
  assert.equal(fixAsk('ask dwarf quest'), 'ask dwarf quest');
  assert.equal(fixAsk('exa book about dwarves'), 'exa book about dwarves', 'only ask commands');
  assert.equal(talkTarget('ask dwarf quest'), 'dwarf');
  assert.equal(talkTarget('ask the librarian help'), 'librarian');
  assert.equal(talkTarget('ask 2 guard task'), 'guard');
  try {
    const sentCmds: string[] = [];
    const asked: string[] = [];
    const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
    const agent: Agent = new Agent({
      config: () => ({ ...cfg, minIntervalMs: 0, jitterMs: 0 }), promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
      mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
      send: cmd => { sentCmds.push(cmd); const id = mapper.noteCommand(cmd); setTimeout(() => { agent.onLine('The dwarf says: Gold? Ha!', false); mapper.feedLine('> ', true); }, 5); return id; },
      ask: async cmd => { asked.push(cmd); return 'once'; }, onState: () => {}, notice: () => {},
    });
    mapper.ev = { responded() {}, recovered() {}, notice() {}, closed: id => agent.onClosed(id) };
    const r = await agent.handle('send_command', { command: 'ask dwarf about gold' }) as { command: string; note?: string };
    assert.deepEqual(sentCmds, ['ask dwarf gold']);
    assert.deepEqual(asked, ['ask dwarf gold'], 'the Allow prompt shows what will really be sent');
    assert.match(r.note!, /never put "about"/);
  } finally { /* nothing to restore */ }
});

test('an unlisted action that leads somewhere tells Claude it found a hidden exit and how to get back', async () => {
  try {
    const { agent, mapper } = probeRig({
      A: { listed: ['south'], real: { 'enter waterfall': 'C' } },
      C: { listed: ['out'], real: { out: 'A' } },
    });
    const a = mapper.current!.id;
    const r = await agent.handle('send_command', { command: 'enter waterfall' }) as { hidden_exit?: string };
    assert.match(r.hidden_exit!, /hidden exit/);
    assert.ok(r.hidden_exit!.includes(a));
    assert.equal(mapper.data.rooms[a].exits['enter waterfall'], mapper.current!.id);
    const back = await agent.handle('send_command', { command: 'out' }) as { hidden_exit?: string };
    assert.equal(back.hidden_exit, undefined, 'a listed exit is just a move');
    assert.equal(mapper.current!.id, a);
  } finally { /* nothing to restore */ }
});

test('offer_chat_shortcut: checks the pattern and passes the player\'s answer back', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  const offered: string[][] = [];
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
    offerChatShortcut: async (pattern, example) => { offered.push([pattern, example]); return pattern === 'look' ? 'added' : 'declined'; },
  });
  await assert.rejects(agent.handle('offer_chat_shortcut', { pattern: '*' }), /one short game command/);
  await assert.rejects(agent.handle('offer_chat_shortcut', { pattern: '' }), /one short game command/);
  assert.equal((await agent.handle('offer_chat_shortcut', { pattern: 'Look' }) as { answer: string }).answer, 'added');
  assert.equal((await agent.handle('offer_chat_shortcut', { pattern: 'get *', example: 'get sword' }) as { answer: string }).answer, 'declined');
  assert.deepEqual(offered, [['look', 'look'], ['get *', 'get sword']]);
});

import { noteAsk, TALK_SETTLE } from '../src/renderer/agent';

test('noteAsk: names the NPC from the game\'s echo, however Claude addressed it, and spots silence', () => {
  const asked = new Map<string, Set<string>>();
  assert.deepEqual(noteAsk(asked, ['You ask Aralea: quest']), { npc: 'Aralea', topic: 'quest', silent: true });
  assert.deepEqual(noteAsk(asked, ['You ask Aralea: help', 'Aralea says: Ask me about the task.']), { npc: 'Aralea', topic: 'help', silent: false });
  assert.deepEqual(noteAsk(asked, ['> You ask the busy massive goblin: help', 'The busy massive goblin says: Leave.'])?.npc, 'busy massive goblin');
  assert.equal(noteAsk(asked, ['Who do you want to ask the question to?']), null);
  assert.deepEqual([...asked.get('Aralea')!], ['quest', 'help']);
});

test('set_room_summary waits until every NPC has been asked help, quest and task (once; then it goes through)', async () => {
  const quiet = TALK_SETTLE.quietMs;
  TALK_SETTLE.quietMs = 50;
  try {
    const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
    mapper.roomSeen({ name: 'Pub of Green Oaks', desc: 'A cosy pub.', exits: ['south'] });
    const config = { ...cfg, minIntervalMs: 0, jitterMs: 0, alwaysAllow: ['ask'] };
    let agent: Agent;
    const replies: Record<string, string[]> = {
      'ask elf quest': ['You ask Aralea: quest'],
      'ask aralea help': ['You ask Aralea: help'],
      'ask aralea task': ['You ask Aralea: task', 'Aralea says: I do have a task for you, if you are brave.'],
    };
    agent = new Agent({
      config: () => config, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
      mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
      send: cmd => {
        const id = mapper.noteCommand(cmd);
        setTimeout(() => { for (const l of replies[cmd] ?? ['What ?']) { agent.onLine(l, false); mapper.feedLine(l); } mapper.feedLine('> ', true); }, 10);
        return id;
      },
      ask: async () => 'once', onState: () => {}, notice: () => {},
    });
    mapper.ev = { responded() {}, recovered() {}, notice() {}, closed: id => agent.onClosed(id) };
    const r1 = await agent.handle('send_command', { command: 'ask elf quest' }) as Record<string, string>;
    assert.match(r1.no_answer, /didn't answer "quest"/);
    assert.match(r1.still_to_ask, /"help", "task"/);
    await agent.handle('send_command', { command: 'ask aralea help' });
    await assert.rejects(agent.handle('set_room_summary', { summary: 'A pub.', skipped: 'a bare test room with nothing named in it: no search needed; hall, pub, road: the room itself' }), /Aralea \(still to ask: task\)/);
    const r3 = await agent.handle('send_command', { command: 'ask aralea task' }) as Record<string, string>;
    assert.equal(r3.still_to_ask, undefined);
    assert.deepEqual(await agent.handle('set_room_summary', { summary: 'A pub. Aralea has a task.', skipped: 'a bare test room with nothing named in it: no search needed; hall, pub, road: the room itself' }), { ok: true, room: mapper.current!.id });
  } finally { TALK_SETTLE.quietMs = quiet; }
});

test('an NPC who really answers "help" isn\'t pushed for "quest" and "task" (and the write-up isn\'t held up for them)', async () => {
  const quiet = TALK_SETTLE.quietMs;
  TALK_SETTLE.quietMs = 50;
  try {
    const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
    mapper.roomSeen({ name: 'Road near Waymeet', desc: 'A road.', exits: ['east'] });
    const config = { ...cfg, alwaysAllow: ['ask'] };
    let agent: Agent;
    const replies: Record<string, string[]> = {
      'ask shirriffe orcs': ['You ask the shirriffe: orcs', "The hobbit says: I don't know what you mean."],
      'ask shirriffe help': ['You ask the shirriffe: help', 'The shirriffe howls: I was sent by the captain in Bree to investigate the orcs.'],
    };
    agent = new Agent({
      config: () => config, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
      mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
      send: cmd => {
        const id = mapper.noteCommand(cmd);
        setTimeout(() => { for (const l of replies[cmd] ?? ['What ?']) { agent.onLine(l, false); mapper.feedLine(l); } mapper.feedLine('> ', true); }, 10);
        return id;
      },
      ask: async () => 'once', onState: () => {}, notice: () => {},
    });
    mapper.ev = { responded() {}, recovered() {}, notice() {}, closed: id => agent.onClosed(id) };
    const r0 = await agent.handle('send_command', { command: 'ask shirriffe orcs' }) as Record<string, string>;
    assert.match(r0.still_to_ask, /"help", "quest", "task"/, '"I don\'t know what you mean" isn\'t an answer');
    await new Promise(res => setTimeout(res, Agent.BATCH_GAP_MS + 50));
    const r1 = await agent.handle('send_command', { command: 'ask shirriffe help' }) as Record<string, string>;
    assert.equal(r1.still_to_ask, undefined, 'he told his story: no more nudging');
    assert.deepEqual(await agent.handle('set_room_summary', { summary: 'A road. The shirriffe wants help with orcs.', skipped: 'a bare test room with nothing named in it: no search needed; hall, pub, road: the room itself' }), { ok: true, room: mapper.current!.id });
  } finally { TALK_SETTLE.quietMs = quiet; }
});

test('an NPC who really answers "help" isn\'t pushed for "quest" and "task" (and the write-up isn\'t held up for them)', async () => {
  const quiet = TALK_SETTLE.quietMs;
  TALK_SETTLE.quietMs = 50;
  try {
    const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
    mapper.roomSeen({ name: 'Road near Waymeet', desc: 'A road.', exits: ['east'] });
    const config = { ...cfg, alwaysAllow: ['ask'] };
    let agent: Agent;
    const replies: Record<string, string[]> = {
      'ask shirriffe orcs': ['You ask the shirriffe: orcs', "The hobbit says: I don't know what you mean."],
      'ask shirriffe help': ['You ask the shirriffe: help', 'The shirriffe howls: I was sent by the captain in Bree to investigate the orcs.'],
    };
    agent = new Agent({
      config: () => config, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
      mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
      send: cmd => {
        const id = mapper.noteCommand(cmd);
        setTimeout(() => { for (const l of replies[cmd] ?? ['What ?']) { agent.onLine(l, false); mapper.feedLine(l); } mapper.feedLine('> ', true); }, 10);
        return id;
      },
      ask: async () => 'once', onState: () => {}, notice: () => {},
    });
    mapper.ev = { responded() {}, recovered() {}, notice() {}, closed: id => agent.onClosed(id) };
    const r0 = await agent.handle('send_command', { command: 'ask shirriffe orcs' }) as Record<string, string>;
    assert.match(r0.still_to_ask, /"help", "quest", "task"/, '"I don\'t know what you mean" isn\'t an answer');
    await new Promise(res => setTimeout(res, Agent.BATCH_GAP_MS + 50));
    const r1 = await agent.handle('send_command', { command: 'ask shirriffe help' }) as Record<string, string>;
    assert.equal(r1.still_to_ask, undefined, 'he told his story: no more nudging');
    assert.deepEqual(await agent.handle('set_room_summary', { summary: 'A road. The shirriffe wants help with orcs.', skipped: 'a bare test room with nothing named in it: no search needed; hall, pub, road: the room itself' }), { ok: true, room: mapper.current!.id });
  } finally { TALK_SETTLE.quietMs = quiet; }
});

// ---------------------------------------------------------------- reading: content isn't an event; the pager is paged through

import { Transcriber } from '../src/renderer/transcript';
import { Library } from '../src/renderer/library';

/** A tiny game: each command gets scripted reply chunks; a chunk ending with a pager prompt waits for <cr>. */
function readingRig(script: Record<string, string[][]>) {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Stacks - guides and tutorials', desc: 'Old books line the shelves.', exits: ['east'] });
  const transcriber = new Transcriber(() => DEFAULT_SETTINGS.mapper.promptRegex, () => {});
  const library = new Library(null);
  const sent: string[] = [];
  const config = { ...cfg, minIntervalMs: 0, jitterMs: 0 };
  let pending: string[][] = [];
  let agent: Agent;
  const feed = (l: string, isPrompt = false) => { agent.onLine(l, isPrompt); transcriber.line(l, isPrompt); mapper.feedLine(l, isPrompt); };
  const deliver = () => {
    const chunk = pending.shift();
    if (!chunk) { feed('> ', true); return; }
    for (const l of chunk) if (!l.startsWith('-- More --')) feed(l);
    const last = chunk[chunk.length - 1];
    if (last.startsWith('-- More --')) feed(last, true); else feed('> ', true);
  };
  agent = new Agent({
    config: () => config, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: id => transcriber.forRoom(id), quests: () => quests, library: () => library,
    send: cmd => {
      sent.push(cmd);
      const id = mapper.noteCommand(cmd);
      transcriber.sent(id, cmd, 'claude', mapper.current, Object.keys(mapper.current?.exits ?? {}));
      if (cmd === '') setTimeout(deliver, 5);
      else if (cmd === 'q') { pending = []; setTimeout(() => feed('> ', true), 5); }
      else { pending = [...(script[cmd] ?? [['What ?']])]; setTimeout(deliver, 5); }
      return id;
    },
    ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  mapper.ev = { responded() {}, recovered() {}, notice() {}, closed: id => { agent.onClosed(id); transcriber.closed(id); } };
  return { agent, mapper, sent, transcriber, library, feed, script };
}

const MORE = (n: number, of: number) => `-- More -- ${n}/${of} -- (<cr> t b r n a <num> q x !<cmd> h ?) -- `;

test('a paged book is read in full in one call: no pause on its words, pager closed, one command counted, save_book gets every page', async () => {
  try {
    const book = 'read Getting Around In The World';
    const { agent, sent, mapper } = readingRig({ [book]: [
      ['You pick up the book titled "Getting Around In The World" and begin to read it:', '* Food', 'If you are exhausted, you can\'t move until you rest for some', 'time.', MORE(30, 90)],
      ['* Combat', 'When a monster hits you, you lose hit points.', MORE(60, 90)],
      ['* Finding company', 'The end.'],
    ] });
    const r = await agent.handle('send_command', { command: book }) as Record<string, string>;
    assert.equal(agent.status.state, 'idle', 'not paused by "if you are exhausted" or "a monster hits you"');
    assert.match(r.reply, /If you are exhausted[\s\S]*\* Combat[\s\S]*The end\./);
    assert.doesNotMatch(r.reply, /-- More --/);
    assert.match(r.pages, /^3 pages/);
    assert.deepEqual(sent, [book, '', '']);
    assert.equal(agent.pagerOpen, false);
    assert.equal((await agent.handle('status', {}) as { commands_used_in_room: number }).commands_used_in_room, 1, 'the pages cost nothing extra: one command');
    const saved = await agent.handle('save_book', { commands: [book], title: 'Getting Around In The World', domain: 'Sparkle', subject: 'Guides & Rules' }) as { book_id: string };
    const got = await agent.handle('get_book', { book_id: saved.book_id }) as { text: string };
    assert.match(got.text, /\* Food[\s\S]*\* Combat[\s\S]*The end\./, 'every page, not just the first');
    assert.ok(mapper.current);
  } finally { /* nothing to restore */ }
});

test('examining is content too: "its design tells you…" in a description doesn\'t pause', async () => {
  try {
    const { agent } = readingRig({ 'exa ship': [['The sloop is painted a bright green. Its elegant design tells you that it must be very swift.', 'Its elegant design tells you that it must be very swift.']] });
    const r = await agent.handle('send_command', { command: 'exa ship' }) as Record<string, string>;
    assert.equal(agent.status.state, 'idle');
    assert.match(r.reply, /very swift/);
  } finally { /* nothing to restore */ }
});

test('a real attack during a paged read still pauses Claude, and the pager is closed first', async () => {
  try {
    const book = 'read Tales';
    const { agent, sent, feed } = readingRig({ [book]: [['Once upon a time.', MORE(20, 60)], ['Page two.', MORE(40, 60)], ['The end.']] });
    // the attack arrives while the pager waits for a key (between pages): an event, not page text
    const origSend = (agent as any).d.send;
    let attacked = false;
    (agent as any).d.send = (cmd: string) => { const id = origSend(cmd); if (cmd === '' && !attacked) { attacked = true; setTimeout(() => feed('A big orc attacks you!'), 1); } return id; };
    const r = await agent.handle('send_command', { command: book }) as Record<string, string>;
    assert.equal(agent.status.state, 'paused');
    assert.match(agent.status.reason, /attacks you/);
    assert.equal(sent.at(-1), 'q', 'pager closed before handing back');
    assert.equal(agent.pagerOpen, false);
    assert.match(r.stopped, /paused/i);
  } finally { /* nothing to restore */ }
});

test('a pager left open from before is closed before the next command goes in', async () => {
  try {
    const { agent, sent, feed } = readingRig({ 'exa table': [['A dusty table.']] });
    feed(MORE(20, 80), true); // the player left a pager open
    const r = await agent.handle('send_command', { command: 'exa table' }) as Record<string, string>;
    assert.deepEqual(sent, ['q', 'exa table']);
    assert.match(r.pager_closed, /closed it/);
    assert.equal(r.reply, 'A dusty table.');
  } finally { /* nothing to restore */ }
});

import { EVENT_RES } from '../src/renderer/agent';
test('event lines: real attacks, tells and deaths count; book and description wording doesn\'t', () => {
  const isEvent = (l: string) => EVENT_RES.some(r => r.test(l));
  for (const l of ['The big orc hits you hard.', 'A huge troll attacks you!', 'Aralea tells you: meet me at the bar.', 'You are hit by an arrow.', 'You die.']) assert.ok(isEvent(l), l);
  for (const l of ['When a monster hits you, you lose hit points.', 'If you are exhausted, you can\'t move until you rest.', 'Its elegant design tells you that it must be very swift.',
    'The sloop is painted a bright green. Its elegant design tells you that it must be very swift.', 'If anyone attacks you, flee.']) assert.ok(!isEvent(l), l);
});

test('guiding: the player\'s own commands don\'t pause Claude; wait_for_player returns what they did and said', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Pub', desc: 'A pub.', exits: ['south'] });
  const offered: unknown[] = [];
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {}, offerQuests: q => offered.push(...q),
  });
  await assert.rejects(agent.handle('wait_for_player', {}), /only works while guiding/);
  agent.setGuiding(true);
  (agent as any).lastActiveAt = Date.now(); // Claude was just active: normally typing would pause it
  agent.playerTyped();
  assert.notEqual(agent.status.state, 'paused');
  const waiting = agent.handle('wait_for_player', { quiet_seconds: 2, timeout_seconds: 10 }) as Promise<any>;
  agent.playerCommand('ask aralea task');
  agent.onLine('You ask Aralea: task', false);
  agent.onLine('Aralea says: Bring me a sprig of icemoss.', false);
  const r = await waiting;
  assert.equal(r.player_did[0].command, 'ask aralea task');
  assert.match(r.player_did[0].game_reply, /icemoss/);
  const w2 = agent.handle('wait_for_player', { timeout_seconds: 10 }) as Promise<any>;
  agent.playerMessage('hint please');
  assert.deepEqual((await w2).player_said, ['hint please']);
  agent.setGuiding(false);
  assert.equal(agent.playerMessage('x'), false);
});

test('offer_quests: checks the ids and hands the cards to the chat', async () => {
  const qb = new QuestBook(null);
  qb.save({ zone: 'Sparkle', number: '1', name: 'Orc Figurine' });
  const offered: any[] = [];
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => new Mapper(null, DEFAULT_SETTINGS.mapper), search: () => [], transcript: () => [], quests: () => qb,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {}, offerQuests: q => offered.push(...q),
  });
  await assert.rejects(agent.handle('offer_quests', { quests: [{ quest_id: 'nope', why: 'x', start: 'y' }] }), /No quest/);
  await agent.handle('offer_quests', { quests: [{ quest_id: 'sparkle-1', why: 'The orc told us where she lost it.', start: 'Orc family\'s home (12 steps)', confidence: 'high' }] });
  assert.deepEqual(offered.map(o => [o.quest_id, o.title, o.confidence]), [['sparkle-1', 'Orc Figurine', 'high']]);
});

import { MapSearch } from '../src/renderer/search';
test('guiding: what an NPC just told the player is looked up on the map (already_known), with the way there', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Small living cave', desc: 'A goblin home.', exits: ['north'] });
  const cave = mapper.current!;
  mapper.noteCommand('north'); mapper.roomSeen({ name: 'Lake path', desc: 'A path along the underground lake.', exits: ['south'] });
  const lake = mapper.current!;
  mapper.setSummary(lake.id, 'Lake path. Vegetation: grass, wet moss and the odd small flower growing in crevices by the shore.');
  for (let i = 0; i < 40; i++) mapper.data.rooms[`f${i}`] = { id: `f${i}`, name: `Tunnel ${i}`, desc: 'A dark tunnel with black rock and water dripping.', exits: {}, x: 50 + i, y: 50, z: 0, sig: `f${i}`, visits: 1, summary: 'A black tunnel; you need light to find your way.' };
  mapper.link(cave.id, 'north', lake.id);
  mapper.setCurrent(cave.id);
  const search = new MapSearch(() => mapper.data, () => []);
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: (q, n) => search.search(q, n), keyTerms: (t, n, x) => search.keyTerms(t, n, x), transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  agent.setGuiding(true);
  // locate_clue: Dima's words, heard in his cave, point at the lake path
  const clue = await agent.handle('locate_clue', { text: 'The black lotus is a very rare flower, and it needs lots of water. With some luck, you might be able to find one near the lake.' }) as any;
  assert.equal(clue.rooms[0].room, 'Lake path');
  assert.ok(!clue.searched_for.includes('need'));
  const w = agent.handle('wait_for_player', { quiet_seconds: 2, timeout_seconds: 10 }) as Promise<any>;
  agent.playerCommand('ask dima flower');
  agent.onLine('You ask Dima: flower', false);
  agent.onLine('Dima says: The black lotus is a very rare flower, and it needs lots of water. With some luck, you might be able to find one near the lake.', false);
  const r = await w;
  assert.equal(r.already_known[0].room, 'Lake path');
  assert.equal(r.already_known[0].steps_away, 1);
});

test('guiding: Claude must tell the player something before it watches them again', async () => {
  let spoke = false;
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => new Mapper(null, DEFAULT_SETTINGS.mapper), search: () => [], transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
    spokeSinceWatch: () => spoke, startedWatching: () => { spoke = false; },
  });
  agent.setGuiding(true);
  await assert.rejects(agent.handle('wait_for_player', { timeout_seconds: 10 }), /guide_step/);
  spoke = true;
  const w = agent.handle('wait_for_player', { timeout_seconds: 10 }) as Promise<any>;
  assert.equal(spoke, false, 'reset when watching starts');
  agent.playerMessage('ok');
  await w;
  await assert.rejects(agent.handle('wait_for_player', { timeout_seconds: 10 }), /guide_step/, 'and again next time');
});

test('guide_step: walks the player to the step\'s room first, then shows the step, then watches', async () => {
  try {
    const world = { A: { listed: ['north'], real: { north: 'B' } }, B: { listed: ['south', 'east'], real: { south: 'A', east: 'C' } }, C: { listed: ['west'], real: { west: 'B' } } };
    const { agent, mapper, where } = probeRig(world);
    const a = mapper.current!.id;
    await agent.handle('send_command', { command: 'n' }); await agent.handle('send_command', { command: 'e' });
    const c = mapper.current!.id;
    await agent.handle('send_command', { command: 'w' }); await agent.handle('send_command', { command: 's' });
    assert.equal(mapper.current!.id, a);
    const order: string[] = [];
    (agent as any).d.sayToPlayer = (t: string) => order.push(`say:${t}@${where()}`);
    agent.setGuiding(true);
    await assert.rejects(agent.handle('send_command', { command: 'search water' }), /you don't send game commands/);
    await assert.rejects(agent.handle('guide_step', {}), /say is empty/);
    const step = agent.handle('guide_step', { say: 'Climb down from here and get the lotus.', go_to_room_id: c, timeout_seconds: 10, quiet_seconds: 2 }) as Promise<any>;
    await new Promise(r => setTimeout(r, 200));
    assert.deepEqual(order, ['say:Climb down from here and get the lotus.@C'], 'shown only after arriving');
    agent.playerCommand('climb down');
    agent.onLine('You climb down the ropes.', false);
    const r = await step;
    assert.match(r.walked, /^walked them to /);
    assert.equal(r.player_did[0].command, 'climb down');
  } finally { /* nothing to restore */ }
});

test('take_wheel: the player can hand Claude the wheel while guiding; a step or the player typing takes it back', async () => {
  try {
    const { agent } = probeRig({ A: { listed: ['north'], real: {} } });
    (agent as any).d.sayToPlayer = () => {};
    agent.setGuiding(true);
    await assert.rejects(agent.handle('take_wheel', { task: 'play darts' }), /Only the player can hand you the wheel/);
    assert.equal(agent.playerMessage('you play the darts for me'), true);
    await assert.rejects(agent.handle('take_wheel', {}), /task is empty/);
    await agent.handle('take_wheel', { task: 'play darts' });
    await agent.handle('send_command', { command: 'exa board' });
    // giving the next step hands it back
    const step = agent.handle('guide_step', { say: 'Your turn: read the sign.', timeout_seconds: 10 }) as Promise<any>;
    await new Promise(r => setTimeout(r, 50));
    await assert.rejects(agent.handle('send_command', { command: 'exa board' }), /you don't send game commands/);
    agent.playerCommand('read sign'); agent.playerTyped();
    await step;
    // a message sent while Claude was busy still counts after the step
    agent.playerMessage('read all the signs for me');
    const step2 = await agent.handle('guide_step', { say: 'Hang on.', timeout_seconds: 10 }) as any;
    assert.deepEqual(step2.player_said, ['read all the signs for me']);
    await agent.handle('take_wheel', { task: 'read the signs' });
    agent.playerCommand('n'); agent.playerTyped(); // the player types: wheel back
    await assert.rejects(agent.handle('send_command', { command: 'read sign' }), /you don't send game commands/);
  } finally { /* nothing to restore */ }
});

test('test_exits: goes through every listed exit the map hasn\'t linked and comes back; nearest_unexplored lists rooms with untested exits', async () => {
  try {
    const world = {
      A: { listed: ['north', 'east', 'west'], real: { north: 'B', east: 'C' } },
      B: { listed: ['south'], real: { south: 'A' } },
      C: { listed: ['west', 'north'], real: { west: 'A' } },
    };
    const { agent, mapper } = probeRig(world);
    const a = mapper.current!.id;
    const before = await agent.handle('nearest_unexplored', {}) as any;
    assert.deepEqual(before.here.untested_exits, ['north', 'east', 'west']);
    const r = await agent.handle('test_exits', {}) as any;
    assert.equal(mapper.current!.id, a, 'back where it started');
    const A = mapper.data.rooms[a];
    assert.ok(A.exits.north && A.exits.east, 'north and east are linked now');
    assert.equal(A.exits.west, null);
    assert.ok(A.blocked?.west, 'west refused: marked, not left untested');
    assert.equal(r.tested.length, 3);
    assert.equal(r.still_untested, undefined);
    const after = await agent.handle('nearest_unexplored', {}) as any;
    assert.deepEqual(after.here.untested_exits, []);
    assert.ok(after.rooms.some((x: any) => x.untested_exits === 1), 'the east room still has its north exit to test');
    assert.deepEqual((await agent.handle('test_exits', {}) as any).tested, []);
  } finally { /* nothing to restore */ }
});

test('test_exits: a room that lists no exits at all (the cave) is left by the way you came in, not "stuck"', async () => {
  try {
    const world = {
      A: { listed: ['southeast', 'west'], real: { southeast: 'B', west: 'C' } },
      B: { listed: [], real: { northwest: 'A' } }, // "To the northwest is the exit to this cave system." and no exits line
      C: { listed: ['east'], real: { east: 'A' } },
    };
    const { agent, mapper } = probeRig(world);
    const a = mapper.current!.id;
    const r = await agent.handle('test_exits', {}) as any;
    assert.equal(r.stuck, undefined);
    assert.equal(mapper.current!.id, a, 'back where it started');
    const B = mapper.data.rooms[mapper.data.rooms[a].exits.southeast!];
    assert.equal(B.exits.northwest, a, 'the way out of the cave is on the map now');
    assert.deepEqual(B.hidden, ['northwest'], 'as a non-obvious exit');
    assert.equal(r.tested.length, 2, 'and it went on to test west');
  } finally { /* nothing to restore */ }
});

test('buy is allowed (ship tickets), including for settings saved before', () => {
  assert.equal(classify('buy ticket', cfg).kind, 'allow');
  const up = migrateAgent({ ...cfg, rulesVersion: 5, denyVerbs: ['kill', 'buy', 'sell'], allowVerbs: ['look'] });
  assert.deepEqual(up.denyVerbs, ['kill', 'sell']);
  assert.ok(up.allowVerbs.includes('buy'));
  assert.equal(classify('buy ticket', up).kind, 'allow');
});

test('exploring: a one-room shop gets no "fold it" note; a second room inside does, naming the first', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Market street', desc: 'A busy street under the open sky.', exits: ['north', 'east'] });
  let next: { name: string; desc: string; exits: string[] } | null = null;
  const agent: Agent = new Agent({
    config: () => ({ ...cfg, minIntervalMs: 0, jitterMs: 0 }), promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: cmd => {
      const id = mapper.noteCommand(cmd);
      const room = next!;
      setTimeout(() => { mapper.roomSeen(room, cmd); agent.onLine(room.desc, false); mapper.feedLine('> ', true); }, 5);
      return id;
    },
    ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  mapper.ev = { responded() {}, recovered() {}, notice() {}, closed: id => agent.onClosed(id) };
  agent.setExploring(true);
  const step = (c: string, room: { name: string; desc: string; exits: string[] }) => { next = room; return agent.handle('send_command', { command: c }) as Promise<any>; };
  // into a shop: one room, nothing further in
  const shop = await step('north', { name: 'The general store', desc: 'You are inside a small shop.', exits: ['south'] });
  assert.ok(shop.moved, 'walked in');
  assert.equal(shop.inside, undefined, 'a one-room shop stays on the outer map: no note at the door');
  await step('south', { name: 'Market street', desc: 'A busy street under the open sky.', exits: ['north', 'east'] });
  // into a house with a back room
  const hall = await step('east', { name: 'Inside the house', desc: 'You are inside a tall house.', exits: ['west', 'north'] });
  assert.equal(hall.inside, undefined, 'no note at the door either');
  const first = mapper.current!.id;
  const back = await step('north', { name: 'Back room of the house', desc: 'A small room inside the house.', exits: ['south'] });
  assert.match(back.inside, new RegExp(`room_ids \\["${first}"\\]`), 'the second room inside: fold, from the first');
  agent.setExploring(false);
});

test('make_submap: only while exploring; folds the room you are in (the first room inside)', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Village lane', desc: 'A lane between cottages.', exits: ['north'] });
  const lane = mapper.current!;
  mapper.roomSeen({ name: 'Inside the cottage', desc: 'You are inside a small cottage.', exits: ['south', 'up'] }, 'north');
  const inside = mapper.current!;
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  await assert.rejects(agent.handle('make_submap', {}), /only works while exploring/);
  agent.setExploring(true);
  const r = await agent.handle('make_submap', { name: 'The cottage' }) as any;
  assert.equal(r.sub_map, 'The cottage');
  assert.equal(mapper.zone(mapper.data.rooms[inside.id].zone)!.kind, 'interior');
  assert.equal(mapper.data.rooms[lane.id].zone, mapper.zone(mapper.data.rooms[inside.id].zone)!.parent);
  assert.deepEqual(r.ways_in, [{ from_room_id: lane.id, exit: 'north' }]);
  agent.setExploring(false);
  await assert.rejects(agent.handle('make_submap', { room_ids: [lane.id] }), /only works while exploring/);
});

test('batch stoppers: the one addressed is gone, left or won\'t talk; arrivals and scenery don\'t count', () => {
  assert.equal(commandTarget('ask hobbit quest'), 'hobbit');
  assert.equal(commandTarget('exa old man'), 'man');
  assert.equal(commandTarget('give pie to mayor'), 'mayor');
  assert.equal(commandTarget('exa case'), 'case');
  assert.equal(commandTarget('glance'), undefined);
  const why = (cmd: string, ...lines: string[]) => batchStoppers(cmd, lines).map(s => s.target ?? '*');
  assert.deepEqual(why('ask hobbit quest', 'You find no such living creature.'), ['hobbit']);
  assert.deepEqual(why('exa spinster', 'There is no spinster here.'), ['spinster']);
  assert.deepEqual(why('ask mayor help', 'The mayor waves you away impatiently.'), ['mayor']);
  assert.deepEqual(why('ask mayor help', 'The fat mayor says: I have no time for you, go away!'), ['mayor']);
  assert.deepEqual(why('ask hobbit task', 'The hobbit mumbles something.', 'The old hobbit leaves north.'), ['hobbit']);
  assert.deepEqual(why('exa fence', 'A rickety fence.', 'The shy hobbit storms off.'), ['hobbit'], 'someone leaving during any command');
  assert.deepEqual(why('ask hobbit quest', 'The hobbit says: A quest? Find my pie!'), [], 'a real answer');
  assert.deepEqual(why('exa road', 'The road leaves the village to the north.'), [], 'scenery is not someone leaving');
  assert.deepEqual(why('look', 'The old hobbit walks in.'), [], 'arriving is not leaving');
  assert.deepEqual(why('ask hobbit pie', 'The hobbit shrugs.'), [], 'no answer to one word isn\'t refusing to talk');
  assert.deepEqual(batchStoppers('exa fence', [], true).map(s => s.target ?? '*'), ['*'], 'moved by something else: everything stops');
});

test('a batch is cut short when a reply derails it; a later, considered command goes through', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Bag End', desc: 'A smial.', exits: ['out'] });
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  const sent: string[] = [];
  const replies: Record<string, string> = { 'ask hobbit quest': 'The hobbit says: Bother! Not now.\nThe hobbit leaves out.' };
  (agent as any).sendCommand = async (c: string) => { sent.push(c); return { command: c, reply: replies[c] ?? 'Ok.' }; };
  const go = (c: string) => agent.handle('send_command', { command: c }) as Promise<any>;
  // sent in one go: each arrives as the one before returns
  const r1 = await go('ask hobbit quest');
  assert.match(r1.batch, /hobbit/);
  const r2 = await go('exa hobbit');
  assert.match(r2.skipped, /Not sent: "hobbit" left/);
  const r3 = await go('exa table');
  assert.equal(r3.reply, 'Ok.', 'not about the hobbit: still sent');
  const r4 = await go('ask hobbit task');
  assert.ok(r4.skipped, 'still the same batch');
  assert.deepEqual(sent, ['ask hobbit quest', 'exa table']);
  // Claude read the replies (a pause longer than a batch's) and decides to try again: sent
  await new Promise(r => setTimeout(r, Agent.BATCH_GAP_MS + 50));
  const r5 = await go('ask hobbit help');
  assert.equal(r5.reply, 'Ok.');
});

test('Claude types each command at a person\'s speed before it goes out (ship moves at once)', async () => {
  Agent.TYPING_SCALE = 0.1; // a tenth of real time
  try {
    const { agent, sent } = probeRig({ A: { listed: ['north'], real: {} } }, { typingWpm: 40 });
    const t0 = Date.now();
    await agent.handle('send_command', { command: 'exa hobbit' }); // 11 keys at 0.3 s = 3.3 s (×0.1)
    const took = Date.now() - t0;
    assert.ok(took >= 270 && took < 900, `exa hobbit took ${took} ms at a tenth of real time`);
    assert.deepEqual(sent, ['exa hobbit']);
    const t1 = Date.now();
    await agent.handle('send_command', { command: 'n' }); // 2 keys: 0.6 s (×0.1)
    assert.ok(Date.now() - t1 < took, 'a short command is quicker to type');
  } finally { Agent.TYPING_SCALE = 0; }
});

test('Claude going through an exit that opens only after an action does that first (no Allow needed for it)', async () => {
  const { agent, sent, mapper } = probeRig({ A: { listed: ['north'], real: { north: 'B' } }, B: { listed: ['south'], real: { south: 'A' } } }) as any;
  mapper.setPrereq(mapper.current!.id, 'north', ['pull leather-bound book']);
  const r = await agent.handle('send_command', { command: 'n' }) as any;
  assert.deepEqual(sent, ['pull leather-bound book', 'n']);
  assert.match(r.opened_with, /pull leather-bound book/);
});

test('rooms marked dangerous: Claude never steps in and routes around them', async () => {
  // A - B - C in a line, and A - D - C round the other way; B is dangerous
  const world = {
    A: { listed: ['east', 'south'], real: { east: 'B', south: 'D' } },
    B: { listed: ['west', 'east'], real: { west: 'A', east: 'C' } },
    C: { listed: ['west', 'south'], real: { west: 'B', south: 'E' } },
    D: { listed: ['north', 'east'], real: { north: 'A', east: 'E' } },
    E: { listed: ['west', 'north'], real: { west: 'D', north: 'C' } },
  };
  const { agent, sent, mapper } = probeRig(world) as any;
  const a = mapper.current!.id;
  // map it all by walking (as the player)
  for (const c of ['e', 'e', 's', 'w', 'n']) await agent.handle('send_command', { command: c });
  const ids = (name: string) => Object.values(mapper.data.rooms as Record<string, any>).find((r: any) => r.name.startsWith(`Room ${name}`))!.id;
  assert.equal(mapper.current!.id, a);
  mapper.setDangerous([ids('B')], true);
  sent.length = 0;
  await assert.rejects(agent.handle('send_command', { command: 'e' }), /marked as dangerous/);
  assert.deepEqual(sent, [], 'not sent');
  const r = await agent.handle('walk_to', { room_id: ids('C') }) as any;
  assert.equal(r.arrived, true);
  assert.deepEqual(sent, ['s', 'e', 'n'], 'round the other way');
  await assert.rejects(agent.handle('walk_to', { room_id: ids('B') }), /dangerous/);
  const near = await agent.handle('nearest_unexplored', {}) as any;
  assert.ok(!JSON.stringify(near).includes(ids('B')));
});

test('one question at a time: a question to the same NPC sent in the same go as the last one is not sent', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Road', desc: 'A road.', exits: ['east'] });
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  const sent: string[] = [];
  (agent as any).sendCommand = async (c: string) => { sent.push(c); return { command: c, reply: 'The shirriffe howls: I was sent by the captain in Bree.' }; };
  const go = (c: string) => agent.handle('send_command', { command: c }) as Promise<any>;
  await go('exa shirriffe');
  await go('ask shirriffe help'); // after an exa in the same go: fine
  const r = await go('ask shirriffe quest');
  assert.match(r.skipped, /one question at a time/);
  assert.match((await go('ask shirriffe letter')).skipped, /one question at a time/);
  assert.deepEqual(sent, ['exa shirriffe', 'ask shirriffe help']);
  await new Promise(res => setTimeout(res, Agent.BATCH_GAP_MS + 50)); // Claude read the answer
  await go('ask shirriffe orcs');
  assert.deepEqual(sent.at(-1), 'ask shirriffe orcs');
});

test('Stop while exploring: Claude finishes the room it is in, can\'t leave it, and clicking again takes the stop back', async () => {
  const world = { A: { listed: ['east'], real: { east: 'B' } }, B: { listed: ['west'], real: { west: 'A' } } };
  const { agent } = probeRig(world) as any;
  agent.setStopAfterRoom(true);
  const r1 = await agent.handle('send_command', { command: 'exa floor' });
  assert.match(r1.stop_requested, /finish describing the room you are in/);
  await agent.handle('send_command', { command: 'exa wall' }); // still in the room: fine
  await assert.rejects(agent.handle('send_command', { command: 'e' }), /Stopping: the player pressed Stop/);
  await assert.rejects(agent.handle('nearest_unexplored', {}), /Stopping/);
  agent.setStopAfterRoom(false); // clicked "Stopping": carry on
  const r2 = await agent.handle('send_command', { command: 'e' });
  assert.match(r2.carry_on, /Carry on exploring/);
  agent.setStopAfterRoom(false, true);
});

test('Claude\'s move refused where the map knows a fallback: ScottMud knocks and carries on', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Outside the gate', desc: 'A closed gate.', exits: ['east', 'west'] });
  const gate = mapper.current!;
  mapper.roomSeen({ name: 'Inside the gate', desc: 'Bree.', exits: ['west'] }, 'east');
  const inside = mapper.current!;
  mapper.roomSeen({ name: 'Outside the gate', desc: 'A closed gate.', exits: ['east', 'west'] }, 'west');
  mapper.setFallback(gate.id, 'east', ['knock']);
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  const sent: string[] = [];
  (agent as any).sendCommand = async (c: string) => {
    sent.push(c);
    if (c === 'knock') { mapper.roomSeen({ name: 'Inside the gate', desc: 'Bree.', exits: ['west'] }, 'east'); return { command: c, reply: 'You knock. The gatekeeper lets you in.' }; }
    return { command: c, reply: 'The gate is closed. Knock, if you must.' };
  };
  const r = await agent.handle('send_command', { command: 'e' }) as any;
  assert.deepEqual(sent, ['e', 'knock']);
  assert.equal(mapper.current!.id, inside.id);
  assert.match(r.fallback_used, /knock/);
});

test('suggested quests: nearest to Scar first (list_quests and the cards shown), unknown places last', async () => {
  const qb = new QuestBook(null);
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'Square', desc: 'The square.', exits: ['east'] });
  const sq = mapper.current!;
  mapper.roomSeen({ name: 'Lane', desc: 'A lane.', exits: ['west', 'east'] }, 'east');
  const lane = mapper.current!;
  mapper.roomSeen({ name: 'Far end', desc: 'The far end.', exits: ['west'] }, 'east');
  const far = mapper.current!;
  mapper.roomSeen({ name: 'Lane', desc: 'A lane.', exits: ['west', 'east'] }, 'west');
  mapper.roomSeen({ name: 'Square', desc: 'The square.', exits: ['east'] }, 'west');
  assert.equal(mapper.current!.id, sq.id);
  const offered: any[] = [];
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => qb,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {}, offerQuests: q => offered.push(...q),
  });
  for (const [n, name] of [['1', 'Far quest'], ['2', 'Near quest'], ['3', 'Nowhere quest']] as const) qb.save({ zone: 'Sparkle', number: n, name });
  await agent.handle('add_quest_lead', { quest_id: 'sparkle-1', kind: 'room', text: 'at the far end', room_id: far.id, evidence: 'x' });
  await agent.handle('add_quest_lead', { quest_id: 'sparkle-2', kind: 'room', text: 'in the lane', room_id: lane.id, evidence: 'x' });
  const l = await agent.handle('list_quests', { status: 'open' }) as any;
  assert.deepEqual(l.quests.map((q: any) => [q.quest_id, q.steps_away]).slice(0, 2), [['sparkle-2', 1], ['sparkle-1', 2]]);
  assert.equal(l.quests[2].quest_id, 'sparkle-3');
  // Claude offers them in another order: shown nearest first
  await agent.handle('offer_quests', { quests: [
    { quest_id: 'sparkle-3', why: 'a', start: 'unknown' }, { quest_id: 'sparkle-1', why: 'b', start: 'Far end' }, { quest_id: 'sparkle-2', why: 'c', start: 'Lane' },
  ] });
  assert.deepEqual(offered.map(o => o.quest_id), ['sparkle-2', 'sparkle-1', 'sparkle-3']);
  assert.equal(offered[0].start, 'Lane (1 step)');
});

test('quest completions: the game text around a solve is kept with the quest, without the walking', async () => {
  const { completionText } = await import('../src/renderer/completion');
  const text = completionText([
    { cmd: 'w' }, { line: 'A long room description.' }, { line: 'There are two obvious exits: east and west.' }, { line: 'Carlsan.' },
    { cmd: 'give special to carlsan' }, { line: 'You give a special brew to Carlsan.' },
    { line: 'Carlsan howls: The password is mellon.' }, { line: 'You feel more experienced!' },
    { cmd: 'stats' }, { line: 'You are a weak goblin.' },
  ]);
  assert.ok(!text.includes('long room description'));
  assert.ok(text.includes('> give special to carlsan'));
  assert.ok(text.includes('The password is mellon.'));
  assert.ok(!text.includes('weak goblin'));
  const { QuestBook } = await import('../src/renderer/quests');
  const qb = new QuestBook(null);
  qb.save({ zone: 'Sparkle', number: '34', name: 'Special Brew' });
  const c = qb.addCompletion({ at: new Date().toISOString(), text, questId: 'sparkle-34', how: 'live' });
  assert.equal(qb.get('sparkle-34')!.status, 'solved');
  assert.deepEqual(qb.completionsFor('sparkle-34').map(x => x.id), [c.id]);
  assert.equal(qb.search('mellon')[0]?.quest.id, 'sparkle-34', 'the quest search finds words from its solve');
  assert.equal(qb.searchCompletions('password mellon')[0]?.id, c.id);
  // the same moment again (from the logs): not kept twice
  qb.addCompletion({ at: new Date(Date.parse(c.at) + 3000).toISOString(), text, how: 'log' });
  assert.equal(qb.completions.length, 1);
});

test('attack lines (the alarm) are told apart from other interruptions', async () => {
  const { isAttackLine } = await import('../src/renderer/agent');
  assert.ok(isAttackLine('The big orc hits you hard.'));
  assert.ok(isAttackLine('> The ferocious badger bites you.'));
  assert.ok(isAttackLine('You are attacked by a goblin!'));
  assert.ok(isAttackLine('You panic and flee south.'));
  assert.ok(!isAttackLine('Bob tells you: hello there'));
  assert.ok(!isAttackLine('When a monster hits you, you lose health.'));
  // a fight that opens with a miss is a fight (std/combat/cbase.c), and a teammate's fight isn't his
  assert.ok(isAttackLine('The fierce male orc strikes at your legs with his right foot, but you easily dodge his attack.'));
  assert.ok(isAttackLine('The dirty guard cuts your left arm with his blood-stained halberd.'));
  assert.ok(!isAttackLine("The malevolent red-eyed orc swings at Drorik's legs with his long bastard sword, but Drorik deftly twists away from the attack."));
  assert.ok(!isAttackLine('The uplifting melody astoundingly refreshes your body and soul.'));
});

test('set_room_summary: a room nothing was examined in is not described yet', async () => {
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  mapper.roomSeen({ name: 'A square', desc: 'A tall statue of a king stands by a fountain with a bronze plaque.', exits: ['north'] });
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  await assert.rejects(agent.handle('set_room_summary', { summary: 'A square with a statue.' }), /Still to do: .*statue.*search here/s);
});

test('inquiry: what examining a thing names in turn has to be examined too', async () => {
  const { stillToDo, nounsIn } = await import('../src/renderer/inquiry');
  assert.deepEqual(nounsIn('A tall statue of a king stands by a fountain. The sun shines.'), ['statue', 'king', 'fountain']);
  const e = (cmd: string, reply = '') => ({ roomId: 'r', roomName: 'Square', at: '', by: 'claude', cmd, reply }) as any;
  const left = stillToDo('A tall statue of a king stands by a fountain.', [e('exa statue', 'The statue holds a sword with runes on its blade.'), e('exa king'), e('exa fountain'), e('search here')], ['grim male guard']);
  assert.deepEqual(left.nouns.sort(), ['blade', 'runes', 'sword']);
  assert.deepEqual(left.people, ['grim male guard']);
  const done = stillToDo('A tall statue of a king stands by a fountain.', [e('exa statue', 'The statue holds a sword with runes on its blade.'), e('exa king'), e('exa fountain'), e('exa sword'), e('read runes'), e('exa blade'), e('search here'), e('exa guard')], ['grim male guard']);
  assert.deepEqual(done, { nouns: [], searched: true, people: [], unasked: ['grim male guard'], unintroduced: ['grim male guard'] }, 'examined but not yet asked');
  const met = stillToDo('A tall statue of a king stands by a fountain.', [e('exa statue', 'The statue holds a sword with runes on its blade.'), e('exa king'), e('exa fountain'), e('exa sword'), e('read runes'), e('exa blade'), e('search here'), e('exa guard'), e('introduce myself to grim guard')], ['grim male guard']);
  assert.deepEqual(met.unintroduced, [], 'introduced to that one NPC');
  assert.deepEqual(stillToDo('', [e('search here'), e('exa guard')], ['grim male guard'], '', [], ['grim male guard']).unintroduced, [], 'the Codex has their name already');
});

test('inquiry: what an open quest asks you to get, by name', async () => {
  const { wantedThings } = await import('../src/renderer/inquiry');
  const q = { status: 'in_progress', hints: [], leads: [{ kind: 'step', text: 'Next he wants a black diamond as a bride price.', evidence: 'Dima says: If you could find one and give it to Marina…' }] };
  assert.deepEqual(wantedThings(q), ['black diamond']);
  assert.deepEqual(wantedThings({ ...q, status: 'solved' }), []);
});

test('transcript: an NPC talking unprompted is kept with the room, once', async () => {
  const { Transcriber } = await import('../src/renderer/transcript');
  const saved: any[] = [];
  const t = new Transcriber(() => '^> ', e => saved.push(e));
  const room = { id: 'pier', name: 'Landing street' };
  assert.ok(t.overheard(room, 'The brawny salty seadog says: Many a treasure lost in the great reef in Branchala Bay!'));
  assert.equal(t.overheard(room, 'The brawny salty seadog says: Many a treasure lost in the great reef in Branchala Bay!'), null, 'idle chatter repeats: kept once');
  assert.equal(t.evidence.length, 1);
  assert.equal(saved[0].cmd, '(overheard)');
});

test('a hint only reads: game commands and walking are refused; the hint sees his own commands among the game text', async () => {
  const agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => new Mapper(null, DEFAULT_SETTINGS.mapper), search: () => [], transcript: () => [], quests: () => quests,
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  agent.setHinting(true);
  await assert.rejects(agent.handle('send_command', { command: 'look' }), /This is a hint/);
  await assert.rejects(agent.handle('walk_to', { room_id: 'x' }), /This is a hint/);
  agent.playerCommand('ask boy quest');
  agent.onLine('The boy says: Find my lost puppy!', false);
  assert.deepEqual(agent.recentLines(2), ['> ask boy quest', 'The boy says: Find my lost puppy!']);
  agent.setHinting(false);
});

test('map placement: a tent put straight under its track room, and "d"/"u" then send its exits; no portals', async () => {
  const { Mapper, specialExitFor } = await import('../src/renderer/mapper');
  const mapper = new Mapper(null, DEFAULT_SETTINGS.mapper);
  const say = (...ls: string[]) => { for (const l of ls) mapper.feedLine(l); mapper.feedLine('> ', true); };
  say('A track near the Sarn Ford.', 'A track runs through the camp. Scattered about are large tents.', 'There are two obvious exits: north and east.');
  const track = mapper.current!;
  mapper.noteCommand('enter tent'); say('Inside an orc tent.', 'This tent is dirty.', 'There is one obvious exit: out.');
  const tent = mapper.current!;
  mapper.noteCommand('out'); say('A track near the Sarn Ford.', 'A track runs through the camp. Scattered about are large tents.', 'There are two obvious exits: north and east.');
  assert.equal(mapper.current?.id, track.id);
  assert.equal(track.exits['enter tent'], tent.id);
  assert.equal(tent.exits.out, track.id);
  const agent: Agent = new Agent({
    config: () => cfg, promptRegex: () => DEFAULT_SETTINGS.mapper.promptRegex, connected: () => true, passwordMode: () => false,
    mapper: () => mapper, search: () => [], transcript: () => [], quests: () => new QuestBook(null, () => {}),
    send: () => -1, ask: async () => 'once', onState: () => {}, notice: () => {},
  });
  // what Claude sees: where the rooms are
  const info = await agent.handle('get_room', { room_id: track.id }) as { at: { x: number; y: number; level: number }; exit_rooms: Record<string, { room_id: string; lies: string }> };
  assert.deepEqual(info.at, { x: track.x, y: track.y, level: track.z });
  assert.equal(info.exit_rooms['enter tent'].room_id, tent.id);
  assert.notEqual(info.exit_rooms['enter tent'].lies, 'directly below');
  // put it straight under the track
  const r = await agent.handle('place_room', { room_id: tent.id, beside: track.id, direction: 'down' }) as { at: { x: number; y: number; level: number }; typed: string };
  assert.deepEqual(r.at, { x: track.x, y: track.y, level: track.z - 1 });
  assert.match(r.typed, /typing "down" .* sends "enter tent"/);
  assert.equal((await agent.handle('get_room', { room_id: track.id }) as { exit_rooms: Record<string, { lies: string }> }).exit_rooms['enter tent'].lies, 'directly below');
  // typing the direction sends the exit
  assert.equal(specialExitFor(mapper.data.rooms[track.id], 'd', mapper.data.rooms), 'enter tent');
  assert.equal(specialExitFor(mapper.data.rooms[tent.id], 'u', mapper.data.rooms), 'out');
  assert.deepEqual((await agent.handle('get_room', { room_id: track.id }) as { typed_directions: Record<string, string> }).typed_directions, { down: 'enter tent' });
  assert.deepEqual((await agent.handle('get_room', { room_id: tent.id }) as { typed_directions: Record<string, string> }).typed_directions, { up: 'out' });
  // a square that's taken is refused; portals can't be made
  await assert.rejects(agent.handle('place_room', { room_id: tent.id, beside: tent.id, direction: 'down' }), /beside itself/);
  await assert.rejects(agent.handle('add_portal', { from_room: track.id, command: 'enter tent', to_room: tent.id }));
  assert.equal(mapper.data.rooms[track.id].portals, undefined);
});

test('set_room_commands: a sign\'s commands saved in one go without sending any, one Undo; the player\'s word stays', async () => {
  const { agent, mapper, sent } = probeRig({ A: { listed: ['north', 'south'], real: {} } });
  const r = () => mapper.current!, n = sent.length;
  // the foyer of Bree's Equestrian Society, 2026-12-30: "If you <join now>… typing <crop me> here… and <abandon society>."
  const got = await agent.handle('set_room_commands', { commands: [{ command: '<join now>', result: 'joins' }, { command: 'crop me', result: 'gives' }, { command: 'abandon society', result: 'leaves', depends_on: { on: 'present', what: 'the steward' } }] }) as { saved: string[] };
  assert.deepEqual(got.saved, ['join now', 'crop me', 'abandon society']);
  assert.equal(sent.length, n, 'nothing sent to the game');
  assert.deepEqual(r().commands!.map(c => [c.cmd, c.by, c.result?.is, c.when]), [['join now', 'claude', 'joins', undefined], ['crop me', 'claude', 'gives', undefined], ['abandon society', 'claude', 'leaves', { on: 'present', what: 'steward' }]]);
  mapper.undo();
  assert.equal(mapper.data.rooms[r().id].commands, undefined);
  // one the player deleted isn't put back; an exit, and a condition nothing could check, are refused
  mapper.removeCommand(r().id, 'crop me', true);
  assert.deepEqual(await agent.handle('set_room_commands', { commands: [{ command: 'crop me' }, { command: 'join now' }] }), { ok: true, room: r().id, saved: ['join now'], kept_as_the_player_set: ['crop me'] });
  await assert.rejects(agent.handle('set_room_commands', { commands: [{ command: 'n' }] }), /is an exit/);
  await assert.rejects(agent.handle('set_room_commands', { commands: [{ command: 'ring bell', depends_on: { on: 'sometimes' } }] }), /depends_on needs/);
  await assert.rejects(agent.handle('set_room_commands', { commands: [{ command: 'learn axe', result: 'trains' }] }), /isn't on record/);
  await assert.rejects(agent.handle('set_room_commands', { commands: [{ command: 'start here', depends_on: { on: 'holding', what: 'wooden key' } }] }), /isn't in the Codex/);
});
