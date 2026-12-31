#!/bin/bash
# Plays every map of the Multi-Mod map vote on a real TF2 server (titantf/titan#6320): does it load, does its mode start a
# round and end it, does the change to the next map work, how long does the server stand still, which plugins write errors.
# .github/workflows/map-pools.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   map-pools.sh <part>/<parts> <out dir> ["<vote group>, <vote group>" or "<map> <map>"]
#
# game/server/setup.sh installs the server with the settings of the live Multi-Mod server, as plugin-cost.sh does it. The
# maps of one part come in a mixed but fixed order, so the server goes from mode to mode as after a map vote. For each map:
#   load     changelevel, and the map's own config (game/custom/hub/map-cfg)
#   start    12 bots, and a round that starts
#   end      in arena rules RED dies and the mode has to end the round by itself; elsewhere the round is ended for it
#   again    the next round starts
# A server that stops or hangs is started again and the map gets a second try, so the report tells a map that always
# crashes from a change that crashed once. report.py makes the table.
#
# Mode plugins that only the live servers have come from their authors where those published them (builds.tsv); the report
# names the rest. Not here either: players, and how a map plays: bots without a navigation mesh stand still.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
PART=$1 OUT=$2 ONLY=${3:-}
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
HERE=$ROOT/game/tests/map-pools
FIFO=/run/pools-console LOG=/var/log/srcds-pools.log WORK=/tmp/map-pools R=/srv/titan API_PORT=27480 PID=
BASE=cp_dustbowl SLOTS=32 LAST_MAP=$((95 * 60)) # no new map after this; the job has 120 minutes
NATIVEVOTES=6d7b84e3bbe87d9b436f356b5ac52e9b869eb171 # of sapphonie/sourcemod-nativevotes-updated (GPL-3.0)
FASTDL=https://zeus.titan.tf/tf
mkdir -p "$OUT" $WORK/bin
say() { echo; echo "=== $*"; }
scrub() { sed -E 's/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/x.x.x.x/g'; } # the artifact is public
die() { echo "FAILED: $*"; tail -n 60 $LOG 2>/dev/null | scrub || true; tail -n 30 $R/setup.log 2>/dev/null || true; chmod -R a+rX "$OUT"; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod

python3 "$HERE/report.py" list "$ROOT/game/custom/hub/umc_mapcycle.txt" "$PART" "$ONLY" >"$OUT/maps.tsv" || die "no such part, group or map"
mapfile -t MAPS < <(cut -f1 "$OUT/maps.tsv")
echo "${#MAPS[@]} maps: ${MAPS[*]}"

say "the test plugin" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p $WORK/compiler
bash "$ROOT/game/scripts/vendor.sh" fetch compiler $WORK/compiler
SPCOMP=$WORK/compiler/addons/sourcemod/scripting/spcomp64
(cd $WORK && $SPCOMP "$HERE/map-pools-probe.sp" -i"${SPCOMP%/*}/include" -o$WORK/map-pools-probe.smx) || die "the test plugin does not compile"
git init -q $WORK/nativevotes
git -C $WORK/nativevotes fetch -q --depth 1 https://github.com/sapphonie/sourcemod-nativevotes-updated.git $NATIVEVOTES
git -C $WORK/nativevotes checkout -q FETCH_HEAD
(cd $WORK/nativevotes/addons/sourcemod/scripting && $SPCOMP nativevotes.sp -i"${SPCOMP%/*}/include" -v0 -o$WORK/nativevotes.smx) || die "NativeVotes does not compile"

tf2_server binutils bzip2 iptables gdb

say "game/server/setup.sh"
systemctl stop cron 2>/dev/null || true # setup writes cron jobs and units: none of them may run here
mkdir -p $R/secrets /etc/titan
printf '#!/bin/sh\nexit 0\n' >$WORK/bin/systemctl # "titan-tf2 runs", so with --no-restart setup starts nothing
chmod 755 $WORK/bin/systemctl
cp -a "$ROOT" $R/src; chown -R root:root $R/src
echo "gs_$(tr -dc a-f0-9 </proc/sys/kernel/random/uuid)" >$R/secrets/api-token # made up, for the stand-in
# The two lists of plugin-cost.sh, which has the settings of the live servers.
STOCK=$(sed -n 's/^STOCK="\(.*\)"$/\1/p' "$ROOT/game/tests/plugin-cost.sh")
HUB=$(sed -n 's/^\tHUB="\(unrestricted_fov .*\)"$/\1/p' "$ROOT/game/tests/plugin-cost.sh")
[[ -n $STOCK && -n $HUB ]] || die "plugin-cost.sh has no lists of plugins any more"
{
	printf 'TITAN_HOSTNAME="map pools"\nTITAN_MAP=%s\nTITAN_MAXPLAYERS=%s\nTITAN_MODE=x1000\nTITAN_GAMEMODES=1\nTITAN_CBASENPC=1\n' $BASE $SLOTS
	printf 'TITAN_PLUGINS="%s"\n' "$(grep -E '^titan-[a-z0-9-]+\.sp' "$ROOT/game/plugins.txt" | sed 's/\.sp.*//' | grep -vx titan-hire | tr '\n' ' ')"
	printf 'TITAN_SM_STOCK="%s"\nTITAN_HUB_PLUGINS="%s"\nTITAN_API_URL=http://127.0.0.1:%s\n' "$STOCK" "$HUB" $API_PORT
	printf 'TITAN_UMC_FILE=%s/no-umc-check\nTITAN_PLACE=DE\nTITAN_MIN_FREE_PCT=1\n' $WORK
} >/etc/titan/server.env
echo $BASE >/etc/titan/mapcycle.txt
PATH=$WORK/bin:$PATH TITAN_SETUP_INNER=1 timeout -k 30 2400 bash $R/src/game/server/setup.sh --no-restart || die "setup.sh did not finish"
rm -rf /etc/cron.d/titan-* /etc/systemd/system/titan-*
scrub <$R/setup.log >"$OUT/setup.log"
sed -i 's/"allow_insecure"\t"0"/"allow_insecure"\t"1"/' $SM/configs/titan/api.cfg
grep -q '"allow_insecure"."1"' $SM/configs/titan/api.cfg || die "the stand-in API is not set"
{ # Workshop maps need Steam, so the server is on the internet, with a password nobody knows
	echo "sv_password \"$(openssl rand -hex 12)\""
	printf 'sv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_timelimit 0\nmp_idledealmethod 0\nmp_autoteambalance 0\ntf_bot_auto_vacate 0\ntf_bot_join_after_player 0\nlog on\nsv_logecho 1\n'
} >$TF/cfg/map-pools.cfg
echo 'exec map-pools.cfg' >>$TF/cfg/server.cfg
cp $WORK/{nativevotes,map-pools-probe}.smx $SM/plugins/
python3 "$HERE/builds.py" "$HERE/builds.tsv" $SM $WORK "$SPCOMP" "$ROOT/game/tf/addons/sourcemod/scripting/include" | tee "$OUT/builds.txt"
mkdir -p $SM/logs
# Nothing here reaches a live service: the API is a stand-in, and the site's names lead to this machine.
echo '127.0.0.1 titan.tf www.titan.tf api.titan.tf' >>/etc/hosts
python3 "$ROOT/game/tests/plugin-cost/api.py" $API_PORT $WORK/requests.log >/dev/null 2>&1 &
(cd / && exec runuser -u tf2 -- python3 $R/bin/mapfetch.py serve) >/dev/null 2>&1 & # the map helper our plugins ask

say "the maps"
fastdl() { # map: the file players get too
	[[ ! -s $TF/maps/$1.bsp ]] || return 0
	curl -fsSL --retry 3 --max-time 900 -A "Half-Life 2" -o "$WORK/$1.bz2" "$FASTDL/maps/$1.bsp.bz2" && bzip2 -dc "$WORK/$1.bz2" >"$WORK/$1.bsp" && mv "$WORK/$1.bsp" "$TF/maps/$1.bsp" || echo "$1" >>$WORK/no-file
	rm -f "$WORK/$1.bz2" "$WORK/$1.bsp"
	[[ -s $TF/maps/$1.nav ]] || curl -fsSL --max-time 120 -A "Half-Life 2" "$FASTDL/maps/$1.nav.bz2" 2>/dev/null | bzip2 -dc >"$TF/maps/$1.nav" 2>/dev/null || rm -f "$TF/maps/$1.nav"
}
export -f fastdl; export TF WORK FASTDL
touch $WORK/no-file
printf '%s\n' "${MAPS[@]}" | grep -v '^workshop_' | xargs -r -P 6 -I{} bash -c 'fastdl "$1"' _ {} || true
steamcmd=(+force_install_dir $SRV +login anonymous) IDS=()
for m in "${MAPS[@]}"; do [[ $m != workshop_* ]] || { IDS+=("${m#workshop_}"); steamcmd+=(+workshop_download_item 440 "${m#workshop_}"); }; done
if ((${#IDS[@]})); then
	for _ in 1 2; do as_tf2 timeout -k 15 900 $T/steamcmd/steamcmd.sh "${steamcmd[@]}" +quit >$WORK/workshop.log 2>&1 || true; done
	grep -iE 'success|error' $WORK/workshop.log | tail -n 60 || true
fi
sort -u $WORK/no-file | tee "$OUT/no-file.txt"
chown -R tf2:tf2 $TF/addons $TF/cfg $TF/maps
df -h / | tail -n 1

ulimit -c unlimited
echo "$WORK/core" >/proc/sys/kernel/core_pattern; echo 0 >/proc/sys/kernel/core_uses_pid; echo 1 >/proc/sys/fs/suid_dumpable; chmod 777 $WORK
MARK=0
send() { echo "$1" >&9; }
alive() { [[ -n $PID && -d /proc/$PID ]] && ! grep -q '^State:.*Z' /proc/$PID/status 2>/dev/null; }
mark() { MARK=$(wc -l <$LOG); }
since() { tail -n +$((MARK + 1)) $LOG | tr -d '\r'; }
wait_new() { # seconds, regex in the console since mark: 1 is too late, 2 is a server that stopped
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		since | grep -E "$2" >/dev/null && return 0
		alive || return 2
		sleep 1
	done
	return 1
}
start() {
	local i
	rm -f $FIFO; mkfifo $FIFO; exec 9<>$FIFO
	mark; PID=
	(cd $SRV && setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -nobreakpad -insecure -port 27015 +clientport 27005 +tv_enable 0 +ip 0.0.0.0 +sv_lan 0 +maxplayers $SLOTS +servercfgfile server.cfg +mapcyclefile mapcycle.txt +map $BASE" /dev/null <$FIFO >>$LOG 2>&1 9>&- &)
	for i in {1..30}; do PID=$(pgrep -x srcds_linux | head -n 1) && [[ -n $PID ]] && break; sleep 1; done
	[[ -n $PID ]] || die "the server did not start"
	wait_new 300 "MPP MAP $BASE" || die "$BASE did not start"
	sleep 10
	send 'sm plugins list'; send 'sm exts list'; sleep 3
	[[ -s $OUT/plugins.txt ]] || since | scrub >"$OUT/plugins.txt"
}
stop() {
	! alive || send quit
	for _ in {1..15}; do pgrep -x srcds_linux >/dev/null || break; sleep 1; done
	pkill -9 -x srcds_linux || true
	sleep 2; PID=
}
stack() { # map: where it crashed
	local i
	for i in {1..40}; do pgrep -x srcds_linux >/dev/null || break; sleep 1; done # it writes the core first
	[[ ! -s $WORK/core ]] || timeout -k 10 180 gdb -batch -ex 'bt 40' -ex 'info sharedlibrary' $SRV/srcds_linux $WORK/core 2>&1 | scrub >"$OUT/$1.stack.txt" || true
	rm -f $WORK/core
}
note() { echo "$1" >&2; send "mpp_note $1"; RESULT+=("$1"); }

play() { # map; RESULT gets what happened. 1: the server has to start again
	local map=$1 name=$1 i classes=(scout soldier pyro demoman heavyweapons engineer medic sniper spy soldier pyro scout) side gone
	RESULT=()
	mark
	if [[ $map == workshop_* ]]; then
		name=workshop/${map#workshop_}
		send "tf_workshop_map_sync ${map#workshop_}"
		for i in {1..60}; do [[ -z $(find $SRV/steamapps/workshop/content/440/${map#workshop_} -iname '*.bsp' -print -quit 2>/dev/null) ]] || break; sleep 1; done
		sleep 3
	elif [[ ! -s $TF/maps/$map.bsp ]]; then note no-file; return 0; fi
	send "mpp_change"; send "changelevel $name"
	wait_new 120 "MPP MAP .*${map#workshop_}" || { [[ $? == 2 ]] && { note crash-load; return 1; }
		if since | grep -q 'MPP END'; then note hang-load; return 1; fi
		if since | grep -qi "download failed.*${map#workshop_} "; then note no-download; else note no-load; fi # Steam's fault: play it again
		return 0; }
	sleep 6
	alive || { note crash-config; return 1; }
	mark
	send 'sm_cvar tf_bot_quota_mode normal'; send 'sm_cvar tf_bot_quota 0'; send 'sm_cvar tf_bot_keep_class_after_death 1'
	send 'sm_cvar tf_bot_reevaluate_class_in_spawnroom 0' # else a bot looks for another class and dies on its way there
	send 'sm_cvar mp_autoteambalance 0'; send 'sm_cvar mp_teams_unbalance_limit 0'; send 'sm_cvar mp_bonusroundtime 5'
	for i in {0..11}; do if ((i % 2)); then side=blue; else side=red; fi; send "tf_bot_add 1 ${classes[i]} $side noquota"; done
	sleep 4
	send 'mpp_fill 12'; send 'sm_cvar mp_waitingforplayers_cancel 1'
	send mpp_measure
	gone=0
	wait_new 75 'MPP ROUND (start|arena)' || gone=$?
	((gone != 2)) || { note crash-start; return 1; }
	((gone == 0)) && note start || note no-start
	sleep 15
	mark; send 'mpp_say play'
	gone=0; wait_new 25 'MPP SAY play' || gone=$?
	((gone == 0)) || { ((gone == 2)) && note crash-play || note hang-play; return 1; }
	send mpp_end
	gone=0; wait_new 70 'MPP WIN' || gone=$? # the round may still have to begin
	((gone != 2)) || { note crash-end; return 1; }
	((gone == 0)) && note end || note no-end
	if ((gone == 0)); then
		gone=0; wait_new 40 'MPP ROUND (start|arena)' || gone=$?
		((gone != 2)) || { note crash-again; return 1; }
		((gone == 0)) && note again || note no-again
	fi
	mark; send 'mpp_say last'
	gone=0; wait_new 25 'MPP SAY last' || gone=$?
	((gone == 0)) || { ((gone == 2)) && note crash-again || note hang-again; return 1; }
}

: >$LOG
start
BEFORE=$BASE
for m in "${MAPS[@]}"; do
	((SECONDS < LAST_MAP)) || { printf '%s\t%s\t%s\n' "$m" "$BEFORE" not-played >>"$OUT/results.tsv"; continue; }
	echo "::group::$m"
	for try in 1 2; do
		FROM=$(($(wc -l <$LOG) + 1)) BEGAN=$SECONDS AGAIN=
		if ! play "$m"; then AGAIN=1; [[ ${RESULT[-1]} != crash-* ]] || stack "$m-$try"; stop; fi
		tail -n +$FROM $LOG | tr -d '\r' | scrub >"$OUT/$m-$try.log"
		printf '%s\t%s\t%s\t%s\t%s\n' "$m" "$BEFORE" "${RESULT[*]}" $((SECONDS - BEGAN)) "$try" | tee -a "$OUT/results.tsv"
		BEFORE=$m
		[[ -n $AGAIN ]] || break
		start; BEFORE=$BASE
	done
	echo "::endgroup::"
done
stop

say "result"
chmod -R a+rX "$OUT"
python3 "$HERE/report.py" report "$OUT" | tee "$OUT/report.md"
cat "$OUT/report.md" >>"$GITHUB_STEP_SUMMARY"
