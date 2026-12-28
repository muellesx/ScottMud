import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wearEvent, slotsFromText } from '../src/renderer/equipslots';

test('a cloak goes "around your body" (lib/wearable_item.c): the cloak\'s place, not body armour', () => {
  assert.deepEqual(wearEvent('You wear the black cloak around your body.')?.slots, ['cloak']);
  // ("over your shoulders" is A_TORSO: the chest and the back; "on your shoulders" the shoulders themselves)
  assert.deepEqual(wearEvent('You wear the black chainmail over your shoulders.')?.slots, ['chest', 'back']);
  assert.deepEqual(wearEvent('You wear the fur mantle on your shoulders.')?.slots, ['shoulders']);
  assert.deepEqual(wearEvent('You wear the crude leather vest on your chest.')?.slots, ['chest']);
});

test('the qarraba: worn on one shoulder (its own place, not body armour); its qlist table is what it holds; herbs in it never sell', async () => {
  const { Supplies } = await import('../src/renderer/supplies');
  assert.deepEqual(wearEvent('You wear the open qarraba on your right shoulder.')?.slots, ['shoulders']);
  const sp = new Supplies(null);
  for (const l of ['+---------------------------------------------------------------------------+', '| #### |                         Item Name                         |  Type  |', '+---------------------------------------------------------------------------+',
    '|    5 | bit of strange moss                                       |  Herb  |', '|   27 | little blue berry                                         |  Herb  |', '+---------------------------------------------------------------------------+']) sp.qlistLine(l);
  assert.deepEqual(sp.herbStock(), [{ name: 'bit of strange moss', count: 5, type: 'Herb' }, { name: 'little blue berry', count: 27, type: 'Herb' }]);
  assert.ok(!sp.toSell().some(x => /berry|moss/.test(x)));
});

test('putting something on takes it off the inventory\'s carried list at once; taking it off puts it back', async () => {
  const { Supplies } = await import('../src/renderer/supplies');
  const sp = new Supplies({ carried: [{ name: 'stout black haversack', count: 1, category: 'clothes' }], worn: [], wielded: [] });
  sp.onItemEvent('You wear the stout black haversack on your left shoulder.');
  assert.ok(sp.data.worn?.includes('stout black haversack'));
  sp.onItemEvent('You remove the stout black haversack.');
  assert.ok(!sp.data.worn?.includes('stout black haversack'));
});

test('every place an item covers, from its own text (lib/wearable_item.c: "is made to be worn …")', () => {
  assert.deepEqual(slotsFromText('The pair of steel boots is made to be worn on the legs, on the right foot and on the left foot.'), ['legs', 'feet']);
  assert.deepEqual(slotsFromText('The cracked iron chainmail is made to be worn on the chest, on the right arm, on the left arm and on the back.'), ['chest', 'arms', 'back']);
  assert.deepEqual(slotsFromText('The leather glove is made to be worn on the right hand.'), ['hands']);
  assert.deepEqual(slotsFromText('The leather bracelet is made to be worn on the wrist of choice.'), ['wrists']);
  assert.deepEqual(slotsFromText('The small leather purse is made to be worn on the hip of choice.'), ['hips']);
  assert.deepEqual(slotsFromText('The rough metal shield is made to be worn on the arm of choice.'), ['arms']);
  assert.deepEqual(slotsFromText('The iron ring is made to be worn on the left ring finger and on the right ring finger.'), ['finger']);
  assert.deepEqual(wearEvent('You wield the falchion in your right hand.')?.slots, ['rhand']);
  assert.deepEqual(wearEvent('You wield the greatsword in both hands.')?.slots, ['rhand', 'lhand']);
});

test('the qarraba: a table in sections (blank rows between herbs and body parts) is read whole', async () => {
  const { Supplies } = await import('../src/renderer/supplies');
  const sp = new Supplies(null);
  for (const l of ['+-----+', '| #### |   Item Name   |  Type  |', '+-----+', '|      |               |        |', '|    1 | [rushwash] bunch of leaves |  Herb  |', '|      |               |        |', '|    1 | orc tooth     | Corpse |', '+-----+']) sp.qlistLine(l);
  assert.deepEqual(sp.herbStock(), [{ name: '[rushwash] bunch of leaves', count: 1, type: 'Herb' }, { name: 'orc tooth', count: 1, type: 'Corpse' }]);
});

test('the herb jar: its examine table is what it holds, by true name; it is the herb container, taken by "herb jar"', async () => {
  const { Supplies } = await import('../src/renderer/supplies');
  const sp = new Supplies({ carried: [{ name: 'blue glass herb jar', count: 1, category: 'other' }], worn: [], wielded: [] });
  assert.equal(sp.herbBoxKind(), 'jar');
  assert.equal(sp.herbBoxWord(), 'jar');
  assert.equal(sp.herbListCmd(), 'exa jar');
  assert.equal(sp.herbBoxHoldsParts(), false);
  // (logs/2026-12-27-16-15-45.log: "exa jar")
  for (const l of [
    'A large transparent blue jar. The colour prevents the herbal contents from decaying.',
    'It is open.',
    '  Herb (Restore)     Description                        Type       Str    Qty  ',
    '+------------------+----------------------------------+----------+------+-----+',
    '| frosty raspberry | frosty red berry                 | fatigue  | min  |   2 |',
    '| ginseng          | forked root                      | mana     | maj  |   2 |',
    '+------------------+----------------------------------+----------+------+-----+',
    '  Herb (Special)     Description                        Type       Str    Qty  ',
    '+------------------+----------------------------------+----------+------+-----+',
    '| aspen bark       | piece of white bark              |    -     |  -   |   3 |',
    '+------------------+----------------------------------+----------+------+-----+',
    '> ',
  ]) sp.qlistLine(l);
  assert.deepEqual(sp.herbStock(), [
    { name: '[frosty raspberry] frosty red berry', count: 2, type: 'Herb', jar: { section: 'restore', type: 'fatigue', str: 'min' } },
    { name: '[ginseng] forked root', count: 2, type: 'Herb', jar: { section: 'restore', type: 'mana', str: 'maj' } },
    { name: '[aspen bark] piece of white bark', count: 3, type: 'Herb', jar: { section: 'special', type: '', str: '' } },
  ]);
});

test('the herb jar\'s word on an herb: grouped and said as the game says it', async () => {
  const { jarEffect } = await import('../src/renderer/herbeffects');
  assert.deepEqual(jarEffect({ section: 'restore', type: 'health', str: 'maj' }), { use: 'healing', text: 'heals: major' });
  assert.deepEqual(jarEffect({ section: 'restore', type: 'fatigue', str: 'min' }), { use: 'fatigue', text: 'eases fatigue: minor' });
  assert.deepEqual(jarEffect({ section: 'enhance', type: 'con', str: 'norm' }), { use: 'enhancing', text: 'constitution up: normal' });
  assert.deepEqual(jarEffect({ section: 'enhance', type: 'fire', str: 'norm' }), { use: 'enhancing', text: 'resists fire: normal' });
  assert.deepEqual(jarEffect({ section: 'poison', type: 'herb', str: 'min' }), { use: 'poison', text: 'poisons (herb): minor' });
  assert.equal(jarEffect({ section: 'special', type: '', str: '' }), null);
});

test('the herb jar: two herbs that look alike keep their own word (attanar is health, maj; blueberry fatigue, min)', async () => {
  const { Supplies } = await import('../src/renderer/supplies');
  const sp = new Supplies({ carried: [{ name: 'blue glass herb jar', count: 1, category: 'other' }], worn: [], wielded: [] });
  for (const l of [
    '  Herb (Restore)     Description                        Type       Str    Qty  ',
    '+------------------+----------------------------------+----------+------+-----+',
    '| attanar          | little blue berry                | health   | maj  |   4 |',
    '| blueberry        | little blue berry                | fatigue  | min  |   2 |',
    '+------------------+----------------------------------+----------+------+-----+',
  ]) sp.qlistLine(l);
  assert.equal(sp.data.herbJar?.['[attanar] little blue berry']?.type, 'health');
  assert.equal(sp.data.herbJar?.['[blueberry] little blue berry']?.type, 'fatigue');
  assert.deepEqual(sp.herbStock().map(h => [h.name, h.jar?.str]), [['[attanar] little blue berry', 'maj'], ['[blueberry] little blue berry', 'min']]);
});

test('the herb jar: its "Unidentified" section is read as one, and says nothing of what it holds', async () => {
  const { Supplies } = await import('../src/renderer/supplies');
  const sp = new Supplies({ carried: [{ name: 'blue glass herb jar', count: 1, category: 'other' }], worn: [], wielded: [] });
  for (const l of [
    '  Herb (Cure)        Description                        Type       Str    Qty  ',
    '+------------------+----------------------------------+----------+------+-----+',
    '| alfirin          | golden flower                    | snake    | maj  |   9 |',
    '+------------------+----------------------------------+----------+------+-----+',
    '',
    '  Unidentified       Description                        Type       Str    Qty  ',
    '+------------------+----------------------------------+----------+------+-----+',
    '|         -        | red mushroom                     |    -     |  -   |   1 |',
    '+------------------+----------------------------------+----------+------+-----+',
  ]) sp.qlistLine(l.trim());
  assert.deepEqual(sp.herbStock().map(h => [h.name, h.jar?.section]), [['[alfirin] golden flower', 'cure'], ['red mushroom', 'unidentified']]);
  assert.equal(sp.data.herbJar?.['red mushroom'], undefined);
});

test('the herb jar kept in step without examining it: herbs in and out change its rows by description', async () => {
  const { Supplies } = await import('../src/renderer/supplies');
  const sp = new Supplies({ carried: [{ name: 'blue glass herb jar', count: 1, category: 'other' }, { name: 'golden flower', count: 2, category: 'herbs' }], worn: [], wielded: [] });
  for (const l of [
    '  Herb (Cure)        Description                        Type       Str    Qty  ',
    '+------------------+----------------------------------+----------+------+-----+',
    '| alfirin          | golden flower                    | snake    | maj  |   9 |',
    '| savory           | handful of small stiff aromatic  | bee      | maj  |   8 |',
    '+------------------+----------------------------------+----------+------+-----+',
  ]) sp.qlistLine(l.trim());
  assert.equal(sp.jarMoved, false);
  sp.onItemEvent('You put two golden flowers into your blue glass herb jar (open).');
  sp.onItemEvent('You get a handful of small stiff aromatic leaves from your blue glass herb jar.');
  const rows = Object.fromEntries(sp.herbStock().map(h => [h.name, h.count]));
  assert.equal(rows['[alfirin] golden flower'], 11);
  assert.equal(rows['[savory] handful of small stiff aromatic'], 7);
  assert.equal(sp.jarMoved, true);
  assert.ok(!sp.data.carried?.some(c => c.name === 'golden flower'));
});

test('the herb jar: a true name cut at 16 letters is finished from the herb\'s own description ("three-leaf clove" → clover)', async () => {
  const { Supplies } = await import('../src/renderer/supplies');
  const sp = new Supplies({ carried: [{ name: 'blue glass herb jar', count: 1, category: 'other' }], worn: [], wielded: [] });
  sp.data.herbInfo = { 'small trifoliate leaf': { text: 'A leaf of the genus Trifolium, or clover. It is a favorite among', trueName: 'three-leaf clove', use: 'healing', at: '' } as never };
  for (const l of [
    '  Herb (Restore)     Description                        Type       Str    Qty  ',
    '+------------------+----------------------------------+----------+------+-----+',
    '| three-leaf clove | small trifoliate leaf            | health   | min  |   7 |',
    '+------------------+----------------------------------+----------+------+-----+',
  ]) sp.qlistLine(l.trim());
  assert.deepEqual(sp.herbStock().map(h => h.name), ['[three-leaf clover] small trifoliate leaf']);
});

test('skill grid: a saved 15-wide layout carried into 10 a row (row and column kept, the rest in the first free slots)', async () => {
  const { fitLayout, COLS, ROWS } = await import('../src/renderer/skillbar');
  const old: (string | null)[] = Array(30).fill(null);
  old[8] = 'lamp'; old[10] = 'herb:x'; old[14] = 'far'; old[15] = 'grind'; old[20] = 'loot';
  const n = fitLayout(old);
  assert.equal(n.length, COLS * ROWS);
  assert.equal(n[8], 'lamp'); assert.equal(n[10], 'grind'); assert.equal(n[15], 'loot');
  assert.deepEqual(n.filter(Boolean).sort(), ['far', 'grind', 'herb:x', 'lamp', 'loot']);
});

test('thing ordinals: a living one by its place in the room count; corrected by whom a compare names', async () => {
  const { thingWord, thingNumber, livingAt, orderFrom } = await import('../src/renderer/pickword');
  // (the Arms Shoppe, 2026-12-28: "A pair of wooden oars and a large black banner." / "A slender young male human.")
  const shop = [{ desc: 'pair of wooden oars', n: 1, living: false }, { desc: 'large black banner', n: 1, living: false }, { desc: 'slender young male human', n: 1, living: true }];
  assert.equal(thingWord(shop, 'slender young male human', 1), 'third thing');
  assert.equal(livingAt(shop, 3), 'slender young male human');
  assert.equal(livingAt(shop, 2), null, 'the banner');
  const guards = [{ desc: 'strong cityguard', n: 2, living: true }];
  assert.equal(thingWord(guards, 'strong cityguard', 1), 'thing');
  assert.equal(thingWord(guards, 'strong cityguard', 2), 'second thing');
  // coins are one heap
  const r = [{ desc: 'sybarun coin', n: 26, living: false }, { desc: 'black iron chainmail', n: 2, living: false }, { desc: 'nasty orc', n: 1, living: true }, { desc: 'tall orc', n: 1, living: true }];
  assert.equal(thingWord(r, 'tall orc', 1), 'fifth thing');
  assert.equal(livingAt(r, 3), null, 'the second chainmail');
  // Gont's pier: the captain had just stepped off his sloop, so he came first, not after the sloop and its sign
  const pier = [{ desc: 'silver-sailed sloop', n: 1, living: false }, { desc: 'genesis shiplines sign', n: 1, living: false }, { desc: 'tall grey-haired male wizard', n: 1, living: true }];
  assert.equal(thingWord(pier, 'tall grey-haired male wizard', 1), 'third thing');
  assert.equal(thingWord(pier, 'tall grey-haired male wizard', 1, 'living'), 'thing');
  assert.equal(orderFrom(pier, 1, 'tall grey-haired male wizard'), 'living');
  assert.equal(orderFrom(pier, 3, 'tall grey-haired male wizard'), 'listed');
  assert.equal(orderFrom(r, 3, 'nasty orc'), null, 'neither order puts him third');
  // one seen arriving since is on top of the record, so the listed order has him first
  const ship = [{ desc: 'weather-beaten rugged male elf', n: 1, living: true }, { desc: 'broken glowing holy helm', n: 1, living: false }];
  assert.equal(thingWord(ship, 'weather-beaten rugged male elf', 1), 'thing');
  assert.equal(thingNumber('third thing'), 3); assert.equal(thingNumber('thing'), 1); assert.equal(thingNumber('gullible aghar'), null);
});
