import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLeftover } from '../src/renderer/detritus';
import { gather, LOOT_AREAS, lootRun, type LootGame } from '../src/renderer/lootrun';

/** A small Cair Andros: rooms with things on the floor and in corpses, a horse that carries `bag` things, hands that hold `lift`. */
function world(o: { rooms: { floor?: number; corpses?: number[]; torch?: boolean; player?: boolean; stuck?: boolean }[]; bag?: number; pack?: number; lift?: number; shopBuys?: boolean; bagAt?: number }) {
  const log: string[] = [], rooms = o.rooms.map(r => ({ floor: r.floor ?? 0, corpses: [...(r.corpses ?? [])], torch: !!r.torch, player: !!r.player, stuck: !!r.stuck }));
  let at = 0, hands = 0, horse = o.bagAt ?? 0, pack = 0; const done = new Set<number>(), st = { halt: null as string | null, sold: 0 };
  const lift = o.lift ?? 6, list = (n: number) => n === 1 ? 'a heavy steel chainmail' : `${['', '', 'two', 'three', 'four', 'five', 'six'][n]} heavy steel chainmails`;
  const take = (n: number, from = ''): [number, string] => { const k = Math.min(n, lift - hands); hands += k; return [k, [n > k ? 'The heavy steel chainmail is too heavy.' : '', k ? `You get ${list(k)}${from}.` : ''].filter(Boolean).join('\n')]; };
  const g: LootGame = {
    next: () => { const i = [at, ...rooms.keys()].find(k => !done.has(k)); return i === undefined ? null : String(i); },
    go: async id => { at = Number(id); log.push(`go ${id}`); return true; },
    look: async () => { const r = rooms[at]; return r.player ? null : { corpses: r.corpses.length, any: r.floor > 0 || r.corpses.length > 0 || r.torch || r.stuck }; },
    act: async c => {
      log.push(c); const r = rooms[at];
      if (c === 'get all') { if (r.stuck) return 'The statue is too heavy.'; const [k, t] = take(r.floor); r.floor -= k; const tt = r.torch ? '\nYou get a burning wooden torch.' : ''; r.torch = false; return (t + tt).trim() || 'Nothing taken.'; }
      const m = /^get all from (first|second|third) corpse$/.exec(c);
      if (m) { const i = ['first', 'second', 'third'].indexOf(m[1]); if (!r.corpses[i]) return 'Get what?'; const [k, t] = take(r.corpses[i], ' from the corpse of a dire vigorous male human'); r.corpses[i] -= k; return t; }
      if (c === 'fill saddlebag on horse') { const k = Math.min(hands, (o.bag ?? 99) - horse); if (!k) return 'You didn\'t put anything in the leather saddlebag (open).'; hands -= k; horse += k; return `You store ${list(k)} in the leather saddlebag (open).`; }
      if (c === 'fill haversack') { const k = Math.min(hands, (o.pack ?? 0) - pack); if (!k) return 'You didn\'t put anything in the stout black haversack (open).'; hands -= k; pack += k; return `You store ${list(k)} in the stout black haversack (open).`; }
      return 'Ok.';
    },
    fill: 'fill saddlebag on horse', pack: o.pack ? 'fill haversack' : null, dropTorches: true,
    done: id => { done.add(Number(id)); }, loaded: () => horse > 0, halt: () => st.halt,
    sell: async () => { const n = hands + horse + pack; log.push(`sell ${n}`); if (o.shopBuys === false) return { cc: 0 }; hands = horse = pack = 0; st.sold += n; return { cc: n * 100 }; },
  };
  return { g, log, st, rooms };
}

test('gathers floor and corpses, sells when the bags are full, and goes back for the rest', async () => {
  const w = world({ rooms: [{ floor: 9 }, { corpses: [5, 7] }, {}, { floor: 4 }], bag: 10, pack: 3, lift: 6 });
  const r = await lootRun(w.g);
  assert.equal(w.st.sold, 25);
  assert.equal(r.cc, 2500);
  assert.ok(r.trips >= 2);
  assert.equal(r.ended, 'nothing left to gather');
  assert.ok(w.rooms.every(x => !x.floor && x.corpses.every(c => !c)));
});
test('a bare room gets no command, and one with another player in it is left alone', async () => {
  const w = world({ rooms: [{}, { floor: 5, player: true }] });
  const r = await lootRun(w.g);
  assert.deepEqual(w.log, ['go 0', 'go 1']);
  assert.equal(r.things, 0);
});
test('burning torches, which no bag takes, are dropped again and are not taken for a full bag', async () => {
  const w = world({ rooms: [{ torch: true, floor: 2 }] });
  const r = await gather(w.g, 0);
  assert.equal(r.how, 'bare');
  assert.equal(w.log.at(-1), 'drop torches');
});
test('something nobody can lift is not a full bag', async () => {
  const w = world({ rooms: [{ stuck: true }] });
  assert.deepEqual(await gather(w.g, 0), { how: 'bare', things: 0 });
});
test('stops at once when told to, and when the shop buys nothing', async () => {
  const w = world({ rooms: [{ floor: 5 }] }); w.st.halt = 'a fight';
  assert.equal((await lootRun(w.g)).ended, 'a fight');
  assert.deepEqual(w.log, []);
  assert.equal((await lootRun(world({ rooms: [{ floor: 5 }], shopBuys: false }).g)).ended, 'the shop bought nothing');
});
test('a saddlebag loaded beforehand is sold even with nothing left to gather', async () => {
  const w = world({ rooms: [{}], bagAt: 7 });
  assert.equal((await lootRun(w.g)).cc, 700);
});
test('the game\'s own words: a wrapped list, plurals and corpses', async () => {
  const said = ['You get two black iron greaveses, Gondorian steel bracers, a sturdy Gondorian\nshield and a burning wooden torch from the corpse of a dire vigorous male human.', 'You store a sturdy Gondorian shield, Gondorian steel bracers and two black iron\ngreaveses in the leather saddlebag (open).', 'Nothing taken.', 'Ok.'];
  const w = world({ rooms: [{}] }); let i = 0; w.g.act = async () => said[i++];
  assert.deepEqual(await gather(w.g, 0), { how: 'bare', things: 4 });
});
test('leftovers are left behind, and the ones left in his hands are not a full saddlebag (his run of 2026-12-31: sold 20 things where it holds 55)', async () => {
  const said = [
    'You get two human ribs, four human teeth, a human thighbone, two black iron greaveses and a flask of oil.', 'You store a flask of oil and two black iron greaveses in the leather saddlebag (open).',
    'You get two heavy steel chainmails and a human jaw.', 'You store two heavy steel chainmails in the leather saddlebag (open).', 'Nothing taken.'];
  const w = world({ rooms: [{}] }), sent: string[] = []; let i = 0; w.g.act = async c => { sent.push(c); return said[i++] ?? 'You didn\'t put anything in the leather saddlebag (open).'; };
  assert.deepEqual(await gather(w.g, 0), { how: 'bare', things: 5 });
  assert.equal(sent.at(-1), 'drop leftovers');
  assert.equal(sent.length, 6, 'no fill with only leftovers in hand');
});
test('gear the saddlebag has no room for is still a full one, whatever else is in his hands', async () => {
  const said = ['You get two human ribs, a black iron helmet and a black iron chainmail.', 'You store a black iron helmet in the leather saddlebag (open).', 'Nothing taken.', 'You didn\'t put anything in the leather saddlebag (open).'];
  const w = world({ rooms: [{}] }); let i = 0; w.g.act = async () => said[i++];
  assert.equal((await gather(w.g, 0)).how, 'full');
});
test('Cair Andros is its lower levels, not the ford or the plain', () => {
  const a = LOOT_AREAS[0].rooms;
  for (const n of ['Inside the lower barracks in Cair Andros', 'Hallway in the lower levels of Cair Andros', 'Corridor in the lower levels of Cair Andros']) assert.ok(a.test(n));
  for (const n of ['Inside the fort at Cair Andros', 'A ford across the Anduin River at Cair Andros', 'In Anorien, along the Anduin near Cair Andros']) assert.ok(!a.test(n));
});

test('leftovers told from loot by the game\'s own names', () => {
  for (const n of ['four human teeth', 'a human thighbone', 'six human ribs', 'two kroug kidneys', 'three kroug nails', 'a dark elf tooth', '19 human ribs', 'a uruk kneecap', 'two kroug meats']) assert.ok(isLeftover(n), n);
  for (const n of ['a black iron helmet', 'Gondorian steel greaves', 'a flask of oil', 'a hot rack of lamb', 'a shortcake finger', 'a handful of narrow sharply toothed leaves', 'a heavy steel mace', 'a thin black knife', 'a twisted elven skull', 'a ghastly skeletal skull', 'dried meat']) assert.ok(!isLeftover(n), n);
});
