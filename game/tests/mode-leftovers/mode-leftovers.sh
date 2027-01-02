#!/bin/bash
# A mode of the Multi-Mod server leaves nothing behind on the next map (titantf/titan#2781), tried on a real TF2 server.
# A workflow runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   mode-leftovers.sh <out dir>
#
# leftovers-probe.sp writes down all cvars, the loaded plugins and one player. The server goes from a map without a mode
# to a map of a mode and back, with the real titan-mapconfigs and game/custom/hub/map-cfg, and the two states must match:
#   a mode          each mode of settings.txt, and back
#   an early end    the map changes again in its first second
#   an unload       a mode plugin is unloaded in the middle of its map
#   another mode    all modes in a row without a normal map between them, as when the vote takes another mode: each is as
#                   it was after a normal map. gScramble sends mp_autoteambalance 1 when it goes, and that must not win
#   the rest        one map for each folder of map-cfg in a row, then the normal map
#   one mode only   a server with game/custom/hub/own/freakfortress-my: the same settings on every map (#7080)
#   a server start  the server starts on a WarioWare map: the same as coming from another map, and nothing stays after it
#   the real plugin tfgungame, the one mode plugin that runs without a map of its own
# Two checks look at the test itself: the modes do change the settings, and without the fix the test sees what stays.
#
# The modes' maps are koth_viaduct under another name, and leftovers-standin.sp stands in for the mode plugins: it changes
# what settings.txt says they change. Most of their builds are only on the live servers. Not here: titan-server, which
# resets some more cvars, the map vote (UMC), and what a plugin does that settings.txt does not know.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../.." && pwd)
BASE=leftovers_normal PORT=27215
FIFO=/run/leftovers LOG=/var/log/srcds-leftovers.log FROM=1 BAD=0
say() { echo; echo "=== $*"; }
ok() { echo "ok: $*" | tee -a "$OUT/checks.txt"; }
fail() { echo "FAILED: $*" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); }
look() { echo "look at: $*" | tee -a "$OUT/checks.txt"; }
keep() {
	mkdir -p "$OUT/states"
	cp "$SNAP"/*.txt "$OUT/states/" 2>/dev/null || true
	tr -d '\r' <$LOG 2>/dev/null | sed -E 's/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/x.x.x.x/g' >"$OUT/console.log" || true
	cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true
	chmod -R a+rX "$OUT"
}
die() { fail "$*"; tr -d '\r' <$LOG 2>/dev/null | tail -n 40 || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod SNAP=$TF/leftovers CFG=$TF/cfg/sourcemod/map-cfg
mkdir -p "$OUT"
: >"$OUT/checks.txt"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins /tmp/real
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
S=/tmp/sm/addons/sourcemod/scripting
for p in server/plugins/titan-mapconfigs tests/mode-leftovers/leftovers-{probe,standin}; do
	(cd /tmp && $S/spcomp64 "$ROOT/game/$p.sp" -i"$S/include" -i"$ROOT/game/tf/addons/sourcemod/scripting/include" -E -O2 -v0 \
		-o"/tmp/plugins/$(basename $p).smx") || die "$p does not compile"
done
real() { # url, sha256, file: the pins of game/server/setup-addons.sh
	grep -qF "$2" "$ROOT/game/server/setup-addons.sh" || { look "setup-addons.sh has another build of $3 now"; return 1; }
	curl -fsSL --retry 3 --max-time 300 -o "/tmp/real/$3" "$1" && echo "$2  /tmp/real/$3" | sha256sum -c --quiet -
}
GG=https://raw.githubusercontent.com/Serafeline/tfgungame-redux/5644108dccf1feef7ba551bc57033c65e5419c1a/addons/sourcemod
ECON=https://github.com/nosoop/SM-TFEconData/releases/download/0.19.1.10
REAL=1
{ real $GG/plugins/tfgungame.smx d7123ed0eb116f6077f4ec1fe2861c93858f78752f52110f03e39b7ab8e06d7e tfgungame.smx &&
	real $GG/data/gungame-data.txt 9fbebe275a2600292476785a46de4e759ddfcce3c38154d67857a057132e9e79 gungame-data.txt &&
	real $GG/configs/gungame-series.cfg 80175b9aa0d87e289bb697ada05793ae260d943d4464d0b1e6cf8bd569deb08b gungame-series.cfg &&
	real $GG/gamedata/tf2gungame.txt 22f9b85622a3c211ba8f1cab6399375381324f7412eea6231a6204b60ec189d1 tf2gungame.txt &&
	real $GG/translations/tfgungame.phrases.txt 090f0c19eb19bf1531054409e1ea27cd62fdc858c51c115687e84ce1bac68ffb tfgungame.phrases.txt &&
	real $ECON/tf_econ_data.smx 80fc257d32165fd14fa71cb8616a66dcf2e233a0ee0155e78bc36be85180ca67 tf_econ_data.smx &&
	real $ECON/tf2.econ_data.txt cdeb0421fa235e208d9df394f147e559a32e684345e9b0a70a8f71906eec7abe tf2.econ_data.txt; } || REAL=0

tf2_server
for a in metamod sourcemod; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
mkdir -p $SM/logs $SM/plugins/disabled $TF/cfg/sourcemod "$SNAP"
cp /tmp/plugins/{titan-mapconfigs,leftovers-probe}.smx $SM/plugins/
cp -r "$ROOT/game/custom/hub/map-cfg" "$CFG"
cp "$HERE/settings.txt" $TF/cfg/leftovers.txt
grep -vE '^(#|$)' "$HERE/settings.txt" | tr -d '\r' >/tmp/settings # plugin, map, when, cvar, mode, TF2, kind
for p in $(awk '{ print $1 }' /tmp/settings | sort -u) gscramble; do
	mkdir -p "$(dirname "$SM/plugins/disabled/$p")"
	cp /tmp/plugins/leftovers-standin.smx "$SM/plugins/disabled/$p.smx"
done
MODES=$(awk '!seen[$2]++ { print $2 }' /tmp/settings)
map() { ln -sf koth_viaduct.bsp "$TF/maps/$1.bsp"; [[ ! -f $TF/maps/koth_viaduct.nav ]] || ln -sf koth_viaduct.nav "$TF/maps/$1.nav"; }
[[ -f $TF/maps/koth_viaduct.bsp ]] || die "TF2 has no koth_viaduct"
for m in $BASE $MODES ctf_2fort_leftovers vsh_leftovers; do map "$m"; done
REST=() # the first config of each folder, whose name is the start of the map's name
for d in "$CFG"/*/; do
	c=$(find "$d" -maxdepth 1 -name '*.cfg' ! -name '*load_*' -printf '%f\n' | LC_ALL=C sort | head -n 1)
	[[ -n $c ]] || continue
	m=${c%.cfg}; m=${m,,}; m=${m%_}_leftovers
	map "$m"; REST+=("$m")
done
cat >$TF/cfg/server.cfg <<'CFG'
hostname "mode leftovers"
sv_lan 1
sv_hibernate_when_empty 0
tf_allow_server_hibernation 0
log on
CFG
chown -R tf2:tf2 $TF/addons $TF/cfg "$SNAP"
chown -h tf2:tf2 $TF/maps/*_leftovers.* $TF/maps/$BASE.*

# What the configs and the mode plugins are known to set. Another cvar that differs is shown, and does not fail the test:
# TF2 changes a few by itself.
{ awk '{ print $4 }' /tmp/settings
	find "$CFG" -name '*.cfg' -exec awk 1 {} + | tr -d '\r' | sed -nE 's/^[[:space:]]*(sm_cvar[[:space:]]+)?([A-Za-z0-9_]+)[[:space:]]+"?[^"[:space:]].*/\2/p'
} | grep -vxE 'sm|exec|hostname|sm_servertype|echo|say' | sort -u >/tmp/watched

alive() { pgrep -x srcds_linux >/dev/null; }
send() { echo "$1" >&9; }
wait_for() { # seconds, the line the server says after line FROM
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		(($(tail -n "+$FROM" $LOG | tr -d '\r' | grep -cE "$2" || true) > 0)) && return 0
		alive || die "the server stopped"
		sleep 0.2
	done
	return 1
}
mark() { FROM=$(($(wc -l <$LOG) + 1)); }
start() { # map
	rm -f $FIFO; mkfifo $FIFO; exec 9<>$FIFO
	touch $LOG; mark
	cd $SRV
	setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port $PORT +ip 0.0.0.0 +sv_lan 1 +maxplayers 24 +map $1" /dev/null <$FIFO >>$LOG 2>&1 &
	for _ in {1..30}; do alive && break; sleep 1; done
	wait_for 300 "LO READY $1" || die "the server did not start on $1"
}
stop() {
	send quit
	for _ in {1..20}; do alive || break; sleep 1; done
	pkill -KILL -x srcds_linux || true
	exec 9>&-
	sleep 2
}
go() { mark; send "changelevel $1"; wait_for 120 "LO READY $1" || die "$1 did not load"; }
snap() { mark; send "leftovers_snap $1"; wait_for 20 "LO SNAP $1" || die "no state $1"; }
val() { awk -F'\t' -v n="$2" '$1 == n { print $2; exit }' "$SNAP/$1.txt"; }
same() { awk -v a="$1" -v b="$2" 'BEGIN { exit !(a == b || (a ~ /^-?[0-9.]+$/ && b ~ /^-?[0-9.]+$/ && a - b < 0.001 && b - a < 0.001)) }'; }
# Name, before and after of all that differs. A cvar that is new comes from a plugin and is not a leftover.
changes() { # state before, state after
	awk -F'\t' 'NR == FNR { was[$1] = $2; next }
		{ now[$1] = $2 }
		!($1 in was) && /^(plugin|entity|player):/ { print $1 "\t-\t" $2 }
		($1 in was) && was[$1] != $2 && !/^default:/ { print $1 "\t" was[$1] "\t" $2 }
		END { for (k in was) if (!(k in now) && k !~ /^default:/) print k "\t" was[k] "\t-" }' "$SNAP/$1.txt" "$SNAP/$2.txt" |
		{ grep -vP '^(hostname|sm_servertype|nextlevel|sm_nextmap)\t' || true; } | sort
}
judge() { # state before, state after, what this is about
	local name was now bad='' other=''
	while IFS=$'\t' read -r name was now; do
		if grep -qxF "$name" /tmp/noise; then continue; fi
		if [[ $name =~ ^(plugin|entity|player): ]] || grep -qxF "$name" /tmp/watched; then bad+=", $name $was -> $now"; else other+=", $name $was -> $now"; fi
	done < <(changes "$1" "$2")
	[[ -z $other ]] || look "$3: ${other:2}"
	if [[ -z $bad ]]; then ok "$3"; else fail "$3: ${bad:2}"; fi
}

say "a map without a mode"
start $BASE
snap normal-0; go $BASE; snap normal
changes normal-0 normal | cut -f1 >/tmp/noise
noise=$(grep -xFf /tmp/watched /tmp/noise | paste -sd' ' || true)
if [[ -z $noise ]]; then ok "two normal maps have the same settings"; else fail "these change on every map, so the test cannot judge them: $noise"; fi
[[ ! -s /tmp/noise ]] || look "TF2 changes these by itself: $(paste -sd' ' /tmp/noise)"
[[ $(val normal player:alive) == yes ]] && ok "a player stands on the map" || fail "the fake player is not alive"
wrong=''
while read -r _ _ _ cvar _ tf2 _; do
	same "$(val normal "default:$cvar")" "$tf2" && same "$(val normal "$cvar")" "$tf2" ||
		wrong+=", $cvar is $(val normal "$cvar"), TF2's own value is $(val normal "default:$cvar"), settings.txt says $tf2"
done </tmp/settings
if [[ -z $wrong ]]; then ok "a normal map has TF2's own values"; else fail "${wrong:2}"; fi

say "the test sees the fault without the fix"
cp "$CFG/unload_gamemodes.cfg" /tmp/unload.cfg
awk 'NR == FNR { drop[$4] = 1; next } { n = $1 == "sm_cvar" ? $2 : $1 } !(n in drop)' /tmp/settings /tmp/unload.cfg >"$CFG/unload_gamemodes.cfg"
go gg_2fort_leftovers; go $BASE; snap without-fix
cat /tmp/unload.cfg >"$CFG/unload_gamemodes.cfg"
if same "$(val without-fix mp_respawnwavetime)" 0; then ok "without the fix Gun Game's respawn time stays"; else fail "without the fix nothing stays, so this test proves nothing"; fi
go $BASE; snap with-fix; judge normal with-fix "the fix also repairs a server that already has it"

say "each mode and back"
for m in $MODES; do
	go "$m"; snap "$m"
	wrong=''
	while read -r _ of _ cvar mode _; do
		[[ $of != "$m" ]] || same "$(val "$m" "$cvar")" "$mode" || wrong+=", $cvar is $(val "$m" "$cvar") and not $mode"
	done </tmp/settings
	[[ $(val "$m" entity:leftover) != 0 && $(val "$m" player:gravity) != "$(val normal player:gravity)" ]] || wrong+=", the player or the entity did not change"
	if [[ -z $wrong ]]; then ok "$m changes its settings"; else fail "$m: ${wrong:2}"; fi
	go $BASE; snap "after-$m"; judge normal "after-$m" "nothing stays after $m"
done

say "the map ends in its first second"
for m in jump_leftovers dr_leftovers gg_2fort_leftovers warioware_redux_leftovers; do
	mark; send "changelevel $m"; wait_for 120 "LO MAP $m" || die "$m did not load"
	go $BASE; snap "early-$m"; judge normal "early-$m" "nothing stays after an early end of $m"
done

say "a plugin is unloaded in the middle of its map"
go warioware_redux_leftovers
send "sm plugins unload disabled/warioware/AS-MicroTF2"; sleep 2; snap unloaded
[[ -z $(val unloaded plugin:disabled/warioware/AS-MicroTF2.smx) ]] && ok "WarioWare is unloaded" || fail "WarioWare is still loaded"
go $BASE; snap after-unloaded; judge normal after-unloaded "nothing stays after an unload in the middle of the map"

say "from one mode straight to another"
prev=$(tail -n 1 <<<"$MODES")
go "$prev"
for m in $MODES; do
	go "$m"; snap "row-$m"
	judge "$m" "row-$m" "$m is the same after $prev as after a normal map"
	prev=$m
done
grep -rqF 'sm plugins load disabled/gscramble' "$CFG/classwars/arena_.cfg" || fail "arena_ maps have no gScramble now: take another mode here"
go arena_leftovers; go warioware_redux_leftovers; snap after-gscramble
if same "$(val after-gscramble mp_autoteambalance)" 0; then ok "gScramble of the last mode does not turn team balance on in WarioWare"; else fail "gScramble of the last mode turns team balance on in WarioWare"; fi

say "one map for each folder of map-cfg"
for m in "${REST[@]}"; do go "$m"; done
go $BASE; snap after-rest; judge normal after-rest "nothing stays after ${#REST[@]} modes in a row"

say "a server of one mode (titantf/titan#7080)"
cp -r "$ROOT/game/custom/hub/own/freakfortress-my" "$CFG/zz-server"
# A plugin that a config loads reads its own file late. sm_execcfg comes as late, and 5 must not win over the 12.
echo 'sm_execcfg late.cfg' >"$CFG/zz-server/vsh_.cfg"
echo 'tf_bot_quota 5' >$TF/cfg/late.cfg
chown -R tf2:tf2 "$CFG/zz-server" $TF/cfg/late.cfg
own=$(($(wc -l <$LOG) + 1))
for m in vsh_leftovers ctf_2fort_leftovers $BASE; do
	go "$m"; sleep 2; snap "own-$m"
	wrong=''
	while read -r cvar value; do
		[[ -n $(val "own-$m" "$cvar") ]] || continue # of a plugin that is not here
		same "$(val "own-$m" "$cvar")" "$value" || wrong+=", $cvar is $(val "own-$m" "$cvar") and not $value"
	done < <(tr -d '\r' <"$CFG/zz-server/every_map.cfg" | sed -nE 's/^(sm_cvar[[:space:]]+)?(mp_|tf_|sv_)([a-z0-9_]+)[[:space:]]+"([^"]*)".*/\2\3 \4/p')
	if [[ -z $wrong ]]; then ok "$m has the settings of the server's own file"; else fail "$m: ${wrong:2}"; fi
done
[[ $(val own-$BASE tf_bot_quota) == 12 ]] && ok "the last word is the server's own" || fail "tf_bot_quota is $(val own-$BASE tf_bot_quota)"
for m in ctf_2fort_leftovers $BASE; do judge own-vsh_leftovers "own-$m" "$m is the same as a map of the mode"; done
others=$(tail -n "+$own" $LOG | tr -d '\r' | grep -F 'Executing map specific config' | grep -vE 'map-cfg/(freakfortress|zz-server)/' || true)
if [[ -z $others ]]; then ok "no map brings the config of another mode"; else fail "configs of other modes ran"; cut -c1-200 <<<"$others"; fi
rm -rf "$CFG/zz-server" $TF/cfg/late.cfg

say "the server starts in a mode"
stop
start warioware_redux_leftovers
snap straight; judge warioware_redux_leftovers straight "WarioWare is the same at the start of the server"
go $BASE; snap after-straight; judge normal after-straight "nothing stays after a start in WarioWare"

errors=$(cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' | grep -E 'leftovers|titan-mapconfigs|disabled/' || true)
if [[ -z $errors ]]; then ok "no error of the plugins"; else fail "$(wc -l <<<"$errors") error lines of the plugins"; cut -c1-220 <<<"$errors" | sort | uniq -c | head -n 20; fi

say "the real Gun Game plugin"
if ((REAL)); then
	bash "$ROOT/game/scripts/vendor.sh" fetch tf2items $TF
	mkdir -p $SM/data
	cp /tmp/real/tf_econ_data.smx $SM/plugins/
	cp /tmp/real/{tf2gungame,tf2.econ_data}.txt $SM/gamedata/
	cp /tmp/real/gungame-data.txt $SM/data/
	cp /tmp/real/gungame-series.cfg $SM/configs/
	cp /tmp/real/tfgungame.phrases.txt $SM/translations/
	cp /tmp/real/tfgungame.smx $SM/plugins/disabled/gungame/tfgungame.smx
	chown -R tf2:tf2 $TF/addons
	go $BASE; snap real-before
	go gg_2fort_leftovers; snap real
	if [[ $(val real plugin:disabled/gungame/tfgungame.smx) == running ]]; then
		if same "$(val real mp_respawnwavetime)" 0; then ok "the real Gun Game sets the respawn time, as settings.txt says"; else fail "the real Gun Game no longer sets the respawn time: look at settings.txt"; fi
		go $BASE; snap after-real; judge real-before after-real "nothing stays after the real Gun Game"
	elif grep -qF '[GunGame] Config file' $SM/logs/errors_*.log 2>/dev/null; then
		fail "the real Gun Game stops at its settings file (titantf/titan#6326)"
	else
		look "the real Gun Game does not run here, so only its stand-in was tried"
	fi
else
	look "the real Gun Game could not be downloaded, so only its stand-in was tried"
fi

stop
keep
say "result"
cat "$OUT/checks.txt"
[[ -z ${GITHUB_STEP_SUMMARY:-} ]] || sed -E 's/^FAILED/**FAILED**/; s/^/- /' "$OUT/checks.txt" >>"$GITHUB_STEP_SUMMARY"
((BAD == 0)) || { echo "$BAD checks failed"; exit 1; }
