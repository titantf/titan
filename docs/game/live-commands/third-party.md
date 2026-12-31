<!-- Hand-made snapshot of the live server on 2026-12-21, not generated: see README.md in this folder. -->
# SourceMod, UMC and third-party plugins (live server)

No one holds root (`z`) on the game servers (titantf/titan#1312): the commands these plugins register with root show the flag that now reaches them, from `game/tf/addons/sourcemod/configs/admin_overrides.cfg` or (Building Hats) the plugin source. Dev Cmds keeps root: only the group `titan-owners` may use its commands (titantf/titan#1765).

The `sm_` commands of the stock SourceMod, Ultimate Mapchooser and third-party plugins in the live server's `sm plugins list`. The Source column says where each was read; "inferred" rows were not read from the plugin's own source.

## Basic Chat

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_say` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_csay` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_hsay` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_dsay` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_tsay` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_chat` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_psay` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_msay` | admin | `j` |  | alliedmodders/sourcemod 1.12 |

## Fun Commands

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_beacon` | admin | `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_timebomb` | admin | `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_burn` | admin | `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_firebomb` | admin | `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_freeze` | admin | `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_freezebomb` | admin | `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_gravity` | admin | `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_blind` | admin | `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_drug` | admin | `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_noclip` | admin | `f` + `n` |  | alliedmodders/sourcemod 1.12 |

## Basic Comm Control

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_mute` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_gag` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_silence` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_unmute` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_ungag` | admin | `j` |  | alliedmodders/sourcemod 1.12 |
| `sm_unsilence` | admin | `j` |  | alliedmodders/sourcemod 1.12 |

## Basic Commands

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_kick` | admin | `c` |  | alliedmodders/sourcemod 1.12 |
| `sm_map` | admin | `g` |  | alliedmodders/sourcemod 1.12 |
| `sm_rcon` | admin | `m` |  | alliedmodders/sourcemod 1.12 |
| `sm_cvar` | admin | `h` |  | alliedmodders/sourcemod 1.12 |
| `sm_resetcvar` | admin | `h` |  | alliedmodders/sourcemod 1.12 |
| `sm_execcfg` | admin | `i` |  | alliedmodders/sourcemod 1.12 |
| `sm_who` | admin | `b` |  | alliedmodders/sourcemod 1.12 |
| `sm_reloadadmins` | admin | `d` |  | alliedmodders/sourcemod 1.12 |
| `sm_cancelvote` | admin | `k` |  | alliedmodders/sourcemod 1.12 |
| `sm_revote` | player |  |  | alliedmodders/sourcemod 1.12 |

## Player Commands

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_slap` | admin | `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_slay` | admin | `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_rename` | admin | `f` |  | alliedmodders/sourcemod 1.12 |

## Nextmap

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_maphistory` | admin | `g` |  | alliedmodders/sourcemod 1.12 |

## Admin Menu

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_admin` | admin | `o` |  | configs/admin_overrides.cfg |

## Fun Votes

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_votegravity` | admin | `k` |  | alliedmodders/sourcemod 1.12 |
| `sm_votealltalk` | admin | `k` |  | alliedmodders/sourcemod 1.12 |
| `sm_voteff` | admin | `k` |  | alliedmodders/sourcemod 1.12 |
| `sm_voteburn` | admin | `k` + `f` |  | alliedmodders/sourcemod 1.12 |
| `sm_voteslay` | admin | `k` + `f` |  | alliedmodders/sourcemod 1.12 |

## Sound Commands

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_play` | admin | `b` |  | alliedmodders/sourcemod 1.12 |

## Client Preferences

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_cookies` | player |  |  | alliedmodders/sourcemod 1.12 |
| `sm_settings` | player |  |  | alliedmodders/sourcemod 1.12 |

## Admin Help

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_help` | player |  |  | alliedmodders/sourcemod 1.12 |
| `sm_searchcmd` | player |  |  | alliedmodders/sourcemod 1.12 |

## Rock The Vote

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_rtv` | player |  | Vote for another map | game/server/plugins/umc |
| `sm_rockthevote` | player |  | Vote for another map | game/server/plugins/umc |

## Nominations

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_nominate` | player |  | Pick a map for the next map vote | game/server/plugins/umc |

## Slender Fortress

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_slender` | player |  | Slender Fortress menu, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_sl` | player |  | Slender Fortress menu, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_sf2` | player |  | Slender Fortress menu, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slhelp` | player |  | How to play Slender Fortress, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_sltutorial` | player |  | How to play Slender Fortress, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_sltuto` | player |  | How to play Slender Fortress, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_sf2tutorial` | player |  | How to play Slender Fortress, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_sf2tuto` | player |  | How to play Slender Fortress, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slghost` | player |  | Ghost mode on or off while you are out of the round, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_flashlight` | player |  | Flashlight on or off while you are alive in the round, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slpack` | player |  | The boss pack that plays now, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_sf2pack` | player |  | The boss pack that plays now, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slnextpack` | player |  | The boss pack that won the vote, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_sf2nextpack` | player |  | The boss pack that won the vote, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slbosslist` | player |  | The bosses that can come, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slviewbosslist` | player |  | The bosses that can come, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slnext` | player |  | Who plays next, with everyone's queue points, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slgroup` | player |  | Make or join a group to play the round together, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slafk` | player |  | [on / off] Wait without a turn in the round, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slsettings` | player |  | Slender Fortress settings, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slhud` | player |  | Pick the new or the old Slender Fortress HUD, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slviewbob` | player |  | View bobbing on or off, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slupdate` | player |  | What is new in Slender Fortress, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |
| `sm_slcredits` | player |  | Who made Slender Fortress, on Slender Fortress maps | titantf/Slender-Fortress-Modified-Versions, game/server/plugins/slender/fork.env |

## Trails Chroma

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_trail` | player |  | Trail menu | Nickelony/Trails-Chroma (2.4-era commit) |
| `sm_trails` | player |  | Trail menu | Nickelony/Trails-Chroma (2.4-era commit) |
| `sm_hide` | player |  | Hide other players' trails, and on Surf, Bunny Hop and Jump maps the players too | Nickelony/Trails-Chroma (2.4-era commit) |

## Super Spray Handler

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_spraytrace` | admin | `d` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_removespray` | admin | `d` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_adminspray` | admin | `d` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_qremovespray` | admin | `d` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_removeallsprays` | admin | `d` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_sprayban` | admin | `d` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_sban` | admin | `d` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_offlinesprayban` | admin | `d` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_offlinesban` | admin | `d` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_sprayunban` | admin | `e` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_sunban` | admin | `e` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_sbans` | admin | `b` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |
| `sm_spraybans` | admin | `b` |  | JoinedSenses/SM-SuperSprayHandler 1.3.5, game/vendor/plugins-bytecode.json |

## Steph's AntiCheat [StAC]

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_stac_checkall` | admin | checked in the plugin |  | sapphonie/StAC-tf2 v6.4.0 |
| `sm_stac_detections` | admin | checked in the plugin |  | sapphonie/StAC-tf2 v6.4.0 |
| `sm_stac_getauth` | admin | checked in the plugin |  | sapphonie/StAC-tf2 v6.4.0 |
| `sm_stac_livefeed` | admin | checked in the plugin |  | sapphonie/StAC-tf2 v6.4.0 |

## Edict Limiter

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_edictcount` | admin | `m` |  | Poggicek/tf2-edict-limiter 2.0.0 |
| `sm_spewedicts` | admin | `m` |  | Poggicek/tf2-edict-limiter 2.0.0 |

## [TF2] Engineer Pads

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_pad` | player |  | Turn your Engineer teleporters into boost or jump pads | game/server/plugins/engipads.sp |
| `sm_pads` | player |  | Turn your Engineer teleporters into boost or jump pads | game/server/plugins/engipads.sp |
| `sm_padhelp` | player |  | How boost and jump pads work | game/server/plugins/engipads.sp |
| `sm_pad_help` | player |  | How boost and jump pads work | game/server/plugins/engipads.sp |

## List Disconnections

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_disconnections` | player |  | Recent disconnections | Ilusion9/list-disconnections-sm 2.1 |

## [TF2] Taunt 'em

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_tauntem` | admin | `n` | Force a taunt / list taunt ids | FlaminSarge/tf_tauntem + AlliedModders thread |
| `sm_tauntem_list` | admin | `n` | Force a taunt / list taunt ids | FlaminSarge/tf_tauntem + AlliedModders thread |
| `sm_tauntem_ulist` | admin | `n` | Force a taunt / list taunt ids | FlaminSarge/tf_tauntem + AlliedModders thread |

## [TF2] Building Hats

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_buildinghats` | player |  | Turn the hats on your buildings on or off | Pelipoika/Old-SourceMod-1.6-plugins (v2.0) |
| `sm_rerollhat` | player |  | Give your buildings new random hats, not in Mann vs. Machine | Pelipoika/Old-SourceMod-1.6-plugins (v2.0) |
| `sm_bhats_reloadconfig` | admin | `i` |  | Pelipoika/Old-SourceMod-1.6-plugins (v2.0) |
| `sm_buildinghateffect` | admin | `n` |  | Pelipoika/Old-SourceMod-1.6-plugins (v2.0) |

## Quick Spectate

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_spec` | player |  | Spectate | game/vendor/plugins-bytecode.json |
| `sm_spec_ex` | player |  | Spectate | game/vendor/plugins-bytecode.json |

## [TF2] Voice Commands Pitch

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_pitch` | player |  | Change your voice pitch | game/vendor/plugins-bytecode.json |
| `sm_setpitch` | admin |  |  | game/vendor/plugins-bytecode.json |

## [TF2] Driveable Vehicles

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_veh` | admin | `b` | Spawn a vehicle | game/server/plugins/TF2_DrivableVehicles.sp |
| `sm_vehicle` | admin | `b` | Spawn a vehicle | game/server/plugins/TF2_DrivableVehicles.sp |
| `sm_vehmenu` | player |  | Vehicle menu | game/server/plugins/TF2_DrivableVehicles.sp |
| `sm_delveh` | admin | `b` | Remove the vehicle you aim at | game/server/plugins/TF2_DrivableVehicles.sp |
| `sm_delvehall` | admin | `b` | Remove all vehicles | game/server/plugins/TF2_DrivableVehicles.sp |

## Player Spawns

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_setspawn` | admin | `b` | Save or clear a spawn point | titan-server/setspawn.sp (its guard), inferred from the plugin file on the servers, 2026-12-29 |
| `sm_setplayerspawn` | admin | `b` | Save or clear a spawn point | titan-server/setspawn.sp (its guard), inferred from the plugin file on the servers, 2026-12-29 |
| `sm_clearspawn` | admin | `b` | Save or clear a spawn point | titan-server/setspawn.sp (its guard), inferred from the plugin file on the servers, 2026-12-29 |
| `sm_clearplayerspawn` | admin | `b` | Save or clear a spawn point | titan-server/setspawn.sp (its guard), inferred from the plugin file on the servers, 2026-12-29 |

## Titan.TF - Resize

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_resizeme` | plus | `t` | Resize your body | configs/admin_overrides.cfg (may not be the full list) |
| `sm_body` | plus | `t` | Resize your body | configs/admin_overrides.cfg (may not be the full list) |
| `sm_big` | plus | `t` | Resize your body | configs/admin_overrides.cfg (may not be the full list) |
| `sm_resizemyhead` | plus | `t` | Resize your head | configs/admin_overrides.cfg (may not be the full list) |
| `sm_head` | plus | `t` | Resize your head | configs/admin_overrides.cfg (may not be the full list) |
| `sm_heads` | plus | `t` | Resize your head | configs/admin_overrides.cfg (may not be the full list) |
| `sm_resizemytorso` | plus | `t` | Resize your torso | configs/admin_overrides.cfg (may not be the full list) |
| `sm_torso` | plus | `t` | Resize your torso | configs/admin_overrides.cfg (may not be the full list) |
| `sm_resizemyhands` | plus | `t` | Resize your hands | configs/admin_overrides.cfg (may not be the full list) |
| `sm_hands` | plus | `t` | Resize your hands | configs/admin_overrides.cfg (may not be the full list) |
| `sm_hand` | plus | `t` | Resize your hands | configs/admin_overrides.cfg (may not be the full list) |
| `sm_resetme` | plus | `t` | Set your body, head, torso and hands back to normal | configs/admin_overrides.cfg (may not be the full list) |
| `sm_resize` | admin | `b` | Resize another player | configs/admin_overrides.cfg |
| `sm_resizehead` | admin | `b` | Resize another player | configs/admin_overrides.cfg |
| `sm_resizetorso` | admin | `b` | Resize another player | configs/admin_overrides.cfg |
| `sm_resizehands` | admin | `b` | Resize another player | configs/admin_overrides.cfg |
| `sm_resizereset` | admin | `b` | Resize another player | configs/admin_overrides.cfg |

## Halloween Footprints with clientprefs

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_footprints` | player |  | Footprints menu | AlliedModders thread (code excerpt) |

## TF2 Sheens

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_sheens` | player |  | Sheens and killstreak effects | AlliedModders thread, v1.2 (server runs 1.1) |
| `sm_sheen` | player |  | Sheens and killstreak effects | AlliedModders thread, v1.2 (server runs 1.1) |

## [TF2] Trail Gun

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_trailgun` | admin | `a` | Trail gun menu | AlliedModders thread |

## Rainbow Glow

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_rainbowme` | admin | `n` | Rainbow outline | Pelipoika/The-unfinished-and-abandoned |

## [TF2] Roll The Dice

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_rtd` | player |  | Roll for a random effect, on the servers that have it | Phil25/RTD 2.5.5 |

## [TF2] Doomsday nuke

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_nuke` | admin | `n` | Place a nuke at your crosshair | AlliedModders thread |

## [TF2Items] Advanced Give Item

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_giveitem` | admin | `n` | Give a custom item | AlliedModders thread |
| `sm_gi` | admin | `n` | Give a custom item | AlliedModders thread |

## Trade Chat

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_tc` | player |  | Send a trade offer to the trade chat: !tc <message> | game/server/plugins/tradechat.sp |
| `sm_ltc` | player |  | Send your last trade offer again | game/server/plugins/tradechat.sp |
| `sm_mlt` | player |  | Show your last trade offer | game/server/plugins/tradechat.sp |
| `sm_togglechat` | player |  | Hide or show trade chat | game/server/plugins/tradechat.sp |
| `sm_trade_gag` | admin | `j` |  | AlliedModders thread |
| `sm_trade_ungag` | admin | `j` |  | AlliedModders thread |

## List SourceMod Commands

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_listcmd` | player |  | Commands menu | shanapu/List-SourceMod-Commands 1.1 (server runs 1.0: inferred) |

## Titan.TF - Vote Mute/Silence

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_votemute` | player |  | Vote to mute a player | game/server/plugins/gamevoting.sp |
| `sm_votekick` | player |  | Vote to kick a player | game/server/plugins/gamevoting.sp |
| `sm_voteban` | player |  | Vote to ban a player | game/server/plugins/gamevoting.sp |

## Titan.TF - Be the Robot

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_robot` | player |  | Become a robot | inferred from MasterOfTheXP's Be the Robot (myst build not read) |
| `sm_tobor` | player |  | Become a robot | inferred from MasterOfTheXP's Be the Robot (myst build not read) |
| `sm_betherobot` | player |  | Become a robot | inferred from MasterOfTheXP's Be the Robot (myst build not read) |
| `sm_berobot` | player |  | Become a robot | inferred from MasterOfTheXP's Be the Robot (myst build not read) |

## Titan.TF - Destroy Buildings

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_destroy` | admin | `f` | Destroy Engineer buildings | inferred from DarthNinja's Destroy Engineer Buildings 1.2.0 |

## Admin Smite

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_smite` | admin | `f` | Slay with lightning | inferred (source not read) |

## Dev Cmds

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_devrefresh` | admin | owners | Refresh plugins (same as 'sm plugins refresh'). Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_round` | admin | owners | Executes 'mp_restartgame 1' to restart round. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_devcheats` | admin | owners | Toggles sv_cheats. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_logit` | admin | owners | <text> Logs specified text to 'sourcemod/logs/sm_logit.txt'. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_gametime` | admin | owners | Displays the GetGameTime() float. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_uptime` | admin | owners | Displays how long the server has been up. Maybe inaccurate if server hibernation is active. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_playtime` | admin | owners | Displays how long players have been playing on the server. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_changes` | admin | owners | Displays how many map changes have occurred. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_createent` | admin | owners | <classname> Creates and removes the entity classname, reports success. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_cv` | admin | owners | <cvar> [value] Get/Set cvar value without the notify flag. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_e` | admin | owners | <command> [args] Executes a cheat command. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_ccmd` | admin | owners | <#userid or name> <command> [args] Executes a client command on the target you specify. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_fcmd` | admin | owners | <#userid or name> <command> [args] Executes a fake client command on the target you specify. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_scmd` | admin | owners | Executes a server command. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_rngc` | admin | owners | <0-100> <command string> chance out of 100 to execute the command string, client command. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_rngf` | admin | owners | <0-100> <command string> chance out of 100 to execute the command string, fake client command. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_rngs` | admin | owners | <0-100> <command string> chance out of 100 to execute the command string, server command. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_views` | admin | owners | Saves your current position and eye angles. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_viewr` | admin | owners | Teleports you to the saved position and eye angles. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_devpos` | admin | owners | Displays your position vector. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_aimpos` | admin | owners | Displays the position vector where your crosshair is aiming. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_setang` | admin | owners | <#userid or name> <vector ang> Teleport someone to the x y z angles vector specified. Place ? to ignore an XYZ vector and use the targets current value. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_setpos` | admin | owners | <#userid or name> <vector pos> Teleport someone to the x y z origin vector specified. Place ? to ignore an XYZ vector and use the targets current value. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_bringents` | admin | owners | <classname> [distance] Teleport specified entities by classname to around the player. e.g. sm_bringents weapon_rifle. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_tele` | admin | owners | <#userid or name> [x y z vector pos] Teleport specified targets to aim location or to the x y z origin vector specified. Place ? to ignore an XYZ vector and use the targets current value. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_tel` | admin | owners | <vector pos> [vector ang] Teleport yourself to the x y z vector specified. Place ? to ignore an XYZ vector and use the targets current value. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_range` | admin | owners | [entity] Shows how far away an object is that you're aiming at, or optional arg to specify an entity index. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_devnear` | admin | owners | Lists all nearby entities within the specified range. Usage: sm_devnear [range]. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_dist` | admin | owners | Enter twice to measure distance between the origins you stand on. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_distdir` | admin | owners | Get distance between you and end point of direction you are looking at (considering collision). Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_distfloor` | admin | owners | Get distance between you and floor below you (considering collision). Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_distroof` | admin | owners | Get distance between you and roof above your head (considering collision). Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_size` | admin | owners | Get sizes (Width, Length, Height) of your player. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_sizee` | admin | owners | Get sizes (Width, Length, Height) of the entity you are looking at. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_devdel` | admin | owners | Deletes the entity your crosshair is over. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_dele` | admin | owners | <entity> Deletes the entity you specify. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_delents` | admin | owners | <classname> Delete all the entities of a specific classname. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_ent` | admin | owners | Displays info about the entity your crosshair is over. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_ente` | admin | owners | <entity> Displays info about the entity you specify. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_addy` | admin | owners | Displays the entity address for the entity your crosshair is over. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_addye` | admin | owners | <entity> Displays the entity address for the entity you specify. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_vertex` | admin | owners | [entity] Displays vMaxs and vMins bounding box about the specified entity or aimed at entity. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_devbox` | admin | owners | [entity] Displays a beam box around the specified entity or aimed at entity for 10 seconds. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_find` | admin | owners | <classname> List entity indexes from the given classname. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_findname` | admin | owners | <targetname> List entity indexes from a partial targetname. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_count` | admin | owners | Displays a list of all spawned entity classnames and count. Optional sm_count <classname>. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_modlist` | admin | owners | Saves a list of all the models used on the current map to 'sourcemod/logs/models_<MAPNAME>.txt'. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_collision` | admin | owners | [entity] Toggles collision on the aimed entity or specified entity index. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_movetype` | admin | owners | [entity] Set the MoveType of an entity. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_anim` | admin | owners | [sequence] Show aimed entities animation sequence number until toggled again or your own if not aimed at entity. Optionally, it can set sequence. Checks every frame and reports changes. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_weapons` | admin | owners | [client index] Lists players weapons and indexes. Either yourself, or aim target or optional index via cmd args. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_wearables` | admin | owners | [client index] Lists players cosmetics indexes and definitions. Either yourself with no args, or aim target or optional index via cmd args. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_attachments` | admin | owners | [#userid or name] or [entity index] Displays a list of attachments on the specified clients. No args = self. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_viewmodel` | admin | owners | [#userid or name] returns a clients viewmodel entity index, or no args = self. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_delweps` | admin | owners | [#userid or name] delete weapons from targeted clients, or no args = self. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_getspeed` | admin | owners | <#userid or name> Get the speed of the specified clients. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_clients` | admin | owners | Lists client indexes/userids and some other data. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_users` | admin | owners | Prints the total amount of bots and clients who had connected and the last UserID to have connected. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_ice` | admin | owners | [entity] Freeze / unfreeze aim target or specified entity. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_damage` | admin | owners | <client index> Track damage info deal to this client or by this client. -1 or empty to track everybody. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_solid` | admin | owners | <flags> Returns the SolidType_t flags from a flag value. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_solidf` | admin | owners | <flags> Returns the SolidFlags_t flags from a flag value. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_dmg` | admin | owners | <flags> Returns the SDKHooks DamageType from a flag value. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_setdmg` | admin | owners | <target index> <damage amount> [damage type enum] [inflictor index] Deal damage to an entity. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_val` | admin | owners | <bit value> e.g: sm_val 1<<20. Returns: 1048576. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_bit` | admin | owners | <bit value> e.g: sm_bit 1048577. Returns: (1<<0); (1<<20). Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_hexcols` | admin | owners | Print a list of hex colors to chat. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_gamerules` | admin | owners | <prop> [value] Affects the gamerules proxy. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_devprop` | admin | owners | <prop> [value] Affects the entity you aim at. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_propent` | admin | owners | <entity> or <#userid or name> <prop> [val] Affects the specified entity. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_propself` | admin | owners | <prop> [value] Affects yourself. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_propi` | admin | owners | <prop> [value] Affects yourself. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_input` | admin | owners | <input> [param] [activator] [caller] Makes the entity you're aiming at accept an Input. Optionally give a param, e.g. sm_input color '255 0 0'. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_inputent` | admin | owners | <entity or targetname> <input> [param] [activator] [caller] Makes the specified entity accept an Input. Optionally give a param, e.g. sm_inputent 5 color '255 0 0'. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_inputme` | admin | owners | <input> [param] [activator] [caller] Makes you accept an entity Input. Optionally give a param, e.g. sm_inputme color '255 0 0'. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_output` | admin | owners | <output> Watches the specified output on the entity aimed at. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_outputent` | admin | owners | <entity> <output> Watches the specified entity and specified output. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_outputme` | admin | owners | <output> Watches the specified output on yourself. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_outputstop` | admin | owners | Stops watching all entity outputs. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_emit` | admin | owners | <sound path and filename> Plays a sound from your client. For testing sounds. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_listens` | admin | owners | Toggle to start/stop listening to sounds being played. Displays messages in chat to everyone. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_watchents` | admin | owners | Toggle to watch which entities are being spawned. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_newbot` | admin | owners | Create new bot client. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_part` | admin | owners | <name> Displays a particle you specify. Automatically removed after 5 seconds. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
| `sm_parti` | admin | owners | <name> Displays a particle where you are pointing. Automatically removed after 5 seconds. Owners only. | `game/server/plugins/sm_dev_cmds.sp` |
