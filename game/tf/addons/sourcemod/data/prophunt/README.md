# Prop Hunt settings

The x1000 server runs the server archive's Prop Hunt Redux 3.3.3 on `ph_` maps and on the `arena_` maps of the
"Prop Hunt" group in `game/custom/hub/umc_mapcycle.txt` (titantf/titan#1609). `game/server/setup-addons.sh` installs
these files as `data/prophunt/` on every run with `TITAN_MODE=x1000` and `TITAN_GAMEMODES=1`.

- `maps/<first two parts of the map name>.cfg`: the props a player can become on that map, and its round time.
  **Without this file the plugin turns itself off on the map**, so a new Prop Hunt map needs one.
- `props_allmaps.txt`: props for every map. `prop_menu.txt`: extra props in the prop menu.
- `prop_common.txt` (prop names) and `prophunt_config.cfg` (weapons, classes, sounds) are not here: setup downloads
  them from the author, pinned by sha256.

The files are from [powerlord/sourcemod-prophunt](https://github.com/powerlord/sourcemod-prophunt) (GPL-3.0) at commit
`235b9356e3`. `ph_desert.cfg` and `ph_woods.cfg` are Titan's: the author has no list for `ph_desert_town` and
`ph_woods_a1`, so they name the props that stand on those maps.
