#!/usr/bin/env bash
# The missions of titan.tf reach this server by themselves (titantf/titan#5310). Before, only setup.sh brought them, so a
# mission with a new name was on the site and not on the servers. titan-mission-pull.timer runs this every 5 minutes;
# mission-pull-install.sh installs it.
#
#   mission-pull.sh        (user tf2) takes game/custom/mvm at the commit the live site runs, and installs it with
#                          setup-missions.sh, the same steps as setup.sh, while nobody plays
#   mission-pull.sh load   (root, after it) loads the map again on the empty server, so the game reads the new files.
#                          missions/reload stays until a map started after the files went in: until then it tries again
#
# - The commit comes from titan.tf/api/version and has to be on main: a commit of a fork or a branch is refused. It only
#   goes forward: when the site goes back to an older release, the missions stay.
# - Only files are taken from main. The scripts that install them are root's copies in /srv/titan/bin/missions, and they
#   run as tf2, so a push to main runs nothing here.
# - The download needs no empty server, the change does: two looks without a player, no TF2 update, no setup.sh, and
#   state/mission-files.lock free (a folder: whoever makes it may change mission files). The mission files from before are
#   in missions/before.tgz.
# - missions/commit and missions/tree say what is installed. Remove both to install it again.
# Look: journalctl -u titan-mission-pull -n 20
set -euo pipefail
R=${TITAN_ROOT:-/srv/titan}; TF=${TITAN_TF:-/srv/tf2/server/tf}; SM=$TF/addons/sourcemod
REPO=${TITAN_REPO_URL:-https://github.com/titantf/titan.git}; SITE=${TITAN_VERSION_URL:-https://titan.tf/api/version}
FIFO=${TITAN_CONSOLE_FIFO:-/run/alchemy-console/titan-tf2.fifo}; PAUSE=${TITAN_PAUSE:-10}
W=$R/missions; G=$R/bin/missions; SRC=$W/src; LOCK=$R/state/mission-files.lock
AGAIN=75   # nothing is wrong, the next run tries again
TITAN_PORT=27015 TITAN_GAMEMODES=0
if [[ -f ${TITAN_ENV:-/etc/titan/server.env} ]]; then . "${TITAN_ENV:-/etc/titan/server.env}"; fi

say() { echo "missions: $*"; }
query() { timeout 15 python3 -I "$R/bin/players.py" "$@" local "$TITAN_PORT" 2>/dev/null || true; }
later() { say "$*"; exit $AGAIN; }

if [[ ${1:-} == load ]]; then
	[[ -e $W/reload ]] || exit 0
	if [[ ${TITAN_IDLE:-0} == 1 ]]; then rm -f -- "$W/reload"; exit 0; fi   # no map of an idle server reads missions (#6148)
	# The map and its start come from SourceMod's log (plugin_load.py checks the name). The public query says the mission's
	# name on an MvM server, and changelevel knows only maps.
	read -r start map < <(timeout 15 python3 -IBc 'import sys
sys.path.insert(0, sys.argv[1])
import plugin_load
start, name = plugin_load.map_start(sys.argv[2]) or (0, None)
print(int(start), name or "")' "$G/server" "$SM") || exit 0
	files=$(stat -c %Y -- "$W/reload") || exit 0
	if (( start > files )); then
		rm -f -- "$W/reload"
		say "$map started with the new files"
		exit 0
	fi
	(( $(date +%s) - start >= 60 )) || exit 0   # a map that starts right now is left alone
	[[ -n $map && $(query) == 0 && -p $FIFO ]] || exit 0
	timeout 5 sh -c 'printf "changelevel %s\n" "$1" > "$2"' sh "$map" "$FIFO" || exit 0
	say "nobody plays, $map loads again with the new files"
	exit 0
fi

# This runs as tf2 already: the helpers that setup.sh gives the parts below need no sudo here.
as_tf2() { "$@"; }
tf2_install() { install -C -m 644 "$@"; }
tf2_write() { local t; t=$(mktemp "$1.XXXXXX"); cat > "$t"; chmod "$2" "$t"; mv -fT "$t" "$1"; }

exec 9> "$W/run.lock"
flock -n 9 || exit 0
LOG=$W/log; : > "$LOG"
have() { [[ ! -f $W/$1 ]] || cat "$W/$1"; }

# ---- 1. which commit
commit=$(curl -fsS -m 20 "$SITE" | python3 -Ic 'import json, sys; print(json.load(sys.stdin)["commit"])') || later "titan.tf does not say its version"
[[ $commit =~ ^[0-9a-f]{40}$ ]] || { say "titan.tf gives no commit"; exit 1; }
[[ $commit != "$(have commit)" ]] || exit 0

# ---- 2. its files. tree:0: the history has only the commits, the folder's files come with the checkout.
if [[ ! -d $SRC/.git ]]; then
	rm -rf -- "$SRC" "$SRC.new"
	git clone -q --filter=tree:0 --no-checkout --no-tags --single-branch --branch main "$REPO" "$SRC.new" || later "GitHub does not answer"
	git -C "$SRC.new" sparse-checkout init --cone   # apart from "set": git 2.34 (Ubuntu 22.04) has no "set --cone"
	git -C "$SRC.new" sparse-checkout set game/custom/mvm
	mv -T -- "$SRC.new" "$SRC"
fi
# Of a run that was killed: git would refuse every later one, and keeps what it had not finished for two weeks.
find "$SRC/.git" \( -name '*.lock' -o -name gc.pid -o -path '*/objects/*/tmp_*' -o -path '*/objects/pack/.tmp-*' \) -type f -delete
# Each release adds packs. git puts them together in the fetch itself: by default it does that in the background, where
# systemd kills it when this script ends (#7031). One thread, as a game runs here.
for set in gc.autoDetach=false maintenance.autoDetach=false gc.autoPackLimit=20 pack.threads=1; do
	git -C "$SRC" config "${set%%=*}" "${set#*=}"
done
git -C "$SRC" fetch -q --no-tags origin main || later "GitHub does not answer"
git -C "$SRC" merge-base --is-ancestor "$commit" refs/remotes/origin/main || { say "$commit is not on main: refused"; exit 1; }
was=$(have commit)
if [[ $was =~ ^[0-9a-f]{40}$ ]] && git -C "$SRC" merge-base --is-ancestor "$commit" "$was"; then exit 0; fi
tree=$(git -C "$SRC" rev-parse --verify -q "$commit:game/custom/mvm") || { say "no missions in $commit"; exit 1; }
if [[ $tree == "$(have tree)" ]]; then echo "$commit" > "$W/commit"; exit 0; fi
git -C "$SRC" checkout -q --force --detach "$commit" || later "GitHub does not answer"

# ---- 3. an empty server
quiet() {
	[[ $(query) == 0 && ! -e $LOCK ]] && ! systemctl is-active -q titan-tf2-update.service 2>/dev/null \
		&& ! pgrep -f 'game/server/setup\.sh' >/dev/null
}
[[ ! -e $W/locked ]] || { rmdir -- "$LOCK" 2>/dev/null || true; rm -f -- "$W/locked"; }   # a run of this script that was killed
quiet && sleep "$PAUSE" && quiet || later "${commit:0:12} is ready and waits for an empty server"
mkdir -- "$LOCK" 2>/dev/null || later "${commit:0:12} is ready, somebody else changes mission files now"
trap 'rmdir -- "$LOCK" 2>/dev/null || true; rm -f -- "$W/locked"' EXIT
: > "$W/locked"

# ---- 4. in
(cd "$TF" && find scripts/population custom/*/scripts/population -name '*.pop' -print0 2>/dev/null || true) \
	| tar -C "$TF" --null -T - -czf "$W/before.new"
mv -f -- "$W/before.new" "$W/before.tgz"
[[ $(query) == 0 ]] || later "somebody joined, ${commit:0:12} waits"
VENDOR_CACHE=$W/cache
# A server with the list of the missions' own files keeps them current, also when MvM is not its main game.
# An idle server that was an MvM server before may still have the list, and needs none of them (#6148).
[[ ${TITAN_IDLE:-0} == 1 || ! -f $SM/configs/map-downloads.txt ]] || TITAN_GAMEMODES=mvm
: > "$W/reload"
. "$G/server/setup-missions.sh"
rm -rf -- "$VENDOR_CACHE"
bad=0
for f in "$G"/custom/mvm/population{,-community}/*.pop; do
	cmp -s -- "$f" "$TF/scripts/population/${f##*/}" || { bad=$((bad + 1)); say "not installed: ${f##*/}"; }
done
(( bad == 0 )) || exit 1
touch -- "$W/reload"   # a map that started while the files went in may have read the old ones
echo "$tree" > "$W/tree"; echo "$commit" > "$W/commit"
say "the files of ${commit:0:12} are installed"
