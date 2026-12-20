# Changes waiting on a Codex rebuild

Changes that would make the Codex a little more accurate if it were rebuilt from the session logs, but weren't worth
a rebuild by themselves. See "When to offer a Codex rebuild" in `CLAUDE.md` for the rule. Add a line when you make such
a change; clear the list when a rebuild is run (`REPLAY.md`).

Last rebuild: 2026-12-20 (commit `506763e`, 107 sessions).

| Date | Commit | What changed | What a rebuild would correct, and roughly how much |
|---|---|---|---|
| 2026-12-20 | `9bb7c8a` | Spell blows: a foe attacking him mid-cast ("slashes you with its claws") no longer taken for the spell; hydrokine filed as water | A few blows per session where a foe has a special attack: cheiropoto water and hydrokine learnt damage slightly off, hydrokine split over other/earth/water. Small. |
