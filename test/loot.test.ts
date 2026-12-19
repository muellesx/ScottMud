import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordsToNumber, coinWords, parseLoot, shareDeposit, LOOTED, DEPOSITED } from '../src/renderer/loot';

test('loot: number words, deposits and corpses', () => {
  assert.equal(wordsToNumber('one hundred seventy-five'), 175);
  assert.equal(wordsToNumber('four hundred eleven'), 411);
  assert.equal(wordsToNumber('a'), 1);
  assert.equal(coinWords('one hundred seventy-five silver and three hundred ninety-seven copper'), 175 * 12 + 397);
  assert.equal(coinWords('a platinum, ten gold, eighty-nine silver and four hundred eleven copper'), 1728 + 1440 + 89 * 12 + 411);
  const d = DEPOSITED.exec('The gnome says: You deposited one hundred forty-five silver and six hundred fifty-six copper coins.')!;
  assert.equal(coinWords(d[1]), 145 * 12 + 656);
  const l = LOOTED.exec('You get a broken old dagger and four copper coins from the corpse of a meager male kobold.')!;
  assert.equal(l[2], 'meager male kobold');
  assert.deepEqual(parseLoot(l[1]), { items: ['broken old dagger'], coinsCc: 4 });
  assert.deepEqual(parseLoot('nine silver coins, two old daggers and a patchwork fur').items, ['old dagger', 'old dagger', 'patchwork fur']);
  // a deposit of 100 shared: a corpse with only 4 coins gets less than one with three items
  const drops = [{ desc: 'a', items: [], coinsCc: 4, at: '' }, { desc: 'b', items: ['x', 'y', 'z'], coinsCc: 0, at: '' }];
  const shares = shareDeposit(drops, 100, () => undefined);
  assert.ok(shares[0] < shares[1]);
  assert.ok(Math.abs(shares[0] + shares[1] - 100) < 1e-9);
});
