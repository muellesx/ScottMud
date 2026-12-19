#!/usr/bin/env node
// A tiny fake MUD for testing the client offline. Genesis-style room text,
// prompt "> " with IAC GA, password via IAC WILL ECHO, optional GMCP.
//   node tools/mock-mud.mjs [--port 4000] [--gmcp] [--no-ga] [--chatter]
//   --no-ga    prompts without IAC GA (client must detect them from the text)
//   --chatter  random background messages, each followed by a prompt
// Blocked exits to test the mapper: the hut door is locked ("unlock door" opens it),
// a guard stops you going south from the gate, and "climb" fails on the hill.
// For Claude: the chapel (west of the square) hides a chain of secrets:
//   exa altar -> runes -> "seek behind the weave"; move/pull tapestry -> loose stone;
//   push stone -> hidden passage north; search altar -> silver key.
//   --monk  a monk walks in after a few commands in the chapel (tests Claude's stop rules)
// Then in the client: /connect localhost 4000
import net from 'node:net';

const args = process.argv.slice(2);
const PORT = Number(args[args.indexOf('--port') + 1]) || 4000;
const GMCP = args.includes('--gmcp');
const NO_GA = args.includes('--no-ga');
const CHATTER = args.includes('--chatter');
const MONK = args.includes('--monk');
const IAC = 255, WILL = 251, WONT = 252, DO = 253, SB = 250, SE = 240, GA = 249;

const rooms = {
  square: { name: 'The town square', desc: 'A busy square paved with worn cobblestones. A fountain gurgles in the middle.', exits: { north: 'road1', east: 'market', south: 'gate', down: 'cellar', west: 'chapel' } },
  chapel: { name: 'A dusty chapel', desc: 'Pale light falls through a cracked window onto a stone altar. A faded tapestry covers most of the north wall, and a wooden pew stands near the door.', exits: { east: 'square' } },
  crypt: { name: 'A narrow passage', desc: 'Cold air flows past you from somewhere further in.', exits: { south: 'chapel' } },
  road1: { name: 'A dusty road', desc: 'The road runs north towards the hills and south to the square.', exits: { north: 'road2', south: 'square' } },
  road2: { name: 'A dusty road', desc: 'The road continues; a small path branches east into the woods.', exits: { south: 'road1', east: 'woods', northwest: 'hill' } },
  hill: { name: 'On a grassy hill', desc: 'Wind ripples through the grass. An old oak grows here.', exits: { southeast: 'road2', climb: 'oak' } },
  oak: { name: 'In the oak', desc: 'Branches creak beneath you.', exits: { down: 'hill' } },
  woods: { name: 'Edge of the woods', desc: 'Tall oaks block much of the light.', exits: { west: 'road2', south: 'market', enter: 'hut' } },
  hut: { name: "A woodcutter's hut", desc: 'Sawdust covers the floor.', exits: { out: 'woods' } },
  market: { name: 'The market', desc: 'Stalls selling fish, fruit and fine cloth crowd the street.', exits: { west: 'square', north: 'woods', east: 'harbour', northeast: 'tower' } },
  tower: { name: 'At the foot of a tall stone tower with a very long and winding name', desc: 'Ivy climbs the walls.', exits: { southwest: 'market', up: 'towertop' } },
  towertop: { name: 'Top of the tower', desc: 'You can see for miles.', exits: { down: 'tower' } },
  harbour: { name: 'The harbour', desc: 'Gulls circle above fishing boats.', exits: { west: 'market' } },
  gate: { name: 'The south gate', desc: 'A heavy gate leads out of town.', exits: { north: 'square', south: 'fields' } },
  fields: { name: 'Open fields', desc: 'Wheat sways under a wide sky.', exits: { north: 'gate' } },
  cellar: { name: 'A damp cellar', desc: 'Water drips from the ceiling.', exits: { up: 'square' } },
};
const ABBR = { n: 'north', s: 'south', e: 'east', w: 'west', ne: 'northeast', nw: 'northwest', se: 'southeast', sw: 'southwest', u: 'up', d: 'down' };
const NUMS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];

function wrap(text, width = 78) {
  const out = []; let line = '';
  for (const w of text.split(' ')) { if ((line + ' ' + w).trim().length > width) { out.push(line); line = w; } else line = (line + ' ' + w).trim(); }
  if (line) out.push(line);
  return out.join('\r\n');
}
function exitsLine(exits) {
  const k = Object.keys(exits);
  if (k.length === 0) return 'There are no obvious exits.';
  if (k.length === 1) return `The only obvious exit is ${k[0]}.`;
  return wrap(`There are ${NUMS[k.length]} obvious exits: ${k.slice(0, -1).join(', ')} and ${k.at(-1)}.`, 60);
}

net.createServer(sock => {
  let state = 'name', name = '', here = 'square', hp = 100, mana = 80, hutLocked = true, climbTries = 0;
  let tapestryMoved = false, passageOpen = false, keyFound = false, chapelCmds = 0;
  const chapelDetail = (what) => {
    const w = what.replace(/^(?:the|a|an) /, '');
    const d = {
      altar: 'A block of grey stone, worn smooth by centuries of hands. Faint runes are carved along its front edge, and an embroidered cloth is draped across the top.',
      runes: 'The runes are old but legible. They read: "Seek behind the weave."',
      cloth: 'The altar cloth is embroidered with silver thread. It hangs down over the sides of the altar.',
      window: 'The glass is cracked in a spiderweb pattern. Through it you can see the town square.',
      pew: 'A plain wooden pew. Someone has carved the letters "M + J" into the armrest.',
      letters: 'Someone carved "M + J" here a long time ago.',
      tapestry: tapestryMoved ? 'The tapestry has been pulled aside, exposing the stone wall behind it.' : 'A faded tapestry showing a hunting scene. It hangs a little loosely, as if it has been moved many times.',
      'hunting scene': 'Riders with spears chase a white stag towards a dark forest.',
      stag: 'The white stag looks back over its shoulder, straight at you.',
      wall: tapestryMoved ? 'One stone in the wall sits slightly proud of the others: a loose stone.' : 'Most of the north wall is covered by the tapestry.',
      'loose stone': tapestryMoved ? 'The stone is loose in its socket. It looks like it could be pushed in.' : null,
      stone: tapestryMoved ? 'The stone is loose in its socket. It looks like it could be pushed in.' : null,
      passage: passageOpen ? 'A narrow opening leads north into darkness.' : null,
      opening: passageOpen ? 'A narrow opening leads north into darkness.' : null,
    }[w];
    return d === undefined || d === null ? `You find no ${w}.` : d;
  };
  function chapelCommand(cmd) {
    let m;
    if ((m = /^(?:exa|exam|examine|look at|l at|x) (.+)$/.exec(cmd))) return chapelDetail(m[1]);
    if (/^(?:move|pull|lift|look behind) (?:the )?tapestry$/.test(cmd)) {
      if (tapestryMoved) return 'The tapestry is already pulled aside.';
      tapestryMoved = true; return 'You pull the heavy tapestry aside. Behind it, one stone in the wall looks loose.';
    }
    if (/^push (?:the )?(?:loose )?stone$/.test(cmd)) {
      if (!tapestryMoved) return 'Push what?';
      if (passageOpen) return 'The stone is already pushed in.';
      passageOpen = true; rooms.chapel.exits.north = 'crypt';
      return 'You push the loose stone. With a grinding sound, a narrow opening appears in the north wall!';
    }
    // Searching takes game time, like in Genesis: the result arrives after the prompt.
    if (/^search\b/.test(cmd)) {
      let result;
      if (/^search (?:the )?(?:altar|cloth)$/.test(cmd)) {
        result = keyFound ? 'Your search reveals nothing special.' : 'You find a small silver key hidden under the altar cloth!';
        keyFound = true;
      } else result = 'Your search reveals nothing special.';
      setTimeout(() => { tx(result + '\n'); prompt(); }, 2500);
      return cmd === 'search' || /^search (?:here|room)$/.test(cmd) ? 'You start to search.' : `You start to search ${cmd.slice(7)}.`;
    }
    if (/^smell$/.test(cmd)) return 'The air smells of old incense and damp stone.';
    if (/^listen$/.test(cmd)) return passageOpen ? 'You hear a faint draught whistling from the opening in the north wall.' : 'It is very quiet. Somewhere behind the north wall, air seems to be moving.';
    if (/^read (?:the )?runes$/.test(cmd)) return chapelDetail('runes');
    if (/^(?:get|take) (?:the )?(?:silver )?key$/.test(cmd)) return keyFound ? 'You take the small silver key.' : 'Get what?';
    return null;
  }
  const tx = s => sock.write(s.replace(/\r?\n/g, '\r\n'));
  const prompt = () => sock.write(NO_GA ? Buffer.from('> ') : Buffer.concat([Buffer.from('> '), Buffer.from([IAC, GA])]));
  const chatter = ['A seagull cries somewhere overhead.', 'A cold wind blows through the area.', 'You hear distant bells.'];
  const tick = CHATTER ? setInterval(() => { if (state === 'play') { tx(chatter[Math.floor(Math.random() * chatter.length)] + '\n'); prompt(); } }, 3000) : null;
  sock.on('close', () => tick && clearInterval(tick));
  const gmcp = (pkg, data) => { if (GMCP) sock.write(Buffer.concat([Buffer.from([IAC, SB, 201]), Buffer.from(`${pkg} ${JSON.stringify(data)}`), Buffer.from([IAC, SE])])); };
  const ids = Object.keys(rooms);
  const look = () => {
    const r = rooms[here];
    tx(`\x1b[1;37m${r.name}.\x1b[0m\n${wrap(r.desc)}\n\x1b[32m${exitsLine(r.exits)}\x1b[0m\n`);
    gmcp('Room.Info', { num: ids.indexOf(here) + 1, name: r.name, area: 'Mocktown', exits: Object.fromEntries(Object.entries(r.exits).map(([d, t]) => [d, ids.indexOf(t) + 1])) });
  };
  const vitals = () => { gmcp('Char.Vitals', { hp, maxhp: 100, mana, maxmana: 80, fatigue: 'fresh' }); };

  if (GMCP) sock.write(Buffer.from([IAC, WILL, 201]));
  sock.write(Buffer.from([IAC, DO, 31]));
  tx('\x1b[1;33mWelcome to MockGenesis!\x1b[0m  (a test server for ScottMud)\nWhat is your name: ');

  let buf = Buffer.alloc(0);
  sock.on('data', chunk => {
    // strip telnet sequences from client input
    const clean = [];
    for (let i = 0; i < chunk.length; i++) {
      if (chunk[i] === IAC) {
        const c = chunk[i + 1];
        if (c === SB) { const end = chunk.indexOf(SE, i); console.log('client SB', [...chunk.subarray(i, end + 1)].join(',')); i = end; continue; }
        if (c >= WILL) { console.log('client', c, chunk[i + 2]); i += 2; continue; }
        i += 1; continue;
      }
      clean.push(chunk[i]);
    }
    buf = Buffer.concat([buf, Buffer.from(clean)]);
    let nl;
    while ((nl = buf.indexOf(10)) >= 0) {
      const line = buf.subarray(0, nl).toString().replace(/\r/g, '').trim();
      buf = buf.subarray(nl + 1);
      handle(line);
    }
  });

  function handle(line) {
    if (state === 'name') { name = line || 'Tester'; state = 'pass'; tx('Password: '); sock.write(Buffer.from([IAC, WILL, 1])); return; }
    if (state === 'pass') { sock.write(Buffer.from([IAC, WONT, 1])); state = 'play'; tx(`\nWelcome, ${name}. (password was ${line.length} chars)\n\n`); look(); vitals(); prompt(); return; }
    const cmd = ABBR[line] ?? line;
    const r = rooms[here];
    if (here === 'chapel' && cmd !== 'look' && cmd !== 'l' && !r.exits[cmd]) {
      const out = chapelCommand(cmd);
      if (out !== null) {
        tx(wrap(out) + '\n');
        if (MONK && ++chapelCmds === 4) tx('A hooded monk arrives.\n');
        prompt(); return;
      }
    }
    if (cmd === 'look' || cmd === 'l') look();
    else if (here === 'woods' && cmd === 'enter' && hutLocked) tx('The door of the hut is locked.\n');
    else if (here === 'gate' && cmd === 'south') tx('The guard steps in front of you and says: Nobody leaves town tonight.\n');
    else if (here === 'hill' && cmd === 'climb' && climbTries++ % 2 === 0) tx('You try to climb the oak but slip back down.\n');
    else if (cmd === 'unlock door' && here === 'woods') { hutLocked = false; tx('You unlock the door of the hut.\n'); }
    else if (r.exits[cmd]) { here = r.exits[cmd]; hp = Math.max(1, hp - 3); mana = Math.min(80, mana + 1); look(); vitals(); }
    else if (Object.values(ABBR).includes(cmd)) tx(`There is no obvious exit ${cmd}.\n`);
    else if (cmd === 'hp') tx(`HP:${hp}/100 Mana:${mana}/80\n`);
    else if (cmd === 'quit') { tx('Bye.\n'); sock.end(); return; }
    else if (cmd.startsWith('say ')) tx(`You say: ${cmd.slice(4)}\n`);
    else if (cmd === 'tell') tx('\x1b[35mGandalf tells you: Fly, you fools!\x1b[0m\n');
    else tx('What ?\n');
    prompt();
  }
  sock.on('error', () => {});
}).listen(PORT, () => console.log(`Mock MUD on port ${PORT}${GMCP ? ' (GMCP on)' : ''}. Connect with /connect localhost ${PORT}`));
