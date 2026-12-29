#!/bin/bash
# contracts-scenes of game/tests/plugin-cost.sh: what the team contracts, the bots that help with them, the drivable cars and
# the special robots cost while they are really on the map, on koth_viaduct with 24 bots. In no other case is one of them
# there: a contract needs two players to start by itself, and nobody spawns a car. scenes.sh sources this file; the
# functions and names it uses are defined there, in farm.sh and in plugin-cost.sh.
#
# contracts-none           the usual fight: what all of it costs while nothing of it is there
# contracts-escort-cart    RED and BLU each walk a Civilian for 30 seconds, then push the cart for 30, in turn, so that the
#                          starts with their path searches are measured too. Half of the bots help
# contracts-defend         each team holds its own spot, half of the bots help
# contracts-defend-nobots  the same without helpers: the difference is what steering them costs. Not with the escort or the
#                          cart, which do not move without helpers
# contracts-vehicles       4 cars with 3 people each, two driven in circles and two standing with the driver in, 12 on foot
# contracts-hunters        6 special robots that hunt the players
#
# Only this differs from the live server, in the copy of the source that setup.sh builds and only in this case:
# - The first four bots are named "Person <nn>" and count as players in titan-missions (TITAN_BOTTEST, contract-bots.sh),
#   as contracts need some. That adds one look at a name to each question whether a client is a player. titan-chat does
#   not rename bots, which would undo it.
# - contracts-missions.inc and contracts-vehicles.inc add commands with names of Test_ and Command_Test, sent once a second.
# - Civilians are healed each second; people in cars and the robots lose no health.
# - The Civilian has the model of TF2's Engineer, no contract starts by itself, and the clocks are long.
# - Nothing is sent to a bot, so the time the engine takes to send HUD lines, markers and sounds is not in the numbers.

contracts_server() { # room for two Civilians or six robots beside the bots
	MAP=koth_viaduct SLOTS=32 BOTS=24
}

contracts_name() { # number of the bot, from 0: the end of its tf_bot_add
	[[ $CASE != contracts-scenes ]] || (($1 >= 4)) || printf ' "Person %02d"' $(($1 + 1))
}

contracts_sources() { # before setup.sh compiles the plugins
	local scripting=tf/addons/sourcemod/scripting car=server/plugins/TF2_DrivableVehicles
	(cd $WORK && $SPCOMP "$HERE/contracts.sp" -i"${SPCOMP%/*}/include" -i"$ROOT/game/tf/addons/sourcemod/scripting/include" -o$WORK/contracts.smx) ||
		die "the test plugin contracts does not compile"
	farm_swap $scripting/titan-chat/bots.sp 'HookEvent("player_spawn", Event_BotSpawn, EventHookMode_Post);' ''
	farm_swap $scripting/titan-missions.sp '#include <sourcemod>' $'#define TITAN_BOTTEST\n#include <sourcemod>'
	farm_swap $scripting/titan-missions/sidequest-bots.sp $'\n\tBotWalk_Init();' $'\n\tBotWalk_Init();\n\tTest_ContractsInit();'
	cat "$HERE/contracts-missions.inc" >>"$R/src/game/$scripting/titan-missions/sidequest-bots.sp"
	farm_swap $car.sp 'DriveVehicle(client, iVehicle, buttons);' 'DriveVehicle(client, iVehicle, Test_Drive(client, iVehicle));'
	farm_swap $car.sp 'CreateTimer(1.0, Timer_AnyVehicle, _, TIMER_REPEAT);' 'CreateTimer(1.0, Timer_AnyVehicle, _, TIMER_REPEAT); Test_VehiclesInit();'
	cat "$HERE/contracts-vehicles.inc" >>"$R/src/game/$car.sp"
}

contracts_install() { # after setup.sh
	local plugin
	for plugin in titan-missions titan-legends tf2attributes TF2_DrivableVehicles; do
		[[ -n $(find $SM/plugins -name $plugin.smx -print -quit) ]] || die "$plugin is not on the server"
	done
	cp $WORK/contracts.smx $SM/plugins/
	mkdir -p $TF/cfg/sourcemod
	printf 'titan_sidequests_random 0\ntitan_sidequests_escort_seconds 600\ntitan_sidequests_cart_seconds 600\ntitan_sidequests_defend_seconds 600\ntitan_sidequests_civilian_model "models/player/engineer.mdl"\n' >$TF/cfg/sourcemod/titan-missions.cfg
}

contracts_scenes() {
	scene contracts-none 10 pct_watch || return 1
	send 'pct_contract 30 escort cart'; scene contracts-escort-cart 20 pct_watch || return 1
	send 'pct_contract 0 defend'; scene contracts-defend 20 pct_watch || return 1
	send 'titan_sidequests_bots 0'; scene contracts-defend-nobots 20 pct_watch || return 1
	send 'pct_contract 0'; send 'titan_sidequests_bots 50'
	send 'pct_cars 4 3'; scene contracts-vehicles 30 pct_watch || return 1
	send 'pct_cars 0 0'; send 'pct_guests 6'; scene contracts-hunters 30 pct_watch || return 1
	send 'pct_guests 0'
}
