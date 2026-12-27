#!/bin/bash
# The round end and TF2's own team scramble on a full x1000 server (titantf/titan#2747, #2748), on a real TF2 server with
# the weapon list and the scramble settings of the normal x1000 maps. A workflow runs it as root on a throwaway
# GitHub-hosted runner, never on a live server.
#
#   x1000-scramble.sh <out dir>
#
# Steps and checks: x1000-scramble-test.sp. A round that nobody wins, RED wins until TF2 scrambles, two scrambles asked for
# at once, and a scramble that is due when the map changes. It says how many players were really there: all are bots.
# Copies of our plugins are built for it: in them "Person 1" to "Person 4" are people with made-up SteamIDs, and tf2x1000
# gives its stats to bots too. x1000-scramble-api.py stands in for the website.
# Not here: gscramble (only on the live servers), real people, a machine as small as x1000 Hong Kong.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/scramble-console LOG=/var/log/srcds.log MAP=koth_viaduct NEXT=ctf_2fort PORT=18991 GAME_PORT=27085
PEOPLE=30 ENOUGH=24 # bots to add, and the fewest that count as a full server
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() {
	smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true
	cp $API/{requests.log,out.log} "$OUT/" 2>/dev/null || true
	cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"
}
die() {
	echo "FAILED: $*" | tee -a "$OUT/checks.txt"; smlog | tail -n 40 | cut -c1-300; tail -n 40 "$LOG" 2>/dev/null || true; keep
	echo "**x1000 scramble: FAILED: $***" >>"$GITHUB_STEP_SUMMARY"; exit 1
}
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod API=$TF/scramble-api
mkdir -p "$OUT"; : >"$OUT/checks.txt"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
S=/tmp/sm/addons/sourcemod/scripting P=$ROOT/game/server/plugins SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting
swap() { # file, text, what stands there in the test
	grep -qF -- "$2" "$1" || die "$(basename "$1") has no \"$2\" any more"
	python3 -c 'import sys; f, a, b = sys.argv[1:]; t = open(f, encoding="utf-8").read(); open(f, "w", encoding="utf-8").write(t.replace(a, b))' "$1" "$2" "$3"
}
is_person() { # the file that gets Test_IsPerson
	cat >>"$1" <<'SP'

bool Test_IsPerson(int client)
{
	char name[16];
	return GetClientName(client, name, sizeof(name)) && strncmp(name, "Person ", 7) == 0;
}
SP
}
swap "$SCRIPTING/titan-api.sp" '!IsFakeClient(client) && IsClientAuthorized(client)' 'IsHumanClient(client) && IsClientAuthorized(client)'
swap "$SCRIPTING/titan-api/util.sp" '&& !IsFakeClient(client) && !IsClientSourceTV(client)' '&& (!IsFakeClient(client) || Test_IsPerson(client)) && !IsClientSourceTV(client)'
swap "$SCRIPTING/titan-api/sessions.sp" 'GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true)' 'Test_SteamId(client, steamid, sizeof(steamid))'
is_person "$SCRIPTING/titan-api/util.sp"
cat >>"$SCRIPTING/titan-api/util.sp" <<'SP'

bool Test_SteamId(int client, char[] out, int maxlen)
{
	char name[16];
	GetClientName(client, name, sizeof(name));
	return FormatEx(out, maxlen, "7656119800000000%c", name[7]) == 17;
}
SP
swap "$SCRIPTING/titan-chat/stocks.sp" 'IsClientInGame(client) && !IsFakeClient(client);' 'IsClientInGame(client) && Test_IsPerson(client);'
is_person "$SCRIPTING/titan-chat/stocks.sp"
# titan-chat gives bots another name at each spawn. Not here: the name of these people says who they are.
swap "$SCRIPTING/titan-chat/bots.sp" 'HookEvent("player_spawn", Event_BotSpawn, EventHookMode_Post);' ''
swap "$SCRIPTING/titan-chat/item-messages.sp" 'ItemMessages_Print(client, g_Messages[client].team, g_Messages[client].teamColor, team);' \
	'ItemMessages_Print(client, g_Messages[client].team, g_Messages[client].teamColor, team); LogMessage("SCR joinmessage %N team=%d", client, team);'
swap "$SCRIPTING/titan-economy/globals.sp" 'return Titan_IsValidClient(client, false);' \
	'return Titan_IsValidClient(client, false) || (Titan_IsValidClient(client) && Test_IsPerson(client));'
is_person "$SCRIPTING/titan-economy/globals.sp"
# TF2 has no connection time for a bot, and asking for it stops the payment half way.
swap "$SCRIPTING/titan-economy/supercharge.sp" 'float connected = GetClientTime(client);' 'float connected = 60.0;'
swap "$SCRIPTING/titan-economy/boosts.sp" 'TitanSupercharge_Seconds(GetClientTime(client),' 'TitanSupercharge_Seconds(60.0,'
swap "$SCRIPTING/titan-economy/awards.sp" 'TitanAPI_AddCounter(client, key, baseMilli);' 'LogMessage("SCR paid %N %s %d", client, key, baseMilli);'
SPCOMP=$S/spcomp64 SM_INCLUDE=$S/include bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins titan-api.sp titan-chat.sp titan-economy.sp \
	>/tmp/compile.log 2>&1 || { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
sed 's/&& !IsFakeClient(client) && IsClientInGame(client)/\&\& IsClientInGame(client)/' "$P/tf2x1000.sp" >"$P/tf2x1000-bots.sp"
! cmp -s "$P/tf2x1000.sp" "$P/tf2x1000-bots.sp" || die "IsValidClient of tf2x1000 changed: this test needs it for bots"
build() { # source, name
	(cd "$(dirname "$1")" && $S/spcomp64 "$(basename "$1")" -i"$S/include" -i"$SCRIPTING/include" -i"$P/include" -E -O2 -v0 -o"/tmp/plugins/$2.smx") \
		|| die "$2 does not compile"
}
build "$P/tf2x1000-bots.sp" tf2x1000
rm "$P/tf2x1000-bots.sp"
build "$P/tf2attributes.sp" tf2attributes
build "$ROOT/game/tests/x1000-scramble-test.sp" x1000-scramble-test

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
mkdir -p $SM/logs $SM/data $SM/plugins/disabled $SM/configs/titan $API
cp /tmp/plugins/{titan-api,titan-chat,titan-economy,tf2attributes,x1000-scramble-test}.smx $SM/plugins/
cp /tmp/plugins/tf2x1000.smx $SM/plugins/disabled/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
cp "$ROOT"/game/tf/addons/sourcemod/configs/x1000.*.txt $SM/configs/
printf '"TitanAPI"\n{\n\t"base_url" "http://127.0.0.1:%s"\n\t"token" "gs_only_for_this_test_server"\n\t"allow_insecure" "1"\n}\n' $PORT >$SM/configs/titan/api.cfg

say "the stand-in for the website"
: >$API/requests.log
python3 "$ROOT/game/tests/x1000-scramble-api.py" $PORT $API >$API/out.log 2>&1 &
trap "kill $! 2>/dev/null || true" EXIT
for _ in {1..20}; do curl -fsS --max-time 5 http://127.0.0.1:$PORT/ping >/dev/null 2>&1 && break; sleep 0.5; done
curl -fsS --max-time 5 http://127.0.0.1:$PORT/players/76561198000000001/snapshot | grep -q 'joined {team}' || { cat $API/out.log; die "the stand-in does not answer"; }

say "the server"
# mp_timelimit to mp_teams_unbalance_limit: as map-cfg/load_base.cfg. The scramble settings are TF2's own, as on x1000.
cat >$TF/cfg/server.cfg <<'CFG'
hostname "x1000 scramble"
sv_lan 1
sv_cheats 1
mp_timelimit 1440
mp_autoteambalance 1
mp_teams_unbalance_limit 1
mp_winlimit 0
mp_maxrounds 0
mp_stalemate_enable 0
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
mp_idledealmethod 0
mp_waitingforplayers_cancel 1
tf_bot_quota 0
tf_bot_keep_class_after_death 1
tf_bot_reevaluate_class_in_spawnroom 0
log on
sv_logecho 1
sm plugins load disabled/tf2x1000
tf2x1000_includebots 1
tf2x1000_list "pvp"
tf2x1000_enabled 1
CFG
# tf2x1000 reads its own file after server.cfg on each map, and the one it writes itself has the bots off
mkdir -p $TF/cfg/sourcemod
printf 'tf2x1000_includebots 1\ntf2x1000_enabled 1\n' >$TF/cfg/sourcemod/plugin.tf2x1000.cfg
chown -R tf2:tf2 $TF/addons $TF/cfg $API
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
MARK=0
mark() { MARK=$(smlog | wc -l); }
new() { smlog | tail -n +$((MARK + 1)); } # the plugins' log since mark
count() { new | grep -cE "$1" || true; }
wait_new() { # seconds, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		(($(count "$2") > 0)) && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
check() { if (($2)); then echo "ok: $1"; else echo "FAILED: $1"; fi | tee -a "$OUT/checks.txt"; } # what, whether
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port $GAME_PORT +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start
wait_new 300 "SCR loaded $MAP" || die "the test plugin did not load"
wait_new 60 'x1000 list "pvp" loaded: [1-9]' || die "the list of the normal x1000 maps is not on"
sleep 10
FROM=$(wc -l <$LOG); send "sm plugins list"; sleep 3
tail -n +$((FROM + 1)) $LOG | tr -d '\r' | tee "$OUT/plugins.txt"
grep -iE '<(error|failed)' "$OUT/plugins.txt" && die "a plugin does not run"

CLASSES=(soldier engineer medic heavyweapons demoman pyro sniper scout spy)
fill() { # everybody comes in
	local n class team requests
	requests=$(wc -l <$API/requests.log)
	for ((n = 1; n <= PEOPLE; n++)); do
		class=${CLASSES[$(((n - 1) / 2 % 9))]} team=$((n % 2)); [[ $team == 1 ]] && team=red || team=blue
		if ((n <= 4)); then send "tf_bot_add 1 $class $team expert noquota \"Person $n\""; else send "tf_bot_add 1 $class $team expert noquota"; fi
		sleep 1
	done
	for n in 1 2 3 4; do
		for _ in {1..30}; do tail -n +$((requests + 1)) $API/requests.log | grep -q "GET /players/7656119800000000$n/snapshot 200" && continue 2; sleep 1; done
		die "titan-api did not ask for the items of Person $n"
	done
	sleep 5
	mark; send scr_people
	wait_new 15 'SCR people: ' || die "the test plugin does not answer"
	HERE=$(new | sed -nE 's/^.*SCR people: here=([0-9]+) .*$/\1/p' | tail -n 1)
	new | grep -aoE 'SCR people: .*' | tail -n 1
	(($(count 'SCR people: .*persons=4 ') > 0)) || die "not all four people are there under their name"
	((HERE >= ENOUGH)) || die "only $HERE players came in, a full server needs $ENOUGH"
}
start() { # a new round for all of them; the checks begin
	mark; send scr_start
	wait_new 40 'SCR (ok|FAILED): round 1: the x1000 stats' || die "the first round did not start"
}
finish() { # team, what it is called: the round ends and the next one starts
	wait_new 90 'SCR round [0-9]+ is old enough' || true
	sleep 1; mark; send "scr_end $1"
	wait_new 10 "SCR round [0-9]+ won by team $1\$" || die "$2: the round did not end"
	wait_new 45 'SCR (ok|FAILED): round [0-9]+: ammo' || die "$2: no new round came"
	sleep 2
}
paid() { new | grep -cE "SCR paid Person $1 xp:$2\$" || true; } # person, reason and amount
nothing() { # round, for the two who are not in it
	local n team
	for n in 3 4; do
		team=$(new | sed -nE "s/^.*SCR ending: .*Person $n (is )?on team (-?[0-9]+).*\$/\2/p" | tail -n 1)
		if [[ $team == 0 || $team == 1 ]]; then check "$1: Person $n on team $team gets no XP for the round (#2747)" $(($(paid $n 'round(Won|Complete) [0-9]+') == 0))
		else echo "not tried: $1: Person $n is on team ${team:-?}" | tee -a "$OUT/checks.txt"; fi
	done
}
silent() { check "$1: no Join Team Message for Person 1 and 2, whom the scramble moved (#2748)" $(($(count 'SCR joinmessage Person [12] ') == 0)); }

say "$PEOPLE players"
fill; FULL=$HERE
start
say "a round that nobody wins"
finish 0 "nobody wins"
for n in 1 2; do check "nobody wins: Person $n gets the XP of a finished round" $(($(paid $n 'roundComplete 300000') == 1 && $(paid $n 'roundWon [0-9]+') == 0)); done
nothing "nobody wins"
say "RED wins until TF2 scrambles the teams"
mark
finish 2 "RED wins"
check "RED wins: Person 1 on RED gets the XP of a won round" $(($(paid 1 'roundWon 500000') == 1 && $(paid 1 'roundComplete [0-9]+') == 0))
check "RED wins: Person 2 on BLU gets the XP of a finished round" $(($(paid 2 'roundComplete 300000') == 1 && $(paid 2 'roundWon [0-9]+') == 0))
nothing "RED wins"
for _ in 1 2 3; do
	(($(count 'SCR scramble [0-9]+: [0-9]+ players') > 0)) && break
	finish 2 "RED wins again"
done
check "TF2 scrambled the teams once after RED's wins" $(($(count 'SCR scramble [0-9]+: [0-9]+ players') == 1))
silent "after RED's wins"
say "a join, and two scrambles asked for at once"
sleep 31 # one message in 30 seconds
mark; send "scr_join 3 2"; sleep 3
check "a player who joins RED still has the Join Team Message" $(($(count 'SCR joinmessage Person 3 team=2$') == 1))
sleep 5; mark; send scr_twice
wait_new 40 'SCR (ok|FAILED): round [0-9]+: ammo' || die "two scrambles: no new round came"
sleep 12 # a second one would come now
check "two requests make one scramble" $(($(count 'SCR scramble [0-9]+: [0-9]+ players') == 1))
silent "two requests"
say "the map changes when a scramble is due"
finish 2 "RED wins before the map change"
send "nextlevel $NEXT"
wait_new 90 'SCR round [0-9]+ is old enough' || true
mark; send "scr_end 2"
wait_new 10 'SCR round [0-9]+ won by team 2$' || die "the last round did not end"
wait_new 120 "SCR loaded $NEXT" && CHANGED=1 || CHANGED=0
check "the next map comes" $CHANGED
check "no scramble before the next map" $(($(count 'SCR scramble [0-9]+: [0-9]+ players') == 0))
((CHANGED)) || die "$NEXT did not load"

say "the flag"
sleep 15; send 'nextlevel ""'
fill; ((HERE < FULL)) && FULL=$HERE
start
sleep 12
mark; send scr_flag; sleep 2; send scr_twice
wait_new 40 'SCR (ok|FAILED): round [0-9]+: ammo' || die "$NEXT: no new round came"
sleep 2
check "$NEXT: the teams were scrambled once" $(($(count 'SCR scramble [0-9]+: [0-9]+ players') == 1))
mark; send scr_gaps; wait_new 10 'SCR (ok|FAILED): longest frame, scramble' || die "no frame times"

smlog | sed -nE 's/^.*SCR ((ok|FAILED|not tried): .*)$/\1/p' >>"$OUT/checks.txt"
errors=$(cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' | grep -aE 'titan-(api|chat|economy)|tf2x1000|x1000-scramble' || true)
[[ -z $errors ]] || cut -c1-220 <<<"$errors" | head -n 30
check "no errors of our plugins" $((${#errors} == 0))
GOOD=$(grep -c '^ok' "$OUT/checks.txt" || true) BAD=$(grep -c '^FAILED' "$OUT/checks.txt" || true)
smlog | grep -aoE 'SCR (people|scramble|before the new round|health of|weapon|ammo of|long frame).*' | cut -c5- >"$OUT/numbers.txt" || true
grep -E '^(FAILED|not tried)' "$OUT/checks.txt" || true
keep
{
	echo "**Scramble on x1000** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $GOOD good, $BAD wrong. $FULL players, all bots, on $(nproc) processors"
	echo; echo '```'; cat "$OUT/checks.txt"; echo; cat "$OUT/numbers.txt"; echo '```'
} | tee -a "$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
