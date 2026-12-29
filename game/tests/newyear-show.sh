#!/bin/bash
# The New Year fireworks shows and their contract (titantf/titan#1684) before the day itself, with the real titan-seasonal,
# titan-law, titan-challenges and titan-api on a real TF2 server. .github/workflows/newyear-show.yml runs it as root on a
# throwaway GitHub-hosted runner, never on a live server.
#
#   newyear-show.sh <out dir>
#
# The server's clock (sm_time_adjustment) and that of the stand-in for the website (newyear-show-api.py) stand on the next
# 31 December, so the first two of the 27 midnights come by themselves:
#   UTC+14  on an MvM map: a player on RED, one in spectator and one without the contract. The notice, the countdown, the
#           fireworks, and one point for each of the two who have the contract. The countdown's line on the screen makes
#           way for a new wave's or a level-up's text at the same place (#3254).
#   UTC+13  the map changes from MvM to a map with the name of a Slender one while the countdown runs. There nobody sees
#           the fireworks that are close to somebody else, as they would show who hides where (#2859). Who comes back and who comes in within
#           four minutes gets the point, who comes later does not, and who has it already gets no other.
# Everyone holds as many contracts as the game takes, and the show's stands late in the list.
#
# Copies of the plugins are built for this test. They log who gets what is close to a player, and in them a bot called "Person <n>" is a player with a made-up SteamID.
# Not tested here: how the show looks, and what the website does with the points (its own tests do that).
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/newyear-console LOG=/var/log/srcds.log MAP=mvm_decoy NEXT=slender_viaduct API=/tmp/newyear-api PORT=18984
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() {
	smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true; cp $API/{requests,counted}.log "$OUT/" 2>/dev/null || true
	cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"
}
die() { echo "FAILED: $*"; smlog | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting
as_player() { # file, text, what stands there in the test
	grep -qF "$2" "$1" || die "$(basename "$1") has no \"$2\" any more"
	python3 -c 'import sys; f, a, b = sys.argv[1:]; t = open(f, encoding="utf-8").read(); open(f, "w", encoding="utf-8").write(t.replace(a, b))' "$1" "$2" "$3"
}
is_person() { # the file that gets Test_IsPerson: MvM's own bots are no players
	cat >>"$1" <<'SP'

bool Test_IsPerson(int client)
{
	char name[16];
	return GetClientName(client, name, sizeof(name)) && strncmp(name, "Person ", 7) == 0;
}
SP
}
for plugin in titan-seasonal titan-challenges; do
	as_player "$SCRIPTING/$plugin/globals.sp" 'IsClientInGame(client) && !IsFakeClient(client);' 'IsClientInGame(client) && Test_IsPerson(client);'
	is_person "$SCRIPTING/$plugin/globals.sp"
done
as_player "$SCRIPTING/titan-seasonal/newyear_volley.sp" 'bool human = !IsFakeClient(client);' 'bool human = Test_IsPerson(client);' # they watch
NEAR=$SCRIPTING/titan-seasonal/newyear_near.sp
as_player "$NEAR" 'count = NYFx_Give(pos, kind, clients, count, true, true);' 'LogMessage("NYS a ball for %d", count); count = NYFx_Give(pos, kind, clients, count, true, true);'
as_player "$NEAR" 'NYFx_Burst(pos, NY_KIND_MID, VOLLEY_SEE_BURST, 0, true);' 'LogMessage("NYS a fountain"); NYFx_Burst(pos, NY_KIND_MID, VOLLEY_SEE_BURST, 0, true);'
as_player "$SCRIPTING/titan-seasonal/newyear_fx.sp" 'int roll = GetRandomInt(0, 1000);' 'int roll = GetRandomInt(0, 1000); if (kind == NY_KIND_SPARK) LogMessage("NYS sparks for %d", count);'
as_player "$SCRIPTING/titan-api.sp" '!IsFakeClient(client) && IsClientAuthorized(client)' 'IsHumanClient(client) && IsClientAuthorized(client)'
as_player "$SCRIPTING/titan-api/util.sp" '&& !IsFakeClient(client) && !IsClientSourceTV(client)' '&& (!IsFakeClient(client) || Test_IsPerson(client)) && !IsClientSourceTV(client)'
as_player "$SCRIPTING/titan-api/sessions.sp" 'GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true)' 'Test_SteamId(client, steamid, sizeof(steamid))'
is_person "$SCRIPTING/titan-api/util.sp"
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
plugins titan-api.sp titan-seasonal.sp titan-challenges.sp
plugins --define TITAN_BOTTEST titan-law.sp
(cd /tmp && $SPCOMP "$ROOT/game/tests/newyear-show-test.sp" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" -o/tmp/plugins/newyear-show-test.smx) \
	|| die "newyear-show-test.sp does not compile"

say "the stand-in for the website"
mkdir -p $API; : >$API/requests.log; : >$API/counted.log
OFFSET=0
echo 0 >$API/offset; echo 3 >$API/without
python3 "$ROOT/game/tests/newyear-show-api.py" $PORT $API >$API/out.log 2>&1 &
trap "kill $! 2>/dev/null || true" EXIT
for _ in {1..20}; do curl -fsS --max-time 5 http://127.0.0.1:$PORT/players/76561198000000001/snapshot >/tmp/one.json 2>/dev/null && break; sleep 0.5; done
python3 -c 'import json; f = json.load(open("/tmp/one.json"))["flat"]["challenges"]; assert f["challenges.items.length"] == "96" and f["challenges.items.80.module"] == "newyear_show"' \
	|| { cat $API/out.log; die "the stand-in does not list the show contract"; }

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
cp $TF/maps/koth_viaduct.bsp $TF/maps/$NEXT.bsp; chown tf2:tf2 $TF/maps/$NEXT.bsp
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/newyear-show-test.smx $SM/plugins/ # the others once the clock is set
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
mkdir -p $SM/logs $SM/data $SM/configs/titan
printf '"TitanAPI"\n{\n\t"base_url" "http://127.0.0.1:%s"\n\t"token" "gs_only_for_this_test_server"\n\t"allow_insecure" "1"\n}\n' $PORT >$SM/configs/titan/api.cfg
chown -R tf2:tf2 $TF/addons $TF/cfg # SourceMod writes a config per plugin
sed -i '/^[[:space:]]*sm_time_adjustment/d' $TF/cfg/sourcemod/sourcemod.cfg # it runs on every map and would set the clock back

say "the server"
printf 'hostname "new year"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\nmp_autoteambalance 0\ntf_bot_quota 0\nsv_cheats 0\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
MARK=0
mark() { MARK=$(smlog | wc -l); }
new() { smlog | tail -n +$((MARK + 1)); } # the plugin log since mark
wait_new() { # seconds, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		new | grep -aE "$2" >/dev/null && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
BAD=0
ok() { echo "ok: $1" | tee -a "$OUT/checks.txt"; }
fail() { echo "FAIL: $1" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); }
check() { if wait_new "${3:-15}" "$2"; then ok "$1"; else fail "$1"; new | grep -aE 'NYS |New Year' | tail -n 12 || true; fi; } # what, regex since mark, seconds
console() { # command: what the server answers
	local from; from=$(wc -l <$LOG)
	send "$1"; sleep 2
	tail -n +$((from + 1)) $LOG | tr -d '\r'
}
now() { echo $(($(date +%s) + OFFSET)); } # on the server's clock
until_at() { while (($(now) < $1)); do sleep 1; done; }
clock_to() { # unix time: the game and the stand-in go there together, between two answers
	touch $API/hold; sleep 1
	OFFSET=$(($1 - $(date +%s)))
	echo $OFFSET >$API/offset.new; mv $API/offset.new $API/offset
	send "sm_time_adjustment $OFFSET"; sleep 1
	rm $API/hold
}
person() { # number, red or spec: in, and the contracts are here
	local was; was=$(snapshots "$1")
	send "nys_join $1 $2"
	wait_new 20 "NYS Person $1 is in" || die "Person $1 did not come in"
	for _ in {1..20}; do (($(snapshots "$1") > was)) && return 0; sleep 1; done
	die "titan-api did not ask for the contracts of Person $1"
}
snapshots() { grep -c "^GET /players/7656119800000000$1/snapshot 200" $API/requests.log || true; }
counted() { # people: who got a point since the midnight $1, one each, all within the API's quarter of an hour
	awk -v at="$1" '$3 >= at && $3 < at + 900 { printf "%s+%s ", $1, $2 }' $API/counted.log | tr ' ' '\n' | sort | xargs
}
gets() { # what, midnight, "1+1 2+1"
	local end=$((SECONDS + 60))
	while [[ $(counted "$2") != "$3" ]] && ((SECONDS < end)); do sleep 1; done
	[[ $(counted "$2") == "$3" ]] && ok "$1" || fail "$1: \"$(counted "$2")\" and not \"$3\""
}
# The first midnight, UTC+14: 31 December 10:00 UTC. The next one that is more than an hour away.
read -r YEAR FIRST < <(python3 -c '
import datetime as d
now = d.datetime.now(d.timezone.utc)
at = next(a for a in (d.datetime(y, 12, 31, 10, tzinfo=d.timezone.utc) for y in (now.year, now.year + 1)) if a - now > d.timedelta(hours=1))
print(at.year + 1, int(at.timestamp()))')
SECOND=$((FIRST + 3600))

cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start
wait_new 300 "NYS loaded $MAP" || die "the test plugin did not load"
sleep 10
clock_to $((FIRST - 600))
mark
install -o tf2 -g tf2 -m 644 /tmp/plugins/titan-{api,law,seasonal,challenges}.smx $SM/plugins/
send "sm plugins refresh"
check "titan-seasonal waits for the 27 midnights into $YEAR" "New Year: watching 27 midnights into $YEAR, from" 30
sleep 5
console "sm plugins list" | tee "$OUT/plugins.txt"
(($(grep -c 'Titan \(API\|Law\|Seasonal\|Challenges\)' "$OUT/plugins.txt" || true) == 4)) || echo "(see the list: four plugins of ours belong in it)"
grep -iE '<(error|failed)' "$OUT/plugins.txt" && die "a plugin does not run"

say "the midnight of UTC+14, on $MAP"
person 1 red; person 2 spec; person 3 red
sleep 5; mark
clock_to $((FIRST - 303))
check "five minutes ahead three players are told, two of them of their contract" 'New Year: notice UTC\+14, 5 min ahead, told 3 players, 2 with the contract' 30
clock_to $((FIRST - 70))
check "a minute ahead it says so" "New Year: heads-up UTC\+14 .*: midnight into $YEAR in [0-9]+ s" 30
send nys_news
check "its line on the screen makes way for other news, only for who has it, and comes back" \
	'NYS news: 0 lines of the countdown for who had the news, [1-9][0-9]* for Person 2, [1-9][0-9]* after it' 20
check "the countdown ends" 'New Year: countdown UTC\+14: 1$' 80
steps=$(new | grep -aoE 'countdown UTC\+14: [0-9]+$' | grep -oE '[0-9]+$' | xargs)
[[ $steps == "10 9 8 7 6 5 4 3 2 1" ]] && ok "it counts from ten to one" || fail "it counts $steps"
check "the fireworks start on time" "New Year: fireworks UTC\+14 .*: happy $YEAR, [0-9]+ s\$" 10
gets "a player and a spectator get one point each, who has no contract gets none" $FIRST "1+1 2+1"
check "the show ends" 'New Year: done UTC\+14' 120
send nys_flares
check "and leaves no flare in the sky" 'NYS flares: 0$' 10
clock_to $((FIRST + 605))
check "the players had fireworks to see" 'New Year show: done UTC\+14 .*; [1-9][0-9]* effects launched' 30
check "here who is near sees them too" 'NYS (sparks|a ball) for [2-9]'
check "titan-law sums it up" "titan-law: New Year show $FIRST: 3 players here, sent for 2 with the contract" 30

say "the midnight of UTC+13, with a map change"
person 4 red
sleep 5; mark
clock_to $((SECOND - 100))
check "the next notice: who has the point already hears nothing of the contract" 'New Year: notice UTC\+13, 2 min ahead, told 4 players, 1 with the contract' 30
until_at $((SECOND - 20))
send "changelevel $NEXT"
wait_new 120 "NYS loaded $NEXT" || die "$NEXT did not load"
check "the fireworks go on after the map change" "New Year: fireworks UTC\+13 .*: happy $YEAR" 60
until_at $((SECOND + 45))
person 1 red; person 2 spec; person 3 red; person 4 red
until_at $((SECOND + 200))
person 5 red
until_at $((SECOND + 250))
person 6 red
until_at $((SECOND + 290))
gets "who came back and who came in within four minutes get the point, nobody else does" $SECOND "4+1 5+1"
clock_to $((SECOND + 605))
check "on a Slender map players have fireworks of their own" 'NYS (sparks|a ball) for 1$'
# Only what came after the map change: before it, people on the other map still saw one another's.
shared=$(new | sed -n "/NYS loaded $NEXT/,\$p" | grep -acE 'NYS ((sparks|a ball) for [2-9]|a fountain)' || true)
if ((shared)); then
	fail "on a Slender map somebody saw the fireworks of another player: $shared"
else
	ok "and nobody sees those of another player"
fi
check "titan-law sums it up" "titan-law: New Year show $SECOND: 5 players here, sent for 2 with the contract" 30
sleep 5
total=$(wc -l <$API/counted.log)
((total == 4)) && ok "four points in all, none twice" || { fail "$total points in all, not 4"; cat $API/counted.log; }

errors=$(cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' | grep -aE 'titan-(api|law|seasonal|challenges)' || true)
[[ -z $errors ]] && ok "no error of the four plugins" || { fail "errors of the four plugins"; cut -c1-220 <<<"$errors" | head -n 30; }
smlog | grep -aE 'NYS |New Year|titan-law' | grep -avE 'NYS (sparks|a ball|a fountain)' | sed 's/^L \([^ ]*\) - \([0-9:]*\): */\1 \2 /' | tee "$OUT/lines.txt" || true
keep
{
	echo "**New Year shows and their contract** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $( ((BAD)) && echo "$BAD wrong" || echo passed)"
	echo
	sed 's/^/- /' "$OUT/checks.txt"
	echo
	echo '```'; cat "$OUT/lines.txt"; echo '```'
} >>"$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
