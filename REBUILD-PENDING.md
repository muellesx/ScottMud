# Changes waiting on a Codex rebuild

Changes that would make the Codex a little more accurate if it were rebuilt from the session logs, but weren't worth
a rebuild by themselves. See "When to offer a Codex rebuild" in `CLAUDE.md` for the rule. Add a line when you make such
a change; clear the list when a rebuild is run (`REPLAY.md`).

Last rebuild: 2026-12-19 (commit `abdf28a`, 101 sessions).

| Date | Commit | What changed | What a rebuild would correct, and roughly how much |
|---|---|---|---|
| 2026-12-20 | `32bf50d` | Attack spells (hydrokine, cheiropoto) read as his blows, not foes' special moves | The two misfiled special moves are already dropped on load; a replay would add his few spell blows from past fights (a handful of casts) to their learnt damage. Small. |
