import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lodging } from '../src/renderer/places';
import { roomCommands } from '../src/renderer/roomcommands';
import { resultText } from '../src/renderer/commandresult';

const room = (over = {}) => ({ id: 'r', name: 'An inn.', exits: {}, ...over }) as Parameters<typeof lodging>[0];
const cmd = (c: string, reply: string, over = {}) => lodging(room(over), [{ cmd: c, reply }])?.cmd;

test('lodging: a sign, a menu, the innkeeper or a room taken shows it, with its command (Scar\'s logs)', () => {
  assert.equal(cmd('read sign', "The list reads:\n    Lodging ...........................1 pc\nYou rent a room with 'rent room'."), 'rent room');
  assert.equal(cmd('read sign', '  | Cots in the common room  |\n  | are available for sale for 40cc if |\n  | you <buy key>. |'), 'buy key');
  assert.equal(cmd('ask old human menu', 'If you want to spend the night, you will have to buy a key.'), 'buy key');
  assert.equal(cmd('buy room', 'You order a single room to spend the night in Edoras and pay 1 gold coin.'), 'buy room');
  assert.equal(cmd('[Claude] buy key', 'You pay 12 silver coins and order yourself wooden key.'), 'buy key');
  assert.ok(lodging(room(), [{ cmd: 'read menu', reply: 'HOT MEALS:\n   Onion Soup       ...      2 sc\n   Key for a room        ...        1 gc\n' }])); // (the Silver Swan)
  const menu = lodging(room(), [{ cmd: 'read menu', reply: 'An Apple   25 cc\n\n   Rent a room for the night   1 gc\n' }]);
  assert.ok(menu && !menu.cmd); // (on the menu, but not how: no command made up)
});

test('lodging: not the bedroom it\'s for, a book, or a refusal', () => {
  assert.equal(lodging(room({ desc: 'If you have purchased a key downstairs, you may <start here>.' }), []), undefined);
  assert.equal(lodging(room({ summary: 'A key bought from the barkeep (40cc, "buy key" in the bar) unlocks one.' }), []), undefined);
  assert.equal(lodging(room(), [{ cmd: 'read holy war', reply: 'Instead of a lofty mansion we shall have lowly lodgings.' }]), undefined);
  assert.equal(lodging(room(), [{ cmd: 'buy room', reply: 'There is no room of that sort in stock.' }]), undefined);
});

test('lodging: its command is on the room\'s list, tried or not', () => {
  const has = (id: string) => id === 'lodging', list = (es: { cmd: string; reply: string }[]) => roomCommands({ exits: {} }, es, { has, lodging: 'buy key' }).find(c => c.cmd === 'buy key')!;
  assert.equal(resultText(list([]).result!, has), 'Rents a room');
  assert.equal(list([{ cmd: 'buy key', reply: 'You pay 12 silver coins and order yourself wooden key.' }]).worked, 1);
});
