// Sandbox: prop limits and leftovers (titantf/titan#3500, titantf/titan#3502), /g (titantf/titan#3796).
//
// TF2Sandbox-Core (server archive, not this repo) keeps the owner of every prop by entity number and a
// count per player. It never notices that an entity is gone, and it lets a server build 2,000 props of
// the engine's 2,048 entities. This plugin works through Core's own natives:
// - an entity that goes away loses its owner, so the next one with that number is nobody's;
// - every second each player's count becomes what that player really has;
// - everything a player owns goes with /delall and when they leave (TF2Sandbox-AIO leaves dispensers);
// - the server limit follows the free entities and leaves TITAN_ENTITY_RESERVE of them;
// - what the duplicator of /toolgun leaves behind with each shot goes (titantf/titan#3797).
//
// A value of sbox_maxprops set by hand does not last: this plugin sets it again each second.
//
// /physgun is the archive's TF2Sandbox-PhysicsGun, which knows whose prop it is. The older TF2_PhysicsGun
// moved and copied everybody's props without a limit (titantf/titan#3501): do not load it again.
//
// TF2Sandbox-AIO's /g and Equip > Physics Gun ask the plugin tf2items_giveweapon for a weapon that it does
// not have. This plugin takes its place and runs /physgun instead, so both must not load together.
//
// SourceMod runs a command in every plugin that has it. /fly, /god, /move, /r and /ss are Sandbox's and
// Titan's: here only Sandbox's plugin answers them, when it is the one that is meant.
//
// Runs only on Sandbox maps: map-cfg/sandbox/gm_.cfg loads it after TF2Sandbox-Core and before
// TF2Sandbox-AIO, which stops without it; unload_gamemodes.cfg unloads it between the two.
// Built by game/server/setup.sh with TITAN_GAMEMODES=1.

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <titan/version>
#include <titan/common/entity>

#pragma semicolon 1
#pragma newdecls required

#define CORE_SERVER_LIMIT 2000   // Core's own default
#define MAX_BRIGHTNESS    7      // of /ld, as in TF2Sandbox-AIO

#define SANDBOX_AIO  "disabled/sandbox/TF2Sandbox-AIO.smx"
#define SANDBOX_SAVE "disabled/sandbox/TF2Sandbox-SaveSystem.smx"

/** Command that a plugin of Titan has too, Sandbox's plugin, its function. */
static const char g_sharedCommands[][][] = {
	{ "sm_fly", SANDBOX_AIO, "Command_Fly" },
	{ "sm_god", SANDBOX_AIO, "Command_ChangeGodMode" },
	{ "sm_move", SANDBOX_AIO, "Command_Move" },
	{ "sm_r", SANDBOX_AIO, "Command_Rotate" },
	{ "sm_ss", SANDBOX_SAVE, "Command_MainMenu" }
};

native bool Build_RegisterEntityOwner(int entity, int client, bool doll = false);
native int Build_ReturnEntityOwner(int entity);
native void Build_SetLimit(int client, int amount, bool doll = false);
native void Build_PrintToChat(int client, const char[] format, any ...);

ConVar g_serverLimit;
ConVar g_playerLimit;
ConVar g_dollLimit;

public Plugin myinfo = {
	name = "Sandbox: limits",
	author = "titan.tf",
	description = "Keeps Sandbox's prop counts right, the server below its entity limit and a leaver's props off the map",
	version = TITAN_VERSION,
	url = "https://github.com/titantf/titan"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int err_max)
{
	// A second plugin with this native does not load at all: the limits matter more than /g.
	if (GetFeatureStatus(FeatureType_Native, "TF2Items_GiveWeapon") == FeatureStatus_Unknown)
	{
		RegPluginLibrary("tf2items_giveweapon");
		CreateNative("TF2Items_GiveWeapon", Native_GiveWeapon);
	}
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_serverLimit = FindConVar("sbox_maxprops");
	g_playerLimit = FindConVar("sbox_maxpropsperplayer");
	g_dollLimit = FindConVar("sbox_maxragdolls");
	if (g_serverLimit == null || g_playerLimit == null || g_dollLimit == null)
	{
		SetFailState("TF2Sandbox-Core has to load first");
	}
	// Core creates it with an upper bound of 0: any value would become 0 and close building.
	g_serverLimit.SetBounds(ConVarBound_Upper, false);

	AddCommandListener(Listen_DeleteAll, "sm_delall");
	AddCommandListener(Listen_Light, "sm_ld");
	AddCommandListener(Listen_Door, "sm_sdoor");
	for (int i = 0; i < sizeof(g_sharedCommands); i++)
	{
		AddCommandListener(Listen_Shared, g_sharedCommands[i][0]);
	}
	CreateTimer(1.0, Timer_Count, _, TIMER_REPEAT);
}

public void OnPluginEnd()
{
	if (g_serverLimit != null)
	{
		g_serverLimit.IntValue = CORE_SERVER_LIMIT;
	}
}

/** TF2Sandbox-AIO asks for one weapon only, the physics gun. */
public any Native_GiveWeapon(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (Titan_IsValidClient(client))
	{
		FakeClientCommand(client, "sm_physgun");
	}
	return 0;
}

public void OnEntityDestroyed(int entity)
{
	if (Titan_EntSlot(entity))
	{
		Build_RegisterEntityOwner(entity, -1);
	}
}

/**
 * TF2Sandbox-AIO's /delall, which it also runs for a player who leaves, takes the owner off everything
 * but removes only some classes: a dispenser stayed for good. So all of it goes here, just before.
 */
public Action Listen_DeleteAll(int client, const char[] command, int argc)
{
	if (Titan_IsValidClient(client))
	{
		RemoveOwned(client);
	}
	return Plugin_Continue;
}

/** What /delall did not get to, before somebody else joins on this number. */
public void OnClientDisconnect_Post(int client)
{
	RemoveOwned(client);
	ClearCount(client);
}

public Action Timer_Count(Handle timer)
{
	RemoveUnfinished();

	static int owners[TITAN_ENTITY_SLOTS];
	int built = 0;
	int end = Titan_EntityEnd();
	for (int entity = MaxClients + 1; entity < end; entity++)
	{
		owners[entity] = OwnerOf(entity);
		if (owners[entity] > 0)
		{
			built++;
		}
	}

	int room = GetMaxEntities() - Titan_GetEntityCount() - Titan_LockedEdicts() - TITAN_ENTITY_RESERVE;
	g_serverLimit.IntValue = built + (room > 0 ? room : 0);

	for (int client = 1; client <= MaxClients; client++)
	{
		ClearCount(client);
	}

	// Core counts again. It answers a prop above a limit with a chat line, so those are left out here.
	int props[MAXPLAYERS + 1];
	int dolls[MAXPLAYERS + 1];
	char classname[32];
	for (int entity = MaxClients + 1; entity < end; entity++)
	{
		int client = owners[entity];
		if (client == 0 || props[client] >= g_playerLimit.IntValue)
		{
			continue;
		}
		GetEntityClassname(entity, classname, sizeof(classname));
		bool doll = StrEqual(classname, "prop_ragdoll") && dolls[client] < g_dollLimit.IntValue;
		Build_RegisterEntityOwner(entity, client, doll);
		props[client]++;
		if (doll)
		{
			dolls[client]++;
		}
	}
	return Plugin_Continue;
}

/** /ld makes its two entities before it looks at the brightness, and leaves them when that is too high. */
public Action Listen_Light(int client, const char[] command, int argc)
{
	char brightness[16];
	GetCmdArg(1, brightness, sizeof(brightness));
	if (!Titan_IsValidClient(client) || StringToInt(brightness) <= MAX_BRIGHTNESS)
	{
		return Plugin_Continue;
	}
	Build_PrintToChat(client, "Max brightness is %d!", MAX_BRIGHTNESS);
	return Plugin_Stop;
}

/** /sdoor 1-7 makes the door before it asks for the limit, and leaves it when the limit is hit. */
public Action Listen_Door(int client, const char[] command, int argc)
{
	char type[4];
	GetCmdArg(1, type, sizeof(type));
	if (!Titan_IsValidClient(client) || type[0] < '1' || type[0] > '7' || type[1] != '\0')
	{
		return Plugin_Continue;
	}

	int mine = 0;
	int built = 0;
	int end = Titan_EntityEnd();
	for (int entity = MaxClients + 1; entity < end; entity++)
	{
		int owner = OwnerOf(entity);
		if (owner > 0)
		{
			built++;
		}
		if (owner == client)
		{
			mine++;
		}
	}
	// Core's own words
	if (built >= g_serverLimit.IntValue)
	{
		Build_PrintToChat(client, "Server props limit reach maximum.");
		return Plugin_Stop;
	}
	if (mine >= g_playerLimit.IntValue)
	{
		Build_PrintToChat(client, "You've hit the prop limit!");
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

/** Runs Sandbox's own command alone. Without its plugin or function everything stays as it is. */
public Action Listen_Shared(int client, const char[] command, int argc)
{
	if (!Titan_IsValidClient(client) || !IsForSandbox(client, command, argc))
	{
		return Plugin_Continue;
	}
	for (int i = 0; i < sizeof(g_sharedCommands); i++)
	{
		if (!StrEqual(command, g_sharedCommands[i][0], false))
		{
			continue;
		}
		Handle plugin = FindPluginByFile(g_sharedCommands[i][1]);
		if (plugin == null || GetPluginStatus(plugin) != Plugin_Running)
		{
			break;
		}
		Function run = GetFunctionByName(plugin, g_sharedCommands[i][2]);
		if (run == INVALID_FUNCTION)
		{
			break;
		}
		Call_StartFunction(plugin, run);
		Call_PushCell(client);
		Call_PushCell(argc);
		Call_Finish();
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

/** Not for Sandbox: staff's "/god <target> <0|1>" and "/move <target> <team>", "/r <message>", "/ss <text>". */
bool IsForSandbox(int client, const char[] command, int argc)
{
	if (StrEqual(command, "sm_ss", false))
	{
		return argc == 0;
	}
	if (StrEqual(command, "sm_r", false))
	{
		char arg[32];
		float degrees;
		for (int i = 1; i <= argc; i++)
		{
			GetCmdArg(i, arg, sizeof(arg));
			if (arg[0] == '\0' || StringToFloatEx(arg, degrees) != strlen(arg))
			{
				return false;
			}
		}
		return argc > 0;
	}
	return StrEqual(command, "sm_fly", false) || argc != 2
		|| !CheckCommandAccess(client, command, ADMFLAG_GENERIC, true);
}

/**
 * The duplicator of /toolgun makes a prop for every shot, also when it only copies, and then forgets it.
 * Every other plugin gives its prop a model in the same step, so one without a model is such a leftover.
 */
void RemoveUnfinished()
{
	char model[4];
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "prop_dynamic_override")) != -1)
	{
		GetEntPropString(entity, Prop_Data, "m_ModelName", model, sizeof(model));
		if (model[0] == '\0')
		{
			RemoveEntity(entity);
		}
	}
}

/** The player in game who owns `entity`, else 0. */
int OwnerOf(int entity)
{
	if (!IsValidEdict(entity))
	{
		return 0;
	}
	int owner = Build_ReturnEntityOwner(entity);
	return Titan_IsValidClient(owner) ? owner : 0;
}

/** The owner stays until OnEntityDestroyed: /delall counts these to say that it deleted something. */
void RemoveOwned(int client)
{
	int end = Titan_EntityEnd();
	for (int entity = MaxClients + 1; entity < end; entity++)
	{
		if (IsValidEdict(entity) && Build_ReturnEntityOwner(entity) == client)
		{
			RemoveEntity(entity);
		}
	}
}

/** Ragdolls first: Core takes them off the props and the server's count as well. */
void ClearCount(int client)
{
	Build_SetLimit(client, 0, true);
	Build_SetLimit(client, 0);
}
