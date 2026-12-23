// titan-mvm-challenges — MvM mission challenges (titantf/titan#934 Machine Attacks,
// #950 30 Waves). Challenges are data: configs/mvm-challenges/<map>.cfg
// (repo: game/custom/mvm/challenges, installed by game/server/setup-mvm-challenges.sh)
// lists each challenge's detection, so adding one never needs a plugin change.
//
// Detection is built from signals (signals.sp): entity outputs keyed
// `class:targetname#hammerid.Output` (the key format of game/tests/missions/story-test.sp),
// robot deaths and spawns by pop name, RED deaths, waves and the map's own end.
// A challenge has a start (arms a window), a goal, fail hooks, required hooks,
// a time limit, kill filters (melee, item, crit, headshot, giant, icon, n-th death),
// "every RED player" and distinct counts, and wave / clean-streak goals.
//
// A completed challenge is announced (chat + hint; not for `normal` steps) and
// reported once per run as `mvm.challenge.complete` for the RED players present:
// a step of a campaign pack, paid once (#1482). The round result is never changed.
// ep1 also gets the per-player sword pickup (sword.sp).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/chat>
#include <titan/events/presentation-gamemodes>

#include "titan-mvm-challenges/globals.sp"
#include "titan-mvm-challenges/config.sp"
#include "titan-mvm-challenges/signals.sp"
#include "titan-mvm-challenges/hooks.sp"
#include "titan-mvm-challenges/report.sp"
#include "titan-mvm-challenges/sword.sp"

public Plugin myinfo =
{
	name = "Titan MvM Challenges",
	author = "Titan",
	description = "Data-driven MvM mission challenges and win conditions (Machine Attacks, 30 Waves)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	g_Challenges = new ArrayList(sizeof(Challenge));
	g_Deaths = new StringMap();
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
	Config_Load();
	Hooks_OnMapLoaded();
	Sword_OnConfigsExecuted();
}

public void OnMapEnd()
{
	Hooks_OnMapEnd();
	Sword_OnMapEnd();
	Config_Clear();
}

public void OnClientPutInServer(int client)
{
	Sword_OnClientPutInServer(client);
}

public void OnClientDisconnect(int client)
{
	Sword_OnClientDisconnect(client);
}
