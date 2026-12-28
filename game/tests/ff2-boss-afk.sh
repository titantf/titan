#!/bin/bash
# The boss of the real Freak Fortress 2 goes AFK or leaves, on a real TF2 server with the real
# titan-players/arena_afk.sp (titantf/titan#3268): the round ends, the next round has one boss who is somebody else, and
# the old boss can come back. It also shows the fault without the fix.
# .github/workflows/ff2-boss-afk.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   ff2-boss-afk.sh <out dir>     gets checks.txt and the logs
#
# ff2-boss-afk-test.sp plays the rounds. FF2 is the build of game/server/setup-addons.sh with Saxton Hale as its only
# boss. Not here: titan-players itself, and afkff2bossslayer and vshbots_logic, whose source we do not have.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
MAP=arena_lumberyard PORT=27235
FIFO=/run/ff2-boss LOG=/var/log/srcds-ff2-boss.log
. "$ROOT/game/tests/tf2-server.sh"
. "$ROOT/game/tests/ff2-server.sh"
SM=$TF/addons/sourcemod
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() {
	smlog >"$OUT/sourcemod.log"
	tr -d '\r' <$LOG 2>/dev/null | sed -E 's/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/x.x.x.x/g' >"$OUT/console.log" || true
	cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' >"$OUT/errors.log" || true
	chmod -R a+rX "$OUT"
}
die() { echo "FAILED: $*" | tee -a "$OUT/checks.txt"; keep; tail -n 40 "$OUT/sourcemod.log"; tail -n 40 "$OUT/console.log"; exit 1; }
mkdir -p "$OUT"
: >"$OUT/checks.txt"

ff2_plugins game/tests/ff2-boss-afk-test game/server/plugins/tf2attributes
tf2_server
[[ -f $TF/maps/$MAP.bsp ]] || die "TF2 has no $MAP any more"
ff2_install saxtonhale
cat >$TF/cfg/server.cfg <<'CFG'
hostname "an AFK boss"
sv_lan 1
mp_timelimit 0
mp_winlimit 0
mp_maxrounds 0
mp_bonusroundtime 8
mp_waitingforplayers_time 15
mp_idledealmethod 0
mp_autoteambalance 0
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
tf_bot_quota 0
log on
sv_logecho 1
CFG

say "the rounds"
: >$LOG
ff2_start
END=$((SECONDS + 660)) # eight rounds of about 30 seconds, and the start
until smlog | grep -q 'FB done'; do
	alive || die "the server stopped"
	((SECONDS < END)) || { echo 'sm plugins list' >&9; echo 'status' >&9; sleep 2; die "the rounds do not end"; }
	sleep 1
done
echo quit >&9

smlog | sed -nE 's/^.*FB (ok|FAILED|look): /\1: /p' | tee -a "$OUT/checks.txt"
keep
[[ ! -s $OUT/errors.log ]] || { echo "look: $(wc -l <"$OUT/errors.log") error lines in all, see errors.log" | tee -a "$OUT/checks.txt"; sort "$OUT/errors.log" | cut -c1-200 | head -n 20; }
if grep -q 'ff2-boss-afk-test' "$OUT/errors.log"; then echo "FAILED: the test plugin had errors" | tee -a "$OUT/checks.txt"; else echo "ok: no error of our code" | tee -a "$OUT/checks.txt"; fi
[[ -z ${GITHUB_STEP_SUMMARY:-} ]] || sed -E 's/^FAILED/**FAILED**/; s/^/- /' "$OUT/checks.txt" >>"$GITHUB_STEP_SUMMARY"
! grep -q '^FAILED' "$OUT/checks.txt" || { echo; echo "some checks failed"; exit 1; }
say "PASSED"
