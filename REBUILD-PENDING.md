# Changes waiting on a Codex rebuild

Changes that would make the Codex a little more accurate if it were rebuilt from the session logs, but weren't worth
a rebuild by themselves. See "When to offer a Codex rebuild" in `CLAUDE.md` for the rule. Add a line when you make such
a change; clear the list when a rebuild is run (`REPLAY.md`).

Last rebuild: 2026-12-21 (commit `a569cb5`, 116 sessions).

| Date | Commit | What changed | What a rebuild would correct, and roughly how much |
|---|---|---|---|
| 2026-12-21 | `a8b78d5` | Unexamined foes in made-up words matched only by exact words in their territory (npcHere, fileCompare) | 18 Sarn Ford orc fights filed under the Bree camp class (npc-codex.json, fights.json) move to the Sarn Ford classes; rebuild offered, deferred |
| 2026-12-21 | `99c6317` | "You assist X and attack the Y." counts as Scar attacking Y | Fights joined by assist (about 15 on 2026-12-21, teamed with Drorik) start at the assist, not at the first blow traded: their kill times shorten a little (fights.json) |
| 2026-12-24 | `d9b3453` | Combat state: "X is fighting you." on arrival starts no fight; blows in cb_did_hit words (misses too) do; "not fighting anyone", "hunted by" and panic flee end one; the loose "The X …s your" adds no foe | Phantom fight entries in the NPC Codex (a foe "joined" then "escaped" with no blow: stale "is fighting you" arrivals, up to ~155 of 1,712 fight starts, and things like Drorik's "uplifting melody") go away; kills and blow measurements (fights.json) unchanged |
| 2026-12-25 | `99d3847` | Movement lines with a two-word m_in ("comes galloping in from below", "comes steaming in") read as arrivals, not room contents; "with you riding on her" dropped from a ridden steed | Since 2026-12-25 only: the horse filed under a second description ("haughty sorrel horse with you riding on her", npc828) and its compares (~15) on the Codex; one session |
| 2026-12-26 | `c882d6d` | Room contents end at a prompt glued to the next line; more of the living read from a one-line list; "X of Y" named by X, "of a" only for corpses | Rooms where speech was read as the occupants, and one-line lists that missed guards (Kabal's gate): a few NPC Codex sightings and size-ups; no bogus "of a" descriptions found among the 889 entries |
| 2026-12-27 | `1e8ea22` | Gear the Codex knows, or whose examine says it is worn or wielded, is never odds and ends ("twisted elven skull", a helmet) | Skull-, bone- or rock-named armour and weapons examined before now that were refused or purged as litter would be filed (equipment.json); likely one or two items |
| 2026-12-28 | `05cf0d8` | The player's "exa third thing" / "compare stats with third thing" filed as who that was (the examine's words or the room's count), never as "thing" | Six such commands in the logs (2026-12-28): a few NPC Codex looks and compares filed under the right entry; nothing else |
| 2026-12-28 | (this line's commit) | A bare "> " with no GA (sent when another command is already waiting) closes the reply before the next room | Steps typed ahead: the room, and what was seen in it, went to the command before its own (about 130 steps in 2026-12-28's sessions). A few NPC sightings filed a room out (npc-codex.json); fights unchanged |
