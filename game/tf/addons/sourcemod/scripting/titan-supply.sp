// titan-supply — world loot and supply events (docs/game/ARCHITECTURE.md §10.1
// "titan-supply", §13 "economy").
//
// Replaces the legacy titan/loot/** (floor gems, XP badges, XP vials,
// crumpkins, gold, fragments, item drops), titan/loot/supply/** (supply drops,
// chests, faucets, vaults), titan/law/oddity.sp (oddity collectibles) and the
// supply-drop / vault destruction rewards of OnEntityDestroyed in titan/event.sp.
//
// The plugin never grants anything itself (§1.7): every pickup is reported as
// `economy.loot {kind, source}` through titan-api and the server rolls and
// grants it (faucets use a server-side roll ticket). Oddity XP goes through
// TitanEconomy_AwardXP (titan-economy, optional) as base XP.
//
// Modules (titan-supply/*.sp): globals, util, loot (emit + results), floor
// (gems/badges/vials/crumpkins/gold + death drops), fragments (fragments and
// item drops), supplydrop, supplychest, faucet, vault, oddity, runes,
// looting ([RELOAD] looting, loot panel, M2+M3 camera), commands, panel
// (titan-hud side panel: April Fools bomb, supply faucets).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
// Not <titan/common/stocks>: its handle.inc menu stock fails -E when unused (foundation include).
#include <titan/common/entity>
#include <titan/common/tf2>
#include <titan/common/particle>
#include <titan/common/number>
#include <titan/common/chat>
#include <titan/events/economy>

#undef REQUIRE_PLUGIN
#include <titan/economy>
#include <titan/hud>
#include <titan/law>
#include <idlesystem>

#include "titan-supply/globals.sp"
#include "titan-supply/util.sp"
#include "titan-supply/loot.sp"
#include "titan-supply/floor.sp"
#include "titan-supply/fragments.sp"
#include "titan-supply/supplydrop.sp"
#include "titan-supply/supplychest.sp"
#include "titan-supply/faucet.sp"
#include "titan-supply/vault.sp"
#include "titan-supply/oddity.sp"
#include "titan-supply/runes.sp"
#include "titan-supply/looting.sp"
#include "titan-supply/commands.sp"
#include "titan-supply/panel.sp"

public Plugin myinfo =
{
	name = "Titan Supply",
	author = "Titan",
	description = "World loot and supply events (server-rolled rewards)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	RegPluginLibrary("titan-supply");
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	Util_Init();
	SupplyDrop_Init();
	Looting_Init();
	Commands_Register();

	HookEvent("player_death", Event_FloorDeath);
	HookEvent("teamplay_round_win", Event_SupplyRoundEnd);
	HookEvent("teamplay_round_start", Event_SupplyRoundStart, EventHookMode_PostNoCopy);

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bLaw = LibraryExists("titan-law");
	g_bEconomy = LibraryExists("titan-economy");
	g_bIdle = LibraryExists("idlesystem");
	g_bHud = LibraryExists("titan-hud");

	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "func_respawnroom")) != -1)
	{
		Supply_HookSpawnRoom(entity);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		Looting_Reset(client);
		if (g_bApi && IsClientInGame(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Supply_CacheSettings(client);
		}
	}
}

public void OnPluginEnd()
{
	Supply_RemoveAll();
}

public void OnLibraryAdded(const char[] name)
{
	Supply_SetLibrary(name, true);
}

public void OnLibraryRemoved(const char[] name)
{
	Supply_SetLibrary(name, false);
}

void Supply_SetLibrary(const char[] name, bool present)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = present;
	}
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = present;
	}
	else if (StrEqual(name, "titan-economy"))
	{
		g_bEconomy = present;
	}
	else if (StrEqual(name, "idlesystem"))
	{
		g_bIdle = present;
	}
	else if (StrEqual(name, "titan-hud"))
	{
		g_bHud = present;
	}
}

public void OnMapStart()
{
	Floor_Precache();
	Fragments_Precache();
	SupplyDrop_Precache();
	SupplyChest_Precache();
	Faucet_Precache();
	Vault_Precache();
	Oddity_Precache();
	Runes_Precache();

	SupplyDrop_Schedule();
	SupplyChest_Schedule();
	Faucet_Schedule();
	CreateTimer(1200.0, Timer_DropItems, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(GetRandomFloat(30.0, 40.0), Timer_SavePositions, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bInSpawn[client] = false;
	}
}

public void OnMapEnd()
{
	Supply_RemoveAll();
}

public void OnClientDisconnect(int client)
{
	Looting_Reset(client);
	Oddity_ClearPicked(client);
	g_bInSpawn[client] = false;
	g_bThirdPerson[client] = false;
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Supply_CacheSettings(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "settings"))
	{
		Supply_CacheSettings(client);
	}
}

void Supply_CacheSettings(int client)
{
	int value;
	g_bThirdPerson[client] = TitanAPI_GetSetting(client, "thirdPerson", value) && value != 0;
}

public void Event_SupplyRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	Oddity_LoadMapSpawns();
}

public void Event_SupplyRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	Event_FloorRoundEnd(event, name, dontBroadcast);
	for (int client = 1; client <= MaxClients; client++)
	{
		Oddity_ClearPicked(client);
	}
}

/** Legacy Timer_SavePositions_Supply / _Oddities: spawn points follow active players. */
public Action Timer_SavePositions(Handle timer)
{
	int client = Util_RandomActivePlayer(false);
	if (client > 0)
	{
		GetClientAbsOrigin(client, g_flPosSupplyDrop);
	}
	client = Util_RandomActivePlayer(false);
	if (client > 0)
	{
		GetClientAbsOrigin(client, g_flPosVault);
	}
	client = Util_RandomActivePlayer(false);
	if (client > 0)
	{
		GetClientAbsOrigin(client, g_flPosFaucet);
	}
	for (int i = 0; i < 3; i++)
	{
		client = Util_RandomActivePlayer(false);
		if (client > 0)
		{
			GetClientAbsOrigin(client, g_flPosSupplyChest[i]);
		}
		client = Util_RandomActivePlayer(false);
		if (client > 0)
		{
			GetClientAbsOrigin(client, g_flPosItemDrop[i]);
		}
	}
	for (int i = 0; i < sizeof(g_flPosOddity); i++)
	{
		client = Titan_GetRandomPlayer(-1, true, true);
		if (client > 0)
		{
			GetClientAbsOrigin(client, g_flPosOddity[i]);
		}
	}
	return Plugin_Continue;
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "func_respawnroom"))
	{
		Supply_HookSpawnRoom(entity);
	}
}

void Supply_HookSpawnRoom(int entity)
{
	SDKHook(entity, SDKHook_StartTouch, Hook_SupplySpawnEnter);
	SDKHook(entity, SDKHook_EndTouch, Hook_SupplySpawnLeave);
}

public Action Hook_SupplySpawnEnter(int room, int client)
{
	if (client > 0 && client <= MaxClients)
	{
		g_bInSpawn[client] = true;
	}
	return Plugin_Continue;
}

public Action Hook_SupplySpawnLeave(int room, int client)
{
	if (client > 0 && client <= MaxClients)
	{
		g_bInSpawn[client] = false;
	}
	return Plugin_Continue;
}

public void OnEntityDestroyed(int entity)
{
	if (!Titan_EntSlot(entity))
	{
		return;
	}
	if (g_iSupplyDropParent[entity] != INVALID_ENT_REFERENCE)
	{
		SupplyDrop_OnDestroyed(entity);
	}
	if (g_iVaultParent[entity] != INVALID_ENT_REFERENCE)
	{
		Vault_OnDestroyed(entity);
	}
	if (g_iSupplyFaucetParent[entity] != INVALID_ENT_REFERENCE)
	{
		Faucet_Destroy(entity);
	}
	g_iSupplyChestParent[entity] = INVALID_ENT_REFERENCE;
	g_iOutline[entity] = 0;
}

/** Legacy RemoveSupplies: kill every supply entity without rewards (map end / unload). */
void Supply_RemoveAll()
{
	for (int i = MaxClients + 1; i < TITAN_ENTITY_SLOTS; i++)
	{
		int parents[4];
		parents[0] = g_iSupplyDropParent[i];
		parents[1] = g_iVaultParent[i];
		parents[2] = g_iSupplyChestParent[i];
		parents[3] = g_iSupplyFaucetParent[i];
		g_iSupplyDropParent[i] = INVALID_ENT_REFERENCE;
		g_iVaultParent[i] = INVALID_ENT_REFERENCE;
		g_iSupplyChestParent[i] = INVALID_ENT_REFERENCE;
		g_iSupplyFaucetParent[i] = INVALID_ENT_REFERENCE;
		for (int p = 0; p < 4; p++)
		{
			int parent = parents[p] == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(parents[p]);
			if (parent > 0)
			{
				AcceptEntityInput(parent, "KillHierarchy");
			}
		}
	}
}
