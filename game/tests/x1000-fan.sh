#!/bin/bash
# The Shortstop's health stays with the Shortstop, and how far the Force-A-Nature throws, on a real TF2 server with the
# weapon list of the normal x1000 maps (titantf/titan#2080). Steps: x1000-fan-test.sp, with two Scouts (bots).
# .github/workflows/x1000-fan.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   x1000-fan.sh <out dir> ["<look> <z> ..."]    other knockback numbers to try, in pairs
#
# FAN_BEFORE=<commit> first notes the health with tf2x1000 and the list of that commit, without checks.
# tf2x1000 gives stats to people only, so it is built here with IsValidClient also true for a bot.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1 TRY=${2:-} MAP=koth_viaduct
[[ $TRY =~ ^[0-9\ ]*$ ]] || { echo "numbers only"; exit 2; }
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/fan-console LOG=/var/log/srcds.log
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() { smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true; cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"; }
die() { echo "FAILED: $*"; smlog | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins /tmp/before/tf2x1000
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
S=/tmp/sm/addons/sourcemod/scripting
build() { # source, name
	(cd "$(dirname "$1")" && $S/spcomp64 "$(basename "$1")" -i"$S/include" -i"$ROOT/game/tf/addons/sourcemod/scripting/include" -i"$ROOT/game/server/plugins/include" \
		-E -O2 -v0 -o"/tmp/plugins/$2.smx") || die "$2 does not compile"
}
bots() { sed 's/&& !IsFakeClient(client) && IsClientInGame(client)/\&\& IsClientInGame(client)/' "$1" >"$2"; ! cmp -s "$1" "$2" || die "IsValidClient changed: this test needs it for bots"; }
P=$ROOT/game/server/plugins
bots "$P/tf2x1000.sp" "$P/tf2x1000-bots.sp"
build "$P/tf2x1000-bots.sp" now
rm "$P/tf2x1000-bots.sp"
build "$P/tf2attributes.sp" tf2attributes
build "$ROOT/game/tests/x1000-fan-test.sp" x1000-fan-test
if [[ -n ${FAN_BEFORE:-} ]]; then
	old() { git -c safe.directory='*' -C "$ROOT" show "$FAN_BEFORE:game/$1"; }
	old server/plugins/tf2x1000.sp >/tmp/before/people.sp
	for f in boost-pure balance limits-pure crits clips hurt; do # an old commit does not have them all
		old server/plugins/tf2x1000/$f.sp >/tmp/before/tf2x1000/$f.sp 2>/dev/null || rm /tmp/before/tf2x1000/$f.sp
	done
	bots /tmp/before/people.sp /tmp/before/bots.sp
	build /tmp/before/bots.sp before
	old tf/addons/sourcemod/configs/x1000.pvp.txt >/tmp/before/pvp.txt
fi

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
mkdir -p $SM/logs $SM/data $SM/plugins/disabled
cp /tmp/plugins/{tf2attributes,x1000-fan-test}.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
cp "$ROOT"/game/tf/addons/sourcemod/configs/x1000.*.txt $SM/configs/
use() { cp "/tmp/plugins/$1.smx" $SM/plugins/disabled/tf2x1000.smx; cp "$2" $SM/configs/x1000.pvp.txt; chown -R tf2:tf2 $TF/addons; }

say "the server"
# Two bots that only do what the test says
cat >$TF/cfg/server.cfg <<'CFG'
hostname "x1000 Force-A-Nature"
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
chown tf2:tf2 $TF/cfg/server.cfg
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
wait_for() { # seconds, regex in the plugin log, how many
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		(($(smlog | grep -cE "$2" || true) >= $3)) && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		! grep -q x1000-fan-test $SM/logs/errors_*.log 2>/dev/null || { cut -c1-200 $SM/logs/errors_*.log | tail -n 12; die "the test plugin has an error"; }
		sleep 1
	done
	return 1
}
MAPS=0
scouts() { # both are in and the round runs
	MAPS=$((MAPS + 1))
	wait_for 300 'FAN ready' $MAPS || die "the test plugin did not load"
	wait_for 60 'x1000 list "pvp" loaded: [1-9]' $MAPS || die "the list of the normal x1000 maps is not on"
	sleep 8
	send "tf_bot_add 1 scout red easy noquota"; send "tf_bot_add 1 scout blue easy noquota"
	for _ in {1..90}; do (($(grep -c 'World triggered "Round_Start"' $LOG) >= MAPS)) && break; sleep 1; done
	sleep 12
}
health() { # how many times it ran
	send fan_health
	wait_for 90 'FAN health done' "$1" || die "the health part did not end"
}
rows() { sed -nE 's/^.*FAN health ([^:]*): weapon=(-?[0-9]+) second=(-?[0-9]+) health=(-?[0-9]+) max=([0-9]+)$/\1 \2 \3 \4 \5/p'; }

if [[ -n ${FAN_BEFORE:-} ]]; then use before /tmp/before/pvp.txt; else use now "$ROOT/game/tf/addons/sourcemod/configs/x1000.pvp.txt"; fi
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done
scouts
health 1
smlog | rows >"$OUT/health.txt"
if [[ -n ${FAN_BEFORE:-} ]]; then
	say "before"; cat "$OUT/health.txt"; mv "$OUT/health.txt" "$OUT/health-before.txt"
	use now "$ROOT/game/tf/addons/sourcemod/configs/x1000.pvp.txt"
	send "changelevel $MAP"
	scouts
	health 2
	smlog | rows | tail -n +$(($(wc -l <"$OUT/health-before.txt") + 1)) >"$OUT/health.txt"
fi
say "now"; cat "$OUT/health.txt"
send "fan_shots list"
wait_for 120 'FAN (shots done|no lane)' 1 || die "the shots did not end"
if [[ -n $TRY ]]; then send "fan_shots $TRY"; wait_for 900 'FAN shots done' 2 || die "the other shots did not end"; fi
smlog | sed -n 's/^.*FAN shot //p' | tee "$OUT/shots.txt"

check() { if (($2)); then echo "ok: $1"; else echo "FAIL: $1"; fi | tee -a "$OUT/checks.txt"; } # what, whether
row() { awk -v n="$1" '$1 == n { r = $0 } END { print r == "" ? "0 0 0 0 0" : r }' "$OUT/health.txt"; }
read -r _ w _ h _ < <(row shortstop); check "the Shortstop has its extra health ($h)" $((w == 220 && h > 200000))
read -r _ w s h _ < <(row shortstop-other-slot); check "another weapon in the other slot leaves it ($h)" $((w == 220 && s == 449 && h > 200000))
for n in loadout-at-spawn loadout-6-seconds-later loadout-in-a-life picked-up locker respawn; do
	read -r _ w _ h _ < <(row $n)
	check "Shortstop to Force-A-Nature, $n: no extra health stays ($h)" $((w == 45 && h > 0 && h <= 200))
done
read -r _ w _ h _ < <(row hurt); check "a hurt player gets nothing back ($h)" $((w == 45 && h > 0 && h <= 70))
check "every shot hit" $(($(wc -l <"$OUT/shots.txt") >= 5 && $(grep -cE 'NO |DIED' "$OUT/shots.txt" || true) == 0))
if cat $SM/logs/errors_*.log 2>/dev/null | grep -E 'tf2x1000|tf2attributes|x1000-fan' | cut -c1-200 | head -n 20 | grep .; then check "no plugin errors" 0; else check "no plugin errors" 1; fi
keep
{
	echo "**Shortstop's health and the Force-A-Nature on x1000** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r'), $MAP, two bots)"
	echo
	sed 's/^/- /' "$OUT/checks.txt"
	echo; echo '```'
	[[ ! -f $OUT/health-before.txt ]] || { echo "before: way, weapon, second weapon, health, most health"; cat "$OUT/health-before.txt"; echo; }
	echo "now: way, weapon, second weapon, health, most health"; cat "$OUT/health.txt"
	echo; echo "one shot; at=-1 is the shooter's own push in the air"; cat "$OUT/shots.txt"
	echo '```'
} | tee -a "$GITHUB_STEP_SUMMARY"
send quit
! grep -q '^FAIL' "$OUT/checks.txt" || { echo "FAILED"; exit 1; }
say "PASSED"
