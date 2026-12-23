// titan-contracts — ConTracker: limited-time contracts (legacy "jobs")
// (docs/game/ARCHITECTURE.md §10.1 "titan-contracts", §13 "challenges-contracts").
//
// Replaces the legacy titan/contract/* (contracker_overview, contracker_limited,
// contracker_active, accept, abandon, turnin, complete, function, stock,
// variable, command, contracker_campaign).
//
// No SQL: the active contract is the `contracts` snapshot section; offers come
// from GET /contracts/offers and /contracts/offers/:contractId, kept in plugin
// memory and refreshed in the background (offers.sp, #41). Accepting,
// cancelling and turning in are immediate events
// (`contracts.accept|abandon|turnIn`): fees and rewards are server-side and
// shown from TitanAPI_OnEventResult. Task progress is debounced hot counters
// `contract:<runId>:<taskId>`; completion is detected server-side (notice
// `contracts.completed`); overdue runs are swept by the `game-contracts-overdue` job.
//
// Modules (titan-contracts/*.sp): globals, cache (snapshot → tasks), format
// (time estimate, progress bar), progress (Titan_OnLaw), contracker (main and
// active views), offers (limited timed contracts, tutorial), actions (accept,
// cancel, turn in, results, completion notice), panel (titan-hud lines, only
// a tracked contract: the `tracking` section, include/titan/tracking.inc, #748).
#pragma semicolon 1
#pragma newdecls required
#pragma dynamic 65536

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/law>
#include <titan/version>
// Individual common headers (see titan-challenges.sp: handle.inc trips -E when unused).
#include <titan/common/number>
#include <titan/common/utf8>
#include <titan/common/contract-hint>
#include <titan/common/format>
#include <titan/common/entity>
#include <titan/common/chat>
#include <titan/common/complete>
#include <titan/common/loading>
#include <titan/common/zone>
#include <titan/perf>
#include <titan/challenges>
#include <titan/events/challenges-contracts>
#include <titan/events/foundation>
#include <titan/tracking>

#undef REQUIRE_PLUGIN
#include <titan/hud>
#define REQUIRE_PLUGIN

#include "titan-contracts/globals.sp"
#include "titan-contracts/cache.sp"
#include "titan-contracts/format.sp"
#include "titan-contracts/progress.sp"
#include "titan-contracts/contracker.sp"
#include "titan-contracts/offers.sp"
#include "titan-contracts/offers_list.sp"
#include "titan-contracts/actions.sp"
#include "titan-contracts/actions_turnin.sp"
#include "titan-contracts/panel.sp"

public Plugin myinfo =
{
	name = "Titan Contracts",
	author = "Titan",
	description = "ConTracker limited-time contracts (server-authoritative)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	RegPluginLibrary(TITAN_CONTRACTS_LIBRARY);
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	Progress_Init();
	ConTracker_Init();

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bHud = LibraryExists("titan-hud");
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bApi && IsClientInGame(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Cache_Load(client);
		}
	}
	Offers_Revalidate();
}

public void OnPluginEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Cache_Clear(client);
	}
	Offers_Free();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Offers_Revalidate();
	}
	else if (StrEqual(name, "titan-hud"))
	{
		g_bHud = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "titan-hud"))
	{
		g_bHud = false;
	}
}

public void OnMapStart()
{
	Globals_OnMapStart();
}

public void OnConfigsExecuted()
{
	Globals_OnConfigsExecuted();
}

public void OnClientDisconnect(int client)
{
	Cache_Clear(client);
	Globals_ResetClient(client);
	Titan_GoalReset(client);
}

/* ------------------------------- titan-api -------------------------------- */

/** Warm the offers memory so the first !contract of the map does not wait (#41). */
public void TitanAPI_OnBootstrap()
{
	Offers_Revalidate();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_OnPlayerLoaded(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "contracts"))
	{
		Cache_OnSectionUpdated(client);
		Progress_CheckGoalSoon(client);
	}
	else if (StrEqual(section, "tracking"))
	{
		Panel_Refresh(client);
	}
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	Cache_Clear(client);
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (StrEqual(kind, "contracts.completed"))
	{
		Actions_OnCompleted(client, data);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_CONTRACTS_ACCEPT))
	{
		Actions_OnAcceptResult(steamId64, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_CONTRACTS_ABANDON))
	{
		Actions_OnAbandonResult(steamId64, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_CONTRACTS_TURN_IN))
	{
		Actions_OnTurnInResult(steamId64, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_TRACKING_SET))
	{
		ConTracker_OnTrackResult(steamId64, status, code);
	}
	else if (StrEqual(type, TITAN_EV_COUNTERS_DELTA) && status != TitanEvent_Retry
		&& status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		// Points that did count come as a new `contracts` section.
		Progress_CheckGoalSoon(TitanAPI_FindClientBySteamId64(steamId64));
	}
}

/* --------------------------------- titan-law --------------------------------- */

public void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	Progress_OnLaw(client, code, amount, client2, extra);
}

/* --------------------------------- titan-hud --------------------------------- */

public void TitanHud_OnPanelRefresh(int client)
{
	Panel_Refresh(client);
}
