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
// item drops), outline (the coloured glow of loot), shotbox (the solid part of
// a prop, in the shape of its model), magnet (moves floor loot to a player for
// the Cash Magnet of titan-consumables, #269), radar (shows all loot to the user
// of a Loot Radar, #281), delivery (the supply drop of a Royal Delivery, #285),
// physics, rate (how often supplies come, faster during a supply event, #381),
// supplydrop, boostdrop (the extra drops of a boosted server, #6311), supplychest, faucet, vault, containers (trash bags and cardboard
// boxes to search, #339, #179), oddity, oddity_timer (two every few minutes, #3711), halloween, runes, looting ([RELOAD] looting, loot
// panel) with looting_camera (M2+M3 camera), commands, panel (titan-hud side panel: April Fools bomb, supply
// faucets).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/level>
#include <titan/version>
// Not <titan/common/stocks>: its handle.inc menu stock fails -E when unused (foundation include).
#include <titan/common/entity>
#include <titan/common/fit>
#include <titan/common/tf2>
#include <titan/common/particle>
#include <titan/common/number>
#include <titan/common/format>
#include <titan/common/plural>
#include <titan/common/chat>
#include <titan/common/utc>
#include <titan/events/economy>
#include <titan/supply>

#undef REQUIRE_PLUGIN
#include <titan/economy>
#include <titan/hud>
#include <titan/law>
#include <titan/spots>
#include <titan/spots/spread>
#include <titan/items>
#include <titan/autoplay>
#include <titan/slender>
#include <titan/nopay>
#include <titan/seasonal>
#include <idlesystem>

#include "titan-supply/rate_pure.sp"
#include "titan-supply/containers_pure.sp"
#include "titan-supply/outline_pure.sp"
#include "titan-supply/unstick_pure.sp"
#include "titan-supply/globals.sp"
#include "titan-supply/util.sp"
#include "titan-supply/outline.sp"
#include "titan-supply/shotbox.sp"
#include "titan-supply/physics.sp"
#include "titan-supply/loot.sp"
#include "titan-supply/floor.sp"
#include "titan-supply/magnet.sp"
#include "titan-supply/radar.sp"
#include "titan-supply/delivery.sp"
#include "titan-supply/fragments.sp"
#include "titan-supply/supplydrop.sp"
#include "titan-supply/boostdrop.sp"
#include "titan-supply/supplychest.sp"
#include "titan-supply/faucet.sp"
#include "titan-supply/vault.sp"
#include "titan-supply/containers.sp"
#include "titan-supply/rate.sp"
#include "titan-supply/oddity.sp"
#include "titan-supply/oddity_timer.sp"
#include "titan-supply/halloween.sp"
#include "titan-supply/runes.sp"
#include "titan-supply/looting_camera.sp"
#include "titan-supply/looting.sp"
#include "titan-supply/loot-prompt.sp"
#include "titan-supply/commands.sp"
#include "titan-supply/spots.sp"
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
	CreateNative("TitanSupply_PullLoot", Native_PullLoot); // Cash Magnet of titan-consumables (#269)
	CreateNative("TitanSupply_RevealLoot", Native_RevealLoot); // Loot Radar of titan-consumables (#281)
	CreateNative("TitanSupply_DropReady", Native_DropReady); // Royal Delivery of titan-consumables (#285)
	CreateNative("TitanSupply_CallDrop", Native_CallDrop);
	CreateNative("TitanSupply_DropXpBadges", Native_DropXpBadges); // Medal Shower of titan-consumables (#935)
	CreateNative("TitanSupply_DropDuck", Native_DropDuck); // Duck Rain of titan-consumables (#935)
	CreateNative("TitanSupply_SpillChestLoot", Native_SpillChestLoot); // Piñata of titan-consumables (#935)
	CreateNative("TitanSupply_SpawnCrumpkins", Native_SpawnCrumpkins); // Crumpkin Patch of titan-consumables (#891)
	TitanSlender_MarkOptional(); // looting.sp
	RegPluginLibrary(TITAN_SUPPLY_LIBRARY);
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	Util_Init();
	Outline_Init();
	SupplyDrop_Init();
	BoostDrop_Init();
	Looting_Init();
	Fragments_Init();
	Containers_Init();
	Commands_Register();
	Spots_Register();

	HookEvent("player_death", Event_FloorDeath);
	HookEvent("teamplay_round_win", Event_SupplyRoundEnd);
	HookEvent("teamplay_round_start", Event_SupplyRoundStart, EventHookMode_PostNoCopy);

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bLaw = LibraryExists("titan-law");
	g_bEconomy = LibraryExists("titan-economy");
	g_bHud = LibraryExists("titan-hud");

	AutoExecConfig(true, "titan-supply");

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
	Looting_StopAll();
	Radar_StopAll();
	SupplyDrop_RemoveAll();
	Supply_RemoveAll();
	TitanSpots_Cleanup();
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
	Containers_Precache();
	Oddity_Precache();
	Halloween_Precache();
	Runes_Precache();
	Util_WatchFalls();
	Supply_ClearPositions();
	Spots_OnMapStart();

	Rate_Schedule();
	Faucet_Schedule();
	Halloween_Schedule(HALLOWEEN_FIRST);
	OddityTimer_Schedule(ODDITY_FIRST);
	CreateTimer(1200.0, Timer_DropItems, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(GetRandomFloat(30.0, 40.0), Timer_SavePositions, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bInSpawn[client] = false;
	}
}

public void OnMapEnd()
{
	Radar_OnMapEnd();
	SupplyDrop_RemoveAll();
	Supply_RemoveAll();
}

public void OnClientPutInServer(int client)
{
	Oddity_RestorePicked(client);
}

public void OnClientDisconnect(int client)
{
	Looting_Reset(client);
	Loot_ResetClient(client);
	Radar_ResetClient(client);
	g_hOddityPicked[client].Clear();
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
	Oddity_ForgetPicked();
	Oddity_LoadMapSpawns();
}

public void Event_SupplyRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	Radar_StopAll();
	Event_FloorRoundEnd(event, name, dontBroadcast);
	// The round restart removes them anyway; gone now, they leave nothing behind (#1042).
	SupplyDrop_RemoveAll();
	Containers_RemoveAll();
}

/** The saved spawn points belong to one map. */
void Supply_ClearPositions()
{
	static const float none[3] = { 0.0, 0.0, 0.0 };
	g_flPosSupplyDrop = none;
	g_flPosVault = none;
	g_flPosFaucet = none;
	for (int i = 0; i < 3; i++)
	{
		g_flPosSupplyChest[i] = none;
		g_flPosItemDrop[i] = none;
	}
	for (int i = 0; i < sizeof(g_flPosOddity); i++)
	{
		g_flPosOddity[i] = none;
	}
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
	g_iContainerParent[entity] = INVALID_ENT_REFERENCE;
	g_iOutline[entity] = 0;
	if (g_iOwnOutline[entity] != INVALID_ENT_REFERENCE)
	{
		Outline_RemoveOf(entity);
	}
	Supply_ShotBoxDestroyed(entity);
}

/** Remove one physics prop and what hangs on it, without rewards or messages. */
void Supply_Remove(int parent)
{
	int inner = GetEntPropEnt(parent, Prop_Data, "m_hEffectEntity");
	if (Titan_EntSlot(inner))
	{
		g_iSupplyDropParent[inner] = INVALID_ENT_REFERENCE;
		g_iVaultParent[inner] = INVALID_ENT_REFERENCE;
		g_iSupplyChestParent[inner] = INVALID_ENT_REFERENCE;
		g_iContainerParent[inner] = INVALID_ENT_REFERENCE;
		if (g_iSupplyFaucetParent[inner] != INVALID_ENT_REFERENCE)
		{
			Faucet_Destroy(inner);
			return;
		}
	}
	AcceptEntityInput(parent, "KillHierarchy");
}

/** Legacy RemoveSupplies: kill every supply entity without rewards (map end / unload). */
void Supply_RemoveAll()
{
	for (int i = MaxClients + 1; i < TITAN_ENTITY_SLOTS; i++)
	{
		int parents[5];
		parents[0] = g_iSupplyDropParent[i];
		parents[1] = g_iVaultParent[i];
		parents[2] = g_iSupplyChestParent[i];
		parents[3] = g_iSupplyFaucetParent[i];
		parents[4] = g_iContainerParent[i];
		g_iSupplyDropParent[i] = INVALID_ENT_REFERENCE;
		g_iVaultParent[i] = INVALID_ENT_REFERENCE;
		g_iSupplyChestParent[i] = INVALID_ENT_REFERENCE;
		g_iSupplyFaucetParent[i] = INVALID_ENT_REFERENCE;
		g_iContainerParent[i] = INVALID_ENT_REFERENCE;
		for (int p = 0; p < sizeof(parents); p++)
		{
			int parent = parents[p] == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(parents[p]);
			if (parent > 0)
			{
				AcceptEntityInput(parent, "KillHierarchy");
			}
		}
	}
}
