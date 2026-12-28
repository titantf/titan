// titan-mvm-challenges — MvM mission challenges (titantf/titan#934 Machine Attacks,
// #950 30 Waves, #1856 Hellburg). Challenges are data: configs/mvm-challenges/<map>.cfg
// (repo: game/custom/mvm/challenges, installed by game/server/setup-mvm-challenges.sh)
// lists each challenge's detection, so adding one never needs a plugin change.
//
// Detection is built from signals (signals.sp): entity outputs keyed
// `class:targetname#hammerid.Output` (the key format of game/tests/missions/story-test.sp),
// robot deaths and spawns by pop name, RED deaths, waves and the map's own end.
// A challenge has a start (arms a window), a goal, fail hooks, required hooks,
// a time limit, kill filters (melee, item, crit, headshot, giant, icon, n-th death),
// "every RED player" (area.sp) and distinct counts, and wave / clean-streak goals.
// Hidden things of a challenge get a marker for a player who comes close (spots.sp).
//
// A completed challenge is announced (chat + hint; not for `normal` steps) and
// reported once per run as `mvm.challenge.complete` for the RED players present:
// a step of a campaign pack, paid once (#1482). The round result is never changed.
// ep1 also gets the per-player sword pickup (sword.sp).
#pragma semicolon 1
#pragma newdecls required
#pragma dynamic 16384 // Challenge structs nest three deep when a kill ends the map

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/chat>
#include <titan/common/fit>
#include <titan/stafftest>
#undef REQUIRE_PLUGIN
#include <titan/afk>
#define REQUIRE_PLUGIN
#include <titan/events/presentation-gamemodes>

#include "titan-mvm-challenges/globals.sp"
#include "titan-mvm-challenges/run-pure.sp"
#include "titan-mvm-challenges/spots.sp"
#include "titan-mvm-challenges/config.sp"
#include "titan-mvm-challenges/signals.sp"
#include "titan-mvm-challenges/area.sp"
#include "titan-mvm-challenges/hooks.sp"
#include "titan-mvm-challenges/report.sp"
#include "titan-mvm-challenges/sword.sp"

public Plugin myinfo =
{
	name = "Titan MvM Challenges",
	author = "Titan",
	description = "Data-driven MvM mission challenges and win conditions (Machine Attacks, 30 Waves, Hellburg)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	g_Challenges = new ArrayList(sizeof(Challenge));
	g_Deaths = new StringMap();
	g_Spots = new ArrayList(sizeof(Spot));
	Hooks_Init();
	Report_Init();
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			OnClientPutInServer(client);
		}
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
	Sword_OnMapStart();
}

public void OnConfigsExecuted()
{
	Spots_Clear();
	Config_Load();
	Hooks_OnMapLoaded();
	Area_OnConfigLoaded();
	Spots_OnConfigLoaded();
	Sword_OnConfigsExecuted();
}

public void OnMapEnd()
{
	Hooks_OnMapEnd();
	Sword_OnMapEnd();
	Spots_Clear();
	Config_Clear();
}

public void OnClientPutInServer(int client)
{
	Sword_OnClientPutInServer(client);
}

public void OnClientDisconnect(int client)
{
	Sword_OnClientDisconnect(client);
	Spots_OnClientDisconnect(client);
}
