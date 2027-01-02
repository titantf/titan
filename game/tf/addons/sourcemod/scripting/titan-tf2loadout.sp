// titan-tf2loadout — TF2 loadouts made on titan.tf (titantf/titan#1726).
// On titan.tf a player builds a loadout per class from every item in TF2:
// weapons with skins, Australium, killstreaks and Festivizers, hats with paint,
// styles and unusual effects, and a taunt, each in any quality. In the game they
// get it at each spawn and resupply, whatever is in their Steam backpack. A
// Strange weapon counts its kills on players (#1886): titan-maps asks here at each
// kill and sends it, the site keeps the count. What its Strange Parts count
// (robots, headshots, damage and more) is counted here (counts.sp, #1911), and a
// new rank is told as TF2 does.
//
// The order in a weapon slot: a Legend's weapon (titan-legends), a weapon kept
// from MvM (titan-robotweapons), the TF2 loadout, the player's own item. A slot
// in which they chose "use my own TF2 weapon" (!loadout, Weapons, #1851) gets no
// weapon of the TF2 loadout. The
// loadout's hats come first; the player's own stay when they share no place on
// the body with one of them, up to three hats in all.
//
// The items are plain TF2 items with TF2's own stats, made by the server. They
// never leave the server: they stay through a resupply and an upgrade of MvM
// (titan/keep-weapon, #7007), TF2 takes them away on a class change and on death
// like any other item, and a dropped one is removed. They
// are no Titan items either. x1000 stats (tf2x1000) and MvM upgrades
// (titan-mvm) go on them as on the player's own. Needs tf2attributes and
// tf_econ_data.
//
// Bots, bosses, giants and players with a robot's model keep what they have.
// A skin from !skins that is such a model (Horsemann, Skeleton) is no reason.
// Modes with their own weapons and matches give the hats and the taunt, but no
// weapons: the same list as for weapons kept from MvM (titan/loadout-off). In
// modes where players use their own weapons, such as Freak Fortress, the weapons
// come too, with the stats the mode gives the player's own (#7056): tf2x10 puts
// its list on them (titan/x10), saxton.sp the rules of Valve's Saxton Hale maps.
//
// A slot can be random (#2285): the player gets another item there at every
// spawn, from everything the class can wear or from their own selection. In MvM
// a random weapon stays from the first wave or upgrade on.
//
// The random loadout event (titan_tf2loadout_random, !randomloadout, #212) gives
// everyone of a class the same random weapons, and new ones every minute.
//
// Modules (titan-tf2loadout/*.sp): pure (rules, tested), fetch (the loadouts of
// each player, from the site; fetch_random their random slots), items (making
// one item), plan (what belongs in each slot), weapons (wrench: the swap keeps the sentry), hats, worn (what a player gets: chosen and random items;
// slots_pure its rules, worn_tell who hears of it), give (after a spawn or
// resupply; late: the loadout came after it; refused: why its weapons are off),
// counts (what Strange weapons count; kills and parts: when a Strange Part counts;
// counters: what an item counts by itself, counters_pure its rules, events when it does), menu
// (!tf2loadout, also in !loadout; menu_random the random slots), random (the event; random_players for one
// player, random_pure its rules, random_data its weapons), custom (custom weapons, #886; custom_pure reads one
// file, custom_menu picks one). The taunt is played
// by titan-cosmetics (taunt_loadout.sp), which asks here.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <dhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/ask-again>
#include <titan/version>
#include <titan/common/chat>
#include <titan/common/entity>
#include <titan/common/loading>
#include <titan/common/tf2>
#include <titan/found-weapon-rules>
#include <titan/giant>
#include <titan/keep-weapon>
#include <titan/letgo>
#include <titan/menu>
#include <titan/nopay>
#include <titan/skin-copy>
#undef REQUIRE_PLUGIN
#include <titan/api>
#include <titan/autoplay>
#include <titan/events/items>
#include <titan/gold-weapon>
#include <titan/modes>
#include <titan/mvm-upgrades>
#include <titan/own-weapon>
#include <titan/site>
#include <titan/stafftest>
#include <titan/tf2loadout>
#include <titan/x1000>
#include <titan/x10>
#include <tf2attributes>
#define REQUIRE_PLUGIN
#undef REQUIRE_EXTENSIONS
#include <clientprefs>
#define REQUIRE_EXTENSIONS

// tf_econ_data (vendored; no include in the repo): declared here, optional.
native bool TF2Econ_GetItemName(int defindex, char[] buffer, int maxlen);
native bool TF2Econ_GetLocalizedItemName(int defindex, char[] buffer, int maxlen);
native bool TF2Econ_GetItemClassName(int defindex, char[] buffer, int maxlen);
native bool TF2Econ_TranslateWeaponEntForClass(char[] buffer, int maxlen, TFClassType playerClass);
native int TF2Econ_GetItemEquipRegionMask(int defindex);
native int TF2Econ_GetItemEquipRegionGroupBits(int defindex);
native ArrayList TF2Econ_GetItemList(Function filter = INVALID_FUNCTION, any data = 0);
native int TF2Econ_TranslateAttributeNameToDefinitionIndex(const char[] name);

// Freak Fortress, only on its own maps.
native int FF2_GetBossIndex(int client);

#include "titan-tf2loadout/effects_data.sp"
#include "titan-tf2loadout/pure.sp"
#include "titan-tf2loadout/counters_pure.sp"
#include "titan-tf2loadout/random_data.sp"
#include "titan-tf2loadout/random_pure.sp"
#include "titan-tf2loadout/slots_pure.sp"
#include "titan-tf2loadout/custom_pure.sp"

ConVar g_cvEnabled;
bool g_bApi;
bool g_bAttrib;
bool g_bEcon;
GlobalForward g_hOnGiven;

#include "titan-tf2loadout/fetch.sp"
#include "titan-tf2loadout/fetch_random.sp"
#include "titan-tf2loadout/items.sp"
#include "titan-tf2loadout/plan.sp"
#include "titan-tf2loadout/weapons.sp"
#include "titan-tf2loadout/drops.sp"
#include "titan-tf2loadout/wrench.sp"
#include "titan-tf2loadout/counts.sp"
#include "titan-tf2loadout/kills.sp"
#include "titan-tf2loadout/parts.sp"
#include "titan-tf2loadout/counters.sp"
#include "titan-tf2loadout/events.sp"
#include "titan-tf2loadout/hats.sp"
#include "titan-tf2loadout/worn.sp"
#include "titan-tf2loadout/saxton.sp"
#include "titan-tf2loadout/give.sp"
#include "titan-tf2loadout/late.sp"
#include "titan-tf2loadout/refused.sp"
#include "titan-tf2loadout/worn_tell.sp"
#include "titan-tf2loadout/random.sp"
#include "titan-tf2loadout/random_players.sp"
#include "titan-tf2loadout/menu.sp"
#include "titan-tf2loadout/menu_random.sp"
#include "titan-tf2loadout/custom.sp"
#include "titan-tf2loadout/custom_menu.sp"

public Plugin myinfo =
{
	name = "Titan TF2 Loadouts",
	author = "Titan",
	description = "Weapons, hats and a taunt from the TF2 loadout a player made on titan.tf",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	MarkNativeAsOptional("TF2Econ_GetItemName");
	MarkNativeAsOptional("TF2Econ_GetLocalizedItemName");
	MarkNativeAsOptional("TF2Econ_GetItemClassName");
	MarkNativeAsOptional("TF2Econ_TranslateWeaponEntForClass");
	MarkNativeAsOptional("TF2Econ_GetItemEquipRegionMask");
	MarkNativeAsOptional("TF2Econ_GetItemEquipRegionGroupBits");
	MarkNativeAsOptional("TF2Econ_GetItemList");
	MarkNativeAsOptional("TF2Econ_TranslateAttributeNameToDefinitionIndex");
	MarkNativeAsOptional("FF2_GetBossIndex");
	CreateNative("TitanTf2Loadout_HasKillstreak", Native_HasKillstreak);
	CreateNative("TitanTf2Loadout_GetTauntSlot", Native_GetTauntSlot);
	CreateNative("TitanTf2Loadout_WeaponSlots", Native_WeaponSlots);
	CreateNative("TitanTf2Loadout_IsRandom", Native_IsRandom);
	CreateNative("TitanTf2Loadout_StrangeKill", Native_StrangeKill);
	CreateNative("TitanTf2Loadout_GiveCustom", Native_GiveCustom);
	Plan_MarkOptional();
	TitanOwnWeapon_MarkOptional();
	RegPluginLibrary("titan-tf2loadout");
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_cvEnabled = CreateConVar("titan_tf2loadout_enabled", "1",
		"TF2 loadouts made on titan.tf (#1726): 0 off, 1 on but no weapons in modes with their own and in matches, 2 on everywhere", _, true, 0.0, true, 2.0);
	Custom_CreateConVar();
	AutoExecConfig(true, "titan-tf2loadout");
	g_hOnGiven = new GlobalForward("TitanTf2Loadout_OnGiven", ET_Ignore, Param_Cell);

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bAttrib = LibraryExists("tf2attributes");
	g_bEcon = LibraryExists("tf_econ_data");
	LogMessage("titan-tf2loadout: menu sweep, the list stays open after a pick, a row opens the builder");
	LogMessage("titan-tf2loadout: taunt effects from our own list (#2041)");
	LogMessage("titan-tf2loadout: random slots, a new item at every spawn (#2285)");
	Worn_Start();
	Fetch_Start();
	Items_Start();
	Counts_Start();
	Kills_Start();
	Parts_Start();
	Events_Start();
	Give_Start();
	Wrench_Start();
	Menu_Start();
	Random_Start();
	Custom_Start();
}

public void OnPluginEnd()
{
	Random_Stop();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = true;
	}
	else if (StrEqual(name, "tf_econ_data"))
	{
		g_bEcon = true;
	}
	else if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Fetch_LoadAll();
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = false;
	}
	else if (StrEqual(name, "tf_econ_data"))
	{
		g_bEcon = false;
	}
	else if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
		Fetch_OnApiGone();
	}
}

/** Every map start, and a load in the middle of a map: the players are here already. */
public void OnConfigsExecuted()
{
	Fetch_LoadAll();
	Custom_Load();
}

/** Leaving, or the map ends: what they counted goes out while the site still has them on the server. */
public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	Counts_Flush(client);
}

public void OnMapEnd()
{
	Counts_Reset();
	Kills_Reset();
	Parts_Reset();
	Events_Reset();
	Fetch_Reset();
	Give_Reset();
	Random_Reset();
	Custom_Reset();
}

public void OnClientPutInServer(int client)
{
	Parts_OnClientPutInServer(client);
	Events_OnClientPutInServer(client);
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	Events_OnConditionAdded(client, condition);
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	Events_OnConditionRemoved(client, condition);
}

public void OnClientDisconnect(int client)
{
	Counts_Forget(client);
	Kills_Forget(client);
	Events_Forget(client);
	Fetch_Forget(client);
	Give_Forget(client);
	Random_Forget(client);
	Custom_Forget(client);
}

public void OnEntityCreated(int entity, const char[] classname)
{
	Weapons_OnEntityCreated(entity, classname);
	Parts_OnEntityCreated(entity, classname);
}

public void OnEntityDestroyed(int entity)
{
	Parts_OnEntityDestroyed(entity);
}

/** An upgrade bought at the station of MvM: random weapons stay as they are from then on (#2285). */
public void OnClientCommandKeyValues_Post(int client, KeyValues kv)
{
	char section[32];
	if (Tf2L_IsHuman(client) && kv.GetSectionName(section, sizeof(section)) && StrEqual(section, "MVM_Upgrade", false))
	{
		Worn_OnUpgraded(client);
	}
}

/** A player on the server, not a bot or SourceTV. */
bool Tf2L_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** Everything that makes the items is here. */
bool Tf2L_Ready()
{
	return g_cvEnabled.IntValue != 0 && g_bAttrib && g_bEcon;
}

/** Why loadout weapons are off now, PvpOff_None when they are on. titan_tf2loadout_enabled 2: on everywhere. */
PvpOff Tf2L_Off()
{
	if (g_cvEnabled.IntValue == 2)
	{
		return PvpOff_None;
	}
	char mode[64];
	Tf2L_Mode(mode, sizeof(mode));
	return Pvp_Tf2OffFor(Titan_IsMvM(), mode, Tf2L_IsOn("mp_tournament"), GameRules_GetProp("m_bPlayingMedieval") != 0, Tf2L_IsMeleeOnly());
}

/** Why custom weapons and the random event are off now, whatever titan_tf2loadout_enabled is: also where a TF2 loadout's weapons are on (#7056). */
PvpOff Tf2L_OffNow()
{
	char mode[64];
	Tf2L_Mode(mode, sizeof(mode));
	return Pvp_OffFor(Titan_IsMvM(), mode, Tf2L_IsOn("mp_tournament"), GameRules_GetProp("m_bPlayingMedieval") != 0, Tf2L_IsMeleeOnly());
}

/** The mode of this map (titan-modes), "" for none. */
void Tf2L_Mode(char[] mode, int maxlen)
{
	mode[0] = '\0';
	if (GetFeatureStatus(FeatureType_Native, "TitanMode_GetId") == FeatureStatus_Available)
	{
		TitanMode_GetId(mode, maxlen);
	}
}

static bool Tf2L_IsMeleeOnly()
{
	return Tf2L_IsOn("mp_stalemate_meleeonly") && GameRules_GetRoundState() == RoundState_Stalemate;
}

bool Tf2L_IsOn(const char[] convar)
{
	ConVar cv = FindConVar(convar);
	return cv != null && cv.BoolValue;
}

public any Native_HasKillstreak(Handle plugin, int params)
{
	return Weapons_HasKillstreak(GetNativeCell(1), GetNativeCell(2));
}

public any Native_StrangeKill(Handle plugin, int params)
{
	return Weapons_StrangeKill(GetNativeCell(1), GetNativeCell(2));
}

public any Native_WeaponSlots(Handle plugin, int params)
{
	return Give_WeaponSlots(GetNativeCell(1));
}

public any Native_GetTauntSlot(Handle plugin, int params)
{
	Tf2Item item;
	char effect[128];
	if (!Give_Taunt(GetNativeCell(1), GetNativeCell(2), item, effect, sizeof(effect)))
	{
		return false;
	}
	SetNativeCellRef(3, item.defindex);
	SetNativeString(4, effect, GetNativeCell(5));
	SetNativeString(6, item.titanTaunt, GetNativeCell(7));
	return true;
}
