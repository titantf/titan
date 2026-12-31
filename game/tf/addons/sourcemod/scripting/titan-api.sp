// titan-api — the core plugin of the game API v1 (docs/game/ARCHITECTURE.md §4).
//
// The ONLY plugin that talks to the backend. It owns:
// - the local SQLite file (synchronous, main thread): outbox, per-player chains,
//   counters, sessions, snapshot cache, kv, dead letters (titan-api/store.sp),
//   checkpointed only at round end, map end or when empty (titan-api/wal.sp);
// - event creation with deterministic ids '<installId>:<seq>' (titan-api/outbox.sp);
// - debounced hot counters (titan-api/counters.sp);
// - player state and forwards (titan-api/players.sp), sessions
//   (titan-api/sessions.sp), snapshot fetches and their cache
//   (titan-api/snapshot.sp, fetch_retry.sp, snapshot_cache.sp, snapshot_save.sp,
//   snapshot_rows.sp), settings
//   (titan-api/settings.sp), the loadout picks of the class a player plays
//   (titan-api/class_picks.sp);
// - the sync worker: one lane, batching, per-player backoff with full jitter,
//   circuit breaker, flush triggers (titan-api/sync.sp);
// - what a player sees while an action waits for its result (titan-api/wait.sp);
// - the server's notices, each once, kept for a player who left (titan-api/notices.sp);
// - the players:revs long-poll and the published build it carries (titan-api/revs.sp);
// - generic reads (titan-api/http.sp) and the natives/forwards of include/titan/api.inc.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <geoip>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/number>
#include <titan/common/chat>
#include <titan/common/hudplace>
#undef REQUIRE_PLUGIN
#include <titan/autoplay>
#include <titan/farmtarget>
#define REQUIRE_PLUGIN

#include "titan-api/pure.sp"
#include "titan-api/autoplay_pure.sp"
#include "titan-api/class_picks_pure.sp"
#include "titan-api/lanes_pure.sp"
#include "titan-api/globals.sp"
#include "titan-api/class_picks.sp"
#include "titan-api/content_off.sp"
#include "titan-api/util.sp"
#include "titan-api/sha256.sp"
#include "titan-api/config.sp"
#include "titan-api/store_check.sp"
#include "titan-api/store.sp"
#include "titan-api/wal.sp"
#include "titan-api/autoplay.sp"
#include "titan-api/wait.sp"
#include "titan-api/results.sp"
#include "titan-api/outbox.sp"
#include "titan-api/outbox_upkeep.sp"
#include "titan-api/counters.sp"
#include "titan-api/held.sp"
#include "titan-api/slow.sp"
#include "titan-api/players.sp"
#include "titan-api/join_load.sp"
#include "titan-api/sessions.sp"
#include "titan-api/snapshot.sp"
#include "titan-api/fetch_retry.sp"
#include "titan-api/missing.sp"
#include "titan-api/snapshot_flat.sp"
#include "titan-api/snapshot_rows.sp"
#include "titan-api/snapshot_save.sp"
#include "titan-api/snapshot_cache.sp"
#include "titan-api/saved_items.sp"
#include "titan-api/load_state.sp"
#include "titan-api/settings.sp"
#include "titan-api/breaker.sp"
#include "titan-api/notices.sp"
#include "titan-api/sync.sp"
#include "titan-api/sync_batch.sp"
#include "titan-api/sync_backoff.sp"
#include "titan-api/sync_bootstrap.sp"
#include "titan-api/map_change.sp"
#include "titan-api/revs.sp"
#include "titan-api/http.sp"
#include "titan-api/natives_outbox.sp"
#include "titan-api/natives.sp"
#include "titan-api/commands.sp"

public Plugin myinfo =
{
	name = "Titan API",
	author = "Titan",
	description = "Backend API client: outbox, sync worker, sessions, snapshots",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	g_bLateLoad = late;
	Natives_Register();
	Revs_RegisterNatives();
	LoadState_RegisterNatives();
	ContentOff_RegisterNatives();
	SavedItems_RegisterNatives();
	RegPluginLibrary(TITAN_API_LIBRARY);
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	LoadState_Init();
	Wait_Init();
	Commands_Register();
	ClassPicks_Init();
	HookEvent("player_disconnect", Event_PlayerDisconnect, EventHookMode_Pre);
	HookEvent("teamplay_round_win", Event_RoundEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_RoundEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Event_RoundEnd, EventHookMode_PostNoCopy);

	// Level changes: the flag must be set BEFORE SourceMod runs every client's
	// OnClientDisconnect at level shutdown (which happens before OnMapEnd).
	AddCommandListener(Command_LevelChange, "changelevel");
	AddCommandListener(Command_LevelChange, "changelevel2");
	AddCommandListener(Command_LevelChange, "map");

	g_cvUrl = CreateConVar("titan_api_url", "", "Overrides base_url of configs/titan/api.cfg (not secret).", FCVAR_PROTECTED);

	UUIDv4(g_sBootId, sizeof(g_sBootId));
	if (!Store_Open())
	{
		SetFailState("[TitanAPI] could not open the local SQLite database");
	}
	Store_CheckCleanShutdown();
	Clock_Load();
	Store_LoadInstallId();
	Config_Load();
	Sync_LoadCachedBootstrap();
	Counters_RecoverOrphans();

	CreateTimer(1.0, Timer_Tick, _, TIMER_REPEAT);
	CreateTimer(5.0, Timer_Persist, _, TIMER_REPEAT);

	Call_StartForward(g_fwdReady);
	Call_Finish();

	if (g_bLateLoad)
	{
		Players_LateLoad();
		Wait_Restore();
	}
	else
	{
		// Server boot: every remembered session belongs to a previous run.
		Players_CloseStaleSessions();
	}
	Sync_Probe();
}

public void OnPluginEnd()
{
	// Flush trigger: plugin end. Counters and settings become outbox rows (they
	// are sent by the next load if this request does not complete).
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Players_HasSession(client))
		{
			Counters_Flush(client);
			Players_FlushSettings(client);
		}
	}
	Clock_Save();
	if (g_bDirtyCounters)
	{
		Counters_Persist();
	}
	Sync_TryFlush(true);
	Store_MarkCleanShutdown();
}

public void OnConfigsExecuted()
{
	// server.cfg runs after OnPluginStart: apply a titan_api_url set there.
	char override[URL_LEN];
	g_cvUrl.GetString(override, sizeof(override));
	if (override[0] != '\0')
	{
		Config_Load();
	}
	Config_ApplyHibernation();
}

public void OnMapStart()
{
	g_bMapEnding = false;
	Store_PurgeCaches();
	Players_MoveStoredRows();
	Wait_PurgeLate();
	Sync_RequestBootstrap();
	CreateTimer(MAP_CHANGE_TIMEOUT_S, Timer_MapChangeTimeouts, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Command_LevelChange(int client, const char[] command, int argc)
{
	// The server console (or rcon) changes the level: disconnects that follow
	// are map-change transitions. A failed changelevel is reset at OnMapStart.
	if (client == 0)
	{
		g_bMapEnding = true;
		MapChange_Asked(argc);
	}
	return Plugin_Continue;
}

public void OnMapEnd()
{
	// Flush trigger: map end (the clients' disconnects already ran, see
	// Players_IsMapChangeDisconnect).
	g_bMapEnding = true;
	MapChange_Report();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Players_HasSession(client))
		{
			Counters_Flush(client);
			Players_FlushSettings(client);
		}
	}
	Sync_TryFlush(true);
	Wal_Checkpoint();
}

public void OnClientAuthorized(int client, const char[] auth)
{
	Players_OnAuthorized(client);
}

public void OnClientPutInServer(int client)
{
	// Authorization can complete before PutInServer; attach late if needed.
	if (!IsFakeClient(client) && IsClientAuthorized(client) && !Players_HasSession(client))
	{
		Players_OnAuthorized(client);
	}
	JoinLoad_PutInServer(client);
	// A load that completed during signon fires now that the client is in game.
	Players_OnPutInServer(client);
	LoadState_OnPutInServer(client);
}

public void OnClientDisconnect(int client)
{
	Players_OnDisconnect(client);
}

public void Event_PlayerDisconnect(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		event.GetString("reason", g_sDisconnectReason[client], sizeof(g_sDisconnectReason[]));
	}
}

public void Event_RoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	// Flush trigger: round end (teamplay_round_win, mvm_wave_complete, mvm_mission_complete).
	Counters_FlushAll(false);
}

public Action Timer_Tick(Handle timer)
{
	Sync_Tick();
	return Plugin_Continue;
}

public Action Timer_Persist(Handle timer)
{
	// One commit for the counter mirror and the clock (was up to three).
	Store_Begin();
	if (g_bDirtyCounters)
	{
		Counters_Persist();
	}
	Clock_Save();
	if (!Store_Commit())
	{
		Clock_Unsaved();
	}
	Wal_Tick();
	return Plugin_Continue;
}

public Action Timer_MapChangeTimeouts(Handle timer)
{
	Players_EndMapChangeTimeouts();
	return Plugin_Stop;
}
