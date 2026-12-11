// titan-minigames — server minigames (docs/game/ARCHITECTURE.md §10.1
// "titan-minigames", §13 "casino"): target elimination and trivia.
//
// Replaces the legacy titan/target/{function,variable}.sp (plus its hooks in
// core.sp: player_death, the jointeam listener and the disconnect cancel) and
// titan/champion/minigame/{variable,trivia}.sp. The legacy bread minigame
// (bread.sp) and Timer_SavePositions_Minigame (function.sp) were never
// scheduled or hooked anywhere and are dropped as dead code.
//
// Target elimination pays through the server: the winning team is reported
// with the server-scoped `minigames.target.win`, the server rolls $1–20 per
// winner and grants it (reward kernel); the plugin shows the payouts from the
// result. Trivia questions come from OpenTDB (third-party HTTP, ripext
// directly, §1.3); like the legacy module it only announces gold placements
// (no currency is granted: the legacy plugin never paid them either).
//
// Modules (titan-minigames/*.sp): globals, target, trivia.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
// Not <titan/common/stocks>: its handle.inc menu stock fails -E when unused (foundation include).
#include <titan/common/number>
#include <titan/common/entity>
#include <titan/common/particle>
#include <titan/casino>
#include <titan/events/casino>

#include "titan-minigames/globals.sp"
#include "titan-minigames/target.sp"
#include "titan-minigames/trivia.sp"

public Plugin myinfo =
{
	name = "Titan Minigames",
	author = "Titan",
	description = "Target elimination (server-paid) and trivia",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	Target_Init();
	Trivia_Init();
}

public void OnPluginEnd()
{
	Trivia_Cleanup();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
}

public void OnMapStart()
{
	Target_OnMapStart();
	Trivia_OnMapStart();
}

public void OnClientDisconnect(int client)
{
	Target_OnDisconnect(client);
	Trivia_ResetClient(client);
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (status != TitanEvent_Retry && StrEqual(type, TITAN_EV_MINIGAMES_TARGET_WIN))
	{
		Target_OnWinResult(status, code, result);
	}
}
