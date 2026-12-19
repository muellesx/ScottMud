import { test } from 'node:test';
import assert from 'node:assert/strict';
import { XpMeter, progressStep, PROGRESS_STEP } from '../src/renderer/xpmeter';

test('xp meter: the progress words measure what a kill is worth; reconnects, recovery and deaths are kept out', () => {
  assert.equal(progressStep('no measurable'), -1);
  assert.equal(progressStep('slight'), 3);
  const m = new XpMeter(null, () => {}, () => new Date().toISOString());
  // a fresh login, "stats" shows him not recovering
  m.line('Last login at  : Mon Dec 14 00:54:17 2026');
  for (let i = 0; i < 30; i++) m.line('filler');
  m.line('You have made no measurable progress since you logged in.');
  // runts are worth 200: a step every ~19.7 kills; a reading after each kill
  let xp = 0;
  for (let i = 0; i < 120; i++) {
    m.line('You killed the orcish runt.'); xp += 200;
    m.progress(['no measurable', ...['insignificant', 'a tiny amount of', 'minimal', 'slight', 'low', 'a little', 'some']][Math.floor(xp / PROGRESS_STEP) + 1]);
  }
  const f = m.fit(d => d).get('orcish runt')!;
  assert.ok(Math.abs(f.xp - 200) < 10, String(f.xp));
  // a reconnect keeps the count; a death ends what the session can say
  m.line('You were linkdead less than ten minutes ...');
  assert.equal(m.data.sessions.length, 1);
  m.line('You die.');
  // (the game restarts the count at a death: a new one, used once "stats" shows him not recovering)
  assert.equal(m.data.sessions.length, 2);
  assert.equal(m.data.sessions[0].diedAt, m.data.sessions[0].obs.length);
  m.line('You killed the orcish runt.'); m.progress('no measurable');
  assert.ok(Math.abs(m.fit(d => d).get('orcish runt')!.xp - 200) < 10);
  // a session while recovering isn't used
  m.line('Last login at  : Tue Dec 15 04:33:51 2026');
  m.line('You are currently recovering your lost experience at an increased rate.');
  m.line('You have made no measurable progress since you logged in.');
  assert.equal(m.data.sessions.at(-1)!.clean, undefined);
});

test('xp meter: a guild\'s tax is measured from the kills since he joined, and taken off what he gets', () => {
  let guild: { name: string; joined: string; taxPct?: number } | null = null;
  let t0 = Date.parse('2026-12-10T00:00:00Z');
  const m = new XpMeter(null, () => {}, () => new Date(t0).toISOString(), () => guild, name => { guild = { name, joined: new Date(t0).toISOString() }; });
  const words = ['no measurable', 'insignificant', 'a tiny amount of', 'minimal', 'slight', 'low', 'a little', 'some', 'modest', 'decent', 'nice'];
  const session = (kills: number, keep: number) => {
    t0 += 3_600_000;
    m.line('Last login at  : Mon Dec 14 00:54:17 2026');
    for (let i = 0; i < 30; i++) m.line('filler');
    m.line('You are touchy.'); // (brute 0.5)
    m.line('You have made no measurable progress since you logged in.');
    let xp = 0;
    for (let i = 0; i < kills; i++) { m.line('You killed the orcish runt.'); xp += 400 * keep; m.progress(words[Math.floor(xp / PROGRESS_STEP) + 1]); }
  };
  // before: a runt is worth 400, he keeps half (touchy)
  for (let i = 0; i < 3; i++) session(80, 0.5);
  assert.ok(Math.abs(m.fit(d => d).get('orcish runt')!.xp - 200) < 15);
  assert.equal(m.tax, null);
  // he joins; the guild takes 20% of what's left
  m.line('You are now a member of the Academy of Elemental Arts!');
  assert.equal(guild!.name, 'Academy of Elemental Arts');
  for (let i = 0; i < 3; i++) session(80, 0.5 * 0.8);
  const f = m.fit(d => d).get('orcish runt')!;
  const tax = m.tax as { pct: number | null } | null;
  assert.ok(tax && tax.pct !== null && Math.abs(tax.pct - 20) < 4, JSON.stringify(tax));
  assert.ok(Math.abs(f.raw - 400) < 30, String(f.raw));
  assert.ok(Math.abs(f.xp - 160) < 15, String(f.xp));
  // given by the player: used as it is
  guild!.taxPct = 25;
  m.fit(d => d); assert.equal((m.tax as { pct: number | null } | null)?.pct, 25);
});

test('xp meter: what a "stats" would settle: confirm a new count, recheck one begun while recovering, then nothing', () => {
  const m = new XpMeter(null);
  m.line('Last login at  : Wed Dec 16');
  assert.equal(m.statsDue(), 'confirm');
  m.line('You are currently recovering your lost experience at an increased rate.');
  m.line('You have made slight progress since you logged in.');
  assert.equal(m.statsDue(), 'recheck');
  assert.equal(m.recoveryOver, false);
  for (let i = 0; i < 20; i++) m.line('You hit the runt.');
  m.line('You have made low progress since you logged in.');
  assert.equal(m.recoveryOver, true);
  m.line('Resetting your progress counter.');
  assert.equal(m.statsDue(), 'confirm');
  for (let i = 0; i < 20; i++) m.line('You hit the runt.');
  m.line('You have made insignificant progress since you logged in.');
  assert.equal(m.statsDue(), null);
});
