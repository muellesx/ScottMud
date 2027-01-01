# ScottMud (Genesis MUD client)

## The Genesis mudlib: read it before building on game behaviour

A copy of the Genesis mudlib (the CD mudlib, github.com/genesismud/mudlib) is at `~/ScottMud/genesis-mudlib`
(snapshot of 2023-12-28; `git pull` there to refresh it).

Whenever an enhancement depends on how the game works (anything parsed from game text, any formula, word
list, threshold, command output or mechanic), look in the mudlib first, instead of guessing from logs or
inferring from a few samples:
- grep it for the exact text the game prints to find the code that prints it (`cmd/live/*.c`, `std/`,
  `lib/`, `sys/*.h`; word lists and level tables are mostly in `sys/state_desc.h`, help text in
  `doc/help/general/`);
- take the real rules from there (e.g. the stat ladders and meditate's fifths came from `sys/state_desc.h`
  and `lib/guild_support.c`), and cite the file in a code comment.

It is a map, not a contract:
- **The live game is newer than the snapshot.** Help pages compared on 2026-12-14: `meditate`, `gmcp` and
  `keep` were identical; `levels` and `options` had additions and renames. Before relying on a detail,
  confirm it against live output: Scar's session logs (`~/Library/Application Support/ScottMud/logs/`), or
  a free, harmless in-game check (`help <topic>`, `levels <concept>`), which the user can run or which
  can be asked for. Say plainly what was confirmed live and what is only from the source.
- **Domains aren't in it.** Areas, NPCs, shops, banks, guild-specific code and quests are not in the
  mudlib (the bank gnome's lines, for one, aren't there). For those, the logs and the game are the only
  source.
- Where the game turns out to differ (e.g. thresholds that move with a stat), learn it from live output
  rather than hard-coding the source's value.

## The game's arithmetic, already taken from it
`src/renderer/mechanics.ts` holds the formulas lifted from the mudlib (item worth from combat values and wear, carrying
capacity, coin weights, experience per kill, max hp/mana, panic, stat experience, training cost, rest), each citing its
file; `equipment.ts` has the appraisal and sale noise models (std/object.c, lib/shop.c) and skill rank levels
(lib/skill_raise.c). Add new formulas there, with their source, rather than inline.

## What the game understands as commands
- `src/shared/genesisCommands.ts` is generated from the mudlib by `node scripts/extract-commands.mjs` (re-run
  after `git pull` in the mudlib). It lists every player command with its parse_command forms, its
  wrong-form replies and its help SYNOPSIS.
- `src/renderer/gamecmds.ts` learns, from play, the verbs rooms and objects add. The game acting on a verb
  marks it known; a bare "What?" means nothing understood it. These are stored in `verbs.json`.
- The game-vs-Claude input check (`meantForClaude` in `src/shared/types.ts`) and the in-app Claude's
  `game_command` tool are both built on these two.

## Rebuilding the Codex from the session logs
`REPLAY.md` has the two commands (`npm run replay`, then `npm run cutover` with ScottMud quit) and what they do. The
measured stores are `fights.json`, `npc-codex.json`, `equipment.json`, `xp.json` and `players.json`. There is no code
that carries an older store over and none should be added: `fights.json` and `npc-codex.json` refuse any version but
their own. When a change makes old measurements wrong, bump the store's version and replay, rather than writing a
migration.

## When to offer a Codex rebuild
A change to how game text is read or measured only affects what is recorded from then on. What is already in the
measured stores stays as the old code recorded it until the Codex is rebuilt. A rebuild has a real cost to the user:
ScottMud must be quit, it takes over ten minutes and grows with every session played, entry ids are given out afresh,
and what is not in the session logs comes back only as far as the cutover carries it (notes, words, player faces). So do not offer one for small gains.

After making a change, ask whether replaying the old sessions through the new code would give different stored data.
If not (screen layout, wording, new features that record nothing about the past), say nothing about rebuilding.

If it would, judge the size of the correction:

- **Offer a rebuild now** when the old data is wrong in a way the user would act on: a systematic miscount or
  misfiling (a kind of line read as the wrong thing, blows counted twice, foes filed under the wrong entry), a formula
  that shifts estimates the rankings or Danger are built on, or a new measurement the user asked for that the logs
  already hold the answers to. As a rough guide: it changes more than about one record in twenty of some kind the
  user relies on, or moves a headline figure (a weapon's penetration, a foe's hit points, kills per tick) by more
  than its stated doubt.
- **Otherwise, do not ask.** Add a line to `REBUILD-PENDING.md` with the date, the commit, what changed and roughly
  how much a rebuild would correct. Mention in your reply, in one sentence, that it was noted there.
- **Offer a rebuild for the backlog** when `REBUILD-PENDING.md` has built up: five or more entries, or entries that
  together touch the same figures enough to meet the guide above. Read the file before deciding, so one more small
  item can tip it.

When you offer, do it once, at the end of your reply, as a question the user can answer yes or no. Say what would be
corrected, how much, and that it means quitting ScottMud for the time a replay takes. Do not run a rebuild without a
yes. If the answer is no, add the change to `REBUILD-PENDING.md` and do not raise it again until something new is
added to the list. After a rebuild, clear the list and update its "Last rebuild" line.

To size a correction without guessing, run `npm run replay` (safe while ScottMud is open; it writes only to
`~/ScottMud/replay/`) and compare its stores with the live ones. Do this only when the answer would change whether
you offer; it costs the same ten minutes.
