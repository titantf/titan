# Map stills from the map files

Draws pictures of TF2 maps straight from their `.bsp` files, at the maps' own
spectator cameras. It needs no Steam account, no game client and no graphics
card (titantf/titan#969).

What it draws: walls and terrain with the map's own baked light, props with
theirs, moving parts lit by the map's light samples, the 3D skybox, the sky,
fog, glass and water. It does not draw signs and stains painted on walls
(overlays and decals), particles or players.

## Run

Linux with Mesa's software renderer (`libegl1 libgl1-mesa-dri`) and Python 3.11
or newer:

```sh
python3 -m venv venv && venv/bin/pip install -r scripts/game/mapstills/requirements.txt
cd scripts/game
../../venv/bin/python -m mapstills --game <folder with tf/ and hl2/> --out stills pl_upward some/custom_map.bsp
```

- `--game`: a folder like the TF2 dedicated server's, with its `.vpk` files
  and `tf/maps`. The dedicated server leaves the wall textures out:
  `--textures` takes a zip of them (`materials/...` paths), from a game client.
  **Those files are Valve's: never commit, upload or cache them.**
- `--count`: views per map, 3 unless set.
- One map takes about 30 seconds on one core. To draw many, start one process
  per map, with `LP_NUM_THREADS=2`.

Each map gets `<out>/<map>/1.webp`, `2.webp` and so on, best first, and
`stills.json` with the camera, its score and the map file's checksum.

## How views are picked

`pick.py` looks at every camera in a small size and drops views that are dark,
empty, up against a wall, inside or behind one, or full of missing textures.
The map's own cameras come first. A map with fewer than two good ones also gets
views from its spawns, objectives, and health and ammo kits.

Look at the pictures before they are saved: a map can hide its unfinished
rooms well.

## Save

`bun run --cwd apps/server maps:renders <out>` counts what would be saved;
`--write` puts the pictures on the media bucket and records them. It deletes
nothing.

## Files

| File | What |
| --- | --- |
| `bsp.py`, `bsp_light.py`, `bsp_pack.py` | read the map: walls, terrain, light, packed files |
| `props.py`, `materials.py` | models and textures |
| `scene.py`, `world.py` | put the map together, find its cameras |
| `draw.py` | draw it |
| `pick.py` | choose the views |
