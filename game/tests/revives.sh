#!/bin/bash
# Revive markers (titantf/titan#901) with the real titan-revives on a real TF2 server.
# .github/workflows/revives.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   revives.sh <out dir>   14 bots on TF2's own Harvest and six on Decoy: revives-test.sp
#
# titan-revives is built with TITAN_BOTS_REVIVE: bots revive as players do, and the heal sound is in the log. The nine
# classes run twice: with TF2's own heal, and with the plugin's (as after a TF2 update that breaks the gamedata).
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1 MAP=koth_harvest_final
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/revives-console LOG=/var/log/srcds.log
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() { smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true; cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"; }
die() { echo "FAILED: $*"; smlog | grep -E 'REVTEST FAIL' | tail -n 40 || true; smlog | tail -n 30; tail -n 40 "$LOG" 2>/dev/null || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64 SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include \
	bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins --define TITAN_BOTS_REVIVE titan-api.sp titan-revives.sp >/tmp/compile.log 2>&1 \
	|| { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
(cd "$ROOT/game/tests" && /tmp/sm/addons/sourcemod/scripting/spcomp64 revives-test.sp -i/tmp/sm/addons/sourcemod/scripting/include -o/tmp/plugins/revives-test.smx) || die "the test plugin does not compile"

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/{titan-api,titan-revives,revives-test}.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
mkdir -p $SM/logs $SM/data
chown -R tf2:tf2 $TF/addons
GAMEDATA=$SM/gamedata/titan.revivemarker.txt

say "the server"
printf '%s\n' 'hostname "revives"' 'sv_lan 1' 'mp_timelimit 0' 'mp_winlimit 0' 'mp_maxrounds 0' 'mp_waitingforplayers_cancel 1' 'mp_bonusroundtime 5' \
	'mp_autoteambalance 0' 'mp_teams_unbalance_limit 0' 'mp_scrambleteams_auto 0' 'mp_idledealmethod 0' 'tf_bot_quota 0' 'sv_cheats 1' \
	'sv_hibernate_when_empty 0' 'tf_allow_server_hibernation 0' 'log on' 'sv_logecho 1' 'titan_revive_bots 1' 'titan_revive_enabled 2' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
wait_for() { # seconds, regex in the plugin log, how many
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		(($(smlog | grep -cE "$2" || true) >= $3)) && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start

BAD=0
check() { # what, regex in the plugin log, how many
	if (($(smlog | grep -cE "$2" || true) >= $3)); then echo "ok: $1" | tee -a "$OUT/checks.txt"; else
		echo "FAIL: $1" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); fi
}
sounds() { # when: every heal sound that began has ended
	local on off
	on=$(smlog | grep -c 'REVTEST heal sound on' || true) off=$(smlog | grep -c 'REVTEST heal sound off' || true)
	if ((on > 0 && on == off)); then echo "ok: $1: $on heal sounds began and ended" | tee -a "$OUT/checks.txt"; else
		echo "FAIL: $1: $on heal sounds began, $off ended" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); fi
}

# SourceMod's log does not name the map a server starts with, only the later ones
wait_for 300 "Revive markers are on" 1 || die "the map did not load"
sleep 20
say "TF2's own heal"
send "revtest map"
wait_for 420 "REVTEST DONE map" 1 || die "the test did not end"
check "TF2's own heal was in use" "Revives use TF2's marker heal" 1
sounds "TF2's own heal"

say "the plugin's own heal"
mv "$GAMEDATA" /tmp/gamedata.off
send "sm plugins reload titan-revives"; sleep 3
send "titan_revive_bots 1"; send "titan_revive_enabled 2"; send "titan_revive_seconds 4"; sleep 1
send "revtest again"
wait_for 120 "REVTEST DONE again" 1 || die "the test of the plugin's own heal did not end"
check "the plugin's own heal was in use" "Revives use the plugin's own heal, not TF2's marker heal: gamedata/titan.revivemarker.txt is missing" 1
mv /tmp/gamedata.off "$GAMEDATA"
send "sm plugins reload titan-revives"; sleep 3 # during a revive
sounds "the plugin unloaded during a revive"

say "the map changes during a revive"
send "titan_revive_bots 1"; send "titan_revive_enabled 2"; send "titan_revive_seconds 4"; sleep 1
send "revtest again"
wait_for 120 "REVTEST DONE again" 2 || die "the second test of the nine classes did not end"
send "changelevel mvm_decoy"
wait_for 120 "Mapchange to mvm_decoy" 1 || die "the map did not change"
sleep 20; send "titan_revive_seconds 4"
send "revtest mvm"
wait_for 300 "REVTEST DONE mvm" 1 || die "the test in Mann vs. Machine did not end"

smlog | grep -E "REVTEST (ok|FAIL)" | sed 's/^.*REVTEST //' >"$OUT/revtest.txt" || true
grep '^FAIL' "$OUT/revtest.txt" || true
BAD=$((BAD + $(grep -c '^FAIL' "$OUT/revtest.txt" || true)))
cat $SM/logs/errors_*.log 2>/dev/null | cut -c1-220 | sort | uniq -c | head -n 30 || true
if cat $SM/logs/errors_*.log 2>/dev/null | grep -qE 'titan-revives|revives-test'; then echo "FAIL: titan-revives had errors" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); fi
keep
{
	echo "**Revive markers** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $( ((BAD)) && echo "$BAD wrong" || echo "passed, $(grep -c '^ok' "$OUT/revtest.txt" || true) checks")"
	echo
	sed 's/^/- /' "$OUT/checks.txt"
	grep '^FAIL' "$OUT/revtest.txt" | sed 's/^/- /' || true
} >>"$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
