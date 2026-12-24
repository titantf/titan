#!/bin/bash
# Scratch (#1659): the real titan-cosmetics on a real TF2 server on a throwaway runner.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || exit 2
OUT=$1; ROOT=$(cd "$(dirname "$0")/../../.." && pwd); FIFO=/run/gt LOG=/var/log/srcds.log
say() { echo; echo "=== $*"; }
console() { tr -d '\r' <$LOG 2>/dev/null || true; }
keep() { console >$OUT/console.log; cat $SM/logs/L*.log >$OUT/sm.log 2>/dev/null || true; cat $SM/logs/errors_*.log >$OUT/errors.log 2>/dev/null || true; chmod -R a+rX $OUT; }
die() { echo "FAILED: $*"; console | tail -60; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"; SM=$TF/addons/sourcemod
mkdir -p $OUT /tmp/sm /tmp/plugins; export VENDOR_CACHE=/var/cache/titan-vendor
bash $ROOT/game/scripts/vendor.sh fetch compiler /tmp/sm
SC=$ROOT/game/tf/addons/sourcemod/scripting; C=$SC/titan-cosmetics
cp $ROOT/game/tests/gt/goldtest.sp $C/goldtest.sp
swap() { python3 -c 'import sys; f,a,b=sys.argv[1:]; t=open(f,encoding="utf-8").read(); assert a in t,a; open(f,"w",encoding="utf-8").write(t.replace(a,b))' "$@"; }
swap $SC/titan-cosmetics.sp '#include "titan-cosmetics/glow.sp"' $'#include "titan-cosmetics/glow.sp"\n#include "titan-cosmetics/goldtest.sp"'
swap $SC/titan-cosmetics.sp $'	Glow_Init();\n' $'	Glow_Init();\n	GoldTest_Init();\n'
swap $C/skin_weapons.sp 'if (!IsFakeClient(client))' 'if (client > 0)'
swap $C/skin_bow.sp 'Cosmetics_IsHuman(client)' '(client > 0 && client <= MaxClients && IsClientInGame(client))'
SP=/tmp/sm/addons/sourcemod/scripting/spcomp64
SPCOMP=$SP SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include bash $ROOT/game/scripts/compile.sh --out /tmp/plugins titan-cosmetics.sp titan-api.sp 2>&1 | tail -30
for p in $ROOT/game/server/plugins/tf2attributes.sp $ROOT/game/tests/gt/gt-robot.sp; do $SP $p -i$SC -i/tmp/sm/addons/sourcemod/scripting/include -i$SC/include -o/tmp/plugins/$(basename $p .sp).smx | tail -5; done
ls /tmp/plugins; [[ -f /tmp/plugins/titan-cosmetics.smx ]]
tf2_server
for a in metamod sourcemod ripext tf2items; do bash $ROOT/game/scripts/vendor.sh fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/{titan-api,titan-cosmetics,tf2attributes,gt-robot}.smx $SM/plugins/
cp -r $ROOT/game/tf/addons/sourcemod/{gamedata,translations} $SM/; mkdir -p $SM/logs $SM/data
tr "|" "\n" <$ROOT/game/tests/gt/items.txt >$SM/data/gt-items.txt; chown -R tf2:tf2 $TF/addons
printf 'hostname gt\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\nmp_autoteambalance 0\nmp_teams_unbalance_limit 0\ntf_bot_quota 0\nmp_waitingforplayers_time 0\nmp_respawnwavetime 0\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg; : >$LOG; mkfifo $FIFO; exec 9<>$FIFO
wait_for() { local e=$((SECONDS+$1)); while ((SECONDS<e)); do console | grep -qE "$2" && return 0; pgrep -x srcds_linux >/dev/null || die "the server stopped"; sleep 1; done; return 1; }
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -port 27015 +ip 0.0.0.0 +sv_lan 1 +tv_enable 1 +tv_autorecord 0 +tv_delay 0 +maxplayers 24 +map koth_viaduct" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done
for _ in {1..48}; do echo 'sm plugins list' >&9; wait_for 5 'Titan Cosmetics' && break; done
sleep 5; echo 'sm plugins list' >&9; echo 'sm exts list' >&9; echo gt_bots >&9; wait_for 20 'GT bots in' || die "no bots"; sleep 6
echo gt_items >&9; wait_for 150 'GT ITEMS DONE' || die "the list did not end"
echo gt_robots >&9; sleep 1; echo gt_gold 1 >&9; sleep 5; echo gt_dump >&9; sleep 1; echo gt_gold 0 >&9; sleep 1; echo gt_dump >&9; sleep 2
keep; grep -E '^GT|bow (went|was)|Australium robot:' $OUT/console.log || true; echo ---; sort $OUT/errors.log | uniq -c | head -40
echo quit >&9; sleep 2
