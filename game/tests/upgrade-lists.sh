#!/bin/bash
# Each player their own upgrade list on Machine Attacks (titantf/titan#1675), with the real titan-mvm on a real TF2 server.
# .github/workflows/upgrade-lists.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   upgrade-lists.sh play <map> <out dir>    a Scout and a Soldier (bots) buy at the station: upgrade-lists-test.sp
#   upgrade-lists.sh extended <map> <out dir>    the same two on a map with TF2's own list: the extended upgrades (#1640)
#   upgrade-lists.sh maps <n>/<of> <out dir> that part of the Machine Attacks maps in the rotation: all lists, all signs?
#
# titan-mvm is built with TITAN_BOTS_BUY: bots buy as players do. A bot has no screen, so what a player's own game shows
# after the message for one player is not tested here.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
WHAT=$1 WHICH=$2 OUT=$3
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/upgrade-console LOG=/var/log/srcds.log
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() { smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true; cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"; }
die() { echo "FAILED: $*"; smlog | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
. "$ROOT/game/tests/upgrade-lists-weapons.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"
ROTATION=$(grep -oE '^mvm_ma_[A-Za-z0-9_]+' "$ROOT/game/server/rotations/mvm.txt")
case $WHAT in
	play) [[ $WHICH =~ ^mvm_ma_[a-z0-9_]+$ ]] || die "bad map"; MAPS=$WHICH ;;
	extended) [[ $WHICH =~ ^mvm_[a-z]+$ ]] || die "bad map"; MAPS="" ;; # comes with TF2
	maps) [[ $WHICH =~ ^([1-9])/([1-9])$ ]] || die "bad part"; MAPS=$(awk -v n="${BASH_REMATCH[1]}" -v of="${BASH_REMATCH[2]}" 'NR % of == n % of' <<<"$ROTATION") ;;
	*) die "play, extended or maps" ;;
esac

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64 SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include \
	bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins --define TITAN_BOTS_BUY titan-api.sp titan-mvm.sp >/tmp/compile.log 2>&1 \
	|| { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
(cd "$ROOT/game/tests" && /tmp/sm/addons/sourcemod/scripting/spcomp64 upgrade-lists-test.sp -i/tmp/sm/addons/sourcemod/scripting/include -o/tmp/plugins/upgrade-lists-test.smx) || die "the test plugin does not compile"
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting
upgrade_weapons_fetch # also tf2attributes and tf_econ_data, which titan-mvm needs

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/{titan-api,titan-mvm,upgrade-lists-test}.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
upgrade_weapons_install
mkdir -p $SM/logs $SM/data $TF/scripts/{population,ma_pu,titan_upgrades}
cp "$ROOT"/game/custom/mvm/population/mvm_ma_*.pop $TF/scripts/population/
cp "$ROOT"/game/custom/mvm/scripts/ma_pu/*.txt $TF/scripts/ma_pu/
cp "$ROOT"/game/custom/mvm/scripts/titan_upgrades/*.txt $TF/scripts/titan_upgrades/
if [[ $WHAT == extended ]]; then # a mission that names a list of its own keeps it
	printf 'WaveSchedule\n{\n\tStartingCurrency 400\n\tWave\n\t{\n\t\tStartWaveOutput\n\t\t{\n\t\t\tTarget wave_start_relay\n\t\t\tAction Trigger\n\t\t}\n\t\tInitWaveOutput\n\t\t{\n\t\t\tTarget titan_no_such_rules\n\t\t\tAction SetCustomUpgradesFile\n\t\t\tParam "scripts/items/mvm_own.txt"\n\t\t}\n\t\tDoneOutput\n\t\t{\n\t\t\tTarget wave_finished_relay\n\t\t\tAction Trigger\n\t\t}\n\t\tWaveSpawn\n\t\t{\n\t\t\tWhere spawnbot\n\t\t\tTotalCount 5\n\t\t\tMaxActive 5\n\t\t\tSpawnCount 1\n\t\t\tTotalCurrency 100\n\t\t\tTFBot\n\t\t\t{\n\t\t\t\tClass Scout\n\t\t\t\tSkill Easy\n\t\t\t}\n\t\t}\n\t}\n}\n' >"$TF/scripts/population/${WHICH}_ownlist.pop"
fi
chown -R tf2:tf2 $TF/addons $TF/scripts

if [[ -n $MAPS ]]; then
say "$(wc -w <<<"$MAPS") maps from the FastDL"
export TF # it serves game clients only, so with the game's own client name
xargs -P 4 -I{} bash -c 'set -o pipefail; curl -fsSL --retry 3 -A "Half-Life 2" "https://zeus.titan.tf/tf/maps/{}.bsp.bz2" | bunzip2 >"$TF/maps/{}.bsp" || { echo "{} is not on the FastDL"; exit 1; }' <<<"$MAPS" || die "a map is missing"
chown tf2:tf2 $TF/maps/mvm_ma_*.bsp
fi

say "the server"
printf 'hostname "upgrade lists"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\ntf_bot_quota 0\nsv_cheats 1\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
printf 'titan_mvm_own_lists 1\ntitan_mvm_extended_upgrades 1\n' >>$TF/cfg/server.cfg
# The plugins write their own settings files at the first start; without the right to, each one logs an error.
mkdir -p $TF/cfg/sourcemod
# titan-tf2loadout's own file runs after server.cfg and has the default 0 when it writes it.
echo 'titan_custom_weapons 1' >$TF/cfg/sourcemod/titan-tf2loadout.cfg
chown -R tf2:tf2 $TF/cfg/server.cfg $TF/cfg/sourcemod
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
wait_for() { # seconds, regex in the plugin log, how many
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		(($(smlog | grep -cE "$2" || true) >= $3)) && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
FIRST=$(head -n 1 <<<"${MAPS:-$WHICH}")
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $FIRST" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start

BAD=0
check() { # what, regex in the plugin log
	if (($(smlog | grep -cE "$2" || true))); then echo "ok: $1" | tee -a "$OUT/checks.txt"; else
		echo "FAIL: $1" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); fi
}
never() { # what, regex
	local n; n=$(smlog | grep -cE "$2" || true)
	if ((n == 0)); then echo "ok: $1" | tee -a "$OUT/checks.txt"; else
		echo "FAIL: $1 ($n lines)" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); smlog | grep -m 5 -E "$2" || true; fi # the checks after it still run
}

# What a full refund spends its time on, by TF2 function, for profile.txt. Only a help: it never fails the test.
profile_start() {
	(apt-get -qq install -y "linux-tools-$(uname -r)" || { apt-get -qq update && apt-get -qq install -y "linux-tools-$(uname -r)"; }) >/dev/null 2>&1 || return 0
	perf record -q -F 999 --call-graph fp -p "$(pgrep -x srcds_linux | head -n 1)" -o /tmp/perf.data >/dev/null 2>&1 &
	PERF=$!
}
profile_stop() {
	[[ -n ${PERF:-} ]] || return 1
	kill -INT "$PERF"; wait "$PERF" || true
	perf script -i /tmp/perf.data -F tid,time,ip,sym 2>/dev/null | c++filt | python3 "$ROOT/game/tests/upgrade-lists-profile.py" | tee "$OUT/profile.txt"
}

if [[ $WHAT == maps ]]; then
	for m in $MAPS; do
		[[ $m == "$FIRST" ]] || send "changelevel $m"
		wait_for 240 "upgrade lists: .* on $m[:,]" 1 || true
		check "$m has 13 lists and all its signs" "own list for each player on $m: 13 lists, [0-9]+ upgrades together, (1[3-9]|[2-9][0-9]) signs"
		smlog | grep -oE "upgrade lists: .* on $m[:,].*" | tail -n 1 | tee -a "$OUT/maps.txt" || true
		sleep 5
	done
elif [[ $WHAT == extended ]]; then
	ON="upgrade lists: extended upgrades on $WHICH: 63 of TF2's and [0-9]+ more"
	KEEPS="upgrade lists: $WHICH keeps its own list: mission ${WHICH}_ownlist"
	# the map starts with any of its missions, also with the one that has its own list
	wait_for 300 "upgrade lists: .* on $WHICH[:,]|$KEEPS" 1 || die "titan-mvm did not say which list it uses"
	sleep 5; send "tf_mvm_popfile ${WHICH}_advanced"; sleep 15
	check "TF2's own upgrades and more on this map" "$ON"
	check "the nine files are in the download list" "upgrade lists: 9 files of scripts/titan_upgrades in the download list"
	send "uptest extended"
	wait_for 440 "UPTEST DONE extended" 1 || die "the test did not end"
	OWN='upgrade lists: \S+'
	check "the Scout has the Scout's station" "$OWN scout has the Scout list now .*: join"
	check "the Soldier has the Soldier's station" "$OWN soldier has the Soldier list now .*: join"
	check "a class change gives the new class's station" "$OWN pyro has the Pyro list now .*: class change"
	check "the Scout buys an extended upgrade at the station" "$OWN scout bought \"restore health on kill\" .* from the Scout list, place 63 is 63 of all"
	check "the places of the class's own ones are changed" "$OWN soldier bought \"increased air control\" .* from the Soldier list, place 68 is 92 of all"
	check "a sale" "$OWN scout sold .* from the Scout list, place"
	check "!upgrades sells what the station's panel has no room for" "upgrades menu: soldier place 9[3-9] \".*\" slot -1 paid [1-9]"
	never "TF2 takes every extended upgrade that !upgrades shows" "upgrades menu: \S+ place (6[3-9]|[7-9][0-9]|1[0-9][0-9]) .* paid 0 of"
	check "auto-upgrade buys TF2's own" "autoupgrade: \S+ (scout|soldier) buy .* NORMAL-list"
	for c in scout:Scout soldier:Soldier; do
		check "auto-upgrade starts with the ${c%:*}'s own plan" "autoupgrade: \S+ ${c%:*} buy .* reason=step[0-9]+ level1 NORMAL-list"
		check "after the plan it buys the ${c%:*} extended ones" "autoupgrade: \S+ ${c%:*} buy .* reason=extended level[0-9]+ (${c#*:}|EXTENDED)-list"
	done
	never "auto-upgrade buys no extended one that is never bought" "autoupgrade: \S+ (scout buy \S+ \"(melee range multiplier|melee bounds multiplier)\"|soldier buy \S+ \"(crit vs wet players|closerange backattack minicrits|melee range multiplier|melee bounds multiplier|self dmg push force increased)\")"
	never "auto-upgrade buys no other class's extended ones" "autoupgrade: \S+ (scout buy .* Soldier-list|soldier buy .* Scout-list)"
	never "the combined list stays in place" "TF2 had another list|TF2 lost the combined list"

	say "a mission with its own list"
	kept=$(smlog | grep -cE "$KEEPS" || true)
	send "tf_mvm_popfile ${WHICH}_ownlist"
	if wait_for 60 "$KEEPS" $((kept + 1)); then echo "ok: it keeps that list" | tee -a "$OUT/checks.txt"; else
		echo "FAIL: it keeps that list" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); fi
	on=$(smlog | grep -cE "$ON" || true)
	send "tf_mvm_popfile ${WHICH}_advanced"
	wait_for 60 "$ON" $((on + 1)) || { echo "FAIL: the extended ones do not come back after it" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); }

	say "the off switch"
	sed -i 's/^titan_mvm_extended_upgrades 1/titan_mvm_extended_upgrades 0/' $TF/cfg/server.cfg
	rm -f $TF/scripts/population/${WHICH}_ownlist.pop # or the map can start with it again
	send "titan_mvm_extended_upgrades 0"; send "changelevel $WHICH"
	wait_for 240 "upgrade lists: TF2's own list on $WHICH: titan_mvm_extended_upgrades is 0" 1 || die "the switch does not turn it off"
	check "off: TF2's own list, and the log says why" "upgrade lists: TF2's own list on $WHICH: titan_mvm_extended_upgrades is 0"
else
	wait_for 300 "upgrade lists: .* on $WHICH[:,]" 1 || die "titan-mvm did not say what it does with the lists"
	POP=$(cd $TF/scripts/population && ls "${WHICH}"_*_default.pop | head -n 1)
	sleep 5; send "tf_mvm_popfile ${POP%.pop}"; sleep 15
	profile_start
	send "uptest own"
	wait_for 440 "UPTEST DONE own" 1 || die "the test did not end"
	profile_stop || echo "no profile of the refunds"
	OWN='upgrade lists: \S+'
	never "the episode keeps its own lists" "extended upgrades on"
	check "each player has their own list on this map" "own list for each player on $WHICH: 13 lists"
	check "the Scout starts with the Scout's list" "$OWN scout has the Scout list now .*: join"
	check "the Soldier starts with the Soldier's list" "$OWN soldier has the Soldier list now .*: join"
	check "a sign changes the shooter's list" "$OWN scout has the PREMIUM list now .*: sign"
	check "the Scout buys from it" "$OWN scout bought .* from the PREMIUM list, place"
	never "the Soldier keeps their list" "$OWN soldier has the (PREMIUM|Medic|Sniper|Scout) list"
	check "a buy by the place in the Scout's list" "$OWN scout bought .* from the Scout list, place"
	check "a buy by the place in the Soldier's list" "$OWN soldier bought .* from the Soldier list, place"
	check "a sale" "$OWN scout sold .* from the Scout list, place"
	check "a place that the list does not have" "$OWN scout asked for place 999, which the PREMIUM list does not have"
	check "a sign waits while the screen is open" "$OWN scout has the Medic list now .*: screen closed"
	never "the list never changes while the screen is open" "$OWN scout has the Medic list now .*: sign"
	check "a class change gives the new class's list" "$OWN pyro has the Pyro list now .*: class change"
	check "the signs work after the round starts again" "$OWN soldier has the SUPPORT list now .*: sign"
	check "a sign that is pressed works as one that is shot" "$OWN soldier has the PACKAGE list now .*: sign"
	smlog | sed -n '/auto-upgrade starts in the wave/,/auto-upgrade stops/p' >"$OUT/wave.txt"
	for c in scout:Scout soldier:Soldier; do
		check "auto-upgrade buys for the ${c%:*} from their own list" "autoupgrade: \S+ ${c%:*} buy .*reason=\S+ level[0-9]+ ${c#*:}-list"
		grep -qE "autoupgrade: \S+ ${c%:*} buy .* ${c#*:}-list" "$OUT/wave.txt" || { echo "FAIL: not in the wave" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); }
	done
	never "auto-upgrade never buys from another class's list" "autoupgrade: \S+ (scout buy .* (Soldier|Sniper|Medic)-list|soldier buy .* (Scout|Sniper|Medic)-list)"
	never "the combined list stays in place" "TF2 had another list|TF2 lost the combined list"

	say "the off switch"
	send "titan_mvm_own_lists 0"
	sed -i 's/^titan_mvm_own_lists 1/titan_mvm_own_lists 0/' $TF/cfg/server.cfg
	send "changelevel $WHICH"
	wait_for 240 "upgrade lists: off on $WHICH, one list for everybody: titan_mvm_own_lists is 0" 1 || die "the switch does not turn it off"
	sleep 5; send "tf_mvm_popfile ${POP%.pop}"; sleep 15
	send "uptest off"
	wait_for 380 "UPTEST DONE off" 1 || die "the second test did not end"
	check "off: the Scout's sign holds the Soldier's cash, as today" "autoupgrade: \S+ soldier .*list-of-scout"
	check "off: the Scout buys" "autoupgrade: \S+ scout buy .* MA-list"
	check "a full refund gives the kit once" "titan-mvm: full refund account=[0-9]+ looked at [0-9]+ of 2[0-9]+ upgrades, kits held back [1-9]"
	check "a refund was measured with it on" "UPTEST refund own Scout"
	check "a refund was measured with it off" "UPTEST refund off Scout"
fi
[[ $WHAT == maps ]] || check "auto-upgrade holds the kit back in a batch" "autoupgrade: \S+ gets the kit once, not [0-9]+ times"
if [[ $WHAT != maps ]]; then # custom weapons through every kit (#6866, #7007): the rest is in upgrade-lists-two.sp
	smlog | sed -n '/UPTEST two weapons start/,/UPTEST two weapons stop/p' >"$OUT/two.txt"
	check "custom weapons are on" 'titan-tf2loadout: [1-9][0-9]* custom weapons'
	BUYS=$(grep -cE 'autoupgrade: \S+ soldier buy ' "$OUT/two.txt" || true)
	MOVES=$(grep -cE 'soldier has item .*, [1-9][0-9]* moved from item' "$OUT/two.txt" || true)
	if ((BUYS >= 3 && MOVES <= 3)); then R=ok; else R=FAIL BAD=$((BAD + 1)); fi
	echo "$R: three custom weapons in one slot, one after the other: $BUYS purchases, $MOVES moves of upgrades" | tee -a "$OUT/checks.txt"
fi
if [[ $WHAT != maps ]]; then # a loadout weapon that another player borrows (#7016): upgrade-lists-lend.sp
	smlog | grep -E 'robot weapon (dropped by|borrowed by|given back)' | tee "$OUT/lend.txt" || true
	check "a borrowed loadout weapon goes back to its owner" "robot weapon given back: Test Launcher, owner .*, on them"
fi
smlog | grep -E "UPTEST (ok|FAIL|refund|wrong)" | sed 's/^.*UPTEST //' | tee "$OUT/uptest.txt" || true
BAD=$((BAD + $(grep -c '^FAIL' "$OUT/uptest.txt" || true)))
cat $SM/logs/errors_*.log 2>/dev/null | cut -c1-220 | sort | uniq -c | head -n 30 || true
if cat $SM/logs/errors_*.log 2>/dev/null | grep -qE 'titan-mvm|titan-robotweapons|titan-tf2loadout|upgrade lists'; then echo "FAIL: a plugin had errors" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); fi
keep
{
	echo "**Own upgrade lists, $WHAT $WHICH** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $( ((BAD)) && echo "$BAD wrong" || echo passed)"
	echo
	sed 's/^/- /' "$OUT/checks.txt" "$OUT/uptest.txt"
	[[ ! -f $OUT/maps.txt ]] || sed 's/^/- /' "$OUT/maps.txt"
} >>"$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
