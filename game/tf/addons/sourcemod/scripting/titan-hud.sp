// titan-hud — level HUD, target HUD and the right side panel
// (docs/game/ARCHITECTURE.md §10.1 "titan-hud", §10.3 include/titan/hud.inc).
// Replaces the legacy titan/hud.sp (Client_PostThink level/target HUD,
// Timer_ResetLastXP) and titan/panel.sp (Timer_RightPanel).
//
// Implements the FROZEN interface include/titan/hud.inc: other plugins
// (missions, contracts, challenges, economy, supply, seasonal) contribute
// panel lines with TitanHud_SetPanelLine / TitanHud_ClearPanel and refresh
// them from TitanHud_OnPanelRefresh, fired right before each redraw. The
// legacy panel read their globals directly; now each owner pushes its text.
// titan-economy also pushes each XP gain (TitanHud_AddLevelXp) for the "+N"
// on the level HUD.
//
// Depends only on titan-api (§10.2). Every value drawn on the HUD ticks is
// cached from the snapshot on TitanAPI_OnPlayerLoaded /
// TitanAPI_OnPlayerSectionUpdated (profile, settings, plus, loadout); no
// getter runs on a HUD tick. The target HUD colour is set by titan-plus
// (`sm_th`, `plus.set {field:"hudColor"}`) and read here from `plus.targetHudColor`.
//
// Modules (titan-hud/*.sp): globals, cache, level, target, panel, item-cards
// (Hud Title and Death Card items, include/titan/item-effects.inc).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/item-effects>
#include <titan/version>
#include <titan/common/number>
#undef REQUIRE_PLUGIN
#include <idlesystem>
#define REQUIRE_PLUGIN

#include "titan-hud/pure.sp"
#include "titan-hud/globals.sp"
#include "titan-hud/cache.sp"
#include "titan-hud/level.sp"
#include "titan-hud/item-cards.sp"
#include "titan-hud/target.sp"
#include "titan-hud/panel.sp"

public Plugin myinfo =
{
	name = "Titan HUD",
	author = "Titan",
	description = "Level HUD, target HUD and the right side panel (TitanHud_* natives)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	CreateNative("TitanHud_SetPanelLine", Native_SetPanelLine);
	CreateNative("TitanHud_ClearPanel", Native_ClearPanel);
	CreateNative("TitanHud_AddLevelXp", Native_AddLevelXp);
	RegPluginLibrary("titan-hud");
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_hOnPanelRefresh = new GlobalForward("TitanHud_OnPanelRefresh", ET_Ignore, Param_Cell);
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bIdle = LibraryExists("idlesystem");

	HookEvent("player_spawn", Event_PlayerSpawn);
	HookEvent("player_death", Event_PlayerDeath);

	for (int client = 1; client <= MaxClients; client++)
	{
		Hud_ResetClient(client);
		if (Hud_IsHuman(client))
		{
			Hud_CreateSync(client);
			Cards_CreateSync(client);
			if (g_bApi && TitanAPI_IsPlayerLoaded(client))
			{
				Cache_Load(client);
			}
		}
	}
}

public void OnMapStart()
{
	CreateTimer(LEVEL_TICK, Timer_LevelHud, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(TARGET_TICK, Timer_TargetHud, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(LAST_XP_RESET, Timer_ResetLastXp, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(PANEL_TICK, Timer_RightPanel, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
	else if (StrEqual(name, "idlesystem"))
	{
		g_bIdle = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "idlesystem"))
	{
		g_bIdle = false;
	}
}

public void OnClientPutInServer(int client)
{
	Hud_ResetClient(client);
	Cards_Reset(client);
	if (!IsFakeClient(client))
	{
		Hud_CreateSync(client);
		Cards_CreateSync(client);
	}
}

public void OnClientDisconnect(int client)
{
	Hud_ResetClient(client);
	Cards_Reset(client);
	Panel_ClearClient(client);
	// Another client may be viewing this one: drop stale target references.
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_iTarget[i] == client)
		{
			g_iTarget[i] = 0;
		}
	}
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_Load(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	Cache_OnSection(client, section);
}

public void Event_PlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Hud_IsHuman(client) && IsPlayerAlive(client) && GetClientTeam(client) >= 2)
	{
		// Legacy g_bJustSpawned (titan/misc/respawn.sp): own target HUD for 5 s.
		g_bJustSpawned[client] = true;
		g_flSpawnedAt[client] = GetGameTime();
	}
}

public void Event_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && client <= MaxClients)
	{
		g_bJustSpawned[client] = false;
	}
	Cards_OnDeath(event);
}
