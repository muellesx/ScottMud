/**
 * The spells on the skill bar: put on it across the top row, then his to move (spellSlots), and what one says when the mouse is over it
 * (spellTip): what it does, how it's cast, and what it has been seen to do. Guild code, not in the mudlib: what a spell
 * does is read from its scroll ("help sohm <spell>"), the "spells" list and the game's own lines as it was cast.
 */
import { parseSpellHelp, type Spell } from './spells';

/** A spell's scroll, read for the bar. */
export interface Scroll { element?: string; components: string[]; type?: string; target?: string; castS?: number; coolS?: number; text?: string }

/** A scroll's lines without its drawn border ("||||  Cast time:   4 seconds   :   |"). */
const bare = (scroll: string) => scroll.split('\n').map(l => l.replace(/^\s*\|+\s?/, '').replace(/\s*:[\s|]*$/, '').replace(/[\s|]+$/, '').trim());

export function readScroll(scroll: string | undefined): Scroll | null {
  if (!scroll) return null;
  const info = parseSpellHelp(scroll), lines = bare(scroll);
  if (!info) return null;
  const field = (k: string) => lines.map(l => new RegExp(`^${k}:\\s+(.+)$`, 'i').exec(l)?.[1].trim()).find(Boolean);
  const secs = (v?: string) => { const m = /(\d+)\s*(second|minute)/i.exec(v ?? ''); return m ? Number(m[1]) * (m[2].toLowerCase() === 'minute' ? 60 : 1) : undefined; };
  const comps = field('Components');
  const from = lines.findIndex(l => /^Description:/i.test(l));
  // (the first paragraph of its description)
  const body = from < 0 ? [] : lines.slice(from + 1);
  const first = body.findIndex(Boolean), end = body.findIndex((l, i) => i > first && (!l || /^_/.test(l)));
  const text = first < 0 ? undefined : body.slice(first, end < 0 ? undefined : end).join(' ').replace(/-\s+(?=[a-z])/g, '-').trim();
  return { element: field('Primary Element'), type: field('Spell Type'), target: field('Target'), castS: secs(field('Cast time')), coolS: secs(field('Cooldown')),
    components: !comps || /^none\b/i.test(comps) ? [] : comps.split(/,\s*|\s+and\s+/).map(c => c.replace(/\s*\(.*?\)\s*/g, '').trim().toLowerCase()).filter(Boolean), text };
}

/** What a spell has been seen to do: how often it was cast, and what the game said to him as it took effect. */
export interface Seen { casts: number; lines: Record<string, number> }

/** A line of the game's that tells what a spell just did to him, as it's kept (null: it's no such line). */
export function spellEffectOf(line: string): string | null {
  const l = line.replace(/^(?:>\s*)+/, '').trim();
  if (!/^Your? /.test(l) || l.length > 200) return null;
  // (the cast itself, a refusal, "ready again", and anything he did meanwhile)
  if (/^You (?:close your eyes|calm yourself|are too busy|do(?:n't| not)|need|can(?:not|'t)|have to|get|drop|put|give|say|eat|drink|see|attack|swing|follow)\b|ready again|^You are (?:hungry|thirsty|not)\b/i.test(l)) return null;
  return l;
}

/** The spell copied into his book ("… describe a divination spell that allows you to … you swiftly copy the spell 'Suaco Visp' in to your spellbook."). */
export function copiedLine(line: string): { name: string; what?: string } | null {
  const m = /copy the spell '([^']+)' in ?to your spellbook/i.exec(line);
  if (!m) return null;
  return { name: m[1].toLowerCase().replace(/[^a-z]/g, ''), what: /describe an? (.*?spell that .+?)\. Once comprehended/i.exec(line)?.[1] };
}

/** A blow of the spell, as measured in fights (combatlog.ts): how often it landed, and what it takes off a foe (%), once known. */
export interface Blow { element: string; n: number; dmg: number | null }

/** What the mouse over a spell says: short, what it does first, then how it's cast, then what it's been seen to do. */
export function spellTip(o: { desc: string; what?: string; scroll: Scroll | null; spell?: Spell; blows: Blow[]; seen?: Seen; cooldownMs?: number | null }): string {
  // ("Prismatic spray - a damaging beam of multicoloured light", from the "spells" list; else its name in the book and
  // what its runes or its scroll said)
  const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1);
  const line = /\s-\s/.test(o.spell?.desc ?? '') ? o.spell!.desc : o.what && /\s-\s/.test(o.what) ? o.what : '';
  const does = line ? line.replace(/\s+-\s+/, ': ') : [o.desc || o.spell?.desc, o.what ?? o.scroll?.text].filter(Boolean).join(': ');
  const target = o.scroll?.target ?? o.spell?.target;
  const at = !target ? '' : /^self$/i.test(target) ? 'On himself' : /^enemy$/i.test(target) ? 'At an enemy' : `At: ${target.toLowerCase()}`;
  const comps = o.spell?.components.length ? o.spell.components : o.scroll?.components ?? [];
  const cool = o.cooldownMs ? Math.round(o.cooldownMs / 1000) : o.scroll?.coolS;
  const how = [at, o.scroll?.castS ? `${o.scroll.castS} s to cast` : '', cool ? `ready again after ${cool} s` : '', comps.length ? `takes ${comps.join(' and ')}` : ''].filter(Boolean).join(' · ');
  const seen: string[] = [];
  for (const b of o.blows) seen.push(`${b.element === 'other' ? 'takes' : `${b.element}: takes`} ${b.dmg === null ? 'an amount not measured yet' : `about ${b.dmg < 1 ? 'under 1' : Math.round(b.dmg)}% of a foe's health`} (landed ${b.n} time${b.n === 1 ? '' : 's'})`);
  const said = Object.entries(o.seen?.lines ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 2);
  for (const [l] of said) seen.push(`"${l}"`);
  if (!seen.length && o.seen?.casts) seen.push(`cast ${o.seen.casts} time${o.seen.casts === 1 ? '' : 's'}, no effect noted`);
  return [cap(does).replace(/\.?$/, '.'), how, seen.length ? `Seen: ${seen.join('\n')}` : 'Seen: nothing yet.'].filter(Boolean).join('\n');
}

/**
 * The bar with its top row his spells: those on the bar already in the order he has them, then the rest. What else was
 * in the top row goes to the bottom row, the free slot nearest under where it was; a spell or stance he no longer has
 * goes off the bar. With no spells known nothing moves.
 */
export function spellRow(slots: (string | null)[], cols: number, spells: string[], known: (id: string) => boolean): (string | null)[] {
  if (!spells.length) return slots;
  const his = new Set(spells);
  const order = [...new Set([...slots.filter((x): x is string => !!x && his.has(x)), ...spells])];
  const out: (string | null)[] = slots.map((x, i) => (i < cols || !x || his.has(x) || (/^(?:spell|stance|song):/.test(x) && !known(x)) ? null : x));
  order.slice(0, cols).forEach((id, i) => { out[i] = id; });
  const free = (c: number) => out.map((x, i) => i).filter(i => i >= cols && out[i] === null).sort((a, b) => Math.abs((a % cols) - c) - Math.abs((b % cols) - c))[0] ?? out.indexOf(null);
  slots.slice(0, cols).forEach((x, i) => {
    if (!x || his.has(x) || (/^(?:spell|stance|song):/.test(x) && !known(x))) return;
    const j = free(i);
    if (j >= 0) out[j] = x; // (no room anywhere: off the bar, put back from a slot's menu)
  });
  for (const id of order.slice(cols)) { const j = free(0); if (j >= 0) out[j] = id; }
  return out;
}

/**
 * The bar with his spells on it, wherever he wants them: each is put on once (the first time, all across the top row,
 * spellRow; a new one after that in the first free slot there, or below), and from then on it's his to move anywhere or
 * take off. One he no longer has goes off the bar, and would be put on again if he got it back.
 * placed: the spells put on before (null: never done). Returns that list as it is now with the slots.
 */
export function spellSlots(slots: (string | null)[], cols: number, spells: string[], known: (id: string) => boolean, placed: string[] | null): { slots: (string | null)[]; placed: string[] | null } {
  if (!spells.length) return { slots, placed };
  if (!placed) { const row = spellRow(slots, cols, spells, known); return { slots: row, placed: spells.filter(s => row.includes(s)) }; }
  const his = new Set(spells);
  const out = slots.map(x => (x && /^(?:spell|stance|song):/.test(x) && !his.has(x) && !known(x) ? null : x));
  const now = placed.filter(s => his.has(s));
  for (const s of spells) {
    if (now.includes(s)) continue;
    if (!out.includes(s)) { const i = out.indexOf(null); if (i < 0) continue; out[i] = s; } // (no room: put on when there is)
    now.push(s);
  }
  return { slots: out, placed: now };
}
