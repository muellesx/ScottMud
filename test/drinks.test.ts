import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeSigns, type PlaceRoom, type Reply } from '../src/renderer/places';
import type { PlaceId } from '../src/renderer/roomfacts';

const those = (rooms: PlaceRoom[], t: Record<string, Reply[]>, id: PlaceId) => rooms.filter(r => placeSigns(r, t[r.id] ?? [])[id]).map(r => r.id).sort();

test('drinks: a menu with drinks and prices; a pub whose write-up serves them; not a pack shop with a stout haversack', () => {
  const rooms = [
    { id: 'pub', name: 'The Foaming Mug' }, { id: 'inn', name: 'The Prancing Pony Inn', summary: 'Butterbur serves ale and wine at the bar.' },
    { id: 'pack', name: 'The Pack Shop' }, { id: 'street', name: 'A street. The Prancing Pony is north of here.', summary: 'They serve ale.' },
  ];
  const t: Record<string, { cmd: string; reply: string }[]> = {
    pub: [{ cmd: 'read menu', reply: 'Ale ............ 12 cc\nRed wine ....... 2 sc\nBread .......... 4 cc' }],
    pack: [{ cmd: 'list', reply: 'A stout black haversack (open)       1 pc  4 gc  2 sc  3 cc' }],
  };
  assert.deepEqual(those(rooms, t, 'drink'), ['inn', 'pub']);
});

test('gear: weapon and armour shops from stock lists, sales and what they buy; not a menu\'s "plate of"', () => {
  const rooms = [{ id: 'arms', name: 'Arms shop' }, { id: 'smith', name: 'Weapon shop' }, { id: 'inn', name: 'Inn' }, { id: 'gen', name: 'General store' }];
  const t: Record<string, { cmd: string; reply: string }[]> = {
    arms: [{ cmd: 'list', reply: 'A chainmail hauberk     3 gc\nA steel helm   1 gc' }],
    smith: [{ cmd: 'sell all', reply: "The smith says: I'm only interested in weapons." }],
    inn: [{ cmd: 'read menu', reply: 'Plate of grilled sausage. . . 9 sc' }],
    gen: [{ cmd: 'sell all', reply: 'You sold a notched longsword and a crude leather vest.' }],
  };
  assert.deepEqual(those(rooms, t, 'weapons'), ['gen', 'smith']);
  assert.deepEqual(those(rooms, t, 'armour'), ['arms', 'gen']);
});
