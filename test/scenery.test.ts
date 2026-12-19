import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isScenery } from '../src/renderer/agent';

test('stop patterns: a room description is scenery, an attack or a tell is not', () => {
  const platform = 'You are on a wooden platform. It is midnight. The pale light from the two moons makes the trees cast strange shadows on the ground. You are standing outside the Inn of the Last Home. A wave of light, noise and the familiar smell of Otik\'s spicy potatoes hits you full in the face.';
  assert.ok(isScenery(platform));
  assert.ok(isScenery('A wave of light, noise and the familiar smell of Otik\'s spicy potatoes hits you full in the face.', platform));
  assert.ok(!isScenery('The orcish runt hits you hard in the body.'));
  assert.ok(!isScenery('The young boy tells you: Hello. Who are you? Where are you going? Can I come?'));
  assert.ok(!isScenery('You are hit by a falling rock!'));
});

test('a whisper ("Lunatari whispers: …", the game\'s form) stops Claude, however long', async () => {
  const { DEFAULT_SETTINGS } = await import('../src/shared/types') as any;
  const pats: string[] = DEFAULT_SETTINGS.agent.stopRegex;
  const hit = (l: string) => pats.some(p => new RegExp(p, 'i').test(l));
  assert.ok(hit('Lunatari whispers: Would you be an LLM?'));
  assert.ok(hit('> Lunatari whispers: Hi'));
  assert.ok(!isScenery('Lunatari whispers: You act weird. Are you there? Answer me. Now.'));
  assert.ok(!hit('The wind whispers through the trees.'));

});

test('an NPC\'s passing state (how it looks, its health, what it\'s doing) isn\'t part of its description', async () => {
  const { withoutState } = await import('../src/renderer/npcs');
  const t = ['It\'s a stunted, humanoid creature.', 'He looks handsome.', 'He is fighting you.', 'He seems to be feeling very well.', 'He is wielding a long sharp dagger in his right hand.', 'He is sitting on the bench.', 'He looks like the image of perfection.', 'He has pale skin.'].join('\n');
  assert.equal(withoutState(t), ['It\'s a stunted, humanoid creature.', 'He is wielding a long sharp dagger in his right hand.', 'He has pale skin.'].join('\n'));
});

test('a room whose opening is only the sky and the weather isn\'t "due another look" when the weather turns', async () => {
  const { staleWhy } = await import('../src/renderer/staleness');
  const rest = ' You stand on a slight hill overlooking a bleak landscape. Countless grave sites are visible, some with ornate tombstones and others with simple headstones.';
  const room = (then: string, now: string) => ({ id: 'g', name: 'A dismal graveyard', desc: now + rest, exits: { southwest: 'x' }, explored: { status: 'described', name: 'A dismal graveyard', desc: then + rest, exits: ['southwest'] } }) as any;
  assert.deepEqual(staleWhy(room('The day sky is a grey blue, with clouds growing gradually every day.', 'The day sky is grey, with heavy winter clouds hanging low and obscuring the weak rays of the winter sun.'), () => 0), []);
  // a real change of scene still counts
  const changed = { ...room('The day sky is grey.', 'The day sky is grey.'), desc: 'You are in a busy market square full of stalls.' };
  assert.deepEqual(staleWhy(changed, () => 0), ['the game describes it differently now']);
});
