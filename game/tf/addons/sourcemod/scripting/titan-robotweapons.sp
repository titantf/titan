// titan-robotweapons — weapons dropped by robots (titantf/titan#894).
// In Mann vs. Machine a killed robot sometimes drops the weapon it fought
// with: regular robots rarely (titan_robotweapons_chance), giants more often
// (titan_robotweapons_giant_chance). Legend robots drop their own signature
// weapon (titan-legends, #863) and Sentry Busters drop nothing. The drop is
// the weapon's stock model, turning and glowing, with a marker and a chat
// line for the players who can take it (#1454); the first RED human of the
// robot's class who presses TF2's pickup key (H by default) at it takes it
// (#1348). It takes the place of their own weapon of that slot and goes into
// their titan inventory once.
//
// The weapon has exactly the stats it had on the robot (#1348), good and bad,
// plus a killstreak sheen, and a giant's weapon its giant size (#1422) and
// sounds (#1520). It wears out with use, Minecraft style: shots, hits and time held
// cost durability, giant weapons last longer, the side panel shows the TF2
// wear name (Factory New ... Battle Scarred) and the durability left, with
// warnings at 25% and 10%. At zero it breaks and the player gets their own
// weapon back. It stays the player's for the map: a death or resupply gives
// it back (same class), a class change keeps it for when they return. Map
// change or leaving the server ends it, but the copy in their titan inventory
// stays, as worn as it is (#1599), until it breaks. TF2's drop key or
// !dropweapon puts it back on the ground as it is, for anyone, and the player has
// their own weapon again (#1468).
//
// A kept weapon can be picked for its class and slot in the titan.tf loadout
// (#1349): then the player has it from the spawn on, on every MvM map
// (titan_robotweapons_loadout). MvM upgrades bought for any of these weapons stay
// on it for the mission.
//
// Server side only: a stock weapon entity with item attributes
// (tf2attributes, tf_econ_data), a prop with the stock model, a tf_glow and an annotation.
// No client file or setting is involved.
//
// Modules (titan-robotweapons/*.sp): pure and copy-rules (rules, tested), drop
// (the weapon on the ground), hold (the robot weapon a player took), copies (the
// wear of kept weapons, saved in the inventory), loadout (the weapons picked on
// titan.tf), equip (a custom weapon into the hands), upgrades (MvM upgrades on
// it), regive (all of them after a spawn or resupply), wear (durability, the side
// panel), pickup (the pickup key, the titan inventory), letgo (the drop key and
// !dropweapon).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <titan/version>
#include <titan/common/chat>
#include <titan/common/entity>
#include <titan/common/tf2>
#include <titan/giant>
#include <titan/letgo>
#undef REQUIRE_PLUGIN
#include <titan/api>
#include <titan/chat>
#include <titan/found-weapon>
#include <titan/hud>
#include <titan/x1000>
#include <tf2attributes>
#define REQUIRE_PLUGIN

#include "titan-robotweapons/pure.sp"
#include "titan-robotweapons/copy-rules.sp"

ConVar g_cvEnabled;
ConVar g_cvChance;
ConVar g_cvGiantChance;
ConVar g_cvLifetime;
ConVar g_cvLoadout;
bool g_bApi;
bool g_bAttrib;
bool g_bHud;

#include "titan-robotweapons/drop.sp"
#include "titan-robotweapons/hold.sp"
#include "titan-robotweapons/copies.sp"
#include "titan-robotweapons/loadout.sp"
#include "titan-robotweapons/equip.sp"
#include "titan-robotweapons/upgrades.sp"
#include "titan-robotweapons/regive.sp"
#include "titan-robotweapons/wear.sp"
#include "titan-robotweapons/pickup.sp"
#include "titan-robotweapons/letgo.sp"

public Plugin myinfo =
{
	name = "Titan Robot Weapons",
	author = "Titan",
	description = "Robots drop their weapons in MvM: pick them up, fight with them until they wear out",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Pickup_RegisterNatives();
	LetGo_MarkOptional();
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_cvEnabled = CreateConVar("titan_robotweapons_enabled", "1",
		"Robots drop their weapons in Mann vs. Machine (#894): 0 off, 1 on", _, true, 0.0, true, 1.0);
	g_cvChance = CreateConVar("titan_robotweapons_chance", "0.03",
		"Chance (0-1) that a regular robot drops its weapon when killed", _, true, 0.0, true, 1.0);
	g_cvGiantChance = CreateConVar("titan_robotweapons_giant_chance", "0.25",
		"Chance (0-1) that a giant robot drops its weapon when killed", _, true, 0.0, true, 1.0);
	g_cvLifetime = CreateConVar("titan_robotweapons_lifetime", "30",
		"Seconds a dropped robot weapon stays on the ground", _, true, 5.0, true, 300.0);
	g_cvLoadout = CreateConVar("titan_robotweapons_loadout", "1",
		"Custom weapons picked in the titan.tf loadout (#1349): 0 off, 1 on MvM maps, 2 on every map", _, true, 0.0, true, 2.0);
	AutoExecConfig(true, "titan-robotweapons");

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bAttrib = LibraryExists("tf2attributes");
	g_bHud = LibraryExists("titan-hud");
	Copies_Start();
	Loadout_Start();
	Upgrades_Start();
	Regive_Start();
	Drop_Start();
	Hold_Start();
	LetGo_Start();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = true;
	}
	else if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Loadout_LoadAll();
	}
	else if (StrEqual(name, "titan-hud"))
	{
		g_bHud = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = false;
	}
	else if (StrEqual(name, TITAN_API_LIBRARY))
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
	Hold_Precache();
	Copies_Reset();
	Upgrades_Reset();
}

/** Also after a load in the middle of a map: the players are here already. */
public void OnConfigsExecuted()
{
	Loadout_LoadAll();
}

public void OnMapEnd()
{
	Drop_Reset();
	Hold_Reset();
	Loadout_Reset();
	Regive_Reset();
}

public void OnPluginEnd()
{
	Copies_ReportAll();
	Drop_ClearAll();
	RobotWeapons_LoseAll();
}

public void OnClientPutInServer(int client)
{
	Hold_OnPutInServer(client);
}

public void OnClientDisconnect(int client)
{
	Hold_Forget(client);
	Loadout_Forget(client);
	Regive_Forget(client);
}

public void OnEntityCreated(int entity, const char[] classname)
{
	Hold_OnEntityCreated(entity, classname);
}

/** Robot weapons run here: on, with tf2attributes, on an MvM map. */
bool RobotWeapons_Active()
{
	return g_cvEnabled.BoolValue && g_bAttrib && GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

/** A player on the server, not a bot or SourceTV. */
bool RobotWeapons_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** The weapon in words for chat and the panel. */
void RobotWeapons_ClassName(int classType, char[] name, int maxlen)
{
	static const char names[10][] = {
		"", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer"
	};
	strcopy(name, maxlen, classType >= 1 && classType <= 9 ? names[classType] : "");
}
