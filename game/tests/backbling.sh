#!/bin/bash
# Backblings (titantf/titan#332), with the real titan-effects on a real TF2 server: all nine on all nine classes.
# .github/workflows/backbling.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   backbling.sh <out dir>
#
# The copy of titan-effects differs in one thing: a bot is a player there. backbling-test.sp stands in for titan-api and
# gives the loadouts, then reads what is on the back of each bot and what the engine sends to whom.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/backbling-console LOG=/var/log/srcds.log MAP=koth_harvest_final NEXT=koth_viaduct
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
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
cp "$ROOT/game/tests/spy-disguise/bots.inc" "$SCRIPTING/include/test-bots.inc"
sed -i '0,/^#include <sourcemod>$/s//&\n#include <test-bots>/' "$SCRIPTING/titan-effects.sp"
grep -q '^#include <test-bots>' "$SCRIPTING/titan-effects.sp" || die "titan-effects.sp includes sourcemod in another way"
SPCOMP=$SPCOMP SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins titan-effects.sp >/tmp/compile.log 2>&1 \
	|| { grep -E 'error|warning' /tmp/compile.log | sort -u | head -n 20; die "titan-effects does not compile"; }
(cd /tmp && $SPCOMP "$ROOT/game/tests/backbling-test.sp" -i/tmp/sm/addons/sourcemod/scripting/include -o/tmp/plugins/titan-api.smx) || die "the test plugin does not compile"

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/titan-{api,effects}.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
printf '"Games"\n{\n\t"tf"\n\t{\n\t\t"Signatures"\n\t\t{\n\t\t\t"CreateInterface"\n\t\t\t{\n\t\t\t\t"library"\t"server"\n\t\t\t\t"linux"\t"@CreateInterface"\n\t\t\t}\n\t\t}\n\t}\n}\n' >$SM/gamedata/backbling-test.txt
mkdir -p $SM/logs $SM/data
chown -R tf2:tf2 $TF/addons

say "the server"
printf 'hostname "backblings"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\nmp_autoteambalance 0\nmp_teams_unbalance_limit 0\ntf_bot_quota 0\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
count() { { smlog; grep 'Round_Start' $LOG || true; } | grep -cE "$1" || true; } # lines in the plugin log or the console
wait_for() { # seconds, how many, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		(($(count "$3") >= $2)) && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
check() { if [[ $2 == "$3" ]]; then echo "ok: $1: $2"; else echo "FAIL: $1: $2, not $3"; fi | tee -a "$OUT/lines.txt"; } # what, is, must be
bots() {
	sleep 10
	local in rounds
	in=$(count 'BB bots in') rounds=$(count 'triggered "Round_Start"')
	send "bb_bots"
	wait_for 30 $((in + 1)) 'BB bots in' || die "the bots did not come in"
	# A round start gives everyone a new life, so the first one must be over: 30 seconds after the bots came in.
	wait_for 90 $((rounds + 1)) 'triggered "Round_Start"' || die "no round started"
	sleep 5; send "bb_join"; sleep 2
}
see() { send "bb_watch"; sleep 1; send "bb_expect $1 $2 \"$3\""; sleep 0.3; } # who, what is sent, what it is called

cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start
wait_for 300 1 'BB loaded' || die "the test plugin did not load"
bots
send 'sm plugins list'

say "nine backblings on nine classes"
for round in {0..8}; do
	send "bb_round $round"; sleep 1.5; send "bb_watch"; sleep 1; send "bb_judge \"round $((round + 1))\""; sleep 0.3
done
pairs() { smlog | grep -oE "$1" | sort -u | wc -l; }
smlog | sed -nE 's/.*wears "([a-z_]+)" as class ([1-9]): entity [0-9]+ \(models[^)]+\) on attachment ([1-9][0-9]*) of \3 \("flag"\)$/\1 \2/p' | sort -u >"$OUT/pairs.txt"
check "backblings and classes in the log, each with its entity and attachment" "$(wc -l <"$OUT/pairs.txt")" 81
check "wearers whose model the log says was sent to another player" "$(pairs 'the one of Test [A-Za-z]+<[0-9]+><[^>]*><[^>]*> is sent to')" 9
sleep 1
check "chat lines that say when it shows, after equipping" "$(smlog | grep -cE 'BB info chat to Test .*Backbling: [a-z_]+ is on your back, and others see it\. You see it when you taunt or type !tp\.')" 81

say "who sees it"
see soldier others "in first person"
send "bb_do soldier tp"; sleep 0.5; see soldier own "in third person (!tp)"
send "bb_do soldier fp"; sleep 0.5; see soldier others "back in first person"
send "bb_do soldier taunt"; sleep 0.5; see soldier own "in a taunt"
sleep 6; see soldier others "after the taunt"
send "bb_low friend 1"; sleep 0.5; see soldier low "a friend in Low Performance Mode"
send "bb_low friend 0"; sleep 0.5; see soldier others "that mode is off again"
send "bb_old friend 1"; send "bb_old soldier 1"; sleep 0.5; see soldier others "the wearer and a friend with outdated content" # #7005
send "bb_do soldier tp"; sleep 0.5; see soldier own "a wearer with outdated content in third person"
send "bb_do soldier fp"; send "bb_old friend 0"; send "bb_old soldier 0"; sleep 0.5

say "when it goes and comes back"
send "bb_do spy cloak"; sleep 0.5; see spy none "cloaked"
send "bb_do spy uncloak"; sleep 1.5; see spy others "after the cloak"
send "bb_do spy disguise"; sleep 3; see spy none "disguised"
send "bb_do spy undisguise"; sleep 1.5; see spy others "after the disguise"
send "bb_do medic die"; sleep 0.3; see medic none "dead"
send "bb_do medic spawn"; sleep 1.5; see medic others "after the respawn"
send "bb_slot pyro"; sleep 1; see pyro none "the slot is empty"
send "bb_slot pyro gargoyle"; sleep 1; see pyro others "equipped again"
send "bb_slot pyro not_a_backbling"; sleep 1; see pyro none "an item that is not one"
send "bb_low scout 1"; send "bb_slot scout lantern"; sleep 1.5
check "chat line in Low Performance Mode" "$(smlog | grep -cE 'BB info chat to Test Scout.*Backbling: lantern is on your back, and others see it\. Low Performance Mode hides this')" 1
send "bb_old engineer 1"; send "bb_slot engineer"; sleep 1
lines() { smlog | grep -cE 'BB info chat to Test Engineer.*Backbling: lantern is on your back, and others see it\. You see it when' || true; }
BEFORE=$(lines); send "bb_slot engineer lantern"; sleep 1.5
check "chat lines with outdated content that say when it shows" "$(($(lines) - BEFORE))" 1

say "the next map"
send "changelevel $NEXT"
wait_for 120 1 "BB map $NEXT" || die "the map did not change"
bots
send "bb_round 7"; sleep 1.5; send "bb_watch"; sleep 1; send 'bb_judge "next map"'; sleep 1

if cat $SM/logs/errors_*.log 2>/dev/null | grep -E 'Exception reported|Blaming|Unable to load|Native ' | cut -c1-200; then echo "FAIL: a plugin made errors" | tee -a "$OUT/lines.txt"; fi
{ smlog | sed -nE 's/^L [^"]*\] BB (ok|FAIL) /\1: /p'; cat "$OUT/lines.txt"; } >"$OUT/checks.txt"
smlog | grep -oE 'Backbling: .*|BB info .*' >"$OUT/backbling-lines.txt" || true
cat "$OUT/checks.txt"
BAD=$(grep -c '^FAIL' "$OUT/checks.txt" || true) GOOD=$(grep -c '^ok' "$OUT/checks.txt" || true)
keep
{
	echo "**Backblings** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $GOOD right, $BAD wrong"
	echo
	sed 's/^/- /' "$OUT/checks.txt"
	echo
	echo 'The first lines of the log:'
	echo '```'; head -n 60 "$OUT/backbling-lines.txt"; echo '```'
} >>"$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0 && GOOD > 105)) || { echo "FAILED: $BAD checks, $GOOD right"; exit 1; }
say "PASSED"
