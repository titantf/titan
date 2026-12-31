#!/bin/bash
# !buffs, leftover MvM cash for buffs (titantf/titan#2006), with the real titan-mvm on a real TF2 server.
# .github/workflows/buffs.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   buffs.sh <out dir>    a Scout and an Engineer (bots) buy on TF2's own Decoy: buffs-test.sp
#                         then a full team, one of each class: buffs-test-team.sp
#   buffs.sh <out dir> short   only the Scout and the Engineer
#
# titan-mvm is built with TITAN_BOTS_BUY: bots buy as players do. A bot has no screen, so the
# test picks the lines of the menu without drawing it.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1 PARTS=${2:-all} MAP=mvm_decoy
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/buffs-console LOG=/var/log/srcds.log
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() { smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true; cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"; }
die() { echo "FAILED: $*"; smlog | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64 SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include \
	bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins --define TITAN_BOTS_BUY titan-api.sp titan-mvm.sp >/tmp/compile.log 2>&1 \
	|| { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
(cd "$ROOT/game/tests" && /tmp/sm/addons/sourcemod/scripting/spcomp64 buffs-test.sp -i/tmp/sm/addons/sourcemod/scripting/include -o/tmp/plugins/buffs-test.smx) || die "the test plugin does not compile"
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting
(cd /tmp && /tmp/sm/addons/sourcemod/scripting/spcomp64 "$ROOT/game/server/plugins/tf2attributes.sp" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" -o/tmp/plugins/tf2attributes.smx) || die "tf2attributes does not compile"

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/{titan-api,titan-mvm,buffs-test,tf2attributes}.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
# tf_econ_data, the release the servers have (game/server/setup-addons.sh); its gamedata is the repo's
curl -fsSL --retry 3 -o $SM/plugins/tf_econ_data.smx https://github.com/nosoop/SM-TFEconData/releases/download/0.19.1.10/tf_econ_data.smx
sha256sum -c <<<"80fc257d32165fd14fa71cb8616a66dcf2e233a0ee0155e78bc36be85180ca67  $SM/plugins/tf_econ_data.smx" || die "another tf_econ_data"
mkdir -p $SM/logs $SM/data
mkdir -p $TF/scripts/ma_pu
cp "$ROOT"/game/custom/mvm/scripts/ma_pu/mvm_pu.txt $TF/scripts/ma_pu/ # sells disposable sentries 18 times
chown -R tf2:tf2 $TF/addons $TF/scripts/ma_pu

say "the server"
printf 'hostname "buffs"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\ntf_bot_quota 0\nsv_cheats 1\nlog on\nsv_logecho 1\ntitan_mvm_extended_upgrades 0\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg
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
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start

BAD=0
check() { # what, regex in the plugin log
	if (($(smlog | grep -cE "$2" || true))); then echo "ok: $1" | tee -a "$OUT/checks.txt"; else
		echo "FAIL: $1" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); fi
}

wait_for 300 "buffs: menu loaded" 1 || die "titan-mvm did not say that the menu is there"
check "the menu has all 11 items" "buffs: menu loaded with 11 items \(#2006\)"
sleep 5; send "tf_mvm_popfile ${MAP}_advanced"; sleep 15
send "bufftest"
wait_for 540 "UPTEST DONE on" 1 || die "the test did not end"
check "a buy is in the log with the cash before and after" "buffs: .* bought Damage \+15% \(2 this wave\) for 6000, [0-9]+ -> [0-9]+"

say "disposable sentries" # titantf/titan#3467
send "bufftest sentries"
wait_for 180 "UPTEST DONE sentries" 1 || die "the test of the disposable sentries did not end"
check "the limit is on" "disposable sentries: at most 2 for each player"
SENTRY='"engy disposable sentries"' # titantf/titan#5133
smlog | sed -n '/UPTEST auto-upgrade on/,/now a refund/p' >"$OUT/auto-full.txt"
smlog | sed -n '/now a refund/,/cash left at the end/p' >"$OUT/auto-refund.txt"
sentry_buys() { # what, file, how many
	local n; n=$(grep -cE "autoupgrade: \S+ engineer buy pda $SENTRY" "$OUT/$2" || true)
	if ((n == $3)); then echo "ok: $1" | tee -a "$OUT/checks.txt"; else
		echo "FAIL: $1: $n levels, should be $3" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); fi
}
check "auto-upgrade sees that the player has the sentries" "autoupgrade: \S+ engineer skip pda $SENTRY .*reason=maxed"
sentry_buys "auto-upgrade buys no level more" auto-full.txt 0
sentry_buys "after a refund it buys the one level that counts" auto-refund.txt 1

say "a long on-screen text" # titantf/titan#3504
send "bufftest hud"
wait_for 60 "UPTEST DONE hud" 1 || die "the test of the long text did not end"
check "the long text is in the log" "long HUD text: [0-9]+ bytes, TF2 takes 255"

if [[ $PARTS != short ]]; then
	say "a full team"
	send "bufftest team"
	wait_for 420 "UPTEST DONE team" 1 || die "the test of the full team did not end"
fi

say "the off switch"
send "titan_mvm_buffs 0"; sleep 2
send "bufftest off"
wait_for 60 "UPTEST DONE off" 1 || die "the second test did not end"

smlog | grep -E "UPTEST (ok|FAIL)" | sed 's/^.*UPTEST //' | tee "$OUT/uptest.txt" || true
BAD=$((BAD + $(grep -c '^FAIL' "$OUT/uptest.txt" || true)))
cat $SM/logs/errors_*.log 2>/dev/null | cut -c1-220 | sort | uniq -c | head -n 30 || true
if cat $SM/logs/errors_*.log 2>/dev/null | grep -qE 'titan-mvm|buffs'; then echo "FAIL: titan-mvm had errors" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); fi
keep
{
	echo "**Buffs for leftover cash** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $( ((BAD)) && echo "$BAD wrong" || echo passed)"
	echo
	sed 's/^/- /' "$OUT/checks.txt" "$OUT/uptest.txt"
} >>"$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
