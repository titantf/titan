// titan-dodgeball — dodgeball skill rating, speed records and leaderboard
// (docs/game/ARCHITECTURE.md §10.1 "titan-dodgeball", §16 rows 101, 175–182,
// 233). Replaces the legacy titan/gamemode/dodgeball/* (event.sp, function.sp,
// top.sp, command.sp, variable.sp) and the dodgeball parts of titan/event.sp
// (starting-player count and the "needs 4 players" notice on spawn).
//
// No SQL: ratings come from the public snapshot section `dodgeball` (sr,
// seasonHigh, topSpeed), the world record from the bootstrap server section
// `dodgeball.worldRecord`. A human-on-human kill is `dodgeball.kill` (the
// server computes Elo: K=16, killer ×3, clamped 0..5000, season high); a new
// personal best speed is `dodgeball.speed`. The "+N (SR)" HUD shows the same
// Elo computed locally from the cached ratings and is corrected by the
// server's result. `sm_dtop` reads GET /dodgeball/leaderboard.
//
// The external dodgeball plugin calls the server commands `sm_updatespeed`
// and `sm_deathnotify` (<attacker> <victim> <speed> <deflections> <rocket>).
//
// Modules (titan-dodgeball/*.sp): pure, globals, rating, speed, notify, top.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#include <titan/autoplay>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/common/chat>
#include <titan/common/tag>
#include <titan/version>
#include <titan/common/loading>
#include <titan/events/presentation-gamemodes>

#include "titan-dodgeball/pure.sp"
#include "titan-dodgeball/globals.sp"
#include "titan-dodgeball/rating.sp"
#include "titan-dodgeball/speed.sp"
#include "titan-dodgeball/notify.sp"
#include "titan-dodgeball/top.sp"

public Plugin myinfo =
{
	name = "Titan Dodgeball",
	author = "Titan",
	description = "Dodgeball skill rating, speed records and leaderboard",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	g_hSkillRatingHud = CreateHudSynchronizer();
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	Rating_Init();
	Speed_Init();
	Notify_Init();
	Top_Init();
	LogMessage("titan-dodgeball: menu sweep, dtop opens the board at once");
	for (int client = 1; client <= MaxClients; client++)
	{
		Db_ResetClient(client);
		if (g_bApi && Db_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Db_Load(client);
		}
	}
	if (g_bApi)
	{
		Speed_LoadWorldRecord();
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Speed_LoadWorldRecord();
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
}

public void OnClientDisconnect(int client)
{
	Db_ResetClient(client);
}

public void TitanAPI_OnBootstrap()
{
	Speed_LoadWorldRecord();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Db_Load(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "dodgeball"))
	{
		Db_Load(client);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_DODGEBALL_KILL))
	{
		Rating_OnResult(steamId64, status, result);
	}
}
