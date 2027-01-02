// titan-robotweapons — weapons dropped by robots (titantf/titan#894).
// In Mann vs. Machine a killed robot sometimes drops the weapon it fought
// with: regular robots rarely (titan_robotweapons_chance), giants more often
// (titan_robotweapons_giant_chance). Legend robots drop their own signature
// weapon (titan-legends, #863) and Sentry Busters drop nothing. The drop is
// the weapon's stock model, turning and glowing in the colour of its rarity
// (#1656), with a marker and a chat
// line for the players who can take it (#1454); the first defender of the
// robot's class who presses TF2's pickup key (H by default) at it takes it
// (#1348). It takes the place of their own weapon of that slot and goes into
// their titan inventory once.
//
// The weapon has exactly the stats it had on the robot (#1348), good and bad,
// plus a killstreak sheen, and a giant's weapon its giant size (#1422) and
// sounds (#1520). It wears out with use, Minecraft style: shots, hits and time held
// cost durability, giant weapons last longer. Its name has the durability left in
// it everywhere, "Soldier's Rocket Launcher (80%)" (#1661): on the screen on a
// switch to it and over it on the ground. Chat warns at 25% and 10%. At zero it breaks and the player gets their own
// weapon back. It stays the player's for the map: a death or resupply gives
// it back (same class), a class change keeps it for when they return. Map
// change, leaving the server or taking it off (#1851) ends it, but the copy in their titan inventory
// stays, as worn as it is (#1599), until it breaks. TF2's drop key or
// !dropweapon puts it, or one of their Titan loadout, on the ground as it is, and the
// player has their own weapon again (#1468). One in a player's inventory stays theirs: a
// teammate who takes it borrows it, and it comes back (#7016).
//
// A kept weapon can be picked for its class and slot in the titan.tf loadout
// (#1349): then the player has it from the spawn on, on every map but the ones
// with their own weapons (pvp.sp, #1648). The MvM upgrades of a slot work on any of these
// weapons in it (titan-mvm, autoupgrade-carry.sp, #1647).
//
// A weapon is Base, Mythic or Exotic, rolled once when it drops (#1656). A Mythic
// or Exotic one gives its holder the robot's own attributes too, within limits,
// while it is in the hands (titan/weapon-powers, #1657), an Exotic one its health, size and look too.
//
// Overclocked, Australium and Cursed robots (titan-mvm, titan/robot-kind) drop
// theirs more often, and better ones (#1830). Its name has the kind in it, and the
// weapon of an Australium robot has TF2's own gold where there is one.
//
// Players also find weapons with random stats while they play, in every mode
// (#1838): the site rolls them for each block of active play, straight into the
// titan inventory.
//
// Server side only: a stock weapon entity with item attributes
// (tf2attributes, tf_econ_data), a prop with the stock model, a tf_glow, an
// annotation and a point_worldtext with the name.
// No client file or setting is involved.
//
// Modules (titan-robotweapons/*.sp): pure, copy-rules and kind-rules (rules, tested),
// kinds (the odds of charged robots), drop (the weapon on the ground), drop-item
// (which one, with its stats), hold (the robot weapon a player took), tf2-copies (TF2's own
// dropped copies go), lend and lend-out (a player's weapon in another player's hands, #7016), copies (the
// wear of kept weapons, saved in the inventory), loadout and loadout-parse (the
// weapons picked on titan.tf), equip (a custom weapon into the hands), pvp and
// pvp-rules (where loadout weapons are off, their limits against players), regive (all of them after a spawn or resupply), wear (durability,
// the name on the screen), pickup (the pickup key, the titan inventory), letgo (the drop key and
// !dropweapon), own-rules, own and own-menu ("use my own TF2 weapon" per slot, #1851),
// finds and finds-pure (weapons found while playing, #1838).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <titan/ask-again>
#include <titan/version>
#include <titan/common/aot-side>
#include <titan/common/chat>
#include <titan/common/entity>
#include <titan/common/fit>
#include <titan/common/tf2>
#include <titan/giant>
#include <titan/keep-weapon>
#include <titan/letgo>
#include <titan/menu>
#include <titan/nopay>
#undef REQUIRE_PLUGIN
#include <titan/afk>
#include <titan/api>
#include <titan/autoplay>
#include <titan/chat>
#include <titan/found-weapon>
#include <titan/modes>
#include <titan/robot-kind>
#include <titan/stafftest>
#include <titan/mvm-upgrades>
#include <titan/own-weapon>
#include <titan/tf2loadout>
#include <titan/weapon-name>
#include <titan/x1000>
#include <tf2attributes>
#define REQUIRE_PLUGIN
#undef REQUIRE_EXTENSIONS
#include <clientprefs>
#define REQUIRE_EXTENSIONS

#include "titan-robotweapons/pure.sp"
#include "titan-robotweapons/copy-rules.sp"
#include "titan-robotweapons/pvp-rules.sp"
#include "titan-robotweapons/own-rules.sp"
#include "titan-robotweapons/kind-rules.sp"
#include "titan-robotweapons/finds-pure.sp"

ConVar g_cvEnabled;
ConVar g_cvChance;
ConVar g_cvGiantChance;
ConVar g_cvLifetime;
ConVar g_cvLoadout;
bool g_bApi;
bool g_bAttrib;

#include "titan-robotweapons/kinds.sp"
#include "titan-robotweapons/drop-item.sp"
#include "titan-robotweapons/drop.sp"
#include "titan-robotweapons/hold.sp"
#include "titan-robotweapons/tf2-copies.sp"
#include "titan-robotweapons/copies.sp"
#include "titan-robotweapons/loadout-parse.sp"
#include "titan-robotweapons/pvp.sp"
#include "titan-robotweapons/loadout.sp"
#include "titan-robotweapons/lend.sp"
#include "titan-robotweapons/lend-out.sp"
#include "titan-robotweapons/equip.sp"
#include "titan-robotweapons/regive.sp"
#include "titan-robotweapons/wear.sp"
#include "titan-robotweapons/pickup.sp"
#include "titan-robotweapons/letgo.sp"
#include "titan-robotweapons/own.sp"
#include "titan-robotweapons/own-menu.sp"
#include "titan-robotweapons/finds.sp"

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
	Own_RegisterNatives();
	LetGo_MarkOptional();
	Titan_MarkAotOptional();
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases"); // FindTarget's answers
	g_cvEnabled = CreateConVar("titan_robotweapons_enabled", "1",
		"Robots drop their weapons in Mann vs. Machine (#894): 0 off, 1 on", _, true, 0.0, true, 1.0);
	g_cvChance = CreateConVar("titan_robotweapons_chance", "0.03",
		"Chance (0-1) that a regular robot drops its weapon when killed", _, true, 0.0, true, 1.0);
	g_cvGiantChance = CreateConVar("titan_robotweapons_giant_chance", "0.25",
		"Chance (0-1) that a giant robot drops its weapon when killed", _, true, 0.0, true, 1.0);
	CreateConVar("titan_robotweapons_tier_base", "70",
		"Share of dropped weapons that are Base (#1656), next to the other two tiers; Legend weapons too", _, true, 0.0, true, 1000.0);
	CreateConVar("titan_robotweapons_tier_mythic", "20",
		"Share of dropped weapons that are Mythic: they carry the robot's attributes", _, true, 0.0, true, 1000.0);
	CreateConVar("titan_robotweapons_tier_exotic", "10",
		"Share of dropped weapons that are Exotic: also the robot's health, size and look", _, true, 0.0, true, 1000.0);
	g_cvLifetime = CreateConVar("titan_robotweapons_lifetime", "30",
		"Seconds a dropped robot weapon stays on the ground", _, true, 5.0, true, 300.0);
	g_cvLoadout = CreateConVar("titan_robotweapons_loadout", "1",
		"Custom weapons picked in the titan.tf loadout (#1349): 0 off, 1 on but in modes with their own weapons and matches, 2 on everywhere", _, true, 0.0, true, 2.0);
	Kinds_Start();
	Finds_Start();
	AutoExecConfig(true, "titan-robotweapons");

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bAttrib = LibraryExists("tf2attributes");
	Copies_Start();
	Lend_Start();
	Loadout_Start();
	Pvp_Start();
	Regive_Start();
	Drop_Start();
	Hold_Start();
	LetGo_Start();
	Own_Start();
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
		Loadout_OnApiGone();
	}
}

public void OnMapStart()
{
	Hold_Precache();
	Copies_Reset();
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
}

public void OnPluginEnd()
{
	Copies_ReportAll();
	Drop_ClearAll();
	RobotWeapons_LoseAll();
	Lend_Sync();
}

public void OnClientPutInServer(int client)
{
	Hold_OnPutInServer(client);
}

public void OnClientDisconnect(int client)
{
	Lend_OnOwnerGone(client);
	Lend_Forget(client);
	Hold_Forget(client);
	Loadout_Forget(client);
	Own_Forget(client);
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

/** The class in words for chat and the marker. */
void RobotWeapons_ClassName(int classType, char[] name, int maxlen)
{
	static const char names[10][] = {
		"", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer"
	};
	strcopy(name, maxlen, classType >= 1 && classType <= 9 ? names[classType] : "");
}
