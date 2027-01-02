# Slender Fortress (titantf/titan#43)

The Slender Fortress mode of the x1000 Multi-Mod servers: how it is set up, and who made what it plays.

## On the servers

- Plugin: Slender Fortress Modified 1.8.0 Alpha 2.73d with our changes, built from our fork
  [titantf/Slender-Fortress-Modified-Versions](https://github.com/titantf/Slender-Fortress-Modified-Versions)
  (branch `titan`) at the commit in `game/server/plugins/slender/fork.env`. Versions, how to change the
  plugin and what it needs: `game/server/plugins/slender/README.md`.
- Vote: the `Slender Fortress` group of `game/custom/hub/umc_mapcycle.txt` puts one `slender_` map in
  every end-of-map vote (`maps_invote`; where a map pool runs, the options come from
  `umc_mapcycle.txt.own` on the server), and `!nominate` lists them all. The group holds 62 maps: the newest version of each
  `slender_` map on FastDL whose nav file covers the map (the bosses walk on it); `mapfetch.py` downloads the
  map and its nav when the vote picks it.
- Mode config: `game/custom/hub/map-cfg/slender/slender_.cfg` loads `disabled/slender/sf2` (and the
  archive's `sf2bots` and `sf-botslay`) on `slender_` maps; `unload_gamemodes.cfg` unloads them on every
  other map. The other files in that folder pick a map's boss pack (`sf2_boss_profile_pack`).
- Bots: TF2's own bots fill the rounds and `sf2bots` leads them to the pages, but neither sees a boss (`sf2bots` looks for
  `monster_generic`, the bosses are `base_npc`). So `titan-autoplay` walks for a bot while a boss is near
  (`titan_slender_bots_flee`, on by default, #6319). A bot that
  gets no route, or hangs on the way, runs to the open spot nearby that is furthest from the boss. Test:
  `game/tests/slender-maps.sh flee`.
- Pages for the players (#7068): while a player is in the round, all bots together take at most a quarter of the pages
  (rounded down, `sf2_bot_page_share`) and never the last one. With only bots left there is no limit. `logs/sf2` says when a
  bot took a page and when they stop. Test: `game/tests/slender-pages.sh`.
- Bosses: `game/tf/addons/sourcemod/configs/sf2` (237 boss profiles, 163 different bosses, in 43 packs: Titan's old Slender
  Fortress server, and the Easter Bunny ("Bunny Man" in game) of the older wiki, `bunny` in `pack4`). A boss pack vote runs once on each `slender_` map: when a player types `rtv`, else 6 minutes before the map ends.
  Without a voted pack a map plays the `core` pack only (`sf2_boss_profile_pack_default ""`): a new player waits for each boss file (#3447). `titan-server` runs after the map's config, so it must not set this one.
  Rock the vote waits until that vote is over (#3124).
  A map with a boss pack of its own keeps that pack, also when another one won the vote; the chat says so when its first round starts (#3035). Dr. Trager is in `core` too, so his ticket works on every map (#2435), except on a boxing map: those have their own bosses, so it is refused and kept there (#4302).
  Every round has another boss, drawn from the loaded packs (`sf2_newbossround_interval 1`). A map made for one boss
  (`sf2_boss_main` in the map or its config) starts with him (#4343).
- Fog: a map keeps its own, whatever theme or weather is on (New Year, Christmas week, a Weather Machine, `sm_theme`,
  `sm_weather`). The plugin takes how far a boss sees a player, and a player a boss, from the end of the fog that
  player has. Sky, light, colours and what falls still change (`Fog_MapKeeps` in `titan-seasonal/weather_fog.sp`).
- The server's own disk: `setup-slender.sh` puts the boss models and the mode's own overlays and sounds of
  `game/server/slender-files.txt` (313 files, 54 MB) in `tf/`. A boss without its model on the server does not walk
  or attack (#1289); its materials and sounds stay on FastDL only.
- Extension: CBaseNPC 1.15.4.130 from titantf/CBaseNPC, on where `/etc/titan/server.env` has `TITAN_CBASENPC=1` (a new
  server's file has it). `sf2bots` and `sf-botslay` come from a running server: `game/server/NEW-SERVER.md`.
- Downloads: maps, navs and boss files are on FastDL (the release `content-20261221-sf2` added the ones
  that were missing). On 21 Dec every file sf2.smx puts in the downloads table (its own and those of all 242
  boss profiles, about 4,500 that stock TF2 lacks) was on FastDL; profile entries for files that never
  existed were taken out. `scripts/game/sf2-profiles.test.ts` keeps the profile lists readable by the
  plugin (numbered 1..n, materials without extension). It also checks that a pack file is one boss and
  that a boss's helpers (`companions`) are in its own pack or in `core`. The profiles must have the layout of
  plugin 1.8 (`attacks`, `animations` with `name`, sounds with `paths`): of the older 1.6 layout the plugin reads
  no attack, animation or sound, without an error. `scripts/game/sf2-profile-keys.test.ts` checks the names. Two materials that never existed
  have a stand-in made by titan.tf (release `content-20261226-slender-materials`): Slowerno's hammer and a
  small part of Foxy. Nine textures that materials name and nobody ever shipped (release `content-20261227-slender-textures`,
  #2897): five are copies of the same texture of a sister model (Flandre, Sawrunner, Slowerno, Argonite Magician), four are
  plain ones made by titan.tf (Freddy Krueger's hat, Death Egg Robo, Cartoon Cat). Two materials that came with no
  download of their boss, the gun of the MTF team and the torn end of the Zombie Scientist, show a plain metal and raw flesh
  of the game (release `content-20270102-slender-materials`). A player without the
  launcher gets only what the boss file lists, so list every texture the materials name too, `shared` folders included
  (#3710). Titan Launcher has two packs:
  `mode-sf2` holds every file the plugin and the boss profiles name, `maps-slender` the `slender_` maps.
- Large boss sounds are MS ADPCM `.wav` files, a quarter of the size of plain ones, with `_adpcm` in the name (release
  `content-20261230-slender-sounds-small`, #5840). A loop needs a `cue ` mark in the file, and it must be at the start:
  TF2 reads a later one wrongly in ADPCM. So sounds that loop from a later point stay plain `.wav`.
- Tinky Winky and Slendytubbie came with models that take their movements from files that never came with them, so both slid
  over the map with stiff legs (#4300). Their copies in `models/titan/sf2` (release `content-20261228-slendytubbies-walk`)
  take them from TF2's own `models/humans/male_shared.mdl`; nothing else in the models differs.
- Three maps have a prop whose model nobody ever shipped, two a wall texture. `titan-server/mapprops.sp` takes the prop out
  (Fright Yard's gets the copy the map packs) and offers the texture (release `content-20261228-slender-pink`, #3709).
  Five maps name seven more materials that nobody ever shipped (small text files by titan.tf that point to textures of the
  game or of the map, release `content-20261228-slender-maps`), and Egypt Mansion names a sky that does not exist (#4200).
  Atomics has no target for the exit pads of its arena; `mapprops.sp` adds it (#4344).
  Atomics and Toy Fort name a sound and a picture that other maps pack (release `content-20261229-slender-sounds`). The
  wall pictures of Zombie Mall and the flowers of Krusty Krab that nobody has go, and two sounds that nobody has become
  one of the game (`titan-server/mapsounds.sp`, #5370).
- The same lists serve the Zombie Mod and Super Zombie Fortress maps (#5377, #5378): the props of `zm_goneship` and the
  textures of ten maps come as files that other maps pack, or as small stand-ins by titan.tf (release
  `content-20261229-zombie-maps`). Two pistols, coloured packs, one sky and twelve sounds become ones of the game or the map.
- And the trade, deathrun, prop hunt, jailbreak, orange and deathmatch maps (#5401, #5402, #5403): 192 files for 48 maps (release
  `content-20261230-other-maps`), hats and tools that the game renamed get their name of today, and sprites and wall
  stickers that nobody has go.

## Credits

Names as given on the Slender Fortress Modified wiki
(github.com/Mentrillum/Slender-Fortress-Modified-Versions/wiki, "Special Thanks" and the download lists).

Plugin: KitRifty (Slender Fortress), Kenzzer (the 1.5.0 base), Mentrillum (Modified Versions), with The
Gaben, Demon Hamster Eating my Waffles, Spook, Chillax and Cally3D. Slender concept, static sounds and
ambient music by Mark J. Hadley (AgentParsec); default intro music by Marc Steene; page models by
Jason278. CBaseNPC by TF2-DMB, CollisionHook by voided, More Colors by Dr. McKay.

### Maps in the vote

| Map | Made by |
|---|---|
| `slender_aquatica_classic3`, `slender_offices_r2`, `slender_phoenix_v2` | Diviously (Offices original by MixMakMax, ambience by Spook; Aquatica optimisation by Rorek) |
| `slender_arizona_b1` | Glubbable (as named by its Workshop port); Halloween edit by Rorek, Purple |
| `slender_assault_final` | Lari Muuriaisniemi, GroundSnake; fixes by Demon Hamster Eating my Wafflez |
| `slender_badlands_survive_v3`, `slender_well_a6` | Edits of Valve's maps; the author is not named |
| `slender_bloodwood_r2`, `slender_dustbowl_b2a`, `slender_hydro_b3`, `slender_mansion_b3b` | Glubbable (as named by their Workshop ports) |
| `slender_boxing_ring_v3a` | Demon Hamster Eating my Wafflez, Mentrillum, The Gaben |
| `slender_broken_v2` | Red Fox, Mentrillum |
| `slender_desecration_b2a` | Rorek, Purple |
| `slender_frost_run_classic3`, `slender_lockers_b7a`, `slender_sector_six_b2c` | Glubbable |
| `slender_his_world_a3` | Doomblade3890 |
| `slender_newfnaf3_b2_demonhamster`, `slender_zombie_mall_a2_demonhamster` | Demon Hamster Eating my Wafflez (edits) |
| `slender_turbine_lz_b6b_fix1` | Flobster, LZ; fixes by Demon Hamster Eating my Wafflez |
| `slender_atomics_b5`, `slender_cellars_b4c`, `slender_forgotten_tomb_b2c`, `slender_frost_run_b4d`, `slender_gutters_b2c`, `slender_lobbys_b2`, `slender_storage_zero_b2`, `slender_weepers_b3b` | Glubbable (named in the maps) |
| `slender_alpha_complex_b1b`, `slender_claustrophobia_b2` | Glubbable |
| `slender_noexit_b2c` | Glubbable (remake); the original by Narry Gewman |
| `slender_monophobia_reborn_b1b` | Alphonse, Glubbable |
| `slender_abandoned_b3a`, `slender_elementary_b2d`, `slender_scp_087_b_v3b`, `slender_the_ward_b2` | Glubbable, Simply Delicious |
| `slender_hellfire_b1c`, `slender_the_abyss_r1e` | Simply Delicious (named in the maps); Hellfire with Glubbable |
| `slender_containmentbreach_v2a`, `slender_underground_r1a` | Simply Delicious (playing area, named in the maps) |
| `slender_manor_final1` | burnout6010 |
| `slender_4way_v3_fix` | Quenquent (named in the map) |
| `slender_fiveroundsatfreddys_b5`, `slender_return_to_freddys_b3`, `slender_hospice_b6a`, `slender_swamp_v4` | The author is not named |

The names of the last 26 maps come from the older wiki (github.com/Kenzzer/Slender-Fortress-New-Versions/wiki, titantf/titan#1730)
and from the maps themselves.

The other maps of the group come from Titan's old map library; their authors are named in the maps
themselves and on the map pages of titan.tf where known.

Not in the launcher pack `maps-slender` (`leaveOutMaps` in
`apps/server/src/services/content/mode-packs.ts`), because their GameBanana pages say to ask before
sharing them on other sites: `slender_assault_final` (gamebanana.com/mods/69059),
`slender_turbine_lz_b6b_fix1` (gamebanana.com/mods/69062) and `slender_his_world_a3`
(gamebanana.com/mods/69063). `slender_de_dust2_a1_fix1` is left out too: it may be the map at
gamebanana.com/mods/610584, which says the same. The servers still send these four to players who join.

### Boss packs

Players see which bosses each pack has on the Game modes page of the docs. That table is made from the profiles by
`bun run docs:gen` (`scripts/game/docs-gen-slender.ts`), and a test fails when it is old.

| Bosses (`configs/sf2/profiles/packs`) | Made by |
|---|---|
| Grunt (`amnesia`, `classic`), Simon (`classic`, `cof`, `pack4`), Hell Knight (`doom`, `hellfire`), Trypophobia | Glubbable |
| Suitor (`amnesia`, `classic`, `pack4`) | Glubbable, Trist |
| Slendyclaws | Glubbable, Alphonse |
| Villar (`hitnrun`, `pack5`) | Glubbable, Alphonse |
| Bunny Man, the Easter Bunny (`pack4`) | Glubbable; model rerigged by Alphonse |
| Villager (`pack5`) | Lunar Republic Gaming; animated by LuigiMario |
| Killing Floor 2 bosses (`killingfloor`, `pack1`, `pack10`), the boxing bosses (`boxingring`), Jaraxxus, The Insanity, Snatcher, Queen Vanessa, Chris Walker, Dr. Trager, The Rake, The Neighbor, Blood Golem | Mentrillum |
| Hans Volter (Killing Floor 2) | Mentrillum, The Gaben |
| SCP-173, SCP-106, SCP-096 (`scp`, `statue`, `pack3`, `pack11`) | Mentrillum, Smokey |
| Containment Breach SCP-049 and MTF guards (`cb_*`) | JasperLee93, Simply Delicious |
| Frank Manera (`outlast`), the Mutant (Paranoia 2) | The Gaben |
| Rage Sniper (`pack20`, `boxingring`) | Mentrillum |
| Tinky Winky, the Smileys (`pack22`, `pack24`), Shrek (`swamp`, `pack7`) | Astolfo Alter |
| Paranoia (`classic`, `pack9`) | Omi-Box, Astolfo Alter |
| Bill Cipher (`pack21`) | Lunar Republic Gaming, Nameless |
| Cartoon Cat, Flesher, D0g, Horseless Headless Horsemann (`pack21`), Bulldozer, Skulldozer, Handsome Jack (`pack17`), Team Killer, Lewis Pepper | Nameless |
| Fiddlesticks, Sett, Jhin, Memphis Tennessee (`pack22`, `pack23`, `boxingring`) | Diviously |
| Armless (`pack20`) | Mentrillum |

Who made or ported the models and sounds, as named on GameBanana and the Steam Workshop:

| Files | Made or ported by |
|---|---|
| Grunt, Suitor and Justine from Amnesia (`predatorcz/amnesia`) | Predator CZ |
| SCP-049 and the MTF guard | vinrax |
| The Five Nights at Freddy's 1 and 2 characters | i6nis |
| Bulldozer | MARK2580 |
| Astolfo plushie | Coda, Kitani |
| SCP-087-B models | LLFredbear0345LL (now Mentrillum) |
| Villar, Deathclaw | Glubbable |
| Corrupted Jessie, Sawrunner | Painkiller_76 |
| Corrupted Woody Deluxe | White Bear |
| Crimson Mutant | Scooty Booty Sauce |
| BEN Drowned | Chillax |
| The Shrek bosses (`swamp`) | Creeps |

The folder names in the pack name more of them: Alphonse, Diviously, LLFredbear, Mentrillum, Nameless,
Noobis, Omi-Box, Painkiller_76, The Gaben, The_Sniper_9, Trevor Henderson (Cartoon Cat) and `vince_sf`.

Not in the launcher pack `mode-sf2` (`leaveOut` in `mode-packs.ts`): the 32 files under
`models/predatorcz/amnesia` and `materials/models/predatorcz/amnesia`. Predator CZ's page
(steamcommunity.com/sharedfiles/filedetails/?id=160134938) forbids sharing them outside the Steam
Workshop. An author who wants a file out of the pack gets it out at once.

Bosses not listed here came with Titan's old Slender Fortress server (the Mentrillum 1.6.03 setup and
community packs); their profiles do not name an author.
