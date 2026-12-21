# Changes waiting on a Codex rebuild

Changes that would make the Codex a little more accurate if it were rebuilt from the session logs, but weren't worth
a rebuild by themselves. See "When to offer a Codex rebuild" in `CLAUDE.md` for the rule. Add a line when you make such
a change; clear the list when a rebuild is run (`REPLAY.md`).

Last rebuild: 2026-12-21 (commit `a569cb5`, 116 sessions).

| Date | Commit | What changed | What a rebuild would correct, and roughly how much |
|---|---|---|---|
| 2026-12-21 | `a8b78d5` | Unexamined foes in made-up words matched only by exact words in their territory (npcHere, fileCompare) | 18 Sarn Ford orc fights filed under the Bree camp class (npc-codex.json, fights.json) move to the Sarn Ford classes; rebuild offered, deferred |
