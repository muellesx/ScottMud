import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readHerb, bracketName, herbStat } from '../src/renderer/herbs';

test('herbs: an identified herb, its name and what it is for (live text, Gelan, expert layman herbalism)', () => {
  const cran = 'This is a cranberry, a berry from an herb found in temperate bogs and fens.\nCranberry (Oxycoccus palustris) is a small bog plant with shiny green\nleaves. It is said to be useful in cleansing the urinary tract. Juices are\nmade from it, as is jelly. These have a tart taste.';
  const r = readHerb(cran);
  assert.equal(r.identified, true);
  assert.equal(r.trueName, 'cranberry');
  assert.equal(r.use, 'curing');
  assert.equal(r.why, 'It is said to be useful in cleansing the urinary tract.');
});

test('herbs: unidentified, and the qarraba\'s brackets', () => {
  const r = readHerb('This blue berry looks like an ordinary berry. You do not know what it is for.');
  assert.equal(r.identified, false);
  assert.equal(r.use, 'unknown');
  assert.equal(readHerb('A strange bit of moss. Vibrant green with tiny white flowers.').identified, false);
  assert.equal(bracketName('[horsetail] gritty slender stalk'), 'horsetail');
  assert.equal(bracketName('little blue berry'), undefined);
  const b = readHerb('A gritty slender stalk. It is believed to heal wounds when chewed.', 'horsetail');
  assert.deepEqual([b.identified, b.trueName, b.use], [true, 'horsetail', 'healing']);
  assert.equal(readHerb('This is nightshade. Its berries are deadly poisonous and must never be eaten.').use, 'poison');
  assert.equal(readHerb('This is athelas. Brewed as a tea it is used to cure poison.').use, 'curing', 'a cure for poison is a cure');
  assert.equal(readHerb('This is a green onion, a common vegetable grown in gardens.').use, 'other');
});

test('herbs: a description that names only how it looks is not an identification', () => {
  assert.equal(readHerb('This is a small red berry. It grows on low bushes.').identified, false);
});

test('readHerb: a herb the qarraba lists without a bracket is not identified; looks-words are no name', () => {
  assert.equal(readHerb('This is a very large berry, about 3 centimeters in diameter.', undefined, { listed: true }).identified, false);
  assert.equal(readHerb('This is a small looking mushroom. It has a short, stubby stem.').identified, false);
  assert.equal(readHerb('This is an elongated slender leaf. It was probably picked from a grass-like herb.', undefined, { short: 'elongated slender leaf' }).identified, false);
  assert.equal(readHerb('This is some kind of uncommon green rose.', undefined, { short: 'green rose' }).identified, false);
  assert.equal(readHerb('This is a cranberry, a red berry. It is said to be useful in cleansing the urinary tract.', 'cranberry', { listed: true }).trueName, 'cranberry');
});

test('readHerb: health, fatigue and mana healing are told apart', () => {
  assert.equal(readHerb('This is a frosty raspberry, a frosty red berry found in temperate forests. This berry is said to refresh a weary soul.').use, 'fatigue');
  assert.equal(readHerb('This is a mint leaf. It is said to clear the mind and restore mana.').use, 'mana');
  assert.equal(readHerb('This is an athelas leaf. It is said to heal wounds.').use, 'healing');
});

test('readHerb: "not poisonous" is no warning', () => {
  const r = readHerb('This is drudgeworth, a slimy black mushroom. It is not poisonous, but is said to slow down reaction time when eaten.', 'drudgeworth');
  assert.notEqual(r.use, 'poison');
  assert.equal(readHerb('This is a myrtleberry. Without refinement the berry is mildly toxic.', 'myrtleberry').use, 'poison');
});

test('herbs: the stat a description names (tuo: strengthening, enhancing)', () => {
  const tuo = 'This is a piece of Tuo, a pale green lichen from the forests of Gondor. It is said to be strengthening when eaten, for a short time. That is also the reason for the name.';
  assert.equal(herbStat(tuo), 'strength');
  assert.equal(readHerb(tuo, 'tuo').use, 'enhancing');
  assert.equal(herbStat('A red berry, sweet and juicy.'), null);
});
