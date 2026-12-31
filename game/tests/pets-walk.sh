#!/bin/bash
# Pets walk up and down stairs, ramps and ledges, and stay on the ground when their owner rocket jumps
# (titantf/titan#1378), with the real pets_tf2 and CBaseNPC on a real TF2 server. .github/workflows/pets-walk.yml runs it
# as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   pets-walk.sh <out dir> [<folder with the game/ of older code>]
#
# Bots stand still as owners. pets-walk-test.sp finds the ways up on each map's nav mesh, puts an owner at the other end
# of one and watches the pet on every tick; pets-walk-report.py counts. Then every pet of pets.cfg goes over a flat floor,
# in another size on each map: its legs, wheels or wings must move (#2011). And owners who walk, stop, turn and walk into
# their pet: it must come to rest in one go (#2023). Older code runs on the first two maps.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1 OLD=${2:-}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/pets-console LOG=/var/log/srcds.log
MAPS=(ctf_2fort pl_upward cp_dustbowl pl_badwater)
SIZES=(1 2 0 1) # of the pets that go over the flat floor: 0 small, 1 normal, 2 big
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() { smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true; cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"; }
die() { echo "FAILED: $*"; smlog | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "CBaseNPC" # the release that the servers have (game/server/setup-addons.sh)
mkdir -p /tmp/npc
curl -fsSL --retry 3 -o /tmp/npc.tgz https://github.com/titantf/CBaseNPC/releases/download/1.15.4.130/cbasenpc1.15.4.130_linux.tar.gz
sha256sum -c <<<"1ebab01c44e800902466c086f2ad82c20194416dc86e43a20a913833ace26f62  /tmp/npc.tgz" || die "another CBaseNPC"
tar -xzf /tmp/npc.tgz -C /tmp/npc

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
BAD=0
build() { # source, the repo it is from, out dir
	local s=$2/game/tf/addons/sourcemod/scripting
	(cd /tmp && /tmp/sm/addons/sourcemod/scripting/spcomp64 "$1" -i"$s" -i/tmp/sm/addons/sourcemod/scripting/include -i"$s/include" -i/tmp/npc/addons/sourcemod/scripting/include -o"$3/$(basename "$1" .sp).smx") || BAD=1
}
pets() { # name, repo: a copy where a bot is a player that may have every pet
	local from=$2/game/server/plugins to=/tmp/src-$1 # not in the repo: it stays as it is
	mkdir -p "$to" "/tmp/build-$1"
	cp -r "$from"/pets_tf2.sp "$from"/pets_tf2 "$to/"
	cp "$ROOT/game/tests/spy-disguise/bots.inc" "$to/test-bots.inc"
	python3 - "$to" <<'EOF'
import sys
def put(file, find, then, older=None):
    path = f"{sys.argv[1]}/{file}"
    text = open(path, encoding="utf-8").read()
    if older and find not in text: # the code before titantf/titan#2012
        find = older
    assert text.count(find) == 1, (file, find)
    open(path, "w", encoding="utf-8").write(text.replace(find, then + find))
put("pets_tf2.sp", "#include <sdktools>\n", '#include "test-bots.inc"\n')
put("pets_tf2/access.sp", "\treturn g_Pet[type].staff && ", "\tif (client > 0)\n\t\treturn true;\n", "\tswitch (g_Pet[type].group)")
EOF
	{ echo; sed "s/\"BUILD\"/\"$1\"/" "$ROOT/game/tests/pets-walk/pets.inc"; } >>"$to/pets_tf2/walk.sp"
	[[ ! -f $to/pets_tf2/walk-look.sp ]] || { echo; cat "$ROOT/game/tests/pets-walk/look.inc"; } >>"$to/pets_tf2/walk-look.sp"
	build "$to/pets_tf2.sp" "$2" "/tmp/build-$1"
}
BUILDS=(now)
pets now "$ROOT"
if [[ -n $OLD ]]; then pets before "$OLD"; BUILDS=(before now); fi
mkdir -p /tmp/build-test
build "$ROOT/game/tests/pets-walk-test.sp" "$ROOT" /tmp/build-test
((BAD == 0)) || die "a plugin does not compile"

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/build-test/*.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
cp "$ROOT/game/tf/addons/sourcemod/configs/pets.cfg" $SM/configs/
cp -r /tmp/npc/addons/sourcemod/{extensions,gamedata} $SM/
mkdir -p $SM/logs $SM/data; chown -R tf2:tf2 $TF/addons
# The Seals (pets 1 to 8, 136, 137) are not in the game itself: from our own download, as players get them (#2011).
SEALS=models/props_selbyen
mkdir -p $TF/$SEALS
for f in seal{,_small}.{mdl,vvd,dx90.vtx}; do
	curl -fsSL --retry 3 --max-time 60 -A 'Half-Life 2' "https://fastdl.titan.tf/tf/$SEALS/$f.bz2" | bunzip2 >"$TF/$SEALS/$f" || die "no $f"
done
chown -R tf2:tf2 "$TF/$SEALS"
printf 'hostname "pets"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\ntf_bot_quota 0\nmp_autoteambalance 0\nmp_teams_unbalance_limit 0\nmp_waitingforplayers_cancel 1\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg

: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
MARK=0
mark() { MARK=$(smlog | wc -l); }
new() { smlog | tail -n +$((MARK + 1)); } # the plugin log since mark
wait_new() { # seconds, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		new | grep -E "$2" >/dev/null && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		grep -aE 'Unable to load plugin "pets' $LOG && die "a plugin did not load"
		sleep 1
	done
	return 1
}
use() { cp "/tmp/build-$1/pets_tf2.smx" $SM/plugins/; chown tf2:tf2 $SM/plugins/pets_tf2.smx; } # SourceMod loads it at the next map
use "${BUILDS[0]}"
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map ${MAPS[0]}" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start
wait_new 300 '\[pets\] loaded v' || die "the pets did not load"

FIRST=1
for i in "${!MAPS[@]}"; do
	map=${MAPS[i]}
	for b in "${BUILDS[@]}"; do
		[[ $b == now || $map == "${MAPS[0]}" || $map == "${MAPS[1]}" ]] || continue # two maps show what older code does
		say "$map, $b"
		if ((FIRST == 0)); then
			use "$b"; mark; send "changelevel $map"
			wait_new 120 '\[pets\] loaded v' || die "$map did not load"
		fi
		FIRST=0
		new | grep -oE '\[pets\] (loaded v|walk: |animations: ).*' | tail -n 3
		new | grep -E 'mode nextbot' >/dev/null || die "pets do not walk on $map"
		sleep 5; mark
		send 'tf_bot_add 16 soldier red noquota'; send 'tf_bot_add 1 soldier blue noquota'
		wait_new 90 'PW round, 17 bots' || die "no round started on $map"
		sleep 3; send pw_look
		wait_new 60 'PW looked' || die "no look at $map"
		new | grep -oE 'PW (way|looked).*'
		echo "PW map $map" >>"$OUT/trials.txt"
		send 'pw_run 3'
		wait_new 400 "PW (done $b|cannot run)" || die "the trials on $map did not end"
		new | grep -oE 'PW cannot run.*' && die "no trials on $map"
		send "pw_legs ${SIZES[i]}"
		wait_new 240 "PW legs (done $b|cannot run)" || die "the pets on the flat floor of $map did not end"
		new | grep -oE 'PW legs (cannot run|done|on).*'
		send 'pw_calm 6'
		wait_new 180 "PW calm (done $b|cannot run)" || die "the owners who walk on $map did not end"
		new | grep -oE 'PW calm (cannot run|done|on|places).*'
		new | grep -oE 'PW (trial|back|put|FAIL|why|leg|calm build[^ ]*) .*|\[pets\] .*(changed|walking).*' >>"$OUT/trials.txt" || true
	done
done
sleep 1
if cat $SM/logs/errors_*.log 2>/dev/null | grep -E 'Exception reported|Blaming' | cut -c1-200; then echo "PW FAIL now: a plugin made errors" >>"$OUT/trials.txt"; fi
keep
send quit
python3 "$ROOT/game/tests/pets-walk-report.py" "$OUT/trials.txt" | tee "$OUT/report.md"
RESULT=${PIPESTATUS[0]}
cat "$OUT/report.md" >>"$GITHUB_STEP_SUMMARY"
((RESULT == 0)) || { echo "FAILED"; exit 1; }
say "PASSED"
