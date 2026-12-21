import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Encounter } from '../src/renderer/combat';

test('encounter: the aggro list: attacked on top, joiners at the bottom, a new attack on top, the next one after a kill', () => {
  const e = new Encounter();
  e.onLine('You attack the orcish runt.');
  e.onLine('The orcish warrior attacks you!');
  e.onLine('> The mangy grey wolf attacks you!');
  assert.deepEqual(e.list.map(f => f.desc), ['orcish runt', 'orcish warrior', 'mangy grey wolf']);
  e.onLine('You attack the mangy grey wolf.');
  assert.deepEqual(e.list.map(f => f.desc), ['mangy grey wolf', 'orcish runt', 'orcish warrior'], 'the newly attacked on top, the rest down one');
  e.onLine('You killed the mangy grey wolf.');
  e.onLine('The mangy grey wolf died.');
  assert.equal(e.focus?.desc, 'orcish runt', 'turned to the next one down');
  e.onLine('The orcish warrior hits you hard.');
  assert.equal(e.list.length, 2, 'already on the list');
  assert.ok(e.health('orcish runt', 'The orcish runt is in a very bad shape.'));
  assert.equal(e.focus?.word, 'in a very bad shape');
  assert.ok(e.focus!.health! < 0.4);
  e.onLine('You panic and flee south.');
  assert.equal(e.active, false);
});

test('encounter: replies about another mob of the same kind are not its health; the game\'s combat lines keep the list right', async () => {
  const { YOU_HIT, foeWord } = await import('../src/renderer/combat');
  const e = new Encounter();
  e.onLine('The stunted male kobold attacks you!');
  assert.equal(e.health('stunted male kobold', 'The lethargic male kobold is feeling very well.'), false, 'the game answered about another kobold');
  assert.ok(e.health('stunted male kobold', 'The stunted male kobold seems to be sore.'));
  assert.equal(e.focus?.word, 'sore');
  assert.equal(foeWord(e.focus!), 'stunted kobold');
  e.onLine('A puny male kobold is fighting you.');
  assert.deepEqual(e.list.map(f => f.desc), ['stunted male kobold', 'puny male kobold']);
  e.onLine('You are in combat with the puny male kobold.');
  assert.equal(e.focus?.desc, 'puny male kobold');
  for (const l of ['You stab the stunted male kobold\'s body with your short broad cutlass.', 'You swing at the feeble male kobold\'s body with your cutlass, but his fur protects him.', 'You cut deeply into the orcish warrior\'s head with your whip.', 'You seriously cut the orcish runt\'s legs with your whip.'])
    assert.ok(YOU_HIT.test(l), l);
});

test('compare stats: weaker, stronger or even, from the reply\'s phrases', async () => {
  const { judgeCompare } = await import('../src/renderer/combat');
  assert.equal(judgeCompare('You are much stronger than the lurid soul.\nThe lurid soul is weaker than you.'), 'weaker');
  assert.equal(judgeCompare('The impressive male human is a lot stronger than you.\nYou are somewhat less agile than him.'), 'stronger');
  assert.equal(judgeCompare('You and the goblin seem about the same.'), 'even');
  assert.equal(judgeCompare('What?'), undefined);
});

test('encounter: "You attack the X, while …" names just the X', () => {
  const e = new Encounter();
  e.onLine('You attack the small legion guard, while a small legion guard is also fighting you.');
  assert.deepEqual(e.list.map(f => f.desc), ['small legion guard']);
});

test('encounter: a foe that flees comes off the list (and isn\'t back next fight); one gone quiet is dropped after a kill', () => {
  const e = new Encounter();
  e.onLine('The skinny male kobold attacks you!');
  e.onLine('The pathetic male kobold attacks you!');
  e.onLine('The pathetic male kobold panics and flees northwest.');
  assert.deepEqual(e.list.map(f => f.desc), ['skinny male kobold']);
  e.onLine('You killed the skinny male kobold.');
  assert.equal(e.active, false, 'nobody left: the map comes back');
  e.onLine('You attack the lethargic male kobold.');
  assert.deepEqual(e.list.map(f => f.desc), ['lethargic male kobold'], 'the one that fled isn\'t carried into the next fight');
  // a foe on the list that hasn't been in the fight for a while goes when another dies
  e.onLine('The feeble male kobold attacks you!');
  e.list.find(f => f.desc === 'feeble male kobold')!.active = Date.now() - 20_000;
  e.onLine('The lethargic male kobold lightly bruises your legs with his club.');
  e.onLine('You killed the lethargic male kobold.');
  assert.equal(e.active, false);
});

test('encounter: the game\'s "in combat with X, while Y and Z are also fighting you", turning to the next, and joiners by their blows', () => {
  const e = new Encounter();
  e.onLine('You attack the squallid male kobold.');
  e.onLine('The puny male kobold barely scrapes your body with his worn shortsword.');
  e.onLine('The meager male kobold lightly bruises your right arm with his worn wooden club.');
  assert.deepEqual(e.list.map(f => f.desc), ['squallid male kobold', 'puny male kobold', 'meager male kobold'], 'joined by hitting him');
  e.onLine('You killed the squallid male kobold.');
  e.onLine('You turn to attack the lethargic male kobold.');
  assert.equal(e.focus?.desc, 'lethargic male kobold');
  const f = new Encounter();
  f.onLine('You are in combat with the lethargic male kobold, while a meager male kobold and a puny male kobold are also fighting you.');
  assert.deepEqual(f.list.map(x => x.desc), ['lethargic male kobold', 'meager male kobold', 'puny male kobold']);
});

test('encounter: each foe\'s fight is reported: joined, then killed, it fled, or Scar died', () => {
  const e = new Encounter();
  const seen: string[] = [];
  e.onFoe = (d, w) => seen.push(`${d}:${w}`);
  e.onLine('The puny male kobold attacks you!');
  e.onLine('You attack the meager male kobold.');
  e.onLine('The puny male kobold panics and flees east.');
  e.onLine('You killed the meager male kobold.');
  assert.deepEqual(seen, ['puny male kobold:joined', 'meager male kobold:joined', 'puny male kobold:fled', 'meager male kobold:killed']);
});

test('encounter: a kill\'s time is the time the foe had Scar\'s focus (waiting its turn doesn\'t count)', async () => {
  const e = new Encounter();
  const times: Record<string, number> = {};
  e.onFoe = (d, w, ms) => { if (w === 'killed') times[d] = ms ?? -1; };
  e.onLine('You attack the meager male kobold.');
  e.onLine('The puny male kobold attacks you!');
  await new Promise(r => setTimeout(r, 120));
  e.onLine('You killed the meager male kobold.'); // the puny one takes the focus now
  await new Promise(r => setTimeout(r, 60));
  e.onLine('You killed the puny male kobold.');
  assert.ok(times['meager male kobold'] >= 100, `meager ${times['meager male kobold']}`);
  assert.ok(times['puny male kobold'] < 110, `puny ${times['puny male kobold']}: only its own time on top, not its wait`);
});

test('encounter: Scar\'s own blows say who has his focus', () => {
  const e = new Encounter();
  e.onLine('An ugly male orc is fighting you.');
  e.onLine('The angry male uruk attacks you!');
  assert.equal(e.focus?.desc, 'ugly male orc');
  e.onLine("You stab the angry male uruk's body with your short broad cutlass.");
  assert.equal(e.focus?.desc, 'angry male uruk');
  assert.equal(e.list.length, 2);
  e.onLine('You killed the angry male uruk.');
  assert.equal(e.focus?.desc, 'ugly male orc');
});

test('encounter: two foes of the same description are two foes', () => {
  const e = new Encounter();
  const killed: string[] = [];
  e.onFoe = (d, w) => { if (w === 'killed') killed.push(d); };
  e.onLine('The thin male orc attacks you!');
  e.onLine('The thin male orc attacks you!');
  e.onLine('The scary male orc attacks you!');
  assert.equal(e.list.length, 3);
  assert.equal(e.count('thin male orc'), 2);
  e.onLine("You jab the thin male orc's body with your short broad cutlass.");
  e.health('thin male orc', 'The thin male orc is at death\'s door.', 0);
  e.health('thin male orc', 'The thin male orc is feeling very well.', 1);
  assert.equal(e.list[0].word, "at death's door");
  e.onLine('The thin male orc died.');
  e.onLine('You killed the thin male orc.'); // (the same death said twice: only one is gone)
  assert.equal(killed.length, 1);
  assert.equal(e.count('thin male orc'), 1);
  e.onLine('You turn to attack the thin male orc.');
  assert.equal(e.list[0].desc, 'thin male orc');
  assert.equal(e.list[0].word, 'feeling very well');
  assert.equal(e.list.length, 2);
});

test('encounter: "while two thin male orcs are also fighting you" is two of them', () => {
  const e = new Encounter();
  e.onLine('You are in combat with the scary male orc, while two thin male orcs are also fighting you.');
  assert.equal(e.count('thin male orc'), 2);
  assert.equal(e.list.length, 3);
});

test('counted: the plural on the head noun, "of" phrases too', async () => {
  const { counted } = await import('../src/renderer/combat');
  assert.deepEqual(counted('Three orcish runts'), { n: 3, desc: 'orcish runt' });
  assert.deepEqual(counted('two corpses of orcish runts'), { n: 2, desc: 'corpse of an orcish runt' });
  assert.deepEqual(counted('a corpse of an orcish runt'), { n: 1, desc: 'corpse of an orcish runt' });
});

test('encounter: a blow named for its foe ("The attack from the X strikes you…", stoneskin) is that foe, not another', () => {
  const e = new Encounter();
  e.onLine('You attack the wicked yellow-eyed orc.');
  e.onLine('The attack from the wicked yellow-eyed orc strikes you, but the impact seems to be deadened so that it does not hurt you as much as it should have.');
  assert.deepEqual(e.list.map(f => f.desc), ['wicked yellow-eyed orc']);
  e.onLine('The attack from the malevolent bloody orc strikes you, but the impact seems to be deadened so that it does not hurt you as much as it should have.');
  assert.deepEqual(e.list.map(f => f.desc), ['wicked yellow-eyed orc', 'malevolent bloody orc'], 'one not yet listed joins under its own name');
});

test('encounter: a special move that hurts ("charges you headlong and hurts you slightly") is its foe, not a foe named for the move', () => {
  const e = new Encounter();
  e.onLine('You attack the testy broad male orc.');
  e.onLine('The testy broad male orc charges you headlong and hurts you slightly.');
  assert.deepEqual(e.list.map(f => f.desc), ['testy broad male orc']);
});

test('encounter: assisting a teammate is attacking their foe', () => {
  const e = new Encounter();
  e.onLine('You assist Drorik and attack the savage big orc.');
  assert.deepEqual(e.list.map(f => f.desc), ['savage big orc']);
});
