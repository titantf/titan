#!/bin/bash
# What makes an MvM run invalid (titantf/titan#1831), with the real titan-mvm and Set Cash on a real TF2 server.
# .github/workflows/mvm-invalid.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   mvm-invalid.sh <out dir>
#
# Two bots win a mission of three short waves. Copies of the plugins are built for this test: in them a bot on RED is a
# player. The rest of their code is what the servers have. What the website does with a run is not tested here.
# At the end: cash over time (comcycle's sm_addcash for a group) stays when TF2 sets the cash from its own count, as at a
# rejoin or a refund, and a lost wave takes back only what came in it (titantf/titan#3537).
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/invalid-console LOG=/var/log/srcds.log MAP=mvm_decoy MISSION=mvm_decoy_invalidtest
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() { smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true; cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"; }
die() { echo "FAILED: $*"; smlog | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting CASH=$ROOT/game/server/plugins/cash.sp
as_player() { # file, text, what stands there in the test
	grep -qF "$2" "$1" || die "$(basename "$1") has no \"$2\" any more"
	python3 -c 'import sys; f, a, b = sys.argv[1:]; t = open(f, encoding="utf-8").read(); open(f, "w", encoding="utf-8").write(t.replace(a, b))' "$1" "$2" "$3"
}
as_player "$SCRIPTING/titan-mvm/globals.sp" 'IsClientInGame(client) && !IsFakeClient(client);' 'IsClientInGame(client) && (!IsFakeClient(client) || GetClientTeam(client) == 2);'
as_player "$SCRIPTING/titan-mvm/cash-keep.sp" 'GetSteamAccountID(client) != 0' 'GetSteamAccountID(client) >= 0'
as_player "$CASH" 'COMMAND_FILTER_NO_BOTS' '0'
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
SPCOMP=$SPCOMP SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins titan-api.sp titan-mvm.sp titan-legends.sp >/tmp/compile.log 2>&1 \
	|| { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
build() { (cd /tmp && $SPCOMP "$1" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" -o"/tmp/plugins/$(basename "$1" .sp).smx") || die "$(basename "$1") does not compile"; }
build "$CASH"
build "$ROOT/game/server/plugins/tf2attributes.sp"
build "$ROOT/game/tests/mvm-invalid-test.sp"

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/{titan-api,titan-mvm,titan-legends,cash,tf2attributes,mvm-invalid-test}.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
# tf_econ_data, the release the servers have (game/server/setup-addons.sh); its gamedata is the repo's
curl -fsSL --retry 3 -o $SM/plugins/tf_econ_data.smx https://github.com/nosoop/SM-TFEconData/releases/download/0.19.1.10/tf_econ_data.smx
sha256sum -c <<<"80fc257d32165fd14fa71cb8616a66dcf2e233a0ee0155e78bc36be85180ca67  $SM/plugins/tf_econ_data.smx" || die "another tf_econ_data"
mkdir -p $SM/logs $SM/data $TF/scripts/population
{
	printf 'WaveSchedule\n{\n\tStartingCurrency 400\n'
	for _ in 1 2 3; do
		printf '\tWave\n\t{\n\t\tStartWaveOutput\n\t\t{\n\t\t\tTarget wave_start_relay\n\t\t\tAction Trigger\n\t\t}\n\t\tDoneOutput\n\t\t{\n\t\t\tTarget wave_finished_relay\n\t\t\tAction Trigger\n\t\t}\n'
		printf '\t\tWaveSpawn\n\t\t{\n\t\t\tWhere spawnbot\n\t\t\tTotalCount 4\n\t\t\tMaxActive 4\n\t\t\tSpawnCount 1\n\t\t\tTotalCurrency 100\n\t\t\tTFBot\n\t\t\t{\n\t\t\t\tClass Scout\n\t\t\t\tSkill Easy\n\t\t\t}\n\t\t}\n\t}\n'
	done
	printf '}\n'
} >$TF/scripts/population/$MISSION.pop
chown -R tf2:tf2 $TF/addons $TF/scripts

say "the server"
printf 'hostname "invalid runs"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\ntf_bot_quota 0\nsv_cheats 0\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
MARK=0
mark() { MARK=$(smlog | wc -l); }
new() { smlog | tail -n +$((MARK + 1)); } # the plugin log since mark
wait_new() { # seconds, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		new | grep -E "$2" >/dev/null && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
BAD=0
ok() { echo "ok: $1" | tee -a "$OUT/checks.txt"; }
fail() { echo "FAIL: $1" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); }
check() { if wait_new 15 "$2"; then ok "$1"; else fail "$1"; new | grep -E 'time:|cash:' | tail -n 5 || true; fi; } # what, regex since mark
never() { if new | grep -E "$2"; then fail "$1"; else ok "$1"; fi; }
load() { mark; send "inv_kill 0"; send "tf_mvm_popfile $MISSION"; sleep 8; mark; }
fight() { mark; send "inv_wave"; wait_new 60 'INV wave runs' || die "the wave does not start"; }
win() { send "inv_kill 1"; wait_new 90 'time: wave [0-9]+ of .* won in' || die "the wave is not won"; send "inv_kill 0"; }

cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start
wait_new 300 'INV loaded' || die "the test plugin did not load"
sleep 10; send "inv_bots"
wait_new 20 'INV bots in' || die "the bots did not come in"
load

CLOCK='[0-9]+:[0-9]{2}\.[0-9]{3}'
say "a normal run"
fight
check "the run says what it is played with" 'versions: this run plays with .*, mission [0-9a-f]{8}'
send 'inv_type sm_setcash @me 5000'; send 'inv_type sm_noclip @me'
wait_new 10 'INV typed sm_noclip' || die "the bot typed nothing"
sleep 2
never "commands of a player without the rights change nothing" 'run invalid|cash: gave'
win
check "wave 1 is ranked, its time has milliseconds" "time: wave 1 of $MAP \($MISSION\) won in $CLOCK, .*, ranked"

say "commands that change nothing for the run, in wave 2" # cash over time (comcycle) and a removed Legend, #1982
sleep 8; fight
send 'sm_addcash @humans 500'; send 'sm_despawnlegend'
sleep 3
grep 'No legend is on this server' $LOG >/dev/null && ok "sm_despawnlegend is the one of titan-legends" || fail "sm_despawnlegend is the one of titan-legends"
never "nothing asks, and the run stays valid" 'asks first|run invalid'

say "cash by command in wave 2"
send 'sm_setcash "Test Scout" 5000'
check "in a run that counts sm_setcash asks first" 'time: sm_setcash asks first, the run still counts, wave 2$'
never "and does nothing yet" 'run invalid|cash: gave'
send 'sm_setcash "Test Scout" 4000'
sleep 2
never "another command is no second time" 'run invalid|cash: gave'
send 'sm_setcash "Test Scout" 5000'; sleep 1; send 'sm_setcash "Test Scout" 5000'
check "sm_setcash gives the cash" 'cash: gave [1-9][0-9]* to Test Scout<.*, [0-9]+ -> 5000'
check "and makes the run invalid" 'time: run invalid, cash \(cash given\), wave 2$'
win
check "the wave is invalid" "time: wave 2 of $MAP \($MISSION\) won in $CLOCK, .*, invalid: cash was set by a command"

say "staff make the run count again"
mark; send 'sm_validrun'
sleep 2
never "not without a reason" 'counts again'
send 'sm_validrun a mistake of ours, nobody was slayed'
check "with a reason it does" 'time: the run counts again, was cash of wave 2, ranked$'
sleep 8; fight
send 'sm_slap "Test Scout" 0'
check "it counts: the next command asks again" 'time: sm_slap asks first, the run still counts, wave 3$'
never "and it stays valid" 'run invalid'

say "staff commands before wave 1" # from the console: SourceMod gives a bot no rights, also not with an admin id
kind() { # what is sent to the console, reason, by what
	load; send "$1"
	check "$3: $2" "time: run invalid, $2 \($3\), wave 0\$"
}
kind 'sm_slap "Test Scout" 0' command sm_slap
kind 'sm_noclip "Test Scout"' noclip sm_noclip
kind 'sv_cheats 1' cheats sv_cheats
send 'sv_cheats 0'

say "the next run counts again"
load; fight; win
never "nothing of the runs before is left" 'run invalid|starts invalid'
check "wave 1 is ranked" "time: wave 1 of .* won in $CLOCK, .*, ranked"

say "cash by command before wave 1, then the whole mission"
load
send 'sm_setcash "Test Scout" 5000'
check "sm_setcash makes the next run invalid" 'time: run invalid, cash \(cash given\), wave 0$'
fight
check "the run starts invalid" 'time: this run starts invalid: cash'
win; sleep 8; fight; win; sleep 8; fight; win
check "the mission is won, and invalid" "time: mission $MAP \($MISSION\) won in $CLOCK, 3 waves, 0 lost tries, invalid: cash was set by a command"

say "cash over time" # the run is invalid already, so no command asks first
cash() { mark; send 'inv_count'; wait_new 10 'INV cash' || true; new | grep -oE 'INV cash -?[0-9]+' | tail -n 1 | grep -oE -- '-?[0-9]+$' || echo 0; }
same() { if [[ $2 == "$3" ]]; then ok "$1: $2"; else fail "$1: $2, should be $3"; fi; } # what, cash, what it should be
over_time() { local had; had=$(cash); mark; send 'sm_addcash @red 500'; sleep 1; same "$1" "$(cash)" $((had + 500)); }
load
send 'sm_setcash "Test Scout" 1000'
check "the run is invalid from the start" 'time: run invalid, cash \(cash given\), wave 0$'
fight
over_time "in wave 1 it stays when TF2 counts the cash again"
win; sleep 8
START=$(cash)
fight
over_time "in wave 2 too"
mark; send 'inv_lose'
wait_new 40 'MvM wave result: lost wave 2/' || die "the wave is not lost"
sleep 15
same "a lost wave 2 takes back what came in it, and leaves that of wave 1" "$(cash)" "$START"

smlog | grep -E 'time: |versions: |cash: ' | sed 's/^L [^ ]* - \([0-9:]*\): */\1 /' | tee "$OUT/lines.txt" || true
cat $SM/logs/errors_*.log 2>/dev/null | cut -c1-220 | sort | uniq -c | head -n 30 || true
keep
{
	echo "**Invalid MvM runs** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $( ((BAD)) && echo "$BAD wrong" || echo passed)"
	echo
	sed 's/^/- /' "$OUT/checks.txt"
	echo
	echo '```'; cat "$OUT/lines.txt"; echo '```'
} >>"$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
