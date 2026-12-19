import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skillGate, staleWhy } from '../src/renderer/staleness';

const room = (over: Record<string, unknown> = {}) => ({ id: 'r', name: 'Shrine', desc: 'A quiet shrine. Runes are carved into the altar. The sun is setting.', exits: { north: 'x' }, explored: { status: 'described', by: 'claude', at: '', name: 'Shrine', exits: ['north'], desc: 'A quiet shrine. Runes are carved into the altar. It is morning.' }, ...over }) as any;

test('staleness: the time of day changing is not a change; a new way out or a different scene is', () => {
  assert.deepEqual(staleWhy(room(), () => 0), []);
  assert.match(staleWhy(room({ exits: { north: 'x', down: 'y' } }), () => 0).join(), /way out it didn't have \(down\)/);
  assert.match(staleWhy(room({ desc: 'A ruined shrine, its altar smashed. A trapdoor gapes in the floor.' }), () => 0).join(), /describes it differently/);
});

test('staleness: a skill that stood in the way, trained since', () => {
  assert.equal(skillGate('You cannot read the runes, they are written in an ancient language.'), 'language');
  assert.equal(skillGate('The cliff is too steep for you to climb.'), 'climb');
  assert.equal(skillGate('You walk north.'), null);
  const r = room({ skillGates: [{ skill: 'language', rev: 0, text: 'You cannot read the runes', at: '' }] });
  assert.deepEqual(staleWhy(r, () => 0), [], 'not trained since: not due');
  assert.match(staleWhy(r, s => (s === 'language' ? 1 : 0)).join(), /language stood in the way/);
  assert.deepEqual(staleWhy({ ...r, explored: undefined }, () => 1), [], 'never described: not "stale", just undescribed');
});
