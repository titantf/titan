#!/bin/bash
# titan-server's weapon hooks and a plugin update, on a real TF2 server (titantf/titan#5181). An update unloads
# titan-server first and the last plugin with TF2_CalcIsAttackCritical later; Metamod then ran code that DHooks had freed.
# .github/workflows/hookkeep.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   hookkeep.sh <out dir>
#
# Two orders, each with the version before the fix and the one of now, each on a fresh server:
#   first   the plugin with the critical hit forward is there before the weapons
#   late    it comes after them, so the version before the fix has its own hook first
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/hookkeep-console LOG=/var/log/srcds.log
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
build crits crits
build steps steps

tf2_server
for a in metamod sourcemod; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/*.smx
mkdir -p $SM/logs $SM/plugins/disabled
cp /tmp/plugins/steps.smx $SM/plugins/
cp /tmp/plugins/{keep-before,keep-now,crits}.smx $SM/plugins/disabled/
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
up() { pgrep -x srcds_linux >/dev/null; }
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
round() { # keep-before or keep-now, first or late: 1 when the server stopped
	local keep="disabled/$1" crits=disabled/crits s
	local load=("sm plugins load $crits" "sm plugins load $keep" hk_weapons)
	[[ $2 == first ]] || load=("sm plugins load $keep" hk_weapons "sm plugins load $crits")
	for s in "${load[@]}"; do step "$s" || die "the server stopped before the update: $s"; done
	grep -q 'HOOKKEEP classes=4' $LOG || die "the four weapons did not get the hook"
	for s in "sm plugins unload $keep" hk_reuse "sm plugins unload $crits" "sm plugins load $crits" hk_weapons "sm plugins unload $crits"; do
		step "$s" || { echo "stopped at: $s"; return 1; }
	done
}
cd $SRV
for keep in keep-before keep-now; do
	for order in first late; do
		say "$keep, critical hits $order"
		N=0; : >$LOG; rm -f $FIFO; mkfifo $FIFO; exec 9<>$FIFO
		setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 24 +map koth_viaduct" /dev/null <$FIFO >>$LOG 2>&1 &
		for _ in {1..30}; do ! up || break; sleep 1; done
		wait_for 300 'STEP ready' || die "the server did not start"
		sleep 5
		if round $keep $order; then r=runs; else r=stopped; fi
		echo "$keep $order $r" | tee -a "$OUT/results.txt"
		cp $LOG "$OUT/$keep-$order.log"
		! up || { send quit; for _ in {1..20}; do up || break; sleep 1; done; pkill -9 -x srcds_linux || true; }
		exec 9>&-
		sleep 3
	done
done
chmod -R a+rX "$OUT"
{ echo "**titan-server's weapon hooks and a plugin update** (version, order, server)"; echo; sed 's/^/- /' "$OUT/results.txt"; } | tee -a "$GITHUB_STEP_SUMMARY"
grep -q '^keep-before late stopped$' "$OUT/results.txt" || die "the version before the fix ran on: this test does not show the crash"
(($(grep -c '^keep-now .* runs$' "$OUT/results.txt") == 2)) || die "the server still stops at a plugin update"
say "PASSED"
