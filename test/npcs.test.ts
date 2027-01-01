import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Npcs, foeStats, comparedName, isCompared, classOf, type StatBands, bodyOf, kindOf, rankOfCompare, rankLevel, spreadText } from '../src/renderer/npcs';

const goblinA = 'He is a jaw-gnashing slovenly male goblin.\nHe is tall and lean for a goblin.\nHe wears a tattered leather jerkin with the crest of the Red Fang clan, and a necklace of rat skulls clatters on his chest.\nHe seems to be feeling very well.\nHe is wielding a rusty scimitar.';
const goblinB = 'He is a long-toothed lean male goblin.\nHe is short and fat for a goblin.\nHe wears a tattered leather jerkin with the crest of the Red Fang clan, and a necklace of rat skulls clatters on his chest.\nHe seems to be feeling well.\nHe is wielding a notched club.';
const player = 'He is a weather-beaten rugged male elf.\nHe has scars on his left arm.\nHe has the air of one who has seen much.\nHe seems to be feeling very well.';

test('npcs: the same mob under random adjectives is one entry; its kind and unchanging text identify it', () => {
  const N = new Npcs(null);
  assert.equal(kindOf('jaw-gnashing slovenly male goblin'), 'male goblin');
  assert.ok(bodyOf(goblinA).includes('red fang clan') && !bodyOf(goblinA).includes('scimitar'));
  const a = N.examined('goblin', goblinA, 'r1', 'z1')!;
  const b = N.examined('goblin', goblinB, 'r9', 'z2')!;
  assert.equal(a.id, b.id, 'one goblin, wherever it turns up');
  assert.deepEqual(a.descs, ['jaw-gnashing slovenly male goblin', 'long-toothed lean male goblin']);
  assert.equal(a.looks.length, 2, 'its gear differed');
  assert.equal(N.all.length, 1);
});

test('npcs: one examine tells a player from an NPC; objects are not NPCs', () => {
  const N = new Npcs(null);
  assert.equal(N.examined('elf', player, 'r1'), null);
  assert.equal(N.examined('altar', 'A blood-stained stone altar stands in the middle of the room, carved with runes.', 'r1'), null);
  assert.equal(N.all.length, 0);
});

test('npcs: generated mobs with nothing fixed: the same kind met again in the same room is one; elsewhere another', () => {
  const N = new Npcs(null);
  const g = (d: string) => `He is a ${d}.\nHe is tall for a goblin.\nHe seems to be feeling very well.`;
  const a = N.examined('goblin', g('foul menacing male goblin'), 'r1', 'z1')!;
  const b = N.examined('goblin', g('flabby reeking male goblin'), 'r1', 'z1')!;
  const c = N.examined('goblin', g('scrawny sneaky male goblin'), 'r2', 'z1')!;
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, c.id);
  assert.equal(N.examined('floor', 'It is carved into the stone floor and says: beware.', 'r1'), null, 'a thing, not a creature');
});

test('npcs: Claude\'s write-ups join the entry; sightings add places; fights are kept', () => {
  const N = new Npcs(null);
  // not examined yet: no entry; the write-up waits, and joins it once it's examined
  assert.equal(N.fromFinding('gruff bearded male dwarf', 'Sells torches and flasks of oil; asked about "lamp": points at the sign.', 'shop1'), undefined);
  assert.equal(N.all.length, 0);
  const n = N.examined('dwarf', 'He is a gruff bearded male dwarf.\nHe is short and stocky for a dwarf.\nHe seems to be feeling very well.', 'shop1', 'z1')!;
  assert.equal(n.talk.length, 1);
  const again = N.fromFinding('gruff bearded male dwarf', 'Knows the Rockfriend guild.', 'shop1')!;
  assert.equal(again.id, n.id);
  assert.equal(n.talk.length, 2);
  const gob = N.examined('goblin', goblinA, 'r1', 'z1')!;
  N.seen('Jaw-gnashing slovenly male goblin.', 'r2'); N.seen('jaw-gnashing slovenly male goblin', 'r3');
  assert.ok(N.roams(gob));
  N.fight(gob.id, 'started', 'r3'); N.fight(gob.id, 'won', 'r3', 'You killed the goblin.');
  assert.deepEqual(gob.fights.map(f => f.outcome), ['won']);
});

test('npcs: an NPC introducing itself names its entry; a player-like stranger is left to the Players side', () => {
  const N = new Npcs(null);
  const w = N.examined('wizard', 'He is a tall grey-haired male wizard.\nHe is tall and lean for a human.\nHe seems to be feeling very well.', 'deck', 'z1')!;
  assert.ok(N.introduced('tall grey-haired male wizard', 'Gandor the Wind-caller, male human', 'deck'));
  assert.equal(w.name, 'Gandor');
  assert.equal(w.title, 'Gandor the Wind-caller, male human');
  assert.ok(N.introduced('ancient red dragon', 'Pyrax the Undying, dragon', 'lair'), 'plainly no player: kept for its examine');
  assert.equal(N.find('Pyrax'), undefined, 'not in the Codex until examined');
  const d = N.examined('dragon', 'It is an ancient red dragon.\nIt is huge for a dragon.\nIt seems to be feeling very well.', 'lair', 'z1')!;
  assert.equal(d.name, 'Pyrax');
  assert.equal(N.introduced('cheery leather-skinned male half-elf', 'Volin the Untalented, beginner, male half-elf', 'pier'), false);
});

test('npcs: comparing stats is kept with Scar\'s appraise skill then; a lesson makes older ones due again', async () => {
  const { APPRAISE_NEXT } = await import('../src/renderer/npcs');
  assert.equal(APPRAISE_NEXT.exec('Appraise enemy                   1 c  novice student       superior layman')?.[1], 'novice student');
  assert.equal(APPRAISE_NEXT.exec('Appraise enemy         3 g  2 s  4 c  eminent amateur      superior layman')?.[1], 'eminent amateur');
  assert.equal(APPRAISE_NEXT.exec('Appraise object        3 g  2 s  4 c  eminent amateur      superior layman'), null);
  const N = new Npcs(null);
  const h = N.examined('human', 'He is an impressive male human.\nHe is very tall and broad for a human.\nHe seems to be feeling very well.', 'hall', 'z1')!;
  N.appraised(h.id, 'You estimate that he is much stronger than you.', 'hall');
  assert.equal(h.appraisals![0].skill, 'untrained');
  assert.ok(!N.needsReappraisal(h));
  N.appraiseImproved('novice student');
  assert.ok(N.needsReappraisal(h), 'his skill improved since: size it up again');
  N.appraised(h.id, 'You estimate that he is somewhat stronger than you.', 'hall');
  assert.ok(!N.needsReappraisal(h));
  assert.equal(h.appraisals!.at(-1)!.skill, 'novice student');
});

test('npcs: only examined NPCs are kept in the Codex', () => {
  const N = new Npcs({ version: 4, next: 3, npcs: [
    { id: 'npc1', kind: 'crier', descs: ['town crier'], looks: [], places: [], fights: [], talk: [], firstSeen: '', lastSeen: '' },
    { id: 'npc2', kind: 'goblin', descs: ['foul goblin'], looks: [{ at: '', text: 'He is a foul goblin.', possessions: [] }], places: [], fights: [], talk: [], firstSeen: '', lastSeen: '' },
  ] });
  assert.deepEqual(N.all.map(n => n.id), ['npc2']);
  assert.equal(N.dropped, 1);
});

test('npcs: what an NPC sells is read from its examine', () => {
  const N = new Npcs(null);
  const n = N.examined('seadog', 'This old seadog sits on the docks mending nets. He sells fishing rods and bait to aspiring anglers. He also sells nets and gnomish spyglasses to sailors and fishermen for a fair price.\nHe is short and fat for a human.\nHe seems to be feeling very well.', 'r1', 'z1')!;
  assert.deepEqual(n.sells, ['fishing rods', 'bait', 'nets', 'gnomish spyglasses']);
});

test('npcs: mobs and NPCs, from what has been seen of them', () => {
  const N = new Npcs(null);
  const smith = N.examined('dwarf', 'He is a rough-bearded male dwarf.\nThis rough-bearded dwarf is the blacksmith of the town, hammering at his anvil.\nHe seems to be feeling very well.', 'forge', 'z1')!;
  assert.equal(N.classify(smith).cls, 'npc');
  assert.equal(N.classify(smith).role, 'smith');
  const k = N.examined('kobold', 'He is a stunted male kobold.\nHe is short for a kobold.\nHe seems to be feeling very well.', 'r1', 'z1')!;
  N.markAggressive(k.id); N.fight(k.id, 'started', 'r1'); N.fight(k.id, 'won', 'r1');
  assert.equal(N.classify(k).cls, 'mob');
  N.learnWords(k.id, 'stunted kobold', true); N.learnWords(k.id, 'kobold', true);
  assert.deepEqual(N.nounsFor(k, 'stunted male kobold'), ['kobold'], 'nouns only, never "stunted kobold"');
  // (a strong cityguard answers only to "human": learnt from what the game took and refused)
  const g = N.examined('human', 'He is a strong cityguard.\nHe is tall for a human.\nHe seems to be feeling very well.', 'r2', 'z1')!;
  N.learnWords(g.id, 'human', true); N.learnWords(g.id, 'strong', true);
  assert.deepEqual(N.nounsFor(g, 'strong cityguard'), ['cityguard', 'human']);
  N.learnWords(g.id, 'cityguard', false);
  assert.deepEqual(N.nounsFor(g, 'strong cityguard'), ['human']);
});

test('talking to a mob never makes it look like an NPC; silence to help, quest and task marks it mute', () => {
  const N = new Npcs(null);
  const n = N.examined('goblin', goblinA, 'r1')!;
  n.talk.push({ at: '2026-12-14T00:00:00Z', text: 'The goblin didn\'t answer help, quest or task.', by: 'claude', roomId: 'r1', source: 'goblin' });
  assert.ok(!N.classify(n).why.includes('answers when asked'));
  N.markTalk(n.id, false);
  assert.equal(N.classify(n).cls, 'mob');
  N.markTalk(n.id, true); // (it did answer after all: it talks)
  assert.ok(N.classify(n).why.includes('answers when asked'));
  assert.ok(!n.mute);
});

test('npcs: background lines in an examine don\'t make a second NPC; a duplicate is merged back, and its fights follow', async () => {
  const { Npcs, withoutAmbient } = await import('../src/renderer/npcs');
  const KNIGHT = 'The knight guards the stairs and stops anyone that wants to go to the next floor.\nHe is wearing a suit of shining platemail.\nHe is tall and lean for a human.';
  assert.equal(withoutAmbient('A black rat arrives from the south.\n' + KNIGHT), KNIGHT);
  const N = new Npcs(null);
  const moved: string[] = [];
  N.onMerged = (a, b) => moved.push(`${a}>${b}`);
  const a = N.examined('knight', 'A strong knight.\n' + KNIGHT, 'r1')!;
  const b = N.examined('knight', 'A strong knight.\nA black rat arrives from the south.\n' + KNIGHT + '\nHe seems to be sore.', 'r1')!;
  assert.equal(a.id, b.id, 'one knight, background noise or not');
  assert.equal(N.all.length, 1);
  assert.deepEqual(moved, []);
});

test('npcs: a made-up mob whose examine is one of a few random texts is one kind in its area, and other areas keep theirs', () => {
  const zones: Record<string, string> = { emnet1: 'z11', emnet2: 'z11', sarn: 'z382' };
  const N = new Npcs(null);
  N.zoneOf = id => zones[id];
  const evil = 'A most evil creature. He is big and strong, and he looks at you with death in his eyes.\nHe seems to be feeling very well.\nHe is wearing a dirty studded leather armour.';
  const big = 'Yes, yes.\n> A big and strong orc.\nHe looks handsome.\nHe is fighting you.\nHe seems to be feeling very well.\nHe is wearing a dirty studded leather armour.';
  const camp = 'This is probably one of the most worthless creatures ever put upon this world.\nShe seems to be feeling very well.\nShe is wielding a dented orc knife.';
  const sarn = N.examined('grim female orc', camp, 'sarn')!;
  const a = N.examined('grumpy male orc', evil, 'emnet1')!;
  const b = N.examined('grumpy male orc', big, 'emnet2')!;
  assert.equal(b, a, 'the other random text on the same words, same gear, same area: the same kind');
  assert.notEqual(a, sarn);
  assert.ok(a.variants?.includes('a big and strong orc'), 'the stray "Yes, yes." before the prompt is not part of it');
  // the camp's words met in the Emnet: never the camp's; the Emnet's own class once it's known to wear new words each time
  assert.equal(N.find('grim female orc', 'emnet1'), undefined, 'seen under one set of words only: no telling yet');
  N.examined('savage male orc', evil, 'emnet1'); N.examined('brutal male orc', evil, 'emnet2');
  assert.equal(N.find('grim female orc', 'emnet1'), a);
  assert.equal(N.find('grim female orc', 'sarn'), sarn);
  assert.equal(N.find('grim female orc'), sarn, 'nowhere to tell by: as before');
});

test('areas are by map distance: the same words far off on the same map are another kind of mob', () => {
  const body = 'This orc is a filthy brute.';
  const N = new Npcs({ version: 4, next: 2, npcs: [
    { id: 'npc1', kind: 'orc', descs: ['dark-skinned male orc'], body, looks: [{ at: '', text: 'It stands here.', possessions: [] }], fights: [], talk: [], places: [{ roomId: 'emnet', first: '2026-12-01T00:00:00Z', last: '2026-12-01T00:00:00Z' }], firstSeen: '2026-12-01T00:00:00Z', lastSeen: '2026-12-01T00:00:00Z' },
  ] } as never, () => {});
  const pos: Record<string, { zone: string; x: number; y: number; z: number }> = {
    emnet: { zone: 'z11', x: 0, y: 0, z: 0 }, near: { zone: 'z11', x: 12, y: -8, z: 0 }, ford: { zone: 'z11', x: -39, y: 4, z: 0 }, other: { zone: 'z2', x: 1, y: 1, z: 0 },
  };
  N.posOf = id => pos[id];
  const orc = N.get('npc1')!;
  assert.equal(N.inArea(orc, 'near'), true, 'a dozen tiles off: the same country');
  assert.equal(N.inArea(orc, 'ford'), false, 'thirty-nine tiles off on the same map: not');
  assert.equal(N.inArea(orc, 'other'), false, 'another map');
  assert.equal(N.inArea(orc, 'unmapped'), true, 'nowhere to tell by');
  assert.equal(N.inArea(orc, undefined), true);
  // met again nearer the ford, it's known there too: a roamer is followed
  orc.places.push({ roomId: 'ford', first: '2026-12-02T00:00:00Z', last: '2026-12-02T00:00:00Z' });
  assert.equal(N.inArea(orc, 'ford'), true);
});

test('kinds: what fights are filed under is the template for one of many, else the entry', () => {
  const N = new Npcs({ version: 4, next: 3, templates: { t1: { id: 't1', key: 'k', name: 'Fort Sybarus Dwarf Guard', kind: 'dwarf', lines: [], firstSeen: '2026-12-01T00:00:00Z' } }, npcs: [
    { id: 'npc1', kind: 'dwarf', descs: ['calm limping male dwarf'], body: 'a', template: 't1', looks: [{ at: '', text: 'It stands here.', possessions: [] }], fights: [], talk: [], places: [], firstSeen: '', lastSeen: '' },
    { id: 'npc2', kind: 'dwarf', descs: ['mean short-legged male dwarf'], body: 'b', template: 't1', looks: [{ at: '', text: 'It stands here.', possessions: [] }], fights: [], talk: [], places: [], firstSeen: '', lastSeen: '' },
    { id: 'npc3', kind: 'human', descs: ['old shopkeeper'], body: 'c', looks: [{ at: '', text: 'It stands here.', possessions: [] }], fights: [], talk: [], places: [], firstSeen: '', lastSeen: '' },
  ] } as never, () => {});
  assert.equal(N.kindKey(N.get('npc1')!), 't1');
  assert.equal(N.kindKey(N.get('npc2')!), 't1');
  assert.equal(N.kindKey(N.get('npc3')!), 'npc3');
  assert.deepEqual(N.ofKind('t1').map(n => n.id), ['npc1', 'npc2']);
  assert.equal(N.kindLabel('t1'), 'Fort Sybarus Dwarf Guard');
  // an older store isn't read
  assert.equal(new Npcs({ version: 1, next: 9, npcs: [{ id: 'npc1' }] } as never, () => {}).all.length, 0);
});

test('npcs: copies of one kind that roll different stats: each fight keeps its own foe\'s reading, and the kind shows the spread', () => {
  const N = new Npcs(null);
  const weak = 'You are stronger than the grim male orc.\nYou are more agile than the grim male orc.\nYou are healthier than the grim male orc.\nYou are smarter than the grim male orc.\nYou are wiser than the grim male orc.\nThe grim male orc is braver than you.';
  const strong = 'The brutal male orc is a bit stronger than you.\nThe brutal male orc is a bit better coordinated than you.\nThe brutal male orc is a bit healthier than you.\nYou are smarter than the brutal male orc.\nYou are wiser than the brutal male orc.\nThe brutal male orc is braver than you.';
  const w = rankOfCompare(weak)!, s = rankOfCompare(strong)!;
  assert.ok(w < -0.75 && rankLevel(w) === 1, `a weaker one reads easy (${w})`);
  assert.ok(s > 0 && rankLevel(s) >= 2, `a stronger one reads even or hard (${s})`);
  assert.equal(rankOfCompare('You find no such living creature.'), null);
  const o = N.examined('orc', 'He is a grim male orc.\nA big and strong orc.\nHe is wearing a dirty studded leather armour.\nHe seems to be feeling very well.', 'r1')!;
  assert.ok(o, 'an orc entry');
  assert.equal(N.spread(o), null, 'nothing sized up yet');
  let scar: StatBands = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'discipline'].map(k => [k, { lo: 39, hi: 41 }]));
  N.scarStats = () => scar;
  const fight = (text: string, ms: number) => { N.fight(o.id, 'started', 'r1'); N.rankFight(o.id, foeStats(text, scar)!); N.fight(o.id, 'won', 'r1', undefined, ms); };
  fight(weak, 40_000); fight(weak, 44_000); fight(strong, 90_000); fight(weak, 36_000);
  const sp = N.spread(o)!;
  assert.equal(sp.fights, 4);
  assert.equal(sp.count[1], 3);
  assert.equal(sp.count[rankLevel(s)], 1);
  assert.equal(Math.round(sp.killMs[1]! / 1000), 40, 'the easy ones: their own kill time');
  assert.equal(sp.killMs[rankLevel(s)], 90_000, 'the hard one: its own');
  assert.match(spreadText(sp), /^Copies of it roll their own stats\. Of its last 4 fights/);
  // (what's kept is the foes' own stats: Scar grown to half again his size, the strong one is no longer hard)
  scar = Object.fromEntries(Object.entries(scar).map(([k, b]) => [k, { lo: b!.lo * 1.5, hi: b!.hi * 1.5 }]));
  const later = N.spread(o)!;
  assert.equal(later.count[3] + later.count[4], 0, 'outgrown: none hard now');
  assert.ok(later.count[0] + later.count[1] >= 3);
});

test('npcs: an appraisal is kept as the foe\'s own stats, worked out with Scar\'s stats then', () => {
  const N = new Npcs(null);
  let scar: StatBands = { strength: { lo: 40, hi: 40 }, dexterity: { lo: 40, hi: 40 }, constitution: { lo: 40, hi: 40 } };
  N.scarStats = () => scar;
  const o = N.examined('orc', 'He is a grim male orc.\nA big and strong orc.\nHe seems to be feeling very well.', 'r1')!;
  N.appraised(o.id, 'You are a bit stronger than the grim male orc.\nThe grim male orc is about as agile as you.\nYou are healthier than the grim male orc.', 'r1');
  const st = N.stats(o)!;
  const mid = (b: { lo: number; hi: number }) => (b.lo + b.hi) / 2;
  assert.ok(mid(st.strength!) >= 25.5 && mid(st.strength!) <= 38, `a bit weaker than 40: ${JSON.stringify(st.strength)}`);
  assert.ok(Math.abs(mid(st.dexterity!) - 40) < 4, 'about as agile');
  assert.equal(o.appraisals![0].against!.strength!.lo, 40, 'what the words were measured against is kept');
  assert.ok(!('steps' in o.appraisals![0]), 'nothing of Scar kept on it');
  const before = N.difficulty(o)!.score;
  scar = { strength: { lo: 20, hi: 20 }, dexterity: { lo: 20, hi: 20 }, constitution: { lo: 20, hi: 20 } };
  assert.ok(N.difficulty(o)!.score > before, 'the same foe is harder for a smaller Scar');
  assert.equal(N.size(o)!.lo > 0, true);
});

test('npcs: copies made at different levels are classes apart, each compared against its own class', () => {
  const N = new Npcs(null);
  const scar: StatBands = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'discipline'].map(k => [k, { lo: 40, hi: 40 }]));
  N.scarStats = () => scar;
  const o = N.examined('orc', 'He is a grim male orc.\nA big and strong orc.\nHe seems to be feeling very well.', 'r1')!;
  const small = ['stronger', 'more agile', 'healthier', 'smarter', 'wiser', 'braver'].map(w => `You are ${w} than the grim male orc.`).join('\n'); // (about 20: a greenhorne/beginner)
  const big = ['stronger', 'better coordinated', 'healthier', 'smarter', 'wiser', 'braver'].map(w => `The grim male orc is a bit ${w} than you.`).join('\n'); // (42 to 63, about 52: a wanderer)
  for (let i = 0; i < 3; i++) N.appraised(o.id, small, 'r1');
  N.appraised(o.id, big, 'r1');
  const cs = N.classes(o);
  assert.equal(cs.length, 2, 'two classes');
  const lo = cs[0], hi = cs[1];
  assert.ok(lo.cls < hi.cls);
  assert.equal(hi.title, 'wanderer');
  assert.equal(lo.readings, 3);
  // the kind's own figure is its commonest class, never the two mixed
  assert.equal(N.mainClass(o), lo.cls);
  assert.ok(N.difficulty(o)!.level <= 1, 'the usual copy is easy');
  assert.ok(N.difficulty(o, hi.cls)!.level >= 2, 'the bigger copy is not');
  assert.equal(classOf(foeStats(big, scar)), hi.cls, 'a fresh reading picks its class');
});

test('npcs: one weapon in common is not kinship: the camp\'s kinds of orc stay apart', () => {
  const N = new Npcs(null);
  N.zoneOf = () => 'z382';
  const fur = 'The desperate squinty-eyed male orc is covered with patches of dirty brown fur that poke through its clothing.\nHe seems to be feeling very well.\nHe is wearing a studded leather vest and a pair of padded bracers.\nHe is wielding a curved scimitar in his right hand.';
  const leader = 'This is an monstrously large orc leader.\nHe seems to be feeling very well.\nHe is wielding a curved scimitar in his right hand.';
  const a = N.examined('desperate squinty-eyed male orc', fur, 'camp')!;
  const b = N.examined('huge black-eyed male orc', leader, 'camp')!;
  assert.ok(a && b);
  assert.notEqual(a, b);
});

test('npcs: the same made-up words on a different examine, different gear: another kind', () => {
  const N = new Npcs(null);
  N.zoneOf = () => 'z382';
  const a = N.examined('ferocious black-eyed male orc', 'The orc has a big, bleeding scar on his right arm, cleaved by an axe.\nHe seems to be feeling very well.\nHe is wielding a curved orc sword in his right hand.', 'camp')!;
  const b = N.examined('ferocious black-eyed male orc', 'This is an monstrously large orc leader.\nHe seems to be feeling very well.\nHe is wielding a strong spear in both hands.', 'camp')!;
  assert.ok(a && b);
  assert.notEqual(a, b);
});

// territories: r1, r2 in the Bree orc camp (section s1); r3 on the road next to it (section s2, touching s1);
// r9 in the Sarn Ford camp (section s9, touching neither)
function territorial() {
  const N = new Npcs(null);
  N.zoneOf = () => 'z1';
  const T: Record<string, { key: string; name: string; sec: string }> = {
    r1: { key: 'area:a1', name: 'Bree orc camp', sec: 's1' }, r2: { key: 'area:a1', name: 'Bree orc camp', sec: 's1' },
    r3: { key: 'stretch:x', name: 'Orc road', sec: 's2' }, r9: { key: 'area:a9', name: 'Sarn Ford', sec: 's9' },
  };
  N.territoryOf = id => T[id];
  N.sectionsTouch = (a, b) => a === b || [a, b].sort().join() === 's1,s2';
  return N;
}
const FUR = (adj: string) => `The ${adj} male orc is covered with patches of dark fur, and his tusks are yellow and long.\nHe seems to be feeling very well.\nHe is wielding a curved scimitar in his right hand.`;

test('npcs: a class of mob is its examine and its place: the same examine in another area is another class', () => {
  const N = territorial();
  const a = N.examined('grumpy powerful male orc', FUR('grumpy powerful'), 'r1')!;
  const b = N.examined('wretched black-haired male orc', FUR('wretched black-haired'), 'r2')!;
  assert.equal(a.id, b.id, 'its made-up words differ, its examine and place are the same: one class');
  const c = N.examined('grumpy powerful male orc', FUR('grumpy powerful'), 'r9')!;
  assert.notEqual(c.id, a.id, 'the same code in another area: another class');
  assert.equal(N.label(a), 'Orc, Bree orc camp');
  assert.equal(N.label(c), 'Orc, Sarn Ford');
});

test('npcs: a roamer met over the border of the section it wanders is the same class', () => {
  const N = territorial();
  const a = N.examined('grumpy powerful male orc', FUR('grumpy powerful'), 'r1')!;
  const b = N.examined('rabid black-eyed male orc', FUR('rabid black-eyed'), 'r3')!;
  assert.equal(b.id, a.id);
});

test('npcs: the same made-up words on another examine in the same camp are another class', () => {
  const N = territorial();
  const a = N.examined('ferocious black-eyed male orc', FUR('ferocious black-eyed'), 'r1')!;
  const b = N.examined('ferocious black-eyed male orc', 'He is a ferocious black-eyed male orc.\nThis is an monstrously large orc leader, scarred by a hundred battles and feared by every orc in the camp.\nHe seems to be feeling very well.\nHe is wielding a strong spear in both hands.', 'r2')!;
  assert.notEqual(b.id, a.id);
});

test('npcs: one weapon in common and fixed words of their own: two kinds of the same camp', () => {
  const N = new Npcs(null);
  N.zoneOf = () => 'z382';
  const nasty = N.examined('nasty male orc', 'Orcs are known to be not nice, but this one really looks nasty.\nHe seems to be feeling very well.\nHe is wielding a curved orc sword in his right hand.', 'sarn')!;
  const hurt = N.examined('injured male orc', 'The orc has a big, bleeding scar on his right arm. It seems he has been in a fight recently.\nHe seems to be feeling very well.\nHe is wielding a curved orc sword in his right hand.', 'sarn')!;
  assert.notEqual(hurt, nasty);
});

test('npcs: filed apart, then the same words seen on the other examine: merged into one', () => {
  const N = new Npcs(null);
  N.zoneOf = () => 'z11';
  const gear = '\nHe seems to be feeling very well.\nHe is wearing a dirty studded leather armour.';
  const evil = 'A most evil creature. He is big and strong, and he looks at you with death in his eyes.' + gear;
  const big = 'A big and strong orc, with arms like tree trunks and a jaw like an anvil.' + gear;
  const a = N.examined('grumpy male orc', evil, 'e1')!;
  const b = N.examined('savage male orc', big, 'e1')!;
  assert.notEqual(a.id, b.id, 'no evidence yet: two');
  const c = N.examined('savage male orc', evil, 'e1')!;
  assert.equal(N.all.length, 1, 'the same words on both: one class after all');
  assert.equal(c.id, a.id);
});

test('npcs: words only guessed (exa enemy among several foes) are no evidence: two kinds stay two', () => {
  const N = new Npcs(null);
  N.zoneOf = () => 'z382';
  const sword = '\nHe seems to be feeling very well.\nHe is wielding a curved orc sword in his right hand.';
  const nastyT = 'Orcs are known to be not nice, but this one really looks nasty.' + sword;
  const hurtT = 'The orc has a big, bleeding scar on his right arm. It seems he has been in a fight recently.' + sword;
  const nasty = N.examined('nasty male orc', nastyT, 'sarn')!;
  const hurt = N.examined('injured male orc', hurtT, 'sarn')!;
  // the focus was the nasty one, the examine showed the injured one
  const x = N.examined('nasty male orc', hurtT, 'sarn', undefined, true)!;
  assert.equal(x.id, hurt.id);
  assert.equal(N.all.length, 2);
  assert.ok(!hurt.descs.includes('nasty male orc'));
  assert.notEqual(nasty.id, hurt.id);
});

test('npcs: readings filed before Scar\'s stats were kept with them are put right on load', () => {
  const old = new Npcs(null);
  old.scarStats = () => ({ strength: { lo: 40, hi: 40 } });
  const o = old.examined('orc', 'He is a grim male orc.\nA big and strong orc.\nHe seems to be feeling very well.', 'r1')!;
  old.appraised(o.id, 'The grim male orc is a bit stronger than you.', 'r1');
  const a = o.appraisals![0];
  delete a.against; a.stats = { strength: { lo: 40 / 0.9375, hi: 40 / 0.625 } }; // (as it was filed, by the rough cut-offs)
  const N = new Npcs(JSON.parse(JSON.stringify(old.data))), b = N.get(o.id)!.appraisals![0];
  assert.equal(b.against!.strength!.lo, 40);
  assert.ok(Math.abs(b.stats!.strength!.hi - 40 / 0.6375) < 0.1);
});

const EQUAL = `You are about the same strength as the rabid sturdy orc.
You are about as agile as the rabid sturdy orc.
The rabid sturdy orc is about as healthy as you.
You are about as smart as the rabid sturdy orc.
You are about as wise as the rabid sturdy orc.
You are about as brave as the rabid sturdy orc.`; // (std: sys/state_desc.h SD_COMPARE_*, Scar's logs 2026-12-31)
const all50: StatBands = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'discipline'].map(k => [k, { lo: 50, hi: 50 }]));

test('compare: every stat is read when it\'s equal, as when it isn\'t', () => {
  const st = foeStats(EQUAL, all50)!;
  assert.equal(Object.keys(st).length, 6);
  assert.equal(classOf(st), classOf(all50));
});

test('compare: who it\'s about is read from its own lines, not from someone talking meanwhile', () => {
  const horse = `The dangerous squat orc says: Elveses and dwarves be bad!
The dangerous squat orc looks you up and down as a meal.
The swift chestnut horse is much stronger than you.
You are wiser than the swift chestnut horse.`;
  assert.equal(comparedName(horse), 'swift chestnut horse');
  assert.ok(!isCompared(horse, 'dangerous squat orc'));
  assert.ok(isCompared(EQUAL, 'rabid sturdy orc') && isCompared(EQUAL, 'rabid sturdy male orc'));
  assert.equal(comparedName('Marzil is stronger than you.'), 'marzil');
});

test('npcs: readings kept are worked out again on load; one of somebody else goes, and off its fight', () => {
  const N = new Npcs(null); N.scarStats = () => all50;
  const o = N.examined('orc', 'He is a rabid sturdy orc.\nA big and strong orc.\nHe seems to be feeling very well.', 'r1')!;
  if (!o.descs.includes('rabid sturdy orc')) o.descs.push('rabid sturdy orc');
  N.appraised(o.id, EQUAL, 'r1'); N.appraised(o.id, 'The swift chestnut horse is much stronger than you.', 'r1');
  const [a, horse] = o.appraisals!;
  a.stats = { dexterity: a.stats!.dexterity }; // (as it was read before)
  o.fights.push({ at: '2026-12-31T18:05:14Z', outcome: 'won', stats: { ...a.stats } }, { at: '2026-12-31T18:06:14Z', outcome: 'won', stats: JSON.parse(JSON.stringify(horse.stats)) });
  const n = new Npcs(JSON.parse(JSON.stringify(N.data))).get(o.id)!;
  assert.equal(n.appraisals!.length, 1);
  assert.equal(Object.keys(n.appraisals![0].stats!).length, 6);
  assert.equal(Object.keys(n.fights[0].stats!).length, 6);
  assert.equal(n.fights[1].stats, undefined);
});

test('npcs: one camp\'s words without a gender aren\'t another territory\'s with one', () => {
  const N = new Npcs(null); N.scarStats = () => all50;
  N.zoneOf = r => r[0]; N.territoryOf = r => ({ key: r[0], name: r[0] });
  const o = N.examined('orc', 'He is a cranky broad male orc.\nHe is covered with patches of dirty brown fur that poke through.\nHe seems to be feeling very well.', 'a1')!;
  assert.equal(N.find('cranky broad orc', 'a1')?.id, o.id, 'at home it\'s the same one');
  assert.equal(N.find('cranky broad orc', 'b1'), undefined);
  // (filed so before: taken off again)
  o.descs.push('cranky broad orc'); o.places.push({ ...o.places[0], roomId: 'b1' });
  N.appraised(o.id, EQUAL.replace(/rabid sturdy/g, 'cranky broad'), 'b1'); o.fights.push({ at: '2026-12-31T18:05:14Z', outcome: 'won', roomId: 'b1' });
  N.unmix();
  assert.deepEqual([o.descs.includes('cranky broad orc'), o.places.length, o.appraisals!.length, o.fights.length], [false, 1, 0, 0]);
});

test('npcs: kinds told apart only by what their examine calls them, their made-up words shared', () => {
  const N = new Npcs(null); N.territoryOf = () => ({ key: 'camp', name: 'camp' }); N.zoneOf = () => 'z1';
  const text = (k: string) => `This is an orc ${k}. The dog-like face is black and blue and has sharp fangs. Its hair is disheveled and bristly looking. The long arms almost reach the ground. The orc looks around, ready attack anything that enters the camp.\nHe seems to be feeling very well.`;
  const meet = (k: string, w: string) => { const n = N.examined('orc', text(k), 'r', 'z1')!; if (!n.descs.includes(w)) n.descs.push(w); N.wears(n, w, 'r'); return n; };
  const letters = 'abcdefgh'.split('');
  const guard = letters.map(x => meet('guard', `${x}a big orc`))[7], scout = letters.map(x => meet('scout', `${x}b big orc`))[7];
  assert.notEqual(guard.id, scout.id);
  assert.equal(N.all.length, 2);
  // (a guard met under a scout's words: the examine says, not the words)
  meet('scout', 'ab big orc'); meet('guard', 'aa big orc');
  assert.equal(N.find('ab big orc', 'r')?.id, scout.id);
  meet('guard', 'ab big orc');
  assert.equal(N.find('ab big orc', 'r')?.id, guard.id);
  // words not met lately say nothing: it's examined
  N.data.met!['ab big orc'].at = '2026-01-01T00:00:00Z';
  assert.equal(N.find('ab big orc', 'r'), undefined);
  // dead: known for its corpse's sake, for a few minutes
  N.died('aa big orc');
  assert.equal(N.find('aa big orc', 'r')?.id, guard.id);
  assert.ok(Date.now() - Date.parse(N.data.met!['aa big orc'].at) > 5 * 3600_000);
  N.reconcile();
  assert.equal(N.all.length, 2, 'not merged for reading alike');
});
