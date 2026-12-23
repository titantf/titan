# Slender Fortress (titantf/titan#43)

The Slender Fortress mode of the x1000 Multi-Mod servers: how it is set up, and who made what it plays.

## On the servers

- Plugin: Slender Fortress Modified 1.8.0 Alpha 2.73d, built from `game/server/plugins/slender`
  (source, versions and what it needs: `game/server/plugins/slender/README.md`).
- Vote: the `Slender Fortress` group of `game/custom/hub/umc_mapcycle.txt` puts one `slender_` map in
  every end-of-map vote, and `!nominate` lists them all. The group holds the newest version of each
  `slender_` map on FastDL that has a nav file there (the bosses walk on it); `mapfetch.py` downloads the
  map and its nav when the vote picks it.
- Mode config: `game/custom/hub/map-cfg/slender/slender_.cfg` loads `disabled/slender/sf2` (and the
  archive's `sf2bots` and `sf-botslay`) on `slender_` maps; `unload_gamemodes.cfg` unloads them on every
  other map. The other files in that folder pick a map's boss pack (`sf2_boss_profile_pack`).
- Bosses: `game/tf/addons/sourcemod/configs/sf2` (242 bosses in 44 packs from Titan's old Slender
  Fortress server). A boss pack vote runs at the end of each `slender_` map.
- Downloads: maps, navs and boss files are on FastDL (the release `content-20261221-sf2` added the ones
  that were missing). On 21 Dec every file sf2.smx puts in the downloads table (its own and those of all 242
  boss profiles, about 4,500 that stock TF2 lacks) was on FastDL; profile entries for files that never
  existed were taken out. `scripts/game/sf2-profiles.test.ts` keeps the profile lists readable by the
  plugin (numbered 1..n, materials without extension). Titan Launcher has two packs:
  `mode-sf2` holds every file the plugin and the boss profiles name, `maps-slender` the `slender_` maps.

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

The other maps of the group come from Titan's old map library; their authors are named in the maps
themselves and on the map pages of titan.tf where known.

Not in the launcher pack `maps-slender` (`leaveOutMaps` in
`apps/server/src/services/content/mode-packs.ts`), because their GameBanana pages say to ask before
sharing them on other sites: `slender_assault_final` (gamebanana.com/mods/69059),
`slender_turbine_lz_b6b_fix1` (gamebanana.com/mods/69062) and `slender_his_world_a3`
(gamebanana.com/mods/69063). `slender_de_dust2_a1_fix1` is left out too: it may be the map at
gamebanana.com/mods/610584, which says the same. The servers still send these four to players who join.

### Boss packs

| Bosses (`configs/sf2/profiles/packs`) | Made by |
|---|---|
| Grunt, Suitor (`amnesia`, `pack4`), Simon (`cof`, `pack4`), Hell Knight (`doom`, `hellfire`), Slendyclaus, Trypophobia | Glubbable |
| Villar (`hitnrun`, `fame`) | Glubbable, Alphonse |
| Villager (`pack5`) | Lunar Republic Gaming |
| Killing Floor 2 bosses (`killingfloor`, `pack1`, `pack10`), the boxing bosses (`boxingring`), Jaraxxus, The Insanity, Snatcher, Queen Vanessa, Chris Walker, Dr. Trager, The Rake, The Neighbor, Blood Golem | Mentrillum |
| Hans Volter (Killing Floor 2) | Mentrillum, The Gaben |
| SCP-173, SCP-106, SCP-096 (`scp`, `statue`, `pack3`, `pack11`) | Mentrillum, Smokey |
| Containment Breach SCP-049 and MTF guards (`cb_*`) | JasperLee93, Simply Delicious |
| Frank Manera (`outlast`), the Mutant (Paranoia 2) | The Gaben |
| Rage Sniper (`fame`, `pack20`, `boxingring`) | Mentrillum |
| Tinky Winky, the Smileys (`pack24`), Shrek (`swamp`, `pack7`) | Astolfo Alter |
| Paranoia (`classic`, `pack9`, `fame`) | Omi-Box, Astolfo Alter |
| Bill Cipher (`pack21`) | Lunar Republic Gaming, Nameless |
| Cartoon Cat, Flesher, D0g, Horseless Headless Horsemann (`pack21`, `fame`), Bulldozer, Skulldozer, Handsome Jack (`pack17`), Team Killer, Lewis Pepper | Nameless |
| Fiddlesticks, Sett, Jhin, Memphis Tennessee (`pack22`, `pack23`, `boxingring`) | Diviously |
| Armless (`pack20`) | Mentrillum |

Bosses not listed here came with Titan's old Slender Fortress server (the Mentrillum 1.6.03 setup and
community packs); their profiles do not name an author.
