// One of a word the game made plural. The game's rule is sys/global/language.c plural_word: its irregular_plural
// table first, else -ses after s, -xes after x, -hes after h, -ys after a vowel and y, -ies after a consonant and y,
// -ves for -fe, and -s for everything else. This undoes it. One place for it: room contents, loot, inventory and
// combat all read the game's plurals through here.

/**
 * The game's irregular plurals (sys/global/language.c irregular_plural, reversed; "axes" left out: here it is
 * always axe, a battleaxe, not axis), plus -ves words it has no rule for (staves, sheaves).
 */
const IRREGULAR: Record<string, string> = { addenda: 'addendum', algae: 'alga', alumnae: 'alumna', alumni: 'alumnus', amoebae: 'amoeba', analyses: 'analysis', antennae: 'antenna', antitheses: 'antithesis', apices: 'apex', appendices: 'appendix', automata: 'automaton', bacilli: 'bacillus', bacteria: 'bacterium', bases: 'basis', beaux: 'beau', bureaus: 'bureau', cacti: 'cactus', calves: 'calf', censuses: 'census', cesti: 'cestus', cherubim: 'cherub', children: 'child', codices: 'codex', concerti: 'concerto', corpora: 'corpus', crises: 'crisis', criteria: 'criterion', curricula: 'curriculum', data: 'datum', diagnoses: 'diagnosis', dice: 'die', dwarves: 'dwarf', echoes: 'echo', ellipses: 'ellipsis', elves: 'elf', embargoes: 'embargo', emphases: 'emphasis', errata: 'erratum', feet: 'foot', fezes: 'fez', foci: 'focus', formulae: 'formula', fungi: 'fungus', geese: 'goose', genera: 'genus', graffiti: 'graffito', halves: 'half', heroes: 'hero', hooves: 'hoof', hypotheses: 'hypothesis', indices: 'index', knives: 'knife', larvae: 'larva', leaves: 'leaf', libretti: 'libretto', lice: 'louse', lives: 'life', loaves: 'loaf', loci: 'locus', matrices: 'matrix', media: 'medium', memoranda: 'memorandum', men: 'man', mice: 'mouse', millennia: 'millennium', minutiae: 'minutia', nebulae: 'nebula', nemeses: 'nemesis', neuroses: 'neurosis', nuclei: 'nucleus', oases: 'oasis', opera: 'opus', ova: 'ovum', oxen: 'ox', paralyses: 'paralysis', parentheses: 'parenthesis', people: 'person', phenomena: 'phenomenon', phyla: 'phylum', pikes: 'pike', polyhedra: 'polyhedron', potatoes: 'potato', prognoses: 'prognosis', quizzes: 'quiz', radii: 'radius', referenda: 'referendum', scarves: 'scarf', selves: 'self', sheaves: 'sheaf', shelves: 'shelf', spectra: 'spectrum', staves: 'staff', stimuli: 'stimulus', strata: 'stratum', syllabi: 'syllabus', symposia: 'symposium', synopses: 'synopsis', syntheses: 'synthesis', tableaus: 'tableau', teeth: 'tooth', theses: 'thesis', thieves: 'thief', tomatoes: 'tomato', vertebrae: 'vertebra', vertices: 'vertex', vetoes: 'veto', vitae: 'vita', vortices: 'vortex', wharves: 'wharf', wives: 'wife', wolves: 'wolf', women: 'woman' };

/**
 * "-ses" is either: "horses" is horse + s, "bracerses" bracers + es (plural_word adds -es to a word already ending in
 * s). Things named as if plural already (greaves, bracers, gauntlets, leggings, socks, boots, sleeves) are told by
 * the shape of the word before its last s (…ve, …er, …et, …ing, …ck, …ot, …nt; not …ee: "cheeses").
 */
export function singular(w: string): string {
  const low = w.toLowerCase();
  if (IRREGULAR[low]) return IRREGULAR[low];
  if (/[a-z]men$/i.test(w)) return w.slice(0, -3) + 'man'; // (guardsmen, swordsmen: the irregular "men" at the end of a compound)
  if (/ses$/i.test(w) && !/sses$/i.test(w)) {
    const stem = w.slice(0, -2); // (greaves)
    if (/(?:[^e]e|er|et|ing|ck|ot|nt)s$/i.test(stem)) return stem;
  }
  if (/axes$/i.test(w)) return w.slice(0, -1); // (an axe, a battleaxe: not "ax")
  return w.replace(/([^aeiou])ies$/i, '$1y').replace(/(ch|sh|x|ss)es$/i, '$1').replace(/([^s])s$/i, '$1');
}
