#!/bin/bash
# How titan-autoplay plays (titantf/titan#1417), for game/tests/plugin-cost.sh, which sources this file.
#
# x1000-autoplay-scenes  cp_orange_plaza_titan_v2e with the map config of the x1000 server. AFK players were tried here on
#   the live server: 45 of 52 times that a bot stayed in one place it was a Scout on this map, and about 60 bots fell to
#   their death. `sm_autoplay_trial` plays 24 bots, first by TF2 and then by titan-autoplay, <seconds> + 60 each, and the
#   second stretch is measured as a scene. In the report, and in trials.txt with every line:
#     falls                       deaths by falling, of the bots of TF2 (stock) and of ours (driven). Each has a line with its place
#     routes around a deep drop   and "down one" for those where the map has no other way
#     trial place                 how often bots came within 400 units of a place where AFK players fell, and died there
#     stayed in one place         15 s within 100 units, away from the goal. The run fails with one
#     trial taunts                bots start in a looping taunt, as a player who goes AFK in one, and ours must end it
# aot  the trial in Mann vs. Machine. The run fails when no bot gets to a money pack, or when one stands at a pack without
#   touching it. That TF2 pays an AFK player for the touch is not tested: it never pays bots.

autoplay_server() { # 22 bots, and the trial adds one on each side. AUTOPLAY_MAP: another map, for a trial patch
	MAP=${AUTOPLAY_MAP:-cp_orange_plaza_titan_v2e} SLOTS=32 BOTS=22
}

autoplay_places() { # x and y of the places where AFK players fell to their death on the live server (28 and 29 Dec 2026)
	case $MAP in
	cp_orange_plaza_titan_v2e) echo -8444 -1451 ;;
	cp_orange_transport_alpha3b) echo 7698 7142 8847 9246 8934 9991 9367 9428 ;;
	esac
}

autoplay_scenes() {
	local seconds=$((WINDOW < 540 ? WINDOW + 60 : 600))
	mark; send "sm_autoplay_trial 2 $seconds $(autoplay_places)"
	wait_new $((seconds + 60)) 'trial phase 4 begins' || { echo "titan-autoplay does not play"; return 1; }
	scene autoplay-orange-plaza 5 '' || return 1
	wait_new "$seconds" 'trial driven:' || true
	sleep 2
	autoplay_result
}

autoplay_result() { # the lines of the trial of this session, and what is wrong with it
	local driven what
	for what in 'trial (mesh|stock|driven|taunts|hunt|view|no way):|autoplay stays .* class=' 'trial (bot|fall|place) '; do
		grep -aE "$what" "$LOG" | tr -d '\r' | sed "s/^/$NAME /" >>"$OUT/trials.txt" || true
	done
	driven=$(grep -a "^$NAME .*trial driven:" "$OUT/trials.txt" | tail -n 1) || true
	if [[ ! $driven =~ money\ packs\ ([0-9]+),\ stood\ at\ one\ ([0-9]+),\ stayed\ in\ one\ place\ ([0-9]+) ]]; then
		echo "$NAME: the trial did not end"
	else
		((BASH_REMATCH[3] == 0)) || echo "$NAME: ${BASH_REMATCH[3]} times a bot stayed in one place, away from its goal"
		if [[ $CASE == aot ]]; then
			((BASH_REMATCH[1] > 0)) || echo "$NAME: no bot got to a money pack"
			((BASH_REMATCH[2] == 0)) || echo "$NAME: ${BASH_REMATCH[2]} times a bot stood at a money pack without touching it"
		fi
		[[ $(grep -a "^$NAME .*trial taunts:" "$OUT/trials.txt" | tail -n 1) =~ ([0-9]+)\ bots\ began\ one,\ ([0-9]+)\ ended ]] &&
			((BASH_REMATCH[1] > 0 && BASH_REMATCH[2] >= BASH_REMATCH[1])) || echo "$NAME: a bot did not end its taunt, or none taunted"
	fi | tee -a "$OUT/autoplay-wrong.txt"
}
