#!/bin/bash
# Objectives (LAW codes) count once and their points reach the website once, with the real titan-law and titan-api on a
# real TF2 server. A workflow runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   law.sh <out dir>
#
# One server plays koth_viaduct, koth_harvest_final and mvm_decoy (a short mission of two waves):
#   a round      winners win and play it once, losers only play it, a spectator gets nothing, one who went to the
#                spectators during it still played it; a kill counts once for the killer, a suicide for nobody; who helped
#                a bot with its kill has the assist; an infection of Zombie Mod is a kill and an assist against a human
#   a map change a round won in the tick of the map change counts once, and so does a round on the next map
#   a wave       a lost wave is played and not won, a won wave both, the last wave of a mission too, each once
#   an episode   as in Machine Attacks only mvm_mission_complete ends the last wave: that wave is played and won once
#   the website  points of one who leaves in that tick arrive once; two daily contracts and two levels in one event are
#                four notices; a lost answer (closed connection, error 500) books and tells nothing twice; and at the end
#                the website has just the points the game counted
#
# law-api.py stands in for the website and keeps the books. In the runner's copies of the plugins a bot called
# "Person <n>" is a player with a made-up SteamID; the rest is what the servers have. The episode is only its events, as
# a mvm_ma_ map is not in TF2. Not tested here: filters and goals (titan-contracts and titan-quests; their own tests).
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting
FIRST=koth_viaduct NEXT=koth_harvest_final MVM=mvm_decoy
GAME=27025 WEB=18725
API=/tmp/law-api FIFO=/run/law LOG=/var/log/srcds-law.log
say() { echo; echo "=== $*"; }
die() { echo "FAILED: $*" | tee -a "$OUT/checks.txt"; exit 1; }
mkdir -p "$OUT" $API
: >"$OUT/checks.txt"
: >$API/events.log
: >$API/points.log
. "$ROOT/game/tests/tf2-server.sh"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
instead() { # file, text, what stands there in the test
	grep -qF "$2" "$1" || die "$(basename "$1") has no \"$2\" any more"
	python3 -c 'import sys; f, a, b = sys.argv[1:]; t = open(f, encoding="utf-8").read(); open(f, "w", encoding="utf-8").write(t.replace(a, b))' "$1" "$2" "$3"
}
instead "$SCRIPTING/titan-api.sp" '!IsFakeClient(client) && IsClientAuthorized(client)' 'IsHumanClient(client) && IsClientAuthorized(client)'
instead "$SCRIPTING/titan-api/util.sp" '&& !IsFakeClient(client) && !IsClientSourceTV(client)' '&& (!IsFakeClient(client) || Test_IsPerson(client)) && !IsClientSourceTV(client)'
instead "$SCRIPTING/titan-api/sessions.sp" 'GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true)' 'Test_SteamId(client, steamid, sizeof(steamid))'
cat >>"$SCRIPTING/titan-api/util.sp" <<'SP'

bool Test_IsPerson(int client)
{
	char name[16];
	return GetClientName(client, name, sizeof(name)) && strncmp(name, "Person ", 7) == 0;
}

bool Test_SteamId(int client, char[] out, int maxlen)
{
	char name[16];
	GetClientName(client, name, sizeof(name));
	return FormatEx(out, maxlen, "7656119800000000%c", name[7]) == 17;
}
SP
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
plugins() { # options and plugins of compile.sh
	SPCOMP=$SPCOMP SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins "$@" >/tmp/compile.log 2>&1 \
		|| { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
}
plugins titan-api.sp
plugins --define TITAN_BOTTEST titan-law.sp
(cd /tmp && $SPCOMP "$ROOT/game/tests/law-test.sp" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" \
	-v0 -o/tmp/plugins/law-test.smx) || die "law-test.sp does not compile"

tf2_server
SM=$TF/addons/sourcemod
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
mkdir -p $SM/{logs,data,configs/titan} $TF/scripts/population $TF/cfg/sourcemod
cp /tmp/plugins/{titan-api,titan-law,law-test}.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
for map in $FIRST $NEXT $MVM; do [[ -f $TF/maps/$map.bsp ]] || die "TF2 has no $map any more"; done
{
	printf 'WaveSchedule\n{\n\tStartingCurrency 400\n'
	for _ in 1 2; do
		printf '\tWave\n\t{\n\t\tStartWaveOutput\n\t\t{\n\t\t\tTarget wave_start_relay\n\t\t\tAction Trigger\n\t\t}\n\t\tDoneOutput\n\t\t{\n\t\t\tTarget wave_finished_relay\n\t\t\tAction Trigger\n\t\t}\n'
		printf '\t\tWaveSpawn\n\t\t{\n\t\t\tWhere spawnbot\n\t\t\tTotalCount 8\n\t\t\tMaxActive 8\n\t\t\tSpawnCount 2\n\t\t\tWaitBetweenSpawns 1\n\t\t\tTotalCurrency 100\n'
		printf '\t\t\tTFBot\n\t\t\t{\n\t\t\t\tClass Soldier\n\t\t\t\tSkill Easy\n\t\t\t\tAttributes IgnoreFlag\n\t\t\t}\n\t\t}\n\t}\n'
	done
	printf '}\n'
} >$TF/scripts/population/${MVM}_law.pop
cat >$TF/cfg/server.cfg <<'CFG'
hostname "objectives"
sv_lan 1
mp_timelimit 0
mp_winlimit 0
mp_maxrounds 0
mp_bonusroundtime 5
mp_stalemate_enable 0
mp_waitingforplayers_time 0
mp_waitingforplayers_cancel 1
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
mp_idledealmethod 0
mp_autoteambalance 0
mp_teams_unbalance_limit 0
mp_disable_respawn_times 1
tf_bot_quota 0
log on
sv_logecho 1
CFG
printf '"TitanAPI"\n{\n\t"base_url" "http://127.0.0.1:%s"\n\t"token" "gs_only_for_this_test_server"\n\t"allow_insecure" "1"\n}\n' $WEB >$SM/configs/titan/api.cfg
chown -R tf2:tf2 $TF/addons $TF/scripts $TF/cfg

# ---- from here on a check that is wrong is a line in checks.txt, not the end of the script ----
set +e
MARK=0
ok() { echo "ok: $1" | tee -a "$OUT/checks.txt"; }
fail() { echo "FAILED: $1" | tee -a "$OUT/checks.txt"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r'; }
mark() { MARK=$(smlog | wc -l); }
new() { smlog | tail -n +$((MARK + 1)); } # the plugin log since mark
send() { echo "$1" >&9; }
alive() { pgrep -f "srcds_linux.*-port $GAME" >/dev/null; }
finish() {
	smlog >"$OUT/sourcemod.log"
	cp $LOG "$OUT/console.log"
	cp $API/*.log "$OUT/"
	cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null
	send quit
	kill "$STANDIN" 2>/dev/null
	chmod -R a+rX "$OUT"
	local bad
	bad=$(grep -c '^FAILED' "$OUT/checks.txt")
	{
		echo "**Objectives count once and pay once** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $( ((bad)) && echo "$bad wrong" || echo passed), $(grep -c '^ok' "$OUT/checks.txt") ok"
		echo
		sed 's/^/- /' "$OUT/checks.txt"
	} | tee -a "$GITHUB_STEP_SUMMARY"
	((bad == 0)) || { echo "FAILED: $bad checks"; exit 1; }
	say "PASSED"
	exit 0
}
stop() { fail "$1"; tail -n 30 $LOG; finish; } # nothing after this can be tested
wait_new() { # seconds, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		new | grep -aE "$2" >/dev/null && return 0
		alive || stop "the server stopped"
		sleep 0.5
	done
	return 1
}
asked() { # command, regex of its line: the line it logs
	local was i
	was=$(smlog | grep -acE "$2")
	send "$1"
	for i in {1..20}; do
		(($(smlog | grep -acE "$2") > was)) && break
		sleep 0.25
	done
	smlog | grep -aE "$2" | tail -n 1
}
running() { # people: the round or the wave runs with that many Persons on a team
	[[ $(asked lt_ask 'LT runs=') =~ runs=1\ people=([0-9]+)\ enemies=([0-9]+) ]] && ((BASH_REMATCH[1] >= $1 && BASH_REMATCH[2] >= 1))
}
ready() { # people
	local i
	for i in {1..30}; do
		running "$1" && { sleep 2; return 0; } # titan-law looks every second who is in the round
		((i % 10 != 0)) || send lt_in
		sleep 2
	done
	stop "the round does not run with $1 people in it: $(asked lt_ask 'LT runs=' | sed 's/.*LT //')"
}
wave() { # the next wave starts
	local i
	for i in {1..30}; do
		if new | grep -aE 'LT event mvm_begin_wave' >/dev/null; then
			running 2 && { sleep 2; return 0; }
		elif ((i % 5 == 1)); then
			send lt_wave
		fi
		sleep 2
	done
	stop "the wave does not start"
}
count() { new | grep -acE "LT law $1 $2 "; } # person, code: events since mark
counts() { # what, then "<code>:<of person 1><of person 2><of person 3><of person 4>", - for not asked
	local what=$1 want code digits person seen all="" bad=0
	shift
	for want in "$@"; do
		code=${want%%:*} digits=${want#*:} seen=
		for person in 1 2 3 4; do
			[[ ${digits:person-1:1} == - ]] && seen+=- || seen+=$(count $person "$code")
		done
		[[ $seen == "$digits" ]] || bad=1
		all+="${all:+, }$code $seen$([[ $seen == "$digits" ]] || echo " (not $digits)")"
	done
	((bad == 0)) && ok "$what: $all" || fail "$what: $all"
}
total() { awk -v who="$1" -v key="$2" '$2 == who && $3 == key { sum += $4 } END { print sum + 0 }' $API/points.log; } # person, counter
arrives() { # what, person, counter, points
	local end=$((SECONDS + 60))
	while (($(total "$2" "$3") < $4 && SECONDS < end)); do sleep 1; done
	sleep 3
	(($(total "$2" "$3") == $4)) && ok "$1: $4 points at the website" || fail "$1: $(total "$2" "$3") points at the website, not $4"
}
change() { # map, commands of the same tick
	send "${2:+$2; }changelevel $1"
	wait_new 120 "LT map $1" || stop "$1 did not load"
	sleep 8
	send lt_in
}
finishes() { # name of the counter, then close or 500 to lose the answer: two daily contracts and two levels in one event
	local key=quest:$1 how=${2:-} what="one event" want end id rows told=() line
	mark
	if [[ -n $how ]]; then
		what="one event, the answer is lost ($how)" want="applied lost-$how,duplicate answered"
		echo "$how" >$API/lose.new; mv $API/lose.new $API/lose
	else
		want="applied answered"
	fi
	send "lt_points 1 \"$key\" 1; lt_flush" # without quotes the console splits it at the colon
	end=$((SECONDS + 60))
	while ((SECONDS < end)) && ! new | grep -aE 'LT notice 1 economy.levelUp' >/dev/null; do sleep 1; done
	sleep 5
	id=$(awk -v key="$key" '$3 == key { print $1 }' $API/points.log | sort -u)
	rows=$(awk -v id="$id" '$1 == id { print $4, $5 }' $API/events.log | paste -sd,)
	[[ $rows == "$want" && $(total 1 "$key") == 1 ]] && ok "$what: booked once ($rows)" || fail "$what: $(total 1 "$key") points, $rows (not $want)"
	for line in 'quests.completed one' 'quests.completed two' 'economy.levelUp 5' 'economy.levelUp 6'; do told+=("$(new | grep -acE "LT notice 1 $line\$")"); done
	[[ ${told[*]} == "1 1 1 1" ]] && ok "$what: both daily contracts and both levels are told once" || fail "$what: daily contracts and levels told ${told[*]} times, not 1 1 1 1"
}

say "the server"
python3 "$ROOT/game/tests/law-api.py" $WEB $API >$API/out.log 2>&1 &
STANDIN=$!
: >$LOG
mkfifo $FIFO
exec 9<>$FIFO
cd $SRV || die "no server"
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port $GAME +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $FIRST" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do alive && break; sleep 1; done
wait_new 300 "LT map $FIRST" || stop "the test plugin did not load"
sleep 10
asked "sm plugins list" 'no such line' >/dev/null
grep -aiE '<(error|failed)' $LOG && fail "a plugin does not run"
send lt_in
ready 3
for _ in {1..60}; do grep -q "session.start 76561198000000001 applied" $API/events.log && break; sleep 1; done
grep -q "session.start 76561198000000001 applied" $API/events.log || stop "the players have no session at the website"

say "a round"
mark; send "lt_kill 1"; wait_new 5 'LT law 1 kill ' ; sleep 1
counts "a kill" kill:1000 assist:0000 kill_all:1110 outlive:0000
sleep 2; mark; send "lt_kill 0"; wait_new 5 'LT law 1 kill_all '; sleep 1
counts "a suicide" kill:0000 kill_all:1110
sleep 2; mark; send "lt_assist"; wait_new 5 'LT law 1 assist '; sleep 1
counts "help with a bot's kill" kill:0000 assist:1000
sleep 2; mark; send "lt_building"; wait_new 5 'LT law 1 destroy_building '; sleep 1
counts "help to destroy a building when a bot does it" destroy_building:1000
stabs() { # what, health, kills
	local lost points
	sleep 2; ready 3; mark; send "lt_stab $2"; wait_new 5 'LT stab '; sleep 1
	counts "$1" damage:1000 "kill:$3"
	lost=$(new | grep -aoE 'LT stab [0-9]+' | cut -d' ' -f3)
	points=$(new | grep -aoE 'LT law 1 damage [0-9]+' | awk '{ sum += $5 } END { print sum + 0 }')
	[[ ${lost:-0} -gt 0 && $points == "$lost" ]] && ok "$1: $points points for $lost health" || fail "$1: $points points for ${lost:-no} health"
}
stabs "a stab in the back of a boss" 10000 0000
stabs "a stab that kills" 150 1000
sleep 2; ready 3; mark; send "lt_infect"; wait_new 5 'LT law 2 assist '; sleep 1
counts "an infection" kill:1000 assist:0100
rules=$(new | grep -aoE 'LT rule .*' | sort | paste -sd,)
[[ $rules == "LT rule 1 kill 1,LT rule 2 assist 1" ]] && ok "a rule on zombies against humans counts it" || fail "a rule on zombies against humans: ${rules:-nothing}"
mark; send "lt_round 2"; wait_new 5 'LT event teamplay_round_win'; sleep 2
counts "RED wins" win_round:1100 play_round:1110
wait_new 40 'LT event teamplay_round_start'; ready 3
mark; send "lt_team 2 1"; sleep 2; send "lt_round 2"; wait_new 5 'LT event teamplay_round_win'; sleep 2
counts "RED wins, Person 2 went to the spectators" win_round:1000 play_round:1110
send "lt_team 2 2"; wait_new 40 'LT event teamplay_round_start'; ready 3

say "who leaves, and a map change"
send "lt_leave 3 \"test:leave\" 7"
arrives "points of the tick in which a player leaves" 3 test:leave 7
send lt_in; ready 3
mark; change $NEXT "lt_points 1 \"test:change\" 5; lt_round 3"
counts "BLU wins in the tick of the map change" win_round:0010 play_round:1110
arrives "points of the tick of the map change" 1 test:change 5
ready 3
mark; send "lt_round 3"; wait_new 5 'LT event teamplay_round_win'; sleep 2
counts "BLU wins on the next map" win_round:0010 play_round:1110

say "the website's answers"
finishes plain
finishes closed close
finishes error 500

say "MvM"
mark; change $MVM
sleep 3; send "lt_clean 0"; send "tf_mvm_popfile ${MVM}_law"; sleep 10
mark; wave
send "lt_round 3"; wait_new 10 'LT event teamplay_round_win' || fail "MvM: the wave was not lost"
sleep 2
counts "a lost wave" play_wave:11-0 win_wave:00-0 win_round:00-0 play_round:00-0
sleep 8; mark; wave
send "lt_clean 1"; wait_new 90 'LT event mvm_wave_complete' || fail "MvM: wave 1 does not end"
sleep 3; send "lt_clean 0"
counts "a won wave" play_wave:11-0 win_wave:11-0 complete_mission:00-0
mark; wave
send "lt_clean 1"; wait_new 90 'LT event mvm_mission_complete' || fail "MvM: the mission does not end"
sleep 5; send "lt_clean 0"
counts "the last wave of a mission ($(new | grep -aoE 'LT event mvm_(wave|mission)_complete' | cut -d' ' -f3 | paste -sd ' '))" play_wave:11-0 win_wave:11-0 complete_mission:11-0
send "tf_mvm_popfile ${MVM}_law"; sleep 15; send lt_in; sleep 5
mark; send "lt_fire mvm_begin_wave"; sleep 2; send "lt_fire mvm_mission_complete"; sleep 2
counts "a won Machine Attacks episode (only its events)" play_wave:11-0 win_wave:11-0 complete_mission:11-0
send "lt_fire mvm_wave_complete"; sleep 2
counts "and its last wave ends later" play_wave:11-0 win_wave:11-0 complete_mission:11-0
mark; send "lt_fire mvm_begin_wave"; sleep 2; send "lt_fire mvm_wave_complete"; sleep 2
counts "the next wave counts again" play_wave:11-0 win_wave:11-0 complete_mission:00-0

say "the books"
send lt_flush
booked() { awk '$3 ~ /^law:/ { sum[$2 " " substr($3, 5)] += $4 } END { for (key in sum) print key, sum[key] }' $API/points.log | sort; }
counted() { smlog | sed -nE 's/.*LT law ([0-9]) ([^ ]+) ([0-9]+) 1$/\1 \2 \3/p' | awk '{ sum[$1 " " $2] += $3 } END { for (key in sum) print key, sum[key] }' | sort; }
for _ in {1..60}; do
	counted >"$OUT/counted.txt"
	booked >"$OUT/booked.txt"
	cmp -s "$OUT/counted.txt" "$OUT/booked.txt" && break # play_time goes on, so wait for a moment in which both agree
	send lt_flush
	sleep 1
done
if [[ -s $OUT/counted.txt ]] && cmp -s "$OUT/counted.txt" "$OUT/booked.txt"; then
	ok "the website has just the points the game counted: $(wc -l <"$OUT/counted.txt") kinds"
else
	fail "the website has other points than the game counted"
	diff "$OUT/counted.txt" "$OUT/booked.txt" | head -n 20
fi
untaken=$(smlog | grep -acE 'LT law [0-9] [^ ]+ [0-9]+ 0$|LT titan-api did not take')
((untaken == 0)) && ok "titan-api took every point" || fail "titan-api did not take $untaken points"
twice=$(cut -d' ' -f1-3 $API/points.log | sort | uniq -d | wc -l)
((twice == 0)) && ok "no event was booked twice" || fail "$twice counters were booked twice"
errors=$(cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' | grep -aE 'titan-(api|law)|law-test')
[[ -z $errors ]] && ok "no error of the plugins" || { fail "$(wc -l <<<"$errors") error lines of the plugins"; cut -c1-220 <<<"$errors" | sort | uniq -c | head -n 20; }
finish
