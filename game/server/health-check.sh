#!/bin/bash
# titan-tf2 health check (titantf/titan#1803), run by titan-tf2-health.timer every 5 min; health-check-install.sh installs it.
# Starts the game server when it is down, and restarts it when it hangs. A hang is ALL of these:
#   - no map load is going on (a load that takes over LOAD_MAX seconds counts as stuck);
#   - no answer to the public query, TRIES times over about 2 minutes;
#   - the console wrote nothing in the last QUIET seconds, commands typed into it left out;
#   - the console does not answer an echo either (servers with the console bridge).
# The query alone says too little: a game that banned this machine's own address (failed rcon logins) never answers it.
# An empty server can be silent for a minute, so silence alone says too little too.
# A disk that is nearly full is told to staff first (titantf/titan#2422), once a day while it stays full.
# On the one server with $R/site-watch it also looks at the website, which cannot say itself that it is down (#2428).
# The jobs around the game (HELPERS) are looked at too: staff hear of one that keeps failing (titantf/titan#4169).
# A server that setup.sh stopped for its work is left to setup.sh.
# Keep a stopped server down: sudo touch /srv/titan/health-hold (remove the file afterwards).
# Lines in the journal: journalctl -t titan-health. A hang restart first saves the console tail with crash-capture.sh.
set -u
R=${TITAN_ROOT:-/srv/titan}
FIFO=${TITAN_CONSOLE_FIFO:-/run/alchemy-console/titan-tf2.fifo}
PORT=$(sed -n 's/^TITAN_PORT=\([0-9]*\).*/\1/p' "${TITAN_ENV:-/etc/titan/server.env}" 2>/dev/null); PORT=${PORT:-27015}
TRIES=7; GAP=20; QUIET=60; LOAD_MAX=240; YOUNG=300
DISK_FULL=92; DISK_FINE=90; DISK_TOLD=${TITAN_RUN:-/run}/titan-disk-full   # /run: it can be written on a full disk
SITE=${TITAN_SITE:-https://titan.tf/api/servers}; SITE_LOOKS=3; SITE_BAD=${TITAN_RUN:-/run}/titan-site-bad; SITE_TOLD=${TITAN_RUN:-/run}/titan-site-told
HELPER_LOOKS=3; HELPER_BAD=${TITAN_RUN:-/run}/titan-helper-bad; HELPER_TOLD=${TITAN_RUN:-/run}/titan-helper-told   # + the unit
HELPERS="titan-mapfetch.service|map downloads and map changes
weapon-config-pull.service|the x1000 weapon values
titan-console-feed.service|the live console
titan-stac-watch.service|the anti-cheat watch
titan-log-memory.service|the copy of the game's logs
titan-tf2-update.service|TF2 updates
titan-files-check.service|the daily look at missions and plugins
titan-mission-pull.service|the missions from titan.tf"
# The terminal repeats what the Alchemy agent and staff type, maybe also while the game hangs.
TYPED='^(status|stats|echo .*|sm .*|sm_[a-z_]+( .*)?)$'

log(){ logger -t titan-health "$*"; }
state(){ systemctl show titan-tf2 -p ActiveState --value; }
console(){ journalctl -q -u titan-tf2 -t srcds -t srcds_run -t bash --since "-$1s" --no-pager -o cat "${@:2}" 2>/dev/null; }
players(){ timeout 15 python3 "$R/bin/players.py" local "$PORT" 2>/dev/null; }
loading(){ # the newest map line of the last LOAD_MAX seconds is not the end of a load
	case "$(console $LOAD_MAX -g 'Host_Changelevel|Loading map "|Started map "|map started: ' | tail -n 1)" in
		''|*'map started: '*) return 1 ;;
	esac
}
answers(){ # the game prints the token on a line of its own; the terminal only repeats "echo <token>"
	[ -p "$FIFO" ] || return 1
	local t; t="titan-health-$(date +%s)-$$"
	timeout 5 bash -c 'printf "echo %s\n" "$1" > "$2"' _ "$t" "$FIFO" || return 1
	for _ in 1 2 3 4 5; do sleep 2; console 30 | grep -qxE "$t *" && return 0; done
	return 1
}
disk(){ # below 10% free (DISK_FINE) no new map of the rotation is downloaded any more, see README.md "Maps on demand"
	local used
	used=$(df --output=pcent "$R" 2>/dev/null | tr -dc '0-9\n' | tail -n 1)
	[ -n "$used" ] || return
	[ "$used" -lt $DISK_FINE ] && { rm -f "$DISK_TOLD"; return; }
	[ "$used" -ge $DISK_FULL ] || return
	[ -n "$(find "$DISK_TOLD" -mmin -1440 2>/dev/null)" ] && return
	log "disk ${used}% full"
	timeout 60 python3 -I "$R/bin/staff-alert.py" diskFull "The disk of this server is ${used}% full. It downloads no new maps now, and at 100% it cannot save logs or take updates. Free some space: old crash reports, demos and logs first." < /dev/null > /dev/null 2>&1 &&
		: > "$DISK_TOLD"
}

site(){ # SITE_LOOKS checks in a row without an answer are 10 minutes: a release is over long before
	[ -e "$R/site-watch" ] || return
	if curl -fsS -m 15 -o /dev/null "$SITE" 2>/dev/null; then
		rm -f "$SITE_BAD"
		[ -e "$SITE_TOLD" ] || return
		log "titan.tf answers again"
		timeout 60 python3 -I "$R/bin/staff-alert.py" site "titan.tf works again." < /dev/null > /dev/null 2>&1 && rm -f "$SITE_TOLD"
		return
	fi
	echo bad >> "$SITE_BAD"
	log "titan.tf does not answer ($(grep -c bad "$SITE_BAD"))"
	[ -e "$SITE_TOLD" ] && return
	[ "$(grep -c bad "$SITE_BAD")" -ge $SITE_LOOKS ] || return
	timeout 60 python3 -I "$R/bin/staff-alert.py" site "titan.tf has not answered for 10 minutes, seen from a game server. The website and everything in the game that needs it do not work now. You get one more message when it works again." < /dev/null > /dev/null 2>&1 &&
		: > "$SITE_TOLD"
}

helper_error(){ # UNIT SINCE: a Python error in its log
	[ -n "$(journalctl -q -u "$1" --since "$2" --no-pager -o cat -n 1 -g '^Traceback' 2>/dev/null)" ]
}

helper(){ # UNIT WHAT. HELPER_LOOKS bad looks in a row are 10 minutes: one failed download is no news
	local sub result first bad=
	sub=$(systemctl show "$1" -p SubState --value); result=$(systemctl show "$1" -p Result --value)
	case "$sub" in start|start-pre|start-post) return ;; esac   # at work now: the next look tells
	[ "${result:-success}" = success ] || bad=1
	# one that runs on after an error, as the map helper did for 18 hours (titantf/titan#2941)
	helper_error "$1" -15min && bad=1
	[ -n "$bad" ] || { rm -f "$HELPER_BAD-$1" "$HELPER_TOLD-$1"; return; }
	echo "bad $(date +%s)" >> "$HELPER_BAD-$1"
	[ "$(grep -c bad "$HELPER_BAD-$1")" -ge $HELPER_LOOKS ] || return
	[ -n "$(find "$HELPER_TOLD-$1" -mmin -1440 2>/dev/null)" ] && return
	# Three looks see the same error, 15 minutes back: one that runs on needs a second error, after the first look.
	first=$(sed -n '1s/^bad //p' "$HELPER_BAD-$1")
	[ "${result:-success}" != success ] || helper_error "$1" "@${first:-0}" || return
	log "helper $1 keeps failing ($sub, $result)"
	journalctl -q -u "$1" --since -15min --no-pager -o cat -n 8 2>/dev/null |
		timeout 60 python3 -I "$R/bin/staff-alert.py" helperFailed "A job of this server has failed for 10 minutes or longer: $2 ($1). The game itself runs on. The log of the job says why. You get this once a day while it lasts." > /dev/null 2>&1 &&
		: > "$HELPER_TOLD-$1"
}
helpers(){
	local unit what
	while IFS='|' read -r unit what; do helper "$unit" "$what"; done <<< "$HELPERS"
	for unit in $(systemctl list-units --all --plain --no-legend 'plugin-pull@*.service' | grep -oE '^plugin-pull@[^ ]+'); do
		helper "$unit" "plugin updates"
	done
}

disk
site
helpers
[ -e "$R/health-hold" ] && { log "on hold ($R/health-hold), skip"; exit 0; }
st=$(state)
case "$st" in
	active) ;;
	inactive|failed)
		# It would run with half of the new files (#6459). When setup.sh fails, the next check starts it.
		pgrep -f 'game/server/setup\.sh' > /dev/null && { log "unit $st, setup.sh runs: skip"; exit 0; }
		log "unit $st, starting"; systemctl reset-failed titan-tf2; systemctl start titan-tf2; exit 0 ;;
	*) log "unit $st, skip"; exit 0 ;;
esac
start=$(systemctl show titan-tf2 -p ExecMainStartTimestampMonotonic --value); now=$(awk '{print int($1*1000000)}' /proc/uptime)
[ $(((now - start) / 1000000)) -lt $YOUNG ] && { log "up under 5 min, skip"; exit 0; }

for ((i = 1; i <= TRIES; i++)); do
	n=$(players) && { log "ok players=$n$([ $i -gt 1 ] && echo " after $((i - 1)) missed answers")"; exit 0; }
	loading && { log "no answer, a map is loading: skip"; exit 0; }
	[ $i -lt $TRIES ] && sleep $GAP
done
st=$(state); [ "$st" = active ] || { log "unit $st now, skip"; exit 0; }
lines=$(console $QUIET | grep -cvE "$TYPED")
[ "$lines" -gt 0 ] && { log "no answer to $TRIES queries, but the console wrote $lines lines in the last ${QUIET}s: running, not restarted"; exit 0; }
answers && { log "no answer to $TRIES queries, but the console answers: running, not restarted"; exit 0; }

log "HANG: no answer to $TRIES queries, console silent for ${QUIET}s and no answer to an echo: saving the tail and restarting"
SERVICE_RESULT=hang EXIT_CODE=hang EXIT_STATUS=noquery timeout 120 "$R/bin/crash-capture.sh"
systemctl restart titan-tf2
log "restarted after a hang: unit $(state)"
