import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CombatLog, isMissLine, hitPhrase } from '../src/renderer/combatlog';

const ctx = { foeKey: (d: string) => d, armourAt: (loc: string) => (loc === 'body' ? ['crude leather vest'] : []) };

test('combat log: his blows and the blows at him, by weapon and armour, from the fight text', () => {
  const c = new CombatLog(null, () => {}, () => new Date().toISOString());
  let t = 1_000_000;
  for (const l of [
    'You seriously beat the orcish runt\'s body with your wicked steel morningstar.', // 20-39%
    'You hammer the orcish runt\'s legs with your wicked steel morningstar.', // 60-90%
    'You swing at the orcish runt\'s body with your wicked steel morningstar, but his crude leather vest protects him.',
    'The orcish runt lightly bruises your body with his right fist.', // 0-2%, on the vest
    'The raving female gibberer swings at your body with her long sharp dagger, but your crude leather vest protects you.',
    'The orcish runt lightly bruises your legs with his left foot.', // (nothing worn there)
    'You brutally pummel the orcish runt\'s head with your wicked steel morningstar.', // over 90%
  ]) assert.ok(c.line(l, ctx, (t += 2000)), l);
  assert.ok(!c.line('You take your scrub-brush and give the sign a very thorough cleaning.', ctx, t));
  c.flush();
  const out = c.record('wicked steel morningstar', 'out', 14, Date.now());
  assert.equal(out.length, 1);
  assert.equal(out[0].foe, 'orcish runt');
  assert.equal(out[0].blows, 4);
  assert.equal(out[0].absorbed, 0.25);
  assert.ok(Math.abs(out[0].perHit - (29.5 + 75 + 0 + 95) / 4) < 1e-9);
  assert.equal(out[0].hitRate, undefined); // (misses gagged: no hit rate)
  assert.ok(out[0].perMinute! > 0);
  const vest = c.record('crude leather vest', 'in', 14, Date.now());
  assert.deepEqual(vest.map(v => [v.foe, v.blows, v.absorbed]), [['orcish runt', 1, 0], ['raving female gibberer', 1, 1]]);
});

test('combat log: a weapon\'s own hit message is learnt, its damage from the foe\'s health; a foe\'s special move is counted', () => {
  const c = new CombatLog(null, () => {}, () => new Date().toISOString());
  const wctx = { ...ctx, wielded: () => ['glowing runed blade'] };
  let t = 5_000_000;
  const say = (l: string) => c.line(l, wctx, (t += 2000));
  for (let i = 0; i < 3; i++) {
    say('The orcish runt is feeling very well.'); // 14.5/15 of its health
    say('You beat the orcish runt\'s body with your glowing runed blade.'); // a standard 10-19%
    assert.ok(say('Your glowing runed blade flares as it bites into the orcish runt!'), 'its own message');
    say('The orcish runt is in a bad shape.'); // 5.5/15: lost 60% in all, 14.5 of it the standard blow
    say('The orcish runt died.');
  }
  // the special: something the foe does to him
  say('The orcish runt is feeling very well.');
  say('You beat the orcish runt\'s body with your glowing runed blade.');
  assert.ok(say('The orcish runt kicks sand into your eyes!'));
  c.flush();
  assert.deepEqual(c.ownBlows('glowing runed blade').map(b => b.phrase), ['flares as it bites into']);
  const learnt = c.learntDamage('glowing runed blade: flares as it bites into')!;
  assert.ok(Math.abs(learnt - ((14.5 - 5.5) / 15 * 100 - 14.5)) < 1e-6, String(learnt));
  assert.deepEqual(c.specialsOf('orcish runt'), [['The {foe} kicks sand into your eyes!', 1]]);
  const r = c.record('glowing runed blade', 'out', 14, Date.now())[0];
  assert.equal(r.blows, 7);
  assert.equal(r.unlearnt, 0);
});

test('combat log: misses are recognised (to hide them), blows and armour stops are not', () => {
  assert.ok(isMissLine('You swing at the orcish runt\'s body with your wicked steel morningstar, but he dodges your attack.'));
  assert.ok(isMissLine('You thrust at the orcish runt\'s legs with your exotic carved wooden spear, but he easily parries your attack.'));
  assert.ok(isMissLine('The orcish runt swings at your body with his club, but you dodge his attack.'));
  assert.ok(isMissLine('You swing at the gibberer\'s head with your morningstar, but she backflips away from your attack.'));
  assert.ok(isMissLine('Bob swings at the orc\'s body with his axe, but the orc dodges the attack.'));
  assert.ok(!isMissLine('You seriously beat the orcish runt\'s body with your wicked steel morningstar.'));
  assert.ok(!isMissLine('You swing at the orcish runt\'s body with your wicked steel morningstar, but his crude leather vest protects him.'));
});

test('combat log: the foe\'s armour and weapon, and a weapon\'s own damage with the foe and Scar taken out', async () => {
  const { penMod, strFactor } = await import('../src/renderer/mechanics');
  const c = new CombatLog(null, () => {}, () => new Date().toISOString());
  const sctx = { ...ctx, fight: () => ({ str: 50, skill: () => 30 }) };
  let t = 9_000_000;
  const say = (l: string) => c.line(l, sctx, (t += 2000));
  say('You seriously beat the orcish runt\'s body with your wicked steel morningstar.'); // 29.5% of its max
  say('You swing at the orcish runt\'s head with your wicked steel morningstar, but his small helmet protects him.');
  say('The orcish runt lightly bruises your body with his long sharp dagger.');
  c.flush();
  assert.deepEqual(c.armourOf('orcish runt'), { head: 'small helmet' });
  assert.deepEqual(c.weaponsOf('orcish runt'), ['long sharp dagger']);
  const r = c.data.fights.find(f => f.dir === 'out')!;
  assert.equal(r.ctx?.str, 50); assert.equal(r.ctx?.skill, 30);
  // its max hit points 100, no armour on the body; pen 30 at skill 30, STR 50: Scar delivers (90/100) of the weapon's own
  const w = c.weaponDamage('wicked steel morningstar', { foeMaxHp: () => 100, acAt: () => null, pen: 30, scar: { str: 100, skill: 30 }, penMod, strFactor }, 14, Date.now())!;
  // two landed (one stopped: 0), so 29.5 hp over 2 blows, over his share then (STR 50: 0.8)
  assert.ok(Math.abs(w.own - (29.5 / 2) / (strFactor(50) / 100)) < 1e-6, String(w.own));
  assert.ok(Math.abs(w.now! - w.own) < 1e-6); // (today: STR 100, full skill)
});

test('combat log: a foe\'s maximum hit points from what Scar\'s blows did, and its armour class from how often it stopped them', async () => {
  const { attackPen, meanBlow, conForHp, maxHp, acFromStops } = await import('../src/renderer/mechanics');
  assert.equal(acFromStops(1, 10), 20);
  assert.equal(conForHp(maxHp(30)), 30);
  const { unarmedAttack } = await import('../src/renderer/mechanics');
  assert.deepEqual(unarmedAttack('right fist', 14, 40), { pen: 13, skill: 20 });
  assert.deepEqual(unarmedAttack('left foot', 14, 40), { pen: 13, skill: 14 });
  assert.equal(unarmedAttack('left elbow', 14, 40), null);
  const c = new CombatLog(null, () => {}, () => new Date().toISOString());
  const sctx = { ...ctx, fight: () => ({ str: 50, skill: () => 30 }) };
  let t = 20_000_000;
  // eight blows that got through, "beat" (14.5%) each; two its vest stopped
  for (let i = 0; i < 8; i++) c.line('You beat the orcish runt\'s body with your wicked steel morningstar.', sctx, (t += 2000));
  for (let i = 0; i < 2; i++) c.line('You swing at the orcish runt\'s body with your wicked steel morningstar, but his crude leather vest protects him.', sctx, (t += 2000));
  c.flush();
  assert.deepEqual(c.foeAcAt('orcish runt'), { body: { ac: 40, blows: 10 } });
  const k = { pen: (g: string) => (g === 'wicked steel morningstar' ? { pen: 30, sd: 6 } : null), acAt: () => 40, attackPen, meanBlow, scar: null };
  const h = c.foeHp('orcish runt', k)!;
  // a blow: about half the attack's pen, less the vest's cut; that is 14.5% of its maximum
  assert.ok(Math.abs(h.hp - 100 * meanBlow(attackPen(30, 30, 50), 40) / 14.5) < 1e-6, String(h.hp));
  assert.equal(h.blows, 8);
  // the weapon being judged doesn't measure its own yardstick
  assert.equal(c.foeHp('orcish runt', { ...k, except: 'wicked steel morningstar' }), null);
});

test('combat log: a worn weapon\'s blows are judged at the penetration it had then (std/weapon.c query_modified_pen)', async () => {
  const { attackPen, meanBlow, penLoss, breakChance, weaponWear } = await import('../src/renderer/mechanics');
  assert.deepEqual(weaponWear('It looks like it is very scarred by battle.'), { dull: 4.5, corr: 0 });
  assert.deepEqual(weaponWear('You can spot some rust on it!\nIt looks like it is in a fine condition.'), { dull: 1, corr: 2 });
  assert.equal(weaponWear('A sword.'), null);
  assert.ok(Math.abs(penLoss(4.5, 0, ['impale', 'slash']) - 4.5 * 5 / 6) < 1e-9, 'impale loses 2/3, slash all: the average');
  assert.equal(penLoss(3, 0, ['bludgeon']), 1);
  assert.ok(Math.abs(breakChance(4.5, 0) - 3 / 30) < 1e-9, 'the next dulling, to 6: (6 - 3) > random(30)');
  assert.equal(breakChance(1, 0), 0);
  const c = new CombatLog(null, () => {}, () => new Date().toISOString());
  const sctx = { ...ctx, fight: () => ({ str: 50, skill: () => 30 }) };
  let t = 20_000_000;
  for (let i = 0; i < 8; i++) c.line('You beat the orcish runt\'s body with your wicked steel morningstar.', sctx, (t += 2000));
  c.flush();
  const k = { pen: (g: string) => (g === 'wicked steel morningstar' ? { pen: 30, sd: 6 } : null), acAt: () => 0, attackPen, meanBlow, scar: null };
  const sharp = c.foeHp('orcish runt', k)!;
  const dull = c.foeHp('orcish runt', { ...k, wear: () => 5 })!;
  assert.ok(Math.abs(dull.hp - 100 * meanBlow(attackPen(25, 30, 50)) / 14.5) < 1e-6, 'judged at pen 25');
  assert.ok(dull.hp < sharp.hp, 'a dull blade\'s blows did less: the same shares mean fewer hit points');
});

test('combat log: a weapon\'s own blows are learnt by name, each with its own damage', () => {
  const lines: [string, string][] = [
    ['You jab the left arm of the dark guard with your basket-hilt falchion.', 'jab'],
    ["You pierce the dark guard's stomach with your basket-hilt falchion.", 'pierce'],
    ['You pierce the dark guard with your basket-hilt falchion.', 'pierce'],
    ['You slice open the left thigh of the dark guard with your basket-hilt falchion.', 'slice open'],
    ['You stab your basket-hilt falchion into the left arm of the dark guard.', 'stab into'],
    ['You drive your basket-hilt falchion into the body of the dark guard, opening a large wound.', 'drive into, opening a large wound'],
    ['You bury your basket-hilt falchion into the stomach of the dark guard.', 'bury into'],
    ['You almost sever the left thigh of the dark guard with your basket-hilt falchion.', 'almost sever'],
  ];
  for (const [l, want] of lines) assert.equal(hitPhrase(l, 'dark guard', 'basket-hilt falchion'), want, l);
  const c = new CombatLog(null);
  const seen: string[] = [];
  c.onNewHit = (_g, p) => seen.push(p);
  const ctx = { foeKey: (d: string) => d, armourAt: () => [], wielded: () => ['basket-hilt falchion'] };
  let t = 1_000_000;
  c.line('You attack the dark guard.', ctx, t);
  // (the jab isn't read as a standard "jab" on a foe called "the left arm of the dark")
  assert.equal(c.line(lines[0][0], ctx, t += 1000), true);
  c.line('The dark guard is feeling very well.', ctx, t += 1000);
  // small blows twice, then a big one: their damage comes apart
  for (let i = 0; i < 4; i++) {
    c.line(lines[0][0], ctx, t += 1000);
    c.line('The dark guard is ' + ['feeling well', 'slightly hurt', 'somewhat hurt', 'aching'][i] + '.', ctx, t += 1000);
  }
  c.line(lines[7][0], ctx, t += 1000);
  c.line('The dark guard is in a very bad shape.', ctx, t += 1000);
  assert.deepEqual(seen, ['jab', 'almost sever']);
  const b = c.ownBlows('basket-hilt falchion');
  const jab = b.find(x => x.phrase === 'jab')!, sever = b.find(x => x.phrase === 'almost sever')!;
  assert.ok(jab.dmg !== null && sever.dmg !== null && sever.dmg > jab.dmg * 2, JSON.stringify(b));
});

test('his own armour class, measured: blows landing on him and how many his armour stopped, by where and what he wore', () => {
  const c = new CombatLog(null, () => {}, () => new Date().toISOString());
  const t = Date.now();
  for (let i = 0; i < 30; i++) c.line('The big orc swings at your body with its scimitar, but your crude leather vest protects you.', ctx, t + i);
  for (let i = 0; i < 70; i++) c.line('The big orc lightly bruises your body with its scimitar.', ctx, t + 100 + i);
  const m = c.myAcAt('body', ['crude leather vest'])!;
  assert.equal(m.blows, 100);
  assert.equal(m.stops, 30);
  assert.equal(Math.round(m.ac), 60, 'ac = 200 × 30 / 100');
  assert.ok(m.margin > 5 && m.margin < 12);
  assert.equal(c.myAcAt('body', ['heavy steel chainmail']), null, 'other armour there: measured afresh');
  c.line('The big orc lightly bruises your head with its scimitar.', ctx, t + 300);
  assert.deepEqual(c.myAcAt('head', []), { ac: 0, blows: 1, stops: 0, margin: 100 });
});

test('combatlog: what a foe\'s special move did to Scar, from the line after it', () => {
  const L = new CombatLog(null);
  const ctx = { foeKey: (d: string) => d, armourAt: () => [] };
  let t = 1_000_000;
  L.line('You cut the testy squat orc\'s body with your basket-hilt falchion.', ctx, t);
  for (const w of ['lightly', 'lightly', 'barely']) {
    L.line('> The testy squat orc slashes you with its claws!', ctx, t += 1000);
    L.line(`You are ${w} hurt.`, ctx, t += 200);
  }
  L.line('You are not fighting anyone.', ctx, t += 200);
  assert.deepEqual(L.specialHurtOf('testy squat orc', 'The {foe} slashes you with its claws!'), [['lightly hurt', 2], ['barely hurt', 1]]);
  assert.equal(L.specialHurtText('testy squat orc', 'The {foe} slashes you with its claws!'), 'usually lightly hurt (barely hurt to lightly hurt)');
});

test('combatlog: a special move\'s word learnt as a share of Scar\'s health, from his health readings', () => {
  const L = new CombatLog(null);
  const c = { foeKey: (d: string) => d, armourAt: () => [] };
  const H = ['at death\'s door', 'barely alive', 'terribly hurt', 'in a very bad shape', 'in agony', 'in a bad shape', 'very hurt', 'suffering', 'hurt', 'aching', 'somewhat hurt', 'slightly hurt', 'sore', 'feeling well', 'feeling very well'];
  // the truth: a claw that says "lightly hurt" takes 5% of his maximum; he starts at full and drops a step (6.67%) at a time
  let t = 1_000_000, hp = 100, step = H.length - 1;
  L.line('You cut the testy squat orc\'s body with your basket-hilt falchion.', c, t);
  L.myHealth(H[step], t);
  for (let i = 0; i < 60; i++) {
    t += 3000;
    L.line('You cut the testy squat orc\'s body with your basket-hilt falchion.', c, t - 500); // (he fights on)
    L.line('The testy squat orc slashes you with its claws!', c, t);
    hp -= 5;
    const s = Math.min(H.length - 1, Math.floor(hp / (100 / H.length)));
    if (s < step) { step = s; L.myHealth(H[s], t + 100); } // (the word comes before the line that caused it)
    L.line('You are lightly hurt.', c, t + 200);
    if (hp < 15) { hp = 100; step = H.length - 1; L.myHealth(H[step], t += 1000); }
  }
  const d = L.specialDamage('testy squat orc', 'The {foe} slashes you with its claws!', 'lightly hurt');
  assert.ok(d && Math.abs(d.pct - 5) < 1, `learnt ${d?.pct}`);
  assert.match(L.specialHurtText('testy squat orc', 'The {foe} slashes you with its claws!', 300)!, /usually lightly hurt, [45]\.\d% ±\d\.\d of his health ≈ 1[3-5] hp/);
});

test('combatlog: every record carries what Scar was when the fight began; old stores are not read', () => {
  const now = { str: 44, dex: 38, defence: 22, parry: 15, load: 0.6, fatigue: 0.2, dark: false, intox: 0, recovering: true, skill: (w: string) => (w === 'basket-hilt falchion' ? 31 : undefined) };
  const c = { foeKey: (d: string) => d, armourAt: (loc: string) => (loc === 'body' ? ['crude leather vest'] : []), fight: () => now };
  const L = new CombatLog(null);
  L.line('You cut the testy squat orc\'s body with your basket-hilt falchion.', c, 1000);
  L.line('The testy squat orc cuts your body with his scimitar.', c, 2000);
  L.flush();
  const out = L.data.fights.find(r => r.dir === 'out')!, inn = L.data.fights.find(r => r.dir === 'in')!, foe = L.data.fights.find(r => r.dir === 'foe')!;
  assert.deepEqual(out.ctx, { str: 44, dex: 38, defence: 22, parry: 15, load: 0.6, fatigue: 0.2, dark: false, intox: 0, recovering: true, skill: 31 });
  assert.equal(inn.ctx?.load, 0.6); assert.equal(inn.ctx?.skill, undefined, 'his weapon skill is only on his own swings');
  assert.equal(foe.ctx?.defence, 22);
  assert.equal(L.data.version, 2);
  // a store from before the context was kept: not read (the Codex is rebuilt from the session logs instead)
  const old = new CombatLog({ version: 1, fights: [{ at: '2026-12-14T00:00:00Z', gear: 'x', foe: 'y', dir: 'out', swings: 1, hits: 1, absorbed: 0, dmg: 4, str: 40, skill: 30 }] });
  assert.equal(old.data.fights.length, 0);
  // and one of this version is
  assert.equal(new CombatLog(JSON.parse(JSON.stringify(L.data))).data.fights.length, L.data.fights.length);
});

test('combatlog: a round with no fatigue left costs 1% of his health, counted as known damage', () => {
  const L = new CombatLog(null);
  const c = { foeKey: (d: string) => d, armourAt: () => [] };
  const H = ['somewhat hurt', 'slightly hurt', 'sore', 'feeling well', 'feeling very well'];
  // every round: a claw ("lightly hurt", truly 4%) and an exhausted round (1%): 5% a round between readings
  let t = 1_000_000, hp = 100, step = 14;
  L.line('You cut the testy squat orc\'s body with your basket-hilt falchion.', c, t);
  L.myHealth('feeling very well', t);
  const LADDER = ['at death\'s door', 'barely alive', 'terribly hurt', 'in a very bad shape', 'in agony', 'in a bad shape', 'very hurt', 'suffering', 'hurt', 'aching', ...H];
  for (let i = 0; i < 60; i++) {
    t += 3000;
    L.line('You cut the testy squat orc\'s body with your basket-hilt falchion.', c, t - 500);
    L.line('You are so tired that every move drains your health.', c, t - 300);
    L.line('The testy squat orc slashes you with its claws!', c, t);
    hp -= 5;
    const s = Math.min(14, Math.floor(hp / (100 / 15)));
    if (s < step) { step = s; L.myHealth(LADDER[s], t + 100); }
    L.line('You are lightly hurt.', c, t + 200);
    if (hp < 15) { hp = 100; step = 14; L.myHealth(LADDER[14], t += 1000); }
  }
  const d = L.specialDamage('testy squat orc', 'The {foe} slashes you with its claws!', 'lightly hurt')!;
  assert.ok(Math.abs(d.pct - 4) < 1, `the claw alone, not the exhaustion with it: ${d.pct}`);
  assert.equal(L.exhaustedRounds, 60);
});

test('fight history is kept for good: old fights roll together by day, nothing an estimate reads is lost', async () => {
  const { CombatLog, ROLL_DAYS } = await import('../src/renderer/combatlog');
  const now = Date.UTC(2027, 5, 1);
  const iso = (daysAgo: number, min = 0) => new Date(now - daysAgo * 86400000 + min * 60000).toISOString();
  const f = (at: string, extra: object = {}) => ({ at, gear: 'falchion', foe: 'npc1', dir: 'out' as const, swings: 10, hits: 6, absorbed: 1, dmg: 30, secs: 40, misses: true, ctx: { str: 40, dex: 40, skill: 30, load: 0.5 }, locs: { body: { n: 6, dmg: 30, stops: 1 } }, ...extra });
  const fights = [
    f(iso(90)), f(iso(90, 5), { custom: { 'almost sever': 2 } }), f(iso(90, 9)),   // one day, fought alike: one record
    f(iso(90, 12), { ctx: { str: 40, dex: 40, skill: 30, load: 1 } }),            // loaded down: kept apart
    f(iso(90, 15), { foe: 'npc2' }),                                              // another foe
    f(iso(89)),                                                                   // another day
    f(iso(3)), f(iso(3, 5)),                                                      // recent: untouched
  ];
  for (let i = 0; i < 5000; i++) fights.push(f(iso(ROLL_DAYS - 1, i % 600), { foe: `x${i}` })); // far more than the old cap of 3000
  const log = new CombatLog({ version: 2, fights }, () => {}, () => new Date(now).toISOString());
  assert.equal(log.rolled, 2);
  assert.equal(log.data.fights.length, 5006, 'nothing dropped');
  const a = log.data.fights[0];
  assert.deepEqual([a.n, a.swings, a.hits, a.absorbed, a.dmg, a.secs], [3, 30, 18, 3, 90, 120]);
  assert.deepEqual(a.locs, { body: { n: 18, dmg: 90, stops: 3 } });
  assert.deepEqual(a.custom, { 'almost sever': 2 });
  assert.equal(log.data.fights.filter(r => r.foe === 'npc1').reduce((s, r) => s + r.swings, 0), 70, 'every swing still counted');
  assert.equal(new CombatLog(JSON.parse(JSON.stringify(log.data)), () => {}, () => new Date(now).toISOString()).rolled, 0, 'rolled once');
});

test('a weapon\'s own words for a blow the armour stopped: an absorbed blow on the right foe, no damage', async () => {
  const { CombatLog } = await import('../src/renderer/combatlog');
  const log = new CombatLog(null);
  const ctx = { foeKey: (d: string) => d, armourAt: () => [], wielded: () => ['basket-hilt falchion'] };
  let t = Date.UTC(2026, 11, 18, 23, 12);
  for (const l of [
    'You slash at the orcish warrior\'s stomach with your basket-hilt falchion, but it bounces off his thick iron breastplate.',
    'You slash at the body of the orcish warrior with your basket-hilt falchion, but it glances off his thick iron breastplate.',
    'You stab at the orcish warrior with your basket-hilt falchion, but it is deflected by his thick iron breastplate.',
    'You swing at the orcish warrior\'s body with your basket-hilt falchion, but he dodges your attack.',
  ]) assert.equal(log.line(l, ctx as never, (t += 5000)), true, l);
  log.flush();
  const rs = log.data.fights.filter(r => r.dir === 'out');
  assert.deepEqual([...new Set(rs.map(r => r.foe))], ['orcish warrior']);
  assert.deepEqual([...new Set(rs.map(r => r.gear))], ['basket-hilt falchion']);
  const sum = (k: 'swings' | 'hits' | 'absorbed' | 'dmg') => rs.reduce((s, r) => s + r[k], 0);
  assert.deepEqual([sum('swings'), sum('hits'), sum('absorbed'), sum('dmg')], [4, 3, 3, 0]);
  assert.deepEqual(log.data.foeArmour?.['orcish warrior']?.body, { 'thick iron breastplate': 3 });
});

test('combatlog: speech, emotes, the room\'s "is fighting you", blocks, letting go and a blow his stoneskin softened are not special moves', () => {
  const wrong = [
    'A {foe} is fighting you.', 'A muscular ugly male orc and two {foe}s are fighting you.',
    'The {foe} says to you: I will kill you!', 'The {foe} mumbles: Me pulps you now!', 'The {foe} shoves you away from the door shouting: Not think so!',
    'The {foe} growls menacingly at you.', 'The {foe} looks at you suspiciously.',
    'The {foe} dodges into you as you try to flee!!', 'An {foe} steps in front of you as you head toward the stairs and smiles grotesquely.', 'The {foe} releases his grip on you.',
    'The attack from the {foe} strikes you, but the impact seems to be deadened so that it does not hurt you as much as it should have.',
  ];
  const right = ['The {foe} rushes at you!', 'The {foe} slashes you with its claws!', 'The {foe} grabs hold of your leg and hinders your movement.', 'The {foe} jumps at you with wide open fangs, but just scratches you.'];
  const c = new CombatLog({ version: 2, fights: [], hits: {}, specials: { orc: Object.fromEntries([...wrong, ...right].map(k => [k, 1])) }, specialHurt: { orc: { [wrong[0]]: { hurt: 1 } } }, mySamples: [{ c: { [`orc|${wrong[2]}|`]: 1, [`orc|${right[0]}|`]: 1 }, rest: 5 }] } as never);
  assert.deepEqual(Object.keys(c.data.specials!.orc).sort(), [...right].sort());
  assert.deepEqual(c.data.specialHurt!.orc, {});
  assert.deepEqual(Object.keys(c.data.mySamples![0].c), [`orc|${right[0]}|`]);
});

test('lastKind: his landed blows are mine, a foe\'s on him theirs, misses neither', () => {
  const log = new CombatLog({ fights: [] } as any);
  const ctx = { foeKey: (d: string) => d, armourAt: () => [], wielded: () => ['basket-hilt falchion'] } as any;
  log.line('You cut the orc\'s body with your basket-hilt falchion.', ctx);
  assert.equal(log.lastKind, 'mine');
  log.line('The orc rakes your left arm with its claws.', ctx);
  assert.equal(log.lastKind, 'theirs');
  log.line('The orc swings at your body with its club, but you dodge its attack.', ctx);
  assert.equal(log.lastKind, null);
});

test('combatlog: his special spell (cheiropoto) is his blow, learnt by element; not the foe\'s special move', () => {
  const c = new CombatLog(null);
  const kroug = 'inexperienced red-haired female kroug';
  let t = 1_000_000;
  const at = (l: string) => { t += 1500; return c.line(l, ctx as never, t); };
  at(`You stab the ${kroug}'s legs with your deadly steel broadsword.`);
  at(`The ${kroug} is feeling well.`);
  c.specialCast('cheiropoto', t);
  at('You close your eyes and focus on building up the burning energy within you.');
  assert.equal(at(`Energetic sparks fly from your fingers and turn into many brilliant streams of flame as they streak towards the ${kroug}.`), true);
  assert.equal(c.lastKind, 'mine');
  at(`The massive heat from the streams of flame start to boil the ${kroug}'s blood as the flames envelop her in their incinerating heat.`);
  assert.equal(c.lastKind, 'mine', 'what it did is his too');
  assert.equal(c.data.hits!['cheiropoto: fire'].n, 1);
  assert.equal(c.data.hits!['cheiropoto: fire'].gear, 'cheiropoto');
  assert.deepEqual(Object.keys(c.data.specials?.[kroug] ?? {}), [], 'not filed as the kroug\'s special move');
  at(`The ${kroug} is somewhat hurt.`);
  assert.equal(c.blowSamples('cheiropoto: fire'), 1, 'a health reading after it: a sample');
  // a second cast, earth; refused casts never count
  c.specialCast('cheiropoto', t);
  at('Solidly anchored with the element of earth, you draw upon its indomitable strength.');
  at(`You sweep your hands across your body in a flourish and cause the sand to rise up from the ground. With a quick flick, you send the shower of tiny particles towards the ${kroug}.`);
  assert.equal(c.data.hits!['cheiropoto: earth'].n, 1);
  c.specialCast(null, t);
  at(`You stab the ${kroug}'s body with your deadly steel broadsword.`);
  assert.equal(c.data.hits!['cheiropoto: earth'].n, 1);
});

test('combatlog: a spell whose blow names no foe (earth: "You stomp your feet…"); the foe\'s kick is never the spell', () => {
  const c = new CombatLog(null);
  const orc = 'watching small male orc';
  let t = 2_000_000;
  const at = (l: string) => { t += 1500; return c.line(l, ctx as never, t); };
  const landed: string[] = []; c.onSpellLanded = sp => landed.push(sp);
  at(`You stab the ${orc}'s body with your deadly steel broadsword.`);
  c.specialCast('cheiropoto', t);
  at('You close your eyes and focus on building up the impregnable energy within you.');
  at(`The ${orc} strikes at your right arm with his left foot, but you easily dodge his attack.`);
  at('You stomp your feet, sending surges of earthly elemental energy into the ground. The ground heaves and trembles, sending rumbling reverberations to all who are upon it.');
  at(`The ground beneath the ${orc} rumbles and he tries to catch his footing, but he cannot maintain his balance and falls upon some sharp rocks, hurting his legs.`);
  assert.equal(c.data.hits!['cheiropoto: earth']?.n, 1);
  assert.equal(c.data.hits!['cheiropoto: other'], undefined);
  assert.deepEqual(landed, ['cheiropoto'], 'the cast is over when its blow lands, not before (the stomp names no foe)');
  // water: its follow-up has "you" in it, and is still his
  c.specialCast('cheiropoto', t);
  at('You close your eyes and focus on building up the mercurial energy within you.');
  at(`The moisture in the air coalesces and freezes into small hail stones that you direct towards the ${orc}.`);
  at(`A storm of hail stones cover the ${orc}'s body entirely and you see large chunks of his skin break apart with a sickening crackle.`);
  assert.equal(c.lastKind, 'mine');
  assert.equal(c.data.hits!['cheiropoto: water']?.n, 1);
  assert.deepEqual(Object.keys(c.data.specials?.[orc] ?? {}), []);
});

test('combatlog: lines once read as his spell leave foes\' special moves on load', () => {
  const c = new CombatLog({ version: 2, fights: [], hits: {}, specials: { npc313: { 'A storm of hail stones cover the {foe}\'s body entirely.': 2, 'The {foe} bites you.': 1 } }, spellLines: ['A storm of hail stones cover the {foe}\'s body entirely.'] });
  assert.deepEqual(Object.keys(c.data.specials!.npc313), ['The {foe} bites you.']);
});

test('combatlog: the foe striking him mid-cast is never the spell; hydrokine is water by its opening line', () => {
  const c = new CombatLog(null);
  const orc = 'dangerous hairy orc';
  let t = 3_000_000;
  const at = (l: string) => { t += 1500; return c.line(l, ctx as never, t); };
  at(`You stab the ${orc}'s body with your deadly steel broadsword.`);
  c.specialCast('hydrokine', t);
  at('You summon your inner reserves of power and focus your mind on utilizing the element of water.');
  at(`The ${orc} slashes you with its claws!`);
  at(`White and blue energies swirl around your outstretched palm and form into brilliantly white sharp icicles. You push them towards the ${orc}.`);
  at(`The ${orc} turns his body to try and dodge the many ice shards hurtling towards him, but he is unable to keep them from skewering his left arm.`);
  assert.equal(c.data.hits!['hydrokine: water']?.n, 1);
  assert.match(c.data.hits!['hydrokine: water']!.example!, /icicles/);
  assert.equal(c.data.hits!['hydrokine: other'], undefined);
  // the other opening names no element, but its moisture is water's
  c.specialCast('hydrokine', t);
  at('You hold out your palm with the fingers pointed away from you and focus on gathering the power of the moisture in the air.');
  at(`Ice begins to form at your fingertips and gradually grows into large icicles. You direct them towards the ${orc}.`);
  assert.equal(c.data.hits!['hydrokine: water']?.n, 2);
});

test('combat log: what\'s worked out from the fights (armour where blows land, by foe) is kept till the next change, then redone', () => {
  const c = new CombatLog(null, () => {}, () => new Date().toISOString());
  const sctx = { ...ctx, fight: () => ({ str: 50, skill: () => 30 }) };
  let t = 20_000_000;
  for (let i = 0; i < 8; i++) c.line('You beat the orcish runt\'s body with your wicked steel morningstar.', sctx, (t += 2000));
  for (let i = 0; i < 2; i++) c.line('You swing at the orcish runt\'s body with your wicked steel morningstar, but his crude leather vest protects him.', sctx, (t += 2000));
  c.flush();
  const first = c.foeAcAt('orcish runt');
  assert.deepEqual(first, { body: { ac: 40, blows: 10 } });
  assert.equal(c.foeAcAt('orcish runt'), first, 'asked again with nothing new: the same answer, not worked out again');
  t += 600_000;
  for (let i = 0; i < 10; i++) c.line('You swing at the orcish runt\'s body with your wicked steel morningstar, but his crude leather vest protects him.', sctx, (t += 2000));
  c.flush();
  assert.deepEqual(c.foeAcAt('orcish runt'), { body: { ac: 100, blows: 20 } }, 'a new fight: redone');
  assert.equal(c.rekey('orcish runt', 'npc7'), 2);
  assert.deepEqual(c.foeAcAt('orcish runt'), {}, 'moved to its entry');
  assert.deepEqual(c.foeAcAt('npc7'), { body: { ac: 100, blows: 20 } });
});

test('combatlog: prismatic spray\'s blow is its beam, not the finger pointed first', () => {
  const c = new CombatLog(null), foe = 'slow sickly female aghar highbulp';
  let t = 1_000_000, landed = 0;
  c.onSpellLanded = () => { landed++; };
  const at = (l: string) => { t += 500; return c.line(l, ctx as never, t); };
  at(`You attack the ${foe}.`);
  c.specialCast('bakmadaingis', t);
  at("You close your eyes and begin reciting from memory powerful words of magic, 'Bakmada Ingis!'");
  at(`You point a crooked finger towards the ${foe}.`);
  assert.equal(landed, 0);
  at(`A beam of multicoloured light hits the ${foe} in the body, causing numbing pain.`);
  assert.equal(landed, 1);
  assert.equal(c.data.hits!['bakmadaingis: other'].example, 'A beam of multicoloured light hits the {foe} in the body, causing numbing pain.');
});
