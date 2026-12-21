# Changes waiting on a Codex rebuild

Changes that would make the Codex a little more accurate if it were rebuilt from the session logs, but weren't worth
a rebuild by themselves. See "When to offer a Codex rebuild" in `CLAUDE.md` for the rule. Add a line when you make such
a change; clear the list when a rebuild is run (`REPLAY.md`).

Last rebuild: 2026-12-20 (commit `506763e`, 107 sessions).

| Date | Commit | What changed | What a rebuild would correct, and roughly how much |
|---|---|---|---|
| 2026-12-20 | `9bb7c8a` | Spell blows: a foe attacking him mid-cast ("slashes you with its claws") no longer taken for the spell; hydrokine filed as water | A few blows per session where a foe has a special attack: cheiropoto water and hydrokine learnt damage slightly off, hydrokine split over other/earth/water. Small. |
| 2026-12-20 | `2c1d742` | Sales at shops that answer "X gives you N coins … puts Y into the storeroom" (no "You sold"): counted, and quoted to the Codex | That shop's sale prices (two sale runs on 2026-12-20, ~10 items) missing from equipment.json. Small. |
| 2026-12-21 | `12c4481` | Fights record the active effects they began under (FightContext.effects; lithodermu so far), and aren't rolled up with fights without them | The few fights fought under stone skin on 2026-12-21 (Mount Kyrus, ~20 min) would carry it. Small. |
