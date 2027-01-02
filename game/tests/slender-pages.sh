#!/bin/bash
# Shows on a real TF2 server that a round of Slender Fortress ends once and in time: with Escape Tickets the last page of the
# last player wins the round, and it stays won (titantf/titan#3384). A round also ends when an admin takes the last player
# out of it (#3385), and while a person plays the bots take a quarter of the pages and never the last (#7068). The same server also runs the build before the fix, which has to get both wrong: else this test would
# prove nothing. .github/workflows/slender-pages.yml runs it as root on a throwaway GitHub-hosted runner, never on a live
# server.
#
#   slender-pages.sh <out dir>     gets the log lines of both runs
#
# A change to the fork that is not pinned yet is tested as slender-pages.patch next to this file. The map is not a Slender
# map: the test plugin gives it one page and an escape, and takes the page by the native of Slender Fortress.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FORK=$ROOT/game/server/plugins/slender/fork.env
BEFORE=c3a8ade771dcbdfebeb5525115ebeb5cf970ed91 # the commit before the fix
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

keep_source() { # fetch-sf2.sh keeps a source that fits its sums
	(cd $SRC && find . -type f ! -name .sha256 ! -name .commit -print0 | sort -z | xargs -0 sha256sum >/tmp/sums && mv /tmp/sums .sha256)
}

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/new /tmp/old
bash "$ROOT/game/scripts/vendor.sh" fetch sourcemod /tmp/sm
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
SRC=$ROOT/game/server/plugins/slender/source PATCH=$ROOT/game/tests/slender-pages.patch
bash "$ROOT/game/scripts/fetch-sf2.sh"
if ! grep -q 'g_PageCount == g_PageMax && !IsRoundEnding()' $SRC/sf2.sp; then
	[[ -f $PATCH ]] || die "the pinned commit does not have the fix"
	patch -d $SRC -p4 --no-backup-if-mismatch <"$PATCH" || die "the change does not fit the pinned commit"
	keep_source
fi
bash "$ROOT/game/scripts/compile-sf2.sh" $SPCOMP /tmp/new/sf2.smx || die "Slender Fortress does not compile"
# The bots' pages (#7068): the same build, but the bot in slender_test_person counts as a person.
mkdir -p /tmp/cap
sed -i 's/return IsFakeClient(client)$/return (IsFakeClient(client) \&\& client != FindConVar("slender_test_person").IntValue)/' $SRC/sf2/extras/bot_pages.sp
grep -q slender_test_person $SRC/sf2/extras/bot_pages.sp || die "the test person does not fit bot_pages.sp"
keep_source
bash "$ROOT/game/scripts/compile-sf2.sh" $SPCOMP /tmp/cap/sf2.smx || die "the build with a test person does not compile"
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
for p in game/tests/slender-pages-test game/tests/slender-botpages-test game/server/plugins/tf2attributes; do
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
cp /tmp/{nativevotes,tf2attributes}.smx $SM/plugins/
mkdir -p $SM/logs $TF/cfg/sourcemod
cat >$TF/cfg/server.cfg <<END
hostname "slender pages"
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
sf2_warmupround 0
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
play() { # old, new or cap, the test plugin, its first line: a server until the rounds are played
	say "the rounds with the $1 build"
	rm -rf $SM/logs/*.log $SM/logs/sf2 $SM/plugins/slender-*-test.smx
	install -o tf2 -g tf2 -m 644 /tmp/$2.smx $SM/plugins/
	install -o tf2 -g tf2 -m 644 /tmp/$1/sf2.smx $SM/plugins/sf2.smx
	: >$LOG
	(cd $SRV && setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map koth_viaduct" /dev/null <$FIFO >>$LOG 2>&1) &
	local end=$((SECONDS + 60))
	until pgrep -x srcds_linux >/dev/null; do ((SECONDS < end)) || die "the server did not start"; sleep 1; done
	wait_for 120 'Slender pages test: ready' || die "the map did not start"
	echo 'sm plugins list' >&9
	wait_for 150 "Slender pages test: $3" || { printf 'status\nsf2_difficulty\n' >&9; sleep 3; die "no round for the $1 build"; }
	wait_for 120 'Slender pages test: done' || { printf 'status\n' >&9; sleep 3; die "no round after it, or nobody in it"; }
	echo quit >&9
	for _ in {1..30}; do pgrep -x srcds_linux >/dev/null || break; sleep 1; done
	pkill -9 -x srcds_linux || true
	smlog | sed -n 's/.*Slender pages test: //p' | tee "$OUT/$1-log.txt"
	smerrors | cut -c1-300 >"$OUT/$1-errors.txt"
	head -n 30 "$OUT/$1-errors.txt"
}
FAILED=0
check() { # new or old, a whole log line, what it is about
	if grep -qxE "$2" "$OUT/$1-log.txt"; then echo "ok $1: $3"; else echo "FAILED $1: $3"; FAILED=1; fi
}

play old slender-pages-test 'tickets: the last page'
play new slender-pages-test 'tickets: the last page'
play cap slender-botpages-test 'cap: '
cat $SM/logs/sf2/*.log | tr -d '\r' | sed -n 's/^L [^-]* - [0-9:]*: //p' | tee "$OUT/cap-sf2.txt" | grep -i 'bot' || true
say "checks" # the rounds: 3 active, 4 escape, 5 outro; the teams: 2 RED, 3 BLU
for b in old new; do
	check $b 'tickets: the last page is taken, escaped: 1' "the last page lets the player escape"
	check $b 'tickets: team 2 wins' "RED wins with it"
	check $b 'plain: round from 3 to 4' "without the tickets the last page starts the escape"
	check $b 'plain: 3 seconds later the round is at 4' "and the escape goes on"
done
check old 'tickets: round from 5 to 4' "the build before the fix goes back to the escape after the win (#3384)"
check old 'plain: out of the round: 1, 5 seconds later the round is at 4' "the build before the fix goes on with nobody in the round (#3385)"
check new 'tickets: 3 seconds later the round is at 5' "the round stays won (#3384)"
if grep -qx 'tickets: round from 5 to 4' "$OUT/new-log.txt"; then echo "FAILED new: back to the escape after the win (#3384)"; FAILED=1; fi
check new 'plain: team 3 wins' "BLU wins when the last player is taken out (#3385)"
check new 'plain: out of the round: 1, 5 seconds later the round is at 5' "and the round is over (#3385)"
check cap 'cap: the bot tries 3 of 8 pages and gets 2' "the bots take a quarter of the pages (#7068)"
check cap 'cap: the person tries 5 and gets 5' "a person takes as many as they find"
check cap 'cap: the bot tries the last one and gets 0' "the last page is for a person"
check cap 'cap: the person is out: 1, the bot tries the last one and gets 1' "with only bots left a bot takes the last page"
grep -q 'Bots leave the other pages to the players: 2 of 8' "$OUT/cap-sf2.txt" || { echo "FAILED cap: no line in logs/sf2"; FAILED=1; }
if grep -E 'Exception reported|Invalid Handle' "$OUT/cap-errors.txt"; then echo "FAILED cap: script errors"; FAILED=1; fi
if grep -E 'Exception reported|Invalid Handle' "$OUT/new-errors.txt" >/tmp/new-errors && ! grep -qE 'Exception reported|Invalid Handle' "$OUT/old-errors.txt"; then
	echo "FAILED new: script errors that the build before the fix does not have"; cat /tmp/new-errors; FAILED=1
fi
((FAILED == 0)) || die "see the checks"

say "PASSED"
cat >>"$GITHUB_STEP_SUMMARY" <<END
**A Slender Fortress round ends once and in time** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r'))

- With Escape Tickets the last page of the last player wins the round, and it stays won.
- The round ends when an admin takes the last player out of it.
- The build before the fix gets both wrong on the same server.
- While a person plays the bots take 2 of 8 pages and never the last one; with only bots left they take it.
END
