# Plugin updates without a restart (plugins.titan.tf)

A build host publishes compiled `.smx` files; each server pulls them and stages them for the next map
change. SourceMod reloads a plugin whose file changed when the map changes. On a server with no human
players that happens at once (below, #1170); with players on it waits for the map change. Nothing restarts
the server. For a change to `titan-api.smx` (other plugins depend on it) a restart is still the safe way.

- Publish (build host, key in `/srv/pool/secrets/r2-plugin-builds`, write access to the
  `titan-plugin-builds` bucket only): `python3 game/scripts/plugin-upload.py --target titan --version <sha> out/*.smx`.
  It uploads the files, then `plugins/<target>/manifest.json` (name, sha256, size per file).
  `--list` shows earlier manifests; `--restore <stamp>` makes one live again.
- Serve: Worker `titan-plugin-builds` at `https://plugins.titan.tf`, GET/HEAD only, answers only the
  game server IPs listed in its code; files are cached at the edge, the manifest never is.
- Pull (server, as `tf2`): `plugin-pull.py --target titan --plugins-dir <tf>/addons/sourcemod/plugins`
  downloads only changed files, checks size and sha256, swaps them in by rename and keeps the previous
  files in `<tf>/addons/sourcemod/plugin-pull-backup/<time>/` (last 5). `--dry-run`, `--status`,
  `--rollback` (puts back the files from before the last release). It never deletes a plugin.
- Install (timer OFF): `sudo sh game/server/plugin-pull-install.sh <instance> <target> <plugins dir>`.
  Turn on with `sudo systemctl enable --now plugin-pull@<instance>.timer` (every 5 min), off with
  `disable --now`. Logs: `journalctl -u plugin-pull@<instance>`.

`setup.sh` still moves any `.smx` that is not in `TITAN_PLUGINS`/`TITAN_SM_STOCK` to `plugins/disabled`,
so publish only plugins the server's settings list, or a later setup.sh run turns them off.

## GitHub Releases as the source

Each titantf plugin repo builds itself on GitHub (`titantf/.github` `sourcemod-plugin.yml`) and publishes a
release: the `.smx` files, a zip and `manifest.json` (sha256 of every file). The release `plugins-stable` of
a repo holds the manifest that servers follow. `--target github` uses these instead of plugins.titan.tf, with
the same staging, backups and rollback. Use one of the two sources per plugins folder, not both.

**Production follows `titan stable`** with `updates on` and `delay 0` on titan-test-1 (x1000), titan-mvm-1 and
titan-mvm-2 (instances `x1000` and `mvm`) since 19 Dec 2026: the attestation check passed there on plugins-v3.1.0.44
and .45. A plugin copied onto these servers by hand is put back to the release copy within a minute: ship by pushing
to main. Stop one server with `updates off` in its sources file. Pinned lines (`<repo> <tag> sha256=<sha256 of its
manifest.json>`) stay the way to hold a server on one release.

titan-test-1 also has the line `Zombie-Mod stable` since 25 Dec 2026 (#1755): `disabled/zombiemod.smx` follows the releases
of titantf/Zombie-Mod. A release that changes its config, gamedata or texts also needs the new version and sha256 in
`setup-addons.sh`, because this updater replaces only the plugin. The same goes for the line `Bowling stable`, on
titan-test-1 (`disabled/bowling.smx`) and titan-mvm-2 (`bowling.smx`) since 29 Dec 2026 (#5375).

The published build (Admin, Servers, Builds; the build each server compares its own with) follows `titan stable`
by itself (titantf/titan#952): the API job `published-build-sync` reads the `plugins-stable` manifest every 5
minutes and publishes its `version` (3.1.0.N), tag and commit, also after a rollback. When a server reports a newer
build than the published one, the API reads the manifest at once (titantf/titan#1072). Every Titan plugin, including
the server's own ones in `game/server/plugins/` (titan-lock, titan-ware, titan-chattag, ...), carries that number.
Third-party plugins keep their upstream version, and the old Hub's builds without source here (resize,
betherobot, ...) keep the 1.0 or 2.0 they were compiled with.

- Install: `sudo sh game/server/plugin-pull-install.sh <instance> github <plugins dir>`. Timer and updates
  start off. It also puts the GitHub CLI (pinned by sha256) into `/usr/local/lib/plugin-pull`. List the repos in
  `/etc/plugin-pull/<instance>.sources` (`plugin-sources.example`), set `updates on` there and enable the timer.
- Off: `updates off` in that file. It is read on every run.
- Only `.smx` files that are already in `plugins/` are replaced, and each repo only its own plugins (`REPOS`
  in `plugin_github.py`; add a new server plugin there, and run `plugin-pull-install.sh` once more on the servers that
  have it). The copies that map configs load by hand count too: `plugins/disabled/`, and there `slender/` (Slender Fortress),
  `randomizer/` (our build of Randomizer, #2904), `mannvsmann/` (our build of MannVsMann, #6331) and `freakfortress/` (our build of Freak Fortress 2's main plugin, #5209). The ten map vote plugins (`umc-*`, #3341) come with a release too, all
  from one build, for they share functions. No config is touched except the MvM goal files, the
  Slender Fortress boss files and the lists below.
- The `titan` line also brings Titan's gamedata and translations, as `setup.sh` does (#828: a plugin newer than the
  server's gamedata fails to start): `gamedata/*.txt` of the release is replaced, a `translations/*.txt` only added
  when the server has none. `gamedata/custom/*.txt` goes the same way: values that win over SourceMod's own files.
  They come out of the release zip (`titan-plugins.zip`, sha256 checked against the attested manifest, then each file
  against its own line) and are swapped in before the plugins. The log names what it leaves to `setup.sh` (other
  repos, other translation subfolders, changed translations of others).
- The phrase files of Titan's own plugins (#2055), `translations/titan-*.phrases.txt` and
  `translations/<language>/titan-*.phrases.txt`, are replaced as well as added, for a plugin stops at each text that its
  phrase file does not have. They come from the same checked zip, are in place before the plugins, and go back with them
  in a rollback. A release that has such a file but no zip is not taken. `core.phrases.txt`, `common.phrases.txt` and
  every other phrase file on a server stay its own. An updater installed before this change only adds a
  `titan-*.phrases.txt` the server does not have: run `plugin-pull-install.sh` once on each server before the first
  release that changes one. `translations/sf2.phrases.txt`, the texts of our Slender Fortress build, goes the same way
  since #2864: run it once more on the Slender server. So do the texts of our builds of other plugins: `tradechat`,
  `customvotes`, `gamevoting`, `rockthevote` and `ultimate-mapchooser.phrases.txt`.
- One plugin uploaded by hand brings no phrase file. Ship a changed text with a release, or run `setup.sh`.
- The `titan` line also brings the goal files of the MvM challenges (#1551): `configs/mvm-challenges/*.cfg` of the
  release is replaced and new ones are added, from the same checked zip, with the same backup and rollback, only on a
  server that has that folder (`setup.sh` with `TITAN_GAMEMODES=mvm` makes it). A push that changes only
  `game/custom/mvm/challenges/` or `game/custom/mvm/guide/` (the guide files of titan-mvm, #1603, same folder) makes a
  release too. A file that left the repo stays until `setup.sh` runs. A server
  installed before this needs `plugin-pull-install.sh` once more: the service may only write to the folders it names.
- The `titan` line also brings the boss files of Slender Fortress (#2726): every `.cfg` of `configs/sf2` with its folders is
  replaced and new ones are added, from the same checked zip, only on a server that has that folder (`setup-addons.sh` makes
  it). A rollback puts the old ones back and takes the new ones away, for the plugin loads every boss file it finds. A push
  that changes only these files makes a release too. A boss that left the repo stays until it is deleted by hand, and new
  models and sounds still come with `setup-slender.sh` and FastDL: put those in place before the boss file. A server
  installed before this needs `plugin-pull-install.sh` once more.
- The same goes for the boss files of Freak Fortress (#5070): every `.cfg` of `configs/freak_fortress_2`, and
  `characters.cfg` (the boss list), `modifiers.cfg` (the difficulties) and `loadout.cfg` of `data/freak_fortress_2`. The
  boss files of the Freak Fortress release that this repo does not have still come with `setup-addons.sh`, and so do new
  models and sounds. A server installed before this needs `plugin-pull-install.sh` once more.
- The `titan` line also replaces the lists its plugins read (#2590): `configs/pets.cfg`, `configs/sb_weapons.cfg`
  (Smash), `configs/titan/precache.default.txt`, `content-defaults.txt`, `bootstrap.default.json`,
  `configs/titan/modes/*.ini`, and the weapon lists `configs/x10.default.txt`, `x10.vshff2.txt`, `x1000.mvm.txt` and
  `x1000.pvp.txt`, from the same checked zip, with the same backup and rollback, and only where the server has the
  file. Do not edit these on a server: `setup.sh` and the next release put the repo's file back. A server installed
  before this needs `plugin-pull-install.sh` once more.
- Load at once on an empty server, one chat warning per map (#1170, `plugin_load.py`): after every run root (`--say`)
  looks for pulls made since the current map started, or in the 10 seconds before it (SourceMod's `logs/L<date>.log`
  line `-------- Mapchange to <map> --------`). Staged files waiting and no human player (`players.py`, public query
  on `PLUGIN_GAME_PORT`, default 27015): it writes `changelevel <same map>` into the srcds console pipe
  (`PLUGIN_CONSOLE` in `/etc/plugin-pull/<instance>.env`), once the map has run a minute and at most once per 5
  minutes. The journal says `titan-plugin-pull: no human players, changelevel <map> to load N staged plugin updates
  (<tag>)`, then at the new map start `titan-plugin-pull: loaded N staged plugin updates on an empty server (<tag>,
  map <map>)`. With players on (or no answer from the server) nothing reloads: `sm_say Plugin update <newest tag> is
  ready: it installs at the next map change.` goes out once per map; later releases on the same map log `chat warning
  already given on this map`. No map start in the SourceMod logs: no reload, one warning per pull as before. State in
  `/var/lib/plugin-pull`.
- With players on, an update waits at most a few hours (#1527, `titan-server/staged.sp`): after 3 hours chat says that
  the map changes when this round ends, and it goes to the next map then. No round end in 6 hours: the map changes with
  a warning 10, 5 and 1 minute before. Not on Mann vs. Machine (its maps change with the missions) and not on `gm_`
  sandbox maps (a map change removes what players built). The SourceMod log says `Plugin update waited <n> min`.
- Not during a New Year show (#2770, `plugin_pause.py`): from 10 minutes before to 10 minutes after each of the 27 shows
  (every full hour from 31 December 10:00 UTC to 1 January 12:00 UTC) nothing is pulled, no uploaded plugin is installed
  and no empty server is reloaded, and `titan-server/staged.sp` does not change the map. The journal says `New Year show:
  updates wait until <time> UTC`, and the first run after that catches up. A rollback always works. For an urgent fix:
  `sudo touch /etc/plugin-pull/now` on that server, which counts for one hour. A server installed before this needs
  `plugin-pull-install.sh` once more. Not held, on purpose: `weapon-config-pull` (one line in chat, the stats load at
  the next map change). `tf2-update.sh` still updates an empty server at once; with players on, the restart for a TF2
  update waits until the pause is over, 20 minutes at most, and then comes with a warning 1 minute before.
- `--status` also says `staged, not loaded yet: ...` or `loaded: no pull since the map <map> started at <time>`.
- Speed: the timer runs every minute and production uses `delay 0`; the release is up about a minute after a push to
  main, so a push is staged on the servers within about 3 minutes and loads at the next map change.
- A new event waits for the site (#2033, `plugin_events.py`): the site goes live up to half an hour after a plugin, and
  titan-api drops an event the site does not know (on 25 Dec ten streak bonuses were lost). So a titan release names the
  events its plugins send (`event-types.json`, made by `game/scripts/event_types.py`, sha256 under `extras` in
  `manifest.json`), and before a server takes it, it asks the live site with its own key which events that knows
  (`GET /api/game/v1/bootstrap`, the list titan-api uses). One is missing: nothing is staged, the journal says `waits:
  the live site does not know <event> yet`, and the next run asks again a minute later. The site does not answer: the
  run fails and the next one tries again. A release without a new event goes through at once.
  Every release after the one with the new event waits too, because it has the same event: ship the site. To take one
  release anyway, pin it (below); a pinned line is never held. A server without a key takes everything: it sends nothing.
- Do not list `Weapon-Multipliers` on a server that `setup.sh` built: the `tf2x10` and `tf2x1000` of that repo need
  the TF2Items extension, the builds in `game/server/plugins` do not.
- `delay <minutes>`: a release is taken only after this server has seen it unchanged for that long.
- Pin: `<repo> <tag> sha256=<sha256 of its manifest.json>`. Nothing changed on GitHub reaches the server then, and
  nothing else is checked: look at the release before you pin it.
  `gh release download <tag> -R titantf/<repo> -p manifest.json -O - | sha256sum`.
- Any line without `sha256=` needs the release's `manifest.sigstore.json`: GitHub's signed statement that this
  `manifest.json` was made by `titantf/.github` `sourcemod-plugin.yml` for that repo, from its default branch, on a
  GitHub-hosted runner. `gh attestation verify` checks it before any plugin is downloaded. It needs no token, but it
  does need `tuf-repo.github.com` and `tuf-repo-cdn.sigstore.dev`. No gh, no attestation, a wrong one or no network:
  that line is refused, the other lines go on. A repo that renames its default branch needs a change in `MAIN`.
- Roll back one server: `sudo plugin-pull-rollback <instance>`, then change the map (or wait for the next one). It
  undoes the last pull (all repos in it), and the pulls right before it that took a part of the same release: a file
  that was repaired later, or files that only a newer updater takes. Those releases are not pulled again (`held.json`
  in the backup folder), not even when a line names their tag: take the sha256 of that manifest out of `held.json`
  first. To see it work on a real, empty TF2 server: run the workflow `plugin-rollback-test.yml` by hand.
- Never back by itself: right after a release GitHub can serve the previous `plugins-stable` manifest again for a minute
  or two. A line with `stable` takes nothing when the offered release is older than the one last installed from that
  repo (`installed.json` in the backup folder, compared as numbers: .99 is older than .100). The journal says `older
  than <tag> installed here, not taken`. A tag that cannot be compared is not taken either and the run fails. A server
  without a record takes what is offered, as before, and has one from then on. `plugin-pull-rollback` and a line with a
  release tag still go back.
- Cut off halfway (#5031): a pull or rollback that a reboot, a kill or a full disk stops goes back to the previous files at
  the next run, a minute later, and the release is then taken again as a whole. So old and new plugins do not stay
  together, and one rollback undoes all of it. The journal says `was cut off, undone`. A server installed before this
  needs `plugin-pull-install.sh` once more.
- Roll back every server, one command from a PC with the Azure CLI (`plugins-back.sh`, #3251), about a minute:
  `GROUP=<resource group> SERVERS="<machine> <machine> ..." game/server/plugins-back.sh titan plugins-v3.1.0.<n>`.
  It puts that release in place of `stable` in `/etc/plugin-pull/<instance>.sources` on each server and updates at once,
  so later releases stay away. The old plugins load at the next map change, at once on an empty server; no restart. With
  `titan stable` the servers follow new releases again, without arguments it only reads. It replaces files
  but takes none away: a boss file or custom weapon that only the newer release has stays. Use this and not
  `plugin-pull-rollback` for a bad release: that one lets the next release from main in.
  New servers and the published build still follow `stable`. To move that back too, set the variable
  `PLUGINS_STABLE_HOLD=true` in the repo and run its release workflow by hand with `promote` set to the older tag.
  Keep `PLUGINS_STABLE_HOLD=true` until the fixed release is out: without it a newer say sounds list starts a release
  from main by itself, and that undoes the rollback.
- With `titan` in the file, the stable release also replaces plugins that `setup.sh` built from another commit.
  Set `updates off` before testing such a build.

The sha256 shows that a download is whole. The attestation shows that the shared workflow built it from the default
branch, so a release made or edited by hand is refused. It does not stop somebody who can push to that branch. An older
attested release is refused only by a server that recorded a newer one. A plugin can do anything the game server's user can. So
keep 2FA and branch protection on the repos, keep the delay, and pin the repos that rarely change.
Tests: `python3 game/server/plugin_github_test.py`, `plugin_github_files_test.py`, `plugin_cutoff_test.py`,
`plugin_events_test.py`,
`plugin_pause_test.py` and `python3 game/server/plugin_load_test.py`.

## Plugins admins upload in the portal (#1749)

Admins upload a plugin at `/admin/servers/plugins/uploads` and pick servers, server templates or game modes. The same
service brings it to the server: `plugin_uploads.py` runs first in `plugin-pull@<instance>.service`, as the game user.

- Every minute it reads the server's own list, `GET /api/game/v1/plugins/uploads`, with the key in
  `configs/titan/api.cfg`. No key, or a site without that route: it does nothing.
- It downloads and checks every file first, then swaps them in. They load at the next map change; an empty server
  changes to its own map at once and players get one chat line per map, as with an update above.
- It writes only in `plugins`, `gamedata`, `translations`, `configs` and `data`, and never a plugin or config that
  Titan's releases manage. A file that was there before goes to `plugin-uploads/originals/` and comes back when the
  upload leaves the server.
- It tells the site what is installed. With the plugin report of the server the site knows whether it loaded. If not,
  the list goes back to the last version that worked there, and the staff log says so.
- `setup.sh` moves plugins it does not know to `plugins/disabled` when a server starts: the next run puts an uploaded
  one back within a minute, for the next map.
- `updates off` in the sources file does not stop uploads. Stop them by removing the upload in the portal, or with the
  timer.
- A plugin a sponsor uploads (#672) comes this way too, once an admin approves it under **Plugins from sponsors** on the same
  page. It goes to the sponsored server only. It leaves that server when the sponsorship ends or changes owner. The same
  file cannot be in an upload of staff and one of a sponsor at once.
- Turn it on: run `plugin-pull-install.sh` again on the host with the same arguments. The timer stays as it was.
- Look: `journalctl -u plugin-pull@<instance> -n 50` and `<sm>/plugin-uploads/installed.json`.
- Tests: `python3 game/server/plugin_uploads_test.py`.

## Say sounds from titantf/Saysounds (Titan #153)

A list merged into `master` of `titantf/Saysounds` (`saysounds.cfg`) reaches every server by itself, in
`titan-saysounds.smx`. The servers need nothing new: it comes with the plugin release above, with its checks, backup and
rollback, and plays from the next map change on (at once on an empty server).

- Every 15 minutes `.github/workflows/saysounds.yml` compares the newest good list with the one in the stable release
  (`saysounds-commit.txt` under `extras` in `manifest.json`, the sha256 of its commit id) and starts
  `plugin-release.yml` when they differ, at most once an hour. GitHub often starts such runs some minutes late. Without
  the wait: `gh workflow run saysounds.yml --repo titantf/titan`.
- `game/scripts/saysounds.py` checks the list in the build: the whole file must parse, a word has only small letters,
  digits, spaces and `* ' ! ? . , -`, a file is a plain path under `sound/` that TF2 has (names from
  `SteamDatabase/GameTracking-TF2`), and all of it must fit the plugin (64 sounds with those of the shop). One mistake
  and the whole list is skipped.
- A bad list never ships: the newest good merged one stays and the run says `titantf/Saysounds <commit> is not used`
  with the line and the reason. Pull requests, forks and other branches are never read.
- The list or TF2's file names cannot be read: the run is red, and a plugin release made at that moment has no
  `titan-saysounds.smx`. The servers keep the one they have; the next run brings it.
- The list changes clips and adds words. It cannot take away a sound of the shop (`packages/contracts/src/say-sounds.ts`).
  A new word has no shop item: everyone can play it while `titan_saysounds_must_own` is 0, nobody while it is 1. To sell
  it, add it to that file and to `titan-saysounds/sounds.sp`.
- Undo a list: revert the merge in `titantf/Saysounds`. Stop all lists: `PLUGINS_STABLE_HOLD=true`, which also stops
  every other plugin release.
- Players download nothing, because only TF2's own sounds are allowed. A sound file of our own is refused.
- The plugin says at each start `say sounds: <n> sounds, <n> in the shop`. Test: `python3 game/scripts/saysounds_test.py`.

## x1000 weapon config from Weapon-Multipliers (Titan #60)

The x1000 servers keep `configs/x1000.default.txt` on the `plugins-stable` release of `titantf/Weapon-Multipliers`:
a weapon change merged there reaches the servers by itself. `weapon-config-pull.py` (root, timer every 5 min) checks
the release's attestation as above, downloads `x1000-safe.zip`, checks its sha256 against the attested manifest and
takes only the config out of it. It must parse with the root `tf2x1000_base_items`, at least 100 weapons and no value
over 7 characters. When it differs from the server's file it first warns in chat through the console pipe
(`sm_say Weapon stats update <tag> is ready: it installs at the next map change.`), then swaps the file in by rename.
The plugin reads its config when a map starts, so the stats change at the next map change; no warning (no server), no
install. The plugin itself (`.smx`) and the x-1/x100 configs are never touched: the Titan servers build their own.

The list of the MvM servers, `configs/x1000.mvm.txt` (#1517), and the list of the normal x1000 maps,
`configs/x1000.pvp.txt` (#1924), are not in that release: `setup.sh` installs them from this repo, and a change comes
with the next plugin release (the `titan` line above) to each server that has the file.

- Install (timer and updates ON): `sudo sh game/server/weapon-config-pull-install.sh /srv/tf2/server/tf/addons/sourcemod/configs`.
  Settings in `/etc/weapon-config-pull.conf`: `updates on|off` (read on every run), `mode safe|pure`, `delay <minutes>`
  (default 5), `console <pipe>`. Logs: `journalctl -u weapon-config-pull`.
- Status: `sudo python3 /usr/local/lib/plugin-pull/weapon-config-pull.py --config <file> --status`.
- Roll back: the same with `--rollback`, then change the map. That release is held, a newer one is taken.
- `setup.sh` leaves the file alone once the follower has installed one, so a restart does not put the repo copy back.
- Tests: `python3 game/server/weapon_config_pull_test.py`.
