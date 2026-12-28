#!/bin/bash
# Shows on a real TF2 server that Slender Fortress keeps several bosses apart: a scare by a copy counts for its boss, also
# after the first bosses of a map (titantf/titan#3269), and a static death with two bosses is shown at the boss that did it
# (#3270). The same server also runs the build before the fix, which has to get both wrong: else this test would prove
# nothing. .github/workflows/slender-multi.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   slender-multi.sh <out dir>     gets the log lines of both runs
#
# A change to the fork that is not pinned yet is tested as slender-multi.patch next to this file. Not shown: the songs of
# bosses (#3271), as Slender Fortress plays no music to bots.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FORK=$ROOT/game/server/plugins/slender/fork.env
BEFORE=32aae3b7627aacc659842679ec40430e78671084 # the commit before the fix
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
cp -r "$ROOT/game/tf/addons/sourcemod/configs/sf2" /tmp/configs
python3 "$ROOT/game/tests/slender-bosses.py" /tmp/configs
python3 "$ROOT/game/tests/slender-multi.py" /tmp/configs
bash "$ROOT/game/scripts/vendor.sh" fetch sourcemod /tmp/sm
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
SRC=$ROOT/game/server/plugins/slender/source PATCH=$ROOT/game/tests/slender-multi.patch
bash "$ROOT/game/scripts/fetch-sf2.sh"
if ! grep -q NPCGetCopyMaster $SRC/sf2/npc.sp; then
	[[ -f $PATCH ]] || die "the pinned commit does not have the fix"
	sed -i 's/\r$//' $SRC/sf2/npc.sp # the patch has plain line ends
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
for p in game/tests/slender-multi-test game/server/plugins/tf2attributes; do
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
rm -rf $SM/configs/sf2
cp -r /tmp/configs $SM/configs/sf2
cp /tmp/{nativevotes,tf2attributes,slender-multi-test}.smx $SM/plugins/
mkdir -p $SM/logs $TF/cfg/sourcemod
cat >$TF/cfg/server.cfg <<END
hostname "slender multi"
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
sf2_boss_profile_pack_default all
sf2_boss_main multi-plain
sf2_ignore_round_win_conditions 1
sf2_timelimit_default 90000
sf2_anticamping_enabled 0
sf2_player_afk_time 0
sf2_intro_enabled 0
sf2_gracetime 5
sf2_warmupround 0
sf2_specialround_forceenable 0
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
play() { # new or old: a server until both deaths are played
	say "two bosses with the $1 build"
	rm -f $SM/logs/*.log
	install -o tf2 -g tf2 -m 644 /tmp/$1/sf2.smx $SM/plugins/sf2.smx
	: >$LOG
	(cd $SRV && setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map koth_viaduct" /dev/null <$FIFO >>$LOG 2>&1) &
	local end=$((SECONDS + 60))
	until pgrep -x srcds_linux >/dev/null; do ((SECONDS < end)) || die "the server did not start"; sleep 1; done
	wait_for 120 'Slender multi test: ready' || die "the map did not start"
	echo 'sm plugins list' >&9
	wait_for 120 'Slender multi test: a place for the bot' || { printf 'status\n' >&9; sleep 3; die "no round with a bot in it"; }
	wait_for 180 'Slender multi test: done' || die "the bosses did not scare and catch the bot"
	echo quit >&9
	for _ in {1..30}; do pgrep -x srcds_linux >/dev/null || break; sleep 1; done
	pkill -9 -x srcds_linux || true
	smlog | sed -n 's/.*Slender multi test: //p' | tee "$OUT/$1-log.txt"
	smerrors | cut -c1-300 >"$OUT/$1-errors.txt"
	head -n 30 "$OUT/$1-errors.txt"
}
FAILED=0
check() { # new or old, start of the log line, what it is about
	if grep -q "^$2" "$OUT/$1-log.txt"; then echo "ok $1: $3"; else echo "FAILED $1: $3"; FAILED=1; fi
}

play old
play new
say "checks"
check old 'scare by the copy counts for the copy' "the build before the fix takes the copy for a boss of its own (#3269)"
check old 'death scene at the other boss' "the build before the fix shows the wrong place (#3270)"
check new 'scare by the copy counts for its boss' "a scare by a copy counts for its boss (#3269)"
check new 'static death counts for the static boss' "the static death counts for the boss that did it"
check new 'death scene at the static boss' "the death scene is at the boss that did it (#3270)"
if grep -E 'Exception reported|Invalid Handle' "$OUT/new-errors.txt" >/tmp/new-errors && ! grep -qE 'Exception reported|Invalid Handle' "$OUT/old-errors.txt"; then
	echo "FAILED new: script errors that the build before the fix does not have"; cat /tmp/new-errors; FAILED=1
fi
((FAILED == 0)) || die "see the checks"

say "PASSED"
cat >>"$GITHUB_STEP_SUMMARY" <<END
**Slender Fortress keeps several bosses apart** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r'))

- A scare by a copy counts for its boss, also after the first bosses of a map.
- With two bosses the static death scene is at the boss that did it.
- The build before the fix gets both wrong on the same server.
END
