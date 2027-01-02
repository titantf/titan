# TF2 assets

Turns TF2's items, class animations, team skins and maps from a local TF2
install into web files (GLB models, WebP icons and textures, JSON catalogs)
for titan.tf's 3D stage (`@hype/tf-stage`, `packages/tf-stage`). It reads the
game's VPK archives directly, like GCFScape, so nothing has to be extracted by
hand. The tools are Python because the converters run inside Blender, which
only runs Python; they run on a PC with TF2, never in the site.

## Needs

- A TF2 client install (default `E:\SteamLibrary\steamapps\common\Team Fortress 2\tf`)
- Python 3 (`C:\Python314\python.exe` on the build PC); `items.py`, `trade_goods.py` and the tests need nothing else (the `retexture.py` tests skip without Pillow)
- Blender 4.5 with the SourceIO add-on (`--blender`, `--blender-scripts`)
- Pillow for `retexture.py` (the colour under item textures' alpha)
- gltf-transform for the shrink step (`--gltf`), on Node from nvm (the version in `.nvmrc`; `--node` overrides it)

Everything is written outside the repo, since the files are Valve's and add up
to hundreds of MB: the web files to `E:\party-tf\assets` (the folder the stage
reads), the model and icon lists to `E:\party-tf\lists`, Blender's work files
to `E:\party-tf\work`.

## Item catalog and lists

```sh
python -I tools/tf-assets/items.py --out E:\party-tf\assets --lists E:\party-tf\lists
```

Reads the game's item schema (`scripts/items/items_game.txt`, names from
`resource/tf_english.txt`) and writes `items-<class>.json` (every item a class
can equip, by definition index; the format is `CatalogEntry` in
`packages/tf-stage/src/catalog.ts`) and `effects.json` (unusual effect names)
to the asset folder, which the stage and the server read. It also writes the
lists the converters read, one game path per line:

- every item model and icon, in `models-all.txt` and `icons-all.txt`
- every weapon of every class, in `models-weapons.txt` and `icons-weapons.txt`
- the common cosmetics, up to `--common` models (800), in `models-common.txt` and `icons-common.txt`
- each class's stock weapons and the picks in `lists/starter-items.txt`, in
  `models-starter.txt` and `icons-starter.txt`; `starter-items.json` names their definition indexes

A held weapon whose `anim_slot` in the schema is not its slot carries it as
`a` (the Demoman's Grenade Launcher stands in `secondary`, Bonk! in `item1`),
and one TF2 never holds (anim slot `FORCE_NOT_USED`, such as shields, boots
and cloak watches) is marked worn; the stage stands the merc in that slot's pose (`stances.py`).

It is light (a few seconds, no Blender). Run it first, and again after every
TF2 item update. It is a port of Renown's `tools/tf-items.ts` and writes the
same files byte for byte.

## The item data by itself, after every TF2 update

`.github/workflows/tf2-data.yml` runs `tf2_data.py` on a GitHub runner every
30 minutes. When Steam has a new TF2 build it downloads five text files of
the free dedicated server, makes the item lists, `trade-goods.json`,
`effects.json` and three more files, and sends them to the site, which checks
them and keeps the last good ones when something is wrong:

- `skins.json`: weapon skins and war paints, their grade, wears and weapons (`skin_data.py`, `proto_defs.py`)
- `taunts.json`: taunts, the classes that can use them and those with a prop in it (`taunts_effects.py`)
- `unusuals.json`: the unusual effects of hats, weapons and taunts, a team-coloured one under its first id

`live_models.py` marks a new item whose model is not on the site yet (`nm`);
`item_models.py` converts those on a PC. `wiki_pictures.py` takes pictures of
skins, and icons the site does not have, from the TF2 Wiki, one request a
second and only the missing ones. `site_client.py` talks to the
site. To look at the counts without sending anything:

```sh
gh workflow run tf2-data.yml --repo titantf/titan -f dry_run=true
```

## Item models and icons

```sh
python -I tools/tf-assets/pipeline.py --models E:\party-tf\lists\models-all.txt --icons E:\party-tf\lists\icons-all.txt --out E:\party-tf\assets
```

The smaller lists (starter, weapons, common) are there for quick runs. A
stopped run picks up where it left off. `manifest.json` in the output lists
what failed.

The catalogs must never name a model the converter could not write (a
bodygroup-only item whose model has no mesh, such as the `<class>_nohat`
models): the site would ask for it and get a 404. After every conversion run:

```sh
python -I tools/tf-assets/catalog_models.py --drop-failed --out E:\party-tf\assets
```

It leaves the failed models out of the catalogs (an item keeps its body
groups; the stage applies them and fetches nothing), then lists every model a
catalog still names without a converted `.glb` and exits 1 if there is one.
Without `--drop-failed` it only checks. `items.py` reads the same report, so a
later `items.py` run keeps them out too, while its model lists still name
them for the next conversion.

## Animations

```sh
python -I tools/tf-assets/anims.py --out E:\party-tf\assets [--classes soldier,heavy]
```

Pulls each class model and the animation models it includes
(`<class>_animations.mdl`, `<class>_workshop_animations.mdl` for the paid and
community taunts) out of the VPKs, picks the clips `lists/anims.txt` names
(stand, run, crouch, jump per weapon slot, the voice command gestures, every
stock taunt, the common paid and community taunts, one side of each partner
taunt), and has Blender (`convert_anims.py`) put them on the class skeleton
the stage uses. Gestures, which TF2 lays over a stand pose, are baked onto
that pose. Writes `anims/<class>.glb` (the clips) and `anims/<class>.json`
(name, title, category, length, loop per clip); `anims/manifest.json` lists
what failed and what a class does not have. A class already written for the
same picks is skipped.

Many taunts are an empty sequence in the game, and the motion is in a second
one, mostly `layer_<name>`, that TF2 lays over it; `clip_list.py` takes that
one, by its name or as the layer the model itself gives the sequence.

To add a clip or two to files that are already written, without Blender:

```sh
python -I tools/tf-assets/add_clips.py --clips schadenfreude,commending_clap,bear_hug --out E:\party-tf\assets [--classes demoman]
```

It reads the motion with `mdl_anim.py` and puts it after the clips the file
has, which stay as they are. `--loose <folder>` reads extracted game files
(`models/...`) in place of the install.

`--own` writes each clip to a file of its own, `anims/<class>/<clip>.glb`
(about 150 KB), and marks it `"own": true` in the class's index. Use it for
taunts: a page that shows one loads that file and not the class's whole
animation set. The stage reads both kinds.

`gh workflow run taunt-clips.yml` does this for every taunt the site has no
clip for, for each class that can do it: it checks each against
`items_game.txt` (`taunt_clips.py`), prints why one is left out with the
sequences that could be it, and keeps the files of the others for a day. It
publishes nothing; the workflow's top says how the files get to the site. Make
the taunt's prop too (Taunt props, below).

After `anims.py`, split what it wrote the same way, so no page loads a class's
whole set for one clip (4 MB against about 90 KB):

```sh
bun tools/tf-assets/split-clips.ts E:\party-tf\assets\anims [soldier,heavy]
```

Copy the class folders to the site first and the indexes last. The shared
`<class>.glb` stays: `add_clips.py` takes the skeleton from it, and a page that
was open before the change still reads it.

## Stand poses

```sh
python -I tools/tf-assets/stances.py --out E:\party-tf\assets [--classes demoman] [--check]
```

Writes `stances/<class>.json`, holding for every anim slot (primary, secondary,
melee, melee_allclass, item1, item2, item4, pda, building, primary2,
secondary2) the class has a stand activity for, frame 0 of the sequence the
engine picks (the heaviest of `ACT_MP_STAND_<SLOT>`), as each bone's local
rotation and position. It reads the MDL's own animation data (`mdl_anim.py`),
with no Blender, in seconds. `--check` writes nothing and exits 1 when a file
differs from what the game gives. Rerun it after a TF2 update.

## Team skins and maps

```sh
python -I tools/tf-assets/skins.py --out E:\party-tf\assets
python -I tools/tf-assets/maps.py --maps ctf_2fort
```

`skins.py` writes the BLU look of the class models and of every item in
`models-all.txt` (`skins/blu.json` and its textures). `maps.py` converts the
maps in `lists/maps.txt` (its format at its top) into `maps/<id>.glb` and
`maps/index.json`. Their options are at the top of each file.

## Gold weapons

```sh
python -I tools/tf-assets/gold.py --out E:\party-tf\assets
```

Writes what the stage needs to turn a plain weapon gold: `skins/gold.json`, the
gold textures it names, the gold reflection (`skins/cubemaps/cubemap_gold001`)
and the gold backpack pictures. The weapons are listed at its top and in
`packages/contracts/src/tf2-items/gold.ts`: a new Australium goes in both.

## Festive pictures

```sh
python tools/tf-assets/festive.py --game "<Team Fortress 2>/tf" --data <folder>
```

TF2 has no picture of a weapon with the Festivizer's lights on it, so this
draws them: the game's own lights model, over the picture the site shows of
the weapon, its Australium (the weapons of `gold.py`) and each of its skins.
`--data` is a folder with `items-<class>.json` and `skins.json`, as
`/api/tf2-data/files` serves them. Unlike the other files here the pictures are
in git: `apps/web/public/art/tf2/festive` and the list of their names,
`apps/web/src/components/tf2/festive-pictures.json`. A weapon that is not in
the list keeps its plain picture.

To draw the lights it has to know from where the picture of a weapon was taken.
`lists/festive-cameras.jsonl` has that for each; `picture_camera.py` finds it
for a new weapon. Look at a new picture before it goes on the site. It needs
numpy and Pillow, and a minute or two; `--part 0/4` to `--part 3/4` at once are
faster.

## War paints and weapon skins

```sh
python tools/tf-assets/paints.py --tf2 "<Team Fortress 2>" --out E:\party-tf\assets [--kits 102,290]
```

Writes how TF2 lays each war paint and skin on each weapon and wear
(`paints/<kit>.json`), and the patterns, stickers and weapon parts it is laid
from (`paints/<path>.webp`), in about two minutes and without Blender. The
stage (`packages/tf-stage/src/weapon-paint.ts`) lays the picture together in
the browser when a painted weapon is shown. For new paints, run it, put the
files on the site, then raise `NEWEST_PAINT` in
`packages/tf-stage/src/paint-kits.ts`.

## Titan+ skin models

```sh
python tools/tf-assets/mdl_glb.py --vpk <tf>/tf2_misc_dir.vpk --vpk <tf>/tf2_textures_dir.vpk \
  --out E:\titan-avatar-assets\skins models/bots/headless_hatman.mdl
```

Converts a game model straight from its MDL, VVD and VTX into a GLB in the
layout of the Play page's class models (bones under a 0.0254 `source_root`,
one node per body group choice, the skin table and VMT values in extras),
with no Blender. `/plus` shows the `!skins` models this way
(`skins/models__bots__*.glb`), each playing the picked class's animations.
The robot heads kept in Mann vs. Machine (`packages/contracts/src/robot-heads.ts`)
are made the same way into `heads/` with `--centre`, from `models/bots/gibs/<class>bot_gib_head.mdl`,
`<class>bot_gib_boss_head.mdl`, `models/bots/bot_worker/bot_worker_head_gib.mdl` and
`models/bots/demo/bot_sentry_buster.mdl`; the item pictures are rendered from them.
The Freak Fortress boss heads beside them (`boss-head-<boss>.glb`) come from the model in each boss's cfg,
with `--centre --web --size 512 --bone bip_head --skins 1 --tinted` (Demopan is his shako, without `--bone`;
Ninja Spy goes with `--without fez_red`), read from the game and from the files that the download server gives.
The Slender Fortress ones (`boss-head-sf-<boss>.glb`) are made by `slender_heads.py`: `lists/slender-heads.jsonl`
has the model of each boss, the bone or the box its head is cut out with, and its turn to the viewer. A boss
that is plain black in the game has an `outline` there: a thin glowing edge, stored in the file. Queen Vanessa's
is red, as in the game.
The robots an Exotic weapon turns its holder into (`robots/<class>.glb` and
`robots/<class>-giant.glb` in `/assets/tf`) are made with `--web` from
`models/bots/<class>/bot_<class>.mdl` and `models/bots/<class>_boss/bot_<class>_boss.mdl`
(TF2 says `demo` for the Demoman) and renamed. `--web` keeps only the RED colour
textures, as WebP, so a robot is about 0.5 MB.
`--game <folder>` reads loose files instead of VPKs; `--size` caps the
texture size (1024). It needs Pillow, so run it without `-I` when Pillow is
in the user site. `mdl_mesh.py` reads the meshes.

## Pets

```sh
python tools/tf-assets/pet_models.py --tf2 "<Team Fortress 2>" --out E:\party-tf\assets
```

Writes `pets/<number>.glb` for every species in `pets.cfg`, in about 20
seconds and without Blender (`mdl_glb.py` does the work): the pet in the first
frame of its idle animation, at its `modelscale`, facing the viewer, with all
its skins and its parts. Inspect on the site shows these files. For a new
species: `--only <number>`, put the file on the site, then raise
`PETS_WITH_A_MODEL` in `apps/web/src/components/pets/pet-model.ts`. It reads
the VPKs of TF2 and Half-Life 2 in the game folder, and the Selbyen map for
the seals.

## Taunt props

```sh
python tools/tf-assets/taunt_props.py --tf2 "<Team Fortress 2>" --out E:\party-tf\assets [--only 1015,1172]
```

Writes `models/taunts/<definition index>/<class>.glb`, the guitar, scooter or
barrel of every taunt in `packages/tf-equipped/src/taunt-clips.ts` that has
one, for each class, in about a minute and without Blender. Most hang on bones
of the class that the taunt's clip moves; the others hold a clip of their own
scene, on bones named `own_...`. Both teams' skins are in the file. The stage
(`packages/tf-stage/src/taunt-prop.ts`) shows it only while he plays the
taunt. For a new taunt, make its clip first and put both on the site before
the table names it.

## Models of new items

```sh
python tools/tf-assets/item_models.py --models <list> --tf2 "<Team Fortress 2>" --out E:\party-tf\assets
```

After a TF2 update: `models/<model>.glb` for every model of the list that has
no file yet, without Blender (200 in half a minute), as `pipeline.py` makes
them. It adds what BLU changes to `skins/blu.json` and writes those textures,
so take the site's own `blu.json` first. Put the new files on the site, then
`blu.json`; the next run of `live_models.py` finds the models and drops `nm`.
Where the paint takes the place of the colour (`$blendtintcoloroverbase`, a
gold medal), the texture is made whiter there, for the stage multiplies.

## Colour under the alpha

```sh
python tools/tf-assets/retexture.py --out E:\party-tf\assets --models E:\party-tf\lists\models-all.txt --skins --leave tools/tf-assets/lists/textures-left.txt
python tools/tf-assets/texture_check.py --out E:\party-tf\assets --models E:\party-tf\lists\models-all.txt --skins --leave tools/tf-assets/lists/textures-left.txt
```

TF2 reads an item texture's alpha as a paint and tint mask, not as
see-through. Blender's and gltf-transform's WebP encoders treat a texel with
alpha 0 as unseen and smear colour over it, so unpainted parts came out
wrong: the Medical Monarch turned black instead of red. `retexture.py`
writes every alpha texture of each converted model, and with `--skins` its
BLU textures under `skins/`, again from the game's VTF (`vtf.py`). It keeps
the size and uses WebP's exact mode, which keeps every colour. Where the paint
takes the place of the colour (`$blendtintcoloroverbase`), it writes the
texture whiter, as `item_models.py` does. Run it after
`pipeline.py` and `skins.py`. Running it again is safe. It needs Pillow
(`pip install pillow`), so run it without `-I` when Pillow is in the user
site. `--loose <folder>` reads game files from that folder before the VPKs,
for an install whose textures VPK has no archives, such as a dedicated
server.

`lists/textures-left.txt` names the BLU textures that stay as they are, because
paint and glass share them. `texture_check.py` compares every alpha texture
with the game's and lists what is off (`--report <file>.json` keeps all the
numbers). It only reads, and exits 1 when something is off or cannot be
compared. Models that are not in the game files, such as the taunt props, are
listed as not compared. Both take under two minutes for all items; `--jobs`
says how many textures they do at a time.

Shared by the tools: `vpk.py` (reading the VPKs), `vdf.py` (Valve's KeyValues text), `mdl.py` (an MDL's
materials, included models and sequences), `mdl_anim.py` (an MDL's bones and
any frame of an animation), `toolkit.py` (options, Blender,
gltf-transform) and, inside Blender, `blender_sourceio.py`.

## Trade goods

The trading catalog also needs keys, metal, crates and tools, which no class
equips. `trade_goods.py` reads them from the game's own item schema and
writes `trade-goods.json` next to the item catalog, plus `icons-goods.txt` in
the lists folder for their icons. It is light too; rerun it after a TF2 item
update, then run the pipeline with the new icon list:

```sh
python -I tools/tf-assets/trade_goods.py --out E:\party-tf\assets
python -I tools/tf-assets/pipeline.py --models E:\party-tf\lists\models-all.txt --icons E:\party-tf\lists\icons-all.txt --icons E:\party-tf\lists\icons-goods.txt --out E:\party-tf\assets
```

## Unusual effects

```sh
python tools/tf-assets/unusual_fx.py --out E:\titan-avatar-assets\fx-all
python tools/tf-assets/sheen.py --out E:\titan-avatar-assets\fx-all
bun tools/tf-assets/served-manifest.ts
```

Writes the particle systems and sprites of every unusual hat, taunt and weapon
effect and of the seven killstreakers (`fx/<id>.json`, `fx/tex/*.png` and the
same pictures as `fx/tex/*.webp`, which load first; a large one is packed with a
loss nobody sees, `vtf.py`), which the
site plays on a worn look (`fx-player.js`) and serves at
`/assets/tf2/fx-all`. `sheen.py` adds the two pictures of the killstreak sheen
(`packages/tf-stage/src/sheen.ts`). Both leave files that are there as they are,
so a run after a TF2 update adds the new effects only. Then measure them for the
titles in game: `scripts/game/measure-unusuals.ts`.

`unusual_fx.py --repair` adds the materials that effects in the folder lack.
Without the game on the computer, a run on GitHub does it, and pets too
(`pet_models.py --files`), from a few game files you pack:
`.github/workflows/game-files.yml` says how.

## Halloween spells

What the spells show in the loadout picker (#7074):

- `spell_colors.py`: the colours of the paint spells, which are in
  `apps/web/src/components/tf2/spell-colors.json`.
- `spell_fx.py`: the fire of the footprints, for
  `apps/web/scripts/picker-art`, which draws them.
- `spell_voice.py`: each class's line for the voice spell, from the TF2 Wiki.

The Item art workflow runs the last two: `gh workflow run item-art.yml -f
spells=true`. Put what it makes in `apps/web/public/art/spells`.

## Mission Maker names

`mvm_names.py` writes the lists behind the Mission Maker's pickers to
`apps/web/src/lib/mvm/names`: wave bar icons, sounds, particles, models, map
objects and their orders, and each MvM map's tank paths. The spawn points go to
`packages/contracts/src/mvm/map-spawns.json`: the server checks missions with
them too. It reads names only, from the installed game and the missions in this repo. Rerun
it after a TF2 update or when missions are added, then format the files:

```sh
python -I tools/tf-assets/mvm_names.py --repo .
bunx biome check --write apps/web/src/lib/mvm/names packages/contracts/src/mvm/map-spawns.json
```

## Rebuilding the asset folder

After the asset folder is lost, `items.py` is the step that brings back the
catalog files (`items-<class>.json`, `effects.json`), which no converter
writes; it needs no Blender, so run it first, then `trade_goods.py`, then the
converters above. To serve the folder to the site:

```sh
bun tools/tf-assets/link.ts [E:\party-tf\assets]
```

`apps/web/public/assets/tf` becomes a junction to the folder. Remove that
junction with `rmdir` (or `link.ts`, which replaces it), never with a
recursive delete, which goes through it and empties the asset folder.

## Tests

```sh
python -m unittest discover -s tools/tf-assets/tests -t tools/tf-assets
```

They run on the small schemas in `fixtures/` (`fixtures/game` is a tiny TF2
install for `items.py`), with no game, Blender or network.

## Rule

These files come from Valve's game. Never sell them or anything made from them.
