# TF2 assets

Turns TF2's items, class animations, team skins and maps from a local TF2
install into web files (GLB models, WebP icons and textures, JSON catalogs)
for titan.tf's 3D stage (`@hype/tf-stage`, `packages/tf-stage`). It reads the
game's VPK archives directly, like GCFScape, so nothing has to be extracted by
hand. The tools are Python because the converters run inside Blender, which
only runs Python; they run on a PC with TF2, never in the site.

## Needs

- A TF2 client install (default `E:\SteamLibrary\steamapps\common\Team Fortress 2\tf`)
- Python 3 (`C:\Python314\python.exe` on the build PC); `items.py`, `trade_goods.py` and the tests need nothing else
- Blender 4.5 with the SourceIO add-on (`--blender`, `--blender-scripts`)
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

It is light (a few seconds, no Blender). Run it first, and again after every
TF2 item update. It is a port of Renown's `tools/tf-items.ts` and writes the
same files byte for byte.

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

## Team skins and maps

```sh
python -I tools/tf-assets/skins.py --out E:\party-tf\assets
python -I tools/tf-assets/maps.py --maps ctf_2fort
```

`skins.py` writes the BLU look of the class models and of every item in
`models-all.txt` (`skins/blu.json` and its textures). `maps.py` converts the
maps in `lists/maps.txt` (its format at its top) into `maps/<id>.glb` and
`maps/index.json`. Their options are at the top of each file.

Shared by the tools: `vpk.py` (reading the VPKs), `vdf.py` (Valve's KeyValues text), `mdl.py` (an MDL's
materials, included models and sequences), `toolkit.py` (options, Blender,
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
