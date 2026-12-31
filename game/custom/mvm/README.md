# Machine Attacks (MvM missions)

**Machine Attacks** is the Mann vs. Machine story campaign made by **redmyclan**. Titan runs the
**New Version** remakes of its 21 episode maps by **hamn** (titantf/titan#643), from hamn's
GameBanana pages. All credit for the maps and missions goes to the two of them and the Machine
Attacks team. The files here are kept as released, with LF line endings; only two upgrade files were
edited (`mvm_pu_engineer.txt`, `mvm_pu_demoman.txt`: one wrong attribute name each, titantf/titan#643).

The map and mission files in this folder belong to their authors and are not covered by the repo's
AGPL-3.0 licence. They are removed on request, by opening an issue on titantf/titan.

- `population/`: the 21 mission files (popfiles), one per map. They `#base` only the stock
  `robot_standard.pop` and `robot_giant.pop`. `game/server/setup.sh` installs them into
  `tf/scripts/population/` on every server, and `titan-mvm` picks a random mission of the current
  map from these and the stock popfiles. Players vote for another mission of the map with `/mission`
  (titantf/titan#683).
- `population-community/`: missions of the old Titan MvM servers' community maps (titantf/titan#59), by their
  original authors, with the templates they `#base`. Installed into the same folder. Missions that need
  the sigsegv extension, or that have a wave no robot can spawn for, are left out.
  `missions-pulled.txt` names the missions that `titan-mvm` never picks or offers, each with why (they crash, hang or
  stop in a wave, titantf/titan#708). It covers the old servers' missions in `tf/custom/titan-mvm-archive` too, which
  the game reads before a copy here.
  Newer community maps (titantf/titan#703) come from the Steam Workshop, with the missions their
  authors released there or on potato.tf ([ArchiveAssets](https://github.com/potato-tf/ArchiveAssets)).
  Dropped on 21 Dec under the owner's rule (no extremely early versions, broken maps or missions, or maps without
  screenshots): `mvm_refinery`, whose packed vscripts throw "wrong number of parameters" errors on every load (also
  reported on its Workshop page).
  30 community maps of the old servers have a newer version on TF2Maps or the Workshop (22 Dec, titantf/titan#703):
  they are in `game/server/rotations/mvm.txt` (two were renamed by their authors:
  `mvm_traumatic_b2a` is now `mvm_thunderstorm_rc13`, `mvm_zythe72hr_b4` is now `mvm_goldbend_b12`), with copies
  of the old version's missions under the new map name. `mvm_calico_rc2b` renamed the first tank path, so its
  copies start tanks on `tank_path_a_0`. Not copied: Chemical Ladybug (`mvm_autumnull_rc2`) and Advanced
  (`mvm_havana_b3`), which name a model or icon that only the old map file packs. FastDL has every new map and
  the 22 separate navigation meshes (the other 8 load the mesh packed in the map file), and all four MvM servers
  have had them in their map list since 22 Dec. 20 old versions left the rotation on 23 Dec, once bots had played
  every mission of the new ones. The old versions that the Memes vs Machines missions (`potato-memes/`) are made
  for stay, and so does `mvm_havana_b3` for its Advanced mission.
  Three left again on 22 Dec, when a load check on three servers found them broken (their missions are in
  `missions-pulled.txt`, the old versions stay): `mvm_estate_rc3` packs an empty navigation mesh, and the tank
  scripts of `mvm_akure_rc2a` and `mvm_autumnull_rc4a` fail on every load (the maps pack the tank extension
  library without its `.nut` name).
  All credit goes to the mappers and mission writers; the files are kept as released:
  - `mvm_bigsnow`: map by ALIEN31ITA ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=1587002624)), 3 missions.
    The Workshop page links the missions as a mega.nz download; the 3 here are the copies packed
    inside the Workshop map file (`scripts/population/`).
  - `mvm_charon_b11`: map by Sntr ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3474110476)),
    Crash Landing by ZombieF1ghter.
  - `mvm_derelict_rc4`: map by Sntr ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=737002136)),
    whose page names BlazingDiancie and Nuke as writers of its survival and expert missions (not used here);
    Blast Bevy by tabbyseraph, Spade Segregation by Fortune_Clover, and 2 more missions from potato.tf.
  - `mvm_new_zealand`: map by Fireshock and BigTrainWhistle ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3557330316)),
    Thunder Down Under by Fireshock.
  - `mvm_paradigm_rc6`: map by "the abstract concept of love" and E-Arkham
    ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3531674073)), Dendritic Destruction by Freyja.
  - `mvm_rustvalley_rc7a`: map by Sntr ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3555346141)),
    2 missions and `robot_rustvalley.pop` from potato.tf.
  - `mvm_scallops_rc11a`: map by Bazooks ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3215178726)),
    Seafood Slaughter by Conga Dispenser, and 3 more missions and `robot_scallops.pop` from potato.tf.
  - `mvm_snowpine_rc4_fix1`: map by Gian and UltimentM ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=1699389870));
    Permafrost Panic and Alpine Assault by Gian, Shattered Iceshard by CreatorForce, Raid Resort by zombie.
    The map file is potato.tf's copy (`mvm_snowpine_rc4_fix1.bsp` from ArchiveAssets), not the
    Workshop's `mvm_snowpine_rc4.bsp`.
  - `mvm_ventus_rc4a`: map by "the abstract concept of love"
    ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3556397782)), Beachside Blitz by Freyja.
  - `mvm_watermine_rc17`: map by Charlie, Andrew Xtreme, PDA Expert and Lumine
    ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=2503856863)), Hydrophobia by A+drew.
  Ten more missions came on 26 Dec out of map files we already had (titantf/titan#2082): their authors packed them in
  the map under names that the first import did not look for. Their robot lists `robot_space.pop`, `robot_midtown.pop`
  and `robot_gatebot_midtown.pop` come from the same map files.
  - `mvm_spacepost_rc1b` ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=1097782363)):
    Stellar Smash, Stardust Crusade, Wormhole Wreck and Outworld Oppression by Star Bright.
  - `mvm_condemned_b4a` ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3554323315)):
    Horde Horrors by BigfoolBeto, from missions by Slimeakku.
  - `mvm_doppler_b14` ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=1505860413)):
    Metallic Madness by Retrowave.
  - `mvm_midtown_b3` ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3534489773)):
    Streetlight Signal by Andrew Xtreme and Street Sweep by Slimeakku.
  - `mvm_sequoia_rc8` ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=1094987903)):
    Timber Takedown by Freyja.
  - `mvm_calico_rc2b` ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3549280896)):
    the normal mission by Tumby.
  21 more maps came on 24 Dec from GameBanana and the Workshop (titantf/titan#703), each with the missions that its
  page offers and that bots could play to the end. Missions that are the same as TF2's own stay out of this repo:
  23 missions of `mvm_coaltownxma`, `mvm_decoyxma`, `mvm_mannworksxma`, `mvm_rottenburg_night` and
  `mvm_rottenburgrainy` are only on the servers (`missions-archive.txt`).
  Changes to the released files: 37 lacked their last closing bracket (the game reads them without, the mission
  editor does not); the two robot lists of `mvm_moonworks` are `robot_giant_moonworks.pop` and
  `robot_standard_moonworks.pop`, so they do not replace TF2's; `#base ../robot_giant.pop` of the Lainos maps lost its
  `../`; three titans of `robots_lastresort.pop` named icons that exist nowhere and show TF2's giant icons; missions
  that ended in `_p` end in `_premium`. Left out because bots could not finish them:
  `mvm_hightower`, a 9-wave Damway mission, the second 30 wave level of Coaltown and Decoy XMA, the 30 waves of
  Mannworks XMA and three missions of `mvm_rottenburg_night`. Left out because the map lacks their robot spawns:
  two missions of `mvm_5gorge_cp` and the two hard ones of the first Adventure.
  - `mvm_30wave_of_the_dead`: map by redmyclan
    ([GameBanana](https://gamebanana.com/mods/74397)), 1 mission.
  - `mvm_5gorge_cp`: map by redmyclan
    ([GameBanana](https://gamebanana.com/mods/74398)), 3 missions.
  - `mvm_adventure_of_30wave_ep1`: map by redmyclan
    ([GameBanana](https://gamebanana.com/mods/74354)), 4 missions.
  - `mvm_adventure_of_30wave_ep2`: map by redmyclan
    ([GameBanana](https://gamebanana.com/mods/74355)), 6 missions.
  - `mvm_adventure_of_30wave_ep3`: map by redmyclan
    ([GameBanana](https://gamebanana.com/mods/74353)), 6 missions.
  - `mvm_adventure_of_30wave_ep4`: map by redmyclan
    ([GameBanana](https://gamebanana.com/mods/74356)), 6 missions.
  - `mvm_adventure_of_30wave_ep5`: map by redmyclan
    ([GameBanana](https://gamebanana.com/mods/74357)), 6 missions.
  - `mvm_coaltownxma`: map by redmyclan
    ([GameBanana](https://gamebanana.com/mods/74405)), 2 missions of 30 waves.
  - `mvm_damway`: map by "Dead. Just dead"
    ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=1812067494)), 1 mission.
  - `mvm_decoyxma`: map by redmyclan
    ([GameBanana](https://gamebanana.com/mods/74414)), 2 missions of 30 waves.
  - `mvm_killing_fortress2`: map by redmyclan
    ([GameBanana](https://gamebanana.com/mods/74429)), 1 mission.
  - `mvm_lainos_rc17`: map by Rufa and Kodua, with assets by Freyja and others
    ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3554508804)), 3 missions.
  - `mvm_lainoween_rc1`: map by Rufa and Kodua
    ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3594429113)), 3 missions.
  - `mvm_lastresort`: map by MikeMan232
    ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3557315654)), 1 mission and `robots_lastresort.pop`.
  - `mvm_mannworksxma`: map by redmyclan
    ([GameBanana](https://gamebanana.com/mods/74440)), TF2's own missions.
  - `mvm_moonworks`: map by Christian
    ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3804034257)), 1 mission; a Halloween version of TF2's Mannworks.
  - `mvm_nightport`: map by Mad Jack
    ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=2814738912)), 1 mission.
  - `mvm_roboscape`: map by BluSilver
    ([GameBanana](https://gamebanana.com/mods/74446)), 1 mission.
  - `mvm_rottenburg_night`: map by dragonxx, from Xi.Cynx's decompiled copy of TF2's Rottenburg
    ([GameBanana](https://gamebanana.com/mods/74460)), 1 of TF2's own missions.
  - `mvm_rottenburgrainy`: map by ISPuddy
    ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=1540680233)), TF2's own missions.
  - `mvm_snowwharf_b1`: map by PizzaShark
    ([Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3540045735)), 1 mission.
- `potato-memes/`: missions of the Memes vs Machines events of potato.tf and Moonlight MvM
  ([potato-tf/MemesAssets](https://github.com/potato-tf/MemesAssets), GPL-3.0, titantf/titan#962), only those
  that passed the #708 mission test and need no new client file. The pack's licence and the credits are in
  [potato-memes/README.md](potato-memes/README.md). `setup-potato-memes.sh` installs the folder as
  `tf/custom/potato-memes`, which the game reads before `tf/custom/titan-mvm-archive`, so these copies win.
- `mission-assets.txt`: every wave bar icon, warning sound and model the played missions name (with the
  templates they use and the files they `#base`), and where players get it: TF2, the `core` or `mode-mvm`
  pack, `potato-memes/content.txt`, the map's own bsp, or `mode-mvm-additions.txt` (files on
  FastDL from known sources). The `mode-mvm` pack build reads this list and the
  additions, so a file added to one of them is in the pack from its next build
  (`apps/server/scripts/build-content-manifest.ts`, titantf/titan#554). The Memes vs Machines files
  (546 MB) stay out of the pack: players get them per map from the FastDL.
  `bun run game:test` fails when a mission names a file the list lacks (titantf/titan#805); rewrite it with
  `scripts/game/mvm-assets-gen.ts`, which also fetches the additions for a pack build (`--fetch`).
- `mission-fixes.txt`: text fixes for the missions that only the old servers' archive has
  (`tf/custom/titan-mvm-archive`), such as a misspelt icon or a sound that no longer exists. `mission_archive.py`
  applies them when `setup.sh` or `mission-pull.sh` runs, and moves the archive's copies of files this repo has to
  `scripts/population.replaced`, so the repo's own play (titantf/titan#805).
- `item-names.txt`: item names that missions use and TF2 does not know, with the right one. `mission_archive.py`
  corrects them in the archive's missions, and `bun run game:test` fails when a mission here has one (titantf/titan#2370).
- Robot templates that missions `#base` and the old servers never had: `robot_randomguy.pop`,
  `robot_gatebot_randomguy.pop`, `robot_hole.pop` and `Lamiipop.pop` from
  [LazyPurple-MvM-Repository](https://github.com/keimer9778/LazyPurple-MvM-Repository), and `robots_chaos.pop` from
  [DuckyServersAssets](https://github.com/pongo1231/DuckyServersAssets) (MIT), cut down to the templates that
  missions here use. A few templates that exist nowhere were written for titan.tf; the files say which.
- `scripts/ma_pu/`: the upgrade stations that episodes 7 and 8 switch to, one per class. The maps
  name them (`SetCustomUpgradesFile`), so the server needs them in `tf/scripts/ma_pu/`. TF2 does not
  send that file to players and the maps do not pack it, so titan-mvm puts every file of
  `tf/scripts/ma_pu/` in the download list on Machine Attacks maps and players fetch them from the
  FastDL (titantf/titan#787). The game sends a bought upgrade as its place in the file and skips
  an entry with an unknown attribute, so a player with an older copy must see the same order: never
  insert, remove or move an entry, and add a new or repaired one at the end.
- `scripts/titan_upgrades/`: the extended upgrades for the other MvM maps (titantf/titan#1640), on where the server
  has `titan_mvm_extended_upgrades 1` (`TITAN_MVM_EXTENDED_UPGRADES` in `server.env`, on by default). `extended.txt` is kept by hand: TF2's own upgrades first, then the extra ones,
  with who can buy each. `bun run game:upgrades` writes `extended_<class>.txt` from it, the list a player's own game
  shows on the station's panel. The files have to be on the FastDL in `scripts/titan_upgrades/` before the switch goes
  on. Never insert, remove or move an entry: add new ones at the end. After a TF2 update that changes upgrades,
  `bun scripts/game/gen-mvm-upgrades.ts --check <path of TF2's tf folder>` says what differs; until it is
  repaired the maps have TF2's own list, and the log says so.
- Custom robot models, materials, icons (`ClassIcon`), sounds and particles of the missions: on every MvM map
  start `titan-mvm` (`mission-files.sp`) reads each popfile of the map and the ones they `#base`, finds every
  file they name that is custom on the server (loose in `tf/` or in a `tf/custom/` folder), with a model's
  parts and materials and a material's textures, and precaches the models and sounds (titantf/titan#890).
  The download list gets the files of the mission that the map starts with and of those somebody switched to
  on that server in the last 14 days, up to 60 files together (`mission-files-offer.sp`, titantf/titan#1690); a
  switch to another one adds its files for everyone who joins later. A map does not start by chance with a mission
  that brings more than 60 files of its own, unless all of its missions do; players can still switch to it. The server log names the count and one example of files a mission names that the
  server does not have. Players without the `mode-mvm` pack fetch them from the FastDL, if it has them.
- `scripts/soundscapes_*.txt`: the soundscapes of episodes 10 and 10b, installed into `tf/scripts/`.
- `map-cfg/` (with `TITAN_GAMEMODES=mvm`): x1000 on by default, off on Machine Attacks maps, which
  run with stock weapon stats (titantf/titan#590). `mvm_ma_ep13_3_v3.cfg` is hamn's own config of
  episode 13.
  Their configs also load `ma-weapon-bans` from titantf/Machine-Attacks (titantf/titan#1201) and name the server `<its name> - Machine Attacks`
  from `cfg/titan-ma-hostname.cfg`, which `setup.sh` writes from `TITAN_HOSTNAME` (titantf/titan#929); `server.cfg` puts the normal name back on every other map. `unload_gamemodes.cfg` runs on every map and
  keeps `sig_perf_sendprop_optimize` off, a memory leak of the sigsegv extension (titantf/titan#691).
  It lets players buy Explode on Ignite for the Gas Passer (`sig_mvm_upgrade_allow_explode_on_ignite`), which
  the config that ships with sigsegv turns off (titantf/titan#1712). That config also stops Halloween souls in MvM
  (`sig_mvm_no_halloween_souls`); titan-seasonal sets it on each map: 0 on Ghost Town and during Halloween, else 1
  (titantf/titan#4917).
  It also turns off the spells that episode 10b turns on (titantf/titan#643) and turns the grappling
  hook on for every map (titantf/titan#902): players equip it in the Action slot instead of a canteen,
  robots get it only from a popfile that names it.
- `Failed to init custom attributes!` with `Duplicate attribute definition index (4324)` in the server log is
  harmless (titantf/titan#1578). The sigsegv extension loads its 390 custom attributes
  (`gamedata/sigsegv/custom_attributes.txt`) at every map start. They stay loaded between maps, so the game refuses
  the second load at the first entry, 4324, and changes nothing. The load at every map start is needed: when Steam
  sends a new item list (`Applying new item schema` in the log), the game drops the custom attributes and that load
  puts them back. Another number or another error text is not this case: look into it.
- `map-cfg/koth_trainsawlaser.cfg` and `vscripts/titan_tsl_counter_guard.nut`: the map's kill counter
  registers its death handler again on every MvM wave or mission restart and never removes the old
  one, whose entity is gone, so each death logged a script error (titantf/titan#905). The guard
  runs the map's own cleanup on the old handlers. `setup-mvm-vscripts.sh` installs it.
- `map-cfg/mvm_decoyinvasion.cfg`, `map-cfg/mvm_open_v2.cfg` and `vscripts/titan_bomb_routes.nut`: the
  zones that close the routes not drawn were smaller than the walk areas there, so the bomb ignored
  the arrows (titantf/titan#3474). The script adds a wide zone of the same name at every
  round start. It writes no networked property: on a zone that crashes a server with rafmod (titantf/titan#4634).
- `mission-vscripts/`: map scripts that missions of `population-community/` start by name, such as fog, decoration
  or a spawn place (titantf/titan#3991). `setup.sh` puts them in `tf/scripts/vscripts`. They have their own licence.
- `configs/customvotes.cfg` (with `TITAN_GAMEMODES=mvm`): the `!votemoneyregen` vote of the old Machine
  Attacks servers.
- `cfg/comcycle.cfg` (with `TITAN_GAMEMODES=mvm`): the cash regen of the old Titan MvM servers,
  500 cash to every human every 10 seconds through the `cash` and `comcycle` hub plugins.
- `maps_translation/` (with `TITAN_GAMEMODES=mvm`): the English subtitles, shown by
  `game/server/plugins/translationhook.sp`. One file per map; each line is
  `"<targetname>_<hammer id>" "<text>"`, at most 220 bytes of text (what one HUD message holds);
  `\n` is a line break on screen and a space in chat. The ids are those of hamn's
  maps. The source is https://github.com/titantf/Machine-Attacks-Subtitles. Run `bun run balance:base`
  after a change: players see and change these lines on titan.tf (titantf/titan#1706).
- `ma-talk/` (with `TITAN_GAMEMODES=mvm`): shorter waits between the story lines, applied by
  `game/server/plugins/titan-matalk.sp` when a map loads (titantf/titan#715). See
  [ma-talk/README.md](ma-talk/README.md).
- `guide/` (with `TITAN_GAMEMODES=mvm`): what to do next on each Machine Attacks map, shown by titan-mvm to a
  team that is stuck and with `!hint` (titantf/titan#1603). See [guide/README.md](guide/README.md).
- The maps (`mvm_ma_ep1_3_v4` to `mvm_ma_ep16b_3_v6`) and their nav meshes are on the FastDL
  (`https://zeus.titan.tf/tf/maps/`) and come down on demand; `game/server/rotations/mvm.txt` is the
  ready MvM rotation. Episode 11's `healthbar11.nut` is inside the map, so it is not here.
  After a change to that rotation, build and publish the launcher's `maps-mvm` pack again (`apps/desktop/README.md`).
