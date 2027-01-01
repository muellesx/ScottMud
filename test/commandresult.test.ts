import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultChoices, resultOf, resultText, type Has } from '../src/renderer/commandresult';
import { roomCommands } from '../src/renderer/roomcommands';

const has = (...ids: string[]): Has => id => ids.includes(id);
const none = { exits: {} };

test('expected result: from the room\'s flags, and its words follow them', () => {
  assert.deepEqual(resultOf('buy beer', none, has('drink')), { is: 'buys' });
  assert.equal(resultText({ is: 'buys' }, has('drink')), 'Buys drink');
  assert.equal(resultText({ is: 'buys' }, has('food', 'drink')), 'Buys food and drink');
  assert.equal(resultText({ is: 'lists' }, has('weapons', 'armour'), ['armour']), 'Lists armour');
  assert.equal(resultText({ is: 'mends' }, has('weaponSmith')), 'Mends weapons');
  assert.equal(resultOf('learn axe', none, has()), null); // (not on record as a trainer: nothing made up)
  assert.deepEqual(resultOf('buy ticket', { exits: {}, transit: { 'board ship': {} } }, has()), { is: 'ticket' });
});

test('expected result: what the game\'s answer says he got', () => {
  assert.equal(resultText(resultOf('crop me', none, has(), 'You receive a riding crop.')!, has()), 'Gives a riding crop');
  assert.equal(resultText(resultOf('request map', none, has(), 'The clerk gives you a small map from a drawer.')!, has()), 'Gives a small map');
  assert.equal(resultOf('list', none, has(), 'You get 5 silver coins.'), null);
});

test('expected result: only what the room can have is offered', () => {
  const ids = resultChoices({ exits: { east: null } }, has('library')).map(x => x.is);
  assert.ok(ids.includes('borrows') && ids.includes('opens') && !ids.includes('buys') && !ids.includes('ticket') && !ids.includes('trains'));
});

test('commands: exits, listings and a shop shut at night give result and dependency by themselves', () => {
  const r = { exits: { east: null }, prereq: { east: ['pull lever'] }, transit: { 'board ship': {}, disembark: {} } };
  const by = Object.fromEntries(roomCommands(r, [{ cmd: 'buy beer', reply: 'You buy a beer.' }, { cmd: 'exa door', reply: 'A sign says: Closed at night.' }], { has: has('drink'), listings: [{ cmd: 'read menu', ids: ['drink'] }], spread: new Map([['buy', 40]]) }).map(c => [c.cmd, c]));
  assert.deepEqual(by['pull lever'].result, { is: 'opens', exit: 'east' });
  assert.deepEqual([by['board ship'].result!.is, by.disembark.result!.is], ['boards', 'lands']);
  assert.deepEqual([by['read menu'].result!.is, by['read menu'].when], ['lists', { on: 'day' }]);
  assert.deepEqual([by['buy beer'].result!.is, by['buy beer'].when], ['buys', { on: 'day' }]);
});
