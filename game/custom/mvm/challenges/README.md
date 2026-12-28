# MvM challenges

Challenge files of `titan-mvm-challenges` (titantf/titan#934 Machine Attacks, #950 30 Waves,
#1856 Hellburg).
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
| `pack`, `mission` | Catalogue pack (`ma`, `wave30`, `hellburg`) and mission id |
| `popfile` | Glob the running popfile must match (`*`: every mission of the map). A map with more than one mission needs it. Shared by the whole file and its includes. When the map changes to another mission, these goals start again at its first wave. When the same mission starts over from wave 1, every goal does |
| `finish` | `\|` list of signals that end the map. Machine Attacks: the relay that sends `changelevel` |
| `include` | A shared file (e.g. `wave30-milestones`) with its own pack and mission |
| `sword` | The ep1 pickup: `anchor` (entity glob `class:name#hammer`), `offset` (`x y z` from the anchor), `boss` (robot name), `bonus` (melee damage multiplier) |

Every other block is a challenge.

## Challenge keys

| Key | Meaning |
| --- | --- |
| `name`, `desc`, `win` | As in the catalogue. `win 1` marks a W challenge: a bonus win, paid the most |
| `normal 1` | An ordinary step of the mission: a step of the normal pack, reported without a chat line. The rest are the hard pack |
| `start` | Signal that arms (or re-arms) the window. Empty: armed when the map loads or the mission starts over |
| `once 1` | `start` arms the window only the first time |
| `goal` | `\|` list of signals that count. Empty with a robot filter: the kill itself |
| `count` | Goal hits needed (default 1) |
| `within` | Seconds from arming. 0: no limit |
| `fail`, `lives` | `\|` list that fails the window once it fires more than `lives` times |
| `skip` | The signal of the map's secret way past the goal: fails the window at once, whatever `lives` says |
| `need` | `\|` list. Each must fire inside the window before the goal counts |
| `wave` | With goal `wave_start`: the wave number to reach |
| `streak` | Clean waves (no RED death) in a row, instead of a goal. A wave vote starts the count again |
| `everyone 1` | Every RED player who is not AFK must have activated the goal |
| `area` | With `everyone`: `x1 y1 z1 x2 y2 z2`, the box of the finish area. The goal opens it; from then on every RED player in the box counts |
| `activators` | Distinct RED players who must activate the goal, instead of `count`. A smaller team needs every player who is not AFK |
| `retry 1` | A lost wave starts the challenge again when the next try begins |
| `spot` | `\|` list of `x y z text` (text up to 63 bytes, at most 4 a challenge). A player who comes close sees the text at that place. The n-th spot belongs to the n-th `need` and goes away with it |
| `fromstart 1` | Counts only on a run from wave 1 with no wave skipped or left before it was won |
| `robot`, `icon`, `giant` | Kill filters: `\|` list of pop-name globs, class icon glob, giants only |
| `items`, `weapon`, `melee`, `crit`, `headshot` | Killing weapon filters: item indexes (space list), log-name substring, melee, crit, headshot |
| `ordinal` | Only the n-th death of that robot name counts |
| `distinct 1` | Count distinct robot names |

## Signals

- Entity outputs: `class:name#hammer.Output`. The name, the hammer id and the output can be globs.
  The class must be written out: the game hooks outputs by class.
- A `func_breakable` loses its name before it sends `OnBreak`: write `func_breakable:*#<hammer>.OnBreak`.
- `kill:<robot>`, `kill:<robot>#<n>` (the n-th death of that name), `spawn:<robot>`, `giant_spawn`.
- `death:<inflictor name>`, `death:#<hammer>` (RED deaths to a map hazard), `red_death`.
- `wave_start`, `wave_complete`, `wave_failed`, `tank_destroyed`.
- `finish`: once per run of the mission, on mission complete or one of the root's `finish` signals.
- `sword`: a RED player picked up the ep1 sword.

Patterns are case-insensitive. The hammer ids and relay names come from the map sources (every
Machine Attacks key was checked for titantf/titan#1741). `mvm_wave_failed` also fires when a mission loads;
`wave_failed` counts only a wave that was running. `sm_mvmc` lists the
mission's goals in game, how far each is and its steps. Goals of another popfile are left out.
