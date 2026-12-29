#!/bin/bash
# The case x1000-people-scenes of game/tests/plugin-cost.sh. Our HUD, chat, say sounds and menus leave bots out, so no other
# case measures them. Here the plugins that make them are built from changed copies in which the bots, named "Person <nn>",
# are players with a made-up SteamID, and people-api.py has a profile for each. plugin-cost.sh sources this file; the
# functions and names it uses are defined there and in scenes.sh.
#
# people-usual      the usual fight: level HUD, aim text, side panel, titles over the heads
# people-look       everybody stands in the spawn room and looks at somebody of the team: the aim text of all at once
# people-chat       a chat line every second, with mentions, commands, team lines and rainbow names among them
# people-saysounds  somebody types the word of a sound every 1.6 seconds, as fast as titan-saysounds lets them
# people-menus      everybody opens another menu every 3 seconds
#
# Not measured: what SourceMod does to show a menu (it builds one for a bot, but does not send it), what the engine does to
# send a message to a player, and who may see a title over a head (the engine asks that for real players only).
# messages.txt of the result: how many messages a second go out in each scene. The players' chat lines are not in it,
# because titan-chat sends them past the hooks.

people_name() { # number of the bot, from 0: the end of its tf_bot_add
	[[ $CASE != x1000-people-scenes ]] || printf ' "Person %02d"' $(($1 + 1))
}

people_swap() { # file, text, what stands there in the test
	python3 -c 'import sys; f, a, b = sys.argv[1:]; t = open(f, encoding="utf-8").read(); a in t or sys.exit(1); open(f, "w", encoding="utf-8").write(t.replace(a, b))' "$1" "$2" "$3" ||
		die "$(basename "$1") has no \"$2\" any more"
}

people_sources() { # before the sources are copied for setup.sh, which builds them
	local scripting=$ROOT/game/tf/addons/sourcemod/scripting plugin
	say "the plugins in which bots are players"
	(cd $WORK && $SPCOMP "$HERE/people.sp" -i"${SPCOMP%/*}/include" -o$WORK/people.smx) || die "the test plugin people does not compile"
	cp "$HERE/people.inc" "$scripting/include/test-people.inc"
	for plugin in titan-hud titan-chat titan-saysounds titan-casino titan-contracts titan-quests titan-challenges; do
		people_swap "$scripting/$plugin.sp" $'\n#include <sourcemod>\n' $'\n#include <sourcemod>\n#include <test-people>\n'
	done
	people_swap "$scripting/titan-api.sp" '!IsFakeClient(client) && IsClientAuthorized(client)' 'IsHumanClient(client) && IsClientAuthorized(client)'
	people_swap "$scripting/titan-api/util.sp" '&& !IsFakeClient(client) && !IsClientSourceTV(client)' '&& (!IsFakeClient(client) || Test_IsPerson(client)) && !IsClientSourceTV(client)'
	people_swap "$scripting/titan-api/sessions.sp" 'GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true)' 'Test_SteamId(client, steamid, sizeof(steamid))'
	cat >>"$scripting/titan-api/util.sp" <<'SP'

bool Test_IsPerson(int client)
{
	char name[16];
	return GetClientName(client, name, sizeof(name)) && strncmp(name, "Person ", 7) == 0;
}

bool Test_SteamId(int client, char[] out, int maxlen)
{
	char name[16];
	return GetClientName(client, name, sizeof(name)) && strncmp(name, "Person ", 7) == 0
		&& FormatEx(out, maxlen, "765611980000000%02d", StringToInt(name[7])) == 17;
}
SP
	# titan-chat gives bots the name of their class at each spawn. Not here: the name of these people says who they are.
	people_swap "$scripting/titan-chat/bots.sp" 'HookEvent("player_spawn", Event_BotSpawn, EventHookMode_Post);' ''
	# A bot has no account, and without one titan-chat keeps no copy of its values: part of the work of each line.
	people_swap "$scripting/titan-chat/cache.sp" 'GetSteamAccountID(client, false)' 'GetClientUserId(client)'
	people_swap "$ROOT/game/server/plugins/titan-chattag.sp" '|| !IsClientInGame(client) || IsFakeClient(client)' '|| !IsClientInGame(client)'
}

people_count() { # scene: the messages that go out in ten seconds of it
	mark; send 'pcp_count 10'
	wait_new 20 'PCP counted' || return 1
	tail -n +$((MARK + 1)) "$LOG" | tr -d '\r' | sed -nE "s/^PCP /$1: /p" | tee -a "$OUT/messages.txt"
}

people_scenes() {
	local people
	people=$(grep -oE '^GET /players/[0-9]+/snapshot 200' $WORK/requests.log | sort -u | wc -l || true)
	((people >= SLOTS - 4)) || { echo "titan-api asked for the profile of only $people people"; return 1; }
	send 'sm_cvar titan_saysounds_unlimited 1' # else five sounds a round for each
	sleep 15
	people_count people-usual && scene people-usual 0 '' || return 1
	send 'pcp_look 1'; sleep 10
	people_count people-look && scene people-look 0 '' || return 1
	send 'pcp_look 0'; send 'pcp_chat 1'; sleep 20
	people_count people-chat && scene people-chat 0 '' || return 1
	send 'pcp_chat 0'; send 'pcp_sounds 1.6'; sleep 5
	people_count people-saysounds && scene people-saysounds 0 '' || return 1
	send 'pcp_sounds 0'; send 'pcp_menus 3'; sleep 5
	people_count people-menus && scene people-menus 0 '' || return 1
	send 'pcp_menus 0'
}
