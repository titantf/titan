#!/bin/bash
# What our SourceMod plugins cost a TF2 server, and which functions take it (titantf/titan#2204).
# .github/workflows/plugin-cost.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   plugin-cost.sh <case> <rounds> <seconds> <out dir> [<commit before the change>]
#
# mvm      mvm_decoy, 10 bots on RED against 22 robots in a wave without an end
# x1000    ctf_2fort with the map config of the x1000 server, 24 bots
# slender  slender_mansion_b3b on the same server, 24 bots, the boss is put on the map
# aot      cp_badlands on the mvm server: Attack on Teufort makes it Mann vs. Machine. Its question is which code makes the
#          slow map script calls there, so instead of a session without our plugins it has one in which titan-autoplay
#          plays the 10 bots, as it does for AFK players. It fails when those bots do not get the money of the robots
# idle-farm-scenes  achievement_engineer on the idle server: the farm perks, the strange display and AFK targets (plugin-cost/farm.sh)
# ff2-scenes  a full Freak Fortress 2 server: rages, the boss with the most effects, a normal round (plugin-cost/ff2.sh)
# mvm-scenes, ma-scenes, slender-scenes, x1000-scenes: the busiest moments of such a server (plugin-cost/scenes.sh)
# x1000-cosmetics-scenes  the x1000 server with 24 bots that wear pets, skins, titles and Unusual effects (plugin-cost/cosmetics.sh)
# x1000-people-scenes  ctf_2fort where the 24 bots pass as players with a profile, for the HUD, the chat, the say sounds and
#          the menus, which leave bots out (plugin-cost/people.sh)
# x1000-autoplay-scenes  the x1000 server on cp_orange_plaza_titan_v2e, where titan-autoplay plays 24 bots: do they stay in
#          one place, and do they fall to their death (plugin-cost/autoplay.sh, #1417)
# modes-scenes  a Multi-Mod server that goes from mode to mode: each change, then a minute in the new mode (plugin-cost/modes.sh)
# contracts-scenes  koth_viaduct with team contracts, their helper bots, driven cars and special robots (plugin-cost/contracts.sh)
# slender-rounds  the frame in which a Slender Fortress round starts, before and after a change (#2632). Machines differ by
#          more than a change gives, so both builds run on this one: a round has one session with each, in turn first, and
#          in a session one round start follows the other. After: the plugins of this checkout. Before: those of the given
#          commit, or of HEAD, which is without the change when apply-patch.sh put it on. Without either both are the same
#          code, and the result is the noise.
#
# A change to the Slender fork that is not pinned yet is tested as plugin-cost/sf2.patch (from the fork's root), on top of
# the pinned commit.
#
# game/server/setup.sh itself installs the server, with the settings of the live ones, so the plugins, configs and
# extensions are theirs. Each session is a new server: WARM seconds of play, then <seconds> are measured. A round has one
# session with our plugins, one without, and one with them while the extension plugin-cost/prof.cpp times every call into
# a plugin. The order turns each round, so a machine that gets slower counts for all three.
#
# Nothing here reaches a live service: the API is plugin-cost/api.py, and while a server runs it reaches only this machine.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
CASE=$1 ROUNDS=$2 WINDOW=$3 OUT=$4 BEFORE=${5:-HEAD}
[[ $CASE =~ ^((mvm|x1000|slender)(-scenes)?|(ma|modes|contracts)-scenes|idle-farm-scenes|ff2-scenes|x1000-(cosmetics|people|autoplay)-scenes|aot|slender-rounds)$ && $BEFORE =~ ^(HEAD|[0-9a-f]{40})$ && $ROUNDS =~ ^[1-9]$ && $WINDOW =~ ^[1-9][0-9]{1,2}$ ]] || { echo "usage: plugin-cost.sh <mvm | x1000 | slender | aot | {mvm,ma,x1000,slender,x1000-cosmetics,x1000-people,x1000-autoplay,idle-farm,ff2,modes,contracts}-scenes | slender-rounds> <1-9 rounds> <10-999 seconds> <out dir> [<commit>]"; exit 2; }
# The report compares rounds, so with one the job would fail at its end (#4294).
[[ $CASE == *-* || $ROUNDS != 1 ]] || { echo "$CASE needs at least 2 rounds"; exit 2; }
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
HERE=$ROOT/game/tests/plugin-cost
WARM=45 LAST_START=$((105 * 60)) # no new round after this; the job has 130 minutes
LAST_SCENE=$((112 * 60)) # no new scene after this
[[ $CASE != slender-rounds ]] || LAST_START=$((122 * 60 - 2 * (WINDOW + 240))) # two long sessions have to fit
FIFO=/run/cost-console WORK=/tmp/plugin-cost TRACE=/sys/kernel/tracing LOG=/dev/null PID= API_PORT=27480
R=/srv/titan OFF=/srv/tf2/plugins-off
SOURCEMOD=b1761f4405394c7e92bfe8734b48e03953e13ba4 # alliedmodders/sourcemod, branch 1.12-dev: the interfaces prof.cpp uses
SOURCEPAWN=11b22edb634b9764d19fd28699e03289cfd18520 AMTL=2d3b1a3378a3728637f26660c9ffc2df3189cf62 # its submodules
NATIVEVOTES=6d7b84e3bbe87d9b436f356b5ac52e9b869eb171 # of sapphonie/sourcemod-nativevotes-updated (GPL-3.0)
mkdir -p "$OUT" $WORK
say() { echo; echo "=== $*"; }
collect() {
	sort $WORK/requests.log 2>/dev/null | uniq -c | sort -rn >"$OUT/requests.txt" || true
	cat "$OUT"/*.errors 2>/dev/null | sed -E 's/^L [^ ]+ - [^ ]+ //' | sort | uniq -c | sort -rn | cut -c1-220 | head -n 60 >"$OUT/errors.txt" || true
	if [[ $CASE == *-scenes ]]; then
		[[ -s $OUT/scenes.txt ]] || return 1
		python3 "$HERE/scenes.py" "$OUT" "$CASE" "$WINDOW" "$R/src/game" "$R/src/build/game" >"$OUT/report.md"
		[[ $CASE != modes-scenes ]] || python3 "$HERE/modes.py" "$OUT" >>"$OUT/report.md" || echo "no tables of the modes"
		return
	fi
	if [[ $CASE == slender-rounds ]]; then
		python3 "$HERE/cost.py" rounds "$OUT" "$WINDOW" >"$OUT/report.md"
		return
	fi
	python3 "$HERE/cost.py" report "$OUT" "$CASE" "$WINDOW" "$R/src/game" "$R/src/build/game" >"$OUT/report.md" || return 1
	python3 "$HERE/longframes.py" report "$OUT" >>"$OUT/report.md" || echo "no table of the long frames"
}
die() {
	echo "FAILED: $*"; tail -n 80 "$LOG" 2>/dev/null || true; tail -n 30 $R/setup.log 2>/dev/null || true
	cp $R/setup.log "$OUT/" 2>/dev/null || true
	if [[ -s $OUT/order.txt ]]; then collect || true; { echo "**FAILED: $***"; cat "$OUT/report.md" || true; } >>"$GITHUB_STEP_SUMMARY"; fi
	chmod -R a+rX "$OUT"; exit 1
}
. "$ROOT/game/tests/tf2-server.sh"
. "$HERE/scenes.sh"
. "$HERE/people.sh"
. "$HERE/contracts.sh"
. "$HERE/autoplay.sh"
SM=$TF/addons/sourcemod

# The settings of the live servers (game/server/README.md). setup.sh names what it cannot install: the closed and archived
# plugins are only on the servers' own disks.
STOCK="admin-flatfile adminmenu antiflood basebans basechat basecomm basecommands basetriggers basevotes funcommands funvotes nextmap playercommands reservedslots sounds mapchooser nominations rockthevote clientprefs adminhelp"
MVM=; [[ $CASE != mvm* && $CASE != ma-scenes && $CASE != aot ]] || MVM=1
if [[ -n $MVM ]]; then
	MAP=mvm_decoy SLOTS=32
	case $CASE in aot) MAP=cp_badlands ;; mvm-scenes) MAP=mvm_copper_rc2a ;; ma-scenes) MAP=mvm_ma_ep8_3_v4 ;; esac
	SETTINGS='TITAN_GAMEMODES=mvm
TITAN_MVM_DEFENDERS=10'
	HUB="cash comcycle mvm_killfeed mvm_mobileupgrades fc customvotes gamevoting overflow mvm_norefunds dynamictargeting default-dance smugdance tf_econ_data idlesystem supersprayhandler preventnsfwsprays tf_tauntem"
else
	MAP=ctf_2fort SLOTS=24; [[ $CASE == x1000* ]] || MAP=slender_mansion_b3b
	SETTINGS='TITAN_GAMEMODES=1
TITAN_CBASENPC=1'
	HUB="unrestricted_fov umc-core umc-nominate umc-rockthevote umc-endvote umc-endvote-warnings umc-echonextmap umc-mapcommands umc-timelimits umc-votecommand umc-adminmenu killstreak sheens footprints pets_tf2 engipads EdictLimiter extendmap votemute voicepitch spec list_disconnections adminsmite tf2spafixer tf_botclassfix GiveBotsMoreCosmetics workshopbrowserstrip setspawn SetSpell GiveItem tf_tauntem default-dance smugdance idlesystem gamevoting nativevotes supersprayhandler preventnsfwsprays trailgun GiveBotsMoreWeapons TF2_DrivableVehicles tfforceholidays destroybuildings necromash balls BeMerasmus wheelofdoom dynamictargeting pose rainbowglow noisemaker buildinghats win-panel tradechat bot_crash_fix csrd_bot_swap SendFileExploitFixV2 tf2-comp-fixes voiceannounce_ex voice_amount downloadtable_statistics listcmd nuke addcond"
fi
API=api; [[ $CASE != x1000-people-scenes ]] || API=people-api
CLASSES=(scout soldier pyro demoman heavyweapons engineer medic sniper spy soldier)
[[ $CASE != idle-farm-scenes ]] || farm_server
[[ $CASE != ff2-scenes ]] || ff2_server
[[ $CASE != modes-scenes ]] || modes_server
[[ $CASE != contracts-scenes ]] || contracts_server
[[ $CASE != x1000-autoplay-scenes ]] || autoplay_server

say "the timing extension and the test plugin" # first, as TF2 takes minutes to download
dpkg --add-architecture i386
tf2_apt g++-multilib
# perf samples the game thread, for what runs in the longest frames. Without it the rest is measured all the same.
DEBIAN_FRONTEND=noninteractive timeout -k 15 300 apt-get -o DPkg::Lock::Timeout=300 install -y -qq "linux-tools-$(uname -r)" >/dev/null || true
PERF=; if perf version; then PERF=1; else echo "no perf for $(uname -r)"; fi
at_commit() { # repository, commit, folder
	mkdir -p "$3"; git init -q "$3"
	git -C "$3" fetch -q --depth 1 "https://github.com/$1.git" "$2" && git -C "$3" checkout -q FETCH_HEAD || die "no $1 at $2"
}
at_commit alliedmodders/sourcemod $SOURCEMOD $WORK/sm
at_commit alliedmodders/sourcepawn $SOURCEPAWN $WORK/sm/sourcepawn
at_commit alliedmodders/amtl $AMTL $WORK/sm/public/amtl
(cd $WORK/sm && g++ -m32 -std=c++17 -O2 -fPIC -shared -static-libstdc++ -static-libgcc -Wl,-Bsymbolic -I"$HERE" -Ipublic -Ipublic/extensions -Ipublic/amtl -Ipublic/amtl/amtl \
	-Isourcepawn/include "$HERE/prof.cpp" public/smsdk_ext.cpp -ldl -o $WORK/titan_cost.ext.so) || die "the timing extension does not compile"
nm -D $WORK/titan_cost.ext.so | grep ' T GetSMExtAPI' || die "the timing extension has no entry"
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p $WORK/compiler
bash "$ROOT/game/scripts/vendor.sh" fetch compiler $WORK/compiler
SPCOMP=$WORK/compiler/addons/sourcemod/scripting/spcomp64
for i in plugin-cost scenes; do
	(cd $WORK && $SPCOMP "$HERE/$i.sp" -i"${SPCOMP%/*}/include" -o$WORK/$i.smx) || die "the test plugin $i does not compile"
done
at_commit sapphonie/sourcemod-nativevotes-updated $NATIVEVOTES $WORK/nativevotes
(cd $WORK/nativevotes/addons/sourcemod/scripting && $SPCOMP nativevotes.sp -i"${SPCOMP%/*}/include" -v0 -o$WORK/nativevotes.smx) || die "NativeVotes does not compile"
if [[ -f $HERE/sf2.patch ]]; then
	say "the change to the Slender fork"
	SOURCE=$ROOT/game/server/plugins/slender/source
	bash "$ROOT/game/scripts/fetch-sf2.sh"
	if patch -d "$SOURCE" -p4 -R -f --dry-run <"$HERE/sf2.patch" >/dev/null; then
		die "the pinned commit has sf2.patch: delete the file"
	fi
	patch -d "$SOURCE" -p4 --no-backup-if-mismatch <"$HERE/sf2.patch" || die "sf2.patch does not fit the pinned commit"
	# fetch-sf2.sh, which setup.sh runs again, keeps a source that fits its sums
	(cd "$SOURCE" && find . -type f ! -name .sha256 ! -name .commit -print0 | sort -z | xargs -0 sha256sum >$WORK/sums && mv $WORK/sums .sha256)
fi
[[ $CASE != x1000-people-scenes ]] || people_sources
[[ $CASE != ff2-scenes ]] || ff2_sources
[[ $CASE != modes-scenes ]] || modes_sources
if [[ $CASE == slender-rounds ]]; then
	say "our plugins before the change ($BEFORE)"
	git config --global --add safe.directory "$ROOT"
	mkdir -p $WORK/{old,before,after}
	git -C "$ROOT" archive "$BEFORE" game/scripts game/plugins.txt game/server/plugins game/tf/addons/sourcemod/scripting | tar -x -C $WORK/old || die "no commit $BEFORE"
	{
		SPCOMP=$SPCOMP bash $WORK/old/game/scripts/compile.sh --out $WORK/before &&
			bash $WORK/old/game/scripts/compile-server-plugins.sh $SPCOMP $WORK/before &&
			bash $WORK/old/game/scripts/compile-sf2.sh $SPCOMP $WORK/before/sf2.smx
	} >$WORK/before.log 2>&1 || { tail -n 40 $WORK/before.log; die "the plugins before the change do not compile"; }
	git -C "$ROOT" diff --stat "$BEFORE" -- game | tail -n 20 | tee "$OUT/change.txt"
	[[ ! -f $HERE/sf2.patch ]] || echo "and plugin-cost/sf2.patch on the Slender fork" | tee -a "$OUT/change.txt"
fi

tf2_server binutils bzip2 iptables

say "game/server/setup.sh"
systemctl stop cron 2>/dev/null || true # setup writes cron jobs and units: none of them may run here
mkdir -p $R/secrets /etc/titan $WORK/bin
printf '#!/bin/sh\nexit 0\n' >$WORK/bin/systemctl # "titan-tf2 runs", so with --no-restart setup starts nothing
chmod 755 $WORK/bin/systemctl
cp -a "$ROOT" $R/src; chown -R root:root $R/src
if [[ $CASE == x1000-cosmetics-scenes ]]; then
	. "$HERE/cosmetics.sh"
	bots_wear
fi
echo "gs_$(tr -dc a-f0-9 </proc/sys/kernel/random/uuid)" >$R/secrets/api-token # made up, for the stand-in
{
	printf 'TITAN_HOSTNAME="plugin cost"\nTITAN_MAP=%s\nTITAN_MAXPLAYERS=%s\nTITAN_MODE=x1000\n%s\n' $MAP $SLOTS "$SETTINGS"
	printf 'TITAN_PLUGINS="%s"\n' "$(grep -E '^titan-[a-z0-9-]+\.sp' "$ROOT/game/plugins.txt" | sed 's/\.sp.*//' | grep -vx titan-hire | tr '\n' ' ')"
	printf 'TITAN_SM_STOCK="%s"\nTITAN_HUB_PLUGINS="%s"\nTITAN_API_URL=http://127.0.0.1:%s\n' "$STOCK" "$HUB" $API_PORT
	printf 'TITAN_UMC_FILE=%s/no-umc-check\nTITAN_PLACE=DE\nTITAN_MIN_FREE_PCT=1\n' $WORK # the map guard asks FastDL for every map of the vote list: not needed here
} >/etc/titan/server.env
echo $MAP >/etc/titan/mapcycle.txt
[[ $CASE != idle-farm-scenes ]] || farm_sources
[[ $CASE != modes-scenes ]] || modes_maps
[[ $CASE != contracts-scenes ]] || contracts_sources
PATH=$WORK/bin:$PATH TITAN_SETUP_INNER=1 timeout -k 30 2400 bash $R/src/game/server/setup.sh --no-restart || die "setup.sh did not finish"
rm -rf /etc/cron.d/titan-* /etc/systemd/system/titan-* # one of them is a folder (.service.d)
cp $R/setup.log "$OUT/setup.log"
grep -E 'skipped|FAILED|WARNING' $R/setup.log | sed -E 's/^.* setup: //' | sort -u >"$OUT/skipped.txt" || true
[[ -s $TF/maps/$MAP.bsp ]] || die "$MAP is not on the server"
[[ $CASE != x1000-autoplay-scenes || -s $TF/maps/$MAP.nav ]] || grep -qaF "maps/$MAP.nav" "$TF/maps/$MAP.bsp" || die "$MAP has no nav mesh here"
sed -i 's/"allow_insecure"\t"0"/"allow_insecure"\t"1"/' $SM/configs/titan/api.cfg
grep -q '"allow_insecure"."1"' $SM/configs/titan/api.cfg || die "the stand-in API is not set"
sed -i 's/^sv_lan 0/sv_lan 1/' $TF/cfg/server.cfg
echo 'exec plugin-cost.cfg' >>$TF/cfg/server.cfg
printf 'sv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_timelimit 0\nmp_idledealmethod 0\nmp_autoteambalance 0\ntf_bot_auto_vacate 0\ntf_bot_join_after_player 0\nlog on\nsv_logecho 1\n' >$TF/cfg/plugin-cost.cfg
cp $WORK/{nativevotes,plugin-cost}.smx $SM/plugins/
[[ $CASE != *-scenes ]] || cp $WORK/scenes.smx $SM/plugins/
[[ -z ${WORN:-} ]] || cp $WORK/cosmetics.smx $SM/plugins/
[[ $CASE != x1000-people-scenes ]] || cp $WORK/people.smx $SM/plugins/
[[ $CASE != ff2-scenes ]] || ff2_files
[[ $CASE != modes-scenes ]] || modes_files
[[ $CASE != contracts-scenes ]] || contracts_install
cp $WORK/titan_cost.ext.so $SM/extensions/
if [[ $CASE == slender-rounds ]]; then
	for file in $WORK/before/*.smx; do # only what this server has: setup.sh built and installed the other side
		at=$(find $SM/plugins -name "${file##*/}" -print -quit)
		if [[ -n $at ]]; then cp "$at" $WORK/after/; else rm "$file"; fi
	done
	for file in sf2 titan-server titan-ware; do [[ -s $WORK/after/$file.smx ]] || die "$file is not on the server"; done
	echo "$(find $WORK/before -name '*.smx' | wc -l) of our plugins are on the server in both builds"
fi
mkdir -p $OFF $SM/logs $TF/scripts/population
if [[ $CASE == aot ]]; then # live takes a random mission for each map; most slow calls came with this one
	[[ -s $SM/plugins/aot.smx ]] || die "Attack on Teufort is not on the server"
	printf '[missions]\nmission = mvm_decoy\nfixed = yes\n' >$SM/configs/aot/maps/$MAP.ini
fi
{ # robots without an end: Support ones come back until the last WaveSpawn is done, which never starts
	printf 'WaveSchedule\n{\n\tStartingCurrency 400\n\tWave\n\t{\n\t\tStartWaveOutput\n\t\t{\n\t\t\tTarget wave_start_relay\n\t\t\tAction Trigger\n\t\t}\n\t\tDoneOutput\n\t\t{\n\t\t\tTarget wave_finished_relay\n\t\t\tAction Trigger\n\t\t}\n'
	robots() { # class, how many at a time, more lines
		printf '\t\tWaveSpawn\n\t\t{\n\t\t\tWhere spawnbot\n\t\t\tTotalCount %s\n\t\t\tMaxActive %s\n\t\t\tSpawnCount 1\n\t\t\tWaitBetweenSpawns 1\n\t\t\tTotalCurrency 0\n%b\t\t\tTFBot\n\t\t\t{\n\t\t\t\tClass %s\n\t\t\t\tSkill Normal\n\t\t\t}\n\t\t}\n' "$2" "$2" "$3" "$1"
	}
	for kind in 'Scout 6' 'Soldier 6' 'Demoman 4' 'Pyro 4' 'HeavyWeapons 2'; do robots ${kind% *} ${kind#* } '\t\t\tSupport 1\n'; done
	robots Scout 1 '\t\t\tWaitBeforeStarting 90000\n'
	printf '\t}\n}\n'
} >$TF/scripts/population/mvm_decoy_plugincost.pop
chown -R tf2:tf2 $OFF $TF/addons $TF/cfg $TF/scripts
df -h / | tail -n 1

python3 "$HERE/$API.py" $API_PORT $WORK/requests.log ${WORN:+"$WORN"} >/dev/null 2>&1 &
(cd / && exec runuser -u tf2 -- python3 $R/bin/mapfetch.py serve) >/dev/null 2>&1 & # the map helper our plugins ask
for rule in iptables ip6tables; do $rule -A OUTPUT -m owner --uid-owner tf2 ! -o lo -j REJECT; done
! as_tf2 curl -s --max-time 5 -o /dev/null https://titan.tf || die "the server's user still reaches the internet"

send() { echo "$1" >&9; }
alive() { [[ -n $PID && -d /proc/$PID ]] && ! grep -q '^State:.*Z' /proc/$PID/status 2>/dev/null; }
MARK=0
mark() { MARK=$(wc -l <"$LOG"); }
wait_new() { # seconds, regex in the console since mark
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		tail -n +$((MARK + 1)) "$LOG" | grep -E "$2" >/dev/null && return 0
		[[ -z $PID ]] || alive || return 1
		sleep 1
	done
	return 1
}
failed() { # what happened: the session does not count
	if alive; then echo "$NAME: $1"; else echo "$NAME: the server crashed ($1): $(tail -n 3 "$LOG" | tr -d '\r' | cut -c1-200 | tr '\n' ' ')"; fi | tee -a "$OUT/crashes.txt"
	rm -f "$OUT/$NAME.json"
}
stop_server() {
	! alive || send quit
	for _ in {1..20}; do pgrep -x srcds_linux >/dev/null || break; sleep 1; done
	pkill -9 -x srcds_linux || true
	sleep 2; PID=
	cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' | cut -c1-300 | head -n 2000 >"$OUT/$NAME.errors" || true
	if compgen -G "$OFF/*.smx" >/dev/null; then mv $OFF/*.smx $SM/plugins/; fi
}

PROBES=unset
probes() { # the kernel notes when a frame of the engine starts and ends, and when the game thread waits for the disk
	if [[ $PROBES == unset ]]; then
		PROBES=
		local lib at
		lib=$(awk '/\/engine(_srv)?\.so/ { print $6; exit }' /proc/$PID/maps)
		[[ -e $TRACE/uprobe_events ]] || mount -t tracefs nodev $TRACE || return 0
		echo mono >$TRACE/trace_clock && echo 8192 >$TRACE/buffer_size_kb || return 0
		at=$(python3 "$HERE/cost.py" offset "$lib" _Z14_Host_RunFramef _Z13Host_RunFramef) || return 0
		echo "p:pc/frame_in $lib:$at" >>$TRACE/uprobe_events && echo "r:pc/frame_out $lib:$at" >>$TRACE/uprobe_events && PROBES=frame
		echo "p:pc/sync_in ext4_sync_file" >>$TRACE/kprobe_events && echo "r:pc/sync_out ext4_sync_file" >>$TRACE/kprobe_events && PROBES+=" sync"
		if [[ $CASE == slender-rounds ]]; then # runs once in the frame of a round start; no plugin detours it
			lib=$(awk '/\/tf\/bin\/server(_srv)?\.so/ { print $6; exit }' /proc/$PID/maps)
			at=$(python3 "$HERE/cost.py" offset "$lib" _ZN12CTFGameRules12RoundRespawnEv) && echo "p:pc/round $lib:$at" >>$TRACE/uprobe_events && PROBES+=" round"
		fi
		echo "times: ${PROBES:-not measured} ($lib)"
	fi
	echo $PID >$TRACE/set_event_pid || true
}
probe() { [[ -z $PROBES ]] || echo "$1" >$TRACE/events/pc/enable || true; }

install_side() { # before | after
	local file at
	for file in $WORK/"$1"/*.smx; do
		while read -r at; do cat "$file" >"$at"; done < <(find $SM/plugins -name "${file##*/}") # the file keeps its owner
	done
}

session() { # number, with | without | timed | autoplay | scenes | before | after, round
	local mode=$2 window=$WINDOW i file side ready='on=1'
	[[ $CASE != slender-rounds ]] || install_side "$mode"
	[[ $mode != autoplay ]] || window=$((WINDOW < 105 ? WINDOW : 105)) # titan-autoplay plays for 120 s
	NAME=$(printf 's%02d-%s' "$1" "$mode") LOG=$OUT/$NAME.log
	say "session $NAME"
	echo "$NAME $mode $3" >>"$OUT/order.txt"
	rm -f $SM/logs/*.log $TF/plugin-cost.prof
	if [[ $mode == without ]]; then
		for file in $SM/plugins/*.smx; do
			i=$(basename "$file" .smx)
			[[ " $STOCK plugin-cost " == *" $i "* ]] || mv "$file" $OFF/
		done
	fi
	: >"$LOG"; MARK=0 PID=
	rm -f $FIFO; mkfifo $FIFO; exec 9<>$FIFO
	cd $SRV
	setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin PLUGIN_COST_SECONDS=$((window + 1)) PLUGIN_COST_OUT=$TF/plugin-cost.prof ./srcds_linux -game tf -console -norestart -insecure -port 27015 +clientport 27005 +tv_port 27020 +tv_enable 0 +ip 0.0.0.0 +sv_lan 1 +maxplayers $SLOTS +servercfgfile server.cfg +mapcyclefile mapcycle.txt +map $MAP" /dev/null <$FIFO >>"$LOG" 2>&1 9>&- &
	for i in {1..30}; do PID=$(pgrep -x srcds_linux | head -n 1) && [[ -n $PID ]] && break; sleep 1; done
	[[ -n $PID ]] || { failed "no start"; return 1; }
	wait_new 300 "PC map up $MAP" || { failed "the map did not start"; return 1; }
	sleep 15 # the map's config has run
	probes
	send 'sm plugins list'; send 'sm exts list'
	if [[ -n $MVM ]]; then
		if [[ $CASE == mvm ]]; then send 'tf_mvm_popfile mvm_decoy_plugincost'; sleep 8; fi
		send 'sm_cvar tf_bot_reevaluate_class_in_spawnroom 0'; send 'sm_cvar tf_bot_keep_class_after_death 1'
		for i in "${CLASSES[@]}"; do send "tf_bot_add 1 $i red noquota"; done
		send 'sm_cvar mp_waitingforplayers_cancel 1'; send pc_wave
		ready='red=10 .*on=1'
	else
		# The game adds no bots by itself while nobody is on (nav-mesh.sh), whatever the quota is: each one goes in by hand.
		send 'sm_cvar tf_bot_quota_mode normal'; send 'sm_cvar tf_bot_quota 0'
		send 'sm_cvar tf_bot_reevaluate_class_in_spawnroom 0'; send 'sm_cvar tf_bot_keep_class_after_death 1'
		for ((i = 0; i < ${BOTS:-$SLOTS}; i++)); do
			if ((i % 2)); then side=blue; else side=red; fi
			send "tf_bot_add 1 ${CLASSES[i / 2 % 9]} $side noquota$(people_name $i)$(contracts_name $i)"
		done
		if [[ $CASE == slender* && $mode != without ]]; then ready='on=1 boss=[1-9]'; else ready='alive=([6-9]|[1-3][0-9]) on=1'; send 'sm_cvar mp_waitingforplayers_cancel 1'; fi
		[[ $CASE != ff2-scenes ]] || ready='alive=(2[0-9]|3[0-2]) ' # an arena round is no RoundRunning
	fi
	mark; wait_new 240 "PC state .*$ready" || { send status; sleep 3; failed "the game does not run"; return 1; }
	sleep $WARM
	alive || { failed "in the first $WARM s"; return 1; }
	if [[ $mode == scenes ]]; then
		scenes || { failed "in its scenes"; return 1; }
		stop_server
		return
	fi

	if [[ $mode == autoplay ]]; then # its own test with bots (#1417): 27 s, 120 s without it, then 120 s with it
		mark; send 'sm_autoplay_trial 1 120'
		wait_new 240 'trial phase 4 begins' || { failed "titan-autoplay does not play"; return 1; }
	fi
	[[ $mode != timed && $mode != autoplay ]] || send 'sm exts load titan_cost'
	if [[ $CASE == slender-rounds ]]; then # less waiting between two round starts
		send 'sm_cvar mp_bonusroundtime 6'; send 'sm_cvar sf2_gracetime 10'; send pc_rounds
	fi
	send 'pc_say start'
	: >$TRACE/trace || true
	probe 1
	local sampler=
	rm -f $WORK/perf.data
	if [[ -n $PERF && ($mode == timed || $mode == autoplay) ]]; then
		perf record -q -e cpu-clock -k CLOCK_MONOTONIC -F 999 -g -t "$PID" -o $WORK/perf.data >$WORK/perf.log 2>&1 9>&- &
		sampler=$!
	fi
	python3 "$HERE/cost.py" measure "$PID" "$window" "$OUT/$NAME.json" || { probe 0; [[ -z $sampler ]] || kill -INT $sampler || true; failed "while measured"; return 1; }
	probe 0
	if [[ -n $sampler ]]; then kill -INT $sampler || true; wait $sampler || true; tail -n 3 $WORK/perf.log; fi
	[[ -z $PROBES ]] || cat $TRACE/trace >"$OUT/$NAME.trace"
	send 'pc_say end'
	sleep 4
	if [[ $mode == timed || $mode == autoplay ]]; then cp $TF/plugin-cost.prof "$OUT/$NAME.prof" || { failed "the plugins were not timed"; return 1; }; fi
	if [[ $mode == autoplay ]]; then
		wait_new 30 'trial driven:' || true
		autoplay_result
	fi
	alive || { failed "after it was measured"; return 1; }
	i=-; [[ ! -s $WORK/perf.data ]] || i=$WORK/perf.data
	[[ ! -s $OUT/$NAME.trace ]] || timeout -k 10 300 python3 "$HERE/longframes.py" finish "$OUT/$NAME.trace" "$i" "$OUT/$NAME.long.json" || echo "$NAME: the long frames cannot be read"
	python3 "$HERE/cost.py" finish "$NAME" "$OUT" || die "the numbers of $NAME cannot be read"
	python3 -c 'import json, sys; print({k: [round(n, 1) for n in v] if isinstance(v, list) else round(v, 2) for k, v in json.load(open(sys.argv[1])).items()})' "$OUT/$NAME.json"
	stop_server
}

n=0 bad=0
for ((round = 1; round <= ROUNDS; round++)); do
	((SECONDS < LAST_START)) || { echo "no time for round $round"; break; }
	other=without; [[ $CASE != aot ]] || other=autoplay
	if [[ $CASE == *-scenes ]]; then order=(scenes); elif [[ $CASE == slender-rounds ]]; then order=(before after); ((round % 2)) || order=(after before); else case $((round % 3)) in 1) order=(with $other timed) ;; 2) order=(timed with $other) ;; 0) order=($other timed with) ;; esac; fi
	for mode in "${order[@]}"; do
		n=$((n + 1))
		session $n $mode $round && continue
		stop_server
		bad=$((bad + 1))
		((n > 1 && bad < 3)) || die "$(tail -n 1 "$OUT/crashes.txt")"
	done
done

say "result"
collect || die "too few whole sessions"
cat "$OUT/report.md"
cat "$OUT/report.md" >>"$GITHUB_STEP_SUMMARY"
chmod -R a+rX "$OUT"
if [[ -s $OUT/autoplay-wrong.txt ]]; then
	{ printf '\n**FAILED: titan-autoplay played badly**\n\n'; sed 's/^/- /' "$OUT/autoplay-wrong.txt"; } | tee -a "$GITHUB_STEP_SUMMARY"
	exit 1
fi
