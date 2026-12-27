#!/bin/bash
# The train of cp_orange_transport_alpha3b leaves nobody stuck (titantf/titan#2913), on a real TF2 server with ten bots.
# .github/workflows/train-stuck.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   train-stuck.sh <out dir>
#
# train-stuck-test.sp puts each bot at its place (in front of the train, at its sides, between two wagons, under one, in one
# and on a roof) and watches one full trip: first as the map is, with 210,000 health, then with titan-server/trains.sp:
# with that health, with an UberCharge on top, and with normal health. The bots stand still; what a real player does to get out is not tested.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1 MAP=cp_orange_transport_alpha3b
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting
FIFO=/run/train-console LOG=/var/log/srcds.log
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() { smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true; cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"; }
die() { echo "FAILED: $*"; smlog | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "the test plugin" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
/tmp/sm/addons/sourcemod/scripting/spcomp64 "$ROOT/game/tests/train-stuck-test.sp" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING" -i"$SCRIPTING/include" -o/tmp/train-stuck-test.smx || die "the test plugin does not compile"

tf2_server
for a in metamod sourcemod; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/train-stuck-test.smx $SM/plugins/
curl -fsSL --retry 3 -A "Half-Life 2" "https://zeus.titan.tf/tf/maps/$MAP.bsp.bz2" | bunzip2 >"$TF/maps/$MAP.bsp" || die "$MAP is not on FastDL"
mkdir -p $SM/logs; chown -R tf2:tf2 $TF/addons "$TF/maps/$MAP.bsp"

say "a server on $MAP"
printf 'hostname "train"\nsv_lan 1\nmp_timelimit 0\nmp_winlimit 0\nmp_maxrounds 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\ntf_bot_quota 0\nmp_autoteambalance 0\nmp_teams_unbalance_limit 0\nmp_waitingforplayers_cancel 1\nmp_disable_respawn_times 1\nsv_cheats 1\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
wait_for() { # seconds, regex in the plugin log
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		smlog | grep -E "$2" >/dev/null && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 24 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
wait_for 240 'TT loaded' || die "the plugin did not load"
sleep 10
send 'nb_player_stop 1'
send 'tf_bot_add 10 heavyweapons red noquota'
sleep 15

trip() { # name, health, "uber"
	say "$1"
	send "tt_round $1 $2 ${3:-}"
	wait_for 640 "TT $1: (done|only)" || die "the trip did not end"
	smlog | grep -E "TT ($1|behind)( \||:)|Trains: " | cut -c1-400
}
trip map 210000
send tt_fix
wait_for 10 'TT fix on, [1-9]' || die "trains.sp found no train"
trip fix 210000
trip uber 210000 uber
trip normal 0

say "checks"
smlog >/tmp/train.log
row() { grep -E "TT $1 \| $2 \| (dead|free|STUCK|alive)" /tmp/train.log | sed -E 's/.*TT [^|]*\| [^|]*\| //' || true; }
BAD=0
{
	echo "| Place | The map alone, 210,000 health | With the fix | With the fix, under an UberCharge | With the fix, normal health |"
	echo "| --- | --- | --- | --- | --- |"
	while read -r place; do
		echo "| $place | $(row map "$place") | $(row fix "$place") | $(row uber "$place") | $(row normal "$place") |" | sed -E 's/ \| after/, after/g'
	done < <(grep -oE 'TT map \| [^|]+ \| placed' /tmp/train.log | sed -E 's/TT map \| (.*) \| placed/\1/')
} >"$OUT/table.md"
check() { if [[ $2 == "$3" ]]; then echo "ok: $1"; else echo "FAIL: $1 ($2, not $3)"; fi; }
{
	for r in fix uber normal; do
		check "$r: eight places in the way of the train, free or dead" "$(grep -E "TT $r \| (front|side|between|under)[^|]*\| (dead|free) " /tmp/train.log | wc -l)" 8
		check "$r: between two wagons and under one the player dies" "$(grep -cE "TT $r \| (between|under)[^|]*\| dead " /tmp/train.log || true)" 2
		check "$r: nobody stuck" "$(grep -cE "TT $r \|.*\| STUCK " /tmp/train.log || true)" 0
		check "$r: who rides in the wagon lives" "$(grep -cE "TT $r \| rides in the wagon \| (alive|free)" /tmp/train.log || true)" 1
	done
	check "uber: every bot had its UberCharge" "$(grep -cE "TT uber \|.* placed .* uber" /tmp/train.log || true)" 10
	check "the other trips: no bot had an UberCharge" "$(grep -cE "TT (map|fix|normal) \|.*(placed .* uber|with an UberCharge)" /tmp/train.log || true)" 0
	check "no bot was put into a wall or the ground" "$(grep -c " IN THE MAP" /tmp/train.log || true)" 0
	check "plugin errors" "$(cat $SM/logs/errors_*.log 2>/dev/null | grep -c train-stuck || true)" 0
} | tee "$OUT/checks.txt"
BAD=$(grep -c '^FAIL' "$OUT/checks.txt" || true)
keep
{
	echo "**The train of $MAP** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r'), ten bots, one trip each): $( ((BAD)) && echo "$BAD wrong" || echo passed)"
	echo; sed 's/^/- /' "$OUT/checks.txt"; echo; cat "$OUT/table.md"
} | tee -a "$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
