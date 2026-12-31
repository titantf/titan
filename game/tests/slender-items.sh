#!/bin/bash
# Consumables in every state of a Slender Fortress round, on a real TF2 server with the real mode: waiting for players, in
# the pool, in the round, caught, a ghost, a proxy, escaped, and after the round. An item works or is refused and kept, and
# nothing of it is left in the next round. A workflow runs it as root on a throwaway GitHub-hosted runner, never on a live
# server.
#
#   slender-items.sh <out dir>
#
# The table is slender-items/steps.sp and slender-items-test.sp reads it. consumables-api.py stands in for the website, and
# at the end it must have heard of the same uses and refunds as the plugin logged.
#
# Copies of the plugins are built for this test, and in them a bot called "Person <n>" is a player with a made-up SteamID.
# The runner has no slender map, so the mode runs on koth_viaduct without pages, and the bosses are taken away.
# Person 7 wears a player skin (titan-cosmetics). Not tested here: menus, pets, how a boss catches somebody (its death cam
# is started by hand, and a kill stands for the rest), and what an effect looks like.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
NATIVEVOTES=6d7b84e3bbe87d9b436f356b5ac52e9b869eb171 # of sapphonie/sourcemod-nativevotes-updated (GPL-3.0)
CHECKS=139 # of slender-items/steps.sp, each says ok or FAILED
FIFO=/run/slender-items-console LOG=/var/log/srcds.log MAP=koth_viaduct PORT=18987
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

pinned() { # url, sha256, folder
	curl -fsSL --retry 3 --max-time 120 -o /tmp/pinned.tar.gz "$1"
	echo "$2  /tmp/pinned.tar.gz" | sha256sum -c --quiet || die "$1 is not the pinned file"
	mkdir -p "$3"; tar -xzf /tmp/pinned.tar.gz -C "$3"
}

say "Slender Fortress" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins
bash "$ROOT/game/scripts/vendor.sh" fetch sourcemod /tmp/sm
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
bash "$ROOT/game/scripts/compile-sf2.sh" $SPCOMP /tmp/plugins/sf2.smx || die "Slender Fortress does not compile"
git init -q /tmp/nativevotes
git -C /tmp/nativevotes fetch -q --depth 1 https://github.com/sapphonie/sourcemod-nativevotes-updated.git $NATIVEVOTES
git -C /tmp/nativevotes checkout -q FETCH_HEAD
(cd /tmp/nativevotes/addons/sourcemod/scripting && $SPCOMP nativevotes.sp -i/tmp/sm/addons/sourcemod/scripting/include -v0 -o/tmp/plugins/nativevotes.smx) || die "NativeVotes does not compile"
pinned https://github.com/titantf/CBaseNPC/releases/download/1.15.4.130/cbasenpc1.15.4.130_linux.tar.gz \
	1ebab01c44e800902466c086f2ad82c20194416dc86e43a20a913833ace26f62 /tmp/extensions
pinned https://github.com/voided/CollisionHook/releases/download/v1.4.0.102/collisionhook-1.4.0.102-sm1.12-linux.tar.gz \
	b1db85aec6ffe8138b8fe5fec64faa039ddb76a3c23ac9df04f28f6e454d4e24 /tmp/extensions

say "our plugins"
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
is_person "$CONS/globals.sp"
swap "$CONS/globals.sp" 'strncmp(name, "Person ", 7) == 0;' 'strncmp(name, "Person ", 7) == 0 && Test_IsOnly(name[7]);'
cat >>"$CONS/globals.sp" <<'SP'

/** With ct_only on a number, the other people are bots for titan-consumables. */
static bool Test_IsOnly(int digit)
{
	static ConVar only;
	if (only == null)
	{
		only = CreateConVar("ct_only", "0", "the only person who is a real player here, 0 = all of them");
	}
	return only.IntValue == 0 || digit == '0' + only.IntValue;
}
SP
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
# Person 7 has a player skin: the small robot of the class they play. The Demoman's file is named demo. The others are bots for titan-cosmetics.
COSM=$SCRIPTING/titan-cosmetics
swap "$COSM/globals.sp" 'IsClientInGame(client) && !IsFakeClient(client);' 'IsClientInGame(client) && (!IsFakeClient(client) || Test_HasSkin(client));'
swap "$COSM/skin.sp" 'strcopy(model, size, g_sSkins[client][cls]);' 'strcopy(model, size, g_sSkins[client][cls]); if (Test_HasSkin(client)) { FormatEx(model, size, "models/bots/%s/bot_%s.mdl", g_sClassKeys[cls], g_sClassKeys[cls]); ReplaceString(model, size, "demoman", "demo"); }'
cat >>"$COSM/globals.sp" <<'SP'

bool Test_HasSkin(int client)
{
	char name[16];
	return GetClientName(client, name, sizeof(name)) && StrEqual(name, "Person 7");
}
SP
# What a player is told when an item is refused, in sourcemod.log.
swap "$SCRIPTING/include/titan/common/chat.inc" 'VFormat(buffer, sizeof(buffer), format, 3);' 'VFormat(buffer, sizeof(buffer), format, 3); if (StrContains(buffer, "not consumed") != -1) LogMessage("CTELL %N: %s", client, buffer);'
SPCOMP=$SPCOMP SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins \
	titan-api.sp titan-chat.sp titan-consumables.sp titan-cosmetics.sp >/tmp/compile.log 2>&1 || { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
for p in tests/slender-items-test server/plugins/tf2attributes; do
	(cd /tmp && $SPCOMP "$ROOT/game/$p.sp" -i"$ROOT/game/tests" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" -o"/tmp/plugins/$(basename $p).smx") \
		|| die "$p does not compile"
done
# The website of this test: an item that waits for its answer in a Slender round, and the Anomaly in the slot of everybody.
cp "$ROOT/game/tests/consumables-api.py" /tmp/api.py
swap /tmp/api.py 'CHANCY = "Item_InflatableTorso"' 'CHANCY = "Item_PandorasCamp"'
swap /tmp/api.py 'SLOT_ITEM = "Item_InflatableHead"' 'SLOT_ITEM = "Item_Anomaly"'

tf2_server
for a in metamod sourcemod ripext tf2items; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/{titan-api,titan-chat,titan-consumables,titan-cosmetics,tf2attributes,sf2,nativevotes,slender-items-test}.smx $SM/plugins/
for f in cbasenpc collisionhook; do
	cp "$(find /tmp/extensions -name "$f.ext.2.tf2.so" ! -path '*/x64/*' | head -n 1)" $SM/extensions/
	cp "$(find /tmp/extensions -name "$f.txt" -path '*gamedata*' | head -n 1)" $SM/gamedata/
done
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
mkdir -p $SM/logs $SM/data $SM/configs/titan $TF/cfg/sourcemod $API
cp -r "$ROOT"/game/tf/addons/sourcemod/configs/sf2 $SM/configs/
printf '"TitanAPI"\n{\n\t"base_url" "http://127.0.0.1:%s"\n\t"token" "gs_only_for_this_test_server"\n\t"allow_insecure" "1"\n}\n' $PORT >$SM/configs/titan/api.cfg

say "the stand-in for the website"
: >$API/requests.log; : >$API/events; echo none >$API/rules
python3 /tmp/api.py $PORT $API >$API/out.log 2>&1 &
trap "kill $! 2>/dev/null || true" EXIT
for _ in {1..20}; do curl -fsS --max-time 5 http://127.0.0.1:$PORT/players/76561198000000001/snapshot >/tmp/one.json 2>/dev/null && break; sleep 0.5; done
grep -q '"inventory.consumables.Item_Nuke": "50"' /tmp/one.json || { cat $API/out.log; die "the stand-in does not answer"; }

say "the server"
# Rounds without intro, time limit, special rounds or bosses that come by themselves; the mode does not end them.
printf '%s\n' 'hostname "slender items"' 'sv_lan 1' 'sv_cheats 1' 'mp_timelimit 0' 'sv_hibernate_when_empty 0' 'tf_allow_server_hibernation 0' \
	'mp_idledealmethod 0' 'mp_autoteambalance 0' 'mp_teams_unbalance_limit 0' \
	'tf_bot_quota 0' 'tf_bot_reevaluate_class_in_spawnroom 0' 'tf_bot_keep_class_after_death 1' 'log on' 'sv_logecho 1' \
	'sf2_slendermapsonly 0' 'sf2_boss_profile_pack_default pack1' 'sf2_warmupround 0' 'sf2_intro_enabled 0' 'sf2_gracetime 5' \
	'sf2_timelimit_default 3000' 'sf2_ignore_round_win_conditions 1' 'sf2_anticamping_enabled 0' 'sf2_player_afk_time 0' \
	'sf2_specialround_interval 0' 'sf2_specialround_forceenable 0' 'sf2_newbossround_interval 0' 'sf2_newbossround_forceenable 0' \
	'sf2_maxplayers 6' 'sf2_player_proxy_ask 0' 'sf2_ghostmode_check_connection 0' >$TF/cfg/server.cfg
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

say "eight people, while the server waits for players"
n=0
for who in soldier:red scout:red heavyweapons:red medic:red demoman:red soldier:blue pyro:blue sniper:blue; do
	n=$((n + 1)); send "tf_bot_add 1 ${who%:*} ${who#*:} noquota \"Person $n\""; sleep 1
done
send "nb_blind 1"
for ((n = 1; n <= 8; n++)); do
	for _ in {1..30}; do grep -q "GET /players/7656119800000000$n/snapshot 200" $API/requests.log && continue 2; sleep 1; done
	die "titan-api did not ask for the items of Person $n"
done
sleep 5
send "ct_people"
wait_for 10 'CTEST people: 8 of 8' 1 || die "not all eight people are there under their name: $(smlog | grep -aoE 'CTEST (people|renamed).*' | tr '\n' ';')"
state=$(smlog | grep -aoE 'CTEST round .*' | tail -n 1 || true)
[[ $state == "CTEST round waiting" ]] || die "the server does not wait for players: $state"
send "ct_start waiting"
wait_for 10 'CTEST starts: waiting' 1 || die "the test did not start"
sleep 8

say "a round" # a minute and a half
# TF2 ends the wait 30 seconds after the first person came and restarts the round, which is what the mode starts on. With
# mp_waitingforplayers_cancel there is no restart, so no Slender round.
wait_for 90 'CTEST round active$' 1 || die "no round started"
send "ct_start main"
wait_for 10 'CTEST starts: main' 1 || die "the round's part did not start"
wait_for 120 'CTEST round outro$' 1 || die "the round did not end"
sleep 9 # the last answers of the website

say "the next round"
wait_for 120 'CTEST round active$' 2 || die "no second round started"
send "ct_start next"
wait_for 60 'CTEST done: ' 1 || die "the test did not end"
sleep 3

lines=$(smlog | grep -aoE 'CTEST .*' | sed 's/^CTEST //')
grep -aE '^(starts|loaded|people|renamed|round|FAILED|differs|died|hit|done)' <<<"$lines" | tee "$OUT/lines.txt" || true
BAD=$(grep -c '^FAILED' <<<"$lines" || true) GOOD=$(grep -c '^ok' <<<"$lines" || true)
grep -E '^ok' <<<"$lines" >"$OUT/checks.txt" || true
((GOOD + BAD >= CHECKS)) || { echo "FAILED: only $((GOOD + BAD)) of $CHECKS checks were made" | tee -a "$OUT/lines.txt"; BAD=$((BAD + 1)); }
# Without titan-items and the others, the plugin says once which partner is not there.
errors=$(cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' | grep -aE 'titan-(api|chat|consumables)' | grep -av 'its bridge plugin is not loaded' || true)
[[ -z $errors ]] || { echo "FAILED: errors of our plugins" | tee -a "$OUT/lines.txt"; cut -c1-220 <<<"$errors" | head -n 30; BAD=$((BAD + 1)); }
# Any other error is named and does not fail the test: Slender Fortress runs here on a map that is not its own.
OTHER=$(cat $SM/logs/errors_*.log 2>/dev/null | grep -ac 'Exception reported' || true)
keep
{
	echo "**Consumables in Slender Fortress** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $GOOD good, $BAD wrong. Exceptions in the error log: $OTHER"
	echo
	echo '```'; cat "$OUT/lines.txt"; echo '```'
} >>"$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
