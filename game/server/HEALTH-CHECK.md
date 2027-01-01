# Health check

`health-check.sh` runs every 5 minutes on every server (`titan-tf2-health.timer`, titantf/titan#1803). It starts a
server that is down, and restarts one that hangs. A hang needs all of these: no map load in the last 4 minutes that did
not end, 7 unanswered public queries over 2 minutes, a console that wrote nothing in the last minute (typed commands left
out), and no answer to an `echo` typed into the console. A hang is over within about 10 minutes, and the console tail is
kept in `/srv/titan/crashes`.

It also tells staff in the tickets channel when the disk is 92% full, once a day until it is below 90% again
(titantf/titan#2422). Below 10% free the server downloads no new maps of its rotation.

It looks at the jobs around the game as well: map downloads, plugin updates, the x1000 weapon values, the live console,
the anti-cheat watch, the log copy, TF2 updates and the daily look at the files. When one is failing at 3 checks in a row
(10 minutes or longer), staff read its name and the end of its log in the tickets channel, once a day while it lasts
(titantf/titan#4169). A job that runs on but writes a Python error counts too, from its second error on. Nothing is restarted for it.

One server also looks at the website, which cannot say itself that it is down (titantf/titan#2428). After 3 checks in a
row without an answer (10 minutes) staff read it in the tickets channel, by the staff webhook (`/srv/titan/secrets/staff-webhook`, root, mode 600, one line), and once more when it
works again. Choose that server with `sudo touch /srv/titan/site-watch`. Only one, or staff get every message twice.

- What it decided: `journalctl -t titan-health`.
- Keep a stopped server down: `sudo touch /srv/titan/health-hold`, and remove the file afterwards. A TF2 update
  (`tf2-update.sh`) and a setup run (`setup.sh`) leave it down too.
- While `setup.sh` runs, the health check and the TF2 update do not start the game: `setup.sh` does that at its end.
- Install or update it alone, without a restart: `sudo sh game/server/health-check-install.sh`.

Do not go back to the query alone: a server that bans its own address (failed rcon logins) stops answering it for an
hour. On 23 Dec 2026 that restarted two servers with players on.

## Files behind main

The missions and their lists follow the live site by themselves (`mission-pull.sh`, below). No updater carries Attack on
Teufort and a few plugins: `setup.sh` or a person puts them on a server. `files-check.py` runs once a day (`titan-files-check.timer`) and compares them with main. When a file
is older or missing for 3 days or longer, staff read it in the tickets channel, and again every 7 days while it stays
(titantf/titan#3160). It changes nothing on the server.

- What differs now: `sudo python3 -I /srv/titan/bin/files-check.py --dry-run`. The last run: `journalctl -u titan-files-check`.
- Missions and lists (`game/custom/mvm`): `journalctl -u titan-mission-pull -n 20` says why they wait or fail. To install
  them again: `sudo rm /srv/titan/missions/{commit,tree}`, then `sudo systemctl start titan-mission-pull`.
- Attack on Teufort: install the release that `plugins/aot/pin.env` names, then its missions, then restart the empty server.
- A plugin of `plugin-pins.txt`: copy the build the list names from a server that has it. When a newer build goes on the
  servers, change the list in the same change.

A file that left main and is still on a server is not reported.

## Missions follow the live site

`mission-pull.sh` (`titan-mission-pull.timer`, every 5 minutes, titantf/titan#5310) takes `game/custom/mvm` at the commit
titan.tf runs and installs it with `setup-missions.sh`, the same steps as `setup.sh`: old mission names first, then the
popfiles, their scripts and lists, upgrade stations, soundscapes, and on MvM servers the models and sounds of the missions.
It waits until nobody plays, then loads the map again. The map's name comes from SourceMod's log: the public query says the
mission's name on an MvM server. `/srv/titan/missions/reload` is there until a map started with the new files; until then every
run on an empty server tries again. An idle server (`TITAN_IDLE=1`) gets the same files without the models and sounds, and
its map is not loaded again.

- Install or update it alone, without a restart: `sudo sh game/server/mission-pull-install.sh`. Needed again when one of its
  scripts changes: it takes only files from main, never scripts.
- Which commit is in: `cat /srv/titan/missions/commit`. The mission files from before: `/srv/titan/missions/before.tgz`.
- To change mission files by hand, first `sudo -u tf2 mkdir /srv/titan/state/mission-files.lock`, and `rmdir` it after.
- Not carried: map configs, talk files and map script guards (`map-cfg`, `ma-talk`, `vscripts`). `setup.sh` brings those.
