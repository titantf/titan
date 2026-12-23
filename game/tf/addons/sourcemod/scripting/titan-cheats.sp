// titan-cheats: cheat code effects (docs/game/ARCHITECTURE.md §10.1
// "titan-cheats", §13 "store"). Finishes the legacy cheat codes that were
// never built (table `cheatcode`, the never-dispatched
// titan/item/type/misc/cheatcode.sp) and folds in titan/misc/pitch.sp, the
// ragdoll part of titan/misc/gold.sp and the `!pyrovision` command.
//
// The server decides everything (`store.use` kind `cheatCode`: consumes the
// unit, extends personal codes, refuses a second shared code, the 600 s pause
// and disabled servers). This plugin is the only place that applies or
// removes an effect: it reads the `store.use` result, the player section
// `cheats` and the server section `cheats`, applies personal effects again on
// spawn and after a reload, removes them at expiry, on disconnect and on
// plugin end, and gives back every convar it changed.
//
// Modules (titan-cheats/*.sp): globals, personal, shared, state, command.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/cheats>
#include <titan/common/entity>
#include <titan/common/color>
#include <titan/common/ragdoll>
#include <titan/common/time>
#include <titan/common/chat>
#include <titan/events/store>
#undef REQUIRE_PLUGIN
#include <tf2attributes>
#define REQUIRE_PLUGIN

#include "titan-cheats/globals.sp"
#include "titan-cheats/personal.sp"
#include "titan-cheats/shared.sp"
#include "titan-cheats/state.sp"
#include "titan-cheats/command.sp"

public Plugin myinfo =
{
	name = "Titan Cheats",
	author = "Titan",
	description = "Cheat code effects: personal (pitch, golden ragdolls, Pyrovision, disco) and shared (gravity, big heads, tiny players, birthday)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	RegPluginLibrary(TITAN_CHEATS_LIBRARY);
	CreateNative("TitanCheats_GoldenBodies", Native_GoldenBodies);
	return APLRes_Success;
}

/** titan-cosmetics asks: a Midas Touch kill keeps its gold instead of the killer's Death Ragdoll (#1485). */
public int Native_GoldenBodies(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return Cheats_IsHuman(client) && Cheats_PersonalActive(client, Cheat_Midas);
}

public void OnPluginStart()
{
	Globals_Init();
	Personal_Init();
	Command_Init();
	HookEvent("player_spawn", Event_CheatSpawn);

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bAttrib = LibraryExists("tf2attributes");
	for (int client = 1; client <= MaxClients; client++)
	{
		Cheats_ResetClient(client);
		Personal_ResetClient(client);
		Shared_ResetClient(client);
		if (g_bApi && Cheats_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			State_LoadPersonal(client);
		}
	}
	if (g_bApi)
	{
		Shared_LoadSection();
	}
	// the timer starts in OnMapStart (also called after a late load); one here too ran beside it
}

public void OnPluginEnd()
{
	State_RemoveAllPersonal();
	Shared_Unapply();
	Shared_ForceFullSize();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = false;
	}
}

public void OnMapStart()
{
	g_hTick = null; // the old one died with the map (TIMER_FLAG_NO_MAPCHANGE)
	State_StartTimer();
}

public void OnMapEnd()
{
	// convars back before the next map; the shared code is applied again after its configs ran
	Shared_Unapply();
	g_hTick = null;
}

public void OnConfigsExecuted()
{
	if (g_iShared == CHEAT_NONE)
	{
		return;
	}
	if (g_iSharedUntil <= Cheats_Now())
	{
		g_iShared = CHEAT_NONE;
		g_iSharedUntil = 0;
		g_sSharedBy[0] = '\0';
	}
	else if (!g_bSharedApplied)
	{
		Shared_Apply();
	}
}

public void OnGameFrame()
{
	Shared_OnGameFrame();
}

public void OnClientDisconnect(int client)
{
	Cheats_ResetClient(client);
	Personal_ResetClient(client);
	Shared_ResetClient(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	State_LoadPersonal(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "cheats"))
	{
		State_LoadPersonal(client);
	}
}

public void TitanAPI_OnBootstrap()
{
	Shared_LoadSection();
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_STORE_USE))
	{
		State_OnUseResult(steamId64, status, result);
	}
}

public void Event_CheatSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		// next frame, after titan-cosmetics applied the player's own Pyrovision and colour
		RequestFrame(Frame_CheatSpawn, GetClientUserId(client));
	}
}

public void Frame_CheatSpawn(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (!IsFakeClient(client))
	{
		Personal_OnSpawn(client);
	}
	Shared_OnSpawn(client);
}
