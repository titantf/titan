#!/bin/bash
# The boss abilities of titan-ff2-abilities in the real Freak Fortress 2 on a real TF2 server (titantf/titan#3580): the
# strike and the dodge do their work and end, and the game keeps its speed, so no player loses their achievements.
# .github/workflows/ff2-abilities.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   ff2-abilities.sh <out dir>     gets checks.txt and the logs
#
# ff2-abilities-test.sp plays it with bots. The boss is Ninja Spy from this repo's config, who has the strike, with the
# dodge of this repo's Epic Scout added: his own files are in a pack that is not downloaded here. Then ff2-abilities-bvb.sp
# plays six rounds for boss vs boss (titantf/titan#7058), with the x10 weapons.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
MAP=arena_lumberyard PORT=27237
FIFO=/run/ff2-abilities LOG=/var/log/srcds-ff2-abilities.log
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
: >$LOG

ff2_plugins game/tests/ff2-abilities-{test,bvb} game/server/plugins/{tf2attributes,tf2x10,titan-ff2-abilities}
cp /tmp/plugins/{tf2x10,titan-ff2-abilities}.smx /tmp/ff2/freak_fortress_2.smx "$OUT/" # what was tested
tf2_server
[[ -f $TF/maps/$MAP.bsp ]] || die "TF2 has no $MAP any more"
ff2_install ninjaspy
mkdir -p $SM/plugins/disabled
mv $SM/plugins/{tf2x10,ff2-abilities-bvb}.smx $SM/plugins/disabled/ # for the second part
cp "$ROOT"/game/tf/addons/sourcemod/configs/x10.{default,vshff2}.txt $SM/configs/
cp "$ROOT"/game/tf/addons/sourcemod/gamedata/tf2.titan.txt $SM/gamedata/
bosses=$SM/configs/freak_fortress_2
sed -n '/^\t"titan_dodge"/,/^\t}/p' $bosses/epicscout.cfg >/tmp/ff2/dodge.txt
grep -q '"titan-ff2-abilities"' /tmp/ff2/dodge.txt || die "epicscout.cfg has no titan_dodge"
sed -i -e '0,/^\t"sound_ability"/{/^\t"sound_ability"/{' -e 'r /tmp/ff2/dodge.txt' -e 'N' -e '}}' $bosses/ninjaspy.cfg
cat >$TF/cfg/server.cfg <<'CFG'
hostname "a boss's abilities"
sv_lan 1
sv_cheats 1
nb_blind 1
mp_timelimit 0
mp_winlimit 0
mp_maxrounds 0
mp_waitingforplayers_time 15
mp_bonusroundtime 5
mp_tournament_redteamname PLAYERS
mp_tournament_blueteamname BOSS
mp_idledealmethod 0
mp_autoteambalance 0
mp_teams_unbalance_limit 0
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
tf_bot_quota 0
tf_bot_keep_class_after_death 1
tf_bot_reevaluate_class_in_spawnroom 0
log on
sv_logecho 1
CFG
mkdir -p $TF/cfg/sourcemod # bots are no people, so this changes no round before the second part
printf 'titan_ff2_bvb_always "6"\ntitan_ff2_bvb_chance "0.33"\n' >$TF/cfg/sourcemod/titan-ff2-abilities.cfg

say "the abilities"
ff2_start
wait_for() { # a line of the log, seconds
	local end=$((SECONDS + $2))
	until smlog | grep -q "$1"; do
		alive || die "the server stopped"
		((SECONDS < end)) || { echo 'sm plugins list' >&9; echo 'status' >&9; sleep 2; die "the test does not end: no \"$1\""; }
		sleep 1
	done
}
wait_for 'AB done' 420
say "boss vs boss"
echo 'sm plugins unload ff2-abilities-test; sm plugins load disabled/tf2x10; sm plugins load disabled/ff2-abilities-bvb' >&9
wait_for 'AB bvb done' 600
echo quit >&9

smlog | sed -nE 's/^.*AB (ok|FAILED|look): /\1: /p' | tee -a "$OUT/checks.txt"
keep
[[ ! -s $OUT/errors.log ]] || { echo "look: $(wc -l <"$OUT/errors.log") error lines in all, see errors.log" | tee -a "$OUT/checks.txt"; sort "$OUT/errors.log" | cut -c1-200 | head -n 20; }
if grep -qE 'ff2-abilities' "$OUT/errors.log"; then echo "FAILED: our plugins had errors" | tee -a "$OUT/checks.txt"; else echo "ok: no error of our code" | tee -a "$OUT/checks.txt"; fi
[[ -z ${GITHUB_STEP_SUMMARY:-} ]] || sed -E 's/^FAILED/**FAILED**/; s/^/- /' "$OUT/checks.txt" >>"$GITHUB_STEP_SUMMARY"
! grep -q '^FAILED' "$OUT/checks.txt" || { echo; echo "some checks failed"; exit 1; }
say "PASSED"
