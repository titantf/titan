#!/bin/bash
# Plays the Slender Fortress maps of the vote on a real TF2 server, with the map settings, boss packs, boss models and
# navigation meshes that the live servers use: a round with bots on each map, from the start to the win. Or a round of
# every special round on one map. .github/workflows/slender-maps.yml runs it as root on a throwaway GitHub-hosted
# runner, never on a live server.
#
#   slender-maps.sh maps <part>/<parts> <out dir> ["<map> <map>"]     the maps of the vote, or only these
#   slender-maps.sh special <first>-<last> <out dir> [<map>]          the special rounds, by number (sf2.inc)
#   slender-maps.sh rewards 1 <out dir> [<map>]                       what two rounds pay and count for (slender-rewards-test.sp)
#   slender-maps.sh flee 1 <out dir> [<map>]                          do the bots run from a boss (slender-flee-test.sp)
#
# But for flee, the bots stand still and the test takes the pages and the exit for them, so this does not show how a map plays, looks
# or sounds, or whether a player can walk to every page.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
KIND=$1 PART=$2 OUT=$3 ONLY=${4:-}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
NATIVEVOTES=6d7b84e3bbe87d9b436f356b5ac52e9b869eb171 # of sapphonie/sourcemod-nativevotes-updated (GPL-3.0)
FASTDL=https://zeus.titan.tf/tf
FIFO=/run/slender-console LOG=/var/log/srcds.log
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
smerrors() { cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' || true; }
scrub() { sed -E 's/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/x.x.x.x/g'; } # the artifact is public
die() { echo "FAILED: $*"; smlog | scrub | tail -n 40; smerrors | scrub | tail -n 40; scrub <"$LOG" 2>/dev/null | tail -n 40 || true; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

case $KIND in
maps)
	[[ $PART =~ ^([1-9])/([1-9])$ ]] || die "the part is a number, / and how many parts there are"
	FROM=0 TO=0
	mapfile -t MAPS < <(sed -n '/"Slender Fortress"/,/^    }/p' "$ROOT/game/custom/hub/umc_mapcycle.txt" | tr -d '\r' | grep -oE 'slender_[a-z0-9_]+' |
		awk -v part="${BASH_REMATCH[1]}" -v parts="${BASH_REMATCH[2]}" 'NR % parts == part % parts')
	[[ -z $ONLY ]] || read -ra MAPS <<<"$ONLY"
	;;
special)
	[[ $PART =~ ^([0-9]+)-([0-9]+)$ ]] || die "the special rounds are two numbers with - between them"
	FROM=${BASH_REMATCH[1]} TO=${BASH_REMATCH[2]}
	MAPS=("${ONLY%% *}")
	[[ -n $ONLY ]] || MAPS=(slender_mansion_b3b)
	;;
rewards | flee)
	FROM=0 TO=0
	MAPS=("${ONLY%% *}")
	[[ -n $ONLY ]] || MAPS=(slender_mansion_b3b)
	;;
*) die "maps, special, rewards or flee" ;;
esac
((${#MAPS[@]} > 0)) || die "no maps"
for m in "${MAPS[@]}"; do [[ $m =~ ^slender_[a-z0-9_]+$ ]] || die "not a map name: $m"; done
echo "${MAPS[*]}"

pinned() { # url, sha256, folder
	curl -fsSL --retry 3 --max-time 120 -o /tmp/pinned.tar.gz "$1"
	echo "$2  /tmp/pinned.tar.gz" | sha256sum -c --quiet || die "$1 is not the pinned file"
	mkdir -p "$3"; tar -xzf /tmp/pinned.tar.gz -C "$3"
}
fastdl() { # path below tf/, file
	curl -fsSL --retry 3 --max-time 600 -A "Half-Life 2" "$FASTDL/$1.bz2" | bzip2 -dc >"$2"
}

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/smx
bash "$ROOT/game/scripts/vendor.sh" fetch sourcemod /tmp/sm
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
bash "$ROOT/game/scripts/compile-sf2.sh" $SPCOMP /tmp/smx/sf2.smx || die "Slender Fortress does not compile"
git init -q /tmp/nativevotes
git -C /tmp/nativevotes fetch -q --depth 1 https://github.com/sapphonie/sourcemod-nativevotes-updated.git $NATIVEVOTES
git -C /tmp/nativevotes checkout -q FETCH_HEAD
(cd /tmp/nativevotes/addons/sourcemod/scripting && $SPCOMP nativevotes.sp -i/tmp/sm/addons/sourcemod/scripting/include -v0 -o/tmp/smx/nativevotes.smx) || die "NativeVotes does not compile"
for p in game/tests/slender-maps-test game/server/plugins/tf2attributes game/server/plugins/titan-mapconfigs; do
	(cd /tmp && $SPCOMP "$ROOT/$p.sp" -i/tmp/sm/addons/sourcemod/scripting/include -i"$ROOT/game/tf/addons/sourcemod/scripting/include" -o"/tmp/smx/$(basename $p).smx") || die "$p does not compile"
done
if [[ $KIND == rewards ]]; then
	# A bot named "Person..." is a player here, and what it is paid goes into the log, as there is no website to pay it to.
	S=$ROOT/game/tf/addons/sourcemod/scripting
	for_test() { # file, text, what stands there in the test
		grep -qF "$2" "$S/$1" || die "$1 has no \"$2\" any more"
		python3 -c 'import sys; f, a, b = sys.argv[1:]; t = open(f, encoding="utf-8").read(); open(f, "w", encoding="utf-8").write(t.replace(a, b))' "$S/$1" "$2" "$3"
	}
	for_test titan-economy/globals.sp 'return Titan_IsValidClient(client, false);' \
		'char testName[8]; return Titan_IsValidClient(client, false) || (Titan_IsValidClient(client) && GetClientName(client, testName, sizeof(testName)) && strncmp(testName, "Person", 6) == 0);'
	# TF2 has no connection time for a bot, and asking for it stops the payment half way.
	for_test titan-economy/supercharge.sp 'float connected = GetClientTime(client);' 'float connected = 60.0;'
	for_test titan-economy/boosts.sp 'TitanSupercharge_Seconds(GetClientTime(client),' 'TitanSupercharge_Seconds(60.0,'
	for_test titan-economy/awards.sp 'TitanAPI_AddCounter(client, key, baseMilli);' 'LogMessage("Slender maps test: rewards: paid %N %s %d", client, key, baseMilli);'
	export SPCOMP SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include
	bash "$ROOT/game/scripts/compile.sh" --out /tmp/smx titan-modes.sp titan-api.sp titan-economy.sp >/tmp/compile.log 2>&1 &&
		bash "$ROOT/game/scripts/compile.sh" --out /tmp/smx --define TITAN_BOTTEST titan-law.sp >>/tmp/compile.log 2>&1 || { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
	(cd /tmp && $SPCOMP "$ROOT/game/tests/slender-rewards-test.sp" -i$SM_INCLUDE -o/tmp/smx/slender-rewards-test.smx) || die "slender-rewards-test does not compile"
fi
if [[ $KIND == flee ]]; then
	export SPCOMP SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include
	bash "$ROOT/game/scripts/compile.sh" --out /tmp/smx titan-modes.sp titan-api.sp titan-autoplay.sp >/tmp/compile.log 2>&1 || { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
	(cd /tmp && $SPCOMP "$ROOT/game/tests/slender-flee-test.sp" -i$SM_INCLUDE -o/tmp/smx/slender-flee-test.smx) || die "slender-flee-test does not compile"
fi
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
mkdir -p $SM/logs $SM/plugins/disabled/slender $TF/cfg/sourcemod
cp /tmp/smx/{nativevotes,tf2attributes,titan-mapconfigs}.smx $SM/plugins/
cp /tmp/smx/{sf2,slender-maps-test}.smx $SM/plugins/disabled/slender/
cp -r "$ROOT/game/custom/hub/map-cfg" $TF/cfg/sourcemod/map-cfg
cat >$TF/cfg/server.cfg <<END
hostname "slender maps"
sv_lan 1
mp_timelimit 0
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
mp_waitingforplayers_time 1
tf_bot_join_after_player 0
mp_idledealmethod 0
tf_forced_holiday 2
log on
END
# What only makes the test shorter, after the settings of the live servers.
C=$TF/cfg/sourcemod/map-cfg
cat >>$C/slender/slender_.cfg <<END

sm_cvar mp_waitingforplayers_time 1
sm_cvar mp_bonusroundtime 5
tf_bot_quota 0
tf_bot_quota_mode normal
sf2_intro_enabled 0
sf2_gracetime 5
sf2_warmupround 0
sf2_specialround_interval 0
sf2_player_afk_time 0
sf2_anticamping_enabled 0
sm plugins load disabled/slender/slender-maps-test
slender_maps_special_from $FROM
slender_maps_special_to $TO
END
if [[ $KIND == rewards ]]; then
	bash "$ROOT/game/scripts/vendor.sh" fetch ripext $TF
	cp -r "$ROOT/game/tf/addons/sourcemod/gamedata/." $SM/gamedata/
	mkdir -p $SM/configs/titan
	cp -r "$ROOT/game/tf/addons/sourcemod/configs/titan/modes" $SM/configs/titan/
	cp /tmp/smx/{titan-modes,titan-api,titan-economy,titan-law}.smx $SM/plugins/
	cp /tmp/smx/slender-rewards-test.smx $SM/plugins/disabled/slender/
	sed -i -e 's#slender/slender-maps-test#slender/slender-rewards-test#' -e '/^slender_maps_special_/d' $C/slender/slender_.cfg
fi
if [[ $KIND == flee ]]; then
	bash "$ROOT/game/scripts/vendor.sh" fetch ripext $TF
	cp -r "$ROOT/game/tf/addons/sourcemod/gamedata/." $SM/gamedata/
	mkdir -p $SM/configs/titan
	cp -r "$ROOT/game/tf/addons/sourcemod/configs/titan/modes" $SM/configs/titan/
	cp /tmp/smx/{titan-modes,titan-api,titan-autoplay}.smx $SM/plugins/
	cp /tmp/smx/slender-flee-test.smx $SM/plugins/disabled/slender/
	sed -i -e 's#slender/slender-maps-test#slender/slender-flee-test#' -e '/^slender_maps_special_/d' $C/slender/slender_.cfg
	printf 'sf2_ignore_round_win_conditions 1\nsf2_timelimit_default 90000\n' >>$C/slender/slender_.cfg
fi
sed -i '1i sm plugins unload disabled/slender/slender-maps-test' $C/unload_gamemodes.cfg

say "the boss files and the maps"
grep -v '^#' "$ROOT/game/server/slender-files.txt" | tr -d '\r' | cut -f3 >/tmp/files
export FASTDL TF
xargs -P 8 -I{} bash -c 'f="$TF/$1"; mkdir -p "${f%/*}"; curl -fsSL --retry 3 --max-time 120 -A "Half-Life 2" "$FASTDL/$1.bz2" | bzip2 -dc >"$f"' _ {} </tmp/files || true
BAD=$(while IFS=$'\t' read -r sha _ p; do
	[[ $(git hash-object --no-filters "$TF/$p" 2>/dev/null) == "$sha" ]] || echo "$p"
done < <(grep -v '^#' "$ROOT/game/server/slender-files.txt" | tr -d '\r'))
[[ -z $BAD ]] || die "boss files that are missing or not the right ones: $BAD"
for m in "${MAPS[@]}"; do
	fastdl "maps/$m.bsp" "$TF/maps/$m.bsp" || die "$m is not on the FastDL"
	[[ -s $TF/maps/$m.nav ]] || fastdl "maps/$m.nav" "$TF/maps/$m.nav" || { rm -f "$TF/maps/$m.nav"; echo "$m has no navigation mesh on the FastDL"; }
done
chown -R tf2:tf2 $TF/addons $TF/cfg $TF/maps $TF/models $TF/materials $TF/sound
df -h / | tail -n 1

alive() { pgrep -x srcds_linux >/dev/null; }
start() { # map
	rm -f $FIFO; mkfifo $FIFO; exec 9<>$FIFO
	(cd $SRV && setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $1" /dev/null <$FIFO >>$LOG 2>&1) &
	for _ in {1..60}; do alive && return; sleep 1; done
	die "the server did not start"
}
stop() {
	alive && echo quit >&9
	for _ in {1..20}; do alive || break; sleep 1; done
	pkill -KILL -x srcds_linux || true
}
wait_done() { # seconds, name in the log lines; 1 is too late, 2 is a server that stopped
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		smlog | grep -E "Slender maps test: $2: done" >/dev/null && return 0
		alive || return 2
		sleep 1
	done
	return 1
}

: >$LOG
for m in "${MAPS[@]}"; do
	say "$m"
	rm -f $SM/logs/*.log
	LINE=$(wc -l <$LOG) BEGIN=$SECONDS
	if alive; then echo "changelevel $m" >&9; else start "$m"; fi
	case $KIND in
	maps) LIMIT=540 LAST=$m ;;
	special) LIMIT=$(((TO - FROM + 1) * 150 + 180)) LAST=special_$TO ;;
	flee) LIMIT=480 LAST=flee ;;
	rewards)
		LIMIT=400 LAST=rewards
		for _ in {1..240}; do smlog | grep -F 'Slender maps test: rewards: ready' >/dev/null && break; sleep 1; done
		sleep 5
		for who in "soldier PersonA" "pyro PersonB" "sniper PersonC" "medic BotOne"; do echo "tf_bot_add 1 ${who% *} red normal ${who#* } noquota" >&9; sleep 1; done
		;;
	esac
	RESULT=done
	wait_done $LIMIT "$LAST" || { [[ $? == 2 ]] && RESULT=stopped || RESULT=late; }
	if [[ $RESULT == late ]]; then printf 'status\nsm plugins list\n' >&9; sleep 3; fi
	smlog | scrub | sed -n 's/.*Slender maps test: //p' >"$OUT/$m.txt"
	[[ $KIND != flee ]] || smlog | scrub | grep -E 'autoplay (ready|mode)|slender bots: ' >>"$OUT/$m.txt" || true
	echo "$m: server $RESULT after $((SECONDS - BEGIN)) seconds" >>"$OUT/$m.txt"
	smerrors | scrub | cut -c1-300 >"$OUT/$m.errors.txt"
	tail -n +$((LINE + 1)) $LOG | tr -d '\r' | scrub >"$OUT/$m.console.txt"
	cat "$OUT/$m.txt"; grep -E 'Exception reported' "$OUT/$m.errors.txt" | sort | uniq -c | head -n 10 || true
	[[ $RESULT == done ]] || stop # the next map gets a new server
done
stop

say "result"
if [[ $KIND == rewards ]]; then
	grep 'Exception reported' "$OUT/${MAPS[0]}.errors.txt" | cut -c1-200 | sort | uniq -c || true
	python3 "$ROOT/game/tests/slender-rewards.py" "$OUT/${MAPS[0]}.txt"
	exit
fi
if [[ $KIND == flee ]]; then
	python3 "$ROOT/game/tests/slender-flee.py" "$OUT/${MAPS[0]}.txt"
	exit
fi
python3 "$ROOT/game/tests/slender-maps.py" "$OUT" "$KIND" "$PART" "$(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')"
