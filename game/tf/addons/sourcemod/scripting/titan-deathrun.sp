// titan-deathrun — the run timer of Deathrun (titantf/titan#4164): a clock from the moment the runners are let go
// to the end of the course, with the player's best time (PR) and the record of the map (WR), as the run timer of
// MvM has them. Loaded on every server like the other mode plugins; it does nothing unless Deathrun is played.
//
//   sm_drrecords [map], sm_drtop, !records on a Deathrun map   players: the fastest runners and their own best
//   sm_drarea                                                  staff: show, check and set start and finish
//
// The website has the areas of each map, every finished run and the best times: `deathrun.run`, `deathrun.area`,
// GET /deathrun/map, /own and /board. The list for everybody is titan.tf/deathrun.
//
// What every run timer shares is in titan/run-times.inc (times, PR and WR) and titan/run-clock.inc (the center
// panel); jump, surf and bhop maps can use both later.
//
// Modules (titan-deathrun/*.sp): pure, areas, runs, cheats, clock, records, board, area-menu.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#include <titan/autoplay>
#include <titan/hud>
#include <titan/modes>
#define TITAN_AFK_WATCH
#include <titan/afk>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/common/chat>
#include <titan/common/tag>
#include <titan/common/fit>
#include <titan/version>
#include <titan/menu>
#include <titan/common/loading>
#include <titan/cheat-commands>
#include <titan/events/presentation-gamemodes>
#include <titan/run-times>
#include <titan/run-clock>

#define MODES_LIBRARY "titan-modes"

bool g_bApi;
bool g_bDrMode;                      // this map plays Deathrun
int g_iDrGroup;                      // DR_GROUP_* of the round
char g_sDrMap[PLATFORM_MAX_PATH];    // without the folders of the Workshop

#include "titan-deathrun/pure.sp"
#include "titan-deathrun/areas.sp"
#include "titan-deathrun/runs.sp"
#include "titan-deathrun/cheats.sp"
#include "titan-deathrun/clock.sp"
#include "titan-deathrun/records.sp"
#include "titan-deathrun/board.sp"
#include "titan-deathrun/area-menu.sp"

public Plugin myinfo =
{
	name = "Titan Deathrun",
	author = "Titan",
	description = "Run timer and records of the Deathrun maps",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	RunClock_Init();
	Records_Init();
	Runs_Init();
	Cheats_Init();
	Board_Init();
	AreaMenu_Init();
	LogMessage("titan-deathrun: run timer with PR and WR, areas of each map, !drrecords (#4164)");
}

public void OnMapStart()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	GetMapDisplayName(map, g_sDrMap, sizeof(g_sDrMap));
	g_bDrMode = false;
	Runs_Clear();
	Clock_OnMapStart();
	AreaMenu_OnMapStart();
	Areas_Clear();
	Dr_ReadMode();
}

/** The multipliers are set by the map's config. */
public void OnConfigsExecuted()
{
	Dr_ReadMode();
	Dr_ReadGroup();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Areas_Load();
		Records_LoadAll();
	}
	else if (StrEqual(name, MODES_LIBRARY))
	{
		Dr_ReadMode();
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
}

public void TitanMode_OnChanged(const char[] id, const char[] gamemode)
{
	Dr_ReadMode();
}

public void TitanAPI_OnBootstrap()
{
	Areas_Load();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Records_Load(client);
}

public void OnClientDisconnect(int client)
{
	Runs_OnDisconnect(client);
	Clock_OnDisconnect(client);
	Records_OnDisconnect(client);
	AreaMenu_OnDisconnect(client);
}

public void OnGameFrame()
{
	if (g_bDrMode)
	{
		Runs_OnGameFrame();
		Clock_OnGameFrame();
	}
}

bool Dr_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** Whether Deathrun is played: titan-modes knows, else the name of the map says it. */
void Dr_ReadMode()
{
	bool mode;
	if (LibraryExists(MODES_LIBRARY))
	{
		mode = TitanMode_Is("deathrun");
	}
	else
	{
		mode = strncmp(g_sDrMap, "dr_", 3, false) == 0 || strncmp(g_sDrMap, "vsh_dr_", 7, false) == 0;
	}
	if (mode == g_bDrMode || g_sDrMap[0] == '\0')
	{
		return;
	}
	g_bDrMode = mode;
	Areas_Clear();
	if (!mode)
	{
		Runs_Clear();
		return;
	}
	g_iDrGroup = Dr_ServerGroup();
	Areas_Load();
	Records_LoadAll();
}

int Dr_ServerGroup()
{
	ConVar x1000 = FindConVar("tf2x1000_enabled");
	ConVar x10 = FindConVar("tf2x10_enabled");
	return Dr_Group(x1000 != null && x1000.BoolValue, x10 != null && x10.BoolValue);
}

/** The weapon group of the server now: another one has other records. */
void Dr_ReadGroup()
{
	int group = Dr_ServerGroup();
	if (group == g_iDrGroup)
	{
		return;
	}
	g_iDrGroup = group;
	Areas_ClearRecords();
	Areas_Load();
	Records_LoadAll();
}
