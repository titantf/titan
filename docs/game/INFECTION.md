# Infection and Zombie Escape (titantf/titan#378, #336)

Two modes of one plugin, `titan-infection`. In both, a few players start as the infected, and every human who dies
joins them. Only staff start them, with one command; while none runs the plugin hooks nothing and changes nothing.

| | Infection (#378) | Zombie Escape (#336) |
| --- | --- | --- |
| The infected are | zombies | robots |
| Humans win | the scientists finish the vaccine in time | one of them is at the way out when the clock ends |
| The infected win | no human is left, or the clock ends first | no human is left, or nobody is at the way out |

## Roles

TF2 has two playing teams, so scientists are a role inside the human team, not a team of their own.

- **Humans** are RED and play their class as always.
- **Scientists** (Infection only) are humans who can also see and pick up samples. One for every six living humans,
  four at most. They are picked at random, players before bots. A lost scientist is replaced after 10 seconds.
- **The infected** are BLU and fight with their melee weapon alone.
  - Zombies wear TF2's own zombie skin and Halloween voice: +50 health, about 330 speed.
  - Robots wear the MvM robot models, steps and voice lines: +100 health, about 300 speed, 40% less knockback. A line
    without a robot version stays the normal one.
  - The first infected of a round have 100 health more.

Speed is the class's own, moved toward the target by at most -25% or +45%. Without the tf2attributes plugin the
infected have the look only, and the command says so.

## A round

1. **Prepare.** Everybody is on RED. After the map's setup, with four or more players (bots count), 15 seconds run down.
2. **Live.** One infected for every eight players (rounded up) is picked; who was picked before goes last. The clock
   (7 minutes) starts.
3. **Over.** The plugin ends the round with TF2's own round win, so scores, sounds and the map reset are the usual ones.
   The next round starts with Prepare.

Infection rules:

- Any real death of a human infects him, whatever killed him: falling out of the map or `kill` does not save anybody. A
  Dead Ringer's fake death does not count.
- The dead come back after 4 seconds, the infected in the BLU spawn.
- Who joins or comes back from spectating during a round joins the infected.
- Nobody changes between RED and BLU himself.
- If all infected leave, a new first one is picked.
- The infected cannot enter the RED spawn, so a human who stays in a spawn room is warned after 6 seconds and loses 25
  health a second after 12.

## The vaccine (Infection)

Three samples lie on the map at a time. Only scientists see their markers and only they can pick one up, by walking to
it. Everybody sees the count, and the humans see the names of the scientists, so they know whom to guard. Four to eight samples make the vaccine: three plus one for every four players. A sample that nobody takes
moves after 75 seconds.

Places come from the shared spot finder (`<titan/spots>`): on the ground, reachable from the spawns, away from spawn
rooms and objectives. If a map has none, Infection does not start.

## The way out (Zombie Escape)

Stock maps have no escape route, so the plugin picks one. During the round it remembers places where humans stood. At
45 seconds before the end it opens the way out at one of them, at least 1200 units from the middle of the humans if it
can. A ring and a marker show it to both teams, so the last fight is there. If no place fits, being alive at the end is
enough.

## Maps and servers

The command starts a mode only where it can work, and says why not otherwise:

- Maps: `koth_`, `cp_`, `pl_`, `plr_`, `ctf_`, `sd_`, and zombie maps `zm_`, `zom_`, `ze_`, with one stage. Good first
  choices are maps with many ways round, such as `koth_viaduct` and `koth_harvest_final`. Maps in stages, such as
  `cp_dustbowl`, are refused.
- Not on Mann vs. Machine (the robots are a team already), Idle and Sandbox servers (nothing pays there), arena, or any
  server whose game mode has rules of its own, such as x1000, Freak Fortress or the old Zombie Mod.
- Not while another event that staff started runs, such as tank battles or a spy operation.
- That leaves the normal servers. The best size is 12 to 32 players.

While a mode runs, control points, carts, flags and the map's clocks are held, because the mode decides who wins.

This does not replace Zombie Mod (`zombiemod.smx`) or Super Zombie Fortress. Both stay as they are.

## Staff

| Command (flag `i`) | What it does |
| --- | --- |
| `sm_infection infection` | starts Infection |
| `sm_infection escape` | starts Zombie Escape |
| `sm_infection stop` | ends it: two even teams, settings, objectives and server type as before |
| `sm_infection` | says what runs, or why it cannot run here |

It also ends at the end of the map, when the plugin unloads and after 5 minutes without real players. After a stop,
wait two seconds before the next start: the server notices the change of mode first.

Settings: `titan_infection_round_time` (420 seconds) and `titan_infection_ratio` (8), see [CONVARS.md](CONVARS.md). The
other numbers are in `titan-infection/rules-pure.sp` and at the top of each module.

## XP, quests and LAW

The plugin pays nothing. It sets `sm_servertype` to `Zombie Infection` or `Zombie Escape`, and what exists does the rest:

- `titan-economy` pays zombie kill and assist XP in place of the normal kill XP while the server type contains
  "Zombie". That is one payment for a kill, never two. It counts for both sides, bots included.
- `titan-quests-law` and `titan-law` count zombie kills by the same word.
- `titan-modes` reads both names as the mode Zombie Mod (`configs/titan/modes/zombie-mod.ini`), so objectives for Zombie
  Mod work in both. Zombie Mod has its zombies on RED and its humans on BLU, the other way round than here, so
  `titan-law` turns the teams of those objectives while one of these server types is set (`Law_GetTeam`).
- Round win XP comes from TF2's own round win. The winner is decided before the last human changes teams, so the losing
  team is not empty and the win counts.

## How it is tested

- `test-titan-infection.sp`: the rules, without a server.
- `game/tests/infection-escape.sh`: Zombie Escape from start to end on a real server with bots, on GitHub Actions
  (workflow "Zombie Escape on a server"). It checks the robots' models, sounds, health and speed, both ways a round
  ends, the pay and the contract events, and that everything is as before afterwards.

## What it costs

- Off: one command and two settings.
- On: one timer a second, one five times a second for the samples, and in Zombie Escape a sound hook for the robot voice.
- Entities: three samples at most. Markers and the ring are not entities. A robot or zombie adds none.

## Later, if players like it

- Escape routes made for `ze_` maps, with doors and checkpoints.
- A place in the end-of-map vote.
- XP for samples and for getting away, through `titan-economy`.
