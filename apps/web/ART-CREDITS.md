# Art credits

Art on titan.tf that we did not draw ourselves. Every file is hosted here in
`apps/web/public`, never hotlinked. Team Fortress 2 art is by Valve
Corporation, used as fan content under Valve's content guidelines; titan.tf is
not affiliated with or endorsed by Valve.

## Profile banner (`/u/[steamId]`, the flair previews)

The banner a profile shows when the player has no profile background of their
own (`DEFAULT_BANNER` in `packages/site/src/components/flair/profile-banner.tsx`).

| File | What it is | Source |
| --- | --- | --- |
| `public/art/banners/titan-hq.webp` | The bar of the Titan headquarters cafeteria, with nobody in the room | titan.tf's own Source Filmmaker scene, built from Team Fortress 2 models and props: the background plate of the headquarters cafeteria poster (the poster with the players in it is `public/landing/cafeteria.webp`). From the titan.tf art archive, 1920 x 1080; cropped to the 1920 x 640 band that starts 215 pixels from the top and saved as WebP. No AI-generated art. |
| `public/art/banners/titan-hq-phone.webp` | The same picture, 960 pixels wide, for phones | `titan-hq.webp` above |

## Group photo of the 2026 Gathering (`/thanks`)

| File | What it is | Source |
| --- | --- | --- |
| `public/art/thanks/group-*.avif`, `group-*.webp` | Everyone who came to the 2026 Gathering, as mercs on a snowy night | titan.tf's own 3D scene (`src/components/thanks/group-world.ts`), built from Team Fortress 2 models and shot by `scripts/thanks-photo`. No AI-generated art. |

## Titan Farm (`/arcade/farm`, the farm card on `/arcade`)

All files sit in `public/arcade/farm/tf2/`, taken from the Team Fortress 2
game files (`tf/maps` for the map, `tf/tf2_misc_dir.vpk` for models,
`tf/tf2_textures_dir.vpk` for textures). The files were read from disk; the
game was never run. There is no AI-generated art in the farm.

Textures were read with srctools (VTF to PNG), graded, trimmed and saved as
WebP. Models were rendered with the titan-tf2-render pipeline (Blender with
the SourceIO importer, orthographic 3/4 view at yaw 225 and pitch 30), one
model per Blender run. Every crop, harvest, seed sack and yard prop is lit by
the same rig (`"rig": "tf2"`), built to match how TF2 lights its own models: a
warm key light from the upper left, a soft cool fill from the right so no
face goes black, two rim lights from behind that draw the edge against the
backdrop, a warm grey bounce, TF2's soft wide phong (roughness held between
0.38 and 0.7, never a mirror and never chalk) and the AgX Punchy view so
whites and oranges keep their colour. The renders are then cut out,
composed and saved as WebP by its farm scripts (`farm/mkcrops.py`,
`mkprops.py`, `mktools.py`, with every render job in `farm/jobs/`).

### Backdrop, sky and rain

| File | What it is | Source in the TF2 game files |
| --- | --- | --- |
| `harvest-day-1280.webp`, `harvest-day-1920.webp` | The farmhouse yard of Harvest, TF2's farm map: our own render of the map (Blender Cycles, the map's own sun from its `light_environment`, camera at `-650 650 240` looking at `-1300 -750 330`), over the map's own sky, with a little of the map's fog colour as haze, softened as a backdrop | `maps/koth_harvest_final.bsp`; sky `materials/skybox/sky_harvest_01` |
| `harvest-night-1280.webp`, `harvest-night-1920.webp` | The same render by moonlight, over the Harvest Event's night sky and moon | `maps/koth_harvest_final.bsp`; sky `materials/skybox/sky_harvest_night_01` |
| `clouds/a.webp`, `clouds/b.webp`, `clouds/c.webp` | Skybox cloud cards drifting over the backdrop | `materials/skybox/cloud001a.vtf`, `cloud001b.vtf`, `cloud001c.vtf` |
| `fx/drip.webp` | The rain drop of the watering moment and the drip icon | `materials/effects/glowdrip.vtf`, the sprite TF2's rain particles use (`particles/rain_custom.pcf`) |
| `fx/splash.webp` | Water splashing on the soil, tinted | `materials/effects/splash_cluster.vtf` |
| `fx/dust.webp` | The dust puff when a crop is planted or grows, tinted to dry soil | `materials/effects/smoke/smokelit.vtf` (first cell of the smoke sheet) |

### The bed, sign, tank and tools

| File | What it is | Source in the TF2 game files |
| --- | --- | --- |
| `planter.webp` | The crate bed: the Swamp "Cracky Pop!" crate tray, rendered face on (yaw 268), filled with TF2 soil | `models/props_swamp/crate_ref.mdl`; soil `materials/nature/dirtground004.vtf`, graded and shaded |
| `sign.webp` | The board the crop's name and growth are lettered on | `models/props_gameplay/sign_wood_cap001.mdl` (yaw 180, pitch 4) |
| `tower.webp` | The drip tank icon: a water tower | `models/props_mining/watertower002.mdl` |
| `bucket.webp` | The water bucket (the Water tool and the watering moment) | `models/props_2fort/metalbucket001.mdl` |
| `props/barrel.webp` | Farmyard prop | `models/props_farm/wooden_barrel.mdl` |
| `props/haybale.webp` | Farmyard prop | `models/props_gameplay/haybale.mdl` |
| `props/bucket.webp` | Farmyard prop | `models/props_2fort/metalbucket001.mdl` |
| `props/wheelbarrow.webp` | Farmyard prop | `models/props_forest/wheelbarrow.mdl` |
| `props/grain-sack.webp` | Farmyard prop | `models/props_granary/grain_sack.mdl` |
| `props/fork.webp` | Farmyard prop, leaning on the haybale | `models/props_farm/tools_fork.mdl` |
| `props/shovel.webp` | Farmyard prop, leaning on the wheelbarrow | `models/props_farm/tools_shovel.mdl` |
| `market-gardener.webp` | The Market Gardener backpack icon (the Plant tool) | `materials/backpack/workshop/weapons/c_models/c_market_gardener/c_market_gardener.vtf` |
| `kukri.webp` | The Kukri backpack icon (the Harvest tool) | `materials/backpack/weapons/w_models/w_machete.vtf` |
| `postal-pummeler.webp` | The Postal Pummeler backpack icon (Friends) | `materials/backpack/workshop/weapons/c_models/c_mailbox/c_mailbox.vtf` |
| `gourd-crate.webp` | Fall 2013 Gourd Crate backpack icon (your seeds) | `materials/backpack/crafting/fall_crate_gourd.vtf` |
| `store-package.webp` | Mann Co. Store Package backpack icon (the seed shop) | `materials/backpack/crafting/shopping_bag.vtf` |
| `secret-saxton.webp` | Secret Saxton backpack icon (daily check-in) | `materials/backpack/crafting/gift_single.vtf` |

### Crops

Each crop has four growth stages, `crops/<crop>-0.webp` (seed) to
`crops/<crop>-3.webp` (ready), all 480 by 520 with the foot of the plant at
the same point. A stage is one or more TF2 plant renders placed together on a
soft contact shadow; the harvest in `fruit/<crop>.webp` (256 square) is what
you get when you pick it.

| Crop | Stages built from | Harvest (`fruit/`) |
| --- | --- | --- |
| Sentry Squash | sprout `models/props_foliage/island_plant_detailmodel03.mdl`, vines `island_plant_detailmodel04.mdl`, then the Engineer's level 1 sentry `models/buildables/sentry1.mdl` growing in the vine beside `models/harvest/pumpkin/pumpkin_small.mdl` | `sentry1.mdl` |
| Payload Pumpkin | the same sprout and vines, `models/props_halloween/pumpkin_01.mdl`, then the Halloween pumpkin bomb `models/props_halloween/pumpkin_explode.mdl` | `pumpkin_explode.mdl` |
| Med Cabbage | the same sprout, then `models/props_island/island_plant01_large.mdl` with the small health kit `models/items/medkit_small.mdl` (texture `materials/models/items/medkit_noalpha.vtf`) | `island_plant01_large.mdl` and `medkit_small.mdl` |
| Rocket Peppers | `models/props_foliage/island_plant_detailmodel01.mdl`, then `models/props_foliage/spikeplant01.mdl` with the Soldier's rocket `models/weapons/w_models/w_rocket.mdl` (texture `materials/models/weapons/w_rocketlauncher/w_rocket01.vtf`) standing nose up, painted TF2 team red | `w_rocket.mdl`, team red |
| Crit Corn | `models/props_swamp/tallgrass_01.mdl`, then stalks from `models/props_foliage/corn_plant01.mdl` (a few stalks picked out of the model's field with the pipeline's `keep` box; its dark stand-in cards keyed out). Ripe corn gets a crit red glow drawn from its own outline and the crit bolt from `models/pickups/pickup_powerup_crit.mdl` | `models/weapons/c_models/c_bread/c_bread_cornbread.mdl` with the crit glow and bolt |
| Sandvich Wheat | `models/props_swamp/tallgrass_01.mdl`, then `models/props_foliage/grass_02.mdl` and `grass_01.mdl`, with the Heavy's Sandvich `models/weapons/c_models/c_sandwich/c_sandwich.mdl` at its foot | `c_sandwich.mdl` |

The seed packets in `packets/<crop>.webp` (256 square) are the Mann Co. sack
from Mann vs. Machine, `models/props_mvm/sack_flat.mdl`, rendered with its own
texture. Its printed band is recoloured per crop, and the crop's harvest render
from `fruit/` sits in front of it.

### The farm in 3D

The farm is now drawn as a live 3D scene (`src/components/arcade/farm/farm-3d*.ts`)
set in Harvest itself: the yard around the bed is `maps/koth_harvest_final.bsp`
by day and `maps/koth_harvest_event.bsp` by night, from the site's map set. The
bed, the bucket, the yard props and every crop stage are the same TF2 models
the renders above were made from, loaded as models instead of pictures, with
three changes: the ripe Med Cabbage carries the medium health kit
`models/items/medkit_medium.mdl` (texture `materials/models/items/medkit.vtf`),
the Crit Corn stalks are a patch of `corn_plant01.mdl` picked out at load time,
and the corn's crit bolts are the power-up's own model. The flat renders stay
as the fallback while the models load or when WebGL is off.

The models were converted from `tf/tf2_misc_dir.vpk` with
`tools/tf-assets/convert_items.py` (Blender with SourceIO 6.1.0) and shrunk
with gltf-transform (meshopt, WebP textures at 512). They are served from the
TF2 asset host as `/assets/tf/models/<path>.glb`, never from this repo; the
list is `farmModels()` in `farm-3d-spec.ts`.

The farm's buildings (`farm-3d-buildings-spec.ts`) are put together from the
same kind of models: `props_2fort/window004` and
`props_island/island_plant01_large` for the greenhouse,
`props_farm/wood_shack001`, `props_farm/awning002` and
`buildables/dispenser_light` for the Dispenser Shed, `props_skybox/farm_silo`
for the silo and `props_farm/water_spigot` for the sprinklers. The greenhouse's
glass panes and the sprinklers' water drops are drawn in code.

| File | What it is | Source in the TF2 game files |
| --- | --- | --- |
| `soil.webp` | The soil in the 3D bed's tray | `materials/nature/dirtground004.vtf`, graded and saved as WebP |

### Farm defence in 3D (`/arcade/farm/defence`)

The fight is drawn with TF2's own models on the ground of Harvest, the same map
files as the farm. Nothing of it is in this repo: the models are served from
the TF2 asset host as `/assets/tf/models/<path>.glb` and `/assets/tf/robots/`,
converted as the farm's are, and the list is `defenceModels()` in
`src/components/arcade/farm/defence/defence-3d-spec.ts`. The pictures in the
crop bar are taken of the same models in the player's browser.

| What | Source in the TF2 game files |
| --- | --- |
| Robots | `models/bots/<class>/bot_<class>.mdl`, the giants' `models/bots/<class>_boss/`, their weapons from `models/weapons/c_models/`, and the pieces they break into from `models/bots/gibs/` |
| Sentry Squash | `models/buildables/sentry1.mdl`, `sentry2.mdl` and `sentry3.mdl`, with `models/props_foliage/island_plant_detailmodel04.mdl` and `models/harvest/pumpkin/pumpkin_small.mdl` |
| Jarate Cabbage | `models/weapons/c_models/urinejar.mdl`, `models/props_island/island_plant01_large.mdl` |
| Rocket Peppers | `models/weapons/w_models/w_rocket.mdl`, `models/buildables/sentry3_rockets.mdl`, `models/props_foliage/spikeplant01.mdl` |
| Payload Pumpkin | `models/props_halloween/pumpkin_explode.mdl` and its pieces, `models/props_trainyard/cart_bomb_separate.mdl` |
| Sapper Vine | `models/buildables/sapper_placed.mdl`, the vines above |
| Barn, gate and yard | `models/props_skybox/farm_barn.mdl`, `models/props_farm/gate_sign001.mdl`, `haypile001.mdl`, `wood_pile.mdl`, `wooden_barrel.mdl` |
| Scrap and grenades | `models/items/currencypack_medium.mdl`, `models/weapons/w_models/w_grenade_grenadelauncher.mdl` |
| Sounds | Named one by one in `src/lib/tf2-sounds.ts` |

## Smissmas Sleigh Run (`/arcade/sleigh`, its card on `/arcade`, its campaign)

The town is built of TF2's own models, most of them from the Christmas maps
that come with the game. Nothing of it is in this repo: the models are served
from the TF2 asset host as `/assets/tf/models/<path>.glb` and
`/assets/tf/robots/`, converted as Titan Farm's are, and the list is
`sleighModels()` in `src/components/arcade/sleigh/sleigh-3d-spec.ts`. The two
pictures in `public/arcade/sleigh/` are taken of the game itself.

| What | Source in the TF2 game files |
| --- | --- |
| Houses and barns | `models/props_xmas/house01.mdl`, `house02.mdl`, `barn02.mdl`, `barn03.mdl` and `barn05.mdl`, in `pl_wutville_event` |
| Sleigh | `models/props_trainyard/sled_cart_base_separate.mdl`, in `pd_snowville_event` |
| The two that pull it | `models/bots/scout/bot_scout.mdl` with `models/player/items/all_class/xms_antlers_scout.mdl` |
| Presents | `models/props_christmas/present_small.mdl`, in `ctf_turbine_winter`; the sacks are `models/items/tf_gift.mdl` |
| Smissmas tree | `models/props_christmas/christmastree_large.mdl`, in `ctf_turbine_winter` |
| Snowman | `models/props_doublecross_snowy/snowman001.mdl`, in `ctf_doublecross_snowy` |
| Chimneys, pines and water towers | `models/props_medieval/chimney001.mdl`, `models/props_foliage/tree_pine_huge_snow.mdl`, `models/props_urban/urban_watertower01.mdl` |
| Sentries and rockets | `models/buildables/sentry3.mdl`, `models/weapons/w_models/w_rocket.mdl` |
| Flying robots | `models/bots/pyro/bot_pyro.mdl` with `models/weapons/c_models/c_rocketpack/c_rocketpack.mdl`, and the pieces they break into from `models/bots/gibs/` |
| Sounds | Named one by one in `src/lib/tf2-sounds.ts` |

The Sleigh Pilot Caps, the lights, the snow and the night sky are drawn in code.

## Australium Mine (`/arcade/mine`, its card on `/arcade`)

All files sit in `public/arcade/mine/tf2/`. They are Team Fortress 2's own
models from `tf/tf2_misc_dir.vpk` with their textures from
`tf/tf2_textures_dir.vpk`, read from disk and rendered with our own software
renderer; the game was never run. There is no AI-generated art in the mine.

| File | What it is | Source in the TF2 game files |
| --- | --- | --- |
| `rock-0.webp` to `rock-5.webp` | The rock, from bare stone to dug wide open; the veins are drawn on the model's texture by our script, in the gold of Australium weapons | `models/props_coalmines/boulder4.mdl` |
| `pickaxe.webp` | The Pickaxe | `models/weapons/c_models/c_pickaxe/c_pickaxe.mdl` |
| `mini-sentry.webp` | The Mini-Sentry | `models/buildables/sentry1.mdl` |
| `dispenser.webp` | The Dispenser | `models/buildables/dispenser_light.mdl` |
| `teleporter.webp` | The Teleporter | `models/buildables/teleporter_light.mdl` |
| `sentry-gun.webp` | The Sentry Gun | `models/buildables/sentry3.mdl` |
| `payload.webp` | The Payload cart | `models/props_trainyard/bomb_cart.mdl` |
| `mine-cart.webp` | The mine cart in the tunnel and on the arcade card | `models/props_vehicles/mining_cart_supplies001.mdl` |

The tunnel's stone, sand and timber are the ground of Dustbowl
(`public/arcade/fortune/ground/dustbowl.webp`), shaded in CSS. The gold bar is
the Australium coin of Fort Fortune, the blast is its explosion sheet
(`public/arcade/fortune/fx/explosion-8x8.webp`), and the dust and the barrel are
the farm's; their sources are in `public/arcade/fortune/ART-CREDITS.md` and
above. The sounds are the site's TF2 sounds, named in `src/lib/tf2-sounds.ts`.

## The Old Pond (`/arcade/fishing`, its card on `/arcade`)

All files sit in `public/arcade/fishing/tf2/`. They are Team Fortress 2's own
models from `tf/tf2_misc_dir.vpk` with their textures and skies from
`tf/tf2_textures_dir.vpk`, read from disk and rendered with our own software
renderer; the game was never run. There is no AI-generated art in the pond.

| File | What it is | Source in the TF2 game files |
| --- | --- | --- |
| `pond-day-1280.webp`, `pond-day-1920.webp` | The pond by day | sky `materials/skybox/sky_goldrush_01rt`; trees, rocks and reeds below; ripples from `materials/dev/tfwater_normal` |
| `pond-night-1280.webp`, `pond-night-1920.webp` | The same pond by night | sky `materials/skybox/sky_night_01rt`, the rest as by day |
| Trees and rocks in the pond pictures | Pines, swamp trees, rocks | `models/props_foliage/tree_pine01_8cluster.mdl`, `tree_pine01_4cluster.mdl`, `models/props_swamp/buttress_tree_ref.mdl`, `tree_swamp_cluster6_02_skybox.mdl`, `tree_swamp_cluster4_01_skybox.mdl`, `rock001_swamp.mdl`, `rock003_swamp.mdl` |
| `dock.webp` | The dock | `models/props_swamp/jetti_ref.mdl` |
| `boat.webp` | The rowing boat | `models/props_swamp/row_boat_ref.mdl` |
| `float.webp` | The float, a buoy | `models/props_swamp/buoy_ref.mdl` |
| `lilypad.webp`, `lilypad-2.webp` | Lily pads | `models/props_swamp/lilypad_large.mdl`, `lilypad.mdl` |
| `reeds.webp`, `cattails.webp` | Reeds and cattails | `models/props_swamp/reeds.mdl`, `cattails_ref01.mdl` |
| `catch-boot.webp` | Lost Boot | `models/player/gibs/gibs_boot.mdl` |
| `catch-can.webp` | Spinach Can | `models/player/gibs/gibs_can.mdl` |
| `catch-bottle.webp` | Empty Bottle | `models/props_gameplay/bottle001.mdl` |
| `catch-fishbones.webp` | Fish Bones | `models/player/gibs/gibs_fish.mdl` |
| `catch-frog.webp` | Pond Frog | `models/props_2fort/frog.mdl` |
| `catch-horseshoe.webp` | Rusty Horseshoe | `models/props_2fort/horseshoe001.mdl` |
| `catch-bucket.webp` | Old Bucket | `models/props_2fort/metalbucket001.mdl` |
| `catch-wheel.webp` | Unicycle Wheel | `models/player/gibs/gibs_tire.mdl` |
| `catch-mackerel.webp` | Holy Mackerel | `models/workshop/weapons/c_models/c_holymackerel/c_holymackerel.mdl` |
| `catch-bass.webp` | Mounted Bass | `models/props_swamp/trophy_bass.mdl` |
| `catch-duck.webp` | Rubber Duck | `models/player/gibs/gibs_duck.mdl` |
| `catch-sandvich.webp` | Soggy Sandvich | `models/weapons/c_models/c_sandwich/c_sandwich.mdl` |
| `catch-teeth.webp` | Joke Teeth | `models/player/gibs/gibs_teeth.mdl` |
| `catch-plate.webp` | Wyoming Plate | `models/player/gibs/gibs_licenseplate.mdl` |
| `catch-scrumpy.webp` | Bottle of Scrumpy | `models/weapons/c_models/c_bottle/c_bottle.mdl` |
| `catch-clock.webp` | Alarm Clock | `models/player/gibs/gibs_clock.mdl` |
| `catch-fishhead.webp` | Fish Head | `models/passtime/fishheads/fishheads.mdl` |
| `catch-anchor.webp` | Small Anchor | `models/props_swamp/anchor_small.mdl` |
| `catch-spycrab.webp` | Spycrab | `models/workshop/player/items/spy/spycrab/spycrab.mdl` |
| `catch-bread.webp` | Bread Specimen | `models/weapons/c_models/c_breadmonster/c_breadmonster.mdl` |
| `catch-watch.webp` | Pocket Watch | `models/weapons/c_models/c_pocket_watch/parts/c_pocket_watch.mdl` |
| `catch-intel.webp` | The Intelligence | `models/flag/briefcase.mdl` |
| `catch-gator.webp` | Old Gator | `models/props_swamp/gator_ref.mdl` |
| `catch-ingot.webp` | Sunken Australium Bar | `models/props_mining/ingot001.mdl` |

The rod, the line, the rings on the water, the mist and the fireflies are drawn
in SVG and CSS. The sounds are the site's TF2 sounds, named in
`src/lib/tf2-sounds.ts`.

## Festive lights (the Christmas trims, the season garland, the Fairy Lights frame)

Every string of festive lights on the site follows the lights the Festivizer
puts on a weapon in Team Fortress 2 ([Festivizer](https://wiki.teamfortress.com/wiki/Festivizer),
[Festive weapons](https://wiki.teamfortress.com/wiki/Festive_weapons)). No game
file is shipped: the lights are SVG and CSS (`src/components/holiday/tf2-lights.tsx`,
`src/tf2-lights.css`), drawn to colours, shapes and timing measured in the game
files on 10 December 2026.

| Game file | What was taken from it |
| --- | --- |
| `tf/tf2_textures_dir.vpk`: `materials/models/weapons/c_items/festive_lights_red.vtf` and `festive_lights_blue.vtf` | The lit and unlit colour of each bulb, socket end to tip, for RED and BLU, and which colour each animation frame darkens |
| `tf/tf2_misc_dir.vpk`: `materials/models/weapons/c_items/festive_lights_red.vmt` | The timing: three frames at one frame a second, and the one second glow pulse between 0.8 and 1.1 |
| `tf/tf2_textures_dir.vpk`: `materials/models/items/festivizer_wire.vtf` | The olive black of the wire and sockets |
| `tf/tf2_misc_dir.vpk`: `models/weapons/c_models/c_scattergun/c_scattergun_festivizer.mdl` and `models/weapons/c_models/c_rocketlauncher/c_rocketlauncher_festivizer.mdl` | The bulb and socket shape and proportions, the spacing, and the order of the colours along the wire |
