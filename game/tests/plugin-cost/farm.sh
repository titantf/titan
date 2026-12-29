#!/bin/bash
# idle-farm-scenes of game/tests/plugin-cost.sh: what the farm of the idle server costs (game/server/IDLE-SERVER.md):
# the strange display, the farm perks and the players who stand as targets, on achievement_engineer. scenes.sh sources this
# file; the functions and names it uses are defined there and in plugin-cost.sh.
#
# Only this differs from the live server, in the copy of the source that setup.sh builds and only in this case:
# - The farm takes no bots. In titan-api a bot is a player with a made-up SteamID, so that the seconds used are counted for
#   it, and in achievement_strange a bot counts as a player (spy-disguise/bots.inc). farm.inc says who has what and is AFK.
# - Steam gives the weapons of bots no strange counts: farm.inc gives them a count and three strange parts. So the time to
#   read those out of the game's memory is not in the numbers.
# - Nothing is sent to a bot, so neither is the time the engine takes to send the lines on the screen.
# - 28 bots fight. Live has at most 8 with the players, so what titan-server does per bot (idle-bots.sp) is more here.
#
# In all scenes everybody fires all the time, as farmers do.
# farm-none     28 players without perks or strange weapons
# farm-strange  everybody holds a strange weapon with three strange parts
# farm-perks    everybody has all six perks, each with its own time running
# farm-all      both, and four AFK players of each team stand on the target spots

FARM_PER_TEAM=4

farm_server() { # the settings in IDLE-SERVER.md
	MAP=achievement_engineer SLOTS=28
	SETTINGS='TITAN_MODE=
TITAN_GAMEMODES=0
TITAN_IDLE=1'
	HUB="unrestricted_fov killstreak sheens pets_tf2 EdictLimiter votemute voicepitch spec list_disconnections adminsmite tf2spafixer workshopbrowserstrip dynamic_motd trails-chroma stuck idlesystem default-dance smugdance supersprayhandler preventnsfwsprays tf_tauntem fc buildinghats"
}

farm_swap() { # file in game/, text, what stands there in this test
	local file=$R/src/game/$1
	grep -qF -- "$2" "$file" || die "$1 has no \"$2\" any more"
	python3 -c 'import sys; f, a, b = sys.argv[1:]; t = open(f, encoding="utf-8").read(); open(f, "w", encoding="utf-8").write(t.replace(a, b))' "$file" "$2" "$3"
}

farm_sources() { # before setup.sh compiles the plugins
	local scripting=tf/addons/sourcemod/scripting farm=server/plugins/achievement_strange plugin
	sed -i '/^TITAN_MODE=x1000$/d' /etc/titan/server.env
	for plugin in titan-mvm titan-mvm-challenges titan-revives titan-robotweapons titan-legends titan-bounty titan-missions; do
		sed -i "/^TITAN_PLUGINS=/ s/\([ \"]\)$plugin /\1/" /etc/titan/server.env # not on the idle server
	done
	cp "$ROOT/game/tests/spy-disguise/bots.inc" "$R/src/game/$scripting/include/test-bots.inc"
	farm_swap $scripting/titan-api.sp '!IsFakeClient(client) && IsClientAuthorized(client)' 'IsHumanClient(client) && IsClientAuthorized(client)'
	farm_swap $scripting/titan-api/util.sp '&& !IsFakeClient(client) && !IsClientSourceTV(client)' '&& !IsClientSourceTV(client)'
	farm_swap $scripting/titan-api/sessions.sp 'GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true)' 'Test_SteamId(client, steamid, sizeof(steamid))'
	cat >>"$R/src/game/$scripting/titan-api/util.sp" <<'SP'

/** Only in this test: a made-up SteamID for a bot. */
bool Test_SteamId(int client, char[] out, int maxlen)
{
	return FormatEx(out, maxlen, "765611980000000%02d", client) == 17;
}
SP
	# An AFK player is no bot that has to leave the spawn room: it stays on the target spot.
	farm_swap $scripting/titan-server/idle-bots.sp '|| !IsFakeClient(client) || !IsPlayerAlive(client))' '|| !IsFakeClient(client) || !IsPlayerAlive(client) || GetEntityMoveType(client) == MOVETYPE_NONE)'
	farm_swap $farm.sp '#include <sourcemod>' $'#include <sourcemod>\n#include <test-bots>'
	farm_swap $farm.sp '#include <titan/menu>' $'#include <titan/menu>\n#define TitanAfk_Is(%1) Test_IsAfk(%1)'
	farm_swap $farm.sp 'FarmTarget_Init();' 'FarmTarget_Init(); Test_FarmInit();'
	farm_swap $farm/strange_hud.sp 'TF2Attrib_GetSOCAttribs(weapon, ids, values)' 'Test_StrangeCounts(weapon, ids, values)'
	farm_swap $farm/farm_shop.sp '#define FARM_READ_RETRY 30.0' '#define FARM_READ_RETRY 300.0' # as live: api.py has no answer
	cat "$HERE/farm.inc" >>"$R/src/game/$farm.sp"
}

farm_scenes() {
	[[ -s $TF/maps/$MAP.nav ]] || echo "$MAP has no navigation mesh: the bots stay in their spawn rooms"
	send 'sm_cvar tf_bot_fire_weapon_at_all_times 1'
	send 'pcf_farm 0 0 0'; scene farm-none 20 pcf_count || return 1
	send 'pcf_farm 1 0 0'; scene farm-strange 20 pcf_count || return 1
	send 'pcf_farm 0 1 0'; scene farm-perks 20 pcf_count || return 1
	send "pcf_farm 1 1 $FARM_PER_TEAM"; scene farm-all 20 pcf_count || return 1
	send 'pcf_farm 0 0 0'; send 'sm_cvar tf_bot_fire_weapon_at_all_times 0'
}
