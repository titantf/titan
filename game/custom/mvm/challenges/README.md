# MvM challenges

Challenge files of `titan-mvm-challenges` (titantf/titan#934 Machine Attacks, #950 30 Waves).
`game/server/setup-mvm-challenges.sh` installs them into `addons/sourcemod/configs/mvm-challenges/`
on the MvM server, and every plugin release keeps them current there (titantf/titan#1551,
`game/server/PLUGIN-UPDATES.md`). The plugin loads only when `TITAN_PLUGINS` lists `titan-mvm-challenges`.

One file per map, named after the map (`mvm_ma_ep1_3_v4.cfg`). The ids, names and win flags must
match the catalogue in `packages/game-contract/src/domains/presentation-gamemodes/mvm-challenges-*.ts`.
`scripts/game/mvm-challenges.test.ts` checks both ways. A challenge the server doesn't know about
earns nothing.

## Root keys

| Key | Meaning |
| --- | --- |
| `pack`, `mission` | Catalogue pack (`ma`, `wave30`) and mission id |
| `popfile` | Glob the running popfile must match. Shared by the whole file and its includes |
| `finish` | `\|` list of signals that end the map. Machine Attacks: the relay that sends `changelevel` |
| `include` | A shared file (e.g. `wave30-milestones`) with its own pack and mission |
| `sword` | The ep1 pickup: `anchor` (entity glob `class:name#hammer`), `boss` (robot name), `bonus` (melee damage multiplier) |

Every other block is a challenge.

## Challenge keys

| Key | Meaning |
| --- | --- |
| `name`, `desc`, `win` | As in the catalogue. `win 1` marks the W challenge |
| `normal 1` | An ordinary step of the mission: a step of the normal pack, reported without a chat line. The rest are the hard pack |
| `start` | Signal that arms (or re-arms) the window. Empty: armed when the map loads |
| `once 1` | `start` arms the window only the first time |
| `goal` | Signal that counts. Empty with a robot filter: the kill itself |
| `count` | Goal hits needed (default 1) |
| `within` | Seconds from arming. 0: no limit |
| `fail`, `lives` | `\|` list that fails the window once it fires more than `lives` times |
| `need` | `\|` list. Each must fire inside the window before the goal counts |
| `wave` | With goal `wave_start`: the wave number to reach |
| `streak` | Clean waves (no RED death) in a row, instead of a goal |
| `everyone 1` | Every RED player in the game must have activated the goal |
| `activators` | Distinct activators needed, instead of `count` |
| `fromstart 1` | Counts only on a run from wave 1 with no wave skipped |
| `robot`, `icon`, `giant` | Kill filters: `\|` list of pop-name globs, class icon glob, giants only |
| `items`, `weapon`, `melee`, `crit`, `headshot` | Killing weapon filters: item indexes (space list), log-name substring, melee, crit, headshot |
| `ordinal` | Only the n-th death of that robot name counts |
| `distinct 1` | Count distinct robot names |

## Signals

- Entity outputs: `class:name#hammer.Output`. Any part can be a glob. A `*` class is found on the
  map's entities when the map loads and when a round starts.
- `kill:<robot>`, `kill:<robot>#<n>` (the n-th death of that name), `spawn:<robot>`, `giant_spawn`.
- `death:<inflictor name>`, `death:#<hammer>` (RED deaths to a map hazard), `red_death`.
- `wave_start`, `wave_complete`, `wave_failed`, `tank_destroyed`.
- `finish`: once per map, on mission complete or one of the root's `finish` signals.
- `sword`: a RED player picked up the ep1 sword.

Patterns are case-insensitive. The hammer ids and relay names come from the map sources and still
need tuning from test runs. `sm_mvmc` shows the map's checklist in game.
