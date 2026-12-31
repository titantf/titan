// [TF2] Driveable Vehicles 1.0 by Battlefield Duck, changed for titantf/titan#593:
// - a removed vehicle read the user ids of its passengers as client indexes ("Client 26 is not in game", "Array index
//   out-of-bounds"), so the real passengers kept their seat: the ids are turned into clients first;
// - a player who leaves the server gives the seat free;
// - a death no longer turns players who were in no vehicle;
// - no spawn from the server console or with a number under 1, and none when the server has no room for the prop;
// - players are only checked against vehicles while the map has one (#2204: a trace per player and frame on every map);
// - a spawn or a team change ends the seat, the engine stops with its driver, `!vehmenu` moves the seat in both modes, and
//   nobody stays stuck in the vehicle when a wall or a roof is in the way;
// - without the debug mode, the touch hooks that only served it, and More Colors.
#pragma semicolon 1

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <titan/common/tag>

#pragma newdecls required

#define PLUGIN_VERSION "1.1"

public Plugin myinfo =
{
	name = "[TF2] Driveable Vehicles",
	author = "Battlefield Duck",
	description = "Let Vehicles work on Team Fortress 2",
	version = PLUGIN_VERSION,
	url = "http://steamcommunity.com/id/battlefieldduck/"
};

#define MAX_HOOK_ENTITIES 2048
#define ENTER_VEHICLE_CD 0.5
#define SEATS 4

char g_strVehicleModel[][] =
{
	"models/props_vehicles/car002a.mdl",
	"models/props_vehicles/car002b.mdl",
	"models/props_vehicles/car003a.mdl",
	"models/props_vehicles/car003b.mdl",
	"models/props_vehicles/car004a.mdl",
	"models/props_vehicles/car004b.mdl",
	"models/props_vehicles/car005a.mdl",
	"models/props_vehicles/car005b.mdl",
};

char g_strVehicleSound[][] =
{
	"vehicles/v8/first.wav",                    // moving
	"ambient_mp3/mvm_warehouse/car_horn_01.mp3", // horn
	"vehicles/v8/skid_highfriction.wav",        // brake
};

ConVar g_hSeatMode;

/** The map has a vehicle: looked up every second, and set at once by a spawn. */
bool g_bAnyVehicle;

/** Per vehicle (entity index): the user id in seat 1-4, 0 when the seat is free. Seat 1 drives. [0] is not used. */
int g_iVehicleData[MAX_HOOK_ENTITIES][SEATS + 1];

/** Per player: [0] seat number (0 = in no vehicle), [1] vehicle reference, [2] info_target reference (seat mode 1). */
int g_iPlayerInVehicle[MAXPLAYERS + 1][3];

/**
 * Per player: [0] vehicle speed, [1] enter/leave cooldown, [2][3][4] when the engine, horn and brake may sound again,
 * [5] not used, [6] seat height. [2] and [4] are 0 while the engine and the brake are silent.
 */
float g_fPlayerData[MAXPLAYERS + 1][7];

public void OnPluginStart()
{
	CreateConVar("sm_tf2vehicle_version", PLUGIN_VERSION, "", FCVAR_SPONLY | FCVAR_NOTIFY);

	g_hSeatMode = CreateConVar("sm_tf2vehicle_seatmode", "0", "0 = Teleport the player to seat pos, 1 = Set parent to the player on seat (Not stable)", FCVAR_SPONLY | FCVAR_NOTIFY);

	RegAdminCmd("sm_veh", Command_SpawnVehicle, ADMFLAG_GENERIC, "Spawn Vehicle in TF2!");
	RegAdminCmd("sm_vehicle", Command_SpawnVehicle, ADMFLAG_GENERIC, "Spawn Vehicle in TF2!");

	RegAdminCmd("sm_vehmenu", Command_VehicleMenu, 0, "Vehicle Menu!");

	RegAdminCmd("sm_delveh", Command_RemoveVehicle, ADMFLAG_GENERIC, "Remove Aiming Vehicle");
	RegAdminCmd("sm_delvehall", Command_RemoveVehicleAll, ADMFLAG_GENERIC, "Remove All Vehicle");

	HookEvent("player_death", Event_LeaveSeat, EventHookMode_Post);
	// No death: a move to spectator (AFK, `!move`), and a respawn while alive. The seat pulled them back from the spawn.
	HookEvent("player_team", Event_LeaveSeat, EventHookMode_Post);
	HookEvent("player_spawn", Event_LeaveSeat, EventHookMode_Post);
	CreateTimer(1.0, Timer_AnyVehicle, _, TIMER_REPEAT);
}

public Action Timer_AnyVehicle(Handle timer)
{
	g_bAnyVehicle = false;
	int index = -1;
	while (!g_bAnyVehicle && (index = FindEntityByClassname(index, "prop_physics*")) != -1)
	{
		g_bAnyVehicle = TF2_IsEntityVehicle(index);
	}
	return Plugin_Continue;
}

public Action Command_SpawnVehicle(int client, int args)
{
	if (!IsValidClient(client))
	{
		ReplyToCommand(client, "%sThis command can only be used in-game!", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}

	char strCmd[4];
	GetCmdArg(1, strCmd, sizeof(strCmd));
	int iVehicleType = StringToInt(strCmd) - 1;
	if (args != 1 || iVehicleType < 0 || iVehicleType >= sizeof(g_strVehicleModel))
	{
		ReplyToCommand(client, "%sUsage: sm_vehicle <1-%d>", TITAN_TAG_PLAIN, sizeof(g_strVehicleModel));
		return Plugin_Handled;
	}

	int iVehicle = TF2_SpawnVehicle(client, iVehicleType);
	if (iVehicle == -1)
	{
		ReplyToCommand(client, "%sNo room for a vehicle right now, try again later.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	for (int i = 0; i <= SEATS; i++)
	{
		g_iVehicleData[iVehicle][i] = 0;
	}
	LogAction(client, -1, "\"%L\" spawned vehicle %d", client, iVehicleType + 1);
	return Plugin_Handled;
}

public Action Command_RemoveVehicle(int client, int args)
{
	if (IsValidClient(client))
	{
		int iEntity = GetClientAimEntity(client);
		if (TF2_IsEntityVehicle(iEntity))
		{
			AcceptEntityInput(iEntity, "Kill");
			LogAction(client, -1, "\"%L\" removed a vehicle", client);
			ReplyToCommand(client, "%sRemoved Vehicle %i", TITAN_TAG_PLAIN, iEntity);
		}
		else
		{
			ReplyToCommand(client, "%sNot a Valid Vehicle", TITAN_TAG_PLAIN);
		}
	}
	else
	{
		ReplyToCommand(client, "%sThis command can only be used in-game!", TITAN_TAG_PLAIN);
	}
	return Plugin_Handled;
}

public Action Command_RemoveVehicleAll(int client, int args)
{
	int iCount;
	int index = -1;
	while ((index = FindEntityByClassname(index, "prop_physics")) != -1)
	{
		if (TF2_IsEntityVehicle(index))
		{
			AcceptEntityInput(index, "Kill");
			iCount++;
		}
	}
	if (iCount > 0)
	{
		LogAction(client, -1, "\"%L\" removed all vehicles (%d)", client, iCount);
	}
	ReplyToCommand(client, "%sRemoved %i Vehicles successfully!", TITAN_TAG_PLAIN, iCount);
	return Plugin_Handled;
}

public Action Command_VehicleMenu(int client, int args)
{
	if (IsValidClient(client))
	{
		ShowVehicleMenu(client);
	}
	else
	{
		ReplyToCommand(client, "%sThis command can only be used in-game!", TITAN_TAG_PLAIN);
	}
	return Plugin_Handled;
}

void ShowVehicleMenu(int client)
{
	Menu menu = new Menu(Handler_VehicleMenu);
	menu.SetTitle("TF2 Vehicle - Seat Config v%s\n \nSeat position: %f", PLUGIN_VERSION, g_fPlayerData[client][6]);
	menu.AddItem("0", " Higher");
	menu.AddItem("1", " Lower");
	menu.ExitBackButton = false;
	menu.ExitButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Handler_VehicleMenu(Menu menu, MenuAction action, int client, int selection)
{
	if (action == MenuAction_Select)
	{
		g_fPlayerData[client][6] += selection == 0 ? 0.5 : -0.5;
		if (g_fPlayerData[client][6] > 25.0)
		{
			g_fPlayerData[client][6] = 25.0;
		}
		else if (g_fPlayerData[client][6] < -5.0)
		{
			g_fPlayerData[client][6] = -5.0;
		}

		// Seat mode 0 puts the player on the seat with every command, so the new height is used by itself.
		int iSeatNum = g_iPlayerInVehicle[client][0];
		if (iSeatNum > 0 && g_hSeatMode.IntValue == 1)
		{
			int iVehicle = EntRefToEntIndex(g_iPlayerInVehicle[client][1]);
			if (iVehicle != INVALID_ENT_REFERENCE)
			{
				TF2_SetClientLeaveSeat(client);
				TF2_SetClientEnterSeat(client, iVehicle, iSeatNum);
			}
		}
		ShowVehicleMenu(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

public void Event_LeaveSeat(Event event, const char[] name, bool dontBroadcast)
{
	TF2_SetClientLeaveSeat(GetClientOfUserId(event.GetInt("userid")));
}

public void OnMapStart()
{
	for (int i = 0; i < sizeof(g_strVehicleModel); i++)
	{
		PrecacheModel(g_strVehicleModel[i]);
	}
	for (int i = 0; i < sizeof(g_strVehicleSound); i++)
	{
		PrecacheSound(g_strVehicleSound[i]);
	}
}

public void OnClientPutInServer(int client)
{
	ClearSeat(client);
	for (int i = 0; i < sizeof(g_fPlayerData[]); i++)
	{
		g_fPlayerData[client][i] = 0.0;
	}
}

public void OnClientDisconnect(int client)
{
	TF2_SetClientLeaveSeat(client);
}

public void OnEntityDestroyed(int entity)
{
	if (entity <= MaxClients || entity >= MAX_HOOK_ENTITIES)
	{
		return;
	}
	for (int i = 1; i <= SEATS; i++)
	{
		int iUserId = g_iVehicleData[entity][i];
		if (iUserId != 0)
		{
			g_iVehicleData[entity][i] = 0;
			TF2_SetClientLeaveSeat(GetClientOfUserId(iUserId));
		}
	}
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon, int &subtype, int &cmdnum, int &tickcount, int &seed, int mouse[2])
{
	if (!IsValidClient(client) || !IsPlayerAlive(client))
	{
		return Plugin_Continue;
	}
	if (g_iPlayerInVehicle[client][0] == 0)
	{
		if (g_bAnyVehicle)
		{
			LookForSeat(client, buttons);
		}
		return Plugin_Continue;
	}

	int iSeatNum = g_iPlayerInVehicle[client][0];
	int iVehicle = EntRefToEntIndex(g_iPlayerInVehicle[client][1]);
	if (iVehicle == INVALID_ENT_REFERENCE)
	{
		TF2_SetClientLeaveSeat(client);
		return Plugin_Continue;
	}

	if (iSeatNum == 1 && GetClientOfUserId(g_iVehicleData[iVehicle][1]) == client)
	{
		DriveVehicle(client, iVehicle, buttons);
	}

	if (buttons & IN_ATTACK3 && g_fPlayerData[client][1] <= GetGameTime())
	{
		TF2_SetClientLeaveSeat(client);
		g_fPlayerData[client][1] = GetGameTime() + ENTER_VEHICLE_CD;
	}

	if (g_hSeatMode.IntValue == 0)
	{
		float fSeat[3];
		TF2_GetVehicleSeatPosition(iVehicle, iSeatNum, fSeat);
		fSeat[2] += g_fPlayerData[client][6];
		TeleportEntity(client, fSeat, NULL_VECTOR, NULL_VECTOR);
	}
	return Plugin_Continue;
}

#include "TF2_DrivableVehicles/drive.sp"
#include "TF2_DrivableVehicles/seats.sp"
