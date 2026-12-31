#!/bin/bash
# Runs the plugins' own SourceMod tests (game/tf/addons/sourcemod/scripting/tests/test-*.sp) inside a real TF2 server.
# .github/workflows/plugin-tests.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   plugin-tests.sh "<name> <name>" <out dir>    the names without test- and .sp, like titan-robotweapons
#
# tests/harness.sp prints each check and, at the end, "TITAN-TESTS DONE <plugin> <cases> <failed>".
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
NAMES=$1 OUT=$2
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting
FIFO=/run/tests-console LOG=/var/log/srcds.log
say() { echo; echo "=== $*"; }
console() { tr -d '\r' <"$LOG" 2>/dev/null || true; }
die() { echo "FAILED: $*"; console | tail -n 60; cp "$LOG" "$OUT/console.log" 2>/dev/null || true; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
. "$ROOT/game/tests/custom-weapons.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT" /tmp/sm /tmp/tests

say "the test plugins" # first, as TF2 takes minutes to download
[[ $NAMES =~ ^[a-z0-9-]+(\ [a-z0-9-]+)*$ ]] || die "the names are like: titan-robotweapons titan-hud"
export VENDOR_CACHE=/var/cache/titan-vendor
bash "$ROOT/game/scripts/vendor.sh" fetch sourcemod /tmp/sm
for n in $NAMES; do
	[[ -f $SCRIPTING/tests/test-$n.sp ]] || die "there is no tests/test-$n.sp"
	(cd /tmp && /tmp/sm/addons/sourcemod/scripting/spcomp64 "$SCRIPTING/tests/test-$n.sp" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" -o"/tmp/tests/test-$n.smx") || die "test-$n.sp does not compile"
done

if [[ " $NAMES " == *" titan-custom-weapons "* ]]; then custom_weapons_fetch; fi

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
cp "$ROOT"/game/tf/addons/sourcemod/gamedata/{titan.*,tf2.titan}.txt $SM/gamedata/
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
mkdir -p $SM/logs $SM/plugins/disabled
cp /tmp/tests/*.smx $SM/plugins/disabled/
if [[ " $NAMES " == *" titan-custom-weapons "* ]]; then custom_weapons_install; fi
chown -R tf2:tf2 $TF/addons

say "the server"
printf 'hostname "plugin tests"\nsv_lan 1\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\ntf_bot_quota 0\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg
mkfifo $FIFO; exec 9<>$FIFO
wait_for() { # seconds, regex in the console
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		console | grep -qE "$2" && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
: >$LOG
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 24 +map koth_viaduct" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start
UP=
for _ in {1..48}; do # the console answers once the map runs
	echo 'sm plugins list' >&9
	wait_for 5 'Admin File Reader' && { UP=1; break; }
done
[[ -n $UP ]] || die "the server did not start"

BAD=0
for n in $NAMES; do
	say "$n"
	from=$(($(console | wc -l) + 1))
	echo "sm plugins load disabled/test-$n" >&9
	wait_for 60 "TITAN-TESTS DONE $n [0-9]+ [0-9]+" || true
	sleep 1
	console | tail -n "+$from" >"$OUT/$n.txt"
	grep -vE ': .*OK$' "$OUT/$n.txt" || true
	done=$(grep -oE "TITAN-TESTS DONE $n [0-9]+ [0-9]+" "$OUT/$n.txt" | tail -n 1 || true)
	read -r _ _ _ cases failed <<<"$done" || true
	if [[ -n $done && ${cases:-0} -gt 0 && $failed == 0 ]] && ! grep -qE 'FAIL|Exception reported' "$OUT/$n.txt"; then
		line="ok: $n, $cases cases, $(grep -cE 'OK$' "$OUT/$n.txt" || true) checks"
	else
		line="FAIL: $n, ${done:-it did not reach its end}"; BAD=$((BAD + 1))
	fi
	echo "$line" | tee -a "$OUT/results.txt"
	echo "sm plugins unload disabled/test-$n" >&9
done
cp "$LOG" "$OUT/console.log"; cp $SM/logs/*.log "$OUT/" 2>/dev/null || true; chmod -R a+rX "$OUT"
sed 's/^/- /' "$OUT/results.txt" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
echo quit >&9
say "the results"; cat "$OUT/results.txt"
((BAD == 0)) || exit 1
