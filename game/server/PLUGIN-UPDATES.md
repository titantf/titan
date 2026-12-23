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
  `--rollback` (puts back the files the last pull replaced). It never deletes a plugin.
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

The published build (Admin, Servers, Builds; the build each server compares its own with) follows `titan stable`
by itself (titantf/titan#952): the API job `published-build-sync` reads the `plugins-stable` manifest every 5
minutes and publishes its `version` (3.1.0.N), tag and commit, also after a rollback. When a server reports a newer
build than the published one, the API reads the manifest at once (titantf/titan#1072). Every Titan plugin, including
the server's own ones in `game/server/plugins/` (titan-lock, titan-ware, titan-chattag, ...), carries that number.
Third-party plugins keep their upstream version, and the old Hub's builds without source here (resize, votemute,
betherobot, extendmap, ...) keep the 1.0 or 2.0 they were compiled with.

- Install: `sudo sh game/server/plugin-pull-install.sh <instance> github <plugins dir>`. Timer and updates
  start off. It also puts the GitHub CLI (pinned by sha256) into `/usr/local/lib/plugin-pull`. List the repos in
  `/etc/plugin-pull/<instance>.sources` (`plugin-sources.example`), set `updates on` there and enable the timer.
- Off: `updates off` in that file. It is read on every run.
- Only `.smx` files that are already in `plugins/` are replaced, and each repo only its own plugins (`REPOS`
  in `plugin_github.py`; add a new server plugin there). No config is touched except the MvM goal files below.
- The `titan` line also brings Titan's gamedata and translations, as `setup.sh` does (#828: a plugin newer than the
  server's gamedata fails to start): `gamedata/*.txt` of the release is replaced, a `translations/*.txt` only added when
  the server has none. They come out of the release zip (`titan-plugins.zip`, sha256 checked against the attested
  manifest, then each file against its own line) and are swapped in before the plugins. The log names what it leaves
  to `setup.sh` (other repos, translation subfolders, changed translations).
- The `titan` line also brings the goal files of the MvM challenges (#1551): `configs/mvm-challenges/*.cfg` of the
  release is replaced and new ones are added, from the same checked zip, with the same backup and rollback, only on a
  server that has that folder (`setup.sh` with `TITAN_GAMEMODES=mvm` makes it). A push that changes only
  `game/custom/mvm/challenges/` or `game/custom/mvm/guide/` (the guide files of titan-mvm, #1603, same folder) makes a
  release too. A file that left the repo stays until `setup.sh` runs. A server
  installed before this needs `plugin-pull-install.sh` once more: the service may only write to the folders it names.
- Load at once on an empty server, one chat warning per map (#1170, `plugin_load.py`): after every run root (`--say`)
  looks for pulls made since the current map started (SourceMod's `logs/L<date>.log` line `-------- Mapchange to <map>
  --------`). Staged files waiting and no human player (`players.py`, public query on `PLUGIN_GAME_PORT`, default 27015):
  it writes `changelevel <same map>` into the srcds console pipe (`PLUGIN_CONSOLE` in `/etc/plugin-pull/<instance>.env`),
  once the map has run a minute and at most once per 5 minutes. The journal says
  `titan-plugin-pull: no human players, changelevel <map> to load N staged plugin updates (<tag>)`, then at the new map
  start `titan-plugin-pull: loaded N staged plugin updates on an empty server (<tag>, map <map>)`. With players on (or
  no answer from the server) nothing reloads: `sm_say Plugin update <newest tag> is ready: it installs at the next map
  change.` goes out once per map; later releases on the same map log `chat warning already given on this map`. No map
  start in the SourceMod logs: no reload, one warning per pull as before. State in `/var/lib/plugin-pull`.
- With players on, an update waits at most a few hours (#1527, `titan-server/staged.sp`): after 3 hours chat says that
  the map changes when this round ends, and it goes to the next map then. No round end in 6 hours: the map changes with
  a warning 10, 5 and 1 minute before. Not on Mann vs. Machine (its maps change with the missions) and not on `gm_`
  sandbox maps (a map change removes what players built). The SourceMod log says `Plugin update waited <n> min`.
- `--status` also says `staged, not loaded yet: ...` or `loaded: no pull since the map <map> started at <time>`.
- Speed: the timer runs every minute and production uses `delay 0`; the release is up about a minute after a push to
  main, so a push is staged on the servers within about 3 minutes and loads at the next map change.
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
- Roll back one server: `sudo plugin-pull-rollback <instance>`, then change the map (or wait for the next one).
  It undoes the last pull (all repos in it). Those releases are not pulled again (`held.json` in the backup folder).
  To see it work on a real, empty TF2 server: run the workflow `plugin-rollback-test.yml` by hand.
- Never back by itself: right after a release GitHub can serve the previous `plugins-stable` manifest again for a minute
  or two. A line with `stable` takes nothing when the offered release is older than the one last installed from that
  repo (`installed.json` in the backup folder, compared as numbers: .99 is older than .100). The journal says `older
  than <tag> installed here, not taken`. A tag that cannot be compared is not taken either and the run fails. A server
  without a record takes what is offered, as before, and has one from then on. `plugin-pull-rollback` and a line with a
  release tag still go back.
- Roll back every server: in the repo set the variable `PLUGINS_STABLE_HOLD=true` and run its release workflow
  by hand with `promote` set to the older tag (new servers and the published build follow that). Servers that already
  have a newer release refuse it: also put that tag in place of `stable` in `/etc/plugin-pull/<instance>.sources` on
  each server (`titan plugins-v3.1.0.<n>`), and `stable` again once a fixed release is out.
- With `titan` in the file, the stable release also replaces plugins that `setup.sh` built from another commit.
  Set `updates off` before testing such a build.

The sha256 shows that a download is whole. The attestation shows that the shared workflow built it from the default
branch, so a release made or edited by hand is refused. It does not stop somebody who can push to that branch. An older
attested release is refused only by a server that recorded a newer one. A plugin can do anything the game server's user can. So
keep 2FA and branch protection on the repos, keep the delay, and pin the repos that rarely change.
Tests: `python3 game/server/plugin_github_test.py` and `python3 game/server/plugin_load_test.py`.

## x1000 weapon config from Weapon-Multipliers (Titan #60)

The x1000 servers keep `configs/x1000.default.txt` on the `plugins-stable` release of `titantf/Weapon-Multipliers`:
a weapon change merged there reaches the servers by itself. `weapon-config-pull.py` (root, timer every 5 min) checks
the release's attestation as above, downloads `x1000-safe.zip`, checks its sha256 against the attested manifest and
takes only the config out of it. It must parse with the root `tf2x1000_base_items`, at least 100 weapons and no value
over 7 characters. When it differs from the server's file it first warns in chat through the console pipe
(`sm_say Weapon stats update <tag> is ready: it installs at the next map change.`), then swaps the file in by rename.
The plugin reads its config when a map starts, so the stats change at the next map change; no warning (no server), no
install. The plugin itself (`.smx`) and the x-1/x100 configs are never touched: the Titan servers build their own.

The list of the MvM servers, `configs/x1000.mvm.txt` (#1517), is not in that release: `setup.sh` installs it from this
repo, and a change needs a copy to the four MvM servers.

- Install (timer and updates ON): `sudo sh game/server/weapon-config-pull-install.sh /srv/tf2/server/tf/addons/sourcemod/configs`.
  Settings in `/etc/weapon-config-pull.conf`: `updates on|off` (read on every run), `mode safe|pure`, `delay <minutes>`
  (default 5), `console <pipe>`. Logs: `journalctl -u weapon-config-pull`.
- Status: `sudo python3 /usr/local/lib/plugin-pull/weapon-config-pull.py --config <file> --status`.
- Roll back: the same with `--rollback`, then change the map. That release is held, a newer one is taken.
- `setup.sh` leaves the file alone once the follower has installed one, so a restart does not put the repo copy back.
- Tests: `python3 game/server/weapon_config_pull_test.py`.
