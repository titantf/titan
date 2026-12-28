#!/bin/bash
# Shows on a real TF2 server that nobody is in PvP in the first round of Slender Fortress because they were in the PvP arena
# when the waiting time ended (titantf/titan#3451), and that an arena still lets players in and out. The same server also
# runs the build before the fix, which has to get it wrong: else this test would prove nothing.
# .github/workflows/slender-arena.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   slender-arena.sh <out dir>     gets the log lines of both runs
#
# A change to the fork that is not pinned yet is tested as slender-arena.patch next to this file. The map is not a Slender
# map: the test plugin gives it an arena where the control point is.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FORK=$ROOT/game/server/plugins/slender/fork.env
BEFORE=0699e37f7832e4238c32f9768eb3536120ae46a5 # the commit before the fix
NATIVEVOTES=6d7b84e3bbe87d9b436f356b5ac52e9b869eb171 # of sapphonie/sourcemod-nativevotes-updated (GPL-3.0)
FIFO=/run/slender-console LOG=/var/log/srcds.log
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
smerrors() { cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' || true; }
die() { echo "FAILED: $*"; cp $SM/logs/*.log "$LOG" "$OUT/" 2>/dev/null || true; smlog | tail -n 40; smerrors | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

pinned() { # url, sha256, folder
	curl -fsSL --retry 3 --max-time 120 -o /tmp/pinned.tar.gz "$1"
	echo "$2  /tmp/pinned.tar.gz" | sha256sum -c --quiet || die "$1 is not the pinned file"
	mkdir -p "$3"; tar -xzf /tmp/pinned.tar.gz -C "$3"
}

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/new /tmp/old
bash "$ROOT/game/scripts/vendor.sh" fetch sourcemod /tmp/sm
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
SRC=$ROOT/game/server/plugins/slender/source PATCH=$ROOT/game/tests/slender-arena.patch
bash "$ROOT/game/scripts/fetch-sf2.sh"
if ! grep -q 'Also while waiting: the first round respawns' $SRC/sf2/pvp.sp; then
	[[ -f $PATCH ]] || die "the pinned commit does not have the fix"
	patch -d $SRC -p4 --no-backup-if-mismatch <"$PATCH" || die "the change does not fit the pinned commit"
	# fetch-sf2.sh keeps a source that fits its sums
	(cd $SRC && find . -type f ! -name .sha256 ! -name .commit -print0 | sort -z | xargs -0 sha256sum >/tmp/sums && mv /tmp/sums .sha256)
fi
bash "$ROOT/game/scripts/compile-sf2.sh" $SPCOMP /tmp/new/sf2.smx || die "Slender Fortress does not compile"
cp "$FORK" /tmp/fork.env
sed -i "s/^SF2_COMMIT=.*/SF2_COMMIT=$BEFORE/" "$FORK"
rm -rf $SRC
bash "$ROOT/game/scripts/compile-sf2.sh" $SPCOMP /tmp/old/sf2.smx || die "the commit before the fix does not compile"
cp /tmp/fork.env "$FORK"
rm -rf $SRC
! cmp -s /tmp/new/sf2.smx /tmp/old/sf2.smx || die "both builds are the same"
git init -q /tmp/nativevotes
git -C /tmp/nativevotes fetch -q --depth 1 https://github.com/sapphonie/sourcemod-nativevotes-updated.git $NATIVEVOTES
git -C /tmp/nativevotes checkout -q FETCH_HEAD
(cd /tmp/nativevotes/addons/sourcemod/scripting && $SPCOMP nativevotes.sp -i/tmp/sm/addons/sourcemod/scripting/include -v0 -o/tmp/nativevotes.smx) || die "NativeVotes does not compile"
for p in game/tests/slender-arena-test game/server/plugins/tf2attributes; do
	(cd /tmp && $SPCOMP "$ROOT/$p.sp" -i/tmp/sm/addons/sourcemod/scripting/include -i"$ROOT/game/tf/addons/sourcemod/scripting/include" -o"/tmp/$(basename $p).smx") || die "$p does not compile"
done
pinned https://github.com/titantf/CBaseNPC/releases/download/1.15.4.130/cbasenpc1.15.4.130_linux.tar.gz \
	1ebab01c44e800902466c086f2ad82c20194416dc86e43a20a913833ace26f62 /tmp/extensions
pinned https://github.com/voided/CollisionHook/releases/download/v1.4.0.102/collisionhook-1.4.0.102-sm1.12-linux.tar.gz \
	b1db85aec6ffe8138b8fe5fec64faa039ddb76a3c23ac9df04f28f6e454d4e24 /tmp/extensions

tf2_server
for a in metamod sourcemod tf2items; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
for f in cbasenpc collisionhook; do
	cp "$(find /tmp/extensions -name "$f.ext.2.tf2.so" ! -path '*/x64/*' | head -n 1)" $SM/extensions/
	cp "$(find /tmp/extensions -name "$f.txt" -path '*gamedata*' | head -n 1)" $SM/gamedata/
done
cp "$ROOT"/game/tf/addons/sourcemod/gamedata/{sf2,cbasenpc,tf2.attributes}.txt $SM/gamedata/
cp -r "$ROOT"/game/tf/addons/sourcemod/translations/. $SM/translations/
cp -r "$ROOT"/game/tf/addons/sourcemod/configs/sf2 $SM/configs/
cp /tmp/{nativevotes,tf2attributes,slender-arena-test}.smx $SM/plugins/
mkdir -p $SM/logs $TF/cfg/sourcemod
cat >$TF/cfg/server.cfg <<END
hostname "slender arena"
sv_lan 1
mp_timelimit 0
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
mp_waitingforplayers_time 1
tf_bot_join_after_player 0
tf_bot_quota 4
tf_bot_quota_mode normal
log on
sf2_slendermapsonly 0
sf2_boss_profile_pack_default pack1
sf2_maxplayers 1
sf2_player_proxy_ask 0
sf2_timelimit_default 3000
sf2_anticamping_enabled 0
sf2_player_afk_time 0
sf2_intro_enabled 0
sf2_gracetime 5
sf2_warmupround 1
sf2_player_pvparena_leavetime 5
sf2_specialround_interval 0
sf2_newbossround_interval 0
sf2_newbossround_forceenable 0
END
chown -R tf2:tf2 $TF/addons $TF/cfg
mkfifo $FIFO; exec 9<>$FIFO

wait_for() { # seconds, regex in the plugin log
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		smlog | grep -E "$2" >/dev/null && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
play() { # new or old: a server until the test plugin is done
	say "the first round with the $1 build"
	rm -f $SM/logs/*.log
	install -o tf2 -g tf2 -m 644 /tmp/$1/sf2.smx $SM/plugins/sf2.smx
	: >$LOG
	(cd $SRV && setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map koth_viaduct" /dev/null <$FIFO >>$LOG 2>&1) &
	local end=$((SECONDS + 60))
	until pgrep -x srcds_linux >/dev/null; do ((SECONDS < end)) || die "the server did not start"; sleep 1; done
	wait_for 120 'Slender arena test: ready' || die "the map did not start"
	echo 'sm plugins list' >&9
	wait_for 150 'Slender arena test: before the round' || { printf 'status\n' >&9; sleep 3; die "nobody got into the arena, or no round started"; }
	wait_for 120 'Slender arena test: done' || { printf 'status\n' >&9; sleep 3; die "the test did not end"; }
	echo quit >&9
	for _ in {1..30}; do pgrep -x srcds_linux >/dev/null || break; sleep 1; done
	pkill -9 -x srcds_linux || true
	smlog | sed -n 's/.*Slender arena test: //p' | tee "$OUT/$1-log.txt"
	smerrors | cut -c1-300 >"$OUT/$1-errors.txt"
	head -n 30 "$OUT/$1-errors.txt"
}
FAILED=0
check() { # new or old, a whole log line, what it is about
	if grep -qxE "$2" "$OUT/$1-log.txt"; then echo "ok $1: $3"; else echo "FAILED $1: $3"; FAILED=1; fi
}

play old
play new
say "checks"
for b in old new; do
	check $b 'before the round in the arena: [1-9][0-9]*' "bots are in the arena while the server waits"
	check $b 'in the round [1-9][0-9]* wait, arena there: 0' "the round has bots who wait, and that arena is gone"
	check $b 'in the arena of the round, in PvP: 1' "an arena of the round lets a bot in"
	check $b '8 seconds after leaving it, alive: 1, in PvP: 0' "and out again"
done
check old 'still in PvP: [1-9][0-9]*' "the build before the fix leaves them in PvP (#3451)"
check old 'kill works: 0' "and they cannot use kill (#3451)"
check new 'still in PvP: 0' "nobody is in PvP in the new round (#3451)"
check new 'kill works: 1' "and kill works (#3451)"
if grep -E 'Exception reported|Invalid Handle' "$OUT/new-errors.txt" >/tmp/new-errors && ! grep -qE 'Exception reported|Invalid Handle' "$OUT/old-errors.txt"; then
	echo "FAILED new: script errors that the build before the fix does not have"; cat /tmp/new-errors; FAILED=1
fi
((FAILED == 0)) || die "see the checks"

say "PASSED"
cat >>"$GITHUB_STEP_SUMMARY" <<END
**The PvP arena of Slender Fortress** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r'))

- Who is in the arena when the waiting time ends is not in PvP in the first round, and can use kill.
- An arena of the round lets players in and out.
- The build before the fix leaves them in PvP on the same server.
END
