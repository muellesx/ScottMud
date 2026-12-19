import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imbuementsIn, unknownMarks } from '../src/renderer/imbuements';
import { Equipment } from '../src/renderer/equipment';

const SPEAR = `You study the exotic carved wooden spear carefully.
This long branch has been hastily sharpened at one end.
It looks like it is in a fine condition.
Its surface has a faint brown tint.
Its surface has a faint grey tint.
Its surface has a faint rose tint.

You assess that the weight is 3.3 kilograms and you assess its volume is about 3.3 litres. You estimate its worth to 1 gold and 5 silver coins. It rejects being sold as it is keep protected.

The polearm can be wielded in both hands. It can be used to stab.`;

test('imbuements: read from a description; an imbued copy is its own Codex entry', () => {
  assert.deepEqual(imbuementsIn(SPEAR).map(x => [x.stone, x.effect, x.strength]), [['soilstone', 'earth spells +10', 'faint'], ['corpsestone', 'death spells +10', 'faint'], ['emberstone', 'fire spells +10', 'faint']]);
  assert.deepEqual(imbuementsIn('There is a strong smell of musk from its surface.').map(x => x.effect), ['+STR']);
  assert.deepEqual(unknownMarks('Its surface has a faint golden tint.'), ['Its surface has a faint golden tint.']);
  const E = new Equipment(null);
  let told = '';
  E.onImbued = it => { told = it.name; };
  E.appraised('spear', SPEAR.replace('exotic carved', 'carved').split('\n').filter(l => !/tint/.test(l)).join('\n'));
  E.appraised('spear', SPEAR);
  assert.equal(told, 'exotic carved wooden spear');
  assert.ok(E.imbued('exotic carved wooden spear'));
  assert.ok(!E.imbued('carved wooden spear'), 'the plain one stays plain');
});
