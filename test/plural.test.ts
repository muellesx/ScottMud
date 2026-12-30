import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plural, singular } from '../src/renderer/plural';
import { counted } from '../src/renderer/combat';

test('the game\'s plurals undone (sys/global/language.c plural_word)', () => {
  const cases: [string, string][] = [
    ['bracerses', 'bracers'], ['greaveses', 'greaves'], ['gauntletses', 'gauntlets'], ['leggingses', 'leggings'], ['bootses', 'boots'],
    ['horses', 'horse'], ['cheeses', 'cheese'], ['glasses', 'glass'], ['torches', 'torch'], ['boxes', 'box'], ['berries', 'berry'],
    ['keys', 'key'], ['knives', 'knife'], ['wolves', 'wolf'], ['men', 'man'], ['guardsmen', 'guardsman'], ['teeth', 'tooth'],
    ['axes', 'axe'], ['battleaxes', 'battleaxe'], ['shields', 'shield'], ['helmets', 'helmet'], ['chainmails', 'chainmail'], ['algae', 'alga'],
  ];
  for (const [pl, one] of cases) assert.equal(singular(pl), one, pl);
});

test('room contents: one of what the game listed (seen live in Cair Andros)', () => {
  assert.deepEqual(counted('two black iron bracerses'), { n: 2, desc: 'black iron bracers' });
  assert.deepEqual(counted('two sturdy Gondorian shields'), { n: 2, desc: 'sturdy gondorian shield' });
  assert.deepEqual(counted('two Gondorian steel helmets'), { n: 2, desc: 'gondorian steel helmet' });
});

test('the words in -ie: zombies are zombie, not zomby', () => {
  for (const one of ['zombie', 'pixie', 'faerie', 'genie', 'newbie', 'pie', 'cowpie', 'magpie', 'cookie', 'prairie', 'valkyrie', 'tie', 'kelpie']) assert.equal(singular(plural(one)), one, one);
  // (everything else in -ies as before: these are the commonest in Scar's logs)
  for (const one of ['berry', 'variety', 'company', 'story', 'mercenary', 'enemy', 'emissary', 'pony', 'tapestry', 'city', 'ruby', 'gypsy', 'fly', 'spy', 'sky', 'party', 'lady', 'body', 'dairy', 'fairy', 'quality', 'army', 'baby', 'battery', 'putty', 'mummy', 'harpy', 'dryad']) assert.equal(singular(plural(one)), one, one);
  assert.deepEqual(counted('Two fetid old zombies.'), { n: 2, desc: 'fetid old zombie' });
});
