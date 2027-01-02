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
// on the level HUD, and titan-players its place while the player moves it (#120).
//
// Depends only on titan-api (§10.2). Every value drawn on the HUD ticks is
// cached from the snapshot on TitanAPI_OnPlayerLoaded /
// TitanAPI_OnPlayerSectionUpdated (profile, season, settings, plus, loadout); no
// getter runs on a HUD tick. The target HUD colour is set by titan-plus
// (`sm_th`, `plus.set {field:"hudColor"}`) and read here from `plus.targetHudColor`.
//
// Modules (titan-hud/*.sp): globals, cache, level, logo ("titan.tf" after a spawn,
// #7081; logo-pure: when and where), target, target-pure (its lines), panel, pages (the side
// panel's rotation and "Show all at once", #1413), auto and offers (its Auto mode,
// setting `sidePanel`, #1419), item-cards
// (Hud Title and Death Card items, include/titan/item-effects.inc) and overhead
// (the worn title above the head, #945; overhead-size: at any player size and
// never over a hidden player, #1445, #1446; overhead-look: its text and colours;
// disguise: the title a disguised Spy copies, #1841), event-host (the Event host role over
// the host's head while their event runs on this server, #836), building-titles
// (the worn Building Title above the owner's Engineer buildings, #1346),
// gravestones (a gravestone with the owner's message where they die, #255),
// unusual (the TF2 effect of an Unusual title, gravestone, emote or AFK sprite,
// #1449, #1722, #1727; titan-effects draws the emote and says where it is).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/settings>
#include <titan/level>
#include <titan/supercharge>
#include <titan/item-effects>
#include <titan/spots>
#include <titan/version>
#include <titan/common/number>
#include <titan/common/chat>
#include <titan/perf>
#include <titan/common/worldtext>
#include <titan/common/particle>
#include <titan/hidden>
#include <titan/disguise>
#include <titan/overhead>
#include <titan/slender>
#include <titan/common/shimmer>
#include <titan/common/shimmer-letters>
#include <titan/common/utf8>
#include <titan/effect-end>
#undef REQUIRE_PLUGIN
#include <titan/afk>
#include <titan/chat>
#include <titan/effects>
#define REQUIRE_PLUGIN

#include "titan-hud/pure.sp"
#include "titan-hud/pages.sp"
#include "titan-hud/page-turn.sp"
#include "titan-hud/auto.sp"
#include "titan-hud/logo-pure.sp"
#include "titan-hud/globals.sp"
#include "titan-hud/cache.sp"
#include "titan-hud/level.sp"
#include "titan-hud/logo.sp"
#include "titan-hud/target-pure.sp"
#include "titan-hud/item-cards.sp"
#include "titan-hud/target.sp"
#include "titan-hud/panel.sp"
#include "titan-hud/offers.sp"
#include "titan-hud/event-host.sp"
#include "titan-hud/overhead.sp"
#include "titan-hud/overhead-look.sp"
#include "titan-hud/overhead-letters.sp"
#include "titan-hud/overhead-size.sp"
#include "titan-hud/overhead-view.sp"
#include "titan-hud/building-titles.sp"
#include "titan-hud/unusual_data.sp"
#include "titan-hud/unusual-pure.sp"
#include "titan-hud/unusual-round.sp"
#include "titan-hud/unusual.sp"
#include "titan-hud/disguise.sp"
#include "titan-hud/gravestones-pure.sp"
#include "titan-hud/gravestones.sp"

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
	CreateNative("TitanHud_IsPanelAuto", Native_IsPanelAuto);
	CreateNative("TitanHud_OfferPanelLine", Native_OfferPanelLine);
	CreateNative("TitanHud_AddLevelXp", Native_AddLevelXp);
	CreateNative("TitanHud_SetLevelPlace", Native_SetLevelPlace);
	TitanSlender_MarkOptional();
	RegPluginLibrary("titan-hud");
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_hOnPanelRefresh = new GlobalForward("TitanHud_OnPanelRefresh", ET_Ignore, Param_Cell);
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bIdle = LibraryExists("idlesystem");

	Titan_DisguiseInit(Disguise_Copy, Disguise_End);

	HookEvent("player_spawn", Event_PlayerSpawn);
	HookEvent("player_death", Event_PlayerDeath);
	HookEvent("player_hurt", Event_PlayerHurt);
	HookEvent("player_team", Event_PlayerTeam);
	HookEvent("player_builtobject", Event_BTitleBuilt);
	HookEvent("player_dropobject", Event_BTitleBuilt);
	HookEvent("player_carryobject", Event_BTitleCarried);
	HookEvent("teamplay_round_start", Event_GraveRoundStart, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_win", Event_UnusualRoundWin, EventHookMode_PostNoCopy);

	for (int client = 1; client <= MaxClients; client++)
	{
		Hud_ResetClient(client);
		Grave_ResetClient(client);
		if (Hud_IsHuman(client))
		{
			Hud_CreateSync(client);
			Cards_CreateSync(client);
			if (g_bApi && TitanAPI_IsPlayerLoaded(client))
			{
				Cache_Load(client);
				Overhead_Update(client);
				Grave_Load(client);
			}
		}
	}
	EventHost_Load();
}

public void OnMapStart()
{
	CreateTimer(LEVEL_TICK, Timer_LevelHud, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(TARGET_TICK, Timer_TargetHud, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(LAST_XP_RESET, Timer_ResetLastXp, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(PANEL_TICK, Timer_RightPanel, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(OVERHEAD_TICK, Timer_Overhead, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(EVENT_HOST_TICK, Timer_EventHost, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(BTITLE_TICK, Timer_BuildingTitles, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	Grave_OnMapStart();
	Unusual_OnMapStart();
	OverheadSize_OnMapStart();
	Target_OnMapStart();
	Logo_OnMapStart();
	EventHost_Load();
}

public void OnPluginEnd()
{
	Overhead_RemoveAll();
	BTitle_RemoveAll();
	Unusual_RemoveAll();
	Grave_RemoveAll();
	Titan_EndEffectsNow();
}

public void OnMapEnd()
{
	Titan_EffectsLogMap();
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	Overhead_OnConditionAdded(client, condition);
	Titan_DisguiseOnCondition(client, condition, true);
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	Titan_DisguiseOnCondition(client, condition, false);
	Overhead_OnConditionRemoved(client, condition);
}

public void OnEntityDestroyed(int entity)
{
	BTitle_OnEntityDestroyed(entity);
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
	EventHost_Reset(client);
	Overhead_ResetClient(client);
	BTitle_ResetClient(client);
	Grave_ResetClient(client);
	Cards_Reset(client);
	if (!IsFakeClient(client))
	{
		Hud_CreateSync(client);
		Cards_CreateSync(client);
	}
}

public void OnClientDisconnect(int client)
{
	EventHost_OnDisconnect(client);
	Titan_DisguiseReset(client);
	Hud_ResetClient(client);
	Overhead_ResetClient(client);
	BTitle_ResetClient(client);
	Grave_ResetClient(client);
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
	Overhead_Update(client);
	Grave_Load(client);
}

/** The bootstrap refreshed (every 5 minutes): new event hosts list (#836). */
public void TitanAPI_OnBootstrap()
{
	EventHost_Load();
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	Cache_OnSection(client, section);
	if (StrEqual(section, "loadout") || StrEqual(section, "settings"))
	{
		Grave_Load(client);
	}
}

public void Event_PlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Hud_IsHuman(client) && IsPlayerAlive(client) && GetClientTeam(client) >= 2)
	{
		// Legacy g_bJustSpawned (titan/misc/respawn.sp): own target HUD for 5 s.
		g_bJustSpawned[client] = true;
		g_flSpawnedAt[client] = GetGameTime();
		Cache_OnSpawn(client);
		Overhead_OnSpawn(client);
	}
}

public void Event_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && client <= MaxClients)
	{
		g_bJustSpawned[client] = false;
		Overhead_OnDeath(event, client);
	}
	Cards_OnDeath(event);
	Grave_OnDeath(event);
}

public void Event_PlayerHurt(Event event, const char[] name, bool dontBroadcast)
{
	Overhead_OnHurt(event);
}

public void Event_PlayerTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && client <= MaxClients)
	{
		Overhead_Remove(client); // made again on the next spawn
	}
}
