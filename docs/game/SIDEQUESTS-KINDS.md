# Team Contract kinds: files, ids and adding one

The rules and what players see are in [SIDEQUESTS.md](SIDEQUESTS.md).

## Modes (#1663)

The one place that says where a kind runs is the table in `sidequest-modes.sp`. The random draw, the
staff menu, `sm_forcecontract` and the server log's `Team contract pool` line read it.

| Kinds | Normal | MvM, x10, x1000 | Machine Attacks | Attack on Teufort | Why |
| --- | --- | --- | --- | --- | --- |
| `quiz`, `typeword`, `math`, `mathlong`, `taunt`, `killtype`, `pack`, `memory`, `seen`, `unseen`, `sentence`, `reverse` | yes | yes | yes | yes | the quiz and the quick tasks as co-op |
| `escort`, `protect`, `defend`, `destroy`, `capture`, `extract`, `line`, `crits`, `medic`, `laststand`, `fort` | yes | yes | no | yes | a place, a marker or a team that stays in one spot does not go with a story map |
| `noupgrades`, `giant`, `money`, `buster`, `nest`, `tank`, `sniper` | no | yes | no | no | needs robots and waves |
| `hotzone`, `crate`, `wanted`, `king`, `wager`, `pumpkin`, `goldrush`, `ducks`, `heist`, `cart`, `target`, `class`, `build` | yes | no | no | no | needs two player teams; `class` and `build` a class change, which costs upgrades |
| `simon` | yes | no | no | no | the rules of its item, Simon Says (#930, #935) |
| `defuse`, `supply` | yes | yes | no | no | with robots only during a wave |

"Attack on Teufort" stands for every mode with one player team and no waves. With two teams a
kind of the first two rows is a RED and BLU race (#1274).

Machine Attacks (`mvm_ma_` maps, #7009) tells a story from place to place: a fort stood where episode 4's first
giants come out, and they never came. Goal contracts about the bomb, Tanks, Sentry Busters or a whole wave are left
out there too (`GoalFit_Story`), and so are the "Last robot" markers: the map's guide marks what the step needs.

## Adding a kind (#941)

Batch 2 so far: `crits` (#1089, `sidequest-crits.sp`), `noupgrades` (#1090,
`sidequest-noupgrades.sp`), `giant`, `money`, `buster` (#1086 to #1088, `sidequest-mvm.sp`
and `sidequest-mvm-credits.sp`), `medic` (#1184, `sidequest-medic.sp`, with the
`titan-revives` natives in `include/titan/revives.inc`), `nest` (#1181, `sidequest-nest.sp`
and `sidequest-nest-giant.sp`), the races `hotzone` and `crate` (`sidequest-hotzone.sp`,
`sidequest-crate.sp`, shared race code in `sidequest-race.sp`, pure race rules in
`sidequest-rules-race.sp`), the kill races `wanted`, `king`, `wager` and `pumpkin`
(`sidequest-wanted.sp`, `-king.sp`, `-wager.sp`, `-pumpkin.sp`; shared kill race code in
`sidequest-kills.sp`, pure rules in `sidequest-kills-pure.sp`) and the pickup and cart races
`goldrush`, `ducks`, `heist` and `cart` (`sidequest-goldrush.sp`, `-ducks.sp`, `-heist.sp`,
`-cart.sp`, shared parts in `sidequest-pickups.sp`). Their `case`s in `sidequest-kinds.sp` and
`sidequest-kinds-tick.sp` call into those files. The ids are 0 to 45
(`SQ_KIND_COUNT` 46): 30 is `target`, 31 `quiz`, 32 to 44 the quick tasks and 45 `simon`. A set of kinds is a
bool a kind, so there is no limit of 31 any more.

A race kind also goes in `SideQuest_IsRaceKind` (`sidequest-rules-race.sp`, races are the
ids from `hotzone` to `cart`), and its `case`s in `SideQuestRace_Setup`, `SideQuestRace_Tick`
and `SideQuestRace_Markers`; a score that is not seconds also goes in
`SideQuest_RaceScoreUnit`. A kill race also goes in `SideQuest_IsKillRace` and the switches
of `sidequest-kills.sp`; the director sends it every `player_death`. The pure rules are tested
by `tests/test-titan-missions-sidequests.sp`, `-kills.sp` and `-pickups.sp`, the quick tasks by
`tests/test-titan-missions-sq-quick.sp`. The draw and the weights are in `sidequest-weights.sp`.

Renown side objectives batch 2 (renown#281): `defuse` (#1180), `tank` (#1182), `sniper` (#1183),
`supply` (#1185) and `laststand` (#1187), ids 24 to 28. Each lives in its own
`sidequest-<kind>.sp` with its pure rules in `sidequest-<kind>-rules.sp` and a test in
`tests/test-titan-missions-sq-<kind>.sp`. Each file has the same entry points
(`SideQuest<Kind>_Init`, `_OnMapStart`, `_CanStart`, `_Setup`, `_Tick`, `_Markers`, `_OnDeath`,
`_BarHealth`, `_End`), which `SideQuestKinds_Init`, `_OnMapStart` and `_End` in
`sidequest-kinds.sp` fan out to.

Defend the Fort (`fort`, #1290, `sidequest-fort.sp`, rules in `sidequest-fort-rules.sp`) replaces the
MvM Defend the Fort run of #1142, which titan-mvm no longer has. It is not drawn on the interval:
2 s after a round starts (setup) or an MvM wave is won, `titan_sidequests_chance` decides whether a
fort starts (same checks as a draw, `fort` must have a weight above 0). On PvP each team
gets a fort on its own side (#1274); on MvM and one-team modes RED gets one by the bomb hatch, on
the robots' side. Only the other team's players, buildings and projectiles hurt a fort: friendly
damage, the world and the quest NPCs never do, and nothing does during setup. Its health is
`min(2500 + 500 x defenders, 8000) x factor` (`titan_sidequests_fort_damage`, 11 on x1000), so 12
defenders on x1000 get 88000 HP; one hit takes at most 2 percent (1760) and one second at most 5
percent. It grows when defenders join. On MvM the robots near it wear it down and a Sentry Buster
blowing up next to it takes a fifth.

What a hit shows (#1742, `sidequest-fort-hits.sp`): the attacker gets TF2's damage number and hit
sound (`npc_hurt`, to that player alone) and the fort a metal sound. A hit that does nothing gets a
short chat reason: their own fort, setup, or the 5 percent a second is reached. In a race each team
has a marker on both forts (one to defend, one to attack) and the boss bar shows the weaker fort.
The server log says when a fort lost its next tenth, and at the end what each fort lost to players,
by weapon. `game/tests/fort-damage.sh` hits both forts with every class's weapons on a real server.

Titan.TF says (`simon`, #1245, #215, `sidequest-simon.sp`, rules in `sidequest-simon-rules.sp`, tested by
`tests/test-titan-missions-sq-simon.sp`) is a Simon says game for both teams together. Everyone alive
at the start is in, without bots and AFK players. Six calls of 4 s ask for a taunt, a crouch, a jump or
the melee weapon. One that starts with "Titan.TF says" must be followed; one without it is a trap (never
the first call, never two in a row, at least one a game). A missed call or a trap that worked puts a
player out of that game and does nothing else; other moves never matter. Whoever is still in at the end
gets confetti and the reward of an easy contract, once a run and within the hourly limit. A round that
ends first calls the game off. It starts in three ways: the draw (`simon=0` in `titan_sidequests_weights`
leaves it out), `sm_titansays` (staff, `b`; the paid game, while `sm_forcecontract simon` is a test that
pays nothing) and the Simon Says item (`titan-consumables/simon.sp`, natives `TitanMissions_SimonCanStart`
and `TitanMissions_SimonStart`, cooldown `titan_consumables_simon_cooldown`). It never starts during a
vote, a boss fight, setup or another contract.

1. `sidequest-rules.sp`: a new `SQ_KIND_*` (before `SQ_KIND_COUNT`), its id and title, and its
   modes in `sidequest-modes.sp`: without them it never runs and `tests/test-titan-missions-sq-modes.sp`
   fails. A kind that needs an opposing player team is `SQ_FIT_NORMAL` only.
2. `sidequest-kinds.sp`: a `case` in `Feasible` and `Setup`; `sidequest-kinds-tick.sp`: one in
   `Tick`, `Markers` (and `OnDeath` if kills count); and literal
   `titan_sidequests_<kind>_seconds` convar in `sidequest-state.sp` (the docs
   generator needs a literal name).
3. The contract's `SIDEQUEST_KINDS`, `TEAM_CONTRACT_KINDS` and `TEAM_CONTRACT_NAMES` in
   `packages/contracts/src/team-contracts.ts`, the model's `kind` enum and the docs (gen).

## Goals on MvM

A random goal contract that asks for giants, tanks or Sentry Busters is only drawn when the waves
still to come have enough of them for a full team (`titan-missions/goal-fit.sp`, #4444). A destroyed
tank counts for every player, so one tank can be enough for a whole team (#6425). `titan-mvm`
reads them from the mission file and counts the waves that fit into the contract's 25 minutes, not
the wave that runs. When the file can not be read, and on Machine Attacks, these goals are left out.
The server log says why: `Goal contract "Eliminate Giant Robots" (...) left out: the waves still to
come have 4 giants, a full team needs 17.` Staff can still start any goal.

## Open items

- **Civilian model** (decided 19 Dec 2026, #865): the Titan content pack's Civilian, offered
  as a download with its skins on one map in 4 (titantf/titan#1690). The other maps, and a
  server without the model file, skip escort.
- The fake clients' movement (`OnPlayerRunCmd`) and the NPCs on MvM are untested on a live
  server.
- `giant`, `money` and `buster` are untested on a live server: the order of the Sentry
  Buster's detonate and kill events, whether a pack goes away in the same tick as its pickup,
  whether TF2 collects packs at a wave's end, and `teamplay_round_win` on a lost wave.
- `defuse`, `tank`, `sniper`, `supply`, `laststand` (#1180 to #1187) and `fort` (#1290) are untested on a live
  server: the Tank prop's damage (flames, crits) and tracks, holding the nest Sniper and its
  health bonus, the carried briefcase's attachment and the robots' `DelayedThreatNotice`.
- `medic` is untested on a live server: TF2 not respawning the downed Medic while its desired
  class is cleared (`m_iDesiredPlayerClass`), and the `titan-revives` marker added for a fake
  client through `TitanRevives_AddMarker`.
- `nest` is untested on a live server: a teleporter and sentry with no builder (`obj_teleporter`,
  `obj_sentrygun` made by the plugin), a plain fake client on the robots' team in MvM (the
  lethal hit kicks it; `titan-mvm`'s wave scaling also sees it as a robot), and a live TFBot
  turned into a giant.
- `simon` (#1245) is untested on a live server: how fair the call and trap times feel, and the vote check
  on TF2's own votes.
- The races (#941, #1186) are untested on a live server: the props, pickups and outlines, the
  pumpkin bomb kill credit, and the cart moving along nav paths.
- A new kind is on by default with weight 100; a server turns it off with `<id>=0` in
  `titan_sidequests_weights`.
