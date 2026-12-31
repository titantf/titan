<!-- Hand-made snapshot of the live servers, not generated: see README.md in this folder. -->
# Votes, MvM waves, Amplifier, freerun, the Idle server and Bowling

The player commands of plugins that `game/server/setup.sh` builds from `game/server/plugins`, in the same table as [third-party.md](third-party.md). The Source column says where each was read. Bowling comes from its own repo, [titantf/Bowling](https://github.com/titantf/Bowling); its `!ready` and `!r` have no row, because the MvM vote above and the answer to a private message have those names too.

## Titan 2 - Vote Extend

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_ve` | player |  | Vote to extend the map | game/server/plugins/extendmap.sp |
| `sm_extend` | player |  | Vote to extend the map | game/server/plugins/extendmap.sp |
| `sm_voteextend` | player |  | Vote to extend the map | game/server/plugins/extendmap.sp |

## Custom Votes Redux

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_votemenu` | player |  | Open the vote menu, on the MvM servers | game/server/plugins/customvotes.sp |

## Vote To Jump Wave

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_wave` | player |  | Vote to skip to an MvM wave: !wave <wave number> | game/server/plugins/mvm_jumptowave.sp |

## Vote To Restart Wave

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_voterestart` | player |  | Vote to restart the MvM wave that runs now | game/server/plugins/mvm_restart_wave.sp |

## Vote for Speed Mode

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_ready` | player |  | MvM: vote to ready everyone up, with !ready, !ready wave, !ready map or !ready off | game/server/plugins/mvm_speedmode.sp |
| `sm_votespeed` | player |  | MvM: vote to ready everyone up, with !ready, !ready wave, !ready map or !ready off | game/server/plugins/mvm_speedmode.sp |
| `sm_voteskip` | player |  | MvM: vote to ready everyone up, with !ready, !ready wave, !ready map or !ready off | game/server/plugins/mvm_speedmode.sp |
| `sm_voteready` | player |  | MvM: vote to ready everyone up, with !ready, !ready wave, !ready map or !ready off | game/server/plugins/mvm_speedmode.sp |

## The Amplifier

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_amp` | player |  | Engineer: choose your second building, a Dispenser or an Amplifier | game/server/plugins/Amplifier.sp |
| `sm_amplifier` | player |  | Engineer: choose your second building, a Dispenser or an Amplifier | game/server/plugins/Amplifier.sp |

## Deathrun: Freerun

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_freerun` | player |  | Death on Deathrun: a round without traps | game/server/plugins/freerun.sp |
| `sm_fr` | player |  | Death on Deathrun: a round without traps | game/server/plugins/freerun.sp |
| `sm_freer` | player |  | Death on Deathrun: a round without traps | game/server/plugins/freerun.sp |

## Instant Achievement + Strange Farming

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_giveall` | player |  | Unlock all TF2 achievements for you, on the Idle server | game/server/plugins/achievement_strange.sp |
| `sm_giveitems` | player |  | Unlock the TF2 achievements that give items, on the Idle server | game/server/plugins/achievement_strange.sp |
| `sm_farmshop` | player |  | Farm perks of the Idle server: rate of fire, ammo, god mode, crits, speed, teleport | game/server/plugins/achievement_strange.sp |
| `sm_farmspot` | player |  | Farm perk of the Idle server: takes you to the targets | game/server/plugins/achievement_strange.sp |
| `sm_strangehud` | player |  | Show or hide the rank and kills of your strange weapon, on the Idle server | game/server/plugins/achievement_strange.sp |

## Teleport Request

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_tpa` | player |  | Ask a player whether you may teleport to them, on trade, surf, jump and Sandbox maps: !tpa <player> | game/server/plugins/tpa.sp |

## Bowling

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_bowl` | player |  | Bowling: join a lane | titantf/Bowling |
| `sm_lane` | player |  | Bowling: join a lane | titantf/Bowling |
| `sm_lanes` | player |  | Bowling: join a lane | titantf/Bowling |
| `sm_join` | player |  | Bowling: join a lane | titantf/Bowling |
| `sm_leave` | player |  | Bowling: leave your lane | titantf/Bowling |
| `sm_btop` | player |  | Bowling: the best scores of the server | titantf/Bowling |
| `sm_bscore` | player |  | Bowling: your own scores | titantf/Bowling |
| `sm_bhelp` | player |  | Bowling: how to play | titantf/Bowling |
