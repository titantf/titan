// titan-maps: the map database's game side (docs/game/ARCHITECTURE.md §10.1
// "titan-maps"; feature spec: the map database). New, no legacy predecessor
// (the vendored maprate plugin stays disabled).
//
// Stats: per map, round and player, sent through titan-api's outbox:
//   - play time per player and map visit, split by team and class;
//   - kills, deaths and assists with the killer's and the victim's position,
//     team and class (heatmap and class table);
//   - objectives (point captures, payload finishes, flag captures) with
//     position;
//   - rounds: winner, seconds, humans, the round's most kills in one life.
//   - the map's BSP CRC32 and size at map start (`maps.loaded`).
// Bots are never named: a kill in which a bot killed or died is not sent.
// MvM waves are titan-mvm's (`mvm.wave`), so MvM rounds are skipped here.
//
// Rating: the server decides who may rate (20 minutes on the map across
// visits); the menu comes at the first round end of a visit after that,
// `!rate` opens it, `!rating` prints the score.
//
// Modules (titan-maps/*.sp): globals, crc and bsp (`maps.loaded`), playtime, combat, objectives, rounds,
// roundtime (who really played the round, #213), events (payloads), api (rating requests), rating (menu and commands),
// feedback (`!feedback`, #421).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/chat>
#include <titan/common/mapname>
#include <titan/common/tf2>
#include <titan/events/maps>
#include <titan/nopay>
#include <titan/slender>
#undef REQUIRE_PLUGIN
#include <titan/afk>
#include <titan/autoplay>
#include <titan/tf2loadout>
#define REQUIRE_PLUGIN

#include "titan-maps/globals.sp"
#include "titan-maps/crc.sp"
#include "titan-maps/bsp.sp"
#include "titan-maps/playtime.sp"
#include "titan-maps/combat.sp"
#include "titan-maps/objectives.sp"
#include "titan-maps/rounds.sp"
#include "titan-maps/roundtime.sp"
#include "titan-maps/events.sp"
#include "titan-maps/api.sp"
#include "titan-maps/rating.sp"
#include "titan-maps/feedback.sp"

public Plugin myinfo =
{
	name = "Titan Maps",
	author = "Titan",
	description = "Map stats (play time, kills, objectives, rounds) and the in-game map rating",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	TitanSlender_MarkOptional();
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	Maps_LoadMapName();
	Bsp_Init();
	PlayTime_Init();
	Combat_Init();
	Objectives_Init();
	Rounds_Init();
	RoundTime_Init();
	Rating_Init();
	Feedback_Init();
	for (int client = 1; client <= MaxClients; client++)
	{
		Maps_ResetClient(client);
		PlayTime_OnLateLoad(client);
	}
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
	Maps_LoadMapName();
	Combat_OnMapStart();
	Bsp_OnMapStart();
	Rounds_OnMapStart();
	for (int client = 1; client <= MaxClients; client++)
	{
		Rating_ResetClient(client);
	}
}

public void OnMapEnd()
{
	Bsp_Stop();
	Combat_Flush();
	for (int client = 1; client <= MaxClients; client++)
	{
		PlayTime_OnLeave(client);
	}
}

public void OnPluginEnd()
{
	OnMapEnd();
}

/**
 * titan-api still knows the player here (SteamID64 and session), unlike in
 * OnClientDisconnect, whose order between plugins is not fixed. On a map
 * change every player unloads before OnMapEnd, so the kill buffer goes first.
 */
public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	if (mapChange)
	{
		Combat_Flush();
	}
	Combat_EndLife(client);
	RoundTime_OnLeave(client);
	PlayTime_OnLeave(client);
}

/** The server plays for an AFK player (#1417): their time here stops counting until they are back. */
public void Titan_OnAutoplayStart(int client)
{
	PlayTime_Pause(client);
}

public void Titan_OnAutoplayStop(int client)
{
	PlayTime_OnLateLoad(client);
}

public void OnClientDisconnect(int client)
{
	Maps_ResetClient(client);
}

void Maps_ResetClient(int client)
{
	PlayTime_ResetClient(client);
	Combat_ResetClient(client);
	RoundTime_ResetClient(client);
	Rating_ResetClient(client);
}
