#!/bin/bash
# titan game server copied to another Azure region (titantf/titan#1190): keep the copy out of play until its
# cutover. Runs as root on the copy; region-move.sh sends it over ssh (`sudo bash -s <cmd>`), so the copy needs no
# newer repo checkout than its disk had.
#   hold      stop and disable the server's own units (titan-*, alchemy-*, weapon-config-pull), listing them in
#             $D/held-units first. A copy boots from the source's disk with them enabled; the cloud firewall
#             (region-move.sh) keeps it off the internet until this has run.
#   selftest  start srcds once on the held copy, with sv_lan 1 and no internet, and check that the map loads and
#             SourceMod loads the plugins; stops it after. Writes logs and map state, so a sync must follow.
#   release   pin the place in the name, then enable and start the held units: the copy is the live server. Only
#             after a sync (region-move.sh sync) that came after the last selftest.
#   status    held units, last sync, what runs.
set -euo pipefail
D=/srv/titan/region-move; ENV=/etc/titan/server.env; TF=/srv/tf2/server/tf
UNITS='^(titan-|alchemy-|weapon-config-pull|sf2-)'   # every unit region-move.sh sync copies
say(){ echo "region-hold: $*"; }
[[ $(id -u) == 0 ]] || { say "run as root"; exit 2; }
mkdir -p "$D"; chmod 700 "$D"

enabled_units(){ systemctl list-unit-files --state=enabled --no-legend --no-pager | awk '{print $1}' | grep -E "$UNITS" || true; }

# The place in the server name (titan_place, #1138) stays what the source showed ("HK"): setup.sh would otherwise
# look the new region up in places.tsv, and the server names stay as they are (#1190 decision).
pin_place(){
	local p; p=$(sed -n 's/^titan_place "\([A-Z]\{2,3\}\)".*/\1/p' "$TF/cfg/server.cfg" 2>/dev/null | head -n1)
	[[ -n $p ]] || { say "no titan_place in server.cfg: place left as it is"; return 0; }
	if grep -q '^TITAN_PLACE=' "$ENV"; then sed -i "s/^TITAN_PLACE=.*/TITAN_PLACE=$p/" "$ENV"; else echo "TITAN_PLACE=$p" >> "$ENV"; fi
	say "place pinned: TITAN_PLACE=$p in $ENV"
}

hold(){
	# The first hold keeps the list: a later one finds the units already disabled.
	# Units held before stay on the list (they are disabled now); a sync can bring newly enabled ones.
	{ cat "$D/held-units" 2>/dev/null || true; enabled_units; } | sort -u > "$D/held-units.new"
	mv "$D/held-units.new" "$D/held-units"
	local u; mapfile -t u < "$D/held-units"
	((${#u[@]})) || { say "no units to hold"; return 0; }
	systemctl disable --now "${u[@]}" 2>&1 | grep -v '^Removed' || true
	# A transient unit a teammate left (systemd-run) is gone after the copy's first boot; stop any that came back.
	systemctl stop titan-tf2 2>/dev/null || true
	rm -f "$D/synced-at"; date -u +%FT%TZ > "$D/held-at"
	pin_place
	say "held: ${u[*]}"
}

selftest(){
	[[ -s $D/held-at ]] || { say "hold first"; exit 2; }
	! systemctl is-active -q titan-tf2 || { say "titan-tf2 runs: not held"; exit 2; }
	local map log=$D/selftest.log bin
	# The same binary the unit runs (srcds_run, 32-bit); its last ExecStart wins.
	bin=$(systemctl cat titan-tf2 | grep -o '/srv/tf2/server/srcds_run[_0-9a-z]*' | tail -n1); bin=${bin:-/srv/tf2/server/srcds_run}
	map=$(sed -n 's/^TITAN_MAP=\(.*\)/\1/p' "$ENV" | tr -d '"' | head -n1); map=${map:-ctf_2fort}
	[[ -s $TF/maps/$map.bsp ]] || map=ctf_2fort
	rm -f "$D/synced-at"
	say "srcds on $map, sv_lan 1, 1 to 5 min"
	: > "$log"
	# The plugin list once the map has started (and SourceMod's plugins with it), then quit.
	{ for _ in $(seq 240); do grep -qE 'Started map|map started:' "$log" && break; sleep 1; done
		sleep 20; echo "sm plugins list"; sleep 10; echo "quit"; sleep 10; } |
		(cd /srv/tf2/server && sudo -u tf2 timeout 300 "$bin" -game tf -console -norestart -port 27015 +maxplayers 32 \
			+sv_lan 1 +ip 0.0.0.0 +servercfgfile server.cfg +mapcyclefile mapcycle.txt +map "$map") > "$log" 2>&1 || true
	pkill -u tf2 -f 'srcds_linux' 2>/dev/null || true
	local loaded errs
	loaded=$(grep -cE '^\s*\[?[0-9]+\]? +(<[A-Za-z]+> +)?"' "$log" || true)
	errs=$(grep -cE '<Error>|<Failed>' "$log" || true)
	grep -qE "Initializing Steam libraries|Started map \"$map\"|Executing dedicated server config" "$log" || { say "srcds did not start, see $log"; exit 1; }
	say "map $map up, plugins listed: $loaded, failed or errored: $errs (log $log)"
	grep -E '<Error>|<Failed>' "$log" | head -n 10 || true
}

release(){
	[[ -s $D/held-units ]] || { say "nothing held"; exit 2; }
	[[ -s $D/synced-at || ${1:-} == --force ]] || { say "no sync since the last hold or selftest: run region-move.sh sync first (or release --force)"; exit 2; }
	pin_place
	local u; mapfile -t u < "$D/held-units"
	systemctl daemon-reload
	systemctl enable --now "${u[@]}"
	mv "$D/held-units" "$D/released-units"; date -u +%FT%TZ > "$D/released-at"
	say "released: ${u[*]}"
}

status(){
	echo "held units: $(tr '\n' ' ' < "$D/held-units" 2>/dev/null || echo none)"
	echo "held at: $(cat "$D/held-at" 2>/dev/null || echo -), synced at: $(cat "$D/synced-at" 2>/dev/null || echo -), released at: $(cat "$D/released-at" 2>/dev/null || echo -)"
	echo "enabled now: $(enabled_units | tr '\n' ' ')"
	echo "titan-tf2: $(systemctl is-active titan-tf2 || true), commit $(cat /srv/titan/build/COMMIT 2>/dev/null || echo -), place $(sed -n 's/^TITAN_PLACE=//p' "$ENV")"
}

case ${1:-} in
	hold) hold ;;
	selftest) selftest ;;
	release) release "${2:-}" ;;
	status) status ;;
	*) echo "usage: region-hold.sh hold|selftest|release [--force]|status"; exit 2 ;;
esac
