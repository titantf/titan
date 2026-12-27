#!/bin/bash
# Team contracts start, count, end and pay once, with the real titan-missions, titan-revives, titan-law and titan-api on
# real TF2 servers. A workflow runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   contract-pay.sh <out dir>     PLAYS="normal x1000 mvm" picks the parts
#
# Three servers side by side: a normal map (koth_viaduct), an x1000 map (cp_orange_x_7 from our FastDL with tf2x1000; when
# it cannot be fetched, koth_viaduct with tf2x1000, and the checks say so) and MvM (mvm_decoy, with two short missions).
# On each, for destroy, capture, escort, protect, medic and defend: it starts and the website hears of it, the progress
# counts, a win pays each helper once, a loss pays nobody, and a map change ends it without a payout and leaves nothing.
# Then: a contract out of the random draw, a win whose answer from the website gets lost (closed connection, error 500),
# and a win in the same tick as the end of the clock or of the round. Every line of checks.txt is "ok" or "FAILED".
#
# contract-pay-api.py stands in for the website and keeps the books. In the runner's copies of the plugins a bot called
# "Person <n>" is a player with a made-up SteamID, and titan-missions gets contract-pay-inside.inc: sm_forcecontract pays
# (live it does not), and the test can move the clock and kill. The contracts' own code is what the servers have.
# Not tested here: the Civilian's model (an Engineer walks), how it looks and sounds, and what the website books (its own
# tests do that). The stalemate is only its event, as TF2 has none on these maps.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting
LAST=5400 # seconds after the start: no new check begins, so that the job (150 minutes) ends by itself
X1000_MAP=cp_orange_x_7
PARTS=" ${PLAYS:-} "
[[ $PARTS =~ \ (normal|x1000|mvm)\  ]] || PARTS=" normal x1000 mvm " # another test's list, or none
say() { echo; echo "=== $*"; }
die() { echo "FAILED: $*" | tee -a "$OUT/checks.txt"; exit 1; }
mkdir -p "$OUT"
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
instead "$SCRIPTING/titan-revives.sp" 'IsClientInGame(client) && !IsFakeClient(client);' 'IsClientInGame(client) && Test_IsPerson(client);'
instead "$SCRIPTING/titan-missions/sidequest-director.sp" 'g_bContractForced = true;' 'g_bContractForced = Cpay_Forced();'
instead "$SCRIPTING/titan-missions/sidequest-lifecycle.sp" '	SideQuestHud_Init();' '	SideQuestHud_Init(); Cpay_Init();'
cat "$ROOT/game/tests/contract-pay-inside.inc" >>"$SCRIPTING/titan-missions.sp"
for file in titan-api/util.sp titan-revives.sp; do
	cat >>"$SCRIPTING/$file" <<'SP'

bool Test_IsPerson(int client)
{
	char name[16];
	return GetClientName(client, name, sizeof(name)) && strncmp(name, "Person ", 7) == 0;
}
SP
done
cat >>"$SCRIPTING/titan-api/util.sp" <<'SP'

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
plugins titan-api.sp titan-revives.sp
plugins --define TITAN_BOTTEST titan-law.sp titan-missions.sp
for source in server/plugins/tf2attributes server/plugins/tf2x1000 tests/contract-pay-test; do
	(cd /tmp && $SPCOMP "$ROOT/game/$source.sp" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" \
		-i"$ROOT/game/server/plugins/include" -v0 -o"/tmp/plugins/$(basename $source).smx") || die "$source.sp does not compile"
done

tf2_server
COMMON=$TF/addons/sourcemod
for a in metamod sourcemod ripext tf2items; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $COMMON/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
mkdir -p $COMMON/{logs,data,configs/titan,plugins/disabled} $TF/scripts/population $TF/cfg/sourcemod $TF/maps
cp /tmp/plugins/{titan-api,titan-law,titan-revives,titan-missions,tf2attributes,contract-pay-test}.smx $COMMON/plugins/
cp /tmp/plugins/tf2x1000.smx $COMMON/plugins/disabled/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $COMMON/
cp "$ROOT"/game/tf/addons/sourcemod/configs/x1000.*.txt $COMMON/configs/
mission() { # name, waves, robots a wave, alive at once
	{
		printf 'WaveSchedule\n{\n\tStartingCurrency 400\n'
		for ((wave = 0; wave < $2; wave++)); do
			printf '\tWave\n\t{\n\t\tStartWaveOutput\n\t\t{\n\t\t\tTarget wave_start_relay\n\t\t\tAction Trigger\n\t\t}\n\t\tDoneOutput\n\t\t{\n\t\t\tTarget wave_finished_relay\n\t\t\tAction Trigger\n\t\t}\n'
			printf '\t\tWaveSpawn\n\t\t{\n\t\t\tWhere spawnbot\n\t\t\tTotalCount %s\n\t\t\tMaxActive %s\n\t\t\tSpawnCount 2\n\t\t\tWaitBetweenSpawns 1\n\t\t\tTotalCurrency 100\n' "$3" "$4"
			printf '\t\t\tTFBot\n\t\t\t{\n\t\t\t\tClass Soldier\n\t\t\t\tSkill Easy\n\t\t\t\tAttributes IgnoreFlag\n\t\t\t}\n\t\t}\n\t}\n'
		done
		printf '}\n'
	} >"$TF/scripts/population/$1.pop"
}
mission mvm_decoy_paylong 1 3000 10
mission mvm_decoy_payshort 2 8 8
NOTE=
for file in bsp nav; do
	curl -fsSL --retry 3 --max-time 120 -A "Half-Life 2" "https://zeus.titan.tf/tf/maps/$X1000_MAP.$file.bz2" 2>/tmp/map.err | bunzip2 >"$TF/maps/$X1000_MAP.$file" 2>>/tmp/map.err \
		|| { cat /tmp/map.err; NOTE="our FastDL did not give $X1000_MAP, so x1000 ran on koth_viaduct"; }
done
[[ -z $NOTE ]] || { rm -f $TF/maps/$X1000_MAP.*; X1000_MAP=koth_viaduct; }
cat >$TF/cfg/server.cfg <<'CFG'
hostname "team contracts"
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
# The Civilian's own model is not in TF2: any player model does here.
cat >$TF/cfg/sourcemod/titan-missions.cfg <<'CFG'
titan_sidequests_random 0
titan_sidequests_chance 100
titan_sidequests_interval 60
titan_sidequests_min_players 1
titan_sidequests_bots 0
titan_missions_chance 0
titan_sidequests_civilian_model "models/player/engineer.mdl"
CFG
printf 'titan_revive_enabled 2\ntitan_revive_bots 1\n' >$TF/cfg/sourcemod/titan-revives.cfg
chown -R tf2:tf2 $TF/addons $TF/scripts $TF/cfg $TF/maps

# ---- one part: a server of its own on the same game files. Everything below runs in its own shell. ----
say_part() { echo; echo "--- $*"; }
ok() { echo "ok: $PART: $1" | tee -a "$DIR/checks.txt"; }
fail() { echo "FAILED: $PART: $1" | tee -a "$DIR/checks.txt"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r'; }
mark() { MARK=$(smlog | wc -l); }
new() { smlog | tail -n +$((MARK + 1)); } # the plugin log since mark
send() { echo "$1" >&9; }
alive() { pgrep -f "srcds_linux.*-port $GAME" >/dev/null; }
wait_new() { # seconds, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		new | grep -aE "$2" >/dev/null && return 0
		alive || { fail "the server stopped"; leave 1; }
		sleep 0.5
	done
	return 1
}
leave() { # status
	smlog >"$DIR/sourcemod.log"; cp $LOG "$DIR/console.log"; cp $API/*.log "$DIR/" 2>/dev/null
	cat $SM/logs/errors_*.log >"$DIR/errors.log" 2>/dev/null
	send quit; kill $STANDIN 2>/dev/null
	((${1:-0} == 0)) && touch "$DIR/done"
	exit "${1:-0}"
}
asked() { # command, regex of its line: the line it logs
	local was i line
	was=$(smlog | grep -acE "$2"); send "$1"
	for i in {1..20}; do
		(($(smlog | grep -acE "$2") > was)) && break
		sleep 0.25
	done
	smlog | grep -aE "$2" | tail -n 1
}
state() { STATE=$(asked cpay_state 'CPAY kind='); }
field() { sed -nE "s/.* $1=([^ ]+).*/\1/p" <<<"${2-$STATE}"; }
number() { local n; n=$(field "$@"); echo "${n:-0}"; }
events() { awk -v type="teamcontracts.$1" -v run="$2" '$3 == type && $4 == run' $API/events.log; } # start or complete, run
wait_event() { # start or complete, seconds
	local end=$((SECONDS + $2))
	while ((SECONDS < end)); do [[ -n $(events "$1" "$RUN") ]] && return 0; sleep 0.5; done
	return 1
}

ready() { # the people are in, and the round or the wave runs
	local try i line
	for try in 1 2 3; do
		send cpt_in; sleep 3
		if [[ $PART == mvm ]]; then
			send "tf_mvm_popfile ${1:-mvm_decoy_paylong}"; sleep 6
			send "cpt_clean 0"; send cpt_wave
		fi
		for i in {1..20}; do
			line=$(asked cpt_ask 'CPT runs=')
			(($(number runs "$line") == 1 && $(number people "$line") >= 2 && $(number enemies "$line") >= 1)) && return 0
			sleep 1.5
		done
	done
	fail "the round does not run with people in it: ${line##*] }"
	return 1
}
robots() { [[ $PART != mvm ]] || send "cpt_clean $1"; } # 1: they die as they come, so they do not hurt an NPC or take a spot
begin() { # kind, team (red when left out): starts it, RUN is its key
	local try team=${2-red}
	RUN=
	send "cpay_follow 0"
	[[ $1 == destroy || $1 == defend ]] && robots 0 || robots 1
	[[ $PART != mvm ]] || sleep 3
	for try in 1 2 3 4; do
		mark; send "sm_forcecontract $1 $team"
		wait_new 8 "Team contract $1 (started|skipped)" || true
		RUN=$(new | sed -nE "s/.*Team contract $1 started for team [0-9]+ \(run ([^)]+)\).*/\1/p" | head -n 1)
		[[ -n $RUN ]] && { BEGAN=$SECONDS; return 0; }
		send "sm_forcecontract stop"; sleep 4
	done
	fail "$1: it does not start: $(new | grep -aE 'Team contract .*skipped|tried to force' | tail -n 1 | cut -d: -f4- | cut -c1-160)"
	return 1
}
grown() { while ((SECONDS - BEGAN < 5)); do sleep 0.5; done; } # a win under 3 s waits (#1990)
grows() { # what, field, seconds, from what (now when left out): it goes up
	local first now end=$((SECONDS + $3))
	state; first=${4:-$(number "$2")}; now=$first
	while ((SECONDS < end)); do
		sleep 1; state; now=$(number "$2")
		((now > first)) && { ok "$1: from $first to $now of $(number goal)"; return 0; }
	done
	fail "$1: it stays at $now ($STATE)"
	return 1
}
ended() { # kind, won or failed, why (regex), seconds, what
	local line
	if ! wait_new "$4" "Team contract $1 (won|failed|called off).*run $RUN\)"; then
		state; fail "$5: no end in $4 s: ${STATE##*] }"
		send "sm_forcecontract stop"; sleep 6
		return 1
	fi
	line=$(new | grep -aoE "Team contract $1 (won|failed|called off).*run $RUN\).*" | head -n 1)
	[[ $line =~ ^Team\ contract\ $1\ $2.*$3 ]] && ok "$5: ${line/ (run $RUN)/}" || fail "$5: ${line/ (run $RUN)/}"
}
books() { # sets OUTCOME, HELPERS, PAID, PEOPLE, TOLD of RUN
	local row
	row=$(events complete "$RUN" | head -n 1)
	OUTCOME=$(cut -d' ' -f6 <<<"$row")
	HELPERS=$(cut -d' ' -f7 <<<"$row" | tr , '\n' | grep -c '^7656')
	PAID=$(grep -c "^$RUN " $API/paid.log)
	PEOPLE=$(grep "^$RUN " $API/paid.log | sort -u | wc -l)
	TOLD=$(new | grep -ac 'Team contract reward paid: ')
	BOOKS="$OUTCOME, $HELPERS helpers, $PAID payouts to $PEOPLE people, the game told $TOLD"
}
paid_once() { # what, seconds for the answer
	wait_event complete "${2:-15}"; sleep "${3:-3}"; books
	[[ $OUTCOME == won ]] && ((HELPERS >= 1 && PAID == HELPERS && PEOPLE == HELPERS && TOLD == HELPERS)) && ok "$1: $BOOKS" || fail "$1: $BOOKS"
}
unpaid() { # what
	wait_event complete 15; sleep 1; books
	[[ $OUTCOME == failed ]] && ((PAID == 0 && TOLD == 0)) && ok "$1: $BOOKS" || fail "$1: ${BOOKS:-the website heard nothing}"
}
kills() { # Persons kill until it ends
	local i
	for i in {1..25}; do send "cpay_kill 2"; wait_new 2 "Team contract destroy (won|failed|called off).*run $RUN\)" && return; done
}

win() { # kind
	begin "$1" || return
	wait_event start 15 && ok "$1: it starts, and the website hears of it" || fail "$1: it starts, but the website hears nothing"
	local before
	case $1 in
	destroy) state; before=$(number progress); send "cpay_kill 1"; grows "$1: kills count" progress 3 "$before"; grown; kills ;; # read first: the kill counts at once
	capture) send "cpay_follow 1"; grows "$1: the point fills" progress 20 ;;
	escort)
		send "cpay_follow 1"; grows "$1: the Civilian walks" progress 25
		state; before=$(number progress); send cpay_wall
		wait_new 5 'CPAY wall' || fail "$1: no locker in the way"
		for _ in {1..14}; do # the locker is gone after 20 s
			sleep 1; state
			[[ $(field kind) == escort ]] && (($(number progress) <= before + 150)) || break
		done
		(($(number progress) > before + 150)) || new | grep -a "Team contract escort won.*run $RUN)" >/dev/null \
			&& ok "$1: a locker in the way does not stop the Civilian: from $before to $(number progress)" || fail "$1: a locker stops the Civilian at $before: ${STATE##*] }"
		;;
	medic)
		send "cpay_follow 1"; grows "$1: standing on the marker heals" fill 20
		wait_new 60 'the Medic is up' && ok "$1: the Medic is revived" || fail "$1: the Medic is not revived"
		sleep 3; send "cpay_left 3"
		;;
	protect | defend)
		robots 1; send "cpay_follow 1"; state; before=$(number left); sleep 5; state
		(($(number left) < before && $(number helpers) >= 1)) && ok "$1: the clock runs from $before to $(number left) s, $(number helpers) helpers" || fail "$1: the clock or the helpers do not count: ${STATE##*] }"
		send "cpay_left 3"
		;;
	esac
	case $1 in escort) ended "$1" won "" 200 "$1: a win" ;; capture) ended "$1" won "" 80 "$1: a win" ;; *) ended "$1" won "" 20 "$1: a win" ;; esac
	paid_once "$1: the win pays each helper once"
	state
	[[ $(field kind) == none ]] && (($(number npcs) == 0)) && ok "$1: nothing is left after the win" || fail "$1: left after the win: ${STATE##*] }"
}
loss() { # kind
	begin "$1" || return
	case $1 in
	destroy) send "cpay_kill 1"; sleep 1; send "cpay_left 1"; ended "$1" failed "clock ran out" 10 "$1: the clock runs out" ;;
	capture) send "cpay_follow 1"; sleep 4; send "cpay_left 1"; ended "$1" failed "clock ran out" 10 "$1: the clock runs out" ;;
	escort) send "cpay_follow 1"; sleep 4; send cpay_npc; ended "$1" failed "went down" 10 "$1: the Civilian dies" ;;
	protect) send "cpay_follow 1"; sleep 4; send "cpay_npc 1"; ended "$1" failed "went down" 10 "$1: an Engineer dies" ;;
	medic) sleep 4; send "cpay_left 1"; ended "$1" failed "not revived in time" 10 "$1: nobody revives the Medic" ;;
	defend) send "cpay_follow 2"; ended "$1" failed "took the spot" 90 "$1: the enemy takes the spot" ;;
	esac
	unpaid "$1: a loss pays nobody"
	[[ $1 == medic ]] || return
	begin medic || return
	send "cpay_follow 1"; wait_new 75 'the Medic is up'; sleep 2; send cpay_npc
	ended medic failed "went down again" 10 "medic: the revived Medic dies"
	unpaid "medic: a loss after the revive pays nobody"
}
change() { # kind, map: a map change in the middle
	begin "$1" || return
	send "cpay_follow 1"; [[ $1 != destroy ]] || send "cpay_kill 1"
	sleep 5; state
	local before=${STATE##*] }
	send "changelevel $2"
	wait_new 120 "CPT map $2" || { fail "$1: $2 did not load"; leave 1; }
	send "cpay_follow 0"; sleep 5
	ended "$1" failed "the map ended" 5 "$1: a map change ends it ($before)"
	unpaid "$1: the unfinished one pays nobody"
	state
	[[ $(field kind) == none ]] && (($(number npcs) + $(number marks) + $(number helpers) == 0)) && ok "$1: nothing is left on the new map" || fail "$1: left on the new map: ${STATE##*] }"
	ready
}
draw() { # a contract out of the random draw, the one way a live server starts one that pays
	local kind=destroy try
	send "cpay_follow 0"; robots 0; RUN=; sleep 3
	mark; send "cpay_draw $kind"
	wait_new 25 "Team contract $kind started" || true
	send "titan_sidequests_random 0"
	RUN=$(new | sed -nE "s/.*Team contract $kind started for team [0-9]+ \(run ([^)]+)\).*/\1/p" | head -n 1)
	[[ -n $RUN ]] || { fail "the draw starts no contract: $(new | grep -a 'draw skipped' | tail -n 1)"; return; }
	BEGAN=$SECONDS; state
	ok "the random draw starts one, $([[ $(field race) == 1 ]] && echo "a race of RED and BLU" || echo "for one team")"
	grown; kills
	ended $kind won "" 10 "drawn: a win"
	paid_once "drawn: the win pays each helper of the winner once"
	events complete "$RUN" | grep -E '76561198000000003' >/dev/null && fail "drawn: Person 3 of the other team is paid" || ok "drawn: the other team gets nothing"
}
lost() { # close or 500
	begin destroy || return
	grown
	echo "$1" >$API/lose.new; mv $API/lose.new $API/lose
	kills; ended destroy won "" 10 "lost answer ($1): a win"
	wait_event complete 15
	local end=$((SECONDS + 60)) ids statuses
	while (($(events complete "$RUN" | wc -l) < 2 && SECONDS < end)); do sleep 1; done
	ids=$(events complete "$RUN" | cut -d' ' -f2 | sort -u | wc -l)
	statuses=$(events complete "$RUN" | cut -d' ' -f8,9 | paste -sd, )
	[[ $statuses == "applied lost-$1,duplicate answered" && $ids == 1 ]] && ok "lost answer ($1): the game sends the same event again: $statuses" || fail "lost answer ($1): $ids ids: $statuses"
	paid_once "lost answer ($1): paid once all the same" 5 5
}
together() { # kind, commands of one tick, won or failed, why, what
	begin "$1" || return
	[[ $1 == destroy ]] || send "cpay_follow 1"
	grown; send "$2"
	ended "$1" "$3" "$4" 10 "$5"
	if [[ $3 == won ]]; then paid_once "$5: paid once"; else unpaid "$5: pays nobody"; fi
	[[ $2 != *cpt_stalemate* ]] || send "cpt_round 2" # the plugin waits for the next round
	[[ $2 != *cpt_[rs]* ]] || { sleep 8; ready; }
}
short_wave() { # what: the last robot of the wave is also the last kill of the contract
	begin destroy || return
	sleep 12 # all eight are out
	send cpt_thin; sleep 1; send "cpay_almost; cpay_kill 1"
	ended destroy won "" 10 "$1"
	paid_once "$1: paid once"
	sleep 2
	echo "$1: TF2 says: $(new | grep -aoE 'CPT event .*' | paste -sd ';')"
}

part() { # normal, x1000 or mvm; its map; the map after it; its ports
	set +e
	PART=$1 MAP=$2 AFTER=$3 GAME=$4 WEB=$5
	DIR=$OUT/$PART API=/tmp/contract-api-$PART SRV=/srv/tf2/s-$PART FIFO=/run/contract-$PART LOG=/var/log/srcds-$PART.log
	TF=$SRV/tf SM=$SRV/tf/addons/sourcemod MARK=0 STATE= BOOKS= RUN= BEGAN=0
	mkdir -p "$DIR" $API; : >"$DIR/checks.txt"; : >$API/events.log; : >$API/paid.log
	install -d -o tf2 -g tf2 $SRV /srv/tf2/up-$PART /srv/tf2/work-$PART
	mount -t overlay overlay -o "lowerdir=/srv/tf2/server,upperdir=/srv/tf2/up-$PART,workdir=/srv/tf2/work-$PART" $SRV || { fail "no overlay"; exit 1; }
	python3 "$ROOT/game/tests/contract-pay-api.py" $WEB $API >$API/out.log 2>&1 &
	STANDIN=$!
	printf '"TitanAPI"\n{\n\t"base_url" "http://127.0.0.1:%s"\n\t"token" "gs_only_for_this_test_server"\n\t"allow_insecure" "1"\n}\n' $WEB >$SM/configs/titan/api.cfg
	[[ $PART != x1000 ]] || printf 'sm plugins load disabled/tf2x1000\ntf2x1000_includebots 1\ntf2x1000_list "pvp"\ntf2x1000_enabled 1\n' >>$TF/cfg/server.cfg
	chown tf2:tf2 $SM/configs/titan/api.cfg $TF/cfg/server.cfg
	: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
	cd $SRV || exit 1
	setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port $GAME +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
	for _ in {1..30}; do alive && break; sleep 1; done
	wait_new 300 "CPT map $MAP" || { tail -n 30 $LOG; fail "the test plugin did not load"; leave 1; }
	sleep 12
	[[ $PART != x1000 ]] || { smlog | grep -aE 'x1000 list "pvp" loaded: [1-9]' >/dev/null && ok "$MAP runs with the x1000 weapon list${NOTE:+ ($NOTE)}" || fail "the x1000 weapon list is not on"; }
	asked "sm plugins list" 'no such line' >/dev/null
	grep -aiE '<(error|failed)' $LOG && fail "a plugin does not run"
	ready || leave 1

	local kind
	for kind in destroy capture escort protect medic defend; do
		((SECONDS < LAST)) || { fail "$kind: not tested, the time is up"; continue; }
		say_part "$PART: $kind"
		robots 1
		win $kind
		loss $kind
		[[ $kind != capture ]] || draw
		change $kind $MAP
	done
	if ((SECONDS < LAST)); then
		say_part "$PART: a lost answer"
		lost close; lost 500
	else
		fail "a lost answer: not tested, the time is up"
	fi
	if ((SECONDS >= LAST)); then
		fail "a win in the same tick as an end: not tested, the time is up"
	elif [[ $PART == mvm ]]; then
		say_part "$PART: the end of a wave"
		together destroy "cpay_almost; cpay_kill 1; cpay_left 0" won "" "the last kill and the end of the clock in one tick"
		together protect "cpt_round 3" failed "the wave was lost" "a lost wave"
		ready mvm_decoy_payshort && short_wave "the last kill ends a wave"
		sleep 6; ready_wave && short_wave "the last kill ends the mission"
	else
		say_part "$PART: a win and an end in one tick"
		together destroy "cpay_almost; cpay_kill 1; cpay_left 0" won "" "the last kill and the end of the clock in one tick"
		together destroy "cpay_almost; cpay_kill 1; cpt_round 2" won "" "the last kill and the end of the round in one tick"
		together protect "cpay_left 0; cpt_round 2" won "" "the end of the clock and of the round in one tick"
		together protect "cpay_left 0; cpt_stalemate" won "" "the end of the clock and a stalemate in one tick"
		together protect "cpt_round 2" failed "the round ended" "the round ends before the clock"
	fi
	if [[ $PART == normal ]]; then
		say_part "$PART: a staff test, and another map"
		send "cpay_pays 0"
		if begin destroy; then grown; kills; ended destroy won "as a staff test, paying nothing" 10 "a staff test"; unpaid "a staff test pays nobody"; fi
		send "cpay_pays 1"
		change protect "$AFTER"
		begin destroy && { grown; kills; ended destroy won "" 10 "a win on the next map"; paid_once "a win on the next map is paid once"; }
	fi

	sleep 6 # a loss goes with the next batch
	local twice open wrong errors
	twice=$(sort $API/paid.log | uniq -d | wc -l)
	((twice == 0)) && ok "nobody was paid twice for a contract, $(wc -l <$API/paid.log) payouts in all" || fail "$twice payouts came twice"
	open=$(comm -3 <(awk '$3 == "teamcontracts.start" { print $4 }' $API/events.log | sort -u) <(awk '$3 == "teamcontracts.complete" { print $4 }' $API/events.log | sort -u) | wc -l)
	((open == 0)) && ok "every contract that started has its end at the website" || fail "$open contracts have only a start or only an end"
	wrong=$(awk '$8 == "rejected"' $API/events.log | wc -l)
	((wrong == 0)) && ok "the website refused nothing" || { fail "the website refused $wrong events"; awk '$8 == "rejected"' $API/events.log | head -n 5; }
	# This server has no website: that the goal contracts cannot be fetched is no fault here.
	# Not ours: the stand-in has no pool of goals, and the public quiz site limits how often the runners ask.
	errors=$(cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' | grep -vE 'Goal contract pool unavailable|quiz: OpenTDB request failed \(429\)' | grep -aE 'titan-(missions|revives|api|law)|contract-pay|tf2x1000')
	[[ -z $errors ]] && ok "no error of the plugins" || { fail "$(wc -l <<<"$errors") error lines of the plugins"; cut -c1-220 <<<"$errors" | sort | uniq -c | head -n 20; }
	leave 0
}
ready_wave() { # the next wave of the same mission
	local i line
	send cpt_wave
	for i in {1..20}; do
		line=$(asked cpt_ask 'CPT runs=')
		(($(number runs "$line") == 1 && $(number enemies "$line") >= 1)) && return 0
		sleep 1.5
	done
	fail "the next wave does not run: ${line##*] }"
	return 1
}

say "three servers"
PIDS=()
run() { [[ $PARTS != *" $1 "* ]] || { part "$@" 2>&1 | sed -u "s/^/[$1] /"; }; }
run normal koth_viaduct koth_harvest_final 27015 18715 & PIDS+=($!)
run x1000 $X1000_MAP $X1000_MAP 27016 18716 & PIDS+=($!)
run mvm mvm_decoy mvm_decoy 27017 18717 & PIDS+=($!)
wait "${PIDS[@]}" || true

for name in $PARTS; do
	cat "$OUT/$name/checks.txt" >>"$OUT/checks.txt" 2>/dev/null || true
	[[ -e $OUT/$name/done ]] || echo "FAILED: $name: this part did not finish" >>"$OUT/checks.txt"
done
[[ -z $NOTE ]] || echo "$NOTE" | tee "$OUT/note.txt"
chmod -R a+rX "$OUT"
BAD=$(grep -c '^FAILED' "$OUT/checks.txt" || true)
{
	echo "**Team contracts start, count, end and pay once** (TF2 $(sed -n 's/^PatchVersion=//p' /srv/tf2/server/tf/steam.inf | tr -d '\r')): $( ((BAD)) && echo "$BAD wrong" || echo passed), $(grep -c '^ok' "$OUT/checks.txt" || true) ok"
	echo
	echo "${NOTE:-x1000 ran on $X1000_MAP from our FastDL.}"
	echo
	sed 's/^/- /' "$OUT/checks.txt"
} | tee -a "$GITHUB_STEP_SUMMARY"
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
