import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSongbook, minstrelLine, minstrelSkills, guildTitle, songCommand, joinedMinstrels, copiedSong, songBegun, SONG_LANDS, songNote, powerWay, songForCombat, songsAbout, wantsFoe, TITLES, REPUTATION, type MinstrelData } from '../src/renderer/minstrel';
import { XpMeter, guildJoined, PROGRESS_STEP } from '../src/renderer/xpmeter';

// "read songbook" as the game showed it (Scar's log, 2026-12-30), shortened
const BOOK = `This songbook, which belongs to Scar dedicated to the Muse Calliope.
It contains the following:
<<Mundane Songs>>


<<Ballads>>
 1. Aid of a Friend              3. The Epic of Kyrsis           5. Shield Me!
 2. The Bringer of Dreams'       4. Of Love Eternal              

<<Songs of Power>>


Also listed are the great Epics; in them the story of each Minstrel's life is immortalized in song.`;

test('the songbook: its columns read in order, its empty parts empty', () => {
  const b = parseSongbook(BOOK)!;
  assert.deepEqual(b.ballads, ['Aid of a Friend', 'The Bringer of Dreams\'', 'The Epic of Kyrsis', 'Of Love Eternal', 'Shield Me!']);
  assert.deepEqual([b.mundane, b.power, b.muse], [[], [], 'Calliope']);
  assert.equal(parseSongbook(BOOK.split('<<Songs')[0]), null); // (cut short at the pager)
  // (how a Song of Power is listed isn't known: numbered, or a line each)
  assert.deepEqual(parseSongbook(BOOK.replace('<<Songs of Power>>\n', '<<Songs of Power>>\n 1. Some Song\n'))!.power, ['Some Song']);
  assert.deepEqual(parseSongbook(BOOK.replace('<<Songs of Power>>\n', '<<Songs of Power>>\nSome Song\n'))!.power, ['Some Song']);
});

test('his standing: instrument, voice, reputation, skills and title', () => {
  const d: MinstrelData = {};
  for (const l of ['Your human voice is a natural tenor.', 'Your Minstrel\'s dulcimer is alive with music and dedicated to Calliope.', 'You are an unsung performer of the realms.',
    'You improve your ability to play instruments of every description and achieve the rank of superior acolyte.',
    'You improve your ability to sing the songs of power and achieve the rank of superior amateur.',
    'You improve your ability to tune and repair instruments and achieve the rank of superior amateur.',
    'You improve your ability to read music and achieve the rank of superior layman.']) assert.ok(minstrelLine(l, d), l);
  assert.deepEqual(d.instrument, { name: 'dulcimer', state: 'alive with music', muse: 'Calliope' });
  assert.equal(REPUTATION.indexOf(d.reputation!), 0);
  assert.deepEqual(Object.fromEntries(Object.entries(d.skills!).map(([k, v]) => [k, v!.level])), { playing: 40, singing: 20, 'instrument repair': 20, 'read music': 30 });
  assert.ok(minstrelLine('Playing           1 p  5 g  1 s       novice journeyman    superior craftsman', d));
  assert.deepEqual(d.skills!.playing, { level: 40, max: 60, price: '1 p 5 g 1 s' });
  assert.equal(minstrelLine('Swords            1 p       7 s  3 c  eminent layman       superior layman', d), false);
  assert.ok(minstrelSkills('Singing: superior layman     Riding: superior layman', d)); assert.equal(d.skills!.singing!.level, 30);
  assert.deepEqual(guildTitle('Scar the Lesser Apprentice of Sorcery and Minstrel of NO Renown, adventurer'), { title: 'Minstrel of NO Renown', at: 1 });
  assert.equal(guildTitle('Drorik the Aspirant of High Sorcery and Apprentice Minstrel, expert')!.at, TITLES.indexOf('Apprentice Minstrel') + 1);
  assert.equal(guildTitle('Scar the Lesser Apprentice of Sorcery, adventurer'), null);
});

test('a song\'s command is his only when the song is in his book', () => {
  const b = parseSongbook(BOOK)!;
  assert.deepEqual(songCommand('sing the epic of kyrsis', b), { way: 'sing', song: 'The Epic of Kyrsis' });
  assert.equal(songCommand('play 3', b), null);
  assert.ok(joinedMinstrels('You have joined The August Order of Minstrels!'));
});

test('a second guild begins a new tax: the readings at the old rate keep theirs', () => {
  let guild: Parameters<typeof guildJoined>[0] = null, day = 1;
  const m = new XpMeter(null, () => {}, () => `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`, () => guild, (name, layman) => { guild = guildJoined(guild, name, layman, `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`); });
  m.line('You are now a member of the Academy of Elemental Arts!');
  day = 5; m.line('You are now a student of the School of High Magic!');
  day = 9; m.line('You have joined The August Order of Minstrels!');
  assert.deepEqual(guild, { name: 'School of High Magic and the August Order of Minstrels', joined: '2026-12-01T00:00:00.000Z', changed: ['2026-12-05T00:00:00.000Z', '2026-12-09T00:00:00.000Z'] });
  m.fit(d => d); assert.equal(m.tax?.pct, null); assert.equal(m.tax?.guild, 'School of High Magic and the August Order of Minstrels');
});

test('each guild\'s rate is measured by itself, and the newest is what he pays', () => {
  let guild: Parameters<typeof guildJoined>[0] = null, t = Date.parse('2026-12-10T00:00:00Z');
  const iso = () => new Date(t).toISOString();
  const m = new XpMeter(null, () => {}, iso, () => guild, (name, layman) => { guild = guildJoined(guild, name, layman, iso()); });
  const words = ['no measurable', 'insignificant', 'a tiny amount of', 'minimal', 'slight', 'low', 'a little', 'some', 'modest', 'decent', 'nice'];
  const sessions = (keep: number) => { for (let n = 0; n < 3; n++) {
    t += 3_600_000; m.line('Last login at  : Mon Dec 14 00:54:17 2026');
    for (let i = 0; i < 30; i++) m.line('filler');
    m.line('You are touchy.'); m.line('You have made no measurable progress since you logged in.');
    let xp = 0;
    for (let i = 0; i < 80; i++) { m.line('You killed the orcish runt.'); xp += 400 * 0.5 * keep; m.progress(words[Math.floor(xp / PROGRESS_STEP) + 1]); }
  } };
  sessions(1);
  t += 60_000; m.line('You are now a student of the School of High Magic!'); sessions(0.9);
  t += 60_000; m.line('You have joined The August Order of Minstrels!');
  // (nothing killed since: the new rate isn't known, and what he gets is by the last one that is)
  let f = m.fit(d => d).get('orcish runt')!;
  assert.equal(m.tax?.pct, null); assert.ok(Math.abs(f.xp - 180) < 18, String(f.xp));
  sessions(0.7);
  f = m.fit(d => d).get('orcish runt')!;
  assert.ok(Math.abs(m.tax!.pct! - 30) < 5, JSON.stringify(m.tax)); assert.ok(Math.abs(f.raw - 400) < 30, String(f.raw)); assert.ok(Math.abs(f.xp - 140) < 15, String(f.xp));
});

test('a Song of Power copied into his book is known by the game\'s line', () => {
  assert.equal(copiedSong('You successfully copy Vibrato into your song book.'), 'Vibrato');
  assert.equal(copiedSong('Your song book is full; no more Songs of Power will fit!'), null);
});

test('performed, sung or played by the state of his voice and instrument', () => {
  const well: MinstrelData = { voice: 'a natural tenor', instrument: { name: 'dulcimer', state: 'alive with music' } };
  assert.equal(powerWay(well).way, 'perform');
  assert.equal(powerWay({}).way, 'perform');
  assert.equal(powerWay({ ...well, voice: 'a hoarse tenor' }).way, 'play');
  assert.equal(powerWay({ ...well, instrument: { name: 'dulcimer', state: 'badly out of tune' } }).way, 'sing');
  assert.equal(powerWay(well, false).way, 'sing');
});

test('a song is for combat when the game says so, or the player does, and unknown until then', () => {
  assert.equal(songForCombat({}, 'Vibrato'), null);
  assert.deepEqual(songForCombat({ about: { Vibrato: 'Vibrato   shake an enemy with sound' } }, 'Vibrato'), { combat: true, by: 'game' });
  assert.deepEqual(songForCombat({ notes: { Soothe: 'It cannot be sung while in combat.' } }, 'Soothe'), { combat: false, by: 'game' });
  assert.equal(songForCombat({ notes: { Refresh: 'It may damage your voice and your instrument.' } }, 'Refresh'), null);
  assert.deepEqual(songForCombat({ foeless: { Vibrato: 'You are not fighting anyone.' } }, 'Vibrato'), { combat: true, by: 'game' });
  assert.deepEqual(songForCombat({ foeless: { Vibrato: 'x' }, forCombat: { Vibrato: false } }, 'Vibrato'), { combat: false, by: 'player' });
  assert.ok(wantsFoe('> You are not fighting anyone.')); assert.ok(wantsFoe('Perform vibrato at whom?'));
  assert.ok(!wantsFoe('You perform Vibrato.')); assert.ok(!wantsFoe('Perform what?'));
  assert.deepEqual(songsAbout('Your Songs of Power:\n 1. Vibrato    a shaking sound', ['Vibrato', 'Lux']), { Vibrato: '1. Vibrato  a shaking sound' });
});

test('Vibrato as the game tells of it: for combat, begun, and landed', () => {
  // (Scar's log, 2026-12-31)
  const about = songsAbout('   | vibrato      a harmful blast of discordant sound (vocal, instrument) |', ['vibrato']);
  assert.deepEqual(about, { vibrato: 'vibrato  a harmful blast of discordant sound (vocal, instrument)' });
  assert.deepEqual(songForCombat({ about }, 'vibrato'), { combat: true, by: 'game' });
  assert.equal(songBegun('> You skillfully attempt Vibrato, and the air stirs with the beauty and power of the music.'), 'vibrato');
  assert.equal(songBegun('You are too busy casting a spell to vibrato.'), null);
  assert.ok(SONG_LANDS.test('The mean yellow-eyed orc is terribly shaken by a powerful blast of music.'));
  assert.equal(songNote({ notes: { vibrato: 'You are not maintaining any active song effects at the moment so there are no notes to read.' } }, 'vibrato'), '');
});
