import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TelnetParser, Negotiator, IAC, WILL, DO, SB, SE, GA, DONT, OPT, escapeIac } from '../src/main/telnet';

function collect() {
  const ev: { data: string; prompts: number; cmds: [number, number][]; subs: [number, string][] } = { data: '', prompts: 0, cmds: [], subs: [] };
  const p = new TelnetParser({
    data: b => { ev.data += b.toString('latin1'); }, prompt: () => { ev.prompts++; },
    command: (c, o) => ev.cmds.push([c, o]), sub: (o, b) => ev.subs.push([o, b.toString()]),
  });
  return { p, ev };
}

test('plain data passes through', () => {
  const { p, ev } = collect();
  p.feed(Buffer.from('hello\r\nworld'));
  assert.equal(ev.data, 'hello\r\nworld');
});

test('commands, GA and escaped IAC; split across chunks', () => {
  const { p, ev } = collect();
  const all = Buffer.from([...Buffer.from('ab'), IAC, WILL, OPT.GMCP, ...Buffer.from('c'), IAC, IAC, IAC, GA, ...Buffer.from('d')]);
  for (const b of all) p.feed(Buffer.from([b])); // byte by byte
  assert.equal(ev.data, 'abc\xffd');
  assert.deepEqual(ev.cmds, [[WILL, OPT.GMCP]]);
  assert.equal(ev.prompts, 1);
});

test('GMCP subnegotiation parsed', () => {
  const { p, ev } = collect();
  p.feed(Buffer.concat([Buffer.from('x'), Buffer.from([IAC, SB, OPT.GMCP]), Buffer.from('Char.Vitals {"hp":5}'), Buffer.from([IAC, SE]), Buffer.from('y')]));
  assert.equal(ev.data, 'xy');
  assert.deepEqual(ev.subs, [[OPT.GMCP, 'Char.Vitals {"hp":5}']]);
});

test('negotiator accepts GMCP and sends hello; refuses MCCP', () => {
  const out: Buffer[] = [];
  const gm: [string, unknown][] = [];
  let enabled = false;
  const n = new Negotiator({ write: b => out.push(b), echo: () => {}, gmcp: (p, d) => gm.push([p, d]), gmcpEnabled: () => { enabled = true; } },
    { name: 'T', version: '1', gmcpSupports: ['Char 1'] });
  n.onCommand(WILL, OPT.GMCP);
  assert.ok(enabled);
  assert.deepEqual([...out[0]], [IAC, DO, OPT.GMCP]);
  assert.ok(out[1].toString().includes('Core.Hello'));
  out.length = 0;
  n.onCommand(WILL, OPT.MCCP2);
  assert.deepEqual([...out[0]], [IAC, DONT, OPT.MCCP2]);
  n.onSub(OPT.GMCP, Buffer.from('Room.Info {"num":3,"name":"X"}'));
  assert.deepEqual(gm[0], ['Room.Info', { num: 3, name: 'X' }]);
});

test('escapeIac doubles 255', () => {
  assert.deepEqual([...escapeIac(Buffer.from([1, 255, 2]))], [1, 255, 255, 2]);
});
