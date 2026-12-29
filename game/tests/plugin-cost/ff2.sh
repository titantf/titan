#!/bin/bash
# ff2-scenes of game/tests/plugin-cost.sh: what a full Freak Fortress 2 server costs, on vsh_2fortdesk_v8 with 32 bots.
# scenes.sh sources this file; the functions and names it uses are defined there and in plugin-cost.sh, and ff2.sp plays
# the rounds. setup.sh installs FF2 and the bosses, and the map's own config (vsh_.cfg) loads them, as on the live server.
#
# Only this differs from the live server:
# - goomba, goomba_tf, tauntcrits, tf2_teamname and afkff2bossslayer are only on the server's own disk: they are missing.
#   So is vshbots_logic, for which an empty plugin stands, as vshbots_move runs only next to it.
# - All bosses are loaded, not five of them.
# - Nobody dies in a round, but for those who are dead from its start. Live has fewer players alive from minute to minute.
# - Only bots play. sv_stressbots gives them snapshots like players, so the SetTransmit hooks run for them; the engine
#   sends them no text for the screen, so that part is not in the numbers.
# - Rages come every 8 seconds, more often than in play.
# This is the time of the server. What a player's own machine takes to draw it is not measured; the particles, projectiles
# and what count_net counts only say how much there is to draw.
#
# ff2-rages-none    Seeman and Seeldier without a rage, 8 of RED are dead: 2 alive on BLU
# ff2-rages         the same, with rages: stuns, explosions, and the dead come back as clones on BLU, about 10 alive there.
#                   vshbots_move works for each living BLU player, 10 times a second
# ff2-effects-none  The Blitzkrieg does not attack: 1 alive on BLU, as in the scenes below
# ff2-effects       he fires his launcher all the time, with rages and what he does when he loses a life
# ff2-round         a round with Saxton Hale as the bots play it
# ff2-round-starts  one round start after the other: the frames that players notice as a freeze (#5209)
# ff2-round-none    the same teams on the same map with the seven plugins of FF2 unloaded. Last, as they do not come back

FF2_PLUGINS=(titan-ff2-abilities ff2r_menu_abilities ff2r_danmaku_abilities ff2r_gray_abilities ff2r_epic_abilities ff2r_default_abilities freak_fortress_2)

ff2_server() { MAP=vsh_2fortdesk_v8 SLOTS=32; }

ff2_sources() { # the test plugin, and the empty one
	printf '#include <sourcemod>\npublic void OnPluginStart() {}\n' >$WORK/vshbots_logic.sp
	(cd $WORK && $SPCOMP "$HERE/ff2.sp" -i"${SPCOMP%/*}/include" -o$WORK/plugin-cost-ff2.smx) || die "the test plugin ff2 does not compile"
	(cd $WORK && $SPCOMP $WORK/vshbots_logic.sp -i"${SPCOMP%/*}/include" -o$WORK/vshbots_logic.smx) || die "the empty vshbots_logic does not compile"
}

ff2_files() { # after setup.sh
	local plugin folder=$SM/plugins/disabled/freakfortress bosses=$SM/data/freak_fortress_2/characters.cfg
	for plugin in "${FF2_PLUGINS[@]}" vshbots_move; do [[ -s $folder/$plugin.smx ]] || die "$plugin is not on the server"; done
	grep -qaF "maps/$MAP.nav" "$TF/maps/$MAP.bsp" || [[ -s $TF/maps/$MAP.nav ]] || die "$MAP has no navigation mesh: the bots would stand still"
	cp $WORK/vshbots_logic.smx "$folder/"
	cp $WORK/plugin-cost-ff2.smx $SM/plugins/disabled/ # loaded when FF2 runs, for its natives
	[[ -s $bosses ]] || die "FF2 has no list of bosses"
	sed -i '/"limit"/d' "$bosses"
	echo 'sm_cvar sv_stressbots 1' >>$TF/cfg/plugin-cost.cfg # the game looks at it when a bot joins
}

ff2_round() { # scene, the command that begins its round
	mark; send "$2"
	wait_new 320 'PCF ready' || { alive || return 1; echo "$1: its round does not start"; return 0; }
	scene "$1" 20 pcf_count
}

ff2_scenes() {
	local plugin
	send 'sm plugins load disabled/plugin-cost-ff2'; sleep 3
	ff2_round ff2-rages-none 'pcf_boss "Seeman" 8 0 0 0' || return 1
	ff2_round ff2-rages 'pcf_boss "Seeman" 8 2 0 0' || return 1
	ff2_round ff2-effects-none 'pcf_boss "The Blitzkrieg" 0 0 -1 0' || return 1
	ff2_round ff2-effects 'pcf_boss "The Blitzkrieg" 0 2 1 4' || return 1
	ff2_round ff2-round 'pcf_boss "Saxton Hale" 0 1 0 0' || return 1
	send 'pcf_rounds 1'
	scene ff2-round-starts 5 '' || return 1
	send 'pcf_rounds 0'
	for plugin in "${FF2_PLUGINS[@]}"; do send "sm plugins unload disabled/freakfortress/$plugin"; sleep 1; done
	# FF2 sets these back when it goes
	send 'sm_cvar tf_arena_use_queue 0'; send 'sm_cvar mp_teams_unbalance_limit 0'; send 'sm_cvar mp_autoteambalance 0'; send 'sm_cvar tf_arena_first_blood 0'
	ff2_round ff2-round-none pcf_none
}
