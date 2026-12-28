#!/bin/bash
# Paid rate of fire on a real TF2 server (titantf/titan#1754): a made-up account with test gems buys it in `!farmshop`,
# the weapons fire faster, the time runs down, it stays after a rejoin and a map change, a purchase sent twice is paid
# once, and it ends with the time. A bot stands in for our own target (#1950): its place, its kills, !farmspot. .github/workflows/farm-perks.yml runs it as root on a throwaway GitHub-hosted runner,
# never on a live server.
#
#   farm-perks.sh <out dir> <port of scripts/game/farm-site.ts> <its log>
#
# The website is the real one of this checkout with an empty test database. The plugins are copies in which one bot is a
# player and the shop's menus go to the log (farm-perks/*.inc); farm-perks-test.sp holds the attack button and measures.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1 SITE=http://127.0.0.1:$2 SITELOG=$3 STEAMID=76561198000004321
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/farm-console LOG=/var/log/srcds.log MAP=koth_harvest_final MAP2=koth_harvest_final # the Idle server too goes to the map it is on
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() { smlog >"$OUT/sourcemod.log"; cp "$SITELOG" "$OUT/site.log" || true; cp "$ROOT/build/game/live/api.log" "$OUT/" 2>/dev/null || true; cp $LOG "$OUT/console.log" 2>/dev/null || true; cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"; }
die() { echo "FAILED: $*"; smlog | tail -n 40; tail -n 25 "$LOG" 2>/dev/null || true; tail -n 20 "$SITELOG" || true; cat $SM/logs/errors_*.log 2>/dev/null | cut -c1-200 | tail -n 20 || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"
TOKEN=$(curl -fsS "$SITE/test/token") || die "farm-site.ts does not answer"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
S=/tmp/sm/addons/sourcemod/scripting SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting PLUGINS=$ROOT/game/server/plugins PARTS=$ROOT/game/tests/farm-perks
cp "$PARTS/player.inc" "$SCRIPTING/include/test-player.inc"
swap() { # file, how many lines, sed script: the test's copies must still fit the plugins
	local old; old=$(mktemp); cp "$1" "$old"; sed -i "$3" "$1"
	(($(diff "$old" "$1" | grep -c '^>') == $2)) || die "$(basename "$1") changed: '$3' fits no more"
}
for f in "$SCRIPTING/titan-api.sp" "$PLUGINS/achievement_strange.sp"; do swap "$f" 1 '/^#include <sourcemod>/a #include <test-player>'; done
swap "$SCRIPTING/titan-api/sessions.sp" 3 's/GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true)/Test_AuthId(client, steamid, sizeof(steamid))/; s/GetClientIP(client, ip, sizeof(ip), true)/strcopy(ip, sizeof(ip), "203.0.113.7")/'
swap "$PLUGINS/achievement_strange/farm_menu.sp" 6 's/new Menu(/Test_Menu(/; s/menu\.Display(client, MENU_TIME_FOREVER)/Test_Show(menu, client)/'
swap "$PLUGINS/achievement_strange/farm_spot.sp" 7 's/Titan_PrintToChat(client, /Test_Chat(client, /'
swap "$PLUGINS/achievement_strange/farm_shop.sp" 1 '/RegConsoleCmd("sm_farmshop"/a Test_Commands();'
cat "$PARTS/menu.inc" >>"$PLUGINS/achievement_strange/farm_menu.sp"
SPCOMP=$S/spcomp64 SM_INCLUDE=$S/include bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins titan-api.sp >/tmp/compile.log 2>&1 \
	|| { tail -n 40 /tmp/compile.log; die "titan-api does not compile"; }
for p in server/plugins/{achievement_strange,tf2attributes} tests/farm-perks-test; do
	(cd /tmp && $S/spcomp64 "$ROOT/game/$p.sp" -i"$S/include" -i"$SCRIPTING/include" -i"$PLUGINS/include" -O2 -v0 -o"/tmp/plugins/$(basename $p).smx") || die "$p does not compile"
done

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
mkdir -p $SM/logs $SM/data $SM/configs/titan
cp /tmp/plugins/{titan-api,achievement_strange,tf2attributes,farm-perks-test}.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
cp "$ROOT/game/tf/addons/sourcemod/configs/strange_config.txt" $SM/configs/
printf '"TitanAPI"\n{\n\t"base_url" "%s/api/game/v1"\n\t"token" "%s"\n\t"allow_insecure" "1"\n}\n' "$SITE" "$TOKEN" >$SM/configs/titan/api.cfg
chown -R tf2:tf2 $TF/addons

say "the server"
printf 'hostname "farm perks"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\nmp_autoteambalance 0\nmp_teams_unbalance_limit 0\ntf_bot_quota 0\ntf_bot_keep_class_after_death 1\ntf_bot_reevaluate_class_in_spawnroom 0\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
MARK=0 SITEMARK=0
mark() { MARK=$(smlog | wc -l) SITEMARK=$(wc -l <"$SITELOG"); }
new() { smlog | tail -n +$((MARK + 1)); }             # the plugin log since mark
new_site() { tail -n +$((SITEMARK + 1)) "$SITELOG"; } # and the website's
wait_for() { # seconds, new or new_site, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		$2 | grep -E "$3" >/dev/null && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
BAD=0
ok() { echo "ok: $1" | tee -a "$OUT/checks.txt"; }
fail() { echo "FAIL: $1" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); }
judge() { if (($2)); then ok "$1"; else fail "$1"; fi; }                              # what, sum
check() { if wait_for "${4:-20}" "${3:-new}" "$2"; then ok "$1"; else fail "$1"; fi; } # what, regex, log, seconds
site() { curl -fsS -X POST "$SITE/test/farm?steamId=$STEAMID$1"; }                    # gems, payments and time in the database
field() { jq -r ".$1 // 0" <<<"$DB"; }

state() { # LOADED MASK RATE WORKS LEFT GEMS as the plugin has them
	local line
	mark; send farm_state; wait_for 10 new 'FP state' || die "no answer to farm_state"
	line=$(new | grep 'FP state' | tail -n 1); LOADED=0 MASK=0 RATE=0 WORKS=0 LEFT=0 GEMS=0
	[[ $line =~ loaded\ ([0-9]+)\ mask\ ([0-9]+)\ rate\ ([0-9]+)\ works\ ([0-9]+)\ left\ ([0-9]+)\ gems\ ([0-9]+) ]] || return 0
	LOADED=${BASH_REMATCH[1]} MASK=${BASH_REMATCH[2]} RATE=${BASH_REMATCH[3]} WORKS=${BASH_REMATCH[4]} LEFT=${BASH_REMATCH[5]} GEMS=${BASH_REMATCH[6]}
}
join() { # rounds started before: the player comes in, and their account loads
	send 'tf_bot_add 1 scout red noquota "Farm Player"'
	for _ in {1..40}; do sleep 2; state; ((LOADED == 1)) && return 0; done
	die "the account did not load"
}
rounds() { grep -c 'triggered "Round_Start"' $LOG || true; }
playing() { # rounds started before: a round start gives everyone a new life, so it must be over
	for _ in {1..90}; do (($(rounds) > $1)) && break; sleep 1; done
	(($(rounds) > $1)) || die "no round started"
	sleep 5
}
declare -A APART
shots() { # name, class, slot, seconds, label
	send "fp_class $2"; sleep 1; mark; send "fp_shoot $3 $4 $1-$5"
	wait_for 25 new "FP shots $1-$5:" || die "$1 did not shoot"
	APART[$1-$5]=$(new | sed -nE "s/.*FP shots $1-$5: .* ([0-9.]+) s apart.*/\1/p" | tail -n 1)
}
WEAPONS="scattergun:1:0:4 bat:1:2:4 rocket-launcher:3:0:5 grenade-launcher:4:0:4 minigun:6:0:3 sniper-rifle:2:0:7"
measure() { local w n c s t; for w in $WEAPONS; do IFS=: read -r n c s t <<<"$w"; shots "$n" "$c" "$s" "$t" "$1"; done; }
faster() { # name, label, times: the game fires on whole ticks of 0.015 s
	local base=${APART[$1-none]} now=${APART[$1-$2]}
	judge "$1 at $3x: a shot each $now s, without the perk each $base s" \
		"$(awk -v b="$base" -v n="$now" -v r="$3" 'BEGIN { w = b / r < 0.015 ? 0.015 : b / r; print (b > 0 && n > 0 && n >= w - 0.016 && n <= w + 0.017) }')"
}
reload() { # name, class, slot, label
	send "fp_class $2"; sleep 1; mark; send "fp_reload $3 $1-$4"
	wait_for 25 new "FP reload $1-$4:" || die "$1 did not reload"
	APART[reload-$1-$4]=$(new | sed -nE "s/.*FP reload $1-$4: .* in ([0-9.]+) s.*/\1/p" | tail -n 1)
}
pick() { mark; send "farm_pick $1"; wait_for 10 new "FP menu .*$2" || die "no page after $1"; } # item, text of the next page
shop() { mark; send 'fp_say sm_farmshop'; wait_for 10 new 'FP menu .*Farm Shop / ' || die "!farmshop did not open"; }
buy() { shop; pick 1 '\[buy10\] 10 minutes: 1,000 gems'; pick buy10 'Buy 10 minutes for 1,000 gems'; mark; send 'farm_pick 10'; }
near() { (($1 >= $2 - $3 && $1 <= $2 + $3)) && echo 1 || echo 0; } # number, wanted, how far off it may be

cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start
wait_for 300 new "FP loaded $MAP" || die "the test plugin did not load"
check "the plugin starts the farm perks" 'Farm perks: on, 6 perks, 100 gems a minute'
join; playing 0
site "&gems=5000" | tee "$OUT/start.json"; echo

say "without the perk"
measure none; reload scattergun 1 0 none
state; judge "nothing works before a purchase" "$((WORKS == 0 && LEFT == 0))"

say "bought in !farmshop"
buy
check "the purchase is in the server log" 'Farm perks: 10 minutes of fire_rate bought for 1,000 gems'
check "the perk works at once" 'Farm perks: first use \(perks 1, rate 5x, bought or earned time\)'
DB=$(site ""); echo "$DB"
judge "1,000 of 5,000 gems are gone, one payment" "$(($(field gems) == 4000 && $(field payments) == 1))"
measure 5x; for w in $WEAPONS; do faster "${w%%:*}" 5x 5; done
reload scattergun 1 0 5x
judge "scattergun reloads in ${APART[reload-scattergun-5x]} s, without the perk in ${APART[reload-scattergun-none]} s" \
	"$(awk -v b="${APART[reload-scattergun-none]}" -v n="${APART[reload-scattergun-5x]}" 'BEGIN { print (n > 0 && n < b / 3) }')"

say "the other speeds"
shop; pick 1 'Speed: 5x'; pick rate 'Speed: 7x'; pick rate 'Speed: 10x'
measure 10x; for w in $WEAPONS; do faster "${w%%:*}" 10x 10; done
shop; pick 1 'Speed: 10x'; pick rate 'Speed: 2x'
measure 2x; for w in $WEAPONS; do faster "${w%%:*}" 2x 2; done
shop; pick 1 'Speed: 2x'; pick rate 'Speed: 3x'

say "the time runs down"
state; A=$LEFT AT=$(date +%s); sleep 30; state; D=$(($(date +%s) - AT))
judge "$D seconds later the game has $((A - LEFT)) seconds less" "$(near $((A - LEFT)) $D 3)"
sleep 1; state; B=$LEFT; DB=$(site "")
judge "the website has $(field seconds) seconds left, the game $B" "$(near "$(field seconds)" "$B" 25)"

say "the same purchase sent twice"
curl -fsS -X POST "$SITE/test/lose" >/dev/null
state; A=$LEFT
buy; SAVED=$SITEMARK
check "the answer to the second purchase is lost" 'that answer is lost' new_site
SITEMARK=$SAVED; check "the server sends it again, and the website knows it" 'purchase 2, sent 2x: duplicate' new_site 90
sleep 8; state; B=$LEFT; DB=$(site ""); echo "$DB"
judge "it is paid once: $(field gems) gems left, $(field payments) payments in all" "$(($(field gems) == 3000 && $(field payments) == 2))"
judge "it gives 10 minutes once: $A seconds before, $B after" "$((B > A + 480 && B <= A + 600))"

say "our own target" # titantf/titan#1950
# it comes in now: the practice shots above would kill it
mark; send 'tf_bot_add 1 scout blue noquota "Farm Target"'
check "it stands on the target spot of the other team" 'Farm target: .*Farm Target stands on the target spot \(BLU\)' new 60
for i in 1 2 3; do shots bat 1 2 4 "target-$i"; faster bat "target-$i" 3; done # each time from another spawn place
shop; check "!farmshop says that strange weapons count it" 'Target now: our own account / Strange weapons count it / Target kills: 0 \(0 this visit\)'
mark; send fp_kill
check "a kill of it is counted" 'Farm target: a player killed .*Farm Target, counted \(1 this visit, 1 in total\)'
check "it comes back to its spot" 'Farm target: .*Farm Target came back to the target spot' new 40
for _ in {1..30}; do DB=$(site ""); (($(field kills) > 0)) && break; sleep 3; done
judge "the website has $(field kills) kill of it, $(field gems) gems as before" "$(($(field kills) == 1 && $(field gems) == 3000))"

say "leaves and joins again"
state; A=$LEFT; send fp_leave; sleep 8; join; send "fp_class 1"; sleep 3; state
judge "the time is still there: $A seconds before, $LEFT after" "$(near "$LEFT" "$A" 12)"
judge "the speed they picked is still there: ${RATE}x" "$((RATE == 3 && MASK == 1))"
shots scattergun 1 0 4 rejoin; faster scattergun rejoin 3
shop; check "the kill of our target is still there" 'Target kills: 1 \(0 this visit\)'

say "the map changes"
state; A=$LEFT N=$(rounds); mark; send "changelevel $MAP2"
wait_for 120 new "FP loaded $MAP2" || die "$MAP2 does not start"
sleep 5; send 'tf_bot_add 1 scout blue noquota "Farm Target"'; join; playing "$N"; state
judge "the time is still there: $A seconds before, $LEFT after" "$((LEFT <= A + 3 && LEFT > A - 130))"
shots scattergun 1 0 4 new-map; faster scattergun new-map 3
shop; check "the kill of our target is still there on the new map" 'Target kills: 1 \(0 this visit\)'

say "the time is over"
send fp_leave; sleep 20; DB=$(site "&seconds=20"); join; state
judge "20 seconds left at the start: $LEFT" "$((LEFT > 0 && LEFT <= 20))"
send "fp_class 1"; sleep 26; state
judge "nothing works any more at $LEFT seconds" "$((LEFT == 0 && WORKS == 0))"
shots scattergun 1 0 4 over; faster scattergun over 1
sleep 18; DB=$(site ""); judge "the website has $(field seconds) seconds left" "$(($(field seconds) == 0))"

say "!farmspot"
shop; pick 6 '\[buy10\] 10 minutes: 1,000 gems'; pick buy10 'Buy 10 minutes for 1,000 gems'; mark; send 'farm_pick 10'
check "Teleport is bought" 'Farm perks: 10 minutes of teleport bought for 1,000 gems'
sleep 2; mark; send 'fp_say sm_farmspot'
check "!farmspot goes to our target when nobody is AFK" 'Farm target: !farmspot took a player to .*Farm Target'
new | grep 'FP chat' || true; send fp_look

say "what another plugin gave" # titantf/titan#3249
state; judge "only Teleport works (perks $WORKS)" "$((WORKS == 32))"
mark; send 'fp_attr give'; check "the player has the attacks and speed of a boss" 'FP attr: fire 0\.50 reload 0\.50 speed 1\.50'
sleep 4; mark; send fp_attr; check "4 seconds later the perks left them alone" 'FP attr: fire 0\.50 reload 0\.50 speed 1\.50'

say "no target"
send fp_away; send 'tf_bot_add 1 scout blue noquota "Plain Bot"'; sleep 5
shop; check "without it, a bot is no target" 'No target right now / Strange weapons ignore bots'

if cat $SM/logs/errors_*.log 2>/dev/null | grep -E 'Exception reported|Blaming' | cut -c1-200; then fail "a plugin made errors"; fi
smlog | grep -E 'Farm (perks|target): |FP (shots|reload|menu|chat|look|held)' | sed 's/^L [^ ]* - \([0-9:]*\): */\1 /' >"$OUT/lines.txt" || true
grep '^purchase\|lost' "$SITELOG" >>"$OUT/lines.txt" || true
cat "$OUT/lines.txt"; keep
{
	echo "**Farm perks: paid rate of fire** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $( ((BAD)) && echo "$BAD wrong" || echo passed)"
	echo
	sed 's/^/- /' "$OUT/checks.txt"
	echo
	echo '```'; cat "$OUT/lines.txt"; echo '```'
} >>"$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
