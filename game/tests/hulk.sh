#!/bin/bash
# Shows on a real TF2 server that a Mega Hulk lasts until he dies, attacks faster and harder, is green from head to toe
# with cosmetics and a skin on, and gets everything of his own back (titantf/titan#1906); a Royal Titan is checked along
# the way. .github/workflows/hulk.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   hulk.sh <out dir>     gets the plugin's log lines
#
# hulk-test.sp runs the plugin's own files on bots. It reads the colours and effects that the server sends to the players;
# what a player's screen makes of them is not shown here.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting
FIFO=/run/hulk-console LOG=/var/log/srcds.log
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
die() { echo "FAILED: $*"; cp $SM/logs/*.log "$LOG" "$OUT/" 2>/dev/null || true; smlog | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "the test plugin" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm
bash "$ROOT/game/scripts/vendor.sh" fetch sourcemod /tmp/sm
for p in game/tests/hulk-test game/server/plugins/tf2attributes; do
	(cd /tmp && /tmp/sm/addons/sourcemod/scripting/spcomp64 "$ROOT/$p.sp" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" -o"/tmp/$(basename $p).smx") || die "$p does not compile"
done

tf2_server
for a in metamod sourcemod; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/hulk-test.smx /tmp/tf2attributes.smx $SM/plugins/
cp "$ROOT"/game/tf/addons/sourcemod/gamedata/{tf2.titan,tf2.attributes}.txt $SM/gamedata/
mkdir -p $SM/logs $TF/cfg/sourcemod; chown -R tf2:tf2 $TF/addons $TF/cfg

say "a server with bots"
printf 'hostname "hulk"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_autoteambalance 0\nmp_teams_unbalance_limit 0\nmp_disable_respawn_times 1\nmp_waitingforplayers_time 1\ntf_bot_quota 0\nsv_cheats 1\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg
mkfifo $FIFO; exec 9<>$FIFO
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
: >$LOG
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map koth_viaduct" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start
wait_for 240 'Hulk test: ready' 1 || die "the map did not start"
sleep 5
send 'tf_bot_reevaluate_class_in_spawnroom 0'; send 'tf_bot_keep_class_after_death 1'
for class in soldier demoman pyro; do send "tf_bot_add 1 $class red noquota"; done
send 'tf_bot_add 1 scout blue noquota'
sleep 5
send 'mp_waitingforplayers_cancel 1'
sleep 15

DONE=0
ok() { DONE=$((DONE + 1)); echo "ok: $1" | tee -a "$OUT/checks.txt"; }
expect() { # what, console command, regex: a new line in the plugin log
	local before; before=$(smlog | grep -cE "$3" || true)
	send "$2"
	wait_for 12 "$3" $((before + 1)) || die "$1"
	ok "$1"
}
state() { sleep 1; expect "$1" "hk_state $2" "Hulk test: state: $3"; }
use() { expect "$1" "hk_use $2 Item_$3" "Hulk test: use Item_$3: usable $4 applied $4 waits 1\."; }
fire() { # what, slot: sets ROCKETS, DAMAGE and SWINGS
	expect "$1" "hk_fire soldier $2" 'Hulk test: fired: '
	read -r ROCKETS DAMAGE SWINGS < <(smlog | grep 'Hulk test: fired: ' | tail -n 1 | sed -E 's/.*fired: ([0-9]+) rockets of ([0-9]+) damage, ([0-9]+) swings.*/\1 \2 \3/')
	echo "$ROCKETS rockets of $DAMAGE damage, $SWINGS swings"
}
GREEN='40/255/40/255' WHITE='255/255/255/255' GOLD='255/200/60/255' RED='200/10/10/255' UNSEEN='255/255/255/0'
OWN="body $WHITE, hat $WHITE, painted $RED, skin $WHITE, unseen $UNSEEN, effects 000"
HULK="body $GREEN, hat $GREEN, painted $GREEN, skin $GREEN, unseen $UNSEEN, effects 111"
# SourceMod cuts numbers off and does not round them: 0.95 reads 0.94
POWER='power 0\.9[45] 0\.40 0\.30 2\.00' NOPOWER='power - - - -'
OVER='Mega Hulk: slot [0-9]+ is back to normal'

say "before it"
send "hk_dress soldier"; send "hk_dress demoman"
state "a Soldier in his own colours" soldier "alive 1, scale 1\.00, health 200, speed 240, $NOPOWER, $OWN"
fire "his rocket launcher" 0; ROCKETS1=$ROCKETS DAMAGE1=$DAMAGE
fire "his shovel" 2; SWINGS1=$SWINGS
send "hk_supply soldier"; sleep 1; send "hk_dress soldier"

say "a Mega Hulk"
use "he becomes one" soldier MegaHulk 1
smlog | grep -q 'told all: .*Mega Hulk.* is a giant with 100,000 health until they die!' || die "the chat line is wrong"
ok "the chat says until they die"
state "size, health, speed and all of him green" soldier "alive 1, scale 2\.25, health 100000, speed 228, $POWER, $HULK"
use "a second one is refused" demoman MegaHulk 0
smlog | grep -q 'told [0-9]*: .*Someone is already the Mega Hulk' || die "it does not say why"
use "a Royal Titan next to him" demoman RoyalTitan 1
state "gold all over, slower, without the attacks" demoman "alive 1, scale 1\.75, health 10000, speed 210, power 0\.75 - - -, body $GOLD, hat $GOLD, painted $GOLD, skin $GOLD, unseen $UNSEEN, effects 000"
fire "his rocket launcher" 0
((ROCKETS * 10 >= ROCKETS1 * 18 && DAMAGE == DAMAGE1 * 2 && ROCKETS1 > 2)) || die "$ROCKETS rockets of $DAMAGE after $ROCKETS1 of $DAMAGE1"
ok "in the same time $ROCKETS rockets of $DAMAGE damage, not $ROCKETS1 of $DAMAGE1"
fire "his shovel" 2
((SWINGS * 10 >= SWINGS1 * 18 && SWINGS1 > 4)) || die "$SWINGS swings after $SWINGS1"
ok "in the same time $SWINGS swings, not $SWINGS1"
send "hk_supply soldier"; sleep 1; send "hk_dress soldier"
state "a resupply takes nothing away" soldier "alive 1, scale 2\.25, health 100000, speed 228, $POWER, $HULK"
send "hk_heal soldier"; sleep 1
state "nothing heals him" soldier "alive 1, scale 2\.25, health 99990,"
send "hk_hide soldier 1"
state "no glow while he is invisible" soldier ".*, effects 000"
send "hk_hide soldier 0"
state "the glow is back" soldier ".*, $HULK"
sleep 60
state "still one after more than 60 seconds" soldier "alive 1, scale 2\.25, health 99990, speed 228, $POWER, $HULK"
state "the Royal Titan's 45 seconds are over, his colours are back" demoman "alive 1, scale 1\.00, health 175, speed 280, $NOPOWER, $OWN"
send "hk_round"
state "the end of a round does not stop him" soldier "alive 1, scale 2\.25, health 99990, speed 228, $POWER, $HULK"

say "the end"
expect "his death ends it" "hk_die soldier" "$OVER"
send "hk_respawn soldier"; sleep 1; send "hk_dress soldier"
state "he is himself again" soldier "alive 1, scale 1\.00, health 200, speed 240, $NOPOWER, $OWN"
fire "his rocket launcher" 0
((ROCKETS <= ROCKETS1 + 1 && DAMAGE == DAMAGE1)) || die "$ROCKETS rockets of $DAMAGE after, $ROCKETS1 of $DAMAGE1 before"
ok "his rockets are as before"
use "the wait starts at the end" pyro MegaHulk 0
smlog | grep -qE 'Mega Hulk has to wait (59[0-9]|58[0-9]|57[0-9]) seconds' || die "the wait does not start at his end"
ok "it is ten minutes from then"
send "hk_wait 0"
use "another one" soldier MegaHulk 1
fire "his shovel" 2 # it remembers its speed, so the end has to make it forget
((SWINGS * 10 >= SWINGS1 * 18)) || die "$SWINGS swings after $SWINGS1"
expect "a plugin unload ends it" "hk_unload" "$OVER"
fire "the same shovel" 2
((SWINGS <= SWINGS1 + 1)) || die "still $SWINGS swings after the end, $SWINGS1 before"
ok "the weapon in his hand is as before"
state "his colours are back on what he wears" soldier "alive 1, scale 1\.00, health 200, speed 240, $NOPOWER, $OWN"
use "another one" soldier MegaHulk 1
expect "a respawn ends it" "hk_respawn soldier" "$OVER"
use "another one" soldier MegaHulk 1
expect "another team ends it" "hk_team soldier" "$OVER"
send "hk_respawn soldier"; sleep 2

say "the health of a x1000 server"
send "hk_own soldier 79800"; sleep 2
use "80,000 of his own" soldier MegaHulk 1
state "twice that" soldier "alive 1, scale 2\.25, health 160000,"
send "hk_unload"; send "hk_own soldier 149800"; sleep 2
use "150,000 of his own" soldier MegaHulk 1
state "200,000 is the most" soldier "alive 1, scale 2\.25, health 200000,"
send "hk_unload"; send "hk_own soldier 249800"; sleep 2
use "it gives nothing with 250,000 of his own" soldier MegaHulk 0

say "he leaves"
use "another one" pyro MegaHulk 1
expect "leaving ends it" "hk_kick pyro" "$OVER"
send "hk_own soldier 0"; sleep 2
use "the next one can start" soldier MegaHulk 1

smlog | grep -E 'Hulk test: |Mega Hulk: |Royal Titan: ' | cut -c1-400 >"$OUT/log.txt" || true
cat $SM/logs/errors_*.log 2>/dev/null | cut -c1-200 | tee "$OUT/errors.txt" | head -n 20 || true
[[ ! -s $OUT/errors.txt ]] || die "the plugin had errors"

say "PASSED"
cat >>"$GITHUB_STEP_SUMMARY" <<END
**Mega Hulk and Royal Titan work on a real server** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $DONE checks

$(sed 's/^ok: /- /' "$OUT/checks.txt")
END
send quit
