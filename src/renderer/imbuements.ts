// Imbuements: magic set into an item by an imbuement stone, each showing as a line of its description ("Its surface
// has a faint rose tint." -> emberstone, fire spells +10). Not in the mudlib (a newer system; the live game's
// "help imbuement" has more): the table is the player's list. Each line can carry how strong it is ("faint"), kept
// as seen. The item's own name says how rare its imbuement is: unusual, then peculiar, then exotic (the rarest).
// An item with any imbuement is rare and is never sold (app.ts: kept, left out of every sale, and a "sell"
// that would take it is stopped).

export interface Imbuement { stone: string; effect: string; group: string; strength?: string; line: string }

/** [what its description says (a phrase), effect, stone, group]. */
const TABLE: [RegExp, string, string, string][] = [
  // smells: a stat
  [/smell of musk/i, '+STR', 'ogrestone', 'stat'], [/smell of vanilla/i, '+DIS', 'steelstone', 'stat'], [/smell of alcohol/i, '+CON', 'dwarfstone', 'stat'],
  [/smell of lavender/i, '+INT', 'gnomestone', 'stat'], [/smell of sage/i, '+WIS', 'elfstone', 'stat'], [/smell of cinnamon/i, '+DEX', 'hobbitstone', 'stat'],
  // tints: a spell element
  [/opalesque tint/i, 'water spells +10', 'surfstone', 'spells'], [/grey tint/i, 'death spells +10', 'corpsestone', 'spells'], [/brown tint/i, 'earth spells +10', 'soilstone', 'spells'],
  [/(?<!azure |opalesque )blue tint/i, 'life spells +10', 'ankhstone', 'spells'], [/azure tint/i, 'air spells +10', 'guststone', 'spells'], [/rose tint/i, 'fire spells +10', 'emberstone', 'spells'],
  // pulsing auras: a weapon skill
  [/aura of a stallion/i, 'polearm +10', 'skewerstone', 'skill'], [/aura of a lion/i, 'sword +10', 'edgestone', 'skill'], [/aura of a spider/i, 'knife +10', 'needlestone', 'skill'],
  [/aura of a boar/i, 'club +10', 'crushstone', 'skill'], [/aura of a badger/i, 'axe +10', 'cleavestone', 'skill'], [/aura of a monkey/i, 'unarmed combat +10', 'palmstone', 'skill'],
  // formations: slaying a race
  [/beryl formations/i, 'slays elves (fire)', 'charstone', 'slay'], [/bone formations/i, 'slays undead (fire)', 'lifestone', 'slay'], [/diamond formations/i, 'slays dragons (fire)', 'heavenstone', 'slay'],
  [/granite formations/i, 'slays ogres (fire)', 'doomstone', 'slay'], [/ivory formations/i, 'slays minotaurs (fire)', 'hoofstone', 'slay'], [/mithril formations/i, 'slays dwarves (fire)', 'gallstone', 'slay'],
  [/onyx formations/i, 'slays goblins (fire)', 'darkstone', 'slay'], [/peridot formations/i, 'slays gnomes (fire)', 'gearstone', 'slay'], [/quartz formations/i, 'slays halflings (fire)', 'piestone', 'slay'],
  [/sapphire formations/i, 'slays humans (fire)', 'fellstone', 'slay'], [/topaz formations/i, 'slays trolls (fire)', 'firestone', 'slay'],
  // auras
  [/aura of light/i, 'light', 'morningstone', 'aura'], [/aura of darkness/i, 'darkness', 'nightstone', 'aura'], [/aura of crimson energy/i, 'spellcraft +10', 'lodestone', 'aura'],
  [/aura of well-being/i, 'extra armour class', 'wardstone', 'aura'], [/aura of viciousness/i, 'more weapon accuracy', 'guidestone', 'aura'], [/aura of malevolence/i, 'more damage', 'stingstone', 'aura'],
  // feelings: resistances
  [/feeling of unease/i, 'resist life', 'mummystone', 'resist'], [/goosebumps/i, 'resist cold', 'woolstone', 'resist'], [/urge to sneeze/i, 'resist poison', 'sweatstone', 'resist'],
  [/dull feeling/i, 'resist magic', 'quietstone', 'resist'], [/tickle in your throat/i, 'resist water', 'duckstone', 'resist'], [/feeling of calm/i, 'resist fire', 'powderstone', 'resist'],
  [/ringing in your ears/i, 'resist air', 'tarpstone', 'resist'], [/itching sensation/i, 'resist acid', 'salvestone', 'resist'], [/hair-raising sensation/i, 'resist electricity', 'rubberstone', 'resist'],
  [/feeling of nausea/i, 'resist death', 'larsstone', 'resist'], [/feeling of drowsiness/i, 'resist earth', 'riverstone', 'resist'],
  // damage
  [/clusters of frost/i, 'cold damage', 'snapstone', 'damage'], [/disturbance in the air/i, 'air-bolt damage', 'blowstone', 'damage'], [/hissing sound/i, 'heat damage', 'bluestone', 'damage'],
  [/fluctuation in colou?r/i, 'earth damage', 'sinkstone', 'damage'], [/acid sheen/i, 'acid damage', 'ruststone', 'damage'], [/faintly green moisture/i, 'poison damage', 'aspstone', 'damage'],
  [/odou?r of decay/i, 'death damage', 'blackstone', 'damage'], [/white flames/i, 'elemental damage', 'orangestone', 'damage'], [/ripples of blue electric/i, 'electricity damage', 'ampstone', 'damage'],
  // the rest
  [/feeling of security/i, 'heals the user', 'balmstone', 'other'], [/sparkle bewitches/i, 'darkvision', 'torchstone', 'other'], [/orange glow/i, 'awareness', 'eyestone', 'other'],
  [/gleam of mithril/i, 'more durable', 'ironstone', 'other'], [/whine is coming/i, 'speed', 'mercurystone', 'other'], [/drone issues/i, 'slows the opponent', 'grogstone', 'other'],
  [/clicking sound/i, 'blindfighting +10', 'molestone', 'other'], [/purring sound/i, 'hide +10, sneak +10', 'rodentstone', 'other'], [/silvery aura/i, 'two-handed combat +10', 'twinstone', 'other'],
  [/purple gleam/i, 'parry +10', 'deftstone', 'other'], [/swirling bands of yellow/i, 'defence +10', 'shieldstone', 'other'],
];

/** How strong one is, from the word before its phrase ("a faint rose tint", "a strong smell of musk"). */
const STRENGTH = /\b(faint|slight|weak|subtle|mild|moderate|noticeable|distinct|clear|strong|powerful|intense|overwhelming|bright|vivid|deep)\b/i;

/** The imbuements a description (an examine, or an appraisal) shows, one per line that names one. */
export function imbuementsIn(text: string): Imbuement[] {
  const out: Imbuement[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const hit = TABLE.find(([re]) => re.test(line));
    if (!hit) continue;
    const [, effect, stone, group] = hit;
    if (out.some(x => x.stone === stone)) continue;
    out.push({ stone, effect, group, line, ...(STRENGTH.exec(line) ? { strength: STRENGTH.exec(line)![1].toLowerCase() } : {}) });
  }
  return out;
}

/**
 * Lines of an item's description that look like an imbuement's but aren't in the table (a tint, a smell, an aura, a
 * feeling, formations or a sound not listed): kept so they can be learnt.
 */
export function unknownMarks(text: string): string[] {
  return text.split('\n').map(l => l.trim()).filter(l => /\b(?:tint|smell of|aura|formations along|feeling of|sensation|sound|gleam|glow|sheen)\b/i.test(l) && !TABLE.some(([re]) => re.test(l)) && !/^It looks like it is\b/.test(l));
}

/** One line for an item's imbuements: "earth spells +10 (soilstone, faint); …". */
export const describeImbuements = (list: Imbuement[]) => list.map(x => `${x.effect} (${x.stone}${x.strength ? `, ${x.strength}` : ''})`).join('; ');
