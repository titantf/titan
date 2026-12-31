#!/bin/bash
# A server template with plugins and settings of one map, with the real titan-server and titan-api on a real TF2 server
# (titantf/titan#3954, #3955). .github/workflows/template-map.yml runs it as root on a throwaway GitHub-hosted runner,
# never on a live server.
#
#   template-map.sh <out dir>
#
# The template has template-map-extra off for the server, so titan-server moves its file to plugins/disabled/ at the
# first map change. The second map has it on, with a value for its setting, and has template-map-usual off:
#   on that map     the plugin runs from plugins/disabled/, its setting has the template's value although the plugin's own
#                   config file has another, the other plugin is gone, and the plugin report has the file as off for the
#                   server and running from disabled/
#   on the next map all of that is undone: plugins, and settings, also of the plugin that is gone
# Then the same two map changes once more, now with a website that is down for the first 15 seconds of the map: the
# server asks again, and the map gets its plugins and settings late. template-map-api.py stands in for the website, so which plugins and settings
# a map gets is not tested here (apps/server/src/services/servers/templates has the tests of that).
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
USUAL_MAP=koth_viaduct OWN_MAP=koth_harvest_final
GAME=27028 WEB=18728
API=/tmp/template-map-api FIFO=/run/template-map LOG=/var/log/srcds-template-map.log
say() { echo; echo "=== $*"; }
die() { echo "FAILED: $*" | tee -a "$OUT/checks.txt"; exit 1; }
mkdir -p "$OUT" $API /tmp/sm /tmp/plugins
: >"$OUT/checks.txt"
: >$API/reports.log
. "$ROOT/game/tests/tf2-server.sh"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
SOURCEMOD=/tmp/sm/addons/sourcemod/scripting
SPCOMP=$SOURCEMOD/spcomp64 SM_INCLUDE=$SOURCEMOD/include \
	bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins titan-api.sp titan-server.sp >/tmp/compile.log 2>&1 \
	|| { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
for part in test extra usual; do
	(cd /tmp && $SOURCEMOD/spcomp64 "$ROOT/game/tests/template-map-test.sp" "TM_${part^^}=1" -i$SOURCEMOD/include -v0 \
		-o/tmp/plugins/template-map-$part.smx) || die "template-map-$part does not compile"
done

tf2_server
SM=$TF/addons/sourcemod
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
mkdir -p $SM/{logs,data,configs/titan,plugins/disabled} $TF/cfg/sourcemod
cp /tmp/plugins/{titan-api,titan-server,template-map-test,template-map-extra,template-map-usual}.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
for map in $USUAL_MAP $OWN_MAP; do [[ -f $TF/maps/$map.bsp ]] || die "TF2 has no $map any more"; done
echo 'tm_extra 5' >$TF/cfg/sourcemod/template-map-extra.cfg
printf 'hostname "server template"\nsv_lan 1\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
printf '"TitanAPI"\n{\n\t"base_url" "http://127.0.0.1:%s"\n\t"token" "gs_only_for_this_test_server"\n\t"allow_insecure" "1"\n}\n' $WEB >$SM/configs/titan/api.cfg
chown -R tf2:tf2 $TF/addons $TF/cfg

# ---- from here on a check that is wrong is a line in checks.txt, not the end of the script ----
set +e
MARK=0
ok() { echo "ok: $1" | tee -a "$OUT/checks.txt"; }
fail() { echo "FAILED: $1" | tee -a "$OUT/checks.txt"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r'; }
mark() { MARK=$(smlog | wc -l); }
new() { smlog | tail -n +$((MARK + 1)); } # the plugin log since mark
send() { echo "$1" >&9; }
alive() { pgrep -f "srcds_linux.*-port $GAME" >/dev/null; }
finish() {
	smlog >"$OUT/sourcemod.log"
	cp $LOG "$OUT/console.log"
	cp $API/*.log "$OUT/"
	cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null
	send quit
	kill "$STANDIN" 2>/dev/null
	chmod -R a+rX "$OUT"
	local bad
	bad=$(grep -c '^FAILED' "$OUT/checks.txt")
	{
		echo "**Plugins and settings of one map in a server template** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $( ((bad)) && echo "$bad wrong" || echo passed), $(grep -c '^ok' "$OUT/checks.txt") ok"
		echo
		sed 's/^/- /' "$OUT/checks.txt"
		printf '\nThe log of titan-server:\n\n```\n'
		smlog | grep -aE 'TM (map|own|state)|Template: |Plugins: ' | sed -E 's/^L [^ ]+ - ([0-9:]+): /\1 /'
		printf '```\n'
	} | tee -a "$GITHUB_STEP_SUMMARY"
	((bad == 0)) || { echo "FAILED: $bad checks"; exit 1; }
	say "PASSED"
	exit 0
}
stop() { fail "$1"; tail -n 30 $LOG; finish; } # nothing after this can be tested
wait_new() { # seconds, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		new | grep -aE "$2" >/dev/null && return 0
		alive || stop "the server stopped"
		sleep 0.5
	done
	return 1
}
state() { # what, the state it has to be
	local was i seen
	was=$(smlog | grep -ac 'TM state ')
	send tm_ask
	for i in {1..20}; do
		(($(smlog | grep -ac 'TM state ') > was)) && break
		sleep 0.25
	done
	seen=$(smlog | sed -nE 's/.*TM state (.*)/\1/p' | tail -n 1)
	[[ $seen == "$2" ]] && ok "$1: $seen" || fail "$1: $seen (not $2)"
}
said() { new | grep -aF "$2" >/dev/null && ok "$1: \"$2\"" || fail "$1: no line \"$2\""; } # what, text
reported() { # what, "<file> <status>" of the plugins of this test with a comma between them
	local last seen
	last=$(tail -n 1 $API/reports.log | cut -d' ' -f1)
	seen=$(awk -v last="$last" '$1 == last { print $2, $3 }' $API/reports.log | sed 's/template-map-//; s/\.smx//' | sort | paste -sd,)
	[[ $seen == "$2" ]] && ok "$1: the website is told: $seen" || fail "$1: the website is told: $seen (not $2)"
}
arrive() { # map: it runs, and the plugin report of it is out, which comes 15 seconds after its start
	wait_new "${2:-120}" "TM map $1" || stop "$1 did not load"
	wait_new 90 'Plugins: reported ' || stop "no plugin report on $1"
	sleep 2
}
change() { mark; send "changelevel $1"; arrive "$1"; }
late() { # map: the website is down when it starts
	touch $API/down
	mark; send "changelevel $1"
	wait_new 120 "TM map $1" || stop "$1 did not load"
	sleep 15
	state "the website is down" "extra=off usual=plugins tm_extra=5 tm_server=1"
	rm $API/down
	wait_new 30 'Template: 2 settings and 2 plugin changes' || fail "the website is back: the map does not get its plugins and settings"
	sleep 2
}

say "the server"
python3 "$ROOT/game/tests/template-map-api.py" $WEB $API $OWN_MAP >$API/out.log 2>&1 &
STANDIN=$!
: >$LOG
mkfifo $FIFO
exec 9<>$FIFO
cd $SRV || die "no server"
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port $GAME +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $USUAL_MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do alive && break; sleep 1; done
arrive $USUAL_MAP 300
state "before the first map change" "extra=plugins usual=plugins tm_extra=5 tm_server=1"

for round in first second; do
	say "the map with its own plugins and settings, the $round time"
	[[ $round == first ]] && change $OWN_MAP || late $OWN_MAP
	state "$round time on the map" "extra=disabled usual=off tm_extra=9 tm_server=3"
	said "$round time on the map" "TM own config ran: tm_extra=5"
	said "$round time on the map" "Template: disabled/template-map-extra.smx loaded for this map"
	said "$round time on the map" "Template: 2 settings and 2 plugin changes for this map"
	[[ $round == second ]] || reported "$round time on the map" "disabled/extra running,extra disabled,test running"
	say "the next map, the $round time"
	change $USUAL_MAP
	state "$round time on the next map" "extra=off usual=plugins tm_extra=5 tm_server=1"
	reported "$round time on the next map" "extra disabled,test running,usual running"
done

[[ -f $SM/plugins/disabled/template-map-extra.smx && ! -e $SM/plugins/template-map-extra.smx ]] \
	&& ok "the plugin's file is still in plugins/disabled/" || fail "the plugin's file is not in plugins/disabled/ any more"
left=$(smlog | grep -aE 'Template: .*(is not on this server|is not a cvar)')
[[ -z $left ]] && ok "nothing of the template was left out" || { fail "a part of the template was left out"; echo "$left"; }
# The lists of Titan's own content are not on this server: only the plugins and the settings are tested.
errors=$(cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' | grep -aE 'titan-(api|server)|template-map|template' |
	grep -avE 'Missing addons/sourcemod/configs/titan/(content-defaults|precache\.default)\.txt')
[[ -z $errors ]] && ok "no error of the plugins" || { fail "$(wc -l <<<"$errors") error lines of the plugins"; cut -c1-220 <<<"$errors" | sort | uniq -c | head -n 20; }
finish
