<!-- Hand-made snapshot of the live MvM servers on 2026-12-29, not generated: see README.md in this folder. -->
# Staff commands of plugins that are only on the servers

What staff can do to a fight with plugins whose source is not in this repository (titantf/titan#5103).
A command that changes a fight makes an MvM run invalid: it also needs a row in
`game/tf/addons/sourcemod/scripting/include/titan/cheat-commands.inc`. `scripts/game/cheat-commands.test.ts`
reads this file and fails for a command that is not there and not on its list of harmless ones.

## [TF2] Roll The Dice

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_forcertd` | admin | `f` | <target> [perk] [seconds] Give a random effect | Phil25/RTD 2.5.5 |
| `sm_removertd` | admin | `f` | <target> [reason] End a random effect | Phil25/RTD 2.5.5 |
| `sm_timertd` | admin | `f` | <target> [seconds] Show or change how long a random effect lasts | Phil25/RTD 2.5.5 |
| `sm_rtds` | admin | `f` | Search the random effects | Phil25/RTD 2.5.5 |
| `sm_rtdsearch` | admin | `f` | Search the random effects | Phil25/RTD 2.5.5 |
| `sm_reloadrtd` | admin | `i` | Read the RTD settings again | Phil25/RTD 2.5.5 |

## [TF2] Rate of Fire

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_rof` | admin | `d` | [#userid or name] <1.0 - 10.0> Shoot faster | inferred from the plugin file on the servers, 2026-12-29 |

## Projectile Size

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_ps` | admin | `b` | [target] <ratio> Change the size of projectiles | inferred from the plugin file on the servers, 2026-12-29 |

## Projectile stop

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_stop` | admin | `b` | Turn on or off that projectiles stop in the air | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_stop_on` | admin | `b` | Projectiles stop in the air | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_stop_off` | admin | `b` | Projectiles fly on again | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_stop_boom` | admin | `b` | Turn on or off a big explosion where a projectile ends | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_stop_boom_on` | admin | `b` | A big explosion where a projectile ends | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_stop_boom_off` | admin | `b` | No big explosion where a projectile ends | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_stop_menu` | admin | `m` | Menu of the stopped projectiles | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_stop_add` | admin | `m` | <name> <classname> Add a kind of projectile that can stop | inferred from the plugin file on the servers, 2026-12-29 |

## TF2 Custom Projectiles

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_proj` | admin | `t` | Menu of projectile models and effects | inferred from the plugin file on the servers, 2026-12-29 |

## Set Spell

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_setspell` | admin | `f` | <target> <spell number> <uses> Give a spell | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_setspelluses` | admin | `f` | <target> <uses> Set how often a spell can be cast | inferred from the plugin file on the servers, 2026-12-29 |

## Bunny hop

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_bhop_enabled` | admin | `f` | <#userid or name> <0 or 1> Bunny hopping off or on for a player | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_bhop_lazymode` | admin | `f` | <#userid or name> <0 or 1> Bunny hop by holding jump | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_bhop_mult` | admin | `f` | <#userid or name> <amount> Speed of a bunny hop | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_bhop_zmult` | admin | `f` | <#userid or name> <amount> Height of a bunny hop | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_airstrafe_mult` | admin | `f` | <#userid or name> <amount> Control in the air | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_bounce_enabled` | admin | `f` | <#userid or name> <0 or 1> Bouncing off or on for a player | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_bounce_mult` | admin | `f` | <#userid or name> <amount> Speed of a bounce | inferred from the plugin file on the servers, 2026-12-29 |
| `sm_fc_reload` | admin | `f` | Read the bunny hop settings again | inferred from the plugin file on the servers, 2026-12-29 |

## Attack on Teufort

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_aot_maps` | admin | `b` | List the Attack on Teufort map files and their missions | AttackOnTeufort/AOT |
| `sm_aot_check` | admin | `b` | [map] What is wrong with a map file | AttackOnTeufort/AOT |
| `sm_aot_tank_route` | admin | `b` | Show the Tank route of this map | AttackOnTeufort/AOT |
| `sm_aot_mission` | admin | `g` | <name> Switch this map to a mission now | AttackOnTeufort/AOT |
| `sm_aot_restart_wave` | admin | `g` | Fail the running wave, so it starts again | AttackOnTeufort/AOT |
| `sm_aot_side` | admin | `g` | [red or blu] Switch the side all players play | AttackOnTeufort/AOT |
| `sm_aot_spawn` | admin | `i` | [name] Save a robot spawn point where you stand | AttackOnTeufort/AOT |
