// titan-legends — Defeat the 7 Legends (Return of the Legends season event).
// Seven legend bosses each have one health pool shared by every game server.
// On Machine Attacks (mvm_ maps) and Attack on Teufort servers this plugin
// polls the awake legends (`GET /legends`, every minute and on map start),
// turns one robot per wave into a giant legend robot (class, weapons and
// cosmetics by defindex, robot health, name, power) and reports the fight:
// - counter `legend:<legendId>`: damage a player dealt to the legend robot,
//   each hit capped at 150 (law `boss_damage` like titan-seasonal/boss.sp);
// - `legend.killed` {killer, legendId, remaining}: the robot died; `remaining`
//   is the robot health no scored hit took (0 for a player kill);
// - `legend.wave.lost` {legendId}: the robots won a wave with the legend
//   alive (the legend heals 2% of its pool), once per wave.
// On every server, while a legend is awake, what players do hits the legend
// at the front: counter `legend:do:<code>` for each Titan Law code of the
// shared damage table (kills, captures, tanks, buildings, revives, healing,
// the weak points); the API applies the rate (fight.sp Fight_OnLaw).
// A legend whose pool is empty or that left the list is despawned. Names and
// loadouts come from the API (the roster is data); nothing here names a player.
// Optional dependencies: tf2attributes (required to spawn a legend: robot
// health and giant attributes), tf_econ_data (weapons; without it the robot
// keeps its own), titan-law (law progress).
//
// Modules (titan-legends/*.sp): pure, globals, poll, spawn, fight, powers, admin.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/common/chat>
#include <titan/version>
#include <titan/common/entity>
#include <titan/common/number>
#include <titan/common/particle>
#include <titan/common/tf2>
#include <titan/events/presentation-gamemodes>
#undef REQUIRE_PLUGIN
#include <tf2attributes>
#include <titan/law>
#define REQUIRE_PLUGIN

#include "titan-legends/pure.sp"
#include "titan-legends/globals.sp"
#include "titan-legends/poll.sp"
#include "titan-legends/spawn.sp"
#include "titan-legends/fight.sp"
#include "titan-legends/powers.sp"
#include "titan-legends/admin.sp"

public Plugin myinfo =
{
	name = "Titan Legends",
	author = "Titan",
	description = "Defeat the 7 Legends: legend boss robots with a health pool shared by every server",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Spawn_MarkOptional();
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_hHud = CreateHudSynchronizer();
	Legends_LoadGameData();
	Admin_Register();

	HookEvent("player_spawn", Spawn_OnPlayerSpawn);
	HookEvent("player_death", Fight_OnPlayerDeath);
	HookEvent("player_death", Powers_OnPlayerDeath);
	HookEvent("teamplay_round_start", Fight_OnRoundStart);
	HookEvent("teamplay_round_win", Fight_OnRoundWin);
	HookEvent("object_destroyed", Powers_OnObjectDestroyed);
	HookEventEx("mvm_begin_wave", Fight_OnWaveBegin);
	HookEventEx("mvm_wave_complete", Fight_OnWaveComplete);
	HookEventEx("mvm_wave_failed", Fight_OnWaveFailed);

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bLaw = LibraryExists("titan-law");
	g_bAttrib = LibraryExists("tf2attributes");
	g_bEcon = LibraryExists("tf_econ_data");
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Poll_Now();
	}
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = true;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = true;
	}
	else if (StrEqual(name, "tf_econ_data"))
	{
		g_bEcon = true;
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
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = false;
	}
	else if (StrEqual(name, "tf_econ_data"))
	{
		g_bEcon = false;
	}
}

public void OnMapStart()
{
	Legends_Precache();
	Powers_Precache();
	g_iLastSlot = -1;
	g_bWindowOpen = false;
	Poll_Start();
}

public void OnConfigsExecuted()
{
	g_bRobotServer = Legends_IsRobotServer();
	Poll_Now();
}

public void OnMapEnd()
{
	// The map change frees the timers (TIMER_FLAG_NO_MAPCHANGE) and the entities.
	g_hPollTimer = null;
	g_hBossTick = null;
	g_iBoss = 0;
	g_iBossUserId = 0;
	g_iBossNameTag = INVALID_ENT_REFERENCE;
	g_bWindowOpen = false;
	g_bRobotServer = false;
}

public void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	Fight_OnLaw(client, code, amount);
}

public void OnClientDisconnect(int client)
{
	Fight_OnDisconnect(client);
}

public void OnEntityCreated(int entity, const char[] classname)
{
	Powers_OnEntityCreated(entity, classname);
}

public void OnPluginEnd()
{
	int client = g_iBoss;
	Spawn_Clear();
	if (client != 0 && IsClientInGame(client) && IsPlayerAlive(client))
	{
		ForcePlayerSuicide(client);
	}
}
