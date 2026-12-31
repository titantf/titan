// titan-law — the law (objective) engine (docs/game/ARCHITECTURE.md §10.1
// "titan-law", §10.3 include/titan/law.inc).
//
// Translates TF2 game events, damage hooks and external plugin forwards into
// law module codes and fires Titan_OnLaw(client, code, amount, client2, extra)
// for the consumers (titan-quests, titan-missions, titan-challenges,
// titan-contracts). Other plugins report codes through the legacy-compatible
// native Law_Progress (goomba, economy, supply, consumables, …).
//
// The engine has no persistence and no objective state: consumers match the
// server-normalised LawFilter (law.inc stocks + lawextra.inc) and count
// progress with titan-api hot counters.
//
// Replaces titan/law/{event,function,variable,reward}.sp, the Law_Progress
// native of include/titan.inc and titan/external/goomba.sp.
//
// Modules (titan-law/*.sp): globals, round (who is in the round, #1747), dispatch
// (Law_Fire + debug), weapon (which weapon did the damage), natives,
// combat (deaths, damage, healing, player-vs-player events), objective
// (payload, captures, buildings, movement, round start/end), mvm, misc
// (halloween, pickups, goomba, Slender Fortress, spawn), playtime (play_time, play_active),
// distance (distance, distance_air), newyear (newyear_show, #1684).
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
#include <titan/common/aot-side>
#include <titan/common/campaign>
#include <titan/common/number>
#include <titan/common/tag>

#undef REQUIRE_PLUGIN
#include <titan/lawextra>
#include <titan/afk>
#include <titan/autoplay>
#include <titan/legends>
#include <titan/modes>
#include <titan/mvm-cash>
#include <titan/seasonal>
#include <titan/slender>
#include <titan/playerboss>
#include <titan/stafftest>

#include "titan-quests-law/shared.sp"
#include "titan-law/globals.sp"
#include "titan-law/round.sp"
#include "titan-law/dispatch.sp"
#include "titan-law/weapon.sp"
#include "titan-law/natives.sp"
#include "titan-law/combat.sp"
#include "titan-law/objective.sp"
#include "titan-law/mvm.sp"
#include "titan-law/misc.sp"
#include "titan-law/playtime_pure.sp"
#include "titan-law/playtime.sp"
#include "titan-law/distance.sp"
#include "titan-law/newyear_pure.sp"
#include "titan-law/newyear.sp"

public Plugin myinfo =
{
	name = "Titan Law",
	author = "Titan",
	description = "Law engine: game events to objective module codes (Titan_OnLaw / Law_Progress)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Natives_Register();
	// Must run before the natives bind: from OnPluginStart it is too late, and
	// without the friendlysimple plugin titan-law (and its dependents) would not load.
	MarkNativeAsOptional("FriendlySimple_IsFriendly");
	TitanSlender_MarkOptional();
	Titan_MarkAotOptional(); // round.sp: the side the players are on
	RegPluginLibrary("titan-law");
	// The old monolith's library name: the archived engipads (Hub plugin) requires "titan" for
	// Law_Progress and did not load on any server without it.
	RegPluginLibrary("titan");
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	Round_Init();
	Dispatch_Init();
	Combat_Init();
	Objective_Init();
	MvM_Init();
	Misc_Init();
	Playtime_Init();
	Distance_Init();
	NewYearLaw_Init();
	LogMessage("titan-law: play_active ready, minutes a player is not AFK (#2089)");
	LogMessage("titan-law: Zombie Mod tasks ready: infections count for the right team, help with them is an assist, a minute is of one side (#5206)");

	g_bFriendly = LibraryExists("friendlysimple");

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
	if (StrEqual(name, "friendlysimple"))
	{
		g_bFriendly = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, "friendlysimple"))
	{
		g_bFriendly = false;
	}
}

public void OnMapStart()
{
	Globals_OnMapStart();
	Round_OnMapStart();
	MvM_OnMapStart();
}

public void OnEntityCreated(int entity, const char[] classname)
{
	Misc_OnEntityCreated(entity, classname);
}

public void OnMapEnd()
{
	Dispatch_OnMapEnd();
}

public void OnConfigsExecuted()
{
	Globals_HookServerType();
	Globals_RefreshServerType();
}

public void OnClientPutInServer(int client)
{
	Globals_ResetClient(client);
	MvM_ResetClient(client);
	Combat_HookClient(client);
}

public void OnClientDisconnect(int client)
{
	Globals_ResetClient(client);
	MvM_ResetClient(client);
	g_bDebug[client] = false;
}
