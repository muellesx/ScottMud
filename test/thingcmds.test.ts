import { test } from 'node:test';
import assert from 'node:assert/strict';
import { thingCommands, type ThingDeps } from '../src/renderer/thingcmds';
import { gotten, itemNouns, pluralName, sameThing, splitOrdinal } from '../src/renderer/naming';
import { isPlural, singular } from '../src/renderer/plural';

/**
 * A stand-in for the game that counts as the mudlib does (sys/global/cmdparse.c): everything answering to the noun,
 * grouped by short description in the container's order, an ordinal through piles one by one and taking one, a plural
 * taking all, a singular one; true names known only for herbs he can identify; adjectives refused.
 */
interface Thing { short: string; nouns: string[]; n: number; trueName?: string; long: string }
function game(hand: Thing[], jar: Thing[], known: { jarNames?: Record<string, string>; texts?: boolean } = {}) {
  const sent: string[] = [], sold: string[] = [];
  const say = (t: Thing, n: number) => (n === 1 ? `a ${t.short}` : `${n} ${pluralName(t.short)}`);
  const find = (from: Thing[], words: string): [Thing, number][] => {
    const o = splitOrdinal(words), w = o ? o.rest : words;
    if (o) { let n = o.n; for (const t of from) { if (!t.nouns.includes(w) && t.trueName !== w) continue; if (n <= t.n) return [[t, 1]]; n -= t.n; } return []; }
    const last = w.split(' ').pop()!, many = isPlural(last), one = many ? [...w.split(' ').slice(0, -1), singular(last)].join(' ') : w;
    const fit = from.filter(t => t.nouns.includes(one) || t.trueName === one);
    return many ? fit.map(t => [t, t.n]) : fit.slice(0, 1).map(t => [t, 1]);
  };
  const move = (a: Thing[], b: Thing[] | null, t: Thing, n: number) => { t.n -= n; if (!t.n) a.splice(a.indexOf(t), 1); if (!b) return; const same = b.find(x => x.short === t.short && x.trueName === t.trueName); if (same) same.n += n; else b.unshift({ ...t, n }); };
  const step = async (cmd: string): Promise<string> => {
    sent.push(cmd);
    let m: RegExpExecArray | null;
    if ((m = /^get (.+) from jar$/.exec(cmd))) { const f = find(jar, m[1]); if (!f.length) return 'Get what?'; const r = `You get ${f.map(([t, n]) => say(t, n)).join(' and ')} from your blue glass herb jar.`; for (const [t, n] of f) move(jar, hand, t, n); return r; }
    if (/^put herbs in jar$/.test(cmd)) { const h = hand.filter(t => t.nouns.includes('herb')); for (const t of h) move(hand, jar, t, t.n); return 'You put herbs in your jar.'; }
    if ((m = /^exa (.+) in jar$/.exec(cmd))) return find(jar, m[1])[0]?.[0].long ?? `You find no ${m[1]}.`;
    if ((m = /^appraise (.+)$/.exec(cmd))) { const f = find(hand, m[1])[0]; return f ? `You study the ${f[0].short} carefully.\n${f[0].long}` : 'Appraise what?'; }
    if ((m = /^(sell|drop|wear) (.+)$/.exec(cmd))) { const f = find(hand, m[2]); if (!f.length) return m[1] === 'sell' ? `Can't find ${m[2]}.` : 'Drop what?'; const r = f.map(([t, n]) => { sold.push(`${n} ${t.trueName ?? t.short}`); return `You ${m![1] === 'sell' ? 'sold' : m![1]} ${say(t, n)}.`; }).join('\n'); for (const [t, n] of f) move(hand, null, t, n); return r; }
    return 'What?';
  };
  const NUM = /^(\d+|an?) /;
  const deps: ThingDeps = {
    carried: () => hand.map(t => ({ name: t.short, count: t.n })), inBox: () => [], onGround: () => [], wares: () => [],
    oneOf: w => { const x = w.replace(NUM, ''); return /^\d/.test(w) ? [...x.split(' ').slice(0, -1), singular(x.split(' ').pop()!)].join(' ') : x; },
    count: w => { const m = /^(\d+) /.exec(w); return m ? +m[1] : 1; },
    nouns: n => itemNouns(n), words: () => undefined, learn: () => {},
    unknown: r => /^(?:\w+ what\?|What\?|You find no .+\.)$/.test(r.trim()), listed: () => null, quiet: step, tell: () => {},
    jarWord: () => 'jar', jar: () => jar.map(t => ({ name: label(t), count: t.n })),
    herbKey: n => n.replace(/^\[[^\]]*\]\s*/, ''), herbTrue: n => /^\[([^\]]*)\]/.exec(n)?.[1],
    herbText: n => (known.texts ? all.find(t => label(t) === n)?.long : undefined),
    putHerbs: s => s('put herbs in jar'),
  };
  const label = (t: Thing) => (t.trueName ? `[${t.trueName}] ${t.short}` : t.short);
  const all = [...hand, ...jar].map(t => ({ ...t }));
  return { step, sent, sold, hand, jar, ...thingCommands(deps) };
}
const herb = (short: string, noun: string, n: number, long: string, trueName?: string): Thing => ({ short, nouns: [noun, 'herb', ...(trueName ? [trueName.split(' ').pop()!] : [])], n, long, trueName });
const total = (ts: Thing[], short: string) => ts.filter(t => t.short === short).reduce((s, t) => s + t.n, 0);

test('herbs: with their true names known, the blackberries alone come out and are sold', async () => {
  const g = game([], [herb('little black berry', 'berry', 11, 'Hairy.', 'black raspberry'), herb('little dark berry', 'berry', 8, 'Smooth.', 'blackberry')]);
  const t = await g.takeHerbs(g.step, '[blackberry] little dark berry', 8);
  assert.ok(t.ok);
  await g.herbCmd(g.step, w => `sell ${w}`, '[blackberry] little dark berry', 8);
  assert.deepEqual(g.sent, ['get blackberries from jar', 'sell blackberries']);
  assert.deepEqual(g.sold, ['8 blackberry']);
});

for (const texts of [true, false]) test(`herbs: names not known (${texts ? 'their looks on file' : 'nothing on file'}): by ordinal, and nothing else is sold`, async () => {
  const g = game([], [herb('little black berry', 'berry', 11, 'A hairy berry made of many beads.'), herb('little dark berry', 'berry', 3, 'A smooth dark berry.')], { texts });
  const t = await g.takeHerbs(g.step, 'little dark berry', 3);
  assert.ok(t.ok, t.reply); assert.equal(t.n, 3);
  assert.ok(!g.sent.some(c => /black|dark|little/.test(c)), g.sent.join('; '));
  await g.herbCmd(g.step, w => `sell ${w}`, 'little dark berry', 3);
  assert.deepEqual(g.sold, ['3 little dark berry']);
  assert.equal(total(g.jar, 'little black berry'), 11, 'the others are all back in the jar');
});

test('herbs: another berry already in his hands is never the one sold', async () => {
  const g = game([herb('little red berry', 'berry', 2, 'Red.')], [herb('little dark berry', 'berry', 3, 'Dark.')]);
  await g.takeHerbs(g.step, 'little dark berry', 3);
  const r = await g.herbCmd(g.step, w => `sell ${w}`, 'little dark berry', 3);
  assert.equal(total(g.hand, 'little red berry'), 2, r);
  assert.equal(g.sold.length, 3);
  assert.ok(g.sold.every(s => s === '1 little dark berry'));
});

test('things: the noun alone, an ordinal when two answer to it, and nothing sent when it can\'t be told', async () => {
  const vest = (short: string): Thing => ({ short, nouns: ['vest'], n: 1, long: '' });
  const g = game([vest('peculiar crude leather vest'), vest('crude leather vest'), { short: 'polished shortsword', nouns: ['shortsword'], n: 1, long: '' }], []);
  await g.itemCmd(g.step, w => `drop ${w}`, 'polished shortsword');
  assert.deepEqual(g.sent.splice(0), ['drop shortsword']);
  await g.itemCmd(g.step, w => `sell ${w}`, 'crude leather vest');
  assert.deepEqual(g.sent.splice(0), ['appraise first vest', 'appraise second vest', 'sell second vest']);
  assert.ok(sameThing(g.hand[0].short, 'peculiar crude leather vest'));
  const r = await g.itemCmd(g.step, w => `sell ${w}`, 'torn silk vest');
  assert.ok(!g.sent.some(c => c.startsWith('sell')) && /can't tell/.test(r));
  assert.equal(gotten(r), null);
});
