import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Conversations } from '../src/renderer/conversations';
import { Players, descKey, splitContents, examSigns } from '../src/renderer/players';
import { ownerIn, examinedDesc } from '../src/renderer/npcs';

// Market Square, busy: Scar, Yanvar and Floki talk among passers-by, shouts and scenery.
const SQUARE = `You say: lost my checklist when I died, I think
A muscular pointy-eared male hobgoblin arrives from the west.
The muscular pointy-eared male hobgoblin leaves east.
A young thoughtful male drow arrives riding on a massive riding lizard from the west.
Yanvar goes hmmmm.
Floki says: you died?
You say: that's ok.  Yeah - it happens quite easily, it seems
Yanvar says: three times!
You smile sheepishly.
A cart laden with many weapons and armours stops in front of the building to the south.
Yanvar opens the qarraba.
Yanvar gets many little blue berries from her open honey-dark citrine qarraba.
Yanvar gives you many little blue berries.
A quiet lean male human arrives from the west.
A male dwarf voice shouts: Come see some of the finest wares in all the lands!
Yanvar says: these are for healing
You thank Yanvar gratefully.
Carlsan says: Welcome to Sparkle!
Yanvar says: those cure most poison but not some special quest poisons and not poison from the dephonian temple`.split('\n');

function rig() {
  let t = Date.parse('2026-12-14T00:20:00Z');
  const C = new Conversations(null);
  C.clock = () => new Date(t).toISOString();
  C.self = () => 'Scar';
  C.person = who => (/^(?:Yanvar|Floki)$/.test(who) ? { label: who, id: who === 'Yanvar' ? 'p20' : 'p108' } : null);
  return { C, step: (ms: number) => { t += ms; } };
}

test('conversations: the talk and what the people in it do, without the square\'s noise', () => {
  const { C, step } = rig();
  for (const l of SQUARE) { C.line(l, 'sq', 'Market Square'); step(5000); }
  const c = C.current!;
  assert.deepEqual(c.people.sort(), ['Floki', 'Yanvar']);
  const text = c.lines.map(l => l.text);
  assert.ok(text.includes('Yanvar gives you many little blue berries.'));
  assert.ok(text.includes('You thank Yanvar gratefully.'));
  assert.ok(text.includes('Floki says: you died?'));
  for (const noise of ['hobgoblin', 'riding lizard', 'cart laden', 'quiet lean', 'dwarf voice', 'Carlsan', 'You smile sheepishly']) assert.ok(!text.some(x => x.includes(noise)), noise);
});

test('conversations: over when Scar leaves; too little said is not kept', () => {
  const { C, step } = rig();
  for (const l of SQUARE) { C.line(l, 'sq'); step(5000); }
  C.moved('pier');
  assert.equal(C.current, null);
  assert.equal(C.all.length, 1);
  C.line('You say: hello', 'pier'); step(1000);
  C.line('Floki says: hi', 'pier'); step(10 * 60_000);
  C.tick();
  assert.equal(C.all.length, 1); // (two lines: not a conversation worth keeping)
  // Scar talking to an NPC alone isn't one either
  C.line('You ask Nikolon: about projects', 'lib'); C.line('You say: thanks', 'lib'); C.line('You say: bye', 'lib'); C.moved('x');
  assert.equal(C.all.length, 1);
});

test('posture is not part of who someone is', () => {
  assert.equal(descKey('A stocky thoughtful female hobbit is sitting on the buddy bench.'), 'stocky thoughtful female hobbit');
  assert.deepEqual(splitContents('A fast-moving orc chieftain skinwalker, Floki and Yanvar is sitting on the buddy bench.'), ['A fast-moving orc chieftain skinwalker', 'Floki', 'Yanvar']);
  assert.equal(examinedDesc('She is a stocky thoughtful female hobbit is sitting on the buddy bench.\nShe looks fine.'), 'stocky thoughtful female hobbit');
});

test('a player who stands about is still a player once examined and introduced', () => {
  const P = new Players(null);
  let t = Date.parse('2026-11-04T01:00:00Z');
  P.clock = () => new Date(t).toISOString();
  P.seen('stocky thoughtful female hobbit', 'sq', 'here');
  t += 5 * 3600_000;
  P.seen('stocky thoughtful female hobbit', 'sq', 'here');
  assert.equal(P.find('stocky thoughtful female hobbit')!.status, 'npc'); // (stands about)
  const exa = 'She is a stocky thoughtful female hobbit is sitting on the buddy bench.\nShe has scars on her left leg.\nShe has the air of one who is experienced in many things.\nShe is wearing a newbie helper pin.\nShe is a Minion Commander.';
  assert.ok(examSigns(exa).length >= 3);
  const p = P.examined('hobbit', exa, 'sq')!;
  assert.ok(p, 'filed on the same person');
  assert.equal(P.all.length, 1);
  assert.equal(p.status, 'likely');
  P.introduced('stocky thoughtful female hobbit', 'Yanvar Brockhouse, the Illuminate of Mellifluous Song and Grandmaster Gardener of Gont, champion, female hobbit.', 'sq');
  assert.equal(p.name, 'Yanvar');
  assert.notEqual(p.status, 'npc');
});

test('a player\'s minion', () => {
  assert.deepEqual(ownerIn('Before you stands a skinwalker.\nHe seems to be feeling very well.\nHe is Yanvar\'s Minion, Moly the Skinwalker.'), { owner: 'Yanvar', name: 'Moly', title: 'Moly the Skinwalker' });
  assert.equal(ownerIn('He is a Minion Commander.'), null);
});
