import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Character } from '../src/renderer/character';

test('character: exa me, GMCP and meditation; the portrait leaves his gear out', () => {
  const c = new Character(null, () => {}, () => 't');
  c.status({ name: 'Scar', race: 'human', gender: 'male', level: 'apprentice', alignment: 'agreeable', strength: 'weak' });
  for (const l of [
    'You are a narrow-eyed thin-faced male human, presenting yourself as:',
    'Scar the Apprentice, male human.',
    'You have scars on your left leg, nose and left hand.',
    'You are wearing a crude leather vest.',
    'You are very tall and lean for a human.',
    'You look like the image of perfection.',
    'You are fighting the orcish runt.',
  ]) c.line(l);
  c.line('You are very far from advancing to wanderer.');
  assert.deepEqual(c.data, {
    version: 1, name: 'Scar', race: 'human', gender: 'male', level: 'apprentice', alignment: 'agreeable',
    adjectives: 'narrow-eyed thin-faced', seenAt: 't', title: 'Scar the Apprentice', scars: 'left leg, nose and left hand',
    build: 'very tall and lean', looks: 'the image of perfection', toNext: { phrase: 'very far from', next: 'wanderer', at: 't' },
  });
  const p = c.portraitPrompt();
  assert.match(p, /narrow-eyed thin-faced male human/);
  assert.doesNotMatch(p, /vest|morningstar/);
  // a stat line from meditating isn't the title line
  assert.ok(!c.line('You are halfway to developing well built.'));
  // reaching the title clears the old distance
  c.status({ level: 'wanderer' });
  assert.equal(c.data.toNext, undefined);
});
