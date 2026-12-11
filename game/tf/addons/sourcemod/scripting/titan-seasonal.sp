// titan-seasonal — holiday events, Halloween bosses and game-mode glue
// (docs/game/ARCHITECTURE.md §10.1 "titan-seasonal", §16.2 I6–I8).
// Replaces the legacy titan/event/** (automated holiday hooks, Halloween
// spells / rare spells / zombie hordes, winter snow and fog, April Fools
// admin pranks), titan/boss/* (MONOCULUS / Merasmus spawns), the Rick May
// soldier statues (titan/misc/soldierstatue.sp, sole owner) with the tribute
// of titan/event.sp, titan/gamemode/{sf2,ff2,ma}.sp, the SF2 page / escape XP
// of titan/event.sp, the holiday cvars of core.sp and `sm_fh` (force holiday).
//
// The holiday calendar is the bootstrap server section `seasonal.active.*`
// (computed server-side from the UTC date); `sm_fh` / `titan_force_holiday`
// overrides it on this server, as before. XP: SF2 pages / escapes and Rick May
// tributes add base XP through titan-economy (TitanEconomy_AwardXP, counters
// `xp:pageCollected|escaped|tribute`); a defeated boss is the server-scoped
// `seasonal.boss.defeated` (the server grants the boss XP to every present
// participant). Law progress goes through titan-law when loaded. Both are
// optional dependencies (§10.2).
//
// Modules (titan-seasonal/*.sp): globals, calendar, halloween, spells,
// horde, boss, winter, fools, rickmay, gamemodes.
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
#include <titan/common/entity>
#include <titan/common/particle>
#include <titan/events/presentation-gamemodes>
#undef REQUIRE_PLUGIN
#include <tf2attributes>
#include <idlesystem>
#include <titan/law>
#include <titan/economy>
#define REQUIRE_PLUGIN

#include "titan-seasonal/pure.sp"
#include "titan-seasonal/globals.sp"
#include "titan-seasonal/calendar.sp"
#include "titan-seasonal/halloween.sp"
#include "titan-seasonal/spells.sp"
#include "titan-seasonal/horde.sp"
#include "titan-seasonal/boss.sp"
#include "titan-seasonal/winter.sp"
#include "titan-seasonal/fools.sp"
#include "titan-seasonal/rickmay.sp"
#include "titan-seasonal/gamemodes.sp"

public Plugin myinfo =
{
	name = "Titan Seasonal",
	author = "Titan",
	description = "Holiday events, Halloween bosses, soldier statues and SF2 / FF2 / Machine Attacks glue",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Gamemodes_MarkOptional();
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_hEventHud = CreateHudSynchronizer();
	Globals_LoadGameData();
	Calendar_Init();
	Halloween_Init();
	Spells_Init();
	Horde_Init();
	Boss_Init();
	Winter_Init();
	Fools_Init();
	RickMay_Init();
	Gamemodes_Init();

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bLaw = LibraryExists("titan-law");
	g_bEconomy = LibraryExists("titan-economy");
	g_bIdle = LibraryExists("idlesystem");
	g_bAttrib = LibraryExists("tf2attributes");
	for (int client = 1; client <= MaxClients; client++)
	{
		Seasonal_ResetClient(client);
		if (g_bApi && Seasonal_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Seasonal_LoadSettings(client);
		}
	}
	Calendar_Refresh();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Calendar_Refresh();
	}
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = true;
	}
	else if (StrEqual(name, "titan-economy"))
	{
		g_bEconomy = true;
	}
	else if (StrEqual(name, "idlesystem"))
	{
		g_bIdle = true;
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
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = false;
	}
	else if (StrEqual(name, "titan-economy"))
	{
		g_bEconomy = false;
	}
	else if (StrEqual(name, "idlesystem"))
	{
		g_bIdle = false;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = false;
	}
}

public void OnMapStart()
{
	Calendar_Refresh();
	Halloween_OnMapStart();
	Spells_OnMapStart();
	Horde_OnMapStart();
	Boss_OnMapStart();
	RickMay_OnMapStart();
	Gamemodes_OnMapStart();
}

public void OnConfigsExecuted()
{
	Calendar_ApplyCvars();
}

public void OnClientDisconnect(int client)
{
	Winter_KillSnow(client);
	Seasonal_ResetClient(client);
}

public void TitanAPI_OnBootstrap()
{
	Calendar_Refresh();
	Calendar_ApplyCvars();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Seasonal_LoadSettings(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "settings"))
	{
		Seasonal_LoadSettings(client);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_SEASONAL_BOSS_DEFEATED))
	{
		Boss_OnResult(status, result);
	}
}

public void OnEntityCreated(int entity, const char[] classname)
{
	Seasonal_OnEntityCreated(entity, classname);
	Halloween_OnEntityCreated(entity, classname);
	Horde_OnEntityCreated(entity, classname);
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if (condition == TFCond_Taunting)
	{
		RickMay_OnTaunt(client);
	}
}
