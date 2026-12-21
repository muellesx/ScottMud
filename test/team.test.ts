import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Team } from '../src/renderer/team';

// (lines from the session of 2026-12-21, teamed with Drorik)
test('team: GMCP char.team gives the team; health, attacks, blows and deaths follow each teammate', () => {
  const t = new Team();
  assert.equal(t.active, false);
  t.gmcp({ follow: 'follow', members: [], leader: 'Drorik' });
  assert.deepEqual(t.mates.map(m => [m.name, m.leader]), [['Drorik', true]]);
  t.line('Drorik attacks the wild strong orc.');
  assert.equal(t.mates[0].target, 'wild strong orc');
  t.line('Drorik is sore.');
  assert.equal(t.mates[0].word, 'sore');
  assert.ok(t.mates[0].fill! > 0.8);
  t.line('The wild strong orc died.');
  assert.equal(t.mates[0].target, undefined);
  t.line('Drorik attacks the savage big orc.');
  t.line('You assist Drorik and attack the mad red-eyed orc.');
  assert.equal(t.mates[0].target, 'mad red-eyed orc');
  t.line("Drorik grazes the savage big orc's body with her sybarun falcata.");
  assert.equal(t.mates[0].target, 'savage big orc', 'her own blow says whom she fights');
  t.line('Drorik killed him.');
  assert.equal(t.mates[0].target, undefined);
  t.line('The terrible squat orc charges Drorik!');
  assert.equal(t.mates[0].target, 'terrible squat orc', 'one hitting her with none of her own');
  t.line("The savage big orc batters Drorik's legs with his left fist.");
  assert.equal(t.mates[0].target, 'terrible squat orc', 'the one she is on stays hers');
  t.line('The wicked squat orc is feeling very well.');
  assert.equal(t.mates[0].word, 'sore', "a foe's health isn't hers");
  t.gmcp({ members: [], leader: 0 });
  assert.equal(t.active, false);
});

test('team: an unintroduced teammate is named by description ("the red-haired red-eyed female hobbit")', () => {
  const t = new Team();
  t.gmcp({ leader: 'You', members: ['a red-haired red-eyed female hobbit'], follow: 'follow' });
  assert.equal(t.mates.length, 1);
  assert.equal(t.mates[0].leader, false);
  t.line('The red-haired red-eyed female hobbit is hurt.');
  assert.equal(t.mates[0].word, 'hurt');
  t.line('The red-haired red-eyed female hobbit attacks the feral smelly orc.');
  assert.equal(t.mates[0].target, 'feral smelly orc');
});
