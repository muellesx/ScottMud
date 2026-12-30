/**
 * Commands about his things, each named by the player's rule (naming.ts): a known noun, an ordinal when several things
 * answer to it, never an adjective. All of ScottMud's commands about a thing go through here: itemCmd for one,
 * itemCmdAll for several of it, withHeld where a command is sent and not waited on, takeHerbs and herbCmd for herbs.
 * Which ordinal a thing is, is asked of the game first; when that can't be told, nothing is sent.
 */
import { askWhich, gotten, itemNouns, mayAnswer, nth, ORDINALS, pluralName, sameThing, splitOrdinal, studied } from './naming';
import { singular } from './plural';

export type Step = (cmd: string) => Promise<string>;
interface Pile { name: string; count: number }
/** Where the thing is, when it isn't in his hands: a container of his, or the floor. */
export type Where = { box?: string; ground?: boolean };
export interface ThingDeps {
  /** What he has in hand, worn and wielded too (no coins). */
  carried(): Pile[];
  inBox(box: string): Pile[];
  onGround(): Pile[];
  wares(): { name: string }[];
  /** One of a thing, from the game's words for some of it ("seven vests" -> "vest"); how many the words say. */
  oneOf(words: string): string;
  count(words: string): number;
  /** The nouns a thing may answer to, the likeliest first; the words the game took for it before. */
  nouns(name: string): string[];
  words(name: string): string[] | undefined;
  learn(name: string, failed: string[], worked: string): void;
  /** Whether a reply says the game didn't know the thing meant. */
  unknown(reply: string): boolean;
  /** The one ware a shop's "list second vest" shows (null: none, or more than one). */
  listed(reply: string): string | null;
  quiet: Step;
  tell(text: string): void;
  /** The herb container: its word, what's in it, and how herbs go back into it. */
  jarWord(): string;
  jar(): Pile[];
  herbKey(name: string): string;
  herbTrue(name: string): string | undefined;
  /** What an examine of this herb says, if it's known. */
  herbText(name: string): string | undefined;
  putHerbs(step: Step, one: () => Promise<string>): Promise<string>;
}

export function thingCommands(d: ThingDeps) {
  const oneOfItem = d.oneOf;
  /** The game didn't know the thing meant (a shop's sale says "Can't find …"). */
  const unknownThing = (r: string) => d.unknown(r) || /^\s*(?:>\s*)*Can't find\b/im.test(r);
  /** The nouns one of his things may answer to, the likeliest first. */
  const nounsOf = (name: string) => d.nouns(oneOfItem(name));
  /** The other things he has in hand (worn and wielded too) that might answer to a noun. */
  const othersHeld = (name: string, noun: string) => d.carried().filter(c => !sameThing(oneOfItem(c.name), oneOfItem(name)) && mayAnswer(c.name, noun, d.words(oneOfItem(c.name))));
  /** Its noun, when nothing else he has answers to it; else null (findHeld asks which ordinal it is). */
  function aloneWord(name: string): string | null { const w = nounsOf(name)[0]; return w && !othersHeld(name, w).length ? w : null; }
  /** The words for a thing he has in hand: its noun, or the ordinal the game says is it (with that answer); null: can't be told. */
  async function findHeld(step: Step, name: string, nouns = nounsOf(name)): Promise<{ word: string; reply?: string } | null> {
    for (const noun of nouns) {
      if (!othersHeld(name, noun).length) return { word: noun };
      const f = await askWhich(noun, w => step(`appraise ${w}`), studied, what => sameThing(what, oneOfItem(name)));
      if (f) return f;
    }
    return null;
  }
  const cantTell = (name: string) => `ScottMud can't tell which of his things is the ${oneOfItem(name)}, so nothing was sent.`;
  /** A command sent and not waited on, about a thing in hand: at once when its noun is enough, else once the game has said which it is. */
  function withHeld(name: string, send: (word: string, alone: boolean) => void) {
    const w = aloneWord(name);
    if (w) { send(w, true); return; }
    void findHeld(d.quiet, name).then(f => { if (f) send(f.word, !splitOrdinal(f.word)); else d.tell(cantTell(name)); });
  }
  /** Two of his things compared; '' when which is which can't be told. */
  async function compareHeld(step: Step, a: string, b: string): Promise<string> {
    const fa = await findHeld(step, a), fb = await findHeld(step, b);
    return fa && fb && fa.word !== fb.word ? step(`compare ${fa.word} with ${fb.word}`) : '';
  }
  /**
   * A command about one thing. In his hands: by the word findHeld gives. Taken out of a container or off the floor: by its
   * noun, or its place among those there that answer to it; what the game says came is checked, and another thing that
   * came goes back.
   */
  async function itemCmd(step: Step, make: (word: string) => string, name: string, where: Where = {}): Promise<string> {
    let r = '';
    const key = oneOfItem(name), failed: string[] = [];
    const learn = (w: string) => d.learn(key, failed, splitOrdinal(w)?.rest ?? w);
    if (where.box || where.ground) {
      const there = (where.box ? d.inBox(where.box) : d.onGround()).map(c => ({ name: c.name, n: c.count }));
      const back = async (got: string) => { await itemCmdAll(step, w => (where.box ? `put ${w} in ${where.box.split(' ').pop()}` : `drop ${w}`), oneOfItem(got), d.count(got)); };
      for (const noun of nounsOf(name)) {
        const answer = there.filter(t => sameThing(oneOfItem(t.name), key) || mayAnswer(t.name, noun, d.words(oneOfItem(t.name))));
        const others = answer.some(t => !sameThing(oneOfItem(t.name), key));
        const at = answer.findIndex(t => sameThing(oneOfItem(t.name), key));
        const guess = 1 + answer.slice(0, Math.max(0, at)).reduce((t, x) => t + x.n, 0), total = answer.reduce((t, x) => t + x.n, 0);
        const words = others ? [guess, ...Array.from({ length: Math.min(total, ORDINALS.length) }, (_, i) => i + 1).filter(n => n !== guess)].map(n => nth(n, noun)).filter((w): w is string => !!w) : [noun];
        for (const w of words) {
          r = await step(make(w));
          if (unknownThing(r)) continue;
          const got = gotten(r);
          if (got === null || sameThing(oneOfItem(got), key)) { learn(w); return r; }
          await back(got);
          r = `That was the ${oneOfItem(got)}, not the ${key}: put back.`;
        }
        failed.push(noun);
      }
      return r;
    }
    for (const noun of nounsOf(name)) {
      const f = await findHeld(step, name, [noun]);
      if (!f) { r = cantTell(name); continue; }
      r = await step(make(f.word));
      if (!unknownThing(r)) { learn(f.word); return r; }
      failed.push(noun);
    }
    return r;
  }
  /** A command about several of one thing: by the plural when nothing else answers to the noun, else one at a time by ordinal. */
  async function itemCmdAll(step: Step, make: (word: string) => string, name: string, count: number, where: Where = {}): Promise<string> {
    if (count <= 1) return itemCmd(step, make, name, where);
    let word = '';
    const out = [await itemCmd(step, w => { word = w; return make(pluralName(w)); }, name, where)];
    // (an ordinal took one; the next of the same pile stands where it stood. A keep moves nothing, so once does)
    if (splitOrdinal(word) && !/^(?:un)?keep\b/.test(make(word))) for (let i = 1; i < Math.min(count, 40) && !unknownThing(out[out.length - 1]); i++) {
      const r = await step(make(word));
      if (unknownThing(r)) break;
      out.push(r);
      const got = gotten(r);
      if (got !== null && !sameThing(oneOfItem(got), oneOfItem(name))) { if (where.box) await itemCmd(step, w => `put ${w} in ${where.box!.split(' ').pop()}`, oneOfItem(got)); break; }
    }
    return out.join('\n');
  }
  /** What to call one of the shop's wares: its noun, or the ordinal the shop's own list says is it ("list second vest"); null: can't be told. */
  async function wareWord(name: string): Promise<string | null> {
    const wares = d.wares();
    for (const noun of itemNouns(name)) {
      if (!wares.some(w => !sameThing(w.name, name) && mayAnswer(w.name, noun))) return noun;
      const f = await askWhich(noun, w => d.quiet(`list ${w}`), d.listed, what => sameThing(what, name));
      if (f) return f.word;
    }
    return null;
  }

  // ---- herbs: by the true name when it's known (the game registers it for that herb alone), else as anything else
  /** A herb's true name, as the jar's brackets or whoever identified it gave it. */
  const herbTrue = d.herbTrue, herbKey = d.herbKey;
  /** Whether what the game handed over is this herb. */
  const isHerb = (rawName: string, got: string) => { const t = herbTrue(rawName), g = oneOfItem(got); return sameThing(herbKey(rawName), g) || sameThing(oneOfItem(herbKey(rawName)), g) || (!!t && sameThing(t, g)); };
  /**
   * What to call several of a herb by its true name. The plural; but a name that is its own plural ("athelas", "skunk
   * berries") is taken as one of them, so those by number ("34 athelas" is that many of them, not the 34th:
   * sys/global/cmdparse.c).
   */
  const several = (t: string, n: number): string[] => { const p = pluralName(t); return p === t ? [`${n} ${t}`] : [p]; };
  const ONE_BY_ONE = 60, REFUSED = /\bdon't want\b|\bonly buys?\b|\bnot interested\b/i;
  /** A command about a herb in his hands (`count` of it). */
  async function herbCmd(step: Step, make: (word: string) => string, rawName: string, count = 1): Promise<string> {
    const t = herbTrue(rawName);
    if (t) {
      const out: string[] = [];
      for (const w of count > 1 ? several(t, count) : [t]) {
        const r = await step(make(w));
        if (unknownThing(r)) continue;
        if (count < 2 || !/^\d/.test(w) || REFUSED.test(r) || !/\b(?:You (?:sold|sell|put|drop|give)|places) an? /i.test(r)) return r;
        out.push(r); // (it took the number for one of them)
      }
      if (count > 1) { // (no word for several of it: one at a time, till none is left or one is refused)
        for (let i = out.length; i < Math.min(count, ONE_BY_ONE); i++) { const r = await step(make(t)); if (unknownThing(r)) break; out.push(r); if (REFUSED.test(r)) break; }
        if (out.length) return out.join('\n');
      }
    }
    return itemCmdAll(step, make, oneOfItem(herbKey(rawName)), count);
  }
  /**
   * Herbs out of the open jar (or qarraba), and only the ones meant: by the true name; else by the noun, when nothing else
   * in there answers to it; else by ordinal, one at a time. The jar's list isn't in the game's order, so the place is
   * looked for: "exa nth berry in jar" against what the Codex has of each herb, else by taking one; what comes out is
   * always checked, and anything else goes back.
   */
  async function takeHerbs(step: Step, rawName: string, count = 1): Promise<{ ok: boolean; reply: string; n: number }> {
    const from = ` from ${d.jarWord()}`, t = herbTrue(rawName), key = oneOfItem(herbKey(rawName));
    let r = '';
    // (null: the game didn't know the words; false: another herb came, and went back)
    const take = async (w: string): Promise<boolean | null> => {
      r = await step(`get ${w}${from}`);
      if (unknownThing(r)) return null;
      const got = gotten(r);
      if (got === null) return null;
      if (isHerb(rawName, got)) return true;
      await d.putHerbs(step, () => itemCmdAll(step, x => `put ${x} in ${d.jarWord()}`, oneOfItem(got), d.count(got)));
      r = `That was the ${oneOfItem(got)}, not the ${key}: put back.`;
      return false;
    };
    if (t) {
      const all: string[] = [];
      let n = 0;
      // (how many came, as the game says; "many" is all of them)
      const came = (w: string) => { const g = gotten(r) ?? ''; n += /^many\b/i.test(g) || (w !== t && !/^\d/.test(w)) ? count : /^a dozen\b/i.test(g) ? 12 : Math.max(1, d.count(g)); all.push(r); };
      let other = false;
      for (const w of count > 1 ? several(t, count) : [t]) { const ok = await take(w); if (ok) { came(w); break; } if (ok === false) other = true; }
      // (the game has no such plural, "wintergreen leaves", or handed over fewer: the rest one at a time)
      if (count > 1 && !other) while (n < count && all.length < ONE_BY_ONE && await take(t)) came(t);
      if (n) return { ok: true, reply: all.join('\n'), n: Math.min(n, count) };
    }
    const text = (n: string) => (d.herbText(n) ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    const mine = text(rawName);
    const nouns = [...new Set([...(t ? [t.split(' ').pop()!] : []), ...itemNouns(key)])];
    for (const noun of nouns) {
      // (a name the jar's table cut off at 32 letters may have lost the very noun: taken as answering)
      const others = d.jar().filter(h => h.name !== rawName && (herbKey(h.name).length >= 31 || mayAnswer(h.name, noun)));
      if (!others.length) { if (await take(count > 1 ? pluralName(noun) : noun)) return { ok: true, reply: r, n: count }; continue; }
      const one = singular(noun);
      const pile = (is: (n: string) => boolean) => others.find(h => is(h.name))?.count ?? 1; // (past the whole pile of a herb that isn't it)
      const got = async (n: number): Promise<{ ok: boolean; reply: string; n: number } | null> => {
        const w = nth(n, one);
        if (!w || !(await take(w))) return null;
        const all = [r];
        for (let i = 1; i < count; i++) { if (!(await take(w))) break; all.push(r); }
        return { ok: true, reply: all.join('\n'), n: all.length };
      };
      // (the blue glass herb jar shows nothing in it to "exa first flower in jar": there, by taking one and looking)
      let looks = !!mine;
      if (mine) for (let n = 1; n <= ORDINALS.length;) {
        const seen = await step(`exa ${nth(n, one)} in ${d.jarWord()}`);
        if (unknownThing(seen)) { if (n === 1) looks = false; break; }
        const low = seen.replace(/^(?:>\s*)+/gm, '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (low.includes(mine)) { const g = await got(n); if (g) return g; }
        n += low.includes(mine) ? 1 : pile(h => !!text(h) && low.includes(text(h)));
      }
      if (!looks) for (let n = 1; n <= ORDINALS.length;) {
        const g = await got(n);
        if (g) return g;
        const other = /^That was the (.+), not the /.exec(r)?.[1];
        if (!other) break;
        n += pile(h => isHerb(h, other));
      }
    }
    return { ok: false, reply: r || `ScottMud can't tell which herb in the ${d.jarWord()} is the ${key}.`, n: 0 };
  }

  return { itemCmd, itemCmdAll, withHeld, findHeld, aloneWord, compareHeld, nounsOf, wareWord, herbCmd, takeHerbs };
}
