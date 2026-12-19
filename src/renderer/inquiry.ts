// Has a room been looked into fully? Describing a room is the one chance to know everything in it, so
// before Claude's write-up is accepted ScottMud checks: every thing the room's text names, and every
// thing an examine of it names in turn, has been examined (or read, searched, entered…); the room has
// been searched; and everyone seen here has been examined. What's left is listed for Claude to do, or
// to skip with a reason.

import type { TranscriptEntry } from '../shared/types';

/** Words that name nothing to look at: directions, time and light, weather, air, the ground under foot. */
const EMPTY = new Set(('north south east west northeast northwest southeast southwest up down side sides end ends edge edges way ways direction directions distance ' +
  'time day night morning evening afternoon noon dawn dusk midnight twilight hour hours moment moments while ' +
  'light lights glow shadow shadows darkness dark sun sunlight moon moons moonlight solinari lunitari sky skies cloud clouds weather rain wind breeze breezes air mist fog haze ' +
  'smell smells scent scents odor odour aroma sound sounds noise noises hues hue colour colours color colors shade shades ' +
  'ground floor area place places part parts kind sort lot lots number few bit bits piece pieces rest top bottom middle centre center front back left right ' +
  'you your yourself one ones something anything nothing everything someone anyone thing things view views sight eyes feet foot step steps steady path').split(' '));

/** Leave out what the noun can't be: plural and singular alike ("towers" ~ "tower"). */
const stem = (w: string) => w.toLowerCase().replace(/(?:ies)$/, 'y').replace(/(?:ches|shes|xes|sses)$/, m => m.slice(0, -2)).replace(/([^s])s$/, '$1');

/** Words for ideas, not things (nothing to examine). */
const ABSTRACT = new Set(('accord risk attack century centuries mean means skill skills realm realm interest purpose fact reason name kind way variety deal plenty manner sort type use matter ' +
  'about juts jut catch catches ray rays sea seas world land lands life lives history age ages year years time times trade business work fame glory power peace war safety danger ' +
  'detail detailing fineprint duty duties service member members price prices cost costs money coin coins rule rules law laws order orders news word words story stories').split(' ').map(stem));

/** Words that end a noun phrase: prepositions, conjunctions, and the verbs room descriptions use. */
const STOP = new Set(('of for with by in on at to from into onto over under above below behind beside near through across along around against among between beyond within without and or but ' +
  'is are was were be been being has have had stands stand lies lie sits sit hangs hang rises rise leads lead runs run looks look seems seem covers cover fills fill ' +
  'that which who whose where while as than so its their his her this these those there here it they ' +
  // (the verbs room descriptions use most, so "the sun shines" ends at "sun")
  'shines shine glows glow flows flow stretches stretch winds curves sways rustles grows blows falls drifts flutters swoops casts gleams glitters sparkles burns flickers crackles echoes rolls hovers rests leans looms dominates surrounds overlooks borders lines bends turns opens passes climbs descends rides peeks hangs reaches extends holds hold carries carry wears wear wields wield bears bear shows show reads read says say points point faces face guards guard watches watch waits wait smiles smile stares stare ' +
  'can could will would may might must should shall do does did not no').split(' '));
const DET = /^(?:a|an|the|its|their|his|her|some|two|three|four|several|many|few|every|each|another|this|these|those)$/i;
const NOTNOUN = /^(?:very|quite|rather|much|more|most|other|same|such|old|new|large|small|great|little|long|tall|short|big|high|low|wide|narrow)$/;

/**
 * The things a text names: each noun phrase after "a/an/the/its/some/two…" (or a bare one after "with",
 * "of", "bearing": "with runes"), up to the next preposition or verb, by its last word ("a tall statue
 * of a king" -> statue, king).
 */
export function nounsIn(text: string): string[] {
  const out: string[] = [];
  // place names (capitalised mid-sentence: Palanthas, Ansalon) name nothing here to examine
  const proper = new Set((text.match(/(?<=[a-z,;] )[A-Z][a-z'-]+/g) ?? []).map(w => w.toLowerCase()));
  const add = (w?: string) => {
    if (!w) return;
    const h = w.toLowerCase();
    if (h.length < 3 || EMPTY.has(h) || EMPTY.has(stem(h)) || STOP.has(h) || NOTNOUN.test(h) || ABSTRACT.has(stem(h)) || proper.has(h)) return;
    if (/(?:ing|ed|ly|ous|ful|ive|able|ible)$/.test(h) && !/^(?:ring|string|spring|wing|king|thing|building|ceiling|railing|carving|painting|clearing|opening|dwelling|landing|crossing|bedding|offering|drawing|engraving|writing|inscription|bed|shed|sled|reed|seed|weed|steed|olive|hive|table|cable|stable|bible|fable|marble|pebble|rubble)$/.test(h)) return; // (verbs and adjectives)
    if (!out.some(x => stem(x) === stem(h))) out.push(h);
  };
  for (const sentence of text.split(/[.!?;:,()]+/)) {
    const words = sentence.toLowerCase().match(/[a-z'-]+/g) ?? [];
    for (let i = 0; i < words.length; i++) {
      const starts = DET.test(words[i]) || (/^(?:with|bearing|showing|of)$/.test(words[i]) && words[i + 1] && !DET.test(words[i + 1]) && !STOP.has(words[i + 1]));
      if (!starts) continue;
      const phrase: string[] = [];
      for (let j = i + 1; j < words.length && phrase.length < 4; j++) { if (STOP.has(words[j]) || DET.test(words[j])) break; phrase.push(words[j]); }
      add(phrase[phrase.length - 1]);
    }
  }
  return out;
}

const LOOK = /^(?:exa|examine|x|look at|l at|look (?:in|into|under|behind|through|on)|read|search|enter|climb|open|touch|feel|smell|listen to|push|pull|turn|move|lift|ask)\s+(.+)$/i;

/** What's left to do in a room before its write-up is accepted. */
export function stillToDo(desc: string, entries: TranscriptEntry[], people: string[], skipped = '', mobs: string[] = [], knownNames: string[] = []): { nouns: string[]; searched: boolean; people: string[]; unasked: string[]; unintroduced: string[] } {
  // what has been looked at (any word of any target counts for that word)
  const looked = new Set<string>();
  for (const e of entries) { const m = LOOK.exec(e.cmd.trim()); if (m) for (const w of m[1].toLowerCase().match(/[a-z'-]{3,}/g) ?? []) looked.add(stem(w)); }
  const skip = new Set((skipped.toLowerCase().match(/[a-z'-]{3,}/g) ?? []).map(stem));
  const covered = (w: string) => looked.has(stem(w)) || skip.has(stem(w));
  // what the room names, and what examining it named in turn (followed as far as it goes)
  const named = new Set(nounsIn(desc));
  for (const e of entries) if (LOOK.test(e.cmd.trim()) && !/^(?:ask|enter|climb)\b/i.test(e.cmd.trim())) for (const n of nounsIn(e.reply)) named.add(n);
  const nouns = [...named].filter(n => !covered(n));
  const searched = entries.some(e => /^search\b/i.test(e.cmd.trim())) || skip.has('search');
  // everyone here examined, and asked (by any word of their description: "exa seadog", "ask seadog quest")
  const words = (p: string) => (p.toLowerCase().match(/[a-z'-]{3,}/g) ?? []).filter(w => !EMPTY.has(w) && !/^(?:male|female|young|old|tall|short|fat|thin)$/.test(w));
  const examined = new Set<string>(), asked = new Set<string>(), introduced = new Set<string>();
  for (const e of entries) {
    const it = /^introduce\s+(?:myself|me)\s+to\s+(.+)$/i.exec(e.cmd.trim()); if (it) for (const w of it[1].toLowerCase().match(/[a-z'-]{3,}/g) ?? []) introduced.add(stem(w));
    const m = /^(?:exa|examine|x|look at|l at)\s+(.+)$/i.exec(e.cmd.trim()); if (m) for (const w of m[1].toLowerCase().match(/[a-z'-]{3,}/g) ?? []) examined.add(stem(w));
    const a = /^ask\s+(\S+)/i.exec(e.cmd.trim()); if (a) asked.add(stem(a[1].toLowerCase()));
  }
  const skippedWho = (p: string) => words(p).some(w => skip.has(stem(w)));
  const left = people.filter(p => !skippedWho(p) && !words(p).some(w => examined.has(stem(w))));
  // (mobs are examined, not questioned: there to fight or get past)
  const unasked = people.filter(p => !mobs.includes(p) && !skippedWho(p) && !words(p).some(w => asked.has(stem(w))));
  // (NPCs Scar has introduced himself to, one at a time, so they may give their name back: not mobs, not
  // anyone whose name the Codex has already)
  const unintroduced = people.filter(p => !mobs.includes(p) && !knownNames.includes(p) && !skippedWho(p) && !words(p).some(w => introduced.has(stem(w))));
  return { nouns, searched, people: left, unasked, unintroduced };
}

/**
 * Things open quests are after, by name ("a black diamond", "the black lotus"): two- or three-word names
 * from each unsolved quest's latest steps, its hints and its summary. Single words are left out (too
 * common to mean anything); so are names the quest has plainly already got.
 */
export function wantedThings(q: { status: string; hints: { text: string }[]; summary?: string; leads: { kind: string; text: string; evidence?: string }[] }): string[] {
  if (q.status === 'solved' || q.status === 'blocked') return [];
  const text = [...q.leads.slice(-6).map(l => `${l.text} ${l.evidence ?? ''}`), ...q.hints.map(h => h.text), q.summary ?? ''].join(' ').toLowerCase();
  const out = new Set<string>();
  // (only what the quest asks you to get: "wants a black diamond", "find the silver key", "bring her some red berries")
  for (const m of text.matchAll(/\b(?:get|gets|find|bring|buy|fetch|need|needs|want|wants|give|collect|retrieve|obtain|looking for|search for|in search of|deliver)\s+(?:him\s+|her\s+|them\s+|me\s+|it\s+)?(?:a|an|the|one|some|two|three)\s+([a-z]{3,}(?:-[a-z]+)?\s+[a-z]{3,}(?:\s+[a-z]{3,})?)\b/g)) {
    const words = m[1].split(/\s+/);
    // up to the noun: stop at a verb or preposition-ish word
    const cut = words.findIndex((w, i) => i > 0 && STOP.has(w));
    const phrase = (cut > 0 ? words.slice(0, cut) : words).join(' ');
    if (phrase.split(' ').length < 2 || phrase.split(' ').some(w => STOP.has(w) || EMPTY.has(w))) continue;
    if (/\b(?:goblin|human|player|quest|step|room|cave|caves|way|time|girl|boy|mother|father|man|woman)\b/.test(phrase.split(' ').pop()!)) continue; // (people and places, not things to get)
    out.add(phrase);
  }
  return [...out];
}

/**
 * Open quests' wanted things found in a room's text: each with the line that shows it (the shop's price
 * line, the room's sentence). For suggested links /maintain settles, so none is missed.
 */
export function questItemsIn(roomText: string, quests: { id: string; status: string; hints: { text: string }[]; summary?: string; leads: { kind: string; text: string; evidence?: string }[] }[]): { questId: string; wants: string; line: string }[] {
  const lines = roomText.split('\n');
  const out: { questId: string; wants: string; line: string }[] = [];
  for (const q of quests) for (const w of wantedThings(q)) {
    const re = new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|es)?\\b`, 'i'); // (whole words: "old saw" isn't "old sawmill")
    const line = lines.find(l => re.test(l));
    if (line) out.push({ questId: q.id, wants: w, line: line.trim().slice(0, 240) });
  }
  return out;
}
