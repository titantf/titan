# Idle server

A server to leave the game open on (titantf/titan#1530). titan-mvm-2, before that HK 2 MvM, is the
first one since 23 Dec 2026. It runs `achievement_engineer` and nothing else,
on the 32-bit `srcds_run` like every other server (the 64-bit one crashed it and ran without the anti-cheat).

`TITAN_IDLE=1` writes `titan_idle 1` to `server.cfg`. titan-server (`titan-server/idle.sp`) then:

- respawns a dead player at once (0.1 seconds, no death animation or freeze cam);
- takes away the time limit, bots and the team limit, and keeps all talk off;
- names the server `titan.tf <place> | Idle` and its gamemode `Idle`.

Players damage each other as on any server. An AFK player gets no protection in the spawn room, on an idle
server and on every `achievement_*` map (`titan-players/idle.sp`); normal maps keep it.

Nobody is kicked for being AFK, as on every Titan server, and the other AFK rules are the same as elsewhere.

## Turn a server into an idle server

1. Keep the old settings: `sudo cp -a /etc/titan /srv/titan/state/backup-idle-$(date +%Y%m%d)`, and
   `/etc/plugin-pull` next to it.
2. Change these lines of `/etc/titan/server.env`. Leave out the x1000 and MvM plugins
   (`titan-mvm titan-mvm-challenges titan-revives titan-robotweapons titan-legends`) and the ones that need
   fights (`titan-bounty titan-missions titan-minigames`) from `TITAN_PLUGINS`:

   ```bash
   TITAN_HOSTNAME="titan.tf HK | Idle"
   TITAN_MAP=achievement_engineer
   TITAN_MODE=
   TITAN_GAMEMODES=0
   TITAN_IDLE=1
   TITAN_HUB_PLUGINS="unrestricted_fov killstreak sheens pets_tf2 EdictLimiter votemute voicepitch spec list_disconnections adminsmite tf2spafixer workshopbrowserstrip dynamic_motd trails-chroma saysounds stuck idlesystem default-dance smugdance supersprayhandler preventnsfwsprays tf_tauntem"
   ```

   No `footprints`: it needs tf2attributes, which only `TITAN_MODE=x1000` installs.

3. `sudo cp /srv/titan/src/game/server/rotations/idle.txt /etc/titan/mapcycle.txt`
4. x1000 weapon settings must not come back: `sudo systemctl disable --now weapon-config-pull.timer`. In the
   server's `/etc/plugin-pull/*.sources`, remove the `Machine-Attacks` line and keep `titan stable`.
5. With nobody on, run `sudo /srv/titan/src/game/server/setup.sh`. It moves every plugin that is not named
   to `plugins/disabled/`, and plugin updates never put one back from there.
6. On the site (Admin, Server templates) move the server to the template "Idle". In the server's settings set
   the tag `idle` and take `mvm` off, so the server list and matchmaking stop treating it as an MvM server.
   Until then the site keeps sending the old template and its map pool, and the server leaves its map.

The log shows `Idle server on: ...` on every map start. To go back, copy the kept files back, turn the timer
on again and run setup when nobody is on.

An admin can do the same with the server template "Idle" (Admin, Server templates): it sets `titan_idle 1`,
the one-map pool, and turns the x1000 and MvM plugins off. It applies at the next map change.
