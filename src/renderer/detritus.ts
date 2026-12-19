// Detritus: the bones, rocks, rags and broken leavings that clog the lists without mattering. They get one
// card between them (like coins) and never a Codex entry. What saves a bone or a rock: a word that says it's
// out of the ordinary (glowing, carved, runed, golden…), or an open quest asking for it.

/** Head nouns of things that are usually just litter. (Hides, furs and pelts sell: not these.) */
const LITTER = /^(?:bones?|thighbones?|shinbones?|skulls?|ribs?|ribcages?|jaws?|jawbones?|teeth|tooth|knucklebones?|vertebrae?|rocks?|stones?|pebbles?|sticks?|twigs?|branch(?:es)?|leaves|leaf|rags?|scraps?|shards?|splinters?|debris|rubble|dirt|dust|ashes|ash|straw|dung|droppings|husks?|peels?|cores?|crumbs?)$/i;
/** Words that make a thing worth a second look. */
const SPECIAL = /\b(?:glowing|shining|shimmering|magic(?:al)?|enchanted|ancient|carved|engraved|etched|runed|rune|inscribed|golden|gold|silver|silvery|mithril|jewell?ed|gem|crystal|strange|peculiar|unusual|exotic|odd|mysterious|cursed|holy|sacred|blessed|ivory|obsidian|dragon|demon|ghostly|bloody|painted|polished|smooth|black|white|blue|red|green|purple)\b/i;

/** Is this (a name as the game writes it, "three orc thighbones", "a broken thin shortsword") detritus? */
export function isDetritus(name: string, wanted: (name: string) => boolean = () => false): boolean {
  const n = name.trim().toLowerCase().replace(/\s*\(.*?\)\s*$/, '').replace(/^(?:an?|the|one|two|three|four|five|six|seven|eight|nine|ten|many|several|some|\d+)\s+/, '');
  if (!n || SPECIAL.test(n) || wanted(n)) return false;
  if (/^broken\b/.test(n)) return true;
  const w = n.split(/\s+/);
  const head = w.indexOf('of') > 0 ? w[w.indexOf('of') - 1] : w[w.length - 1];
  return LITTER.test(head);
}

/** Is this coins ("nine copper coins", "a gold coin")? */
export const isCoins = (name: string) => /\bcoins?\b/i.test(name);
