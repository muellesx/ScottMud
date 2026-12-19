import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Finances, parseCoins, worth } from '../src/renderer/finances';

test('finances: the bank, exactly, from the gnomes', () => {
  const f = new Finances(null);
  for (const l of ['The gnome says: You have placed the following money in our trust:', '      2 platinum coins', '      4 gold coins', '      0 silver coins', '      8 copper coins']) f.line(l);
  assert.deepEqual(f.data.bank!.coins, { platinum: 2, gold: 4, silver: 0, copper: 8 });
  f.line('You are handed two platinum, four gold and eight copper coins.');
  f.line('The gnome says: Since you no longer have any coins in our trust, I shall close your account.');
  assert.equal(worth(f.data.bank!.coins), 0);
  assert.deepEqual(f.data.held.coins, { platinum: 2, gold: 4, silver: 0, copper: 8 });
});

test('finances: what he carries, followed from line to line (a real shop run)', () => {
  const f = new Finances(null);
  f.inventory('eleven silver coins, five gold coins and three copper coins.');
  assert.ok(f.heldExact);
  f.line('You got 168 silver and 359 copper coins.');
  f.inventory('many silver coins, five gold coins and many copper coins.');
  assert.ok(f.heldExact, 'a count followed exactly stands against "many"');
  assert.deepEqual(f.data.held.coins, { platinum: 0, gold: 5, silver: 179, copper: 362 });
  f.onCommand('deposit coins');
  f.line('You pay 5 gold, 179 silver and 362 copper coins and get 1 platinum, 4 gold, 9 silver and 11 copper coins in return.');
  assert.deepEqual(f.data.held.coins, { platinum: 1, gold: 4, silver: 9, copper: 11 });
  f.line('> The gnome says: You deposited a platinum, four gold, nine silver and eleven copper coins.');
  assert.equal(worth(f.data.held.coins), 0);
  assert.ok(f.heldExact);
});

test('finances: "many" when nothing was followed is at least twelve; loot and buying', () => {
  const f = new Finances(null);
  f.inventory('many copper coins and two gold coins.');
  assert.ok(!f.heldExact);
  assert.equal(f.data.held.coins.copper, 12);
  f.line('You get a broken old dagger and four copper coins from the corpse of a meager male kobold.');
  assert.equal(f.data.held.coins.copper, 16);
  f.line('You order six creamed oatses and pay 10 copper coins.');
  assert.equal(f.data.held.coins.copper, 6);
  f.line('You take a huge heap of copper coins.');
  assert.ok(f.data.held.coins.copper >= 12);
  assert.deepEqual(parseCoins('two hundred sixty-one silver and one thousand two hundred seven copper coins')!.coins, { platinum: 0, gold: 0, silver: 261, copper: 1207 });
});

test('finances: training takes the fee silently (an estimate after it), minimizing at a bank makes it exact', () => {
  const f = new Finances(null, () => {}, () => 't');
  f.inventory('four platinum coins, eight gold coins, six silver coins and eight copper coins');
  assert.ok(f.heldExact);
  // the guild's price list, then one level of swords: its price comes off
  f.line('Swords            1 p       7 s  3 c  eminent layman       superior layman');
  f.line('Spellcraft             1 g  7 s  3 c  novice amateur       superior amateur');
  f.onCommand('improve swords');
  f.line('You improve your ability to use swords and achieve the rank of eminent layman.');
  assert.equal(worth(f.data.held.coins), 4 * 1728 + 8 * 144 + 6 * 12 + 8 - (1728 + 7 * 12 + 3));
  // several levels at once: (to³ - from³) × the guild's factor / 100 (lib/skill_raise.c sk_cost), the factor from its
  // one-level price (novice amateur, 11, for 231 copper: factor 70): from 10 to brilliant amateur, 19
  const before = worth(f.data.held.coins);
  f.onCommand('improve spellcraft max');
  f.line('You improve your ability to use spellcraft and achieve the rank of brilliant amateur.');
  assert.equal(before - worth(f.data.held.coins), Math.floor(19 ** 3 * 70 / 100) - Math.floor(10 ** 3 * 70 / 100));
  assert.ok(f.heldExact, 'still exact');
  // a skill not on the list: not known
  f.onCommand('improve climb max');
  f.line('You improve your ability to climb and achieve the rank of junior amateur.');
  assert.ok(!f.heldExact, 'an estimate now');
  // minimize at a bank: what comes back is everything he carries
  f.onCommand('minimize coins');
  f.line('You pay 7 gold, 255 silver and 563 copper coins and get 2 platinum, 1 silver and 6 copper coins in return.');
  assert.ok(f.heldExact);
  assert.deepEqual(f.data.held.coins, { platinum: 2, gold: 0, silver: 1, copper: 6 });
});

test('finances: gems and the sybarun coin from the Value line; gem worth from appraisal, then a sale', () => {
  const f = new Finances(null);
  f.inventory('three copper coins, five gold coins, five platinum coins, a sybarun coin, a fire opal and two red rubies.');
  assert.deepEqual(f.data.gems, { 'fire opal': 1, 'red ruby': 2 });
  assert.deepEqual(f.data.tokens, { 'sybarun coin': 1 });
  assert.deepEqual(f.data.held.coins, { platinum: 5, gold: 5, silver: 0, copper: 3 });
  assert.deepEqual(f.unvaluedGems(), ['fire opal', 'red ruby']);
  f.line('You estimate that the weight is 5 grams and you guess its volume is 5 millilitres. You assess the fire opal to be worth 6 gold and 7 silver coins.');
  f.line('You assess the fire opal to be worth 6 gold and 7 silver coins.');
  assert.equal(f.gemWorth('fire opal'), 6 * 144 + 7 * 12);
  f.onCommand('sell ruby');
  f.line('You got two platinum coins.');
  assert.deepEqual(f.data.gemValue?.['red ruby'], { cc: 2 * 1728, how: 'sold', at: f.data.gemValue!['red ruby'].at });
  const t = f.gemTotals();
  assert.equal(t.carried, 6 * 144 + 7 * 12 + 2 * 2 * 1728);
  assert.ok(t.appraised);
});

test('finances: gems in the gnomes\' care, per bank', () => {
  const f = new Finances(null);
  f.inventory('a red ruby.');
  f.line('You have the following gems in the care of the Gnomes of Genesis:', 'Bank of Gondor');
  f.line('   2 red rubies');
  f.line('   1 fire opal');
  f.prompt();
  assert.deepEqual(f.data.bankGems, { 'Bank of Gondor': { 'red ruby': 2, 'fire opal': 1 } });
  f.line('You have no gems in the care of the Gnomes of Genesis.');
  assert.deepEqual(f.data.bankGems, {});
});

test('finances: the appraisal worded either way', () => {
  const f = new Finances(null);
  f.inventory('a red ruby.');
  f.line('You guess that the weight is 2 grams and you determine its volume is 1 millilitres. You appraise the red ruby to be worth 2 platinum and 3 gold coins.');
  assert.equal(f.gemWorth('red ruby'), 2 * 1728 + 3 * 144);
});
