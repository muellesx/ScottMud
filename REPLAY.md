# Rebuilding the Codex from the session logs

The measured part of the Codex (fights, NPCs, objects, the experience meter, the player list) can be rebuilt from
nothing by feeding every recorded session back through the app. This is how the data collected before the refactor
is replaced: the old stores are set aside and the same sessions are read again by the current code.

There are two commands. Neither needs a decision made: each check passes or stops with a line saying why.

The whole thing, in order:

1. Quit ScottMud (so the last session's log is complete).
2. `npm run replay` and wait for `replay: done.` (159 sessions took about an hour).
3. `npm run cutover -- --dry-run` to read what it will do. Optional.
4. `npm run cutover`
5. `npm start`

**While playing.** `npm run replay -- --replay-wait` replays every finished session, prints `replay: caught up. Waiting for
ScottMud to quit.`, and holds. Quit ScottMud then: it replays the session just played and finishes, so ScottMud is
closed for that one session's replay and the cutover only.

## 1. Replay

```
cd ~/ScottMud/genesis-client
npm run replay
```

- Safe at any time, with ScottMud running or not. It reads the data folder and writes only to
  `~/ScottMud/replay/<date-time>/`.
- It sends nothing to the game, asks Gemini for no pictures and does not run Claude.
- It prints a line a session (`replay 12/99 2026-12-07-…`) and ends with `replay: done.` and the path of
  `replay-report.json`. Expect about 12 minutes for 99 sessions; most of it is the app's own timers ticking through
  the hours each session lasted.
- **It worked if** the last lines say `replay: done.` with no `FAILED`, and the report's `failed` lists are empty.
- **If a session FAILED**, do not go on to the cutover. Report the session name and the error from
  `replay-report.json`; that is a bug to fix in the code, not something to work around.

## 2. Cutover

```
# quit ScottMud first
npm run cutover
```

- Refuses to run while ScottMud is open, or if the newest replay failed or is incomplete.
- Moves the old measured stores, their seed files and every `*.before-*` backup to `~/ScottMud/archive/<date-time>/`.
  Nothing is deleted.
- Copies the replay's five stores into the data folder.
- Carries over, by name, what the logs can't give back: objects' descriptions and words, and NPCs' notes, where the
  rebuilt entry lacks them. Links conversations to their people again (player ids are given out afresh).
- Reconnects pictures (below) and writes `cutover-report.json` into the archive folder.
- Running it a second time changes nothing and says so.
- `npm run cutover -- --dry-run` prints the same lines without changing anything, and may be run with ScottMud open.
- `npm run cutover -- <folder>` uses a named replay folder instead of the newest under `~/ScottMud/replay/`.

Then start ScottMud as usual (`npm start`).

To undo a cutover: quit ScottMud, delete `fights.json`, `npc-codex.json`, `equipment.json`, `xp.json` and
`players.json` from the data folder, and move the archive folder's files back. (Code from before the refactor is
the `main` branch.)

## What is and isn't rebuilt

| Rebuilt by the replay | Read as it is, never written | Not touched at all |
|---|---|---|
| `fights.json` | the map | settings |
| `npc-codex.json` | quests, library, lore, links | pictures (`images/`) |
| `equipment.json` | character, verbs, room notes | logs |
| `xp.json` | | Scar's stats, supplies, finances |
| `players.json` | | |

## How it works

- Each session left three files in `logs/`: `.raw` (every byte the game sent), `.gmcp.log` (each GMCP message with
  its time) and `.log` (the text with each command sent written in). `src/main/replaysource.ts` lays the three over
  each other: order from the raw bytes, times from the GMCP log, commands from the text log.
- `electron … --replay` (`src/main/replay.ts`, and `replayIpc` in `main.ts`) opens the app's window unseen and hands
  it each session's events. The window runs its ordinary code on them (`runReplay` in `app.ts`).
- The window's clock is the session's (`src/renderer/replayclock.ts`): `Date.now()`, `new Date()`, `setTimeout` and
  `setInterval` all run by the time of the event being replayed.
- The app issues no commands of its own in a replay. Commands the session sent are noted the way typed ones are, so
  their replies are read by the same code that reads a typed command's reply.

## What a replayed record can't know

Stated on the records themselves (`FightRecord.limited`), and carried into every estimate built on them:

- **Times between health readings are estimated.** Text lines carry no time. Each stretch of output up to a prompt
  takes the time of the first GMCP message in it; a stretch with none is placed evenly between its neighbours.
- **What the app asked for itself back then is read as if typed.** A reply the old code read through a private
  callback is now read by the general reader of typed commands, which covers `appraise`, `examine`, `compare stats`,
  `i`, `skills` and `stats`. Anything only the old callback understood is not recovered.
- **Sessions before a feature existed lack its commands.** If the old app never asked for something (say, a foe's
  health), the log has no answer to read.

## Pictures

Pictures are files in `images/`, named by what they show.

- Rooms (by room id), mobs (`mob:<description>`), objects (`obj:<name>`) and Scar's portrait keep their names, so
  they belong to the rebuilt entries with nothing done.
- Templates (`tpl:t7`) and players (`player:p12`) are named by ids the replay gives out afresh. The cutover renames
  each to the new id of the same template (same shared examine text) or player (same name or description).
- A picture whose template or player the replay did not rebuild is renamed with an `unconnected:` prefix and left
  in the folder. A mob or object picture with no rebuilt entry stays as it is and shows again when that mob or
  object is next met. No picture is deleted.
