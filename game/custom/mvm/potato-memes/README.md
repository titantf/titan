# Memes vs Machines missions (potato.tf)

Missions from the **Memes vs Machines** events of Potato's MvM servers (potato.tf) and Moonlight
MvM, taken from [potato-tf/MemesAssets](https://github.com/potato-tf/MemesAssets) at commit
[`2ae979c`](https://github.com/potato-tf/MemesAssets/tree/2ae979c3a537f72d52f7e1a712604991dc79f3fb)
(titantf/titan#962). All credit goes to the mission writers below, to Potato and to Moonlight.

These files are under the **GNU GPL v3** ([LICENSE](LICENSE), the pack's own licence), not the repo's
AGPL-3.0 licence. The source is the repo linked above. They are removed on request, by opening an
issue on titantf/titan.

## What is here

Only missions that played every wave to the end on a copy of the live MvM server (the #708 mission
test, 20 Dec 2026). The first 13 need no file the players lack: their maps are already on the servers and
their popfiles name only stock models, sounds and icons. The other 19 (batch 2) bring their own maps,
icons, models, sounds and upgrade lists: [content.txt](content.txt) lists every such file with its git
blob hash and source commit, and all of them are on the FastDL (release `content-20261221-potato-memes`).
The last 2 (Oxidize) play on `mvm_oxidize_rr18`, whose map went up as release `content-20261221-oxidize-rr18`.
Players download only the files of the missions in play on the map they join (`titan-mvm/mission-files-offer.sp`,
titantf/titan#1690), and that map's upgrade lists (`game/server/plugins/map-downloads.sp`).

| Mission | Map | Written by |
|---|---|---|
| Stacked Deck | `mvm_area_52_rc3` | not named in the file |
| Chili Sabotage | `mvm_hideout_b3` | CreatorForce |
| Float WTF Mk Two F | `mvm_isolation_rc3` | not named in the file |
| Power Palooza | `mvm_meltdown_rc5` | Ultimaximus (Operation Starched Silliness, 2021), potato.tf fix |
| Extended Deadline | `mvm_sequoia_rc4` | Crinitus, precache plugin by JugadorXEI |
| TF2wood | `mvm_sequoia_rc4` | not named in the file |
| Shadows | `mvm_shadows_b3` | not named in the file |
| Circuit Board Torture | `mvm_sharp_rc9` | CreatorForce, ColonelBarrage, Herple Nerp |
| Mayfield Heights | `mvm_silentsky_rc4` | Crinitus |
| Pisses on the Moon | `mvm_spacepost_rc1` | UltimentM, precache plugin by JugadorXEI |
| Pepper Boys | `mvm_trainyard_rc3d` | HeRp-A-dErP-a-NErp |
| Bison Barrage | `mvm_waterfront_rc3` | theAgamer11 |
| Dihydrogen Monoxide | `mvm_waterfront_rc3` | not named in the file |
| Miss.io.n | `mvm_4_5_3_15_25_a42` | CreatorForce (waves 1-2), Colonel (waves 3-7), Lua by Royal |
| Freedom Park | `mvm_bigrock` | Tindall Berry |
| Single Soldier Robot | `mvm_coaltown` | not named in the file |
| Hexerfixation | `mvm_coastrock_rc3` | Hexalina |
| Bump in the Night | `mvm_decay_rc1a` | PDA Expert |
| Terminal Stupidity | `mvm_faztown` | not named in the file (map by Sntr) |
| Bogos Binted | `mvm_kelly_rc1b` | Tindall Berry |
| Hunting Season | `mvm_maplehill_rc1` | not named in the file, scripts by Nopey |
| Sensational Syrup | `mvm_maplehill_rc1` | Seelpit |
| Petrolleum Pandemonium | `mvm_oilrig_rc5d` | trollge |
| Return to Monke | `mvm_quetzal_rc5` | Tindall Berry |
| Roguelikemod | `mvm_rottenburg` | not named in the file |
| Ujealous | `mvm_rustvalley_rc4` | the fat |
| Trash | `mvm_sequoia_rc4` | not named in the file |
| Probably Not a Problem | `mvm_silentsky_rc4` | PDA Expert |
| Collateral Damage | `mvm_skangus_rc9` | not named in the file |
| Donacdum | `mvm_teien_rc6` | Tindall Berry |
| Something on the Air | `mvm_transmission` | not named in the file |
| Deluge Dirge | `mvm_ventus_b6` | UltimentM |
| Garden Warfare | `mvm_oxidize_rr18` | Herple Nerp |
| There Is No Meme | `mvm_oxidize_rr18` | not named in the file |

Notes:

- `robot_giant_potato.pop` and `robot_potm_potato.pop` are the pack's `robot_giant.pop` and
  `robot_potm.pop`, renamed so they never replace TF2's stock `robot_giant.pop` or the older
  `robot_potm.pop` of `population-community/`. The missions' `#base` lines follow the new names. That
  is the only change; the files are otherwise as released (line endings LF). Batch 2 renames the same
  way `birdy_blimp`, `decay_ducks`, `robot_moonlight_nai`, `robot_radiobot_lower`, `robot_radiobot_upper`,
  `robot_transmission` and (for Garden Warfare) `robot_pvz` (each now `<name>_potato.pop`).
- Batch 2 changes: Miss.io.n's `#base squidgame.pop` and Trash's `CustomUpgradesFile "mvm_upgrades_trash2.txt"`
  are commented out, as the pack has neither file (Trash keeps the stock upgrades). Roguelikemod is the
  pack's `mvm_rottenburg_advanced2_roguelikemod.pop`, renamed to `mvm_<map>_<difficulty>_<mission>.pop`
  (titantf/titan#1151). The scripts in `scripts/` (VScript, Lua, upgrade lists) are as released,
  but for the next note.
  Trash and Donacdum have the same names as older copies in `population-community/`; these win.
- Hunting Season's scripts (`fun.nut`, `pro_demoknight.nut`, `nopey_lib/nopey_lib.nut`) no longer listen to chat: they gave
  their author, by Steam ID, commands over every player and robot. Their list of players who die on the spot is empty.
- The Single Soldier Robot (`mvm_coaltown_exp_single_soldier_robot`) sends its groups of 50 and 30 robots
  in groups of 10: 50 at once do not fit on a server with 32 places next to the players (titantf/titan#2195).
- Chat texts: Petrolleum Pandemonium (`mvm_oilrig_rc5d`) no longer threatens a ban from another Discord
  server or asks players to install its sounds by hand (they download by themselves), and a colour tag
  that hid the end of a line in The Single Soldier Robot is closed.
- Extended Deadline and Mayfield Heights show two missing-texture robot icons on purpose (a joke of
  the missions).
- Something on the Air no longer places its 23 faceless figures ("viewers") in front of the televisions, and players do
  not download them: their models have no animation, so each one stood with its arms straight out (titantf/titan#5718).
- Power Palooza spawns map props through the sigsegv extension (`PointTemplates`), which the MvM
  servers load.
- A few batch 2 missions name icons, models or sounds the pack itself lacks (the #805 check found 35 in
  Something on the Air, 16 in Hunting Season, fewer in the others). Those show as missing textures or play
  no sound, as they would anywhere else.

`game/server/setup.sh` installs this folder as `tf/custom/potato-memes`. The game reads `tf/custom`
folders in name order before `tf/scripts/population`, so these copies win over the older ones in
`tf/custom/titan-mvm-archive` and `population-community/`.

`game/server/setup-potato-memes.sh` also fetches the files of content.txt from the FastDL into that folder
(each checked against its blob hash) and writes the per-map list `map-downloads.smx` reads.

Missions of the pack that failed the test are listed with the reason on titantf/titan#962. Until 21 Dec
2026 the FastDL held a Git LFS pointer as `maps/mvm_oxidize_rr18.bsp.bz2`; it now holds the real map (blob
`8a7908ef`, the sha256 the pointer named), so the two Oxidize missions are in.
