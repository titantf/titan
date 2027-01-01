// titan-quests — quests in game (docs/game/ARCHITECTURE.md §10.1 "titan-quests",
// §13 "quests-law").
//
// Up to five quests per player, eight with Titan+ (#1548), read from the
// `quests` snapshot section; `quests.max` is the player's own limit. The
// law engine (Titan_OnLaw) progresses them locally against the compiled
// LawFilter; progress goes to the server as `quest:<playerQuestId>` hot
// counters. The SERVER completes quests, grants the rewards (XP, gems,
// battle-pass XP), drops new quests every 3 h (checked on connect, on every
// `quest:` batch and by the 5-minute `quest:drop` tick) and replaces retired
// ones. Pin / replace / report are typed events. One with a time limit (#349,
// `expiresAt`) stops counting and leaves its slot here when its time runs out.
//
// Replaces titan/quest/* (variable, stock, function, timer, command, action,
// pin, replace, report).
//
// Modules (titan-quests/*.sp): globals, cache (snapshot → slots + compiled
// filters), progress (Titan_OnLaw, hints, local completion), menu (!quests,
// actions, replace), search (!quests <text>, #1915), actions (pin / replace
// events and results), report ("Report a problem", !rq),
// notices (completion / drop broadcasts), timer (drop tick, round end, time
// limits), panel
// (tracked daily contracts on the titan-hud side panel, #1269, and the blocks
// of an Auto side panel, #1419), group (contracts a server, team or party fills
// together, #196) and group_menu (their pages).
//
// Players see these as "Daily contracts" (#62): !quest, !quests, !q and
// !mycontracts open the Daily page of the one contracts menu (!contracts).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/number>
#include <titan/site>
#include <titan/common/chat>
#include <titan/common/loading>
#include <titan/perf>
#include <titan/events/quests-law>
#include <titan/tracking>
#include <titan/lawextra>
#include <titan/modes>
#include <titan/challenges>
#include <titan/menu>
#include <titan/search>
#include <titan/common/wrap>
#include <titan/common/utf8>
#include <titan/common/contract-hint>
#include <titan/common/contract-chat>

#undef REQUIRE_PLUGIN
#include <titan/hud>
#include <titan/round-summary>
#define REQUIRE_PLUGIN

#include "titan-quests-law/shared.sp"
#include "titan-quests/globals.sp"
#include "titan-quests/keep-pure.sp"
#include "titan-quests/cache.sp"
#include "titan-quests/group.sp"
#include "titan-quests/progress.sp"
#include "titan-quests/actions.sp"
#include "titan-quests/menu.sp"
#include "titan-quests/report.sp"
#include "titan-quests/group_menu.sp"
#include "titan-quests/search.sp"
#include "titan-quests/notices.sp"
#include "titan-quests/timer.sp"
#include "titan-quests/panel.sp"

public Plugin myinfo =
{
	name = "Titan Quests",
	author = "Titan",
	description = "Quests: law progress, menus, pin / replace / report (server-authoritative)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Globals_Init();
	Menu_Init();
	Report_Init();
	Timer_Init();
	LogMessage("titan-quests: reads up to %d daily contracts (#1548)", QUESTS_MAX);
	LogMessage("titan-quests: menu sweep, one question to replace, a report is the next chat line (#2029)");

	g_bHud = LibraryExists("titan-hud");
	for (int client = 1; client <= MaxClients; client++)
	{
		Cache_Reset(client);
		if (QL_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Cache_Load(client);
		}
	}
	Group_LoadServer();
}

public void TitanAPI_OnBootstrap()
{
	Group_LoadServer();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, "titan-hud"))
	{
		g_bHud = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, "titan-hud"))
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
	Globals_HookServerType();
	Globals_RefreshServerType();
}

public void OnClientDisconnect(int client)
{
	Cache_Reset(client);
	Group_ResetClient(client);
	Menu_ResetPage(client);
	Search_Reset(client);
	Report_ResetClient(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_Load(client);
	Group_LoadPlayer(client);
	Panel_Forget(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "quests"))
	{
		Cache_Load(client);
		Panel_Forget(client);
	}
	else if (StrEqual(section, "tracking"))
	{
		Cache_OnTrackingUpdated(client);
		Panel_Refresh(client);
	}
	else if (StrEqual(section, "settings"))
	{
		Cache_LoadSettings(client);
	}
	else if (StrEqual(section, "stats"))
	{
		Cache_LoadStats(client);
	}
	else if (StrEqual(section, "groupQuests"))
	{
		Group_LoadPlayer(client);
		GroupMenu_OnUpdated(client);
	}
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	if (!mapChange)
	{
		Cache_Reset(client);
		Group_ResetClient(client);
	}
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	Notices_Handle(client, kind, data);
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	Actions_OnResult(type, steamId64, status, code);
}

/* --------------------------------- titan-hud --------------------------------- */

public void TitanHud_OnPanelRefresh(int client)
{
	Panel_Refresh(client);
}
