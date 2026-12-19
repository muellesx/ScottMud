import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drinkPlaces } from '../src/renderer/supplies';

test('drinks: a menu with drinks and prices; a pub whose write-up serves them; not a pack shop with a stout haversack', () => {
  const rooms = [
    { id: 'pub', name: 'The Foaming Mug' }, { id: 'inn', name: 'The Prancing Pony Inn', summary: 'Butterbur serves ale and wine at the bar.' },
    { id: 'pack', name: 'The Pack Shop' }, { id: 'street', name: 'A street. The Prancing Pony is north of here.', summary: 'They serve ale.' },
  ];
  const t: Record<string, { cmd: string; reply: string }[]> = {
    pub: [{ cmd: 'read menu', reply: 'Ale ............ 12 cc\nRed wine ....... 2 sc\nBread .......... 4 cc' }],
    pack: [{ cmd: 'list', reply: 'A stout black haversack (open)       1 pc  4 gc  2 sc  3 cc' }],
  };
  assert.deepEqual([...drinkPlaces(rooms, id => t[id] ?? [])].sort(), ['inn', 'pub']);
});

test('gear: weapon and armour shops from stock lists, sales and what they buy; not a menu\'s "plate of"', async () => {
  const { gearPlaces } = await import('../src/renderer/supplies');
  const rooms = [{ id: 'arms', name: 'Arms shop' }, { id: 'smith', name: 'Weapon shop' }, { id: 'inn', name: 'Inn' }, { id: 'gen', name: 'General store' }];
  const t: Record<string, { cmd: string; reply: string }[]> = {
    arms: [{ cmd: 'list', reply: 'A chainmail hauberk     3 gc\nA steel helm   1 gc' }],
    smith: [{ cmd: 'sell all', reply: "The smith says: I'm only interested in weapons." }],
    inn: [{ cmd: 'read menu', reply: 'Plate of grilled sausage. . . 9 sc' }],
    gen: [{ cmd: 'sell all', reply: 'You sold a notched longsword and a crude leather vest.' }],
  };
  const g = gearPlaces(rooms, id => t[id] ?? []);
  assert.deepEqual([...g.weapons].sort(), ['gen', 'smith']);
  assert.deepEqual([...g.armour].sort(), ['arms', 'gen']);
});
