import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextAuto, songRestMs, Toggles, type AutoSkill } from '../src/renderer/autocast';
import { songFailed, SONG_LANDS } from '../src/renderer/minstrel';
import { CombatLog } from '../src/renderer/combatlog';

const spray = (ready: boolean, last = 0): AutoSkill => ({ id: 'bakmadaingis', kind: 'spell', ready, last });
const song = (id: string, last = 0, ready = true): AutoSkill => ({ id, kind: 'song', ready, last });

test('a spell that is ready goes first; a song fills the time it recovers in', () => {
  assert.equal(nextAuto([song('vibrato'), spray(true, 5)])?.id, 'bakmadaingis');
  assert.equal(nextAuto([song('vibrato', 9), spray(false, 5)])?.id, 'vibrato');
  assert.equal(nextAuto([song('vibrato', 9), song('bravuro', 3)])?.id, 'bravuro');
  assert.equal(nextAuto([spray(false), song('vibrato', 0, false)]), null);
  assert.equal(nextAuto([]), null);
});

test('a fight at the speeds of his log: never two at once, and never idle', () => {
  let t = 0, sprayReady = 0; const went: string[] = [], last: Record<string, number> = {};
  while (t < 60) {
    const n = nextAuto([spray(t >= sprayReady, last.bakmadaingis ?? 0), song('vibrato', last.vibrato ?? 0)])!;
    went.push(n.id); last[n.id] = t;
    if (n.kind === 'spell') { sprayReady = t + 15; t += 5; } else t += 6;
  }
  assert.deepEqual(went.slice(0, 6), ['bakmadaingis', 'vibrato', 'vibrato', 'bakmadaingis', 'vibrato', 'vibrato']);
});

test('the toggles are kept', () => {
  const m = new Map<string, string>(), store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  const fresh = (id: string) => id.startsWith('spell:'), a = new Toggles(store, 'autoCast', fresh);
  assert.deepEqual([a.on('spell:x'), a.on('song:vibrato')], [true, false]);
  a.flip('spell:x'); a.flip('song:vibrato');
  const b = new Toggles(store, 'autoCast', fresh);
  assert.deepEqual([b.on('spell:x'), b.on('song:vibrato')], [false, true]);
  assert.deepEqual([songRestMs(1), songRestMs(2), songRestMs(9)], [15_000, 30_000, 120_000]);
});

test('a song\'s blow lands on the line that tells of music, not on what the foe does meanwhile', () => {
  const c = new CombatLog(null, () => {}, () => new Date().toISOString()), landed: string[] = [];
  c.onSpellLanded = s => landed.push(s);
  const ctx = { slotOf: () => null, armour: () => null, foeKey: (d: string) => d } as unknown as Parameters<CombatLog['line']>[1];
  let t = 1_000_000; const say = (l: string) => c.line(l, ctx, (t += 1000));
  say('You strike at the mean yellow-eyed orc\'s head with your right foot, but he easily dodges your attack.');
  c.specialCast('vibrato', t, SONG_LANDS);
  say('The mean yellow-eyed orc growls dangerously.');
  assert.deepEqual(landed, []);
  say('The mean yellow-eyed orc is terribly shaken by a powerful blast of music.');
  assert.deepEqual(landed, ['vibrato']);
});

test('two casts close together, and an orc scratching itself: Scar\'s fight of 2026-12-31', () => {
  const c = new CombatLog(null, () => {}, () => new Date().toISOString()), landed: string[] = [];
  c.onSpellLanded = s => landed.push(s);
  const ctx = { slotOf: () => null, armour: () => null, foeKey: (d: string) => d } as unknown as Parameters<CombatLog['line']>[1];
  let t = 1_000_000; const say = (l: string, ms = 500) => c.line(l, ctx, (t += ms));
  say('You strike at the cold-blooded tall orc\'s body with your left knee, but he easily dodges your attack.');
  c.specialCast('vibrato', t, SONG_LANDS);
  say('The cold-blooded tall orc is terribly shaken by a powerful blast of music.');
  c.specialCast('bakmadaingis', t);
  say('You close your eyes and begin reciting from memory powerful words of magic, \'Bakmada Ingis!\'');
  say('The cold-blooded tall orc scratches itself.');
  assert.deepEqual(landed, ['vibrato']);
  // (within three seconds of the song's: it was swallowed as the song's aftermath)
  say('You point a crooked finger towards the cold-blooded tall orc.');
  say('A beam of multicoloured light hits the cold-blooded tall orc in the legs, causing numbing pain.');
  assert.deepEqual(landed, ['vibrato', 'bakmadaingis']);
});

test('a foe that attacks first: the opening spray is seen to land; a song that fails is over', () => {
  const c = new CombatLog(null, () => {}, () => new Date().toISOString()), landed: string[] = [];
  c.onSpellLanded = s => landed.push(s);
  const ctx = { armourAt: () => [], slotOf: () => null, armour: () => null, foeKey: (d: string) => d } as unknown as Parameters<CombatLog['line']>[1];
  let t = 1_000_000; const say = (l: string) => c.line(l, ctx, (t += 500));
  say('The salt marauder attacks you!');
  c.specialCast('bakmadaingis', t);
  say('You close your eyes and begin reciting from memory powerful words of magic, \'Bakmada Ingis!\'');
  say('> You point a crooked finger towards the salt marauder.');
  assert.deepEqual(landed, []);
  say('A beam of multicoloured light hits the salt marauder in the wrinkled legs, causing numbing pain.');
  assert.deepEqual(landed, ['bakmadaingis']);
  assert.ok(songFailed('> You fail in your efforts to perform the Song of Power.'));
  assert.ok(!songFailed('The salt marauder is terribly shaken by a powerful blast of music.'));
});
