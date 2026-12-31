#!/bin/bash
# The scenes of game/tests/plugin-cost.sh (titantf/titan#3370): the busiest moments of a server, one after another on the same
# server, each measured for itself. plugin-cost.sh sources it; the functions and names it uses are defined there.
#
# mvm-scenes      a mission's last wave on mvm_copper_rc2a with 10 bots on RED, the same while they buy upgrades all the time, the New Year show,
#                 the last wave in which robots die and new ones come all the time
# ma-scenes       every wave of the Machine Attacks episode with the most waves, and the last one while the bots buy upgrades
# slender-scenes  one, two and three bosses on the map at once with 24 bots, the New Year show
# idle-farm-scenes  the farm of the idle server: without it, strange weapons, perks, everything with AFK targets (plugin-cost/farm.sh)
# ff2-scenes      Freak Fortress 2 with 32 bots: rages, the boss with the most effects, a normal round, each with one without it (plugin-cost/ff2.sh)
# x1000-scenes    the usual fight, a fight in which everybody fires all the time among sentry guns, that fight with the New Year show,
#                 the end and the start of rounds (titantf/titan#3370)
# x1000-cosmetics-scenes  what the items cost that players wear, one kind after another (plugin-cost/cosmetics.sh)
# x1000-people-scenes  the bots pass as players: their HUD, chat, say sounds and menus (people.sh)
# x1000-autoplay-scenes  titan-autoplay plays the bots on Orange Plaza (autoplay.sh)
# modes-scenes    a Multi-Mod server goes from mode to mode (plugin-cost/modes.sh)
# contracts-scenes     team contracts, their helper bots, driven cars and special robots (contracts.sh)
# and in each but ff2-scenes, modes-scenes and x1000-autoplay-scenes  TF2 works out its navigation data again (titantf/titan#3443); the start of the map: a change to the same map
#
# After each but the last, what goes out to players is counted for NET seconds (net.inc), as that would add to the times.
# Each session is a new server that goes through all of them. What the scenes need the plugin plugin-cost/scenes.sp does.

scene_wave() { # the wave runs, with everybody on RED: the round of a lost or won one starts again by itself
	mark; send "pcs_wave $1"
	wait_new 20 'PCS wave [0-9]+ of [0-9]+' || return 1
	WAVES=$(tail -n +$((MARK + 1)) "$LOG" | tr -d '\r' | sed -nE 's/^PCS wave [0-9]+ of ([0-9]+).*/\1/p' | tail -n 1)
	sleep 5; mark
	wait_new 150 'PC state red=10 .*on=1'
}

NET=15
count_net() { # scene, its command: the New Year show is over by now, so it starts again
	[[ $1 != map-start ]] || return 0 # the map has changed: that fight is over
	if [[ $1 == new-year-show ]]; then send 'sm_newyear stop'; sleep 1; send "$2"; sleep 14; fi
	send "pcs_net $NET"
	sleep $((NET + 2))
}

scene() { # name, seconds before it is measured, a command for the moment it starts
	local name=$1 warm=$2 at=$3 folder=$OUT/$1 from i sampler=
	((SECONDS < LAST_SCENE)) || { echo "no time for $name"; return 0; }
	mkdir -p "$folder"
	sleep "$warm"
	alive || return 1
	say "scene $name in $NAME"
	rm -f $TF/plugin-cost.prof $WORK/perf.data
	from=$(wc -l <"$LOG")
	send 'pc_say start'
	: >$TRACE/trace || true
	probe 1
	if ((LOADED)); then as_tf2 touch $TF/plugin-cost.prof.go; else send 'sm exts load titan_cost'; LOADED=1; fi
	if [[ -n $PERF ]]; then
		perf record -q -e cpu-clock -k CLOCK_MONOTONIC -F 999 -g -t "$PID" -o $WORK/perf.data >$WORK/perf.log 2>&1 9>&- &
		sampler=$!
	fi
	[[ -z $at ]] || { sleep 1; send "$at"; }
	python3 "$HERE/cost.py" measure "$PID" "$WINDOW" "$folder/$NAME.json" || { probe 0; [[ -z $sampler ]] || kill -INT $sampler || true; rm -f "$folder/$NAME.json"; return 1; }
	probe 0
	if [[ -n $sampler ]]; then kill -INT $sampler || true; wait $sampler || true; fi
	[[ -z $PROBES ]] || cat $TRACE/trace >"$folder/$NAME.trace"
	send 'pc_say end'
	for i in {1..60}; do [[ ! -s $TF/plugin-cost.prof ]] || break; sleep 1; done # a map change holds the frames up
	sleep 2
	count_net "$name" "$at"
	tail -n +$((from + 1)) "$LOG" >"$folder/$NAME.log"
	cp $TF/plugin-cost.prof "$folder/$NAME.prof" || { echo "$name: the plugins were not timed"; rm -f "$folder/$NAME.json"; return 1; }
	i=-; [[ ! -s $WORK/perf.data ]] || i=$WORK/perf.data
	[[ ! -s $folder/$NAME.trace ]] || timeout -k 10 200 python3 "$HERE/longframes.py" finish "$folder/$NAME.trace" "$i" "$folder/$NAME.long.json" || echo "$name: the long frames cannot be read"
	python3 "$HERE/cost.py" finish "$NAME" "$folder" || return 1
	echo "$name" >>"$OUT/scenes.txt"
	alive
}

scene_show() { # the ten seconds of the countdown, then the fireworks
	scene new-year-show 0 'sm_newyear preview' || return 1
	send 'sm_newyear stop'
}

scene_nav() {
	scene navigation 5 'pcs_nav 1' || return 1
	send 'pcs_nav 0'
}

. "$HERE/farm.sh"
. "$HERE/ff2.sh"
. "$HERE/modes.sh"

scenes() {
	local wave
	LOADED=0 WAVES=1
	send 'pcs_on 1'
	case $CASE in
	modes-scenes) modes_scenes; return ;;
	x1000-autoplay-scenes) autoplay_scenes; return ;;
	idle-farm-scenes) farm_scenes || return 1 ;;
	ff2-scenes) ff2_scenes; return ;; # without the two below: its last scene leaves no FF2
	mvm-scenes)
		send 'pcs_mission mvm_copper_rc2a_int_rule_of_robot_creation'; sleep 8
		scene_wave last && scene last-wave 25 '' || return 1
		send 'pcs_buy 1'; scene last-wave-purchases 5 'pcs_buy 1' || return 1
		send 'pcs_buy 0'; scene_wave last && scene_show || return 1
		scene_wave last && scene last-wave-kills 10 'pcs_kills 2 8' || return 1
		send 'pcs_kills 0' ;;
	ma-scenes)
		for ((wave = 1; wave <= WAVES; wave++)); do
			scene_wave $wave || { alive || return 1; echo "wave $wave does not start"; continue; }
			scene "$(printf 'wave-%02d' $wave)" 25 '' || return 1
		done
		send 'pcs_buy 1'; scene last-wave-purchases 5 'pcs_buy 1' || return 1
		send 'pcs_buy 0' ;;
	slender-scenes)
		for wave in 1 2 3; do send "pcs_bosses $wave"; scene "bosses-$wave" 25 '' || return 1; done
		scene_show || return 1
		send 'pcs_bosses 0' ;;
	x1000-scenes)
		scene usual 20 '' || return 1
		send 'pcs_battle 1'; scene battle 40 '' || return 1
		scene_show || return 1
		send 'pcs_battle 0'; scene rounds 20 'pcs_rounds 1' || return 1
		send 'pcs_rounds 0' ;;
	x1000-cosmetics-scenes)
		cosmetics_scenes || return 1 ;;
	x1000-people-scenes) people_scenes || return 1 ;;
	contracts-scenes) contracts_scenes || return 1 ;;
	esac
	scene_nav || return 1
	sleep 5
	mark; scene map-start 0 "changelevel $MAP" || return 1
	tail -n +$((MARK + 1)) "$LOG" | grep "PC map up $MAP" >/dev/null || { echo "the map did not start again"; return 1; }
}
