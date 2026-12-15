# Machine Attacks (MvM missions)

`population/` holds the mission files (popfiles) of **Machine Attacks**, the Mann vs. Machine
campaign made by **redmyclan**, which titan.tf hosted on its MvM servers for years. All credit for
the missions and their maps goes to redmyclan and the Machine Attacks team. The files are kept as
released (only the line endings changed to LF); they are the same files as the old Hub server's
`scripts/population`.

These are the 23 popfiles of the episode maps titan runs (the `_3` releases, plus the Tera map's
`_easy` and `_hard` missions). They `#base` only the stock `robot_standard.pop` and
`robot_giant.pop` and use no custom upgrades file, so a plain SourceMod server runs them; nothing on
the client side changes.

- `game/server/setup.sh` installs them into `tf/scripts/population/` on every server.
- `titan-mvm` picks a random mission of the current map from these and the stock popfiles.
- `map-cfg/` (with `TITAN_GAMEMODES=mvm`): x1000 on by default, off on Machine Attacks maps, which
  run with stock weapon stats (titantf/titan#590).
- `cfg/comcycle.cfg` (with `TITAN_GAMEMODES=mvm`): the cash regen of the old titan MvM servers,
  500 cash to every human every 10 seconds through the `cash` and `comcycle` hub plugins.
- The maps (`mvm_ma_ep1_3_1` to `mvm_ma_ep16b_3`) are on the FastDL (`https://zeus.titan.tf/tf/maps/`)
  and come down on demand; `game/server/rotations/mvm.txt` is the ready MvM rotation.
