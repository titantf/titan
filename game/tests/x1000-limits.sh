#!/bin/bash
# Numbers of x1000 that are bigger than TF2's own: the crits of the Diamondback, the clip after a locker and the damage in
# player_hurt, on a real TF2 server with the weapon list of the normal x1000 maps (titantf/titan#3433, #3434, #3435).
# Then the weapon changes that no stat can make: bleeding, health per head, stomps and so on (tf2x1000/rework.sp,
# titantf/Weapon-Multipliers#4).
# Steps: x1000-limits-test.sp with two bots, then x1000-rework-test.sp with three.
# .github/workflows/x1000-limits.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   x1000-limits.sh <out dir>     gets checks.txt and the logs
#
# tf2x1000 gives stats to people only, so it is built here with IsValidClient also true for a bot.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1 MAP=koth_viaduct
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/limits-console LOG=/var/log/srcds.log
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
S=/tmp/sm/addons/sourcemod/scripting P=$ROOT/game/server/plugins
build() { # source, name
	(cd "$(dirname "$1")" && $S/spcomp64 "$(basename "$1")" -i"$S/include" -i"$ROOT/game/tf/addons/sourcemod/scripting/include" -i"$P/include" \
		-E -O2 -v0 -o"/tmp/plugins/$2.smx") || die "$2 does not compile"
}
sed 's/&& !IsFakeClient(client) && IsClientInGame(client)/\&\& IsClientInGame(client)/' "$P/tf2x1000.sp" >"$P/tf2x1000-bots.sp"
! cmp -s "$P/tf2x1000.sp" "$P/tf2x1000-bots.sp" || die "IsValidClient of tf2x1000 changed: this test needs it for bots"
build "$P/tf2x1000-bots.sp" tf2x1000
rm "$P/tf2x1000-bots.sp"
build "$P/tf2attributes.sp" tf2attributes
build "$ROOT/game/tests/x1000-limits-test.sp" x1000-limits-test
build "$ROOT/game/tests/x1000-rework-test.sp" x1000-rework-test

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
mkdir -p $SM/logs $SM/data $SM/plugins/disabled
cp /tmp/plugins/{tf2attributes,x1000-limits-test,x1000-rework-test}.smx $SM/plugins/
cp /tmp/plugins/tf2x1000.smx $SM/plugins/disabled/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
cp "$ROOT"/game/tf/addons/sourcemod/configs/x1000.*.txt $SM/configs/

say "the server"
cat >$TF/cfg/server.cfg <<'CFG'
hostname "x1000 limits"
sv_lan 1
sv_cheats 1
nb_blind 1
mp_timelimit 0
mp_winlimit 0
mp_maxrounds 0
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
mp_idledealmethod 0
mp_autoteambalance 0
mp_teams_unbalance_limit 0
mp_waitingforplayers_cancel 1
mp_disable_respawn_times 1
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
chown -R tf2:tf2 $TF/addons $TF/cfg/server.cfg
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
wait_for() { # seconds, regex in the plugin log
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		(($(smlog | grep -cE "$2" || true))) && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		! grep -qE "x1000-(limits|rework)-test" $SM/logs/errors_*.log 2>/dev/null || { cut -c1-200 $SM/logs/errors_*.log | tail -n 12; die "the test plugin has an error"; }
		sleep 1
	done
	return 1
}
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done
wait_for 300 'LIM ready' || die "the test plugin did not load"
wait_for 60 'x1000 list "pvp" loaded: [1-9]' || die "the list of the normal x1000 maps is not on"
sleep 8
send "tf_bot_add 1 spy red easy noquota"; send "tf_bot_add 1 scout blue easy noquota"
for _ in {1..90}; do grep -q 'World triggered "Round_Start"' $LOG && break; sleep 1; done
sleep 12
send limits_run
wait_for 180 'LIM done' || die "the test did not end"
send "sm plugins unload x1000-limits-test" # it holds the bots still
send "tf_bot_add 1 heavy red easy noquota"
sleep 5
send rework_run
wait_for 120 'REW done' || die "the test of the weapon changes did not end"

smlog | sed -nE 's/^.*(LIM|REW) //p' | tee "$OUT/lines.txt"
smlog | sed -nE 's/^.*NOTE /  /p'
check() { if (($2)); then echo "ok: $1"; else echo "FAIL: $1"; fi | tee -a "$OUT/checks.txt"; } # what, whether
has() { grep -qxE "$1" "$OUT/lines.txt" && echo 1 || echo 0; }
check "a new Revolver has its whole clip of 6,000" "$(has 'spawn clip=6000')"
check "a locker keeps the weapon and its clip" "$(has 'locker clip=6000 kept=1')"
check "the Cleaner's Carbine has a clip of 15, its item's own stat counts once" "$(has 'carbine clip=15')"
check "a small hit goes to the players as it is" "$(has 'hurt damage=10 health=[0-9]+ hidden=0')"
check "a hit of 100,000 stays on the server with its real number" "$(has 'hurt damage=100000 health=[0-9]+ hidden=1')"
check "49 crits: TF2 counts 34 of them" "$(has 'crits-given count=34')"
check "49 crits are 49 shots" "$(has 'crits-shot shots=49 left=0 alive=1')"
check "a Boston Basher's bleed does 40 a tick, TF2's own is 4" "$(has 'bleed raw=4 damage=40')"
check "the own bleed after a miss stays at 4" "$(has 'bleed-own raw=4 damage=4')"
check "the own bleed ends after 5 seconds, the other one goes on" "$(has 'bleed-on self=0 hit=1')"
check "the weapon keeps its listed bleed of 5,000 seconds" "$(has 'bleed-listed time=5000 map=[0-9]{2,3}')"
# TF2's own 15 health per head stays on top
check "one head adds only TF2's own 15 to the Eyelander's 2,000 health" "$(has 'heads=1 boots=0 more=15')"
check "four heads add 6,000, and TF2's own 60" "$(has 'heads=4 boots=0 more=6060')"
check "nine heads add no more" "$(has 'heads=9 boots=0 more=6060')"
check "with Demoman boots only TF2's own 60" "$(has 'heads=9 boots=1 more=60')"
check "a stomp without a weapon does ten times the damage" "$(has 'stomp weapon=0 times=10.0')"
check "fire heals a Sniper with Darwin's Danger Shield, four times the damage" "$(has 'fire health=90')"
check "that heal ends at 1.5 times the most health" "$(has 'fire-most full=1')"
check "bullets still hurt that Sniper" "$(has 'fire-not-bullets less=1')"
check "90 fire damage of a Phlogistinator gives 10 Mmmph, TF2's own is 30" "$(has 'mmmph bar=20')"
check "a Scout without the drink does 100 damage" "$(has 'cola on=0 damage=100')"
check "with Crit-a-Cola 150" "$(has 'cola on=1 damage=150')"
check "a Detonator flare on its own Pyro gives full overheal" "$(has 'flare full=1')"
check "and the Pyro lives and is thrown" "$(has 'flare-after seen=1 alive=1 thrown=1')"
check "the Amputator taunt heals a teammate 2,500 a second" "$(has 'taunt health=[0-9]+ two-pulses=1')"
if cat $SM/logs/errors_*.log 2>/dev/null | grep -E 'tf2x1000|tf2attributes|x1000-(limits|rework)' | cut -c1-200 | head -n 20 | grep .; then check "no plugin errors" 0; else check "no plugin errors" 1; fi
keep
{
	echo "**Numbers of x1000 above TF2's own, and its weapon changes** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r'), $MAP, bots)"
	echo
	sed 's/^/- /' "$OUT/checks.txt"
	echo; echo '```'; cat "$OUT/lines.txt"; echo '```'
} | tee -a "$GITHUB_STEP_SUMMARY"
send quit
! grep -q '^FAIL' "$OUT/checks.txt" || { echo "FAILED"; exit 1; }
say "PASSED"
