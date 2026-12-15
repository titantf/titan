// titan-mvm — Mann vs. Machine glue and Novus stats (docs/game/ARCHITECTURE.md
// §10.1 "titan-mvm", §13 presentation-gamemodes, §16.2 I11). Replaces the
// legacy mvm_helper.sp (random mission per map), titan/gamemode/mvm.sp
// (wave announcement, final-wave map vote, holiday bomb models) and the MvM
// parts of titan/event.sp (holiday cash models, power-up runes in spawn rooms,
// "Tank Inbound" HUD, vaccinator wearable fix). New: Novus stats ingestion —
// per-player wave stats are sent as `mvm.wave` when a wave ends (won or lost)
// and `mvm.mission.complete` when the mission is won (server-scoped events;
// the server writes NovusSession / NovusWave / NovusMissionCompletion).
//
// MvM currency stays in game (TF2's own cash); credit/item rewards of waves
// are economy's (`xp:waveCompleted` …) and never sent from here.
//
// Robots scale to the number of human defenders (scale.sp, #615).
//
// Modules (titan-mvm/*.sp): globals, mission, wave, entities, novus, scale.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <regex>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/number>
#include <titan/common/chat>
#include <titan/events/presentation-gamemodes>

#include "titan-mvm/globals.sp"
#include "titan-mvm/mission.sp"
#include "titan-mvm/wave.sp"
#include "titan-mvm/entities.sp"
#include "titan-mvm/novus.sp"
#include "titan-mvm/scale.sp"

public Plugin myinfo =
{
	name = "Titan MvM",
	author = "Titan",
	description = "MvM missions, wave announcements, holiday models and Novus stats",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	Mission_Init();
	Wave_Init();
	Novus_Init();
	Scale_Init();
	for (int client = 1; client <= MaxClients; client++)
	{
		Mvm_ResetClient(client);
		if (g_bApi && Mvm_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Mvm_LoadSettings(client);
		}
	}
	if (g_bApi)
	{
		Holiday_Load();
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Holiday_Load();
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
	Novus_OnMapStart();
	Mission_LoadRandom();
	Scale_Reset();
	Scale_Update();
}

public void OnPluginEnd()
{
	Scale_Reset();
}

public void OnClientDisconnect_Post(int client)
{
	Scale_Update();
}

public void OnClientDisconnect(int client)
{
	Novus_OnDisconnect(client);
	Mvm_ResetClient(client);
}

public void TitanAPI_OnBootstrap()
{
	Holiday_Load();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Mvm_LoadSettings(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "settings"))
	{
		Mvm_LoadSettings(client);
	}
}

public void OnEntityCreated(int entity, const char[] classname)
{
	Entities_OnCreated(entity, classname);
}
