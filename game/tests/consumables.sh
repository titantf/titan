#!/bin/bash
# The consumables of titan-consumables on a real TF2 server: each does what its text says, ends when it should, and is not
# used up when it is refused. A workflow runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   consumables.sh <out dir>
#
# The table of uses is consumables/steps.sp and consumables-test.sp reads it: every item that works without a partner
# plugin is used on koth_viaduct, the others must refuse. Then a map change, and the MvM items on mvm_decoy.
# consumables-api.py stands in for the website, and at the end it must have heard of the same uses and refunds as the
# plugin logged.
#
# Copies of the plugins are built for this test, and in them a bot called "Person <n>" is a player with a made-up SteamID.
# Not tested here: menus, what an effect looks like, and the items of other plugins (hulk.sh, saxton-mvm.sh, spells.sh and
# newyear-show.sh have some of them).
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/consumables-console LOG=/var/log/srcds.log MAP=koth_viaduct NEXT=mvm_decoy PORT=18985
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() {
	smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true
	cp $API/{requests.log,events,out.log} $SM/logs/titan-consumables.log "$OUT/" 2>/dev/null || true
	cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"
}
die() { echo "FAILED: $*"; smlog | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod API=$TF/consumables-api
mkdir -p "$OUT"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting
CONS=$SCRIPTING/titan-consumables
swap() { # file, text, what stands there in the test
	grep -qF "$2" "$1" || die "$(basename "$1") has no \"$2\" any more"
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
# titan-chat gives bots the name of their class at each spawn. Not here: the name of these people says who they are.
swap "$SCRIPTING/titan-chat/bots.sp" 'HookEvent("player_spawn", Event_BotSpawn, EventHookMode_Post);' ''
swap "$CONS/globals.sp" 'IsClientInGame(client) && !IsFakeClient(client);' 'IsClientInGame(client) && Test_IsPerson(client);'
swap "$CONS/globals.sp" 'strcopy(g_sConsLastLog, sizeof(g_sConsLastLog), what);' 'strcopy(g_sConsLastLog, sizeof(g_sConsLastLog), what); Test_OnLog(client, fn, what);'
swap "$CONS/globals.sp" 'if (g_bLaw && Cons_IsHuman(client))' 'if (Cons_IsHuman(client)) { Cons_Log(client, code, "progress"); } if (g_bLaw && Cons_IsHuman(client))'
is_person "$CONS/globals.sp"
# A bot has no SteamID: the cash pack of a wave is remembered by the name.
swap "$CONS/cashpack.sp" 'GetClientAuthId(client, AuthId_SteamID64, out, maxlen)' '(GetClientName(client, out, maxlen) && Test_IsPerson(client))'
cat >>"$CONS/globals.sp" <<'SP'

/** The test plugin hears each line of titan-consumables.log. */
static void Test_OnLog(int client, const char[] fn, const char[] what)
{
	static GlobalForward s_hLog;
	if (s_hLog == null)
	{
		s_hLog = new GlobalForward("CTest_OnLog", ET_Ignore, Param_Cell, Param_String, Param_String);
	}
	Call_StartForward(s_hLog);
	Call_PushCell(client);
	Call_PushString(fn);
	Call_PushString(what);
	Call_Finish();
}
SP
swap "$CONS/aoe.sp" '!IsPlayerAlive(target) || IsFakeClient(target)' '!IsPlayerAlive(target) || !Test_IsPerson(target)'
swap "$CONS/giftapult.sp" '!IsFakeClient(i)' 'Test_IsPerson(i)'
# The answer of an item's menu, as a server command: cons_choice <userid> <item> <userid of the target> <choice>
swap "$SCRIPTING/titan-consumables.sp" 'PlayerBoss_Init();' 'PlayerBoss_Init(); RegServerCmd("cons_choice", Test_Choice);'
# The opponent of a Showdown says yes at once. These people never move, which is no reason here.
swap "$CONS/showdown.sp" '&& !Potato_IsAfk(target)' ''
cat >>"$CONS/showdown.sp" <<'SP'

void Test_Showdown(int client, int target, int slot)
{
	if (!Showdown_CanAsk(client, target))
	{
		Cons_Log(client, SHOWDOWN_FUNCTION, "refuse kind=rule reason=not_askable");
		return;
	}
	Showdown_Ask(client, target, slot);
	Showdown_Accept(target);
}
SP
# What a player is told when an item is refused, in sourcemod.log.
swap "$SCRIPTING/include/titan/common/chat.inc" 'VFormat(buffer, sizeof(buffer), format, 3);' 'VFormat(buffer, sizeof(buffer), format, 3); if (StrContains(buffer, "not consumed") != -1) LogMessage("CTELL %N: %s", client, buffer);'
cat >>"$CONS/classswap.sp" <<'SP'

void Test_ClassSwap(int client, int slot, int class)
{
	ClassSwap_Use(client, slot, view_as<TFClassType>(class));
}
SP
cat >>"$CONS/slots.sp" <<'SP'

public Action Test_Choice(int args)
{
	char fn[48], word[48], choice[48];
	GetCmdArg(1, word, sizeof(word));
	int client = GetClientOfUserId(StringToInt(word));
	GetCmdArg(2, fn, sizeof(fn));
	GetCmdArg(3, word, sizeof(word));
	GetCmdArg(4, choice, sizeof(choice));
	int slot = Slots_Pick(client, fn, fn);
	if (StrEqual(fn, "Item_Reanimate"))
	{
		strcopy(g_sSlotQuality[client][slot - 1], sizeof(g_sSlotQuality[][]), choice);
	}
	if (!Slots_StillUsable(client, slot, fn))
	{
		return Plugin_Handled;
	}
	if (StrEqual(fn, "Item_ChangeClass"))
	{
		Test_ClassSwap(client, slot, StringToInt(choice));
		return Plugin_Handled;
	}
	if (StrEqual(fn, "Item_Showdown"))
	{
		Test_Showdown(client, GetClientOfUserId(StringToInt(word)), slot);
		return Plugin_Handled;
	}
	Slots_Emit(client, slot, StringToInt(word), choice);
	return Plugin_Handled;
}
SP
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
SPCOMP=$SPCOMP SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins \
	titan-api.sp titan-chat.sp titan-consumables.sp >/tmp/compile.log 2>&1 || { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
for p in tests/consumables-test server/plugins/tf2attributes; do
	(cd /tmp && $SPCOMP "$ROOT/game/$p.sp" -i"$ROOT/game/tests" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" -o"/tmp/plugins/$(basename $p).smx") \
		|| die "$p does not compile"
done

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/{titan-api,titan-chat,titan-consumables,tf2attributes,consumables-test}.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
mkdir -p $SM/logs $SM/data $SM/configs/titan $API
printf '"TitanAPI"\n{\n\t"base_url" "http://127.0.0.1:%s"\n\t"token" "gs_only_for_this_test_server"\n\t"allow_insecure" "1"\n}\n' $PORT >$SM/configs/titan/api.cfg

say "the stand-in for the website"
: >$API/requests.log; : >$API/events; echo none >$API/rules
python3 "$ROOT/game/tests/consumables-api.py" $PORT $API >$API/out.log 2>&1 &
trap "kill $! 2>/dev/null || true" EXIT
for _ in {1..20}; do curl -fsS --max-time 5 http://127.0.0.1:$PORT/players/76561198000000001/snapshot >/tmp/one.json 2>/dev/null && break; sleep 0.5; done
grep -q '"inventory.consumables.Item_Nuke": "50"' /tmp/one.json || { cat $API/out.log; die "the stand-in does not answer"; }

say "the server"
printf '%s\n' 'hostname "consumables"' 'sv_lan 1' 'sv_cheats 1' 'mp_timelimit 0' 'sv_hibernate_when_empty 0' 'tf_allow_server_hibernation 0' \
	'mp_idledealmethod 0' 'mp_autoteambalance 0' 'mp_teams_unbalance_limit 0' 'mp_waitingforplayers_time 1' 'mp_respawnwavetime 30' \
	'tf_bot_quota 0' 'tf_bot_reevaluate_class_in_spawnroom 0' 'tf_bot_keep_class_after_death 1' 'log on' 'sv_logecho 1' >$TF/cfg/server.cfg
chown -R tf2:tf2 $TF/addons $TF/cfg $API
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
wait_for 300 "CTEST loaded $MAP" 1 || die "the test plugin did not load"
sleep 10
FROM=$(wc -l <$LOG); send "sm plugins list"; sleep 3
tail -n +$((FROM + 1)) $LOG | tr -d '\r' | tee "$OUT/plugins.txt"
grep -iE '<(error|failed)' "$OUT/plugins.txt" && die "a plugin does not run"

say "nine people"
n=0
for who in soldier:red scout:red heavyweapons:red medic:red demoman:red soldier:blue pyro:blue spy:blue sniper:blue; do
	n=$((n + 1)); send "tf_bot_add 1 ${who%:*} ${who#*:} noquota \"Person $n\""; sleep 1
done
send "mp_waitingforplayers_cancel 1"; send "nb_blind 1"
for ((n = 1; n <= 9; n++)); do
	for _ in {1..30}; do grep -q "GET /players/7656119800000000$n/snapshot 200" $API/requests.log && continue 2; sleep 1; done
	die "titan-api did not ask for the items of Person $n"
done
sleep 15
send "ct_people"
wait_for 10 'CTEST people: 9 of 9' 1 || die "not all nine people are there under their name: $(smlog | grep -aoE 'CTEST (people|renamed).*' | tr '\n' ';')"

say "the items on $MAP" # about eight minutes
send "ct_start"
wait_for 20 'CTEST starts: ' 1 || die "the test did not start"
wait_for 700 "CTEST loaded $NEXT" 1 || die "$NEXT did not load"
sleep 60 # the last refunds
say "the items on $NEXT"
send "mp_waitingforplayers_cancel 1"; send "ct_start"
wait_for 120 'CTEST done: ' 1 || die "the test did not end"
sleep 3

lines=$(smlog | grep -aoE 'CTEST .*' | sed 's/^CTEST //')
grep -aE '^(starts|loaded|people|renamed|renewed|watched|leaving|FAILED|differs|done)' <<<"$lines" | tee "$OUT/lines.txt" || true
BAD=$(grep -c '^FAILED' <<<"$lines" || true) GOOD=$(grep -c '^ok' <<<"$lines" || true)
ONCE=$(grep -c '^consume 1 Item_TeamCriticals$' $API/events || true)
grep -E '^ok' <<<"$lines" >"$OUT/checks.txt" || true
grep -q ' lost .*store.consume' $API/requests.log && ((ONCE == 2)) \
	|| { echo "FAILED: a use whose answer was lost counts $ONCE times, with the one before it, not 2" | tee -a "$OUT/lines.txt"; BAD=$((BAD + 1)); }
((GOOD >= 150)) || { echo "FAILED: only $GOOD checks were good" | tee -a "$OUT/lines.txt"; BAD=$((BAD + 1)); }
# Without titan-items and the others, the plugin says once which partner is not there.
errors=$(cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' | grep -aE 'titan-(api|chat|consumables)' | grep -av 'its bridge plugin is not loaded' || true)
[[ -z $errors ]] || { echo "FAILED: errors of our plugins" | tee -a "$OUT/lines.txt"; cut -c1-220 <<<"$errors" | head -n 30; BAD=$((BAD + 1)); }
keep
{
	echo "**Consumables** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $GOOD good, $BAD wrong"
	echo
	echo '```'; cat "$OUT/lines.txt"; echo '```'
} >>"$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
