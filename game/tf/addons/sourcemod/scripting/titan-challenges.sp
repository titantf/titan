// titan-challenges — challenges and the weekly community challenge
// (docs/game/ARCHITECTURE.md §10.1 "titan-challenges", §13 "challenges-contracts").
//
// Replaces the legacy titan/challenge/** (function, menu, pin, local, action,
// timer, community, community/main, quick, stock, variable, command).
//
// No SQL: challenges come from the `challenges` snapshot section, the weekly
// community challenge from the bootstrap `community` server section and the
// player's contribution from the `community` section. Progress is reported as
// debounced hot counters (`challenge:<id>`, `challenge:<id>:<n>` for each of
// several objectives, `card:<runId>`, `community:<weekId>`); completion,
// rewards and the set bonus are server-side (notice `challenges.completed`).
// Pins are `challenges.pin`. The quick challenges are team contract kinds now
// (titan-missions/sidequest-quick.sp, #1370).
//
// Modules (titan-challenges/*.sp): globals, codes-pure (which contracts count a law module), objectives (contracts that ask for
// several things, #248), cache (snapshot → contracts),
// community, progress (Titan_OnLaw), summary (contracts that moved, at round end), community_page
// (menu of the community goal), community_overtime (its stages after the goal, #1970), rewards (reward lines), together (one line for
// everyone when several players finish the same step, #5080), reward_limit (rewards per day and week,
// #219), notices, cards (challenge cards players
// make, #111: progress), cards_actions (their events), cards_create, cards_menu, menus, search
// (!challenges <text>), first_steps (the First steps of a new player, #2089), panel (titan-hud lines).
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
// Individual common headers: the aggregate pulls handle.inc, whose unused menu
// stock fails spcomp 1.12's unused-parameter check (-E) when not referenced.
#include <titan/common/number>
#include <titan/common/utf8>
#include <titan/common/contract-hint>
#include <titan/common/contract-chat>
#include <titan/common/format>
#include <titan/common/entity>
#include <titan/common/tf2>
#include <titan/common/particle>
#include <titan/common/chat>
#include <titan/common/complete>
#include <titan/site>
#include <titan/challenges>
#include <titan/events/challenges-contracts>
#include <titan/events/foundation>
#include <titan/tracking>
#include <titan/perf>
#include <titan/menu>
#include <titan/search>
#include <titan/common/wrap>
#include <titan/common/fit>

#undef REQUIRE_PLUGIN
#include <titan/hud>
#define REQUIRE_PLUGIN

#include "titan-challenges/row-pure.sp"
#include "titan-challenges/globals.sp"
#include "titan-challenges/codes-pure.sp"
#include "titan-challenges/objectives.sp"
#include "titan-challenges/cache.sp"
#include "titan-challenges/community_overtime.sp"
#include "titan-challenges/community.sp"
#include "titan-challenges/community_page.sp"
#include "titan-challenges/summary-pure.sp"
#include "titan-challenges/summary.sp"
#include "titan-challenges/progress.sp"
#include "titan-challenges/rewards-pure.sp"
#include "titan-challenges/together-pure.sp"
#include "titan-challenges/together.sp"
#include "titan-challenges/rewards.sp"
#include "titan-challenges/reward_limit.sp"
#include "titan-challenges/first_steps-pure.sp"
#include "titan-challenges/first_steps.sp"
#include "titan-challenges/notices.sp"
#include "titan-challenges/cards.sp"
#include "titan-challenges/cards_actions.sp"
#include "titan-challenges/cards_create.sp"
#include "titan-challenges/cards_menu.sp"
#include "titan-challenges/menus_packs.sp"
#include "titan-challenges/menus.sp"
#include "titan-challenges/search.sp"
#include "titan-challenges/panel.sp"

public Plugin myinfo =
{
	name = "Titan Challenges",
	author = "Titan",
	description = "Challenges and community challenges (server-authoritative)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	CreateNative("TitanSummary_Add", Native_SummaryAdd);
	RegPluginLibrary(TITAN_CHALLENGES_LIBRARY);
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	Progress_Init();
	Summary_Init();
	Menus_Init();
	Overtime_Init();
	LogMessage("titan-challenges: menu sweep, no list of one pack, a card stays open after a refusal (#2029)");
	LogMessage("titan-challenges: First steps of a new player ready on the side panel (#2089)");
	LogMessage("titan-challenges: players who finish a campaign step together share one chat line (#5080)");

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bHud = LibraryExists("titan-hud");
	if (g_bApi)
	{
		Community_Load();
		Cache_LoadCatalog();
		for (int client = 1; client <= MaxClients; client++)
		{
			if (IsClientInGame(client) && TitanAPI_IsPlayerLoaded(client))
			{
				Cache_Load(client);
				Cards_Load(client);
			}
		}
	}
}

public void OnPluginEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Rewards_Flush(client);
		Cache_Clear(client);
		Cards_Clear(client);
	}
	Together_Flush();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Community_Load();
		Cache_LoadCatalog();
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
	Overtime_OnMapStart();
	Summary_ResetMap();
}

public void OnMapEnd()
{
	Together_Flush();
	Summary_ResetMap();
}

public void OnConfigsExecuted()
{
	Globals_OnConfigsExecuted();
}

public void OnClientDisconnect(int client)
{
	Rewards_Flush(client);
	Cache_Clear(client);
	Cards_Clear(client);
	CardsMenu_ResetClient(client);
	Globals_ResetClient(client);
	Community_Forget(client);
	CommunityPage_ResetClient(client);
	Summary_ResetClient(client);
	Titan_GoalReset(client);
}

/* ------------------------------- titan-api -------------------------------- */

public void TitanAPI_OnBootstrap()
{
	Community_Load();
	Cache_LoadCatalog();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_Load(client);
	Cards_Load(client);
	Community_OnPlayerUpdated(client); // no section update comes with the first answer (#6496)
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "challenges"))
	{
		Cache_OnSectionUpdated(client);
	}
	else if (StrEqual(section, "cards"))
	{
		Cards_Load(client);
	}
	else if (StrEqual(section, "community"))
	{
		Community_OnPlayerUpdated(client);
	}
	else if (StrEqual(section, "tracking"))
	{
		Cache_OnTrackingUpdated(client);
		Panel_Refresh(client);
	}
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	Cache_Clear(client);
	Cards_Clear(client);
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (StrEqual(kind, "challenges.completed"))
	{
		Notices_OnChallengeCompleted(client, data);
	}
	else if (StrEqual(kind, "cards.completed"))
	{
		Cards_OnCompleted(client, data);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_CHALLENGES_PIN) && status == TitanEvent_Rejected)
	{
		int client = TitanAPI_FindClientBySteamId64(steamId64);
		if (client > 0)
		{
			// Track / Untrack refused (#748): the list is full, or the challenge ended.
			TitanAPI_RefreshPlayer(client, "challenges,tracking");
			TitanTracking_Refused(client, code);
		}
	}
	else if (StrEqual(type, TITAN_EV_COUNTERS_DELTA) && status != TitanEvent_Retry)
	{
		int client = TitanAPI_FindClientBySteamId64(steamId64);
		if (StrEqual(code, TITAN_GOAL_HELD_CODE))
		{
			// Kept by the server and counted later: nothing was refused (#1945).
			Progress_HoldGoals(client);
			Cards_HoldGoals(client);
			return;
		}
		Progress_CheckGoalsSoon(client);
		Cards_CheckGoalsSoon(client);
	}
}

/* --------------------------------- titan-law --------------------------------- */

public void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	Progress_OnLaw(client, code, amount, client2, extra);
	Cards_OnLaw(client, code, amount, client2, extra);
}

/* --------------------------------- titan-hud --------------------------------- */

public void TitanHud_OnPanelRefresh(int client)
{
	Panel_Refresh(client);
}
