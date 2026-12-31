# Custom weapons

The weapon files of [titantf/Custom-Weapons](https://github.com/titantf/Custom-Weapons) (titantf/titan#886): TF2 weapons with other
stats, one file per weapon. `titan-tf2loadout` reads them (`titan-tf2loadout/custom*.sp`); no other plugin is needed.

They are off until a server sets `titan_custom_weapons 1` (`cfg/sourcemod/titan-tf2loadout.cfg`). Then a player picks one per class
and slot in `!tf2loadout`, "Custom weapons". The pick counts from the next spawn or resupply and is kept in the server's client cookies.

## Change the weapons

- Change a file in titantf/Custom-Weapons; its own check runs there.
- Put the full commit id in `CUSTOM_WEAPONS_COMMIT` of `fork.env`. `game/tests/custom-weapons.sh` tests that commit; the table in
  `tests/test-titan-custom-weapons.sp` has the numbers of each weapon.
- A push of it makes a new plugin release. Going back is the same step with the older commit.

A file that is not right is refused, with one line in SourceMod's log that says why. The other weapons still work.

## On the server

`game/scripts/fetch-custom-weapons.sh` fetches exactly the pinned commit into `build/game/custom-weapons` (not in git).
`setup-addons.sh` and the plugin releases (`plugin-release.sh`, `plugin_github.py`) put the files into
`addons/sourcemod/configs/titan/custom-weapons/<class>/`, on every server that has `titan-tf2loadout`. A server takes them from the
releases once `plugin-pull-install.sh` has run with this change. A weapon that is gone from the commit stays on a server until
somebody deletes its file there.
