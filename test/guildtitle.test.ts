import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Character } from '../src/renderer/character';

test('character: his guild title, from "exa me" or the who list, without his name or mortal level', () => {
  const c = new Character(null, () => {});
  c.data.name = 'Scar'; c.data.level = 'apprentice';
  c.line('You are a narrow-eyed thin-faced male human, presenting yourself as:');
  c.line('Scar the Apprentice Pupil of the Elemental Arts, apprentice, male human.');
  assert.equal(c.guildTitle(), 'Apprentice Pupil of the Elemental Arts');
  // the who list's form, after a rise in stature (the level after it as well)
  c.line('Scar the Adept Pupil of the Elemental Arts, apprentice, male human');
  assert.equal(c.guildTitle(), 'Adept Pupil of the Elemental Arts');
  // no guild: nothing
  c.line('Scar the Apprentice, male human');
  assert.equal(c.guildTitle(), '');
});
