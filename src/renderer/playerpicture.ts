// What a player's portrait is painted from: their latest examine (their looks, and exactly their gear); never examined,
// their short description. With either, or neither, their title line: their race and gender now, their guilds and
// deeds ("Lord Arman Kharas, Son of Hornfel, …, male dwarf").
import { identity, SELF, type Look, type Person } from './players';

const NO_LOOK = /^(?:you find no\b|you see no\b|there is no\b|examine what|what\?)/i;
/** Their latest examine that shows them (not "You find no phil."). */
export const playerLook = (p: Person): Look | undefined => p.looks.filter(l => !NO_LOOK.test(l.text.trim())).at(-1);
/** A short description that says what they look like ("stocky thoughtful female hobbit"), not a bare name. */
const shortDesc = (p: Person) => p.descs.find(d => d.trim().split(/\s+/).length > 1);
/** There's a description of them, to paint them from without being asked. */
export const described = (p: Person) => !!playerLook(p) || !!shortDesc(p);

/**
 * Their short description as they are now. The title line (the who list's, kept up to date) has their race and gender
 * today; a description is from the day they were seen, and a player can come back as another race (Spundungus: a
 * "mysterious ageless male human" on 2026-12-20, a male ogre in the who list on the 31st). So its adjectives, with the title's race.
 */
function asNow(p: Person): string | undefined {
  const short = shortDesc(p), { gender, race } = identity(p);
  if (!short || !gender || !race) return short;
  return p.descs.find(d => d.toLowerCase().endsWith(` ${gender} ${race}`)) ?? (/ (?:male|female|neuter) [a-z-]+$/i.test(short) ? short.replace(/(?:male|female|neuter) [a-z-]+$/i, `${gender} ${race}`) : `${short}, ${gender} ${race}`);
}
/** What they've been seen fighting with ("Spundungus lunges … with feeble precision, slashing it with his mithril crescent-moon axe!"). */
function seenWielding(p: Person): string[] {
  if (!p.name) return [];
  const re = new RegExp(`\\b${p.name}\\b[^.!]*? with (?:his|her|its) ([a-z][a-z' -]*?(?:axe|sword|blade|dagger|knife|mace|club|hammer|flail|morningstar|spear|halberd|polearm|staff|scimitar|whip|bow|trident|scythe))\\b`, 'g');
  return [...new Set(p.notes.flatMap(n => [...n.text.matchAll(re)].map(m => m[1])))].slice(-2);
}

// ---- the face: what the game says of it, and for the rest features invented once for each player and kept
export type FaceSlot = 'face' | 'nose' | 'brow' | 'hair' | 'beard' | 'mark' | 'air';
export type Face = Record<FaceSlot, string>;
/** Features to give a player the game says little of: such as show in a picture from the waist up, and go with any race. */
const FACES: Record<FaceSlot, string[]> = {
  face: ['a long narrow face', 'a broad square-jawed face', 'a round full-cheeked face', 'a gaunt hollow-cheeked face', 'a heart-shaped face with a pointed chin', 'a heavy-jowled face', 'an angular face with high cheekbones', 'a flat wide face', 'a lantern-jawed face', 'a small-chinned oval face', 'a craggy deeply lined face', 'a lopsided face with a crooked jaw'],
  nose: ['a hooked nose', 'a broad flat nose', 'a long thin nose', 'a twice-broken nose', 'a small upturned nose', 'a bulbous nose', 'a straight high-bridged nose', 'a short blunt nose', 'a sharp beak of a nose', 'a wide-nostrilled nose', 'a drooping nose', 'a nose bent to the left'],
  brow: ['thick joined eyebrows', 'thin arched eyebrows', 'a heavy overhanging brow', 'bushy upswept eyebrows', 'deep-set eyes under a low brow', 'wide-set eyes', 'close-set eyes', 'heavy-lidded eyes', 'large round eyes', 'narrow slanting eyes', 'a high bare forehead', 'one eyebrow higher than the other'],
  hair: ['hair in one thick braid over the shoulder', 'hair cropped close to the skull', 'long loose hair parted in the middle', 'hair tied in a high topknot', 'wild unkempt hair standing out on all sides', 'hair shaved at the sides, long on top', 'hair slicked straight back', 'many thin braids', 'chin-length hair cut straight', 'thick hair falling over one eye', 'a widow\'s peak and hair to the shoulders', 'hair in a low knot at the nape'],
  beard: ['clean-shaven', 'a short pointed beard', 'a full square beard', 'a long forked beard', 'a drooping moustache', 'heavy stubble', 'a braided beard', 'long side-whiskers', 'a thin moustache and chin tuft', 'a beard along the jaw, no moustache'],
  mark: ['a dark mole beside the mouth', 'a scatter of freckles over the nose', 'a pale birthmark over one eye', 'deep creases beside the mouth', 'one torn ear', 'a cleft chin', 'a gap between the front teeth', 'dark rings under the eyes', 'a streak of white in the hair', 'large jutting ears', 'dimpled cheeks', 'a notched eyebrow'],
  air: ['a wry half-smile', 'a stern set mouth', 'a sidelong suspicious look', 'a broad open grin', 'a weary faraway look', 'a proud lifted chin', 'a curious tilt of the head', 'a cold level stare', 'pursed thoughtful lips', 'a fierce scowl', 'a serene half-closed gaze', 'an amused raised brow'],
};
const SLOTS = Object.keys(FACES) as FaceSlot[];
/** Two players' faces share this many features. */
export const alikeFaces = (a: Face, b: Face) => SLOTS.filter(k => a[k] === b[k]).length;
/**
 * A face for this player, no two the same: of many put together by chance (theirs, from their id), the one with the least
 * in common with the faces given to others already. Kept on their entry (Person.face), so a repaint is the same person.
 */
export function newFace(id: string, taken: Face[]): Face {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const rnd = () => { h = (h + 0x6d2b79f5) >>> 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let best: Face | null = null, least = Infinity;
  for (let i = 0; i < 400 && least > 0; i++) {
    const f = Object.fromEntries(SLOTS.map(k => [k, FACES[k][Math.floor(rnd() * FACES[k].length)]])) as Face;
    const c = taken.reduce((t, x) => t + alikeFaces(f, x) ** 3, 0);
    if (c < least) { least = c; best = f; }
  }
  return best!;
}

/** What the game's own words settle of a face, so nothing is invented for it. */
const SAID: Record<FaceSlot, RegExp> = {
  face: /\b(?:[a-z]+-(?:faced|cheeked|jawed|chinned)|face|jaw|chin)\b/i,
  nose: /\b(?:[a-z]+-nosed|nose|snout|beak)\b/i,
  brow: /\b(?:[a-z]+-(?:eyed|browed)|eyes?|eyebrows?|eyepatch)\b/i,
  hair: /\b(?:[a-z]+-(?:haired|maned|headed)|hair|bald|braids?)\b/i,
  beard: /\b(?:[a-z-]*-?bearded|beard|moustached?|whiskers|clean-shaven)\b/i,
  mark: /\b(?:scarred|scars?|freckled|tattooe?d?|eyepatch|birthmark|pierced)\b/i,
  air: /\b(?:sleepy|wide|sad|wild|beady)-eyed\b/i,
};
/** Races whose men grow beards. */
const BEARDED = /^(?:human|dwarf|gnome|ogre|half-elf|giant|imp)$/;

/** An examine's sentences: what shows of them from the waist up, what they wear and wield, and their build; passing things left out. */
function lookParts(text: string): { features: string[]; gear: string[]; build: string[] } {
  const features: string[] = [], gear: string[] = [], build: string[] = [];
  for (const l of text.split(/\n|(?<=\.)\s+(?=(?:He|She|It|They|His|Her|Its|Their) )/).map(x => x.trim()).filter(Boolean)) {
    const sc = /^(He|She|It|They) (?:has|have) (?:a )?scars? on (?:his|her|its|their) (.+)\.$/.exec(l);
    if (sc) { const on = sc[2].split(/, | and /).filter(x => /nose|forehead|cheek|chin|neck|ear|lip|brow/.test(x)); if (on.length) features.push(`Scars on the ${on.join(', ')}.`); continue; }
    if (/^(?:He|She|It|They) (?:is|are) (?:wearing|wielding|holding|carrying)\b|^(?:He|She|It|They) (?:proudly )?(?:wears?|carr(?:y|ies))\b/.test(l)) gear.push(l);
    else if (/\b(?:voice|donut|nails|feet|toes)\b/i.test(l)) continue;
    else if (/\b(?:eyes?|hair|skin|beard|moustache|nose|face|ears|horns|tusks|eyepatch|bald|freckles|glow|tattoo)\b/i.test(l)) features.push(l);
    else if (/ for an? [\w-]+\.$/.test(l)) build.push(l);
  }
  return { features, gear, build };
}

/** The player's own character as his portrait is painted from: what the game says of him, in what he has on now. */
export function selfPerson(c: { name?: string; title?: string; adjectives?: string; gender?: string; race?: string; build?: string; scars?: string }, gear: { place: string; name: string }[]): Person {
  const kind = [c.gender, c.race].filter(Boolean).join(' '), [He, his] = c.gender === 'female' ? ['She', 'her'] : c.gender === 'male' ? ['He', 'his'] : ['It', 'its'];
  const held = gear.filter(g => /hand\b/.test(g.place)), worn = gear.filter(g => !held.includes(g)), an = (n: string) => (/^(?:an?|the|some)\b|[^s]s$/i.test(n) && !/^pair of\b/i.test(n) ? n : `${/^[aeiou]/i.test(n) ? 'an' : 'a'} ${n}`);
  const name = c.name ?? 'Scar', title = c.title ?? name;
  const text = [
    c.scars ? `${He} has scars on ${his} ${c.scars}.` : '',
    c.build ? `${He} is ${c.build} for a ${c.race ?? 'human'}.` : '',
    worn.length ? `${He} is wearing ${worn.map(g => an(g.name)).join(', ')}.` : '',
    held.length ? `${He} is wielding ${held.map(g => `${an(g.name)} in ${his} ${g.place}`).join(' and ')}.` : '',
  ].filter(Boolean).join('\n');
  return { id: SELF, name, title: kind && !title.endsWith(`, ${kind}`) ? `${title}, ${kind}` : title, descs: c.adjectives ? [`${c.adjectives} ${kind}`.trim()] : [], status: 'player',
    looks: text ? [{ at: '', text, possessions: [] }] : [], notes: [], sightings: [], firstSeen: '', lastSeen: '' };
}

/**
 * Their portrait's text for Gemini; `face`, the features kept for them (newFace), used where the game says nothing.
 * `painted`: a picture of them goes with it, and their face is that one (nothing is invented over it).
 */
export function portraitPrompt(p: Person, face?: Face, painted = false): string {
  const look = playerLook(p), id = identity(p), now = [id.gender, id.race].filter(Boolean).join(' '), short = asNow(p);
  const { features, gear, build } = lookParts(look?.text ?? ''), arms = look ? [] : seenWielding(p);
  const race = id.race && !/^human$/.test(id.race) ? ` They are unmistakably ${/^[aeiou]/.test(id.race) ? 'an' : 'a'} ${id.race}, with that fantasy race's build, skin and features, whatever else is said below.` : '';
  // (a scar on the nose says nothing of the nose's shape: only that he's scarred)
  const said = [short ?? '', ...features.map(x => x.replace(/^Scars on .*/, 'Scars.'))].join(' ');
  const beard = id.gender === 'male' && BEARDED.test(id.race ?? '');
  // (as many of theirs as it takes for five things to know the face by, the game's own among them)
  const open = SLOTS.filter(k => !SAID[k].test(said) && (k !== 'beard' || beard));
  const own = face && !painted ? open.slice(0, Math.max(0, 5 - SLOTS.filter(k => SAID[k].test(said)).length)).map(k => face[k]) : [];
  return [
    'A painterly fantasy portrait of this adventurer from the waist up: head and torso only, facing the viewer, the head large in the upper half of the picture and the face sharp and well lit, against a plain muted background. Legs and feet are out of the picture. A square picture. No text, no lettering, no frames, no other figures.',
    `Adventurer: ${short ?? (now || p.name || 'an adventurer')}.${race}`,
    painted ? 'The picture given is this same person, painted before: keep their face, hair, skin and build as they are there. The pose, the framing, the clothes and the gear are as said here, not as in that picture.' : '',
    short || features.length ? `What sets them apart, above all else to be seen in the picture: ${[short ? `${short.replace(/,? ?(?:male|female|neuter) [a-z-]+$/i, '')}.` : '', ...features].filter(Boolean).join(' ')}` : '',
    own.length ? `Their face otherwise: ${own.join('; ')}. (Where this differs from anything said above, what is said above holds.)` : '',
    build.length ? `Build: ${build.join(' ')}` : '',
    p.title ? `Their name and titles, from their guilds and deeds${look ? '' : '; let these set their bearing and dress'}: ${p.title.replace(/^((?:\S+ )?\S*?)[*+]+/, '$1')}` : '',
    gear.length ? `Their equipment, as much of it as shows from the waist up: ${gear.join(' ')} Give them no other weapon, armour or gear.${/\b(?:mask|helm|helmet|veil|hood|hooded)\b/i.test(gear.join(' ')) ? ' Whatever they wear on the head leaves the face in plain view (a mask or veil pushed aside, a helmet open).' : ''}`
      : look ? 'They wield, wear and carry nothing that shows but plain clothes.' : arms.length ? `They fight with: ${arms.join(' and ')}.` : '',
  ].filter(Boolean).join('\n\n');
}
