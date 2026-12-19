// Where on Scar each thing he wears or wields sits: the game's own places (Genesis's wear locations and
// hands). Read from what the game says when he puts it on ("You wear the pair of studded grey boots on
// your feet.", "You wield the cutlass in your right hand."), else from what an item says of itself ("is
// made to be worn on the chest and on the back"), else from its name (boots: feet).

// The places follow genesis-mudlib (sys/wa_types.h, lib/wearable_item.c wear_how), each pair (left and right) as
// one place, and brow, eyes and mouth together as the face.
export const SLOTS = ['head', 'face', 'ears', 'neck', 'shoulders', 'cloak', 'chest', 'back', 'arms', 'wrists', 'hands', 'finger', 'waist', 'hips', 'legs', 'ankles', 'feet', 'rhand', 'lhand'] as const;
export type Slot = (typeof SLOTS)[number];

export const SLOT_LABEL: Record<Slot, string> = {
  head: 'Head', face: 'Face (brow, eyes, mouth)', ears: 'Ears', neck: 'Neck', shoulders: 'Shoulders', cloak: 'Robe or cloak', chest: 'Chest',
  back: 'Back', arms: 'Arms', wrists: 'Wrists', hands: 'Hands', finger: 'Ring fingers', waist: 'Waist', hips: 'Hips', legs: 'Legs',
  ankles: 'Ankles', feet: 'Feet', rhand: 'Right hand', lhand: 'Left hand',
};

/**
 * The places a phrase names, in the game's words (lib/wearable_item.c wear_how): "over your shoulders" is body armour
 * (chest and back), "on your shoulders" the shoulders; "around your body" a robe or cloak; "on the arm of choice" a
 * shield. Several at once: "on the legs, on the right foot and on the left foot". `wield`: hands are the hands he
 * wields in ("in your right hand"), not where gloves go.
 */
export function slotsFromPlace(place: string, wield = false): Slot[] {
  const out: Slot[] = [];
  const add = (s: Slot) => { if (!out.includes(s)) out.push(s); };
  const p = place.toLowerCase();
  if (wield && /\bboth hands\b|^hands$/.test(p)) { add('rhand'); add('lhand'); return out; }
  for (const q of p.split(/,\s*|\s+and\s+/)) {
    if (/\bover (?:your|his|her|its|the) shoulders\b/.test(q)) { add('chest'); add('back'); continue; }
    if (wield && /\bright hand\b/.test(q)) { add('rhand'); continue; }
    if (wield && /\bleft hand\b/.test(q)) { add('lhand'); continue; }
    if (/\bhead\b/.test(q)) add('head');
    if (/\b(?:brow|eyes|mouth|face)\b/.test(q)) add('face');
    if (/\bears?\b/.test(q)) add('ears');
    if (/\bneck\b/.test(q)) add('neck');
    if (/\baround (?:your|his|her|its|the) body\b|\b(?:robe|cloak)\b/.test(q)) add('cloak');
    else if (/\b(?:chest|torso)\b/.test(q) || /\bbody\b/.test(q)) add('chest');
    if (/\bshoulders?\b/.test(q)) add('shoulders');
    if (/\bback\b/.test(q)) add('back');
    if (/\barms?\b/.test(q)) add('arms');
    if (/\bwrists?\b/.test(q)) add('wrists');
    if (/\bhands?\b/.test(q)) add('hands');
    if (/\bfingers?\b/.test(q)) add('finger');
    if (/\bwaist\b/.test(q)) add('waist');
    if (/\bhips?\b/.test(q)) add('hips');
    if (/\blegs?\b/.test(q)) add('legs');
    if (/\bankles?\b/.test(q)) add('ankles');
    if (/\b(?:feet|foot)\b/.test(q)) add('feet');
  }
  return out;
}

/** The places an item's own text says it's worn ("is made to be worn on the arm of choice"). */
export function slotsFromText(text: string): Slot[] {
  const m = /\bmade to be worn\s+(.{0,80}?)[.!]/i.exec(text) ?? /\bcan be worn\s+(.{0,80}?)[.!]/i.exec(text);
  return m ? slotsFromPlace(m[1]) : [];
}

/** By its name, when nothing better is known. */
export function slotsFromName(name: string): Slot[] {
  const n = name.toLowerCase();
  const rules: [RegExp, Slot][] = [
    [/\b(?:helm|helmet|cap|hat|hood|coif|crown|circlet|bandana|headband)\b/, 'head'],
    [/\b(?:mask|veil|spectacles|glasses|monocle|eyepatch|blindfold)\b/, 'face'],
    [/\b(?:bracelets?|wristbands?|bangles?)\b/, 'wrists'],
    [/\b(?:anklets?)\b/, 'ankles'],
    [/\b(?:purse|pouch|scabbard|sheath)\b/, 'hips'],
    [/\b(?:haversack|saddlebag|satchel|shoulder ?bag|pauldrons?|epaulettes?)\b/, 'shoulders'],
    [/\bearrings?\b/, 'ears'],
    [/\b(?:amulet|necklace|pendant|torc|collar|scarf|choker)\b/, 'neck'],
    [/\b(?:cloak|cape|robe|mantle)\b/, 'cloak'],
    [/\b(?:backpack|rucksack|knapsack|dufflebag|pack|quiver)\b/, 'back'],
    [/\b(?:breastplate|mail|shirt|vest|tunic|jerkin|armou?r|cuirass|hauberk|coat|doublet|pin|brooch)\b/, 'chest'],
    [/\b(?:shield|buckler|bracers?|vambraces?|armguards?)\b/, 'arms'],
    [/\b(?:gloves?|gauntlets?|mittens?)\b/, 'hands'],
    [/\brings?\b/, 'finger'],
    [/\b(?:belt|girdle|sash)\b/, 'waist'],
    [/\b(?:greaves|leggings|trousers|pants|breeches|skirt|kilt)\b/, 'legs'],
    [/\b(?:boots?|shoes?|sandals?|slippers?)\b/, 'feet'],
  ];
  for (const [re, s] of rules) if (re.test(n)) return [s];
  return [];
}

/**
 * A line of the game that puts something on or takes it off: what, and where (empty: off).
 * "You wear the newbie pin on your chest." / "You wield the nullstone dagger in your left hand." /
 * "You remove the crude leather vest." / "You stop wielding the cutlass."
 */
export function wearEvent(line: string): { item: string; on: boolean; slots: Slot[] } | null {
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  let m = /^You wield (?:the |an? )?(.+?) in (?:your |both )?(right hand|left hand|hands|both hands)\.?$/i.exec(t);
  if (m) return { item: m[1], on: true, slots: slotsFromPlace(m[2], true) };
  m = /^You (?:wear|put on) (?:the |an? )?(.+?)\s+((?:on|over|around|about|in|across) .+?)\.?$/i.exec(t);
  if (m) return { item: m[1], on: true, slots: slotsFromPlace(m[2]) };
  m = /^You (?:remove|take off|stop wielding|unwield) (?:the |an? )?(.+?)\.?$/i.exec(t);
  if (m && !/\b(?:from|out of)\b/i.test(m[1])) return { item: m[1], on: false, slots: [] }; // (not "You remove the vest from the backpack")
  return null;
}
