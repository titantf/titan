#!/bin/bash
# Shows on a real TF2 server which bosses of Slender Fortress can hit a player (titantf/titan#2604). The same server also
# plays the boss files from before the fix, which have to fail: else this test would prove nothing.
# .github/workflows/slender-bosses.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   slender-bosses.sh <out dir>     gets the log lines of both runs
#
# The bosses are played with a model of TF2 itself and without a kill radius or static (slender-bosses.py), as the runner has none of
# their own files. So how they look and sound is not shown here.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FORK=$ROOT/game/server/plugins/slender/fork.env
BEFORE=665d9c4cfc9264eb153ddee553cebd7c24392812 # the commit before the fix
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
CONFIGS=game/tf/addons/sourcemod/configs/sf2
cp -r "$ROOT/$CONFIGS" /tmp/new/
git init -q /tmp/before
git -C /tmp/before fetch -q --depth 1 https://github.com/titantf/titan.git $BEFORE
git -C /tmp/before checkout -q FETCH_HEAD -- $CONFIGS
cp -r /tmp/before/$CONFIGS /tmp/old/
python3 "$ROOT/game/tests/slender-bosses.py" /tmp/old/sf2
python3 "$ROOT/game/tests/slender-bosses.py" /tmp/new/sf2
bash "$ROOT/game/scripts/vendor.sh" fetch sourcemod /tmp/sm
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
bash "$ROOT/game/scripts/compile-sf2.sh" $SPCOMP /tmp/sf2.smx || die "Slender Fortress does not compile"
git init -q /tmp/nativevotes
git -C /tmp/nativevotes fetch -q --depth 1 https://github.com/sapphonie/sourcemod-nativevotes-updated.git $NATIVEVOTES
git -C /tmp/nativevotes checkout -q FETCH_HEAD
(cd /tmp/nativevotes/addons/sourcemod/scripting && $SPCOMP nativevotes.sp -i/tmp/sm/addons/sourcemod/scripting/include -v0 -o/tmp/nativevotes.smx) || die "NativeVotes does not compile"
for p in game/tests/slender-bosses-test game/server/plugins/tf2attributes; do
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
cp /tmp/{sf2,nativevotes,tf2attributes,slender-bosses-test}.smx $SM/plugins/
mkdir -p $SM/logs $TF/cfg/sourcemod
cat >$TF/cfg/server.cfg <<END
hostname "slender bosses"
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
sf2_boss_main core-slenderman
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
play() { # new or old: a server that plays every boss
	say "the bosses with the $1 files"
	rm -f $SM/logs/*.log
	rm -rf $SM/configs/sf2
	cp -r /tmp/$1/sf2 $SM/configs/
	cp /tmp/$1/slow.txt $SM/configs/slender-slow.txt
	chown -R tf2:tf2 $SM/configs/{sf2,slender-slow.txt}
	: >$LOG
	(cd $SRV && setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map koth_viaduct" /dev/null <$FIFO >>$LOG 2>&1) &
	local end=$((SECONDS + 60))
	until pgrep -x srcds_linux >/dev/null; do ((SECONDS < end)) || die "the server did not start"; sleep 1; done
	wait_for 240 'Slender bosses test: ready' || die "the map did not start"
	echo 'sm plugins list' >&9
	wait_for 240 'Slender bosses test: [0-9]+ bosses' || { printf 'status\n' >&9; sleep 3; die "no round with a bot in it"; }
	wait_for 1800 'Slender bosses test: (done|no bot is left)' || die "not all bosses were played"
	smlog | grep 'Slender bosses test: done' >/dev/null || die "no bot is left"
	echo quit >&9
	for _ in {1..30}; do pgrep -x srcds_linux >/dev/null || break; sleep 1; done
	pkill -9 -x srcds_linux || true
	smlog | sed -n 's/.*Slender bosses test: //p' >"$OUT/$1-log.txt"
	smerrors | cut -c1-300 >"$OUT/$1-errors.txt"
	grep -vE '^boss .* pass ' "$OUT/$1-log.txt"
	head -n 30 "$OUT/$1-errors.txt"
}
played() { grep -oP '^boss \K\S+(?= pass 1)' "$OUT/$1-log.txt" | sort -u; }
hit() { sed -nE 's/^boss (\S+) pass .* hits [1-9][0-9]*$/\1/p' "$OUT/$1-log.txt" | sort -u; }

play old
play new
# The others kill by touch or static, or are blind decoys.
export LC_ALL=C
sort -u /tmp/new/must.txt >/tmp/must
only() { comm -12 /tmp/must -; }
MUST=$(wc -l </tmp/must)
ALL=$(played new | only | wc -l) OLD=$(hit old | only | wc -l) NEW=$(hit new | only | wc -l)
MISS=$(comm -23 <(played new | only) <(hit new))
echo "of $MUST bosses with attacks $ALL were played: $OLD hit with the old files and $NEW with the new ones; not:"
echo "$MISS"
SLOW=$(sed -nE 's/^boss (\S+) pass .* slowed [1-9][0-9]* hits [0-9]+$/\1/p' "$OUT/new-log.txt" | sort -u)
NOSLOW=$(comm -23 /tmp/new/slow.txt <(echo "$SLOW"))
echo "bosses that slow the player with an electric hit: $(echo $(</tmp/new/slow.txt)); not: $NOSLOW"
[[ -s /tmp/new/slow.txt && -z $NOSLOW ]] || die "an electric hit does not slow the player: $NOSLOW"
((MUST >= 100)) || die "only $MUST bosses have attacks"
((ALL >= MUST * 9 / 10)) || die "only $ALL of $MUST bosses with attacks were played"
((OLD < ALL / 2)) || die "the old files hit as well, so this test does not see the fault"
((NEW > ALL * 9 / 10)) || die "too many bosses do not hit"

say "PASSED"
cat >>"$GITHUB_STEP_SUMMARY" <<END
**Slender Fortress bosses hit a player** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r'))

- $NEW of $ALL bosses that kill with attacks hit a bot that stands still. With the files from before the fix: $OLD.
- No hit: $(echo $MISS)
- Slowed the bot with an electric hit: $(echo $(</tmp/new/slow.txt))
END
