#!/bin/bash
# Every boss of data/freak_fortress_2/characters.cfg in the real Freak Fortress 2 on a real TF2 server, with one lone
# player (titantf/titan#3707): no file of a boss is missing, the rage works, and the round ends for both winners.
# .github/workflows/ff2-bosses.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   ff2-bosses.sh <out dir>          gets checks.txt and the logs
#   ff2-bosses.sh <out dir> maps     one round with the first boss on each map of the group "Freak Fortress" instead; the
#                                    maps and their path files come from FastDL
#
# The bosses, their packs and the bots' numbers are those of the live server; ff2-bosses-test.sp plays the rounds.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1 WHAT=${2:-bosses}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
MAP=arena_lumberyard
if [[ $WHAT == maps ]]; then
	mapfile -t MAPS < <(sed -n '/^[[:space:]]*"Freak Fortress"/,/^[[:space:]]*}/p' "$ROOT/game/custom/hub/umc_mapcycle.txt" | sed -nE 's/^[[:space:]]*"(vsh_[A-Za-z0-9_-]+)".*/\1/p')
	((${#MAPS[@]} >= 20)) || { echo "umc_mapcycle.txt has ${#MAPS[@]} maps"; exit 2; }
	MAP=${MAPS[0]}
fi
PORT=27238
FIFO=/run/ff2-bosses LOG=/var/log/srcds-ff2-bosses.log
. "$ROOT/game/tests/tf2-server.sh"
. "$ROOT/game/tests/ff2-server.sh"
SM=$TF/addons/sourcemod
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() {
	smlog >"$OUT/sourcemod.log"
	tr -d '\r' <$LOG 2>/dev/null | sed -E 's/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/x.x.x.x/g' >"$OUT/console.log" || true
	cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' >"$OUT/errors.log" || true
	chmod -R a+rX "$OUT"
}
die() { echo "FAILED: $*" | tee -a "$OUT/checks.txt"; keep; tail -n 40 "$OUT/sourcemod.log"; tail -n 40 "$OUT/console.log"; exit 1; }
mkdir -p "$OUT"
: >"$OUT/checks.txt"
: >$LOG

ff2_plugins game/tests/ff2-bosses-test game/server/plugins/tf2attributes game/server/plugins/tf2x10 game/server/plugins/titan-ff2-abilities
packs=https://github.com/Batfoxkid/Freak-Fortress-2-Rewrite/releases/download/1.3.319
pinned $packs/Blitzkrieg-DLC.zip ec849e7c718960ebfd0523186f00bea8c5697fb9c3663a73865b46cc30335d05 blitz.zip
pinned $packs/Epic-Scout-DLC.zip 831ab484224573e6c671b400ad31caf5e1545c60fdbe8e3cc9df89727b29bbd0 scout.zip
pinned $packs/Gray-Mann-DLC.zip 0a70b6673a5b6d1b54526c1fb6308f96453e2bf7eeab05ae48ccec54c3884a34 gray.zip
tf2_server
[[ $WHAT == maps || -f $TF/maps/$MAP.bsp ]] || die "TF2 has no $MAP any more"
ff2_install saxtonhale
own=$ROOT/game/tf/addons/sourcemod
mkdir -p /tmp/ff2/packs
for p in blitz scout gray; do unzip -qo /tmp/ff2/$p.zip -d /tmp/ff2/packs; done
chmod -R a+rX /tmp/ff2/packs
cp /tmp/ff2/packs/*/addons/sourcemod/configs/freak_fortress_2/*.cfg $SM/configs/freak_fortress_2/
cp "$own"/configs/freak_fortress_2/*.cfg $SM/configs/freak_fortress_2/ # this repo's over the packs'
for p in /tmp/ff2/packs/*/; do for d in models materials sound scripts; do [[ ! -d $p$d ]] || cp -r "$p$d" $TF/; done; done
# The eyes of Ninja Spy, which his pack forgot: the two files that setup-addons.sh makes (titantf/titan#3720).
mkdir -p $TF/materials/freak_fortress_2/ninjaspy
for x in l r; do
	printf 'patch\n{\n\tinclude "materials/models/player/spy/eyeball_%s.vmt"\n}\n' $x >$TF/materials/freak_fortress_2/ninjaspy/eyeball_$x.vmt
done
cp "$own"/configs/x10.{default,vshff2}.txt $SM/configs/
cp "$own"/gamedata/tf2.titan.txt $SM/gamedata/
# All bosses at once: the live server takes "limit" of them for each map.
[[ $WHAT == maps ]] || sed '/"limit"/d' "$own/data/freak_fortress_2/characters.cfg" >$SM/data/freak_fortress_2/characters.cfg
BOSSES=$(tr -d '\r' <$SM/data/freak_fortress_2/characters.cfg | grep -cE '^\s\s"[a-z_]+"(\s+""|$)') # a name with settings has them on the next lines
[[ $WHAT == maps ]] || ((BOSSES >= 5)) || die "characters.cfg has $BOSSES bosses"
# How many robots, how good, and whether they change class where they spawn (#5358): as the live config has it.
BOTS=$(tr -d '\r' <"$ROOT/game/custom/hub/map-cfg/freakfortress/vsh_.cfg" | sed -nE 's/^(sm_cvar )?(tf_bot_[a-z_]+[[:space:]]+"[a-z0-9]+").*/\2/p')
grep -q '^tf_bot_quota[[:space:]]' <<<"$BOTS" || die "vsh_.cfg has no tf_bot_quota"
X10BOTS=$(tr -d '\r' <"$ROOT/game/custom/hub/map-cfg/freakfortress/vsh_.cfg" | sed -nE 's/^tf2x10_includebots[[:space:]]+"([01])".*/\1/p')
[[ -n $X10BOTS ]] || die "vsh_.cfg has no tf2x10_includebots"
cat >$TF/cfg/server.cfg <<CFG
hostname "every boss"
sv_lan 1
sv_cheats 1
nb_blind 1
mp_timelimit 0
mp_winlimit 0
mp_maxrounds 0
mp_waitingforplayers_time 15
mp_bonusroundtime 5
mp_idledealmethod 0
mp_autoteambalance 0
mp_teams_unbalance_limit 0
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
$BOTS
log on
sv_logecho 1
bo_maps $([[ $WHAT == maps ]] && echo 1 || echo 0)
bo_x10_bots $X10BOTS
CFG

fetch_map() { # FastDL serves game clients only
	local f
	for f in bsp nav; do
		[[ $f != nav ]] || ! grep -qaF "maps/$1.nav" "$TF/maps/$1.bsp" || continue # the map packs its own, as vsh_2fortdesk_v8
		curl -fsSL --retry 3 --max-time 300 -A "Half-Life 2" "https://zeus.titan.tf/tf/maps/$1.$f.bz2" | bunzip2 >"$TF/maps/$1.$f" || { rm -f "$TF/maps/$1".{bsp,nav}; NO="its $f is not on FastDL"; return 1; }
	done
	chown tf2:tf2 "$TF/maps/$1".*
}
play_maps() { # each map in turn; one that stops the server does not end the others
	local before end
	for MAP in "${MAPS[@]}"; do
		say "$MAP"
		fetch_map "$MAP" || { echo "FAILED: $MAP: $NO" | tee -a "$OUT/checks.txt"; continue; }
		before=$(smlog | grep -c 'BO done' || true)
		if alive; then echo "changelevel $MAP" >&9; else ff2_start; fi
		end=$((SECONDS + 360))
		until (($(smlog | grep -c 'BO done' || true) > before)); do
			sleep 1
			alive || { echo "FAILED: $MAP: the server stopped" | tee -a "$OUT/checks.txt"; break; }
			((SECONDS < end)) || { echo "FAILED: $MAP: no answer" | tee -a "$OUT/checks.txt"; break; }
		done
		rm -f "$TF/maps/$MAP".{bsp,nav}
	done
}
if [[ $WHAT == maps ]]; then
	play_maps
	echo quit >&9
	smlog | sed -nE 's/^.*BO (ok|FAILED|look): /\1: /p' | tee -a "$OUT/checks.txt"
	keep
	PLAYED=$(grep -c '^ok: .* the round ends' "$OUT/checks.txt" || true)
	((PLAYED == ${#MAPS[@]})) && echo "ok: a whole round on all $PLAYED maps" | tee -a "$OUT/checks.txt" || echo "FAILED: a whole round on $PLAYED of ${#MAPS[@]} maps" | tee -a "$OUT/checks.txt"
	[[ -z ${GITHUB_STEP_SUMMARY:-} ]] || sed -E 's/^FAILED/**FAILED**/; s/^/- /' "$OUT/checks.txt" >>"$GITHUB_STEP_SUMMARY"
	! grep -q '^FAILED' "$OUT/checks.txt" || { echo; echo "some checks failed"; exit 1; }
	say "PASSED"
	exit 0
fi

say "$BOSSES bosses"
ff2_start
END=$((SECONDS + 240 + BOSSES * 60))
until smlog | grep -q 'BO done'; do
	alive || die "the server stopped"
	((SECONDS < END)) || { echo 'sm plugins list' >&9; echo 'status' >&9; sleep 2; die "the test does not end"; }
	sleep 1
done
echo quit >&9

smlog | sed -nE 's/^.*BO (ok|FAILED|look): /\1: /p' | tee -a "$OUT/checks.txt"
keep
PLAYED=$(grep -c '^ok: .* the round ends' "$OUT/checks.txt" || true)
((PLAYED == BOSSES)) && echo "ok: all $BOSSES bosses played" | tee -a "$OUT/checks.txt" || echo "FAILED: $PLAYED of $BOSSES bosses played" | tee -a "$OUT/checks.txt"
MISSING=$(grep -hoE "\[Boss\] .*" "$OUT/errors.log" | sort -u || true)
if [[ -n $MISSING ]]; then sed 's/^/FAILED: /' <<<"$MISSING" | tee -a "$OUT/checks.txt"; else echo "ok: FF2 finds every file that the bosses name" | tee -a "$OUT/checks.txt"; fi
[[ ! -s $OUT/errors.log ]] || { echo "look: $(wc -l <"$OUT/errors.log") error lines in all, see errors.log" | tee -a "$OUT/checks.txt"; sort "$OUT/errors.log" | cut -c1-200 | head -n 40; }
if grep -qE 'ff2-bosses|titan-ff2|tf2x10' "$OUT/errors.log"; then echo "FAILED: our plugins had errors" | tee -a "$OUT/checks.txt"; else echo "ok: no error of our code" | tee -a "$OUT/checks.txt"; fi
[[ -z ${GITHUB_STEP_SUMMARY:-} ]] || sed -E 's/^FAILED/**FAILED**/; s/^/- /' "$OUT/checks.txt" >>"$GITHUB_STEP_SUMMARY"
! grep -q '^FAILED' "$OUT/checks.txt" || { echo; echo "some checks failed"; exit 1; }
say "PASSED"
