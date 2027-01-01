#!/bin/bash
# modes-scenes of game/tests/plugin-cost.sh: what it costs a Multi-Mod server to go from one mode to another, and which
# plugins of a mode still work when that mode is off. scenes.sh sources this file; the functions and names it uses are
# defined there and in plugin-cost.sh. modes.sp is the test plugin, modes.py adds its tables to the report.
#
# The server goes through MODES in turn with changelevel, as a won map vote does. The map's own config (map-cfg) unloads the
# plugins of all modes and loads those of the new one, as on the live server.
#
# none      cp_dustbowl, which has no mode of its own: once before any mode ran (-before), once after all of them (-after)
# switch    a minute from each change on: -none-to-none is cp_dustbowl to cp_dustbowl, to compare the others with
# x1000, ff2, slender, zombie   a minute of play in that mode, with 32 bots. ff2 is Freak Fortress x10: its maps load tf2x10 too
#
# Only this differs from the live server:
# - Plugins that are only on the server's own disk are missing. Each switch has fewer to load, and the names of those not
#   found are in the log. Of x1000: bumpercar, fc, friendlysimple, instantrespawn, spawnprotectionv3, tf2_halloween_potions.
#   Of FF2: goomba, goomba_tf, tauntcrits, tf2_teamname, vshbots_logic. Of Slender: sf2bots, sf-botslay.
# - Only bots play, and none is there in the minute of a switch: what players who come back cost is not in it.
# - The website is a stand-in without templates, so no server template loads or unloads a plugin after a switch.
# What a mode costs while it runs is the question of its own case; here it only shows that the mode is on. Settings that
# stay after a mode are the question of game/tests/mode-leftovers.

# mode, map, a plugin that must run then, what a round looks like in the lines of plugin-cost.sp
MODES=('x1000 ctf_2fort tf2x1000 alive=([6-9]|[1-3][0-9]) on=1'
	'ff2 vsh_2fortdesk_v8 freakfortress/freak_fortress_2 alive=([6-9]|[1-3][0-9])'
	'slender slender_mansion_b3b slender/sf2 on=1 boss=[1-9]'
	'zombie cp_badlands zombiemod alive=([6-9]|[1-3][0-9])')

modes_server() { MAP=cp_dustbowl SLOTS=32; } # a full server

modes_sources() {
	(cd $WORK && $SPCOMP "$HERE/modes.sp" -i"${SPCOMP%/*}/include" -o$WORK/plugin-cost-modes.smx) || die "the test plugin modes does not compile"
}

modes_maps() { # before setup.sh, which fetches the maps of the rotation
	local line mode map
	for line in "${MODES[@]}"; do read -r mode map _ <<<"$line"; echo "$map"; done >>/etc/titan/mapcycle.txt
}

modes_files() { # after setup.sh
	local line mode map plugin
	for line in "${MODES[@]}"; do
		read -r mode map plugin _ <<<"$line"
		[[ -s $TF/maps/$map.bsp ]] || die "$map is not on the server"
		[[ -s $SM/plugins/disabled/$plugin.smx ]] || die "$plugin is not on the server"
	done
	cp $WORK/plugin-cost-modes.smx $SM/plugins/
}

modes_list() { # name of the file: the plugins that are loaded now
	mkdir -p "$OUT/plugins"
	mark; send pcm_list
	wait_new 10 'PCM listed' || return 1
	tail -n +$((MARK + 1)) "$LOG" | tr -d '\r' | sed -n 's/^PCM plugin //p' | sort >"$OUT/plugins/$1.txt"
}

modes_change() { # name of the change, map: a minute from the change on
	local NAME=$NAME-$1 from
	from=$(wc -l <"$LOG")
	scene switch 0 "pcm_change; changelevel $2" || return 1
	tail -n +$((from + 1)) "$LOG" | grep "PC map up $2" >/dev/null || { echo "$2 did not start"; return 1; }
}

modes_play() { # what a round looks like: the bots go when the map changes, and its config has set their number again
	local i side
	send 'sm_cvar tf_bot_quota_mode normal'; send 'sm_cvar tf_bot_quota 0'
	send 'sm_cvar tf_bot_reevaluate_class_in_spawnroom 0'; send 'sm_cvar tf_bot_keep_class_after_death 1'
	for ((i = 0; i < SLOTS; i++)); do
		if ((i % 2)); then side=blue; else side=red; fi
		send "tf_bot_add 1 ${CLASSES[i / 2 % 9]} $side noquota"
	done
	[[ $1 == *boss* ]] || send 'sm_cvar mp_waitingforplayers_cancel 1' # Slender Fortress starts by itself
	mark; wait_new 240 "PC state .*$1" || { alive || return 1; echo "$NAME: no round like $1" | tee -a "$OUT/crashes.txt"; }
}

modes_none() { # before or after, seconds before it is measured
	local NAME=$NAME-$1
	modes_list "$NAME" && scene none "$2" 'pcm_say none'
}

modes_scenes() {
	local line mode map plugin ready on='alive=([6-9]|[1-3][0-9]) on=1'
	modes_none before 0 || return 1
	modes_change none-to-none $MAP || return 1
	modes_play "$on" || return 1
	for line in "${MODES[@]}"; do
		((SECONDS < LAST_SCENE - 300)) || { echo "no time for $line"; return 0; }
		read -r mode map plugin ready <<<"$line"
		modes_change "to-$mode" "$map" || return 1
		modes_play "$ready" || return 1
		modes_list "$NAME-$mode" || return 1
		grep -x "disabled/$plugin.smx 0" "$OUT/plugins/$NAME-$mode.txt" >/dev/null || echo "$NAME: $plugin does not run on $map" | tee -a "$OUT/crashes.txt"
		scene "$mode" 45 "pcm_say $mode" || return 1
	done
	((SECONDS < LAST_SCENE - 300)) || { echo "no time for the end"; return 0; }
	modes_change to-none $MAP || return 1
	modes_play "$on" || return 1
	modes_none after 45
}
