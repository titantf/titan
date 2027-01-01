#!/bin/bash
# Snipers climb walls with their melee weapon, on a real TF2 server (titantf/titan#3475): first in the real Freak
# Fortress 2 with the real tf2x10, whose climb it is (game/server/plugins/tf2x10/climb.sp), then on Valve's own
# vsh_maul, where the map's script does it for every class.
# .github/workflows/ff2-climb.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   ff2-climb.sh <out dir>     gets checks.txt and the logs
#
# ff2-climb-test.sp puts bots at a wall and lets them swing. The boss is the Christian Brutal Sniper: a Sniper with a
# Sniper's melee weapon, who may not climb.
# Between the two, ff2-boss-test.sp hits that boss with the weapons of game/server/plugins/tf2x10/boss.sp (titantf/titan#6298).
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
MAP=arena_lumberyard PORT=27236
FIFO=/run/ff2-climb LOG=/var/log/srcds-ff2-climb.log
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
play() { # what: the test plugin's part on $MAP, then the server stops
	say "$1"
	local end=$((SECONDS + 420)) parts
	parts=$(smlog | grep -c 'CL done' || true)
	ff2_start
	until (($(smlog | grep -c 'CL done' || true) > parts)); do
		alive || die "$1: the server stopped"
		((SECONDS < end)) || { echo 'sm plugins list' >&9; echo 'status' >&9; sleep 2; die "$1: the test does not end"; }
		sleep 1
	done
	echo quit >&9
	for _ in {1..30}; do alive || return 0; sleep 1; done
	pkill -9 -x srcds_linux || true
	sleep 2
}
mkdir -p "$OUT"
: >"$OUT/checks.txt"
: >$LOG

ff2_plugins game/tests/ff2-climb-test game/tests/ff2-boss-test game/server/plugins/tf2attributes game/server/plugins/tf2x10
tf2_server
for m in $MAP vsh_maul; do [[ -f $TF/maps/$m.bsp ]] || die "TF2 has no $m any more"; done
ff2_install brutal_sniper_hale
mkdir -p $SM/plugins/disabled
mv $SM/plugins/ff2-boss-test.smx $SM/plugins/disabled/
cp "$ROOT"/game/tf/addons/sourcemod/configs/x10.{default,vshff2}.txt $SM/configs/
cp "$ROOT"/game/tf/addons/sourcemod/gamedata/tf2.titan.txt $SM/gamedata/
cat >$TF/cfg/server.cfg <<'CFG'
hostname "walls to climb"
sv_lan 1
sv_cheats 1
nb_blind 1
mp_timelimit 0
mp_winlimit 0
mp_maxrounds 0
mp_waitingforplayers_time 15
mp_idledealmethod 0
mp_autoteambalance 0
mp_teams_unbalance_limit 0
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
tf_bot_quota 0
tf_bot_keep_class_after_death 1
tf_bot_reevaluate_class_in_spawnroom 0
tf_weapon_criticals 1
tf_weapon_criticals_melee 2
tf_weapon_criticals_bucket_cap 100000
tf_weapon_criticals_bucket_default 100000
log on
sv_logecho 1
CFG

play "Freak Fortress 2"
smlog | grep -oE 'Wall climb: .*' | sort | uniq -c | sed 's/^ */look: the log says /' | tee -a "$OUT/checks.txt" || true
smlog | grep -q 'Wall climb: Snipers climb' || echo "FAILED: tf2x10 says that the climb is on" | tee -a "$OUT/checks.txt"

mv $SM/plugins/ff2-climb-test.smx $SM/plugins/disabled/
mv $SM/plugins/disabled/ff2-boss-test.smx $SM/plugins/
play "Freak Fortress 2: hits on the boss"
smlog | grep -oE 'Boss: .*' | sort | uniq -c | sed 's/^ */look: the log says /' | tee -a "$OUT/checks.txt" || true
mv $SM/plugins/ff2-boss-test.smx $SM/plugins/disabled/
mv $SM/plugins/disabled/ff2-climb-test.smx $SM/plugins/

for p in $SM/plugins/*.smx; do
	case $(basename "$p") in freak_fortress_2.smx | ff2r_*.smx | tf2x10.smx) mv "$p" $SM/plugins/disabled/ ;; esac
done
MAP=vsh_maul
play "official VS Saxton Hale"

smlog | sed -nE 's/^.*CL (ok|FAILED|look): /\1: /p' | tee -a "$OUT/checks.txt"
keep
[[ ! -s $OUT/errors.log ]] || { echo "look: $(wc -l <"$OUT/errors.log") error lines in all, see errors.log" | tee -a "$OUT/checks.txt"; sort "$OUT/errors.log" | cut -c1-200 | head -n 20; }
if grep -qE 'ff2-(climb|boss)-test|tf2x10' "$OUT/errors.log"; then echo "FAILED: our plugins had errors" | tee -a "$OUT/checks.txt"; else echo "ok: no error of our code" | tee -a "$OUT/checks.txt"; fi
[[ -z ${GITHUB_STEP_SUMMARY:-} ]] || sed -E 's/^FAILED/**FAILED**/; s/^/- /' "$OUT/checks.txt" >>"$GITHUB_STEP_SUMMARY"
! grep -q '^FAILED' "$OUT/checks.txt" || { echo; echo "some checks failed"; exit 1; }
say "PASSED"
