# Fort Fortune art credits

Every picture in this folder comes from Team Fortress 2's own game files. Team
Fortress 2 art is by Valve Corporation, used as fan content under Valve's
content guidelines; titan.tf is not affiliated with or endorsed by Valve.
No picture here was drawn by AI.

Game files: `Team Fortress 2/tf/tf2_textures_dir.vpk` (textures) and
`tf2_misc_dir.vpk` (models), read with srctools. Maps are the `.bsp` files in
`tf/maps/`. The landmark renders were made with the shared titan-tf2-render
pipeline (Blender 4.5 with the SourceIO add-on): the map's own brushes, props
and textures, cut to a box, lit in the backpack icon style.

## Reel symbols (`symbols/`)

| File | What it is | Source |
| --- | --- | --- |
| `coin.webp` | Silver Summer 2015 operation coin backpack icon | `materials/backpack/player/items/crafting/coin_summer2015_silver_large.vtf` |
| `australium.webp` | Gold Summer 2015 operation coin backpack icon | `materials/backpack/player/items/crafting/coin_summer2015_gold_large.vtf` |
| `rocket.webp` | Rocket Launcher backpack icon | `materials/backpack/weapons/w_models/w_rocketlauncher_large.vtf` |
| `knife.webp` | Knife backpack icon | `materials/backpack/weapons/w_models/w_knife_large.vtf` |
| `uber.webp` | Mann vs. Machine Ubercharge canteen backpack icon | `materials/backpack/player/items/mvm_loot/all_class/mvm_flask_uber_large.vtf` |
| `sandvich.webp` | Sandvich backpack icon | `materials/backpack/weapons/c_models/c_sandwich/c_sandwich_large.vtf` |

## Raid crate

| File | What it is | Source |
| --- | --- | --- |
| `crate.webp` | Mann Co. Supply Crate backpack icon | `materials/backpack/player/items/crafting/crate_large.vtf` |

## Effects (`fx/`)

| File | What it is | Source |
| --- | --- | --- |
| `explosion-8x8.webp` | Explosion flipbook, 8 by 8 frames | `materials/effects/explosion/topsprite256_cg0.vtf` |
| `smoke-8x1.webp` | Lit smoke flipbook | `materials/effects/smokelit/smokelit.vtf` |
| `embers.webp` | Fire embers (additive light turned into alpha) | `materials/effects/fire_embers1.vtf` |
| `puff.webp` | Fireball puff | `materials/effects/fireball.vtf` |
| `sapper.webp` | Sapper backpack icon | `materials/backpack/weapons/w_models/w_sapper_large.vtf` |
| `blueprints.webp` | Engineer blueprints backpack icon | `materials/backpack/player/items/engineer/fwk_engineer_blueprints_large.vtf` |
| `toolbox.webp` | Construction kit backpack icon | `materials/backpack/player/items/crafting/construction_kit_large.vtf` |

The blueprint look of an unbuilt landmark (`*-plan.webp`) uses the Engineer's
`materials/models/buildables/sentry1/blueprint_build.vtf` paper. The scorch on a
hit landmark (`*-hit.webp`) uses `materials/decals/scorch1model.vtf`.

## Skies (`sky/`)

Each map's own 2D skybox, its four side faces joined into one strip.

| File | Source |
| --- | --- |
| `2fort.webp` | `materials/skybox/sky_tf2_04side.vtf` (and its mirror image) |
| `well.webp` | `materials/skybox/sky_well_01{ft,rt,bk,lf}.vtf` |
| `granary.webp` | `materials/skybox/sky_granary_01{ft,rt,bk,lf}.vtf` |
| `badwater.webp` | `materials/skybox/sky_hydro_01{ft,rt,bk,lf}.vtf` |
| `gravelpit.webp` | `materials/skybox/sky_gravel_01{ft,rt,bk,lf}.vtf` |

## Ground (`ground/`)

The base texture of each map's main ground material.

| File | Source material |
| --- | --- |
| `2fort.webp` | `materials/nature/blendgroundtograss001.vmt` (`$basetexture2`) |
| `well.webp` | `materials/nature/blendgroundtograss001b.vmt` (`$basetexture2`) |
| `granary.webp` | `materials/nature/blendgrassground001.vmt` (`$basetexture`) |
| `badwater.webp` | `materials/nature/blendgroundtogravel005.vmt` (`$basetexture`) |
| `gravelpit.webp` | `materials/nature/gravelground001.vmt` (`$basetexture`) |

## Landmarks (`maps/<map>/`)

Each landmark is a part of the real map, rendered from that map's own world
geometry and prop models. Every landmark has three files: `<id>.webp` (built),
`<id>-plan.webp` (blueprint) and `<id>-hit.webp` (scorched). The box is the
part of the map kept, in Source units `[x0, y0, z0, x1, y1, z1]`.

| Map file | Landmark | Box |
| --- | --- | --- |
| `maps/ctf_2fort.bsp` | `2fort/bridge` The Bridge | `[-270, -590, -300, 270, 590, 420]` |
| | `2fort/red-fort` RED Fort | `[-420, 540, -60, 1100, 2000, 900]` |
| | `2fort/blu-fort` BLU Fort | `[-1100, -2000, -60, 420, -540, 900]` |
| | `2fort/sewers` The Sewers | `[-900, 420, -560, 900, 1900, -70]` |
| | `2fort/intel-room` Intel Room | `[-900, 2950, -330, 250, 3750, 60]` |
| `maps/cp_well.bsp` | `well/railway` Railway Building | `[-1500, -1000, -900, 1300, 1000, 1100]` |
| | `well/red-rocket-room` RED Rocket Room | `[-1300, -6500, -900, 1300, -4700, 1100]` |
| | `well/blu-rocket-room` BLU Rocket Room | `[-1300, 4700, -900, 1300, 6500, 1100]` |
| | `well/red-yard` RED Yard | `[-1600, -2450, -900, 1400, -1000, 1100]` |
| | `well/blu-yard` BLU Yard | `[-1600, 1000, -900, 1400, 2450, 1100]` |
| `maps/cp_granary.bsp` | `granary/middle-point` Middle Point | `[-2800, -1100, -900, -200, 1100, 900]` |
| | `granary/red-hq` RED Headquarters | `[-2700, -6800, -900, -700, -4700, 900]` |
| | `granary/blu-hq` BLU Headquarters | `[-2700, 4400, -900, -200, 6700, 900]` |
| | `granary/red-house` RED House | `[-2700, -4200, -900, -500, -2400, 900]` |
| | `granary/blu-house` BLU House | `[-2700, 2300, -900, -500, 4200, 900]` |
| `maps/pl_badwater.bsp` | `badwater/bunker` The Bunker | `[-650, -1950, -600, 750, -550, 1200]` |
| | `badwater/roof` The Roof | `[-2100, -1700, -600, -600, -100, 1200]` |
| | `badwater/silos` The Silos | `[-3100, -2500, -600, -2000, -900, 1200]` |
| | `badwater/attic` The Attic | `[-2500, 1300, -600, -1000, 2800, 1200]` |
| | `badwater/pit` The Pit | `[-600, 150, -260, 800, 1650, 1200]` |
| `maps/cp_gravelpit.bsp` | `gravelpit/radio-tower` Radio Tower | `[-450, -700, -900, 750, 1000, 1000]` |
| | `gravelpit/radar` Radar | `[-2900, 3400, -900, -1600, 4800, 1000]` |
| | `gravelpit/laser-tower` Laser Tower | `[-3800, 300, -900, -1900, 2400, 1100]` |
| | `gravelpit/red-base` RED Base | `[-5600, 900, -900, -3700, 2900, 1100]` |
| | `gravelpit/siding` Rail Siding | `[-5200, 4500, -900, -2900, 6000, 1000]` |

Scenery that is never built:

| File | What it is | Source model |
| --- | --- | --- |
| `maps/badwater/cart.webp` | The Badwater bomb cart | `models/props_trainyard/bomb_cart.mdl` |
