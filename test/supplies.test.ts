import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MANY, oneOf, setMany, Supplies, WANT_FLASKS } from '../src/renderer/supplies';

test('supplies: the inventory tells lamp, flasks of oil and empty flasks', () => {
  const s = new Supplies(null);
  s.onCommand('i');
  for (const l of ['Wielded : a long dragon-skin whip in your left hand', 'Torches : an iron oil-lamp.', 'Other   : three flasks of oil, an empty flask, a blue glass herb jar and a tutorial journal.'])
    assert.equal(s.onLine(l), null);
  assert.equal(s.onLine('> '), 'inventory');
  assert.equal(s.data.lamp, true);
  assert.equal(s.data.flasks, 3);
  assert.equal(s.data.empties, 1);
  assert.deepEqual(s.errands().map(e => e.id), ['food', 'pack', 'empties'], 'no food or backpack carried either');
});

test('supplies: no lamp and too few flasks make errands; buying counts', () => {
  const s = new Supplies(null);
  s.onCommand('inventory');
  s.onLine('Other   : a flask of oil and a magic map.');
  s.onLine('> The fluffy brown dog barks.');
  assert.equal(s.data.lamp, false);
  assert.equal(s.data.flasks, 1);
  assert.deepEqual(s.errands().map(e => e.id), ['lamp', 'oil', 'food', 'pack']);
  s.onLine('You pay the storekeeper and get your iron oil-lamp.');
  s.onLine('You pay the storekeeper and get your flask of oil.');
  s.onLine('You pay the storekeeper and get your flask of oil.');
  assert.equal(s.data.flasks, WANT_FLASKS);
  assert.deepEqual(s.errands().map(e => e.id), ['food', 'pack']);
});

test('supplies: the lamp lit, low, out, filled, and dark rooms', () => {
  const s = new Supplies(null);
  assert.equal(s.onLine('You light an iron oil-lamp.'), 'lit');
  assert.equal(s.data.lit, true);
  assert.equal(s.onLine('Your oil-lamp flickers briefly. It seems to be running out of oil.'), 'low');
  assert.equal(s.onLine('Your oil-lamp flickers and goes out.'), 'died');
  assert.equal(s.data.lit, false);
  assert.equal(s.onLine('You fill the oil-lamp with as much lamp-oil as it can hold.'), 'filled');
  assert.equal(s.data.low, false);
  assert.equal(s.onLine('It is too dark to see.'), 'dark');
  assert.equal(s.onLine('You extinguish an iron oil-lamp.'), 'out');
  assert.ok(s.data.suppliers.some(x => x.roomId === 'gznXBl1'), 'known lamp shops are seeded');
});

test('food: the inventory\'s Food line, eating, and learning what is too big (only on an empty stomach)', () => {
  setMany(13);
  let stomach = 'eat a lot more', con = 'skinny';
  const s = new Supplies(null, () => {}, () => ({ stomach, con }));
  s.onCommand('i');
  s.onLine('Food    : many cups of creamed oats, a bowl of onion soup and a plate of roasted duck.');
  s.onLine('> ');
  assert.deepEqual(s.data.food, [{ name: 'cup of creamed oats', count: 9, atLeast: true }, { name: 'bowl of onion soup', count: 1 }, { name: 'plate of roasted duck', count: 1 }]);
  assert.equal(s.onLine('The plate of roasted duck is too much for you.'), 'too-much');
  assert.ok(!s.edible('plate of roasted duck'), 'too big at this constitution');
  assert.equal(s.onLine('You eat two cups of creamed oats.'), 'ate');
  assert.equal(s.data.foods['cup of creamed oats'].fits, true);
  assert.equal(s.data.food!.find(f => f.name === 'cup of creamed oats')!.count, 7);
  assert.equal(s.meals(), 8, 'oats and soup, not the duck');
  // full, not too big: nothing learnt
  stomach = 'barely eat more';
  s.onLine('The bowl of onion soup is too much for you.');
  assert.ok(s.edible('bowl of onion soup'));
  // grown: the duck is worth another try
  con = 'lean';
  assert.ok(s.edible('plate of roasted duck'));
  assert.equal(s.nextMeal()!.name, 'cup of creamed oats', 'known to fit first');
});

test('food: eats until stuffed; "too much" when merely full is not tried again until he is emptier', () => {
  let stomach = 'eat a little more';
  const s = new Supplies(null, () => {}, () => ({ stomach, con: 'skinny' }));
  s.onCommand('i');
  s.onLine('Food    : a plate of roasted duck and two cups of creamed oats.');
  s.onLine('> ');
  assert.equal(s.nextMeal()!.name, 'plate of roasted duck', 'not stuffed yet: something to eat');
  s.onLine('The plate of roasted duck is too much for you.');
  assert.ok(s.edible('plate of roasted duck'), 'nearly full: not learnt as too big');
  assert.equal(s.nextMeal()!.name, 'cup of creamed oats', 'the duck waits until he is emptier');
  stomach = 'eat some more';
  assert.ok(s.data.food!.some(f => f.name === 'plate of roasted duck') && ['plate of roasted duck', 'cup of creamed oats'].includes(s.nextMeal()!.name));
});

test('lamp: a new lamp comes empty; "does not contain any oil" and "already lit" are understood', () => {
  const s = new Supplies(null);
  assert.equal(s.onLine('You pay the storekeeper and get your iron oil-lamp.'), 'bought-lamp');
  assert.equal(s.data.low, true, 'shops sell them empty');
  assert.equal(s.onLine('You try to light your iron oil-lamp, but it does not contain any oil!'), 'empty');
  assert.equal(s.data.lit, false);
  assert.equal(s.onLine('You fill the oil-lamp with as much lamp-oil as it can hold.'), 'filled');
  assert.equal(s.onLine('You light an iron oil-lamp.'), 'lit');
  s.data.lit = false;
  s.onLine('The burning iron oil-lamp is already lit.');
  assert.equal(s.data.lit, true);
});

test('backpack: found in the inventory (or missing: an errand); examining it keeps how it is used', async () => {
  const { placeSigns, sellPlaces } = await import('../src/renderer/places');
  const s = new Supplies(null);
  s.onCommand('i');
  s.onLine('Worn    : a weather-worn leather backpack (open) and a newbie pin.');
  s.onLine('> ');
  assert.equal(s.data.pack?.name, 'weather-worn leather backpack');
  assert.ok(!s.errands().some(e => e.id === 'pack'));
  s.packExamined('A sturdy backpack. You can use "fillpack" to put everything in it and "emptypack" to take it all out.');
  assert.match(s.data.pack!.help!, /fillpack/);
  const rooms = [
    { id: 'a', name: 'Shop of Green Oaks', desc: 'A shop. There is a branch of the Gnomes of Genesis deposit here.' },
    { id: 'b', name: 'By river', desc: 'You stand on the river bank.' },
    { id: 'c', name: 'The Merchant Bank of Pelargir', desc: 'A bank.' },
    { id: 'd', name: 'Herb shop of Green Oaks', desc: 'Herbs.' },
    { id: 'e', name: 'On Old Circle in the west of the merchant quarter', desc: 'A street.' },
    { id: 'f', name: 'On Green Marble road in the center of a great deal of shops', desc: 'A street.' },
    { id: 'g', name: 'Shop of Palanthas', desc: 'A simple store.' },
    { id: 'h', name: "Shop on Merchants' Way", desc: 'A shop.' },
  ];
  assert.deepEqual(rooms.slice(0, 4).filter(r => placeSigns(r, []).bank || placeSigns(r, []).deposit).map(r => r.id), ['a', 'c']);
  assert.ok(placeSigns({ id: 'm', name: 'The money-changer\'s shop.', desc: '' }, []).bank);
  assert.deepEqual(sellPlaces(rooms).map(r => r.roomId), ['a', 'g', 'h']); // (streets named for their shops or their merchant quarter aren't shops: 2026-12-22)
});

test('inventory: everything carried, what is inside the pack, kept items, and what is left to sell', () => {
  const s = new Supplies(null);
  s.onCommand('i');
  for (const l of ['Worn    : a newbie pin and a leather backpack (open)', 'Wielded : a short broad cutlass in your right hand', 'Value   : many silver coins.', 'Clothes : two patchwork furs and a smelly fur.', 'Weapons : a splintered wooden spear and a short dagger.', 'Food    : a dozen cups of creamed oats.', 'Torches : an iron oil-lamp.', 'Other   : three flasks of oil and a bone flute.']) s.onLine(l);
  s.onLine('> ');
  assert.deepEqual(s.containerNames(), ['leather backpack']);
  s.onLine('The leather backpack (open) contains a pitted wooden club, two old daggers and a ragged fur.');
  assert.equal(s.data.containers!['leather backpack'].contents.length, 3);
  s.onLine('Set keep protection on a bone flute.');
  assert.ok(s.isKept('bone flute'));
  const left = s.toSell();
  for (const want of ['2 × patchwork fur', 'smelly fur', 'splintered wooden spear', 'short dagger', 'pitted wooden club (in the leather backpack)', '2 × old dagger (in the leather backpack)'])
    assert.ok(left.includes(want), `${want} in ${JSON.stringify(left)}`);
  for (const not of ['bone flute', 'short broad cutlass', 'iron oil-lamp', 'flask of oil', 'cup of creamed oats', 'leather backpack', 'newbie pin'])
    assert.ok(!left.some(x => x.replace(/ \(in the .*\)$/, '').replace(/^\d+ × /, '') === not), `${not} is not for sale`);
  s.onLine('The leather backpack (open) is empty.');
  assert.ok(!s.toSell().some(x => x.includes('in the leather backpack')));
  s.onLine('The wicker basket (open) contains many gold foils.');
  assert.equal(s.data.containers!['wicker basket'], undefined, 'a basket in the room is not his');
});

test('selling: what a general shop\'s "sell all" leaves behind is learnt as won\'t-sell (kept, quest items); a specialist shop teaches nothing', () => {
  const s = new Supplies(null);
  const inv = (lines: string[]) => { s.onCommand('i'); for (const l of lines) s.onLine(l); s.onLine('> '); };
  inv(['Clothes : two patchwork furs and a bone flute.', 'Weapons : a short dagger and a medallion of Thanar.']);
  // an armour-only shop: nothing learnt
  s.onCommand('sell all');
  s.onLine("The barrel-chested male human says: I'm only interested in armours.");
  s.onLine('> ');
  inv(['Clothes : two patchwork furs and a bone flute.', 'Weapons : a short dagger and a medallion of Thanar.']);
  assert.deepEqual(s.data.unsellable ?? [], []);
  // a general shop sells the rest; the flute and the medallion stay
  s.onCommand('sell all');
  s.onLine('You sold two patchwork furs and a');
  s.onLine('short dagger.');
  s.onLine('> ');
  inv(['Clothes : a bone flute.', 'Weapons : a medallion of Thanar.']);
  assert.deepEqual(s.data.unsellable, ['bone flute', 'medallion of thanar']);
  assert.deepEqual(s.toSell(), [], 'nothing left that will sell');
});

test('keep: what the game says about it is remembered (kept, not kept, can\'t be kept)', () => {
  const s = new Supplies(null);
  s.onLine('Already kept: a leather backpack (open).');
  assert.ok(s.isKept('leather backpack'));
  s.onLine('Not keepable: five cups of creamed oats.');
  assert.ok(s.isNotKeepable('cup of creamed oats'));
  s.keepFromText('flask of oil', 'It is an oil-flask, made of leather. If you do not want to sell the flask, just decide to <keep flask>.');
  assert.ok(s.isKnownNotKept('flask of oil'));
  s.keepFromText('iron oil-lamp', 'It is an iron oil-lamp. At present, you do not want to sell the oil-lamp.');
  assert.ok(s.isKept('iron oil-lamp'));
  s.onLine('Set keep protection on a flask of oil.');
  assert.ok(s.isKept('flask of oil') && !s.isKnownNotKept('flask of oil'));
});

test('carried: a stack kept current from his own takes, drops and stores', () => {
  const s = new Supplies(null);
  s.data.carried = [{ name: 'short broad cutlass', count: 1, category: 'weapons' }];
  s.data.containers = { 'leather backpack': { contents: [{ name: 'smelly fur', count: 1 }], at: '' } };
  s.onItemEvent('You take a crude leather vest.');
  assert.equal(s.data.carried![0].name, 'crude leather vest', 'on top');
  s.onItemEvent('You store a crude leather vest in the leather backpack (open).');
  assert.ok(!s.data.carried!.some(c => c.name === 'crude leather vest'));
  assert.equal(s.data.containers['leather backpack'].contents[0].name, 'crude leather vest');
  s.onItemEvent('You get a smelly fur from the leather backpack (open).');
  assert.equal(s.data.carried![0].name, 'smelly fur');
  s.onItemEvent('You drop a smelly fur.');
  assert.ok(!s.data.carried!.some(c => c.name === 'smelly fur'));
  s.onItemEvent('You get two orc jaws and nine copper coins from the corpse of an orcish runt.');
  assert.deepEqual(s.data.carried![0], { name: 'orc jaw', count: 2, category: 'other' });
});

test('carried: "You retrieve … from the leather backpack" (empty pack) brings them out on top', () => {
  const s = new Supplies(null);
  s.data.carried = [{ name: 'nullstone dagger', count: 1, category: 'weapons' }];
  s.data.containers = { 'leather backpack': { contents: [{ name: 'thick iron breastplate', count: 1 }, { name: 'heavy beating hammer', count: 1 }], at: '' } };
  s.onItemEvent('You retrieve a thick iron breastplate and a heavy beating hammer from the leather backpack (open).');
  assert.equal(s.data.containers['leather backpack'].contents.length, 0);
  assert.deepEqual(s.data.carried!.slice(0, 2).map(c => c.name).sort(), ['heavy beating hammer', 'thick iron breastplate']);
});

test('backpack: "many" is at least ten, a count followed exactly stands, and knives are knives', async () => {
  const { Supplies, oneOf } = await import('../src/renderer/supplies');
  assert.equal(oneOf('three dirty little knives').name, 'dirty little knife');
  assert.equal(oneOf('two pairs of gloves').name, 'pair of gloves');
  const s = new Supplies(null);
  s.data.carried = [{ name: 'leather backpack', count: 1, category: 'worn' }];
  s.data.containers = { 'leather backpack': { contents: [], at: '' } };
  const pack = () => s.data.containers!['leather backpack'].contents;
  s.onLine('The leather backpack (open) contains eight crude leather vests and a dirty little knife.');
  s.onItemEvent('You store a crude leather vest and a dirty little knife in the leather backpack (open).');
  s.onItemEvent('You store a crude leather vest in the leather backpack (open).');
  s.onLine('The leather backpack (open) contains many crude leather vests and two dirty little knives.');
  assert.deepEqual(pack().find(c => c.name === 'crude leather vest'), { name: 'crude leather vest', count: 10 });
  assert.equal(pack().find(c => c.name === 'dirty little knife')!.count, 2);
  // nine is already "many": nine followed exactly stays nine
  s.onLine('The leather backpack (open) contains eight crude stone hatchets.');
  s.onItemEvent('You store a crude stone hatchet in the leather backpack (open).');
  s.onLine('The leather backpack (open) contains many crude stone hatchets.');
  assert.deepEqual(pack()[0], { name: 'crude stone hatchet', count: 9 });
  s.onLine('The leather backpack (open) contains many rough metal shields.');
  assert.deepEqual(pack()[0], { name: 'rough metal shield', count: 9, atLeast: true }, 'never followed: at least nine');
  s.onItemEvent('You get many rough metal shields from the leather backpack (open).');
  assert.equal(pack().length, 0, '"many" taken out: all of them');
});

test('supplies: "many" starts at nine for separate things (composite.c), and at a learnt limit for heaps (heap.c)', () => {
  setMany(13);
  const s = new Supplies(null);
  s.data.carried = [{ name: 'stout black haversack', count: 1, category: 'worn' }];
  s.data.containers = { 'stout black haversack': { contents: [], at: '' } };
  const pack = () => s.data.containers!['stout black haversack'].contents;
  // ten scimitars followed one by one, then a look: "many" is any count from nine, so the ten stands
  s.onLine('The stout black haversack (open) contains eight curved orc scimitars.');
  s.onItemEvent('You store a curved orc scimitar in the stout black haversack (open).');
  s.onItemEvent('You store a curved orc scimitar in the stout black haversack (open).');
  s.onLine('The stout black haversack (open) contains many curved orc scimitars.');
  assert.deepEqual(pack()[0], { name: 'curved orc scimitar', count: 10 });
  // never followed: at least nine
  s.onLine('The stout black haversack (open) contains many rough metal shields.');
  assert.deepEqual(pack()[0], { name: 'rough metal shield', count: 9, atLeast: true });
  // a heap shows itself by a named count past eight; its "many" starts past what it names
  s.onLine('The stout black haversack (open) contains 27 little blue berries.');
  assert.ok(s.data.heaps!.includes('little blue berry'));
  assert.equal(s.data.manyAt, 28);
  // the same 27, now "many": the limit is at 27 (his intelligence), and the count followed stands
  s.onLine('The stout black haversack (open) contains many little blue berries.');
  assert.equal(s.data.manyAt, 27);
  assert.deepEqual(pack()[0], { name: 'little blue berry', count: 27 });
  assert.equal(oneOf('a dozen red berries').count, 12);
  // kept between sessions
  setMany(13);
  new Supplies(JSON.parse(JSON.stringify(s.data)));
  assert.equal(s.manyFor('little blue berry'), 27);
  assert.equal(s.manyFor('curved orc scimitar'), 9);
  assert.equal(MANY(), 9);
  setMany(13);
});

test('supplies: a shop that says it "puts … into the storeroom" takes those things off what he carries, and counts them sold', () => {
  const s = new Supplies(null);
  s.onCommand('i');
  for (const l of ['Weapons : a staff of the medusa, many long sharp daggers and a nullstone dagger.', 'Other   : a tutorial journal.', '']) s.onLine(l);
  s.onCommand('sell all');
  const lines = ['You offer all your possessions to the beak-nosed pale male human.',
    "The beak-nosed pale male human says: You's stuck with the nullstone dagger, narrow-eyed thin-faced male human.",
    'The beak-nosed pale male human gives you 438 silver and 381 copper coins.',
    'The beak-nosed pale male human puts a staff of the medusa and many long sharp daggers into the storeroom.'];
  for (const l of lines) { s.onLine(l); s.onItemEvent(l); }
  s.onLine('');
  assert.deepEqual((s.data.carried ?? []).map(c => c.name).sort(), ['nullstone dagger', 'tutorial journal']);
  // the inventory after: what didn't sell is noted as unsellable (the journal, the dagger), not what did
  s.onCommand('i');
  for (const l of ['Weapons : a nullstone dagger.', 'Other   : a tutorial journal.', '']) s.onLine(l);
  assert.ok(!(s.data.unsellable ?? []).includes('staff of the medusa'));
  assert.ok((s.data.unsellable ?? []).includes('nullstone dagger'));
});

test('supplies: a kept thing recovered at login comes back unkept (its keep isn\'t saved), and is named to be kept again', () => {
  const s = new Supplies(null);
  s.onLine('Set keep protection on a staff of the medusa.');
  assert.ok(s.isKept('staff of the medusa'));
  assert.deepEqual(s.recoveredLine('You recover a staff of the medusa.'), ['staff of the medusa']);
  assert.ok(!s.isKept('staff of the medusa'));
  assert.deepEqual(s.recoveredLine('You recover a fat bastard cake.'), []);
  s.onLine('Set keep protection on a staff of the medusa.');
  assert.ok(s.isKept('staff of the medusa'));
});

test('supplies: boarding a ship gives up the ticket ("You give your ticket to …"): the blue ticket he carries goes', () => {
  const s = new Supplies(null);
  s.onCommand('i');
  for (const l of ['Other   : a blue ticket and a tutorial journal.', '']) s.onLine(l);
  assert.ok(s.onItemEvent('You give your ticket to the massive muscular male human and board the swift blue ship.'));
  assert.deepEqual((s.data.carried ?? []).map(c => c.name), ['tutorial journal']);
});

test('how many of a thing he wears: two shields, one on each arm', () => {
  const s = new Supplies(null);
  s.onCommand('i');
  s.onLine('Worn    : a heavy steel chainmail, Gondorian steel bracers, two strong Gondorian shields and a newbie pin');
  s.onLine('Other   : a big bottle.');
  s.onLine('> ');
  assert.deepEqual(s.data.wornCount, { 'strong gondorian shield': 2 });
  assert.ok(s.data.worn!.includes('strong gondorian shield'));
});

test('one of a plural, as the game makes them (language.c plural_word): greaveses are greaves, horses are horses', async () => {
  const { singular } = await import('../src/renderer/supplies');
  const cases: [string, string][] = [['greaveses', 'greaves'], ['bracerses', 'bracers'], ['gauntletses', 'gauntlets'], ['leggingses', 'leggings'], ['sockses', 'socks'], ['bootses', 'boots'], ['sleeveses', 'sleeves'],
    ['horses', 'horse'], ['purses', 'purse'], ['cheeses', 'cheese'], ['roses', 'rose'], ['houses', 'house'], ['scrollcases', 'scrollcase'], ['glasses', 'glass'], ['torches', 'torch'], ['axes', 'axe'], ['battleaxes', 'battleaxe'], ['boxes', 'box'], ['knives', 'knife'], ['berries', 'berry'], ['swords', 'sword'], ['flasks', 'flask']];
  for (const [pl, one] of cases) assert.equal(singular(pl), one, pl);
  assert.equal(oneOf('two Gondorian steel greaveses').name, 'gondorian steel greaves');
  assert.equal(oneOf('three black iron bracerses').name, 'black iron bracers');
  assert.equal(oneOf('Gondorian steel greaves').name, 'gondorian steel greaves', 'one of them: left alone');
});

test('food: a spell component (orc tooth, filed under Food by the game) is never a meal', () => {
  const s = new Supplies(null, () => {});
  s.data.spells = { hydrokine: { name: 'hydrokine', desc: 'Hurl icicles at your enemy', components: ['tooth', 'frosty raspberry'] } as never };
  s.data.food = [{ name: 'orc tooth', count: 1 }, { name: 'bread', count: 2 }] as never;
  assert.ok(!s.edible('orc tooth'));
  assert.equal(s.nextMeal()!.name, 'bread');
  s.data.food = [{ name: 'orc tooth', count: 1 }] as never;
  assert.equal(s.nextMeal(), null);
});

test('supplies: a thing seen to keep its keep over a login is not kept again', () => {
  const s = new Supplies(null, () => {});
  s.keepLine('Set keep protection on a terra cotta oil-lamp.');
  s.keepLine('Set keep protection on a peculiar crude leather vest.');
  // first login: both taken as not kept, to be kept again
  assert.deepEqual(s.recoveredLine('You recover a terra cotta oil-lamp.'), ['terra cotta oil-lamp']);
  assert.deepEqual(s.recoveredLine('You recover a peculiar crude leather vest.'), ['peculiar crude leather vest']);
  s.keepLine('Already kept: a terra cotta oil-lamp.');
  s.keepLine('Set keep protection on a peculiar crude leather vest.');
  // the next: the lamp kept its keep, so it's left alone; the vest is kept again
  assert.deepEqual(s.recoveredLine('You recover a terra cotta oil-lamp.'), []);
  assert.deepEqual(s.recoveredLine('You recover a peculiar crude leather vest.'), ['peculiar crude leather vest']);
  assert.ok(s.isKept('terra cotta oil-lamp'));
});

test('steed: mounting or riding a horse gives its saddlebag commands ("fill saddlebag on horse", 2026-12-25)', () => {
  const s = new Supplies(null);
  assert.equal(s.steedCommands(), null);
  assert.ok(!s.steedLine('You mount the stairs.'));
  assert.ok(s.steedLine('You mount the haughty sorrel horse.'));
  assert.deepEqual(s.steedCommands(), { fill: 'fill saddlebag on horse', empty: 'empty saddlebag on horse' });
  assert.ok(!s.steedLine('You are riding a haughty sorrel horse.'), 'the same one: no change');
});

test('steed: learnt from leading it, and from the room listing it ridden', () => {
  const s = new Supplies(null);
  assert.ok(s.steedLine('A haughty sorrel horse with you riding on her and a grouchy dirty male orc.'));
  assert.equal(s.data.steed?.name, 'haughty sorrel horse');
});

test('inventory: a line about him among the items is not the end of it', () => {
  // (Scar's log, 2026-12-29: the soot cut the list short, and his jar and what was in it were forgotten)
  const s = new Supplies(null);
  const inv = (...mid: string[]) => { s.onCommand('i'); for (const l of ['Worn    : a newbie pin and a stout black haversack (open)', 'Wielded : a jet black war-sword in both hands', ...mid, 'Torches : an iron oil-lamp.', 'Other   : a big glass bottle, a blue glass herb jar and a magic paper.']) s.onLine(l); return s.onLine('> '); };
  assert.equal(inv(), 'inventory');
  s.data.containers = { 'herb box': { contents: [{ name: 'red weed', count: 4 }], at: '' } };
  for (const l of ['You are covered in soot.', 'You are riding a swift chestnut horse.', 'You have a pair of Enpy seaplugs in your ears.']) {
    assert.equal(inv(l), 'inventory');
    assert.equal(s.herbBox(), 'blue glass herb jar', l);
    assert.equal(s.herbStock().length, 1, l);
    assert.equal(s.data.lamp, true, l);
  }
  // (the prompt glued to the next line ends it as well)
  s.onCommand('i'); s.onLine('Worn    : a newbie pin');
  assert.equal(s.onLine('> A male human arrives.'), 'inventory');
  // (the jar gone: still called a jar, not a qarraba he hasn't had for days)
  assert.equal(s.herbBox(), undefined);
  assert.deepEqual([s.herbBoxWord(), s.herbListCmd()], ['jar', 'exa jar']);
});
