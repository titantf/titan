#!/bin/bash
# x1000-cosmetics-scenes of game/tests/plugin-cost.sh: what the items cost that players wear. In every other case the bots
# wear nothing of ours, so pets, skins, titles and Unusual effects are not in those numbers. plugin-cost.sh sources this
# file; the functions and names it uses are defined there and in scenes.sh.
#
# Everything is as on the x1000 server but for this, in the copy of the source that setup.sh builds and only in this case:
# - Our plugins give a bot no items. In titan-api a bot is a player with a made-up SteamID, and in the plugins with the
#   items a bot counts as a player (spy-disguise/bots.inc, as in the tests of those items). So the items take the whole way
#   they take live: from the API, here worn.py, through titan-api into the plugins.
# - sv_stressbots 1 (cosmetics.sp): the game builds snapshots for bots too, so it asks the SetTransmit hooks for each.
# Both are so in all scenes: compare them with cosmetics-none, not with the scenes of x1000-scenes.
#
# cosmetics-none    nobody wears anything
# cosmetics-pets    everybody has a pet with a title, an Unusual effect and one to three hats
# cosmetics-skins   everybody has a skin: Golden, Silver, Ice or Fox Tail
# cosmetics-titles  an Unusual title over every head, letter by letter for half of them, trails, Backblings; hats and titles
#                   on eight dispensers
# cosmetics-all     all of that at once
# cosmetics-battle  and in a fight in which everybody fires all the time

WORN= # the file with the outfit, in this case only

swap() { # file in game/, text, what stands there in this test
	local file=$R/src/game/$1
	grep -qF -- "$2" "$file" || die "$1 has no \"$2\" any more"
	python3 -c 'import sys; f, a, b = sys.argv[1:]; t = open(f, encoding="utf-8").read(); open(f, "w", encoding="utf-8").write(t.replace(a, b))' "$file" "$2" "$3"
}

bots_wear() { # before setup.sh compiles the plugins
	local scripting=tf/addons/sourcemod/scripting plugin
	WORN=$WORK/worn
	echo none >$WORN
	cp "$ROOT/game/tests/spy-disguise/bots.inc" "$R/src/game/$scripting/include/test-bots.inc"
	for plugin in server/plugins/{pets_tf2,buildinghats} $scripting/titan-{cosmetics,effects,hud,seasonal}; do
		swap "$plugin.sp" '#include <sourcemod>' $'#include <sourcemod>\n#include <test-bots>'
	done
	swap $scripting/titan-hud/level.sp 'GetClientTime(' 'Test_Time(' # fails for a bot
	swap $scripting/titan-api.sp '!IsFakeClient(client) && IsClientAuthorized(client)' 'IsHumanClient(client) && IsClientAuthorized(client)'
	swap $scripting/titan-api/util.sp '&& !IsFakeClient(client) && !IsClientSourceTV(client)' '&& !IsClientSourceTV(client)'
	swap $scripting/titan-api/sessions.sp 'GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true)' 'Test_SteamId(client, steamid, sizeof(steamid))'
	cat >>"$R/src/game/$scripting/titan-api/util.sp" <<'SP'

/** Only in this test: the made-up SteamID of a bot (plugin-cost/worn.py). */
bool Test_SteamId(int client, char[] out, int maxlen)
{
	return FormatEx(out, maxlen, "765611980000000%02d", client) == 17;
}
SP
	(cd $WORK && $SPCOMP "$HERE/cosmetics.sp" -i"${SPCOMP%/*}/include" -o$WORK/cosmetics.smx) || die "the test plugin cosmetics does not compile"
}

wear() { # outfit: everybody has it on, and the game knows
	local from end=$((SECONDS + 60))
	from=$(wc -l <$WORK/requests.log)
	echo "$1" >$WORN.new && mv $WORN.new $WORN
	until (($(tail -n +$((from + 1)) $WORK/requests.log | grep "/snapshot 200 $1\$" | sort -u | wc -l) >= SLOTS - 4)); do
		alive || return 1
		((SECONDS < end)) || { echo "the game does not ask for the outfit $1"; return 1; }
		sleep 1
	done
	sleep 3
	send pcc_respawn # skins and trails go on with a spawn
}

cosmetics_scenes() {
	local outfit
	for outfit in none pets skins titles all; do
		wear $outfit || return 1
		scene cosmetics-$outfit 20 pcc_count || return 1
	done
	send 'pcs_battle 1'; scene cosmetics-battle 30 pcc_count || return 1
	send 'pcs_battle 0'
}
