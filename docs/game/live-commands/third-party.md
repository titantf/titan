<!-- Hand-made snapshot of the live server on 2026-12-21, not generated: see README.md in this folder. -->
# SourceMod, UMC and third-party plugins (live server)

No one holds root (`z`) on the game servers (titantf/titan#1312): the commands these plugins register with root show the flag that now reaches them, from `game/tf/addons/sourcemod/configs/admin_overrides.cfg` or (Building Hats) the plugin source.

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
| `sm_admin` | admin | `b` |  | alliedmodders/sourcemod 1.12 |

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
| `sm_rtv` | player |  |  | game/server/plugins/umc |
| `sm_rockthevote` | player |  |  | game/server/plugins/umc |

## Nominations

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_nominate` | player |  |  | game/server/plugins/umc |

## Trails Chroma

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_trail` | player |  | Trail menu | Nickelony/Trails-Chroma (2.4-era commit) |
| `sm_trails` | player |  | Trail menu | Nickelony/Trails-Chroma (2.4-era commit) |
| `sm_hide` | player |  | Hide other players' trails | Nickelony/Trails-Chroma (2.4-era commit) |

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
| `sm_pad` | player |  | Pad menu | Starblaster64/TF2-Engineer-Pads |
| `sm_pads` | player |  | Pad menu | Starblaster64/TF2-Engineer-Pads |
| `sm_padhelp` | player |  | Help | Starblaster64/TF2-Engineer-Pads |
| `sm_pad_help` | player |  | Help | Starblaster64/TF2-Engineer-Pads |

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
| `sm_buildinghats` | player |  | Turn building hats off / reroll | Pelipoika/Old-SourceMod-1.6-plugins (v2.0) |
| `sm_rerollhat` | player |  | Turn building hats off / reroll | Pelipoika/Old-SourceMod-1.6-plugins (v2.0) |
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
| `sm_pitch` | player |  |  | game/vendor/plugins-bytecode.json |
| `sm_setpitch` | admin |  |  | game/vendor/plugins-bytecode.json |

## Say Sounds (Hybrid Edition)

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_sound_ban` | admin | `d` |  | Gh0sty/SaysoundsHE 4.0.8 |
| `sm_sound_unban` | admin | `d` |  | Gh0sty/SaysoundsHE 4.0.8 |
| `sm_sound_reset` | admin | `b` |  | Gh0sty/SaysoundsHE 4.0.8 |
| `sm_admin_sounds` | admin | `b` |  | Gh0sty/SaysoundsHE 4.0.8 |
| `sm_karaoke` | admin | `b` |  | Gh0sty/SaysoundsHE 4.0.8 |
| `sm_all_sounds` | admin | `b` |  | Gh0sty/SaysoundsHE 4.0.8 |
| `sm_sound_list` | player |  | Sound list / menu | Gh0sty/SaysoundsHE 4.0.8 |
| `sm_sound_menu` | player |  | Sound list / menu | Gh0sty/SaysoundsHE 4.0.8 |

## [TF2] Driveable Vehicles

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_veh` | admin | none (everyone; limit with an override) | Spawn, menu, remove vehicles | BattlefieldDuck/TF2_DrivableVehicles 1.0 |
| `sm_vehicle` | admin | none (everyone; limit with an override) | Spawn, menu, remove vehicles | BattlefieldDuck/TF2_DrivableVehicles 1.0 |
| `sm_vehmenu` | admin | none (everyone; limit with an override) | Spawn, menu, remove vehicles | BattlefieldDuck/TF2_DrivableVehicles 1.0 |
| `sm_delveh` | admin | none (everyone; limit with an override) | Spawn, menu, remove vehicles | BattlefieldDuck/TF2_DrivableVehicles 1.0 |
| `sm_delvehall` | admin | none (everyone; limit with an override) | Spawn, menu, remove vehicles | BattlefieldDuck/TF2_DrivableVehicles 1.0 |

## Player Spawns

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_setspawn` | ? | unknown | Save or clear a spawn point | titan-server/setspawn.sp (its guard) |
| `sm_setplayerspawn` | ? | unknown | Save or clear a spawn point | titan-server/setspawn.sp (its guard) |
| `sm_clearspawn` | ? | unknown | Save or clear a spawn point | titan-server/setspawn.sp (its guard) |
| `sm_clearplayerspawn` | ? | unknown | Save or clear a spawn point | titan-server/setspawn.sp (its guard) |

## Titan.TF - Resize

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_resizeme` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
| `sm_body` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
| `sm_big` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
| `sm_resizemyhead` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
| `sm_head` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
| `sm_heads` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
| `sm_resizemytorso` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
| `sm_torso` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
| `sm_resizemyhands` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
| `sm_hands` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
| `sm_hand` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
| `sm_resetme` | admin | `t` | Resize yourself | configs/admin_overrides.cfg (may not be the full list) |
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
| `sm_t` | player |  | Say in trade chat | AlliedModders thread (name inferred from `/t`) |
| `sm_togglechat` | player |  | Hide or show trade chat | AlliedModders thread (inferred) |
| `sm_trade_gag` | admin | `j` |  | AlliedModders thread |
| `sm_trade_ungag` | admin | `j` |  | AlliedModders thread |

## List SourceMod Commands

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_listcmd` | player |  | Commands menu | shanapu/List-SourceMod-Commands 1.1 (server runs 1.0: inferred) |

## Titan.TF - Vote Mute/Silence

| Command | Type | Flag | Description | Source |
| --- | --- | --- | --- | --- |
| `sm_votemute` | player |  | Vote to mute | titan-players help menu (`say !votemute`); other commands unknown |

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
