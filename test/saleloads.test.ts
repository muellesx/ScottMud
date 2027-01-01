import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sellLoads, stepsBetween, timeToBank, type LoadDeps } from '../src/renderer/saleloads';
import { Supplies } from '../src/renderer/supplies';

/** A shop, a pack on its floor and a horse with a saddlebag; Scar lifts so many things at a time (replies as in his log of 2026-12-29). */
function shop(o: { hand?: string[]; pack?: string[]; bag?: string[]; lift: number; buys?: (x: string) => boolean; shop?: boolean; noHorse?: boolean; kept?: string[] }) {
  const hand = [...(o.hand ?? [])], pack = [...(o.pack ?? [])], bag = [...(o.bag ?? [])], sold: string[] = [], cmds: string[] = [], checked: string[] = [];
  const out = (from: string[]) => { const n = from.splice(0, Math.max(0, o.lift - hand.length)); hand.push(...n); return n; };
  const d: LoadDeps = {
    pack: o.pack ? 'haversack' : null, steed: o.bag ? 'empty saddlebag on horse' : null, connected: () => true, only: () => undefined,
    act: async c => {
      cmds.push(c);
      if (c === 'get all from haversack') { const n = out(pack); return n.length ? `You get ${n.join(', ')} from the stout black haversack (open).` : 'The heavy steel chainmail is too heavy.'; }
      if (c === 'empty saddlebag on horse') { if (o.noHorse) return 'What?'; const n = out(bag); return n.length ? `You retrieve ${n.join(', ')} from the leather saddlebag (open).` : "You didn't retrieve anything from the leather saddlebag (open)."; }
      if (c !== 'sell all') throw new Error(c);
      if (o.shop === false) return 'What?';
      const n = hand.filter(x => checked.includes(x) && !(o.kept ?? []).includes(x) && (o.buys?.(x) ?? true)).slice(0, 20);
      assert.ok(hand.every(x => checked.includes(x)), 'nothing is up for sale unchecked');
      for (const x of n) hand.splice(hand.indexOf(x), 1);
      sold.push(...n); return n.length ? `You got 5 gold coins.\nYou sold ${n.join(', ')}.` : 'Nothing sold.';
    },
    ready: async () => { checked.push(...hand); return true; },
    sale: r => (/You got/.test(r) ? 720 : 0), refused: r => /^What\?/.test(r), steedRefused: r => /^What\?/.test(r),
  };
  return { d, hand, pack, bag, sold, cmds };
}
const things = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p} ${i}`);

test('a sale empties the pack and then the saddlebag, a load at a time, until both are empty', async () => {
  const s = shop({ hand: things('axe', 3), pack: things('helmet', 13), bag: things('chainmail', 34), lift: 6 });
  assert.equal(await sellLoads(s.d), true);
  assert.equal(s.sold.length, 50); assert.deepEqual([s.hand, s.pack, s.bag], [[], [], []]);
});

test('loaded to the limit already: what he has in hand is sold first, then the pack is asked again', async () => {
  const s = shop({ hand: things('axe', 6), pack: things('helmet', 2), bag: things('chainmail', 2), lift: 6 });
  await sellLoads(s.d); assert.equal(s.sold.length, 10);
});

test('only a saddlebag, only a pack, no horse here, and nobody who buys', async () => {
  const a = shop({ bag: things('mace', 9), lift: 4 }); await sellLoads(a.d); assert.equal(a.sold.length, 9);
  const b = shop({ pack: things('mace', 9), lift: 4 }); await sellLoads(b.d); assert.equal(b.sold.length, 9);
  const c = shop({ pack: things('mace', 2), bag: things('axe', 2), lift: 4, noHorse: true }); assert.equal(await sellLoads(c.d), true); assert.equal(c.sold.length, 2);
  const e = shop({ pack: things('mace', 2), lift: 4, shop: false }); assert.equal(await sellLoads(e.d), false);
});

test('what this shop won\'t take fills his hands: it stops, and never goes round and round', async () => {
  const s = shop({ bag: [...things('fur', 5), ...things('axe', 5)], lift: 4, buys: x => x.startsWith('axe') });
  assert.equal(await sellLoads(s.d), true);
  assert.equal(s.hand.length, 4); assert.equal(s.bag.length, 6); assert.ok(s.cmds.length < 8);
});

test('the saddlebag emptied or filled: his things are kept in step', () => {
  const s = new Supplies(null);
  s.data.carried = []; s.data.steed = { name: 'swift chestnut horse', at: '' };
  s.data.steedBag = { bag: 'leather saddlebag', contents: [{ name: 'heavy steel mace', count: 1 }, { name: 'black iron chainmail', count: 5 }], at: '' };
  assert.ok(s.onItemEvent('You retrieve two black iron chainmails and a heavy steel mace from the leather saddlebag (open).'));
  assert.deepEqual(s.data.steedBag.contents.map(c => [c.name, c.count]), [['black iron chainmail', 3]]);
  assert.deepEqual(s.toSell().sort(), ['2 × black iron chainmail', 'heavy steel mace']);
  s.onItemEvent('You store two black iron chainmails in the leather saddlebag (open).');
  assert.equal(s.data.steedBag.contents[0].count, 5); assert.deepEqual(s.toSell(), ['heavy steel mace']);
  delete s.data.steedBag; s.onItemEvent('You retrieve a long steel spear from the leather saddlebag (open).');
  assert.equal(s.data.steedBag, undefined, 'a bag never listed is not taken for an empty one');
  assert.ok(!s.onItemEvent("You didn't retrieve anything from the leather saddlebag (open)."));
});

import { LOOT } from '../src/renderer/equipment';
test('what comes out of the saddlebag is looked at like any loot (a rare thing kept, a better one held back)', () => {
  assert.equal(LOOT.exec('You retrieve an unusual heavy mace and a long steel spear from the leather saddlebag (open).')?.[1], 'an unusual heavy mace and a long steel spear');
  assert.equal(LOOT.exec("You didn't retrieve anything from the leather saddlebag (open)."), null);
});

test('coins fill him up: the pack goes back on first, he banks and carries on until the saddlebag is empty', async () => {
  // each thing sold leaves coins that take a third of its room; the bank takes them
  const bag = things('chainmail', 40), pack = things('helmet', 4), hand: string[] = []; let coins = 0, trips = 0; const log: string[] = [];
  const room = () => Math.max(0, Math.floor(8 - coins / 3) - hand.length);
  const d: LoadDeps = {
    pack: 'haversack', steed: 'empty saddlebag on horse', connected: () => true, only: () => undefined, ready: async () => true,
    act: async c => {
      if (c === 'sell all') { const n = hand.splice(0); coins += n.length; return n.length ? `You got 1 gold coin.\nYou sold ${n.join(', ')}.` : 'Nothing sold.'; }
      const from = c === 'empty saddlebag on horse' ? bag : pack, n = from.splice(0, room()); hand.push(...n);
      if (from === bag && n.length) log.push('horse');
      return n.length ? `You ${from === bag ? 'retrieve' : 'get'} ${n.join(', ')} from it.` : "You didn't retrieve anything.";
    },
    sale: r => (/You got/.test(r) ? 1 : 0), refused: () => false, steedRefused: () => false,
    packDone: async () => { log.push('pack back'); },
    bank: async came => { if (!timeToBank({ coinKg: coins, waiting: bag.length, came: came ? came.split(',').length : 0 })) return false; trips++; coins = 0; return true; },
  };
  assert.equal(await sellLoads(d), true);
  assert.equal(bag.length + pack.length + hand.length, 0); assert.ok(trips >= 1 && trips <= 3, `${trips} trips`);
  assert.equal(log[0], 'pack back');
});

test('a bank trip only when coins are the trouble', () => {
  assert.equal(timeToBank({ coinKg: 54, waiting: 35, came: 1 }), true);
  assert.equal(timeToBank({ coinKg: 54, waiting: 35, came: 0 }), true);
  assert.equal(timeToBank({ coinKg: 54, waiting: 35, came: 8 }), false, 'still lifting plenty');
  assert.equal(timeToBank({ coinKg: 54, waiting: 0, came: 1 }), false, 'nothing left to sell');
  assert.equal(timeToBank({ coinKg: 54, waiting: 1, came: 2 }), false, 'the last of it comes next');
  assert.equal(timeToBank({ coinKg: 3, waiting: 35, came: 0 }), false, 'not his coins');
});

test('steps to a bank and back: round a dangerous room, never by ship, not too far', () => {
  const r = { shop: { exits: { n: 'bad', e: 'a' } }, bad: { exits: { n: 'bank' } }, a: { exits: { n: 'b', w: 'shop' } }, b: { exits: { w: 'bank' } }, bank: { exits: { e: null, enter: 'shop' }, transit: { enter: {} } } };
  assert.equal(stepsBetween(r, 'shop', 'bank', () => false), 2);
  assert.equal(stepsBetween(r, 'shop', 'bank', id => id === 'bad'), 3);
  assert.equal(stepsBetween(r, 'shop', 'bank', id => id === 'bad', 2), null);
  assert.equal(stepsBetween(r, 'bank', 'shop', () => false), null, 'only a ship back');
});
