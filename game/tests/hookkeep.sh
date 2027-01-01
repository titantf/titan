#!/bin/bash
# titan-server's weapon hooks and a plugin update, on a real TF2 server (titantf/titan#5181). An update unloads
# titan-server first and the last plugin with TF2_CalcIsAttackCritical later; Metamod then ran code that DHooks had freed.
# .github/workflows/hookkeep.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   hookkeep.sh <out dir>
#
# Each case has its own server, four at a time.
# Three versions: before (the fix), now, and check (now without its own critical hit forward, so that its hook would be
# the first and only its check is left). Three orders, each on a fresh server:
#   first   the plugin with the critical hit forward is there before the weapons
#   late    it comes after them, so the version before the fix has its own hook first
#   map     as late, but the update comes with a real map change, twice, and the other plugin stays loaded: SourceMod's
#           hooks then go with the weapons (the crash of 31 December)
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
LOG=/dev/null # each case sets its own
say() { echo; echo "=== $*"; }
die() { echo "FAILED: $*"; tail -n 60 "$LOG" 2>/dev/null || true; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
S=/tmp/sm/addons/sourcemod/scripting
build() { # source, name, more
	(cd "$ROOT/game/tests/hookkeep" && $S/spcomp64 "$1.sp" -i"$S/include" -i"$ROOT/game/tf/addons/sourcemod/scripting/include" "${@:3}" \
		-E -O2 -v0 -o"/tmp/plugins/$2.smx") || die "$1 does not compile"
}
build keep keep-before HOOKKEEP_TEST_BEFORE=1
build keep keep-now
build keep keep-check HOOKKEEP_TEST_CHECK=1
build crits crits
build steps steps

tf2_server
for a in metamod sourcemod; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/*.smx
mkdir -p $SM/logs $SM/plugins/disabled
cp /tmp/plugins/steps.smx $SM/plugins/
cp /tmp/plugins/{keep-before,keep-now,keep-check,crits}.smx $SM/plugins/disabled/
cat >$TF/cfg/server.cfg <<'CFG'
hostname "weapon hooks"
sv_lan 1
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
tf_bot_quota 0
log on
sv_logecho 1
CFG
chown -R tf2:tf2 $TF/addons $TF/cfg/server.cfg

send() { echo "$1" >&9; }
up() { pgrep -f "^\./srcds_linux .*-port $PORT " >/dev/null; }
wait_for() { # seconds, regex: 1 when the server stopped
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		! grep -qE "$2" $LOG || return 0
		up || return 1
		sleep 1
	done
	die "no answer: $2"
}
step() { # command: 1 when the server stopped
	N=$((N + 1))
	send "$1"; sleep 2; send "hk_say mark$N"
	wait_for 30 "STEP mark$N"
}
new_map() { # 1 when the server stopped
	local before end=$((SECONDS + 150))
	before=$(grep -c 'STEP ready' $LOG)
	send "changelevel koth_viaduct"
	while ((SECONDS < end)); do
		(($(grep -c 'STEP ready' $LOG) == before)) || { sleep 5; up; return; }
		up || return 1
		sleep 1
	done
	die "the map did not change"
}
updates() { # keep-*, already loaded with its weapons: 1 when the server stopped
	local i s
	for i in 1 2; do
		step hk_reuse_next || die "the server stopped before the update"
		touch $SM/plugins/disabled/$1.smx # SourceMod unloads a plugin with a newer file at the map change
		new_map || { echo "stopped at: map change $i"; return 1; }
		(($(grep -c 'STEP reuse hooks=24' $LOG) == i)) || die "nothing took the memory of the old hooks"
		for s in "sm plugins load disabled/$1" hk_weapons; do step "$s" || { echo "stopped at: $s"; return 1; }; done
		(($(grep -c "Loaded plugin disabled/$1.smx successfully" $LOG) == i + 1)) || die "the map change did not unload $1"
	done
}
round() { # keep-*, order: 1 when the server stopped
	local keep="disabled/$1" crits=disabled/crits s
	local load=("sm plugins load $crits" "sm plugins load $keep" hk_weapons)
	[[ $2 == first ]] || load=("sm plugins load $keep" hk_weapons "sm plugins load $crits")
	load+=(hk_short)
	for s in "${load[@]}"; do step "$s" || die "the server stopped before the update: $s"; done
	grep -q 'HOOKKEEP classes=5' $LOG || die "the four weapons and the one that was gone at once were not all seen"
	if [[ $1 == keep-check ]]; then
		(($(grep -c 'so ours is off again' $LOG) == 4)) || die "the check did not take our hook off"
	else
		! grep -q 'so ours is off again' $LOG || die "SourceMod's hook was not there"
	fi
	[[ $2 != map ]] || { updates "$1"; return; }
	for s in "sm plugins unload $keep" hk_reuse "sm plugins unload $crits" "sm plugins load $crits" hk_weapons "sm plugins unload $crits"; do
		step "$s" || { echo "stopped at: $s"; return 1; }
	done
}
one() { # keep-*, order, port
	local N=0 PORT=$3 FIFO=/run/hookkeep-$3 LOG=$OUT/$1-$2.log r
	: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
	setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port $PORT +clientport $((PORT + 1000)) +ip 0.0.0.0 +sv_lan 1 +maxplayers 24 +map koth_viaduct" /dev/null <$FIFO >>$LOG 2>&1 &
	for _ in {1..30}; do ! up || break; sleep 1; done
	wait_for 300 'STEP ready' || die "the server did not start"
	sleep 5
	if round $1 $2; then r=runs; else r=stopped; fi
	echo "$1 $2 $r" | tee "$OUT/$1-$2.result"
	! up || { send quit; for _ in {1..20}; do up || break; sleep 1; done; pkill -9 -f "^\./srcds_linux .*-port $PORT " || true; }
}
cd $SRV
cases=()
for keep in keep-before keep-now keep-check; do
	for order in first late map; do
		[[ $keep-$order == keep-check-first ]] || cases+=("$keep $order") # SourceMod's hook is there: the same as now
	done
done
for ((i = 0; i < ${#cases[@]}; i++)); do
	(one ${cases[i]} $((27015 + i))) >"$OUT/case$i.txt" 2>&1 &
	((i % 4 != 3)) || wait
done
wait
for ((i = 0; i < ${#cases[@]}; i++)); do say "${cases[i]}"; cat "$OUT/case$i.txt"; done
cat "$OUT"/*.result >"$OUT/results.txt"
(($(wc -l <"$OUT/results.txt") == ${#cases[@]})) || { echo "FAILED: a case has no result"; exit 1; }
chmod -R a+rX "$OUT"
{ echo "**titan-server's weapon hooks and a plugin update** (version, order, server)"; echo; sed 's/^/- /' "$OUT/results.txt"; } | tee -a "$GITHUB_STEP_SUMMARY"
for order in late map; do
	grep -q "^keep-before $order stopped$" "$OUT/results.txt" || die "the version before the fix ran on ($order): this test does not show the crash"
done
(($(grep -cE '^keep-(now|check) .* runs$' "$OUT/results.txt") == 5)) || die "the server still stops at a plugin update"
say "PASSED"
