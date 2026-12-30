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

test('herb categories from Scar\'s own herbs\' descriptions (2026-12-20)', () => {
  const h = (t: string) => readHerb(t);
  const handasse = h('This is a small green-yellow mushroom with a narrow head on a dark stalk, known as Handasse. Even though it looks quite poisonous it can be eaten without any harm. It is said that eating it can even make you more perceptive and speed the processes of the mind. It has been found in many places in Middle Earth, but it is most common in Gondor.');
  assert.equal(handasse.use, 'enhancing'); assert.equal(handasse.trueName, 'handasse');
  const flame = h('This is a very valuable herb, known as flameroot. It is hotter than even the hottest peppers. It is said to give people resistance against fire when eaten...for those who brave its hot taste!');
  assert.equal(flame.trueName, 'flameroot'); assert.equal(flame.use, 'enhancing');
  assert.equal(h('A yarrow! This is one of the jewels in any village witch\'s kitchen. This beautiful, aromatic and also tasty herb is famous for its medicinal uses for strengthening the sick and weak of body.').use, 'healing');
  const kuko = h('This large leaf is called kuko. It can be recognized easily by its bright yellow color. It is rare, and valuable, only found in the depths of the wildest jungles and forests. When chewed, it is said to give one a greater awareness.');
  assert.equal(kuko.trueName, 'kuko'); assert.equal(kuko.use, 'enhancing');
  assert.equal(h('This is a tiny berry that is bright orange in color. It is known as lore. It is a very rare herb, only found in forests and jungles. When eaten, it is said to give you more knowledge, thus the name lore.').use, 'enhancing');
  assert.equal(h('This berry is very large in size, about 3 centimeters in diameter. It is a deep purple color. It is said to grow only in the dark, wet places such as a bog or swamp. It is known as mindleech, as it has the power to drain the power out of the minds of wizards and sages.').use, 'poison');
  assert.equal(h('This is the bark of willow, a shrub or tree found in temperate open areas and riverbanks. Willow bark is rumoured to have some medicinal value when chewed.').use, 'healing');
  assert.equal(h('This is a large, broad-headed mushroom that is bright yellow in color. It is glowing with a soft glow. It is known as glowshroom, and is said to make a person\'s skin glow if eaten.').trueName, 'glowshroom');
});

test('look-alikes: the examine says which herb a find is, among those the jar has listed by that look', async () => {
  const { namesForLook, whichHerb, herbLabel } = await import('../src/renderer/herbs');
  const listed = ['[astaldo] brown broad-headed mushroom', '[tyelka] brown broad-headed mushroom', 'brown broad-headed mushroom', '[three-leaf clove] small trifoliate leaf', '[three-leaf clover] small trifoliate leaf', '[holly berry] little red berry', '[wild strawberry] little red berry', '[blueberry] little blue berry', '[attanar] little blue berry'];
  const which = (look: string, text: string) => whichHerb(look, text, namesForLook(look, listed));
  assert.deepEqual(namesForLook('brown broad-headed mushroom', listed), ['astaldo', 'tyelka']);
  assert.deepEqual(namesForLook('small trifoliate leaf', listed), ['three-leaf clover']); // (the listing cuts long names)
  // as in the log of 2026-12-29, where Tyelka was filed as Astaldo
  assert.equal(which('brown broad-headed mushroom', 'This is a brown broad-headed mushroom, known as Tyelka. It is known to make you more agile and dexterous when eaten, hence the name in Gondor.'), 'tyelka');
  assert.equal(which('brown broad-headed mushroom', 'This is a brown broad-headed mushroom, known as Astaldo. It is known to make you more brave and disciplined when eaten, but is often confused with other similar brown mushrooms.'), 'astaldo');
  // (one that mentions the other: the one it is comes first)
  assert.equal(which('little blue berry', 'This is a common blueberry. Although it is often mistaken by the uninitiated for the much rarer and more valuable herb Attanar, the blueberry has only a mild effect.'), 'blueberry');
  assert.equal(which('little red berry', 'This little red strawberry is a member of the genus Fragaria.'), 'wild strawberry');
  assert.equal(which('brown broad-headed mushroom', 'This is a brown mushroom with a broad head on a pale stalk.'), undefined);
  assert.equal(which('brown broad-headed mushroom', 'This is big glass bottle. It can be emptied.'), undefined);
  assert.equal(herbLabel('[tyelka] brown broad-headed mushroom'), 'tyelka (brown broad-headed mushroom)'); assert.equal(herbLabel('red berry'), 'red berry');
});
