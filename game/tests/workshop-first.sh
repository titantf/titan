#!/bin/bash
# The first Steam Workshop map after a server start, on a real TF2 server (titantf/titan#5205). Steam then writes reports
# of itself while the game waits. .github/workflows/workshop-first.yml runs it as root on a throwaway GitHub-hosted runner,
# never on a live server.
#
#   workshop-first.sh <out dir>
#
# Three servers, one after the other:
#   new    without titan-mapfetch: the first download is a map the server does not have
#   again  without titan-mapfetch: the first download is a map it has already
#   fixed  with titan-mapfetch: it asks for a map it has right after the start, then comes a map it does not have
# On the last one, also map changes (titantf/titan#6327): to a Workshop map that does not exist, where the server has to go
# on as if nothing was asked, and to one it does not have, which has to be downloaded before the change.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/workshop-console LOG=/var/log/srcds.log
MAP_A=2612187049 MAP_B=2907152332 MAP_C=2325686639 NO_MAP=1 # small maps of the hub's list, 1 to 3 MB each, and no map
say() { echo; echo "=== $*"; }
scrub() { sed -E 's/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/x.x.x.x/g'; } # the artifact is public
die() { echo "FAILED: $*"; tail -n 60 "$LOG" 2>/dev/null | scrub || true; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins
bash "$ROOT/game/scripts/vendor.sh" fetch sourcemod /tmp/sm
S=/tmp/sm/addons/sourcemod/scripting
for p in game/tests/workshop-first-test game/server/plugins/titan-mapfetch; do
	(cd "$ROOT/$(dirname $p)" && $S/spcomp64 "$(basename $p).sp" -i"$S/include" -i"$ROOT/game/tf/addons/sourcemod/scripting/include" -v0 \
		-o"/tmp/plugins/$(basename $p).smx") || die "$p does not compile"
done

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/*.smx
mkdir -p $SM/logs $SM/data
cp /tmp/plugins/workshop-first-test.smx $SM/plugins/
cat >$TF/cfg/server.cfg <<'CFG'
hostname "first workshop map"
sv_lan 0
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
tf_bot_quota 0
log on
sv_logecho 1
CFG
echo "sv_password \"$(openssl rand -hex 12)\"" >>$TF/cfg/server.cfg
chown -R tf2:tf2 $TF/addons $TF/cfg/server.cfg

send() { echo "$1" >&9; }
up() { pgrep -x srcds_linux >/dev/null; }
wait_for() { # seconds, regex: 1 when it did not come
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		! grep -qE "$2" $LOG || return 0
		up || die "the server stopped"
		sleep 1
	done
	return 1
}
start() {
	: >$LOG; rm -f $FIFO; mkfifo $FIFO; exec 9<>$FIFO
	cd $SRV
	setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 0 +maxplayers 24 +map koth_viaduct" /dev/null <$FIFO >>$LOG 2>&1 &
	for _ in {1..30}; do ! up || break; sleep 1; done
	wait_for 300 'WF ready' || die "the server did not start"
	wait_for 90 'Connection to Steam servers successful' || die "no Steam"
}
stop() { # name
	scrub <$LOG >"$OUT/$1.log"
	send quit
	for _ in {1..20}; do up || break; sleep 1; done
	pkill -9 -x srcds_linux || true
	exec 9>&-
	sleep 3
}
reports() { tr -d '\r' <$LOG | grep -cE '^/tmp/dumps/assert_.*\.dmp$' || true; } # Steam names the file of each report
have() { [[ -n $(find $SRV/steamapps/workshop/content/440/$1 -iname '*.bsp' -print -quit 2>/dev/null) ]]; }
sync() { # name, Workshop id: a download, its reports and the longest wait of the game in 20 s
	local before; before=$(reports)
	send wf_reset; sleep 1
	send "tf_workshop_map_sync $2"
	for _ in {1..20}; do sleep 1; done
	for _ in {1..60}; do ! have "$2" || break; sleep 1; done
	have "$2" || die "the server did not download $2"
	send "wf_say $1"
	wait_for 20 "WF $1 " || die "no answer: $1"
	N=$(($(reports) - before))
	echo "$1: $N reports, $(grep -oE "WF $1 .*" $LOG | tail -n 1 | tr -d '\r')" | tee -a "$OUT/results.txt"
}

say "new"
start; sleep 20
sync new $MAP_A; NEW=$N
stop new
say "again"
start; sleep 20
sync again $MAP_A; AGAIN=$N
stop again
say "fixed"
cp /tmp/plugins/titan-mapfetch.smx $SM/plugins/
start
wait_for 60 'first Workshop download, while nobody is on' || die "titan-mapfetch did not ask for a map"
sleep 15
send "wf_say start"; wait_for 20 'WF start ' || die "no answer: start"
START=$(reports)
echo "right after the start: $START reports" | tee -a "$OUT/results.txt"
sync fixed $MAP_B; FIXED=$N

say "map changes"
CHANGE=()
send wf_reset; sleep 1
send "changelevel workshop/$NO_MAP"
wait_for 20 "map change to workshop/$NO_MAP waits for its download" || CHANGE+=("titan-mapfetch did not hold the change to a map that does not come")
wait_for 90 "no map change to workshop/$NO_MAP" || CHANGE+=("the change to a map that does not come was not given up")
! grep -qE 'did not happen|Map failed to sync' $LOG || CHANGE+=("the game tried the change to a map that does not come")
send "wf_say nomap"; wait_for 20 'WF nomap ' || die "no answer: nomap"
WAIT=$(grep -oE 'WF nomap longest=[0-9]+' $LOG | tail -n 1 | grep -oE '[0-9]+$')
echo "a change to a map that does not come: the longest wait of the game was $WAIT ms" | tee -a "$OUT/results.txt"
((WAIT < 2000)) || CHANGE+=("the game stood still for $WAIT ms at a change to a map that does not come")
! have $MAP_C || die "map C is here already"
send "changelevel workshop/$MAP_C"
wait_for 20 "map change to workshop/$MAP_C waits for its download" || CHANGE+=("titan-mapfetch did not hold the change to a map that is not here")
if wait_for 90 "map started: workshop/[^ ]*$MAP_C"; then echo "a change to a map that was not here: downloaded first, then changed" | tee -a "$OUT/results.txt"
elif grep -q "no map change to workshop/$MAP_C" $LOG; then echo "Steam did not deliver map C: that change was not tried" | tee -a "$OUT/results.txt"
else CHANGE+=("no change to a map that was not here"); fi
stop fixed

chmod -R a+rX "$OUT"
{ echo "**The first Workshop map after a server start**"; echo; sed 's/^/- /' "$OUT/results.txt"; } | tee -a "$GITHUB_STEP_SUMMARY"
((NEW > 0 && AGAIN > 0)) || die "no report without titan-mapfetch: this test does not show the freeze"
((START > 0)) || die "titan-mapfetch asked too early: Steam wrote no report at the start"
((FIXED == 0)) || die "Steam still writes reports at the next download"
((${#CHANGE[@]} == 0)) || { printf '%s\n' "${CHANGE[@]}"; die "map changes"; }
say "PASSED"
