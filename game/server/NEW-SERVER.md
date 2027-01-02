# A new game server, from zero

`setup.sh` brings TF2, SourceMod, our own plugins, the repo's missions and everything with a pinned download.
A few files exist only on the running servers: third-party plugins without a source or a public download, old
missions, and three navigation meshes. This page says how a new server gets them too.

To move a server to another machine, use `region-move.sh` instead: it copies the whole server.

1. Run `setup.sh` ([README.md](README.md)). It writes `/etc/titan/server.env` and stops nowhere for the missing files:
   its log names them (`... only a running server has: ...`).
2. Edit `/etc/titan/server.env`: the x1000 server ([Game modes](README.md#game-modes-old-hub)), the MvM server
   ([MvM x1000 server](README.md#mvm-x1000-server)) or Machine Attacks only ([MA-SERVER.md](MA-SERVER.md)).
   Copy the rotation it names to `/etc/titan/mapcycle.txt`.
3. On a running server **of the same kind**, pack its files. This only reads, and players can stay on. For an MvM server
   take one where `server-archive.sh check mvm` prints nothing: not every server has all old missions.

   ```bash
   sudo nice -n 19 bash /srv/titan/src/game/server/server-archive.sh pack > ~/server-files.tgz
   ```

   It lists the plugin configs that the repo does not have. Copy those the new server needs by hand. They are not in
   the archive because some hold keys.
4. Copy the archive to the new server, never into this public repo, and unpack it there. No file the server already has
   is replaced:

   ```bash
   sudo bash /srv/titan/src/game/server/server-archive.sh unpack < ~/server-files.tgz
   sudo /srv/titan/src/game/server/setup.sh --restart
   ```

5. Turn on plugin updates, or the server stays on the plugins of its first day
   ([PLUGIN-UPDATES.md](PLUGIN-UPDATES.md)). `<name>` is a short name for the server:

   ```bash
   sudo sh /srv/titan/src/game/server/plugin-pull-install.sh <name> github /srv/tf2/server/tf/addons/sourcemod/plugins
   ```

   List the repos in `/etc/plugin-pull/<name>.sources` and set `updates on` there, as on a running server of the same
   kind, then run `sudo systemctl enable --now plugin-pull@<name>.timer`. A server with x1000 weapons also needs
   `weapon-config-pull-install.sh`.
6. `bash /srv/titan/src/game/server/server-archive.sh check` prints nothing when all is there.

## Settings that are easy to miss

- A server of one game mode, such as Freak Fortress (titantf/titan#7057): `/etc/titan/umc_mapcycle.txt` is its own vote
  list, in the format of `game/custom/hub/umc_mapcycle.txt`, so votes offer no other mode. `/etc/titan/map-cfg/` holds
  its own map configs, which run after the mode's. Two names are special (titantf/titan#7080): `mode.txt` holds one
  word, such as `vsh_`, and every map then runs the configs of that mode, normal TF2 maps too. `every_map.cfg` runs on
  every map and wins over what the plugins read from their own files. The Freak Fortress server in Malaysia has both in
  `game/custom/hub/own/freakfortress-my`: change them there, then copy that folder's files to `/etc/titan/map-cfg/` and
  to `cfg/sourcemod/map-cfg/zz-server/` on the server. They count from the next map. `setup.sh` installs the vote list
  and the map configs on every run. All must be readable by everyone.
- `TITAN_CBASENPC=1`: the CBaseNPC extension. Without it Slender Fortress does not load, `slender_` maps play as plain
  maps, and pets fly. A settings file that `setup.sh` writes has it. An older file without the line keeps it off
  (titantf/titan#1289).
- MvM: `titan-mvm-challenges titan-revives titan-robotweapons titan-legends` in `TITAN_PLUGINS`, next to the default
  set. Without them there are no challenge rules, revive markers, weapons from robots or Legends.
- `/srv/titan/secrets/staff-webhook` (root, mode 600): the staff channel's webhook address, one line. The
  [health check](HEALTH-CHECK.md) uses it when the website cannot pass a message on.
