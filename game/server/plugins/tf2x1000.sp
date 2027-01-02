/*
	TF2 x1000
	
	Current Developer: Wliu
	Original Developers: Isatis and Invisighost
	Config Updates: Mr. Blue and Ultimario
	
	Alliedmodders Thread: https://forums.alliedmods.net/showthread.php?p=2338136
	GitHub: https://github.com/50DKP/TF2x1000

	titan port (game/server/setup.sh TITAN_MODE=x1000, Dec 2026): runs without the TF2Items extension and the Updater
	plugin. Stats from configs/x1000.default.txt go on each weapon and wearable at post_inventory_application
	(tf2attributes), the Razorback is rebuilt with CreateEntityByName, and EquipWearable comes from
	gamedata/tf2.titan.txt. tf2attributes has no 64-bit support, so the server runs srcds_run (32-bit).
	tf2x1000_list names a list on top of the default, configs/x1000.<list>.txt (titantf/titan#1517: "mvm" on the MvM
	servers; #1924: "pvp" on the normal x1000 maps of the hub). Empty, as in Deathrun: the default only.
	tf2x1000_basehealth gives everyone extra health (#1924). It is off: no config sets it.
	TitanX1000_BoostWeapon (include/titan/x1000.inc, titantf/titan#1601) gives the stats to one weapon that a player got
	after that event: one picked up from a robot, a giant or a Legend. Its maths are tf2x1000/boost-pure.sp.
	Changes accepted on titan.tf (Balance Workshop, titantf/titan#1706) go over all these lists: tf2x1000/balance.sp.
	Where the numbers pass what TF2 can hold or send: tf2x1000/crits.sp, clips.sp and hurt.sp (#3433, #3434, #3435).
	Changes that no stat can make, such as stronger bleeding and health per head: tf2x1000/rework.sp
	(titantf/Weapon-Multipliers#4).
*/

#pragma semicolon 1

#include <sourcemod>
#include <sdktools>
#include <adminmenu>
#include <sdkhooks>
#include <tf2_stocks>
#include <tf2attributes>
#include <titan/skin-copy>
#include <titan/common/tag>
#undef REQUIRE_PLUGIN
#undef REQUIRE_EXTENSIONS
#include <titan/api> // optional: the weapon list of titan.tf (#1706)
#define REQUIRE_EXTENSIONS
#tryinclude <freak_fortress_2>
#tryinclude <saxtonhale>
#define REQUIRE_PLUGIN

#pragma newdecls required

#include "tf2x1000/boost-pure.sp"
#include "tf2x1000/limits-pure.sp"
#include "tf2x1000/rework-pure.sp"

#define PLUGIN_NAME			"Multiply a Weapon's Stats by 100"
#define PLUGIN_AUTHOR		"The TF2 x1000 group"
#define PLUGIN_VERSION		"1.7.5.1"
#define PLUGIN_CONTACT		"http://steamcommunity.com/group/tf2x1000/"
#define PLUGIN_DESCRIPTION	"It's in the name! Also known as TF2 x1000."


#define KUNAI_DAMAGE			210000
#define DALOKOH_MAXHEALTH		80000
#define DALOKOH_HEALTHPERSEC	15000
#define DALOKOH_LASTHEALTH		5000
#define MAX_CURRENCY			3000000
#define DUMPTRUCK_MODEL			"models/props_hydro/dumptruck.mdl"
#define DUMPTRUCK_EMPTY_MODEL	"models/props_hydro/dumptruck_empty.mdl"
#define TRUCK_RED_MODEL			"models/props_vehicles/pickup03.mdl"
#define TRUCK_BLU_MODEL			"models/props_vehicles/train_engine.mdl"
#define DUCK_MODEL				"models/workshop/player/items/pyro/eotl_ducky/eotl_bonus_duck.mdl"

static const float g_fBazaarRates[] =
{
	1650.0, //seconds for 0 heads
	820.5, //seconds for 1 head
	330.0, //seconds for 2 heads
	132.0, //seconds for 3 heads
	66.0, //seconds for 4 heads
	44.0, //seconds for 5 heads
	33.0 //seconds for 6+ heads
};

int buildingsDestroyed[MAXPLAYERS + 1];
int cabers[MAXPLAYERS + 1];
int dalokohsSeconds[MAXPLAYERS + 1];
int dalokohs[MAXPLAYERS + 1];
float dalokohsTimer[MAXPLAYERS + 1];
//int headsTaken[MAXPLAYERS + 1];
int amputatorHealing[MAXPLAYERS + 1];

bool aprilFools;
bool aprilFoolsOverride;
bool ff2Running;
bool hiddenRunning;
bool vshRunning;

bool hasCaber[MAXPLAYERS + 1];
bool hasManmelter[MAXPLAYERS + 1];
bool hasBazooka[MAXPLAYERS + 1];
bool takesHeads[MAXPLAYERS + 1];
bool chargingClassic[MAXPLAYERS + 1];
bool hasDied[MAXPLAYERS + 1]; // since the last time the player got their items

float chargeBegin[MAXPLAYERS + 1];
float buildingOffUntil[2049]; // by entity index: when a building that a charged Cow Mangler shot hit comes back on

Handle hudText;
Handle equipWearable;
StringMap itemInfoTrie;
TopMenu globalTopMenu;

char selectedMod[16] = "default";
bool namedListLoaded; // selectedMod comes from tf2x1000_list
int weaponsLoaded; // weapons in the file LoadFileIntoTrie read last
int boostedWeapons[2049]; // by entity index: the reference of a weapon that TitanX1000_BoostWeapon did, so a reused index is a new weapon

ConVar cvarBaseHealth;
ConVar cvarEnabled;
ConVar cvarGameDesc;
//ConVar cvarHeadCap;
ConVar cvarHeadScaling;
ConVar cvarHeadScalingCap;
ConVar cvarHealthCap;
ConVar cvarIncludeBots;
ConVar cvarList;
ConVar cvarCritsFJ;
ConVar cvarCritsDiamondback;
ConVar cvarCritsManmelter;
ConVar cvarZatoichiSheathThreshold;
ConVar cvarFeignDeathDuration;
ConVar cvarRandomizer; // of the Randomizer plugin; null on a server without it

// The website's lists over the config files (titantf/titan#1706).
#define BALANCE_DEFAULT  "x1000"
#define BALANCE_TOP      "x1000-mvm"
#define BALANCE_TOP_FILE "mvm"
#define BALANCE_OTHER      "x1000-pvp"
#define BALANCE_OTHER_FILE "pvp"
#include "tf2x1000/balance.sp"
#include "tf2x1000/crits.sp"
#include "tf2x1000/clips.sp"
#include "tf2x1000/hurt.sp"
#include "tf2x1000/rework.sp"

bool hasBaseHealth[MAXPLAYERS + 1]; // the player carries the health of tf2x1000_basehealth
float weaponHealth[MAXPLAYERS + 1]; // extra health of the weapons that the player's health was last filled or cut for

/** The default list is under every other one; the MvM or the normal x1000 list plays when tf2x1000_list names it. */
bool Balance_Plays(int slot)
{
	return cvarEnabled.BoolValue && (slot == 0 || StrEqual(selectedMod, balanceFiles[slot]));
}

void Balance_ReadFile(int slot)
{
	if(slot == 0)
	{
		LoadFileIntoTrie("default", "tf2x1000_base_items");
	}
	else
	{
		LoadFileIntoTrie(balanceFiles[slot]);
	}
}

public Plugin myinfo =
{
	name = PLUGIN_NAME,
	author = PLUGIN_AUTHOR,
	description = PLUGIN_DESCRIPTION,
	version = PLUGIN_VERSION,
	url = PLUGIN_CONTACT
}

/******************************************************************

Plugin Initialization

******************************************************************/

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int err_max)
{
	char gameFolder[8];
	GetGameFolderName(gameFolder, sizeof(gameFolder));

	if(StrContains(gameFolder, "tf") < 0)
	{
		strcopy(error, err_max, "This plugin can only run on Team Fortress 2... hence TF2x1000!");
		return APLRes_Failure;
	}

	// MarkNativeAsOptional("Steam_SetGameDescription");
	MarkNativeAsOptional("VSH_IsSaxtonHaleModeEnabled");
	MarkNativeAsOptional("VSH_GetSaxtonHaleUserId");
	MarkNativeAsOptional("FF2_IsFF2Enabled");
	MarkNativeAsOptional("FF2_GetBossCharge");
	MarkNativeAsOptional("FF2_GetBossIndex");
	MarkNativeAsOptional("FF2_GetBossTeam");
	MarkNativeAsOptional("FF2_SetBossCharge");
	Balance_MarkOptional();

	CreateNative("TitanX1000_BoostWeapon", Native_BoostWeapon);
	RegPluginLibrary("tf2x1000");

	return APLRes_Success;
}

public void OnPluginStart()
{
	CreateConVar("tf2x1000_version", PLUGIN_VERSION, "TF2x1000 version", FCVAR_SPONLY|FCVAR_REPLICATED|FCVAR_NOTIFY|FCVAR_DONTRECORD);

	balanceShown = CreateConVar("tf2x1000_lists", "", "The weapon lists in use and their versions (Balance Workshop), 0 for the config file. Set by the plugin.", FCVAR_DONTRECORD);
	cvarBaseHealth = CreateConVar("tf2x1000_basehealth", "0", "Health that everyone gets on top of the health of their class and weapons, from their next spawn on. 0: off.", FCVAR_DONTRECORD, true, 0.0, true, 200000.0);
	cvarCritsDiamondback = CreateConVar("tf2x1000_crits_diamondback", "1000", "Number of crits after successful sap with Diamondback equipped.", _, true, 0.0, false);
	cvarCritsFJ = CreateConVar("tf2x1000_crits_fj", "1000", "Number of crits after Frontier kill or for buildings. Half this for assists.", _, true, 0.0, false);
	cvarCritsManmelter = CreateConVar("tf2x1000_crits_manmelter", "1000", "Number of crits after Manmelter extinguishes player.", _, true, 0.0, false);
	cvarEnabled = CreateConVar("tf2x1000_enabled", "1", "Toggle TF2x1000. 0 = disable, 1 = enable", _, true, 0.0, true, 1.0);
	cvarGameDesc = CreateConVar("tf2x1000_gamedesc", "1", "Toggle setting game description. 0 = disable, 1 = enable.", _, true, 0.0, true, 1.0);
	//cvarHeadCap = CreateConVar("tf2x1000_headcap", "4000", "The number of heads before the wielder stops gaining health and speed bonuses", _, true, 4.0);
	cvarHeadScaling = CreateConVar("tf2x1000_headscaling", "1", "Enable any decapitation weapon (eyelander etc) to grow their head as they gain heads. 0 = off, 1 = on.", _, true, 0.0, true, 1.0);
	cvarHeadScalingCap = CreateConVar("tf2x1000_headscalingcap", "600.0", "The number of heads before head scaling stops growing their head. 6.0 = 24 heads.", _, true, 0.0, false);
	cvarHealthCap = CreateConVar("tf2x1000_healthcap", "210000", "The max health a player can have. -1 to disable.", _, true, -1.0, false);
	cvarIncludeBots = CreateConVar("tf2x1000_includebots", "0", "1 allows bots to receive TF2x1000 weapons, 0 disables this.", _, true, 0.0, true, 1.0);
	cvarList = CreateConVar("tf2x1000_list", "", "Weapon list on top of configs/x1000.default.txt: \"mvm\" reads configs/x1000.mvm.txt, \"pvp\" configs/x1000.pvp.txt. Empty: the default only.", FCVAR_DONTRECORD);
	cvarZatoichiSheathThreshold = CreateConVar("tf2x1000_zatoichi_sheath_threshold", "50000", "Minimum required health needed in order to sheath the Half-Zatoichi.  Damage will be 500 regardless.", _, true, 0.0);
	cvarFeignDeathDuration = FindConVar("tf_feign_death_duration");

	cvarEnabled.AddChangeHook(OnConVarChanged);
	cvarList.AddChangeHook(OnConVarChanged);

	AutoExecConfig(true, "plugin.tf2x1000");

	RegAdminCmd("sm_tf2x1000_disable", Command_Disable, ADMFLAG_CONVARS);
	RegAdminCmd("sm_tf2x1000_enable", Command_Enable, ADMFLAG_CONVARS);
	RegAdminCmd("sm_tf2x1000_getmod", Command_GetMod, ADMFLAG_GENERIC);
	RegAdminCmd("sm_tf2x1000_recache", Command_Recache, ADMFLAG_GENERIC);
	RegAdminCmd("sm_tf2x1000_setmod", Command_SetMod, ADMFLAG_CHEATS);
	RegAdminCmd("sm_tf2x1000_april_fools", Command_AprilFools, ADMFLAG_CHEATS);
	// The mod's credit is in !help (titan-players, "About x1000") and the docs, not on a chat timer.

	HookEvent("arena_win_panel", OnRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("player_builtobject", OnObjectBuilt, EventHookMode_Post);
	HookEvent("player_carryobject", OnObjectCarry, EventHookMode_Post);
	HookEvent("player_dropobject", OnObjectDrop, EventHookMode_Post);
	HookEvent("object_destroyed", OnObjectDestroyed, EventHookMode_Post);
	HookEvent("object_removed", OnObjectRemoved, EventHookMode_Post);
	HookEvent("player_healed", OnPlayerHealed, EventHookMode_Post);
	HookEvent("player_extinguished", OnPlayerExtinguished, EventHookMode_Post);
	HookEvent("player_death", OnPlayerDeath, EventHookMode_Post);
	HookEvent("post_inventory_application", OnPostInventoryApplication, EventHookMode_Post);
	HookEvent("teamplay_restart_round", OnRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("teamplay_win_panel", OnRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("round_end", OnRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("object_deflected", OnObjectDeflected, EventHookMode_Post);
	HookEvent("mvm_pickup_currency", OnPickupMVMCurrency, EventHookMode_Pre);

	Hurt_Start();

	HookUserMessage(GetUserMessageId("PlayerShieldBlocked"), OnPlayerShieldBlocked);

	Handle config = LoadGameConfigFile("tf2.titan");
	if(config == null)
	{
		SetFailState("Could not find gamedata/tf2.titan.txt (game/server/setup.sh installs it).");
	}

	StartPrepSDKCall(SDKCall_Player);
	PrepSDKCall_SetFromConf(config, SDKConf_Virtual, "CTFPlayer::EquipWearable");
	PrepSDKCall_AddParameter(SDKType_CBaseEntity, SDKPass_Pointer);
	equipWearable = EndPrepSDKCall();
	config.Close();

	if(equipWearable == null)
	{
		SetFailState("Failed to set up the EquipWearable call from gamedata/tf2.titan.txt.");
	}

	for(int client = 1; client <= MaxClients; client++)
	{
		if(IsValidClient(client) && IsClientInGame(client))
		{
			UpdateVariables(client);
		}
	}

	TopMenu topmenu = GetAdminTopMenu();
	if(LibraryExists("adminmenu") && topmenu != null)
	{
		OnAdminMenuReady(topmenu);
	}

	hudText = CreateHudSynchronizer();
	itemInfoTrie = CreateTrie();
}

public void OnConfigsExecuted()
{
	// Once for each map: looking for a setting that does not exist goes through all of TF2's, too slow for each spawn (#2834).
	cvarRandomizer = FindConVar("tf2items_rnd_enabled");
	if(!cvarEnabled.BoolValue)
	{
		return;
	}

	if(FindConVar("aw2_version") != null)
	{
		SetFailState("TF2x1000 is incompatible with Advanced Weaponiser.");
	}

	switch(LoadFileIntoTrie("default", "tf2x1000_base_items"))
	{
		case -1:
		{
			SetFailState("Could not find configs/x1000.default.txt. Aborting.");
		}
		case -2:
		{
			SetFailState("Your configs/x1000.default.txt seems to be corrupt. Aborting.");
		}
	}

	LoadNamedList();
}

/**
 * Loads the list of tf2x1000_list on top of the default (titantf/titan#1517). A weapon in it replaces its whole
 * default block, the others keep the default. April Fools and FF2/VSH pick their own list and win. A list that is
 * missing or corrupt leaves the default on.
 */
void LoadNamedList()
{
	if(!cvarEnabled.BoolValue || itemInfoTrie == null || aprilFools || ff2Running || vshRunning)
	{
		return;
	}

	char list[16];
	cvarList.GetString(list, sizeof(list));
	TrimString(list);
	if(!list[0] || StrEqual(list, "default"))
	{
		if(namedListLoaded)
		{
			namedListLoaded = false;
			selectedMod = "default";
			Balance_Show();
			LogMessage("x1000 list: the default only");
		}
		return;
	}

	itemInfoTrie.Clear(); // a weapon taken out of the list must not stay
	LoadFileIntoTrie("default", "tf2x1000_base_items");
	int result = LoadFileIntoTrie(list);
	if(result != 1)
	{
		namedListLoaded = false;
		selectedMod = "default";
		LogError("x1000 list \"%s\": configs/x1000.%s.txt %s, the default stays on", list, list, result == -1 ? "is missing" : "is corrupt (its first key must be the list's name)");
		return;
	}

	namedListLoaded = true;
	strcopy(selectedMod, sizeof(selectedMod), list);
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	LogMessage("x1000 list \"%s\" loaded: %d weapons on top of the default, map %s", list, weaponsLoaded, map);
}

public void OnConVarChanged(Handle convar, const char[] oldValue, const char[] newValue)
{
	if(convar == cvarList)
	{
		LoadNamedList();
		return;
	}

	if(convar == cvarEnabled)
	{
		if(cvarEnabled.BoolValue)
		{
			for(int client = 1; client <= MaxClients; client++)
			{
				if(IsValidClient(client))
				{
					ResetVariables(client);
					Crits_Reset(client);
					SDKHook(client, SDKHook_WeaponEquipPost, OnWeaponEquipPost);
					SDKHook(client, SDKHook_OnTakeDamage, OnTakeDamage);
					SDKHook(client, SDKHook_OnTakeDamagePost, OnTakeDamagePost);
					SDKHook(client, SDKHook_WeaponSwitch, OnWeaponSwitch);
				}
			}

			if(FindConVar("sm_hidden_enabled"))
			{
				hiddenRunning = FindConVar("sm_hidden_enabled").BoolValue;
			}
			else
			{
				hiddenRunning = false;
			}

			#if defined _FF2_included
			ff2Running = LibraryExists("freak_fortress_2") ? FF2_IsFF2Enabled() : false;
			#else
			ff2Running = false;
			#endif

			#if defined _VSH_included
			vshRunning = LibraryExists("saxtonhale") ? VSH_IsSaxtonHaleModeEnabled() : false;
			#else
			vshRunning = false;
			#endif

			itemInfoTrie.Clear();
			LoadFileIntoTrie("default", "tf2x1000_base_items");

			if(ff2Running || vshRunning)
			{
				selectedMod = "vshff2";
				LoadFileIntoTrie(selectedMod);
			}

			if(aprilFools)
			{
				selectedMod = "aprilfools";
				LoadFileIntoTrie(selectedMod);
			}

			LoadNamedList();
		}
		else
		{
			for(int client = 1; client <= MaxClients; client++)
			{
				if(IsValidClient(client))
				{
					ResetVariables(client);
					Crits_Reset(client);
					RemoveBaseHealth(client);
					SDKUnhook(client, SDKHook_WeaponEquipPost, OnWeaponEquipPost);
					SDKUnhook(client, SDKHook_OnTakeDamage, OnTakeDamage);
					SDKUnhook(client, SDKHook_OnTakeDamagePost, OnTakeDamagePost);
					SDKUnhook(client, SDKHook_GetMaxHealth, OnGetMaxHealth);
					SDKUnhook(client, SDKHook_WeaponSwitch, OnWeaponSwitch);
				}
			}
			itemInfoTrie.Clear();
		}
		SetGameDescription();
	}
}

void SetGameDescription()
{
	// char description[16];
	// GetGameDescription(description, sizeof(description));

	// if(cvarEnabled.BoolValue && cvarGameDesc.BoolValue && StrEqual(description, "Team Fortress"))
	// {
	// 	Format(description, sizeof(description), "TF2x1000 v%s", PLUGIN_VERSION);
	// 	Steam_SetGameDescription(description);
	// }
	// else if((!cvarEnabled.BoolValue || !cvarGameDesc.BoolValue) && StrContains(description, "TF2x1000 ") != -1)
	// {
	// 	Steam_SetGameDescription("Team Fortress");
	// }
}

public void OnAdminMenuReady(Handle topmenu)
{
	if(topmenu == globalTopMenu)
	{
		return;
	}

	globalTopMenu = TopMenu.FromHandle(topmenu);

	TopMenuObject player_commands = globalTopMenu.FindCategory(ADMINMENU_SERVERCOMMANDS);

	if(player_commands != INVALID_TOPMENUOBJECT)
	{
		globalTopMenu.AddItem("TF2x1000: Recache Weapons", AdminMenu_Recache, player_commands, "sm_tf2x1000_recache", ADMFLAG_GENERIC);
	}
}

int LoadFileIntoTrie(const char[] rawname, const char[] basename = "")
{
	char config[64];
	char weapon[64];
	char attribute[64];
	char value[64];
	BuildPath(Path_SM, config, sizeof(config), "configs/x1000.%s.txt", rawname);
	char tmpID[64];
	char finalbasename[32];
	int i;
	int weapons;

	strcopy(finalbasename, sizeof(finalbasename), StrEqual(basename, "") ? rawname : basename);

	KeyValues kv = CreateKeyValues(finalbasename);
	if(kv.ImportFromFile(config))
	{
		kv.GetSectionName(config, sizeof(config));
		if(StrEqual(config, finalbasename))
		{
			if(kv.GotoFirstSubKey())
			{
				do
				{
					i = 0;

					kv.GetSectionName(weapon, sizeof(weapon));
					if(kv.GotoFirstSubKey(false))
					{
						do
						{
							kv.GetSectionName(attribute, sizeof(attribute));
							Format(tmpID, sizeof(tmpID), "%s__%s_%i_name", rawname, weapon, i);
							itemInfoTrie.SetString(tmpID, attribute);

							kv.GetString(NULL_STRING, value, sizeof(value));
							Format(tmpID, sizeof(tmpID), "%s__%s_%i_val", rawname, weapon, i);
							itemInfoTrie.SetString(tmpID, value);

							i++;
						}
						while(kv.GotoNextKey(false));
						kv.GoBack();
					}

					Format(tmpID, sizeof(tmpID), "%s__%s_size", rawname, weapon);
					itemInfoTrie.SetValue(tmpID, i);
					weapons++;
				}
				while(kv.GotoNextKey());
				kv.GoBack();

				itemInfoTrie.SetValue(weapon, 1);
			}
		}
		else
		{
			kv.Close();
			return -2;
		}
	}
	else
	{
		kv.Close();
		return -1;
	}
	kv.Close();
	weaponsLoaded = weapons;
	Balance_FileRead(rawname);
	return 1;
}

/******************************************************************

SourceMod Admin Commands

******************************************************************/

public void AdminMenu_Recache(Handle topmenu, TopMenuAction action, TopMenuObject object_id, int param, char[] buffer, int maxlength)
{
	switch(action)
	{
		case TopMenuAction_DisplayOption:
		{
			Format(buffer, maxlength, "TF2x1000 Recache Weapons");
		}
		case TopMenuAction_SelectOption:
		{
			// A menu pick counts as a console command: the answer has to go to chat.
			ReplySource old = SetCmdReplySource(SM_REPLY_TO_CHAT);
			Command_Recache(param, 0);
			SetCmdReplySource(old);
		}
	}
}

public Action Command_Enable(int client, int args)
{
	if(!cvarEnabled.BoolValue)
	{
		ServerCommand("tf2x1000_enabled 1");
		LogAction(client, -1, "\"%L\" turned TF2x1000 on", client);
		ReplyToCommand(client, "[TF2x1000] Multiply A Weapon's Stats by 10 Plugin is now enabled.");
	}
	else
	{
		ReplyToCommand(client, "[TF2x1000] Multiply A Weapon's Stats by 10 Plugin is already enabled.");
	}
	return Plugin_Handled;
}

public Action Command_Disable(int client, int args)
{
	if(cvarEnabled.BoolValue)
	{
		ServerCommand("tf2x1000_enabled 0");
		LogAction(client, -1, "\"%L\" turned TF2x1000 off", client);
		ReplyToCommand(client, "[TF2x1000] Multiply A Weapon's Stats by 10 Plugin is now disabled.");
	}
	else
	{
		ReplyToCommand(client, "[TF2x1000] Multiply A Weapon's Stats by 10 Plugin is already disabled.");
	}
	return Plugin_Handled;
}

public Action Command_GetMod(int client, int args)
{
	if(!cvarEnabled.BoolValue)
	{
		ReplyToCommand(client, "[TF2x1000] The plugin is off on this map.");
	}
	else
	{
		ReplyToCommand(client, "[TF2x1000] This mod is loading primarily from configs/x1000.%s.txt.", selectedMod);
	}
	return Plugin_Handled;
}

public Action Command_Recache(int client, int args)
{
	if(!cvarEnabled.BoolValue)
	{
		ReplyToCommand(client, "[TF2x1000] The plugin is off on this map.");
	}
	else
	{
		switch(LoadFileIntoTrie("default", "tf2x1000_base_items"))
		{
			case -1:
			{
				ReplyToCommand(client, "[TF2x1000] Could not find configs/x1000.default.txt. Please check and try again.");
			}
			case -2:
			{
				ReplyToCommand(client, "[TF2x1000] Your configs/x1000.default.txt seems to be corrupt. Please check and try again.");
			}
			default:
			{
				LoadNamedList();
				LogAction(client, -1, "\"%L\" reloaded the TF2x1000 weapon list", client);
				ReplyToCommand(client, "[TF2x1000] Weapons recached.");
			}
		}
	}
	return Plugin_Handled;
}

public Action Command_SetMod(int client, int args)
{
	if(!cvarEnabled.BoolValue)
	{
		ReplyToCommand(client, "[TF2x1000] The plugin is off on this map.");
	}
	else
	{
		if(args != 1)
		{
			ReplyToCommand(client, "[TF2x1000] Please specify a mod name to load. Usage: sm_tf2x1000_setmod <name>");
			return Plugin_Handled;
		}

		int uselessVar;
		GetCmdArg(1, selectedMod, sizeof(selectedMod));

		if(!StrEqual(selectedMod, "default") && !itemInfoTrie.GetValue(selectedMod, uselessVar))
		{
			switch(LoadFileIntoTrie(selectedMod))
			{
				case -1:
				{
					ReplyToCommand(client, "[TF2x1000] Could not find configs/x1000.%s.txt. Please check and try again.", selectedMod);
					selectedMod = "default";
					return Plugin_Handled;
				}
				case -2:
				{
					ReplyToCommand(client, "[TF2x1000] Your configs/x1000.%s.txt seems to be corrupt: first line does not match filename.", selectedMod);
					selectedMod = "default";
					return Plugin_Handled;
				}
			}
		}

		LogAction(client, -1, "\"%L\" set the TF2x1000 weapon list to %s", client, selectedMod);
		if(!StrEqual(selectedMod, "default"))
		{
			ReplyToCommand(client, "[TF2x1000] Now loading from configs/x1000.%s.txt, defaulting to configs/x1000.default.txt.", selectedMod);
		}
		else
		{
			ReplyToCommand(client, "[TF2x1000] Now loading from configs/x1000.default.txt.");
		}
	}
	return Plugin_Handled;
}

public Action Command_AprilFools(int client, int args)
{
	if(aprilFools)
	{
		aprilFools = false;
		selectedMod = "default";
		LoadFileIntoTrie(selectedMod, "tf2x1000_base_items");
		LoadNamedList();
		ReplyToCommand(client, "[TF2x1000] April Fool's mode has been disabled!");
	}
	else
	{
		aprilFools = true;
		PrecacheModel(DUMPTRUCK_MODEL);
		PrecacheModel(DUMPTRUCK_EMPTY_MODEL);
		PrecacheModel(TRUCK_RED_MODEL);
		PrecacheModel(TRUCK_BLU_MODEL);
		PrecacheModel(DUCK_MODEL);
		PrecacheSound("ambient/bumper_car_quack1.wav");
		PrecacheSound("ambient/bumper_car_quack2.wav");
		PrecacheSound("ambient/bumper_car_quack3.wav");
		PrecacheSound("ambient/bumper_car_quack4.wav");
		PrecacheSound("ambient/bumper_car_quack5.wav");
		PrecacheSound("ambient/bumper_car_quack9.wav");
		PrecacheSound("ambient/bumper_car_quack11.wav");
		selectedMod = "aprilfools";
		LoadFileIntoTrie(selectedMod);
		ReplyToCommand(client, "[TF2x1000] April Fool's mode has been enabled!");
	}
	aprilFoolsOverride = true;
	LogAction(client, -1, "\"%L\" turned the TF2x1000 April Fools mode %s", client, aprilFools ? "on" : "off");
	return Plugin_Handled;
}

/******************************************************************

SourceMod Map/Library Events

******************************************************************/

public void OnAllPluginsLoaded()
{
	if(FindConVar("sm_hidden_enabled"))
	{
		hiddenRunning = FindConVar("sm_hidden_enabled").BoolValue;
	}
	else
	{
		hiddenRunning = false;
	}

	#if defined _FF2_included
	ff2Running = LibraryExists("freak_fortress_2") ? FF2_IsFF2Enabled() : false;
	#else
	ff2Running = false;
	#endif

	#if defined _VSH_included
	vshRunning = LibraryExists("saxtonhale") ? VSH_IsSaxtonHaleModeEnabled() : false;
	#else
	vshRunning = false;
	#endif

	if(ff2Running || vshRunning)
	{
		selectedMod = "vshff2";
		LoadFileIntoTrie(selectedMod);
	}

	if(aprilFools)
	{
		selectedMod = "aprilfools";
		LoadFileIntoTrie(selectedMod);
	}
}

public void OnLibraryAdded(const char[] name)
{
	if(StrEqual(name, "freak_fortress_2"))
	{
		#if defined _FF2_included
		ff2Running = FF2_IsFF2Enabled();
		#endif
	}
	else if(StrEqual(name, "saxtonhale"))
	{
		#if defined _VSH_included
		vshRunning = VSH_IsSaxtonHaleModeEnabled();
		#endif
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if(StrEqual(name, "freak_fortress_2"))
	{
		ff2Running = false;
	}
	else if(StrEqual(name, "saxtonhale"))
	{
		vshRunning = false;
	}
}

public void OnMapStart()
{
	if(cvarEnabled.BoolValue)
	{
		SetGameDescription();
		if(aprilFools)
		{
			PrecacheModel(DUMPTRUCK_MODEL);
			PrecacheModel(DUMPTRUCK_EMPTY_MODEL);
			PrecacheModel(TRUCK_RED_MODEL);
			PrecacheModel(TRUCK_BLU_MODEL);
			PrecacheModel(DUCK_MODEL);
			PrecacheSound("ambient/bumper_car_quack1.wav");
			PrecacheSound("ambient/bumper_car_quack2.wav");
			PrecacheSound("ambient/bumper_car_quack3.wav");
			PrecacheSound("ambient/bumper_car_quack4.wav");
			PrecacheSound("ambient/bumper_car_quack5.wav");
			PrecacheSound("ambient/bumper_car_quack9.wav");
			PrecacheSound("ambient/bumper_car_quack11.wav");
		}
	}
}

public void OnMapEnd()
{
	Balance_MapEnd();
	char description[16];
	GetGameDescription(description, sizeof(description));

	if(cvarEnabled.BoolValue && cvarGameDesc.BoolValue && StrContains(description, "TF2x1000 ") != -1)
	{
		// Steam_SetGameDescription("Team Fortress");
	}
}

/******************************************************************

Player Connect/Disconnect & Round End

******************************************************************/

public void OnClientPutInServer(int client)
{
	Rework_Join(client);
	hasBaseHealth[client] = false;
	weaponHealth[client] = 0.0;
	Crits_Reset(client);
	buildingsDestroyed[client] = 0;
	if(cvarEnabled.BoolValue)
	{
		ResetVariables(client);
		SDKHook(client, SDKHook_WeaponEquipPost, OnWeaponEquipPost);
		SDKHook(client, SDKHook_OnTakeDamage, OnTakeDamage);
		SDKHook(client, SDKHook_OnTakeDamagePost, OnTakeDamagePost);
		SDKHook(client, SDKHook_PreThink, OnPreThink);
		SDKHook(client, SDKHook_WeaponSwitch, OnWeaponSwitch);
	}
}

public void OnClientDisconnect(int client)
{
	if(cvarEnabled.BoolValue)
	{
		ResetVariables(client);
		SDKUnhook(client, SDKHook_WeaponEquipPost, OnWeaponEquipPost);
		SDKUnhook(client, SDKHook_OnTakeDamage, OnTakeDamage);
		SDKUnhook(client, SDKHook_OnTakeDamagePost, OnTakeDamagePost);
		SDKUnhook(client, SDKHook_PreThink, OnPreThink);
		SDKUnhook(client, SDKHook_WeaponSwitch, OnWeaponSwitch);
	}
}

public Action OnRoundEnd(Handle event, const char[] name, bool dontBroadcast)
{
	if(cvarEnabled.BoolValue)
	{
		for(int client = 1; client <= MaxClients; client++)
		{
			ResetVariables(client);
		}
	}
	return Plugin_Continue;
}

/******************************************************************

Gameplay: Event-Specific

******************************************************************/

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if(!cvarEnabled.BoolValue)
	{
		return;
	}

	int weapon = IsValidClient(client) ? GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") : -1;
	int index = IsValidEntity(weapon) ? GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") : -1;

	if(condition == TFCond_Zoomed && index == 402)  //Bazaar Bargain
	{
		chargeBegin[client] = GetGameTime();
		CreateTimer(0.0, Timer_BazaarCharge, GetClientUserId(client), TIMER_REPEAT|TIMER_FLAG_NO_MAPCHANGE);
	}

	if(condition == TFCond_Taunting)
	{
		Rework_Taunt(client);
	}

	if(condition == TFCond_Taunting && (index == 159 || index == 433) && !vshRunning && !ff2Running && !hiddenRunning)  //Dalokohs Bar, Fishcake
	{
		CreateTimer(1.0, Timer_Dalokohx1000, GetClientUserId(client), TIMER_REPEAT|TIMER_FLAG_NO_MAPCHANGE);
	}

	if(aprilFools && condition == TFCond_Charging && index == 327) // April Fools 2017: DEMOTRUCK TIME (Claidheamohmor)
	{
		// DEMOTRUCK
		SetVariantString(TF2_GetClientTeam(client) == TFTeam_Red ? TRUCK_RED_MODEL : TRUCK_BLU_MODEL);
		AcceptEntityInput(client, "SetCustomModel");
		SetEntProp(client, Prop_Send, "m_bUseClassAnimations", 1);

		// Third-person view (thanks to DarthNinja: https://forums.alliedmods.net/showthread.php?p=1694178)
		SetVariantInt(1);
		AcceptEntityInput(client, "SetForcedTauntCam");
	}
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	if(cvarEnabled.BoolValue)
	{
		int weapon = IsValidClient(client) ? GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") : -1;
		int index = IsValidEntity(weapon) ? GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") : -1;

		if(condition == TFCond_Zoomed && chargeBegin[client])
		{
			chargeBegin[client] = 0.0;
		}

		if(condition == TFCond_Taunting && dalokohsSeconds[client])
		{
			dalokohsSeconds[client] = 0;
		}

		if(aprilFools && condition == TFCond_Charging && index == 327) // Claidheamohmor
		{
			// Reset model
			SetVariantString("");
			AcceptEntityInput(client, "SetCustomModel");

			// First-person view (thanks to DarthNinja: https://forums.alliedmods.net/showthread.php?p=1694178)
			SetVariantInt(0);
			AcceptEntityInput(client, "SetForcedTauntCam");
		}
	}
}

public Action Timer_BazaarCharge(Handle hTimer, any userid)
{
	int client = GetClientOfUserId(userid);

	if(!IsValidClient(client) || !IsPlayerAlive(client) || !TF2_IsPlayerInCondition(client, TFCond_Zoomed))
	{
		return Plugin_Stop;
	}

	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	if(!IsValidEntity(weapon))
	{
		return Plugin_Stop;
	}

	int index = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	if(index != 402)  //Bazaar Bargain
	{
		return Plugin_Stop;
	}

	int heads = GetEntProp(client, Prop_Send, "m_iDecapitations");
	if(heads > sizeof(g_fBazaarRates) - 1)
	{
		heads = sizeof(g_fBazaarRates) - 1;
	}

	float charge = 150 * (GetGameTime() - chargeBegin[client]) / g_fBazaarRates[heads];
	if(charge > 150)
	{
		charge = 150.0;
	}

	SetEntPropFloat(weapon, Prop_Send, "m_flChargedDamage", charge);
	return Plugin_Continue;
}

public Action Timer_Dalokohx1000(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if(!IsValidClient(client) || !IsPlayerAlive(client) || !TF2_IsPlayerInCondition(client, TFCond_Taunting))
	{
		// dalokohsTimer runs on: OnPreThink ends the extra health when its 30 seconds are over (#4790)
		return Plugin_Stop;
	}

	int weapon = GetPlayerWeaponSlot(client, TFWeaponSlot_Secondary);
	if(!IsValidEntity(weapon))
	{
		return Plugin_Stop;
	}

	int index = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	if(index != 159 && index != 433)  //Dalokohs Bar, Fishcake
	{
		return Plugin_Stop;
	}

	weapon = GetPlayerWeaponSlot(client, TFWeaponSlot_Melee);
	if(!IsValidEntity(weapon))
	{
		return Plugin_Stop;
	}

	index = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");

	int health = GetClientHealth(client);
	int newHealth, maxHealth;
	if(index == 310)  //Warrior's Spirit
	{
		maxHealth = DALOKOH_MAXHEALTH - 200;  //Warrior's Spirit subtracts 200 health
	}
	else
	{
		maxHealth = DALOKOH_MAXHEALTH;
	}

	dalokohsSeconds[client]++;
	if(dalokohsSeconds[client] == 1)
	{
		if(!dalokohs[client])
		{
			dalokohs[client] = maxHealth;
			// A resupply can clear dalokohs with the hook still on: SDKHook would add a second one.
			SDKUnhook(client, SDKHook_GetMaxHealth, OnGetMaxHealth);
			SDKHook(client, SDKHook_GetMaxHealth, OnGetMaxHealth);
		}
		dalokohsTimer[client] = GetEngineTime() + 30.0;
		//TF2Attrib_SetByName(secondary, "hidden maxhealth non buffed", float(DALOKOH_MAXHEALTH - 300));  //Disabled due to Invasion crashes
	}
	else if(dalokohsSeconds[client] == 4)
	{
		newHealth = health + DALOKOH_LASTHEALTH;
		if(newHealth > maxHealth)
		{
			newHealth = maxHealth;
		}
		TF2_SetHealth(client, newHealth);
	}

	if(health < DALOKOH_MAXHEALTH && dalokohsSeconds[client] >= 1 && dalokohsSeconds[client] <= 3)
	{
		newHealth = dalokohsSeconds[client] == 3 ? health + DALOKOH_HEALTHPERSEC : health + DALOKOH_HEALTHPERSEC - 50;
		if(newHealth > maxHealth)
		{
			newHealth = maxHealth;
		}
		TF2_SetHealth(client, newHealth);
	}
	return Plugin_Continue;
}

public void OnGameFrame()
{
	for(int client = 1; client <= MaxClients; client++)
	{
		if(!IsValidClient(client))
		{
			continue;
		}
		Rework_Think(client, takesHeads[client]);
		if(!IsPlayerAlive(client))
		{
			continue;
		}

		if(takesHeads[client])
		{
			int heads = GetEntProp(client, Prop_Send, "m_iDecapitations");
			/*if(heads > cvarHeadCap.IntValue)
			{
				heads = cvarHeadCap.IntValue;
			}

			if(heads > 4)
			{
				float speed = GetEntPropFloat(client, Prop_Data, "m_flMaxspeed");
				if(heads != headsTaken[client] && !TF2_IsPlayerInCondition(client, TFCond_Charging))  //Don't change the speed if they're charging
				{
					speed += heads * 22.4;  //Speed increases by 22.4 each head
					if(speed > 520.0)  //520 is the max speed: don't go above it :P
					{
						speed = 520.0;
					}

					headsTaken[client] = heads;
					PrintToChatAll("[TF2x1000] New speed: %f", speed);
				}
				SetEntPropFloat(client, Prop_Data, "m_flMaxspeed", speed);
			}*/

			if(cvarHeadScaling.BoolValue)
			{
				float fPlayerHeadScale = 1.0 + heads / 4.0;
				if(fPlayerHeadScale <= (aprilFools ? 9999.0 : cvarHeadScalingCap.FloatValue))  //April Fool's 2015: Heads keep getting bigger!
				{
					SetEntPropFloat(client, Prop_Send, "m_flHeadScale", fPlayerHeadScale);
				}
				else
				{
					SetEntPropFloat(client, Prop_Send, "m_flHeadScale", cvarHeadScalingCap.FloatValue);
				}
			}
		}
	}
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if(!cvarEnabled.BoolValue || !IsValidClient(client) || !IsPlayerAlive(client))
	{
		return Plugin_Continue;
	}

	int activeWep = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	int index = IsValidEntity(activeWep) ? GetEntProp(activeWep, Prop_Send, "m_iItemDefinitionIndex") : -1;

	if(buttons & IN_ATTACK && index == 1098)  //Classic
	{
		chargingClassic[client] = true;
	}
	else
	{
		chargingClassic[client] = false;
	}

	if(index == 307)  //Ullapool Caber
	{
		int detonated = GetEntProp(activeWep, Prop_Send, "m_iDetonated");
		if(!detonated)
		{
			SetHudTextParams(0.0, 0.0, 0.5, 255, 255, 255, 255, 0, 0.1, 0.1, 0.2);
			ShowSyncHudText(client, hudText, "Cabers: %i", cabers[client]);
		}

		if(cabers[client] > 1 && detonated == 1)
		{
			SetEntProp(activeWep, Prop_Send, "m_iDetonated", 0);
			cabers[client]--;
		}
	}

	else if(index == 19 || index == 206 || index == 1007) //Grenade Launcher, Strange Grenade Launcher, Festive Grenade Launcher
	{
		if(GetEntProp(activeWep, Prop_Send, "m_iClip1") >= 10)
		{
			buttons &= ~IN_ATTACK;
		}
	}

	Crits_Think(client, hasManmelter[client], cvarCritsManmelter.IntValue);
	return Plugin_Continue;
}

public Action OnGetMaxHealth(int client, int &maxHealth)
{
	if(cvarEnabled.BoolValue)
	{
		if(dalokohs[client])
		{
			maxHealth = dalokohs[client];
			return Plugin_Changed;
		}

		/*int heads = GetEntProp(client, Prop_Send, "m_iDecapitations");
		if(heads > cvarHeadCap.IntValue)
		{
			heads = cvarHeadCap.IntValue;
		}

		if(heads > 4)
		{
			maxHealth = GetEntProp(client, Prop_Data, "m_iMaxHealth") + heads * 15;
			return Plugin_Changed;
		}*/
	}
	return Plugin_Continue;
}

public Action OnPlayerExtinguished(Handle event, const char[] name, bool dontBroadcast)
{
	if(cvarEnabled.BoolValue)
	{
		int healer = GetEventInt(event, "healer");  //NOTE: This IS the client index, unlike most events.  Not a typo!
		if(IsValidClient(healer))
		{
			int weapon = GetEntPropEnt(healer, Prop_Send, "m_hActiveWeapon");
			if(IsValidEntity(weapon))
			{
				char classname[64];
				GetEdictClassname(weapon, classname, sizeof(classname));
				if(StrEqual(classname, "tf_weapon_flamethrower") || StrEqual(classname, "tf_weapon_flaregun_revenge"))
				{
					int health = GetClientHealth(healer);
					int newhealth = health + 180;  //TF2 already adds 20 by default
					int max = GetEntProp(healer, Prop_Data, "m_iMaxHealth");
					if(newhealth <= max)
					{
						SetEntityHealth(healer, newhealth);
					}
					else if(health <= max)
					{
						SetEntityHealth(healer, max);
					}
				}
				/*else
				{
					char classname[64];
					GetEdictClassname(weapon, classname, sizeof(classname));
					if(StrEqual(classname, "tf_weapon_jar_milk") || StrEqual(classname, "tf_weapon_jar"))
					{
						SetEntProp(weapon, Prop_Data, "m_iClip2", GetEntProp(weapon, Prop_Data, "m_iClip2") + 2);
						SetEntProp(healer, Prop_Data, "m_iAmmo", 1, _, GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType"));
					}
				}*/
			}
		}
	}
	return Plugin_Continue;
}

public Action OnPlayerHealed(Handle event, const char[] name, bool dontBroadcast)
{
	if(!cvarEnabled.BoolValue)
	{
		return Plugin_Continue;
	}

	int healer = GetClientOfUserId(GetEventInt(event, "healer"));
	if(IsValidClient(healer))
	{
		int weapon = GetEntPropEnt(healer, Prop_Send, "m_hActiveWeapon");
		if(weapon == GetPlayerWeaponSlot(healer, TFWeaponSlot_Melee))
		{
			amputatorHealing[healer] += GetEventInt(event, "amount");
			if(amputatorHealing[healer] >= 49)  //From the TF2 wiki
			{
				amputatorHealing[healer] -= 49;
				int medigun=GetPlayerWeaponSlot(healer, TFWeaponSlot_Secondary);
				if(IsValidEntity(medigun))
				{
					char medigunClassname[64];
					GetEdictClassname(medigun, medigunClassname, sizeof(medigunClassname));
					if(StrEqual(medigunClassname, "tf_weapon_medigun"))
					{
						float uber = GetEntPropFloat(medigun, Prop_Send, "m_flChargeLevel");
						if(uber + 0.1 < 1.0)
						{
							//TF2 already adds 1% per 49 damage, so add 9 to that to make it x1000
							SetEntPropFloat(medigun, Prop_Send, "m_flChargeLevel", uber + 0.09);
						}
						else if(uber < 1.0)
						{
							SetEntPropFloat(medigun, Prop_Send, "m_flChargeLevel", 1.0);
						}
					}
				}
			}
		}
	}
	return Plugin_Continue;
}

public Action OnObjectDeflected(Handle event, const char[] name, bool dontBroadcast)
{
	#if defined _FF2_included
	if(cvarEnabled.BoolValue && ff2Running && !GetEventInt(event, "weaponid"))  //We only want a weaponid of 0 (a client)
	{
		// ownerid is the player who was airblasted, userid the Pyro who did it (#6409).
		int client = GetClientOfUserId(GetEventInt(event, "ownerid"));
		int pyro = GetClientOfUserId(GetEventInt(event, "userid"));
		if (client < 1 || pyro < 1)
		{
			return Plugin_Continue;
		}
		int boss = FF2_GetBossIndex(client);

		int weapon = GetEntPropEnt(pyro, Prop_Send, "m_hActiveWeapon");
		int index = IsValidEntity(weapon) ? GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") : -1;

		if(boss != -1 && (index == 40 || index == 1146)) //Backburner
		{
			float charge = FF2_GetBossCharge(boss, 0) + 63.0; //Work with FF2's deflect to set to 70 in total instead of 7
			if(charge > 100.0)
			{
				FF2_SetBossCharge(boss, 0, 100.0);
			}
			else
			{
				FF2_SetBossCharge(boss, 0, charge);
			}
		}
	}
	#endif
	return Plugin_Continue;
}

/**
 * Event parameters:
 * @param userid	Client userid
 * @param object	See TFObjectType
 * @param index		Entity index of the object built
 */
public Action OnObjectBuilt(Event event, const char[] name, bool dontBroadcast)
{
	if(cvarEnabled.BoolValue)
	{
		int index = event.GetInt("index");
		SDKHook(index, SDKHook_OnTakeDamage, OnTakeDamage_Object);

		int client = GetClientOfUserId(event.GetInt("userid"));
		TFObjectType building = view_as<TFObjectType>(event.GetInt("object"));
		int melee = client ? GetPlayerWeaponSlot(client, TFWeaponSlot_Melee) : -1; // -1: no melee weapon right now
		if(building == TFObject_Teleporter && melee != -1 && GetEntProp(melee, Prop_Send, "m_iItemDefinitionIndex") == 589) // Eureka Effect
		{
			SetEntProp(client, Prop_Data, "m_iAmmo", 200, 4, 3); // Building teleporters gives you max metal again!
		}

		if(aprilFools)
		{
			// Thanks to Pelipoika: https://forums.alliedmods.net/showthread.php?p=2031493
			if(building == TFObject_Dispenser)
			{
				SetEntPropFloat(index, Prop_Send, "m_flModelScale", 0.316);
			}
			else if(building == TFObject_Sentry)
			{
				if(GetEntProp(index, Prop_Send, "m_bMiniBuilding"))
				{
					SetEntPropFloat(index, Prop_Send, "m_flModelScale", 2.5);
				}
				else
				{
					SetEntPropFloat(index, Prop_Send, "m_flModelScale", 0.316);
				}
			}
		}
	}
	return Plugin_Continue;
}

public Action OnObjectCarry(Event event, const char[] name, bool dontBroadcast)
{
	// Thanks to Pelipoika: https://forums.alliedmods.net/showthread.php?p=2031493
	if(cvarEnabled.BoolValue && aprilFools)
	{
		int index = event.GetInt("index");
		TFObjectType building = view_as<TFObjectType>(event.GetInt("object"));
		if(building == TFObject_Dispenser)
		{
			SetEntPropFloat(index, Prop_Send, "m_flModelScale", 1.0);
		}
		else if(building == TFObject_Sentry)
		{
			if(GetEntProp(index, Prop_Send, "m_bMiniBuilding"))
			{
				SetEntPropFloat(index, Prop_Send, "m_flModelScale", 1.0);
			}
			else
			{
				SetEntPropFloat(index, Prop_Send, "m_flModelScale", 1.0);
			}
		}
	}
	return Plugin_Continue;
}

public Action OnObjectDrop(Event event, const char[] name, bool dontBroadcast)
{
	// Thanks to Pelipoika: https://forums.alliedmods.net/showthread.php?p=2031493
	if(cvarEnabled.BoolValue && aprilFools)
	{
		int index = event.GetInt("index");
		TFObjectType building = view_as<TFObjectType>(event.GetInt("object"));
		if(building == TFObject_Dispenser)
		{
			SetEntPropFloat(index, Prop_Send, "m_flModelScale", 0.316);
		}
		else if(building == TFObject_Sentry)
		{
			if(GetEntProp(index, Prop_Send, "m_bMiniBuilding"))
			{
				SetEntPropFloat(index, Prop_Send, "m_flModelScale", 2.5);
			}
			else
			{
				SetEntPropFloat(index, Prop_Send, "m_flModelScale", 0.316);
			}
		}
	}
	return Plugin_Continue;
}

/** Pays the kills of a lost sentry to its Engineer's Frontier Justice. TF2 says object_destroyed when an enemy did it, object_removed when the Engineer did. */
void Sentry_Lost(Handle event)
{
	int client = GetClientOfUserId(GetEventInt(event, "userid"));
	if(!IsValidClient(client) || view_as<TFObjectType>(GetEventInt(event, "objecttype")) != TFObject_Sentry)
	{
		return;
	}

	int crits = buildingsDestroyed[client];
	buildingsDestroyed[client] = 0; //They go with the sentry, whatever its Engineer holds now

	int weapon = GetPlayerWeaponSlot(client, TFWeaponSlot_Primary);
	if(crits != 0 && IsValidEntity(weapon) && WeaponHasAttribute(client, weapon, "mod sentry killed revenge"))
	{
		Crits_Give(client, crits);
	}
}

public Action OnObjectDestroyed(Handle event, const char[] name, bool dontBroadcast)
{
	if(!cvarEnabled.BoolValue)
	{
		return Plugin_Continue;
	}

	Sentry_Lost(event);

	int attacker = GetClientOfUserId(GetEventInt(event, "attacker"));
	int primary = IsValidClient(attacker) ? GetPlayerWeaponSlot(attacker, TFWeaponSlot_Primary) : -1; // 0: the world did it
	int critsDiamondback = cvarCritsDiamondback.IntValue;

	if(IsValidClient(attacker) && IsPlayerAlive(attacker) && critsDiamondback > 0 && IsValidEntity(primary) && WeaponHasAttribute(attacker, primary, "sapper kills collect crits"))
	{
		char weapon[32];
		GetEventString(event, "weapon", weapon, sizeof(weapon));

		if(StrContains(weapon, "sapper") != -1 || StrEqual(weapon, "recorder"))
		{
			Crits_Give(attacker, critsDiamondback - 1); // TF2 gave one
		}
	}

	SDKUnhook(GetEventInt(event, "index"), SDKHook_OnTakeDamage, OnTakeDamage_Object);
	return Plugin_Continue;
}

public Action OnObjectRemoved(Handle event, const char[] name, bool dontBroadcast)
{
	if(!cvarEnabled.BoolValue)
	{
		return Plugin_Continue;
	}

	Sentry_Lost(event);

	SDKUnhook(GetEventInt(event, "index"), SDKHook_OnTakeDamage, OnTakeDamage_Object);
	return Plugin_Continue;
}

public Action OnPickupMVMCurrency(Handle event, const char[] name, bool dontBroadcast)
{
	// titan: stock cash while x1000 is off (tf2x1000_enabled 0), as on Machine Attacks maps
	if(!cvarEnabled.BoolValue)
	{
		return Plugin_Continue;
	}

	int client = GetEventInt(event, "player");
	int dollars = GetEventInt(event, "currency");
	int newDollahs = 0;

	if(GetEntProp(client, Prop_Send, "m_nCurrency") < MAX_CURRENCY)
	{
		newDollahs = RoundToNearest(float(dollars) / 3.16);
	}

	SetEventInt(event, "currency", newDollahs);

	return Plugin_Continue;
}

public Action TF2_OnIsHolidayActive(TFHoliday holiday, bool &result)
{
	if(holiday == TFHoliday_AprilFools && !aprilFoolsOverride)
	{
		aprilFools = result;
		if(result)
		{
			PrecacheModel(DUMPTRUCK_MODEL);
			PrecacheModel(DUMPTRUCK_EMPTY_MODEL);
			PrecacheModel(TRUCK_RED_MODEL);
			PrecacheModel(TRUCK_BLU_MODEL);
			PrecacheModel(DUCK_MODEL);
			PrecacheSound("ambient/bumper_car_quack1.wav");
			PrecacheSound("ambient/bumper_car_quack2.wav");
			PrecacheSound("ambient/bumper_car_quack3.wav");
			PrecacheSound("ambient/bumper_car_quack4.wav");
			PrecacheSound("ambient/bumper_car_quack5.wav");
			PrecacheSound("ambient/bumper_car_quack9.wav");
			PrecacheSound("ambient/bumper_car_quack11.wav");
		}
	}
	return Plugin_Continue;
}

/******************************************************************

Gameplay: Damage and Death Only

******************************************************************/

public Action OnPlayerDeath(Handle event, const char[] name, bool dontBroadcast)
{
	if(!cvarEnabled.BoolValue)
	{
		return Plugin_Continue;
	}

	int client = GetClientOfUserId(GetEventInt(event, "userid"));
	hasDied[client] = true;
	int attacker = GetClientOfUserId(GetEventInt(event, "attacker"));
	int inflictor_entindex = GetEventInt(event, "inflictor_entindex");
	int activewep = IsValidClient(attacker) ? GetEntPropEnt(attacker, Prop_Send, "m_hActiveWeapon") : -1;
	int weaponid = IsValidEntity(activewep) ? GetEntProp(activewep, Prop_Send, "m_iItemDefinitionIndex") : -1;
	int customKill = GetEventInt(event, "customkill");

	if(aprilFools && weaponid == 356)  //April Fool's 2015: Kunai gives health on ALL kills
	{
		TF2_SetHealth(attacker, KUNAI_DAMAGE);
	}
	else if(weaponid == 317)
	{
		TF2_SpawnMedipack(client);
	}
	else if(customKill == TF_CUSTOM_BACKSTAB && !hiddenRunning)
	{
		if(weaponid == 356)
		{
			TF2_SetHealth(attacker, KUNAI_DAMAGE);
		}
		if(IsValidClient(attacker))
		{
			int primWep = GetPlayerWeaponSlot(attacker, TFWeaponSlot_Primary);
			if(IsValidEntity(primWep) && WeaponHasAttribute(attacker, primWep, "sapper kills collect crits"))
			{
				Crits_Give(attacker, cvarCritsDiamondback.IntValue - 1); // TF2 gave one
			}
		}
	}

	if(GetEventInt(event, "death_flags") & TF_DEATHFLAG_DEADRINGER)
	{
		TF2_AddCondition(client, TFCond_SpeedBuffAlly, cvarFeignDeathDuration.IntValue * 10.0);  //Speed boost * 10
	}

	if(IsValidEntity(inflictor_entindex))
	{
		char inflictorName[32];
		GetEdictClassname(inflictor_entindex, inflictorName, sizeof(inflictorName));

		if(StrContains(inflictorName, "sentry") >= 0)
		{
			int critsFJ = cvarCritsFJ.IntValue;

			if(GetEventInt(event, "assister") < 1)
			{
				buildingsDestroyed[attacker] = buildingsDestroyed[attacker] + critsFJ - 2;
			}
			else
			{
				buildingsDestroyed[attacker] = buildingsDestroyed[attacker] + RoundToNearest(critsFJ / 2.0) - 2;
			}
		}
	}

	if(dalokohs[client])
	{
		SDKUnhook(client, SDKHook_GetMaxHealth, OnGetMaxHealth);
		if(dalokohsTimer[client])
		{
			dalokohsTimer[client] = 0.0;
		}
	}

	if(aprilFools)
	{
		for(int i; i < GetRandomInt(10, 20); i++)
		{
			// Thanks to 404UserNotFound for portions of the following code
			// https://github.com/404UserNotFound/SpawnBonusDucks/blob/master/scripting/tf2_duckspawn.sp
			float position[3];
			GetClientAbsOrigin(client, position);
			position[0] += GetRandomFloat(-5.0, 5.0);
			position[1] += GetRandomFloat(-5.0, 5.0);
			position[2] += GetRandomFloat(-5.0, 5.0);

			float velocity[3];
			velocity[0] = GetRandomFloat(-50.0, 50.0);
			velocity[1] = GetRandomFloat(-50.0, 50.0);
			velocity[2] = GetRandomFloat(-50.0, 50.0);

			int duck = CreateEntityByName("tf_bonus_duck_pickup");
			SetEntityModel(duck, DUCK_MODEL);
			if(!GetRandomInt(0, 10)) // Quackston?
			{
				SetEntProp(duck, Prop_Send, "m_bSpecial", 1);
				SetEntProp(duck, Prop_Send, "m_nSkin", 21);
			}
			else
			{
				TFClassType class = TF2_GetPlayerClass(client);
				TFTeam team = TF2_GetClientTeam(client);
				switch(class)
				{
					case TFClass_Scout:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 3);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 12);
						}
					}
					case TFClass_Sniper:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 4);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 13);
						}
					}
					case TFClass_Soldier:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 5);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 14);
						}
					}
					case TFClass_DemoMan:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 6);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 15);
						}
					}
					case TFClass_Medic:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 7);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 16);
						}
					}
					case TFClass_Heavy:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 8);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 17);
						}
					}
					case TFClass_Pyro:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 9);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 18);
						}
					}
					case TFClass_Spy:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 10);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 19);
						}
					}
					case TFClass_Engineer:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 11);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 20);
						}
					}
				}
			}
			DispatchKeyValue(duck, "OnPlayerTouch", "!self,Kill,,0,-1");
			DispatchSpawn(duck);
			TeleportEntity(duck, position, NULL_VECTOR, velocity);
			CreateTimer(30.0, Timer_RemoveDuck, EntIndexToEntRef(duck), TIMER_FLAG_NO_MAPCHANGE);

			int random = GetRandomInt(1, 7);
			if(random == 6)
			{
				random = 9;
			}
			else if(random == 7)
			{
				random = 11;
			}

			char sound[PLATFORM_MAX_PATH];
			Format(sound, sizeof(sound), "ambient/bumper_car_quack%i.wav", random);
			EmitSoundToAll(sound, duck, _, _, _, _, _, _, position, _, true);
		}
	}

	ResetVariables(client);
	return Plugin_Continue;
}

int _medPackTraceFilteredEnt = 0;

void TF2_SpawnMedipack(int client, bool cmd = false)
{
	float fPlayerPosition[3];
	GetClientAbsOrigin(client, fPlayerPosition);

	if(fPlayerPosition[0] != 0.0 && fPlayerPosition[1] != 0.0 && fPlayerPosition[2] != 0.0)
	{
		fPlayerPosition[2] += 4;

		if(cmd)
		{
			float PlayerPosEx[3], PlayerAngle[3], PlayerPosAway[3];
			GetClientEyeAngles(client, PlayerAngle);
			PlayerPosEx[0] = Cosine((PlayerAngle[1]/180)*FLOAT_PI);
			PlayerPosEx[1] = Sine((PlayerAngle[1]/180)*FLOAT_PI);
			PlayerPosEx[2] = 0.0;
			ScaleVector(PlayerPosEx, 75.0);
			AddVectors(fPlayerPosition, PlayerPosEx, PlayerPosAway);

			_medPackTraceFilteredEnt = client;
			Handle TraceEx = TR_TraceRayFilterEx(fPlayerPosition, PlayerPosAway, MASK_SOLID, RayType_EndPoint, MedipackTraceFilter);
			TR_GetEndPosition(fPlayerPosition, TraceEx);
			TraceEx.Close();
		}

		float Direction[3];
		Direction[0] = fPlayerPosition[0];
		Direction[1] = fPlayerPosition[1];
		Direction[2] = fPlayerPosition[2]-1024;
		Handle Trace = TR_TraceRayFilterEx(fPlayerPosition, Direction, MASK_SOLID, RayType_EndPoint, MedipackTraceFilter);

		float MediPos[3];
		TR_GetEndPosition(MediPos, Trace);
		Trace.Close();
		MediPos[2] += 4;

		int Medipack = CreateEntityByName("item_healthkit_full");
		DispatchKeyValue(Medipack, "OnPlayerTouch", "!self,Kill,,0,-1");
		if(DispatchSpawn(Medipack))
		{
			SetEntProp(Medipack, Prop_Send, "m_iTeamNum", 0, 4);
			TeleportEntity(Medipack, MediPos, NULL_VECTOR, NULL_VECTOR);
			EmitSoundToAll("items/spawn_item.wav", Medipack, _, _, _, 0.75);
			// Only a pickup removed it: one nobody takes stayed until the round or map ended.
			CreateTimer(30.0, Timer_RemoveMedipack, EntIndexToEntRef(Medipack), TIMER_FLAG_NO_MAPCHANGE);
		}
	}
}

public Action Timer_RemoveMedipack(Handle timer, any medipackRef)
{
	int medipack = EntRefToEntIndex(medipackRef);
	if(medipack > MaxClients && IsValidEntity(medipack))
	{
		AcceptEntityInput(medipack, "Kill");
	}
	return Plugin_Continue;
}

public bool MedipackTraceFilter(int ent, int contentMask)
{
	return (ent != _medPackTraceFilteredEnt);
}

public void OnPreThink(int client)
{
	if(chargingClassic[client])
	{
		int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
		int index = IsValidEntity(weapon) ? GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") : -1;

		if(IsValidEntity(weapon) && index == 1098)  //Classic
		{
			SetEntPropFloat(weapon, Prop_Send, "m_flChargedDamage", GetEntPropFloat(weapon, Prop_Send, "m_flChargedDamage") * 10);
		}
	}

	if(dalokohsTimer[client] && GetEngineTime() >= dalokohsTimer[client])
	{
		dalokohs[client] = 0;
		dalokohsTimer[client] = 0.0;
		SDKUnhook(client, SDKHook_GetMaxHealth, OnGetMaxHealth);
	}
}

public Action OnTakeDamage(int client, int &attacker, int &inflictor, float &damage, int &damagetype, int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	if(!cvarEnabled.BoolValue)
	{
		return Plugin_Continue;
	}

	Rework_BleedStart(client, attacker, weapon, damagecustom);
	Action rework = Rework_Hit(client, attacker, weapon, damage, damagetype, damagecustom);
	if(rework != Plugin_Continue)
	{
		return rework;
	}

	char classname[64];
	if(!IsValidEntity(weapon) || !GetEdictClassname(weapon, classname, sizeof(classname)))
	{
		return Plugin_Continue;
	}
	bool cola = Rework_Cola(client, attacker, damage);
	/*if(damagecustom == TF_CUSTOM_CHARGE_IMPACT)
	{
		int heads = GetEntProp(client, Prop_Send, "m_iDecapitations");
		if(heads > cvarHeadCap.IntValue)
		{
			heads = cvarHeadCap.IntValue;
		}

		if(heads > 4)
		{
			Address attribute = TF2Attrib_GetByName(client, "charge impact damage increased");
			float damageIncrease = attribute ? TF2Attrib_GetValue(attribute) : 1.0;
			damage = damageIncrease * (heads * 10 + 50);  //50 being the base damage of the shield and 10 the default increase in damage per head
			PrintToChatAll("[TF2x1000] Damage is %f", damage);
			return Plugin_Changed;
		}
	}*/

	if(StrEqual(classname, "tf_weapon_bat_fish") && damagecustom != TF_CUSTOM_BLEEDING &&
		damagecustom != TF_CUSTOM_BURNING && damagecustom != TF_CUSTOM_BURNING_ARROW &&
		damagecustom != TF_CUSTOM_BURNING_FLARE && attacker != client && IsPlayerAlive(client))
	{
		float ang[3];
		GetClientEyeAngles(client, ang);
		ang[1] = ang[1] + 120.0;

		TeleportEntity(client, NULL_VECTOR, ang, NULL_VECTOR);
	}

	//Alien Isolation bonuses
	// The attacker is not always a player in game; GetPlayerWeaponSlot needs one
	bool validWeapon = attacker > 0 && attacker <= MaxClients && IsClientInGame(attacker)
		&& !StrContains(classname, "tf_weapon", false);
	if(validWeapon && GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") == 30474 &&
		TF2Attrib_GetByDefIndex(client, 694) &&
		TF2Attrib_GetByDefIndex(attacker, 695))
	{
		damage *= 10;
		return Plugin_Changed;
	}
	else if(validWeapon && weapon == GetPlayerWeaponSlot(attacker, TFWeaponSlot_Melee) &&
		TF2Attrib_GetByDefIndex(client, 696) &&
		TF2Attrib_GetByDefIndex(attacker, 693))
	{
		damage *= 10;
		return Plugin_Changed;
	}

	if(aprilFools)
	{
		for(int i; i < GetRandomInt(0, 3); i++)
		{
			// Thanks to 404UserNotFound for portions of the following code
			// https://github.com/404UserNotFound/SpawnBonusDucks/blob/master/scripting/tf2_duckspawn.sp
			float position[3];
			position[0] = damagePosition[0] + GetRandomFloat(-5.0, 5.0);
			position[1] = damagePosition[1] + GetRandomFloat(-5.0, 5.0);
			position[2] = damagePosition[2] + GetRandomFloat(-5.0, 5.0);

			float velocity[3];
			velocity[0] = GetRandomFloat(-50.0, 50.0);
			velocity[1] = GetRandomFloat(-50.0, 50.0);
			velocity[2] = GetRandomFloat(-50.0, 50.0);

			int duck = CreateEntityByName("tf_bonus_duck_pickup");
			SetEntityModel(duck, DUCK_MODEL);
			if(!GetRandomInt(0, 10)) // Quackston?
			{
				SetEntProp(duck, Prop_Send, "m_bSpecial", 1);
				SetEntProp(duck, Prop_Send, "m_nSkin", 21);
			}
			else
			{
				TFClassType class = TF2_GetPlayerClass(client);
				TFTeam team = TF2_GetClientTeam(client);
				switch(class)
				{
					case TFClass_Scout:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 3);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 12);
						}
					}
					case TFClass_Sniper:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 4);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 13);
						}
					}
					case TFClass_Soldier:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 5);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 14);
						}
					}
					case TFClass_DemoMan:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 6);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 15);
						}
					}
					case TFClass_Medic:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 7);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 16);
						}
					}
					case TFClass_Heavy:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 8);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 17);
						}
					}
					case TFClass_Pyro:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 9);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 18);
						}
					}
					case TFClass_Spy:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 10);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 19);
						}
					}
					case TFClass_Engineer:
					{
						if(team == TFTeam_Red)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 11);
						}
						else if(team == TFTeam_Blue)
						{
							SetEntProp(duck, Prop_Send, "m_nSkin", 20);
						}
					}
				}
			}
			DispatchKeyValue(duck, "OnPlayerTouch", "!self,Kill,,0,-1");
			DispatchSpawn(duck);
			TeleportEntity(duck, position, NULL_VECTOR, velocity);
			CreateTimer(30.0, Timer_RemoveDuck, EntIndexToEntRef(duck), TIMER_FLAG_NO_MAPCHANGE);

			int random = GetRandomInt(1, 7);
			if(random == 6)
			{
				random = 9;
			}
			else if(random == 7)
			{
				random = 11;
			}

			char sound[PLATFORM_MAX_PATH];
			Format(sound, sizeof(sound), "ambient/bumper_car_quack%i.wav", random);
			EmitSoundToAll(sound, duck, _, _, _, _, _, _, position, _, true);
		}
	}
	return cola ? Plugin_Changed : Plugin_Continue;
}

public void OnTakeDamagePost(int client, int attacker, int inflictor, float damage, int damagetype)
{
	if(!cvarEnabled.BoolValue)
	{
		return;
	}

	Rework_AfterHit(client, attacker);
	if(IsValidClient(client) && IsPlayerAlive(client) && !ShouldDisableWeapons(client))
	{
		CheckHealthCaps(client);
	}

	if(IsValidClient(attacker) && attacker != client && !ShouldDisableWeapons(attacker) && IsPlayerAlive(attacker))
	{
		CheckHealthCaps(attacker);
	}
}

#define BUILDING_OFF 40.0 // seconds: 4 x 10

public Action OnTakeDamage_Object(int building, int &attacker, int &inflictor, float &damage, int &damagetype, int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	if(cvarEnabled.BoolValue && IsValidEntity(building) && damagecustom == TF_CUSTOM_PLASMA_CHARGED)
	{
		buildingOffUntil[building] = GetGameTime() + BUILDING_OFF;
		CreateTimer(4.1, Timer_DisableBuilding, EntIndexToEntRef(building), TIMER_FLAG_NO_MAPCHANGE);  //Wait 4 seconds for the default disable to end, then set ours
		CreateTimer(BUILDING_OFF, Timer_EnableBuilding, EntIndexToEntRef(building), TIMER_FLAG_NO_MAPCHANGE);  //4 x 10 = 40
	}
	return Plugin_Continue;
}

public Action Timer_DisableBuilding(Handle timer, any buildingRef)
{
	int building = EntRefToEntIndex(buildingRef);
	if(IsValidEntity(building) && building > MaxClients)
	{
		SetEntProp(building, Prop_Send, "m_bDisabled", 1);
	}
	return Plugin_Continue;
}

/** A later hit has its own timer, and a building with a Sapper comes back when TF2 takes the Sapper off (#6376). */
public Action Timer_EnableBuilding(Handle timer, any buildingRef)
{
	int building = EntRefToEntIndex(buildingRef);
	if(IsValidEntity(building) && building > MaxClients)
	{
		if(GetGameTime() + 0.1 < buildingOffUntil[building] || GetEntProp(building, Prop_Send, "m_bHasSapper"))
		{
			return Plugin_Continue;
		}
		SetEntProp(building, Prop_Send, "m_bDisabled", 0);
	}
	return Plugin_Continue;
}

public Action OnWeaponSwitch(int client, int weapon)
{
	int activeWeapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	if(weapon == activeWeapon)  //TF2's bots do this in every frame: nothing is put away, so a katana costs nothing (#3970)
	{
		return Plugin_Continue;
	}
	if(cvarEnabled.BoolValue && IsValidClient(client) && IsValidEntity(activeWeapon))
	{
		char classname[64];
		GetEdictClassname(activeWeapon, classname, sizeof(classname));
		if(StrEqual(classname, "tf_weapon_katana") && !GetEntProp(activeWeapon, Prop_Send, "m_bIsBloody"))
		{
			int health = GetClientHealth(client);
			if(health - cvarZatoichiSheathThreshold.IntValue <= 0)
			{
				return Plugin_Handled;
			}
			else
			{
				SetEntityHealth(client, health - 450);  //50 + 450 = 500
			}
		}
	}
	return Plugin_Continue;
}

bool ShouldDisableWeapons(int client)
{
	//in case vsh/ff2 and other mods are running, disable x1000 effects and checks
	//this list may get extended as I check out more game mods

	#if defined _FF2_included
	if(ff2Running && FF2_GetBossTeam() == GetClientTeam(client))
	{
		return true;
	}
	#endif

	#if defined _VSH_included
	if(vshRunning && VSH_GetSaxtonHaleUserId() == GetClientUserId(client))
	{
		return true;
	}
	#endif

	return (hiddenRunning && TF2_GetClientTeam(client) == TFTeam_Blue);
}

void CheckHealthCaps(int client)
{
	if(!aprilFools)  //April Fool's 2015: Unlimited health!
	{
		int cap = cvarHealthCap.IntValue;
		if(cap > 0 && GetClientHealth(client) > cap)
		{
			TF2_SetHealth(client, cap);
		}
	}
}

public Action OnPlayerShieldBlocked(UserMsg msg_id, Handle bf, const int[] players, int playersNum, bool reliable, bool init)
{
	if(!cvarEnabled.BoolValue || playersNum < 2)
	{
		return Plugin_Continue;
	}

	int victim = players[0];
	int entity;
	while((entity = GetPlayerWeaponSlot_Wearable(victim, TFWeaponSlot_Secondary)) != -1)
	{
		TF2_RemoveWearable(victim, entity);
	}
	CreateTimer(3.0, Timer_RegenRazorback, GetClientUserId(victim), TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Continue;
}

/** Takes every Razorback off. TF2's own is a class of its own, GetPlayerWeaponSlot_Wearable does not see it. */
void Razorback_Remove(int client)
{
	static const char worn[][] = { "tf_wearable", "tf_wearable_razorback" };
	for(int i = 0; i < sizeof(worn); i++)
	{
		int entity = MaxClients + 1;
		while((entity = FindEntityByClassname2(entity, worn[i])) != -1)
		{
			if(GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex") == 57 && GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client
				&& !GetEntProp(entity, Prop_Send, "m_bDisguiseWearable"))
			{
				TF2_RemoveWearable(client, entity);
			}
		}
	}
}

public Action Timer_RegenRazorback(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if(!IsValidClient(client) || !IsPlayerAlive(client) || TF2_GetPlayerClass(client) != TFClass_Sniper)
	{
		return Plugin_Continue;
	}
	Razorback_Remove(client);
	if(IsValidEntity(GetPlayerWeaponSlot(client, TFWeaponSlot_Secondary)) || GetPlayerWeaponSlot_Wearable(client, TFWeaponSlot_Secondary) != -1)
	{
		return Plugin_Continue;  //Another weapon has its place now
	}

	int entity = CreateEntityByName("tf_wearable_razorback");
	if(entity == -1)
	{
		entity = CreateEntityByName("tf_wearable");
	}
	if(entity == -1)
	{
		return Plugin_Continue;
	}
	SetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex", 57);  //Razorback
	SetEntProp(entity, Prop_Send, "m_bInitialized", 1);
	SetEntProp(entity, Prop_Send, "m_iEntityLevel", 10);
	SetEntProp(entity, Prop_Send, "m_iEntityQuality", 6);
	SetEntProp(entity, Prop_Send, "m_bValidatedAttachedEntity", 1);
	DispatchSpawn(entity);
	SDKCall(equipWearable, client, entity);
	TF2Attrib_SetByDefIndex(entity, 52, 1.0);  //Block one backstab attempt
	ApplyItemStats(client, entity);
	return Plugin_Continue;
}

/******************************************************************

Gameplay: Player & Item Spawn

******************************************************************/

// The player's weapons and wearables, after the game gave them (replaces TF2Items_OnGiveNamedItem_Post).
// The gold copies of the Golden skin are no gear: they get no stats (titantf/titan#1594).
void ApplyAllItemStats(int client)
{
	for(int slot; slot <= 5; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if(weapon > MaxClients && IsValidEntity(weapon) && !IsBoosted(weapon))
		{
			ApplyItemStats(client, weapon);
		}
	}
	int entity = -1;
	while((entity = FindEntityByClassname(entity, "tf_wearable*")) != -1)
	{
		if(GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client && !TitanSkinCopy_Is(entity))
		{
			ApplyItemStats(client, entity);
		}
	}
}

/**
 * Health for everyone, from tf2x1000_basehealth (titantf/titan#1924), as a stat on the player: the game adds it to
 * the class and the weapons. Timer_FixClips fills it up. While the setting is 0 no player is touched.
 */
void ApplyBaseHealth(int client)
{
	int health = cvarBaseHealth.IntValue;
	if(health <= 0 || (!cvarIncludeBots.BoolValue && IsFakeClient(client)) || ShouldDisableWeapons(client))
	{
		RemoveBaseHealth(client);
		return;
	}
	TF2Attrib_SetByName(client, "max health additive bonus", float(health));
	hasBaseHealth[client] = true;
}

void RemoveBaseHealth(int client)
{
	if(hasBaseHealth[client])
	{
		hasBaseHealth[client] = false;
		TF2Attrib_RemoveByName(client, "max health additive bonus");
	}
}

/**
 * The extra health of a weapon goes with the weapon (titantf/titan#2080). A spawn and a locker fill the health up for
 * the weapons of that moment. A weapon that comes later, from the Titan loadout or from the ground, does not change the
 * health, so the 250,000 of the Shortstop stayed on a Scout with a Force-A-Nature. Normal x1000 maps only.
 */
public void OnWeaponEquipPost(int client, int weapon)
{
	if(cvarEnabled.BoolValue && StrEqual(selectedMod, BALANCE_OTHER_FILE))
	{
		// By then the old weapon is gone, the new one has its stats and the game has counted the most health again
		CreateTimer(0.3, Timer_CutWeaponHealth, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_CutWeaponHealth(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if(!cvarEnabled.BoolValue || !IsValidClient(client) || !IsPlayerAlive(client))
	{
		return Plugin_Stop;
	}
	float health = GetWeaponHealth(client);
	if(health < weaponHealth[client])
	{
		int most = GetEntProp(GetPlayerResourceEntity(), Prop_Send, "m_iMaxHealth", _, client);
		if(most > 0 && GetClientHealth(client) > most)
		{
			TF2_SetHealth(client, most);
		}
	}
	weaponHealth[client] = health;
	return Plugin_Stop;
}

float GetWeaponHealth(int client)
{
	float health;
	for(int slot; slot <= 5; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		Address stat = weapon > MaxClients ? TF2Attrib_GetByName(weapon, "max health additive bonus") : Address_Null;
		if(stat != Address_Null)
		{
			health += TF2Attrib_GetValue(stat);
		}
	}
	return health;
}

// A weapon of the player's own backpack has an id; one that a plugin or the server made has none.
bool IsOwnItem(int entity)
{
	int high = GetEntProp(entity, Prop_Send, "m_iItemIDHigh");
	int low = GetEntProp(entity, Prop_Send, "m_iItemIDLow");
	return (high != 0 || low != 0) && (high != -1 || low != -1);
}

void ApplyItemStats(int client, int entityIndex)
{
	if(!HasEntProp(entityIndex, Prop_Send, "m_iItemDefinitionIndex"))
	{
		return;
	}
	char classname[64];
	GetEntityClassname(entityIndex, classname, sizeof(classname));
	if(StrEqual(classname, "tf_wearable_razorback"))
	{
		classname = "tf_wearable";
	}
	int itemDefinitionIndex = GetEntProp(entityIndex, Prop_Send, "m_iItemDefinitionIndex");
	int itemQuality = GetEntProp(entityIndex, Prop_Send, "m_iEntityQuality");

	if(!cvarEnabled.BoolValue
	|| (!cvarIncludeBots.BoolValue && IsFakeClient(client))
	|| ShouldDisableWeapons(client)
	|| !isCompatibleItem(classname, itemDefinitionIndex)
	|| (itemQuality == 5 && itemDefinitionIndex != 266 && !IsOwnItem(entityIndex)) // the player's own Unusual weapon counts
	|| itemQuality == 8 || itemQuality == 10)
	{
		return;
	}

	int size = 0;

	char attribName[64], listedName[64];
	char attribValue[8];
	char modToUse[16];

	if(!FindItemStats(classname, itemDefinitionIndex, modToUse, sizeof(modToUse), size))
	{
		return;
	}

	for(int i; i < size; i++)
	{
		GetItemStat(modToUse, classname, itemDefinitionIndex, i, attribName, sizeof(attribName), attribValue, sizeof(attribValue));

		if(StrEqual(attribValue, "remove"))
		{
			TF2Attrib_RemoveByName(entityIndex, attribName);
		}
		else
		{
			TF2Attrib_SetByName(entityIndex, attribName, StringToFloat(attribValue));
		}

		// A shotgun is an Engineer's primary and a secondary of the others; a list has one of the two (#4028)
		if(Limits_ShotgunAmmo(classname, TF2_GetPlayerClass(client) == TFClass_Engineer, attribName, listedName, sizeof(listedName)))
		{
			TF2Attrib_RemoveByName(entityIndex, listedName);
			TF2Attrib_SetByName(entityIndex, attribName, StringToFloat(attribValue));
		}
	}
}

// The list with this item, and how many stats it has there: the map's list before the default one, the item before its class.
bool FindItemStats(const char[] classname, int itemDefinitionIndex, char[] modToUse, int maxlen, int &size)
{
	char tmpID[64];
	for(int list; list < 2; list++)
	{
		if(list == 0)
		{
			strcopy(modToUse, maxlen, selectedMod);
		}
		else
		{
			strcopy(modToUse, maxlen, "default");
		}

		Format(tmpID, sizeof(tmpID), "%s__%i_size", modToUse, itemDefinitionIndex);
		if(itemInfoTrie.GetValue(tmpID, size))
		{
			return true;
		}

		Format(tmpID, sizeof(tmpID), "%s__%s_size", modToUse, classname);
		if(itemInfoTrie.GetValue(tmpID, size))
		{
			return true;
		}
	}
	return false;
}

void GetItemStat(const char[] modToUse, const char[] classname, int itemDefinitionIndex, int i, char[] attribName, int nameLength, char[] attribValue, int valueLength)
{
	char tmpID[64];
	Format(tmpID, sizeof(tmpID), "%s__%i_%i_name", modToUse, itemDefinitionIndex, i);
	if(itemInfoTrie.GetString(tmpID, attribName, nameLength))
	{
		Format(tmpID, sizeof(tmpID), "%s__%i_%i_val", modToUse, itemDefinitionIndex, i);
		itemInfoTrie.GetString(tmpID, attribValue, valueLength);
	}
	else //Use the weapon classname as the backup
	{
		Format(tmpID, sizeof(tmpID), "%s__%s_%i_name", modToUse, classname, i);
		itemInfoTrie.GetString(tmpID, attribName, nameLength);

		Format(tmpID, sizeof(tmpID), "%s__%s_%i_val", modToUse, classname, i);
		itemInfoTrie.GetString(tmpID, attribValue, valueLength);
	}
}

/******************************************************************

Gameplay: A Weapon Picked Up In The Fight (titantf/titan#1601)

******************************************************************/

// native bool TitanX1000_BoostWeapon(int client, int weapon);
public any Native_BoostWeapon(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	int weapon = EntRefToEntIndex(GetNativeCell(2));

	// IsValidClient is false for a robot, whatever tf2x1000_includebots says
	if(!cvarEnabled.BoolValue || !IsValidClient(client) || ShouldDisableWeapons(client)
	|| weapon <= MaxClients || !IsValidEntity(weapon) || IsBoosted(weapon)
	|| !HasEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex")
	|| GetEntPropEnt(weapon, Prop_Send, "m_hOwnerEntity") != client)
	{
		return false;
	}
	return BoostWeapon(client, weapon);
}

// Did a picked-up weapon get its stats already? Upgrades the player bought may be on it: nothing here touches it again.
bool IsBoosted(int weapon)
{
	return weapon > MaxClients && weapon < sizeof(boostedWeapons) && boostedWeapons[weapon] == EntIndexToEntRef(weapon);
}

bool BoostWeapon(int client, int weapon)
{
	char classname[64];
	GetEntityClassname(weapon, classname, sizeof(classname));
	int itemDefinitionIndex = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	char modToUse[16];
	int size;
	if(weapon >= sizeof(boostedWeapons) || !isCompatibleItem(classname, itemDefinitionIndex)
	|| !FindItemStats(classname, itemDefinitionIndex, modToUse, sizeof(modToUse), size))
	{
		return false;
	}
	boostedWeapons[weapon] = EntIndexToEntRef(weapon);

	// What the item has without its robot
	int ids[16];
	float values[16];
	int count = TF2Attrib_GetStaticAttribs(itemDefinitionIndex, ids, values);
	if(count > sizeof(ids))
	{
		count = sizeof(ids);
	}

	// Damage, attack speed and clip are products of several stats: the item's, what the weapon has now, and what the list alone gives
	float item[BoostPart_Count];
	float own[BoostPart_Count];
	float list[BoostPart_Count];
	char attribName[64];
	bool has;
	for(int part; part < BoostPart_Count; part++)
	{
		Boost_PartName(part, attribName, sizeof(attribName));
		own[part] = GetWeaponStat(weapon, attribName, 1.0, ids, values, count, item[part], has);
		list[part] = item[part];
	}

	bool listDamage;
	char attribValue[8];
	for(int i; i < size; i++)
	{
		GetItemStat(modToUse, classname, itemDefinitionIndex, i, attribName, sizeof(attribName), attribValue, sizeof(attribValue));
		if(StrEqual(attribValue, "remove"))
		{
			continue; // the weapon keeps what it has
		}
		float value = StringToFloat(attribValue);

		int part = Boost_PartOf(attribName);
		if(part != -1)
		{
			list[part] = value;
			if(part <= BoostPart_DamageLess)
			{
				listDamage = true;
				continue; // BoostDamage
			}
		}

		char listedName[64];
		Limits_ShotgunAmmo(classname, TF2_GetPlayerClass(client) == TFClass_Engineer, attribName, listedName, sizeof(listedName));

		BoostStat stat = Boost_StatOf(attribName);
		float normal;
		float now = GetWeaponStat(weapon, attribName, Boost_None(stat), ids, values, count, normal, has);
		if(Boost_TakesList(stat, now, has, value))
		{
			TF2Attrib_SetByName(weapon, attribName, value);
			if(part != -1)
			{
				own[part] = value;
			}
		}
	}

	float before = own[BoostPart_Factor] * own[BoostPart_Damage] * own[BoostPart_DamageLess];
	float after = before;
	int row = Boost_WeaponOf(classname);
	if(listDamage || row != -1)
	{
		after = BoostDamage(weapon, row, before, item, own, list);
	}

	BoostClip(weapon, item, own);

	// What UpdateVariables starts over is of the player's other weapons
	int cabersLeft = cabers[client];
	int dalokohsHealth = dalokohs[client];
	UpdateVariables(client);
	dalokohs[client] = dalokohsHealth;
	if(hasCaber[client] && itemDefinitionIndex != 307)
	{
		cabers[client] = cabersLeft;
	}
	TF2_AddCondition(client, TFCond_SpeedBuffAlly, 0.01); //recalc speed

	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	LogMessage("x1000 boost: %s item %d, map %s, damage x%.2f to x%.2f", classname, itemDefinitionIndex, map, before, after);
	return true;
}

// The value of an attribute on a weapon: what it got (`has`), else what its item always has (`item`), else `none`.
float GetWeaponStat(int weapon, char[] attribName, float none, const int[] ids, const float[] values, int count, float &item, bool &has)
{
	item = none;
	Address attribute = TF2Attrib_GetByName(weapon, attribName);
	has = attribute != Address_Null;
	if(!has)
	{
		// Only an attribute on a weapon tells its number, which the item's are listed by
		TF2Attrib_SetByName(weapon, attribName, none);
		attribute = TF2Attrib_GetByName(weapon, attribName);
		if(attribute == Address_Null)
		{
			return none;
		}
	}

	float value = TF2Attrib_GetValue(attribute);
	int id = TF2Attrib_GetDefIndex(attribute);
	for(int i; i < count; i++)
	{
		if(ids[i] == id)
		{
			item = values[i];
		}
	}
	if(!has)
	{
		TF2Attrib_RemoveByName(weapon, attribName);
		value = item;
	}
	return value;
}

// The list's damage times what the robot added, within the limits. It goes in the list's own attribute, as on the player's
// weapons: "damage bonus" is the one the upgrade station raises, so it is free for that.
float BoostDamage(int weapon, int row, float before, const float item[BoostPart_Count], const float own[BoostPart_Count], const float list[BoostPart_Count])
{
	float normal = item[BoostPart_Damage] * item[BoostPart_DamageLess];
	float robot = own[BoostPart_Damage] * own[BoostPart_DamageLess];
	if(normal > 0.0)
	{
		robot /= normal;
	}
	float listFactor = list[BoostPart_Factor] * list[BoostPart_Damage] * list[BoostPart_DamageLess];
	float factor = Boost_Cap(row, Boost_Combine(listFactor, before, robot),
		own[BoostPart_Rate] * own[BoostPart_RateHidden] * own[BoostPart_RateMore], own[BoostPart_Bullets],
		listFactor, list[BoostPart_Rate] * list[BoostPart_RateHidden] * list[BoostPart_RateMore], list[BoostPart_Bullets]);

	if(normal > 0.0)
	{
		TF2Attrib_RemoveByName(weapon, "damage bonus");
		TF2Attrib_RemoveByName(weapon, "damage penalty");
	}
	else
	{
		normal = 1.0;
		TF2Attrib_SetByName(weapon, "damage bonus", 1.0);
		TF2Attrib_SetByName(weapon, "damage penalty", 1.0);
	}
	TF2Attrib_SetByName(weapon, "damage bonus HIDDEN", factor / normal);
	return factor;
}

// The clip was filled when the weapon was made, for its item: fill it for the clip it has now.
void BoostClip(int weapon, const float item[BoostPart_Count], const float own[BoostPart_Count])
{
	if(!HasEntProp(weapon, Prop_Data, "m_iClip1"))
	{
		return;
	}
	int clip = GetEntProp(weapon, Prop_Data, "m_iClip1");
	if(clip <= 0)
	{
		return; // none, or one that is loaded while firing
	}

	Address attribute = TF2Attrib_GetByName(weapon, "mod max primary clip override");
	float normal = item[BoostPart_Clip] * item[BoostPart_ClipLess] * item[BoostPart_ClipHidden];
	float factor = own[BoostPart_Clip] * own[BoostPart_ClipLess] * own[BoostPart_ClipHidden];
	if(TF2Attrib_GetByName(weapon, "can overload") != Address_Null)
	{
		clip = 0;
	}
	else if(attribute != Address_Null && TF2Attrib_GetValue(attribute) > 0.0)
	{
		clip = RoundToNearest(TF2Attrib_GetValue(attribute));
	}
	else if(normal > 0.0 && factor > 0.0)
	{
		clip = RoundToNearest(clip * factor / normal);
	}
	SetEntProp(weapon, Prop_Data, "m_iClip1", clip);
}

bool isCompatibleItem(char[] classname, int iItemDefinitionIndex)
{
	return StrContains(classname, "tf_weapon") != -1 ||
		StrEqual(classname, "saxxy") ||
		StrEqual(classname, "tf_wearable_demoshield") ||
		(StrEqual(classname, "tf_wearable") &&
		(iItemDefinitionIndex == 133 ||
		iItemDefinitionIndex == 444 ||
		iItemDefinitionIndex == 405 ||
		iItemDefinitionIndex == 608 ||
		iItemDefinitionIndex == 57 ||
		iItemDefinitionIndex == 231 ||
		iItemDefinitionIndex == 642));
}

public Action OnPostInventoryApplication(Handle event, const char[] name, bool dontBroadcast)
{
	if(!cvarEnabled.BoolValue)
	{
		return Plugin_Continue;
	}

	int userid = GetEventInt(event, "userid");
	int client = GetClientOfUserId(userid);
	if(client <= 0 || !IsClientInGame(client))
	{
		return Plugin_Continue; // gone already (titantf/titan#6328)
	}
	int guns[2]; // the slots with a clip
	float clips[2];
	for(int slot; slot < sizeof(guns); slot++)
	{
		guns[slot] = GetPlayerWeaponSlot(client, slot);
		if(IsValidEntity(guns[slot]) && IsBoosted(guns[slot]))
		{
			guns[slot] = -1; // a boosted weapon has a full clip already
		}
		clips[slot] = IsValidEntity(guns[slot]) ? Clips_Factor(guns[slot]) : 1.0;
	}
	ApplyAllItemStats(client);
	for(int slot; slot < sizeof(guns); slot++)
	{
		if(IsValidEntity(guns[slot]))
		{
			Clips_Fit(guns[slot], clips[slot]);
		}
	}
	ApplyBaseHealth(client);
	weaponHealth[client] = GetWeaponHealth(client);
	float delay = cvarRandomizer != null && cvarRandomizer.BoolValue ? 0.3 : 0.1;

	// Vita-Saw organ collection * 10: only the charge kept over a death, not at a resupply locker
	int medigun = GetPlayerWeaponSlot(client, TFWeaponSlot_Secondary);
	if(hasDied[client] && IsValidEntity(medigun))
	{
		char classname[64];
		if(GetEntityClassname(medigun, classname, sizeof(classname)) && StrContains(classname, "tf_weapon_medigun", false) == 0)
		{
			float uber = GetEntPropFloat(medigun, Prop_Send, "m_flChargeLevel");
			if(uber * 10 < 1.0)
			{
				SetEntPropFloat(medigun, Prop_Send, "m_flChargeLevel", uber * 10);
			}
			else if(uber < 1.0)
			{
				SetEntPropFloat(medigun, Prop_Send, "m_flChargeLevel", 1.0);
			}
		}
	}
	hasDied[client] = false;

	UpdateVariables(client);
	CreateTimer(delay, Timer_FixClips, userid, TIMER_FLAG_NO_MAPCHANGE);

	return Plugin_Continue;
}

public Action Timer_FixClips(Handle hTimer, any userid)
{
	int client = GetClientOfUserId(userid);

	if(!cvarEnabled.BoolValue || !IsValidClient(client) || !IsPlayerAlive(client))
	{
		return Plugin_Continue;
	}

	int weapon;
	for(int slot; slot < 2; slot++)
	{
		weapon = GetPlayerWeaponSlot(client, slot);

		if(IsValidEntity(weapon) && !IsBoosted(weapon))
		{
			if(cvarRandomizer != null && cvarRandomizer.BoolValue)
			{
				Randomizer_CheckAmmo(client, weapon);
			}
		}
	}

	int maxHealth = GetEntProp(client, Prop_Data, "m_iMaxHealth");
	if(GetClientHealth(client) != maxHealth)
	{
		TF2_SetHealth(client, maxHealth);
	}

	UpdateVariables(client);
	TF2_AddCondition(client, TFCond_SpeedBuffAlly, 0.01); //recalc speed - thx sarge

	// Apparently the rage meter isn't resetting after switching buffs, so reset it forcefully
	weapon = GetPlayerWeaponSlot(client, TFWeaponSlot_Secondary);
	if(IsValidEntity(weapon) && WeaponHasAttribute(client, weapon, "mod soldier buff type"))
	{
		SetEntPropFloat(client, Prop_Send, "m_flRageMeter", 0.0);
	}

	return Plugin_Continue;
}

void Randomizer_CheckAmmo(int client, int entityIndex)
{
	//Canceling out Randomizer's own "give ammo" function to the right amount

	int ammoCount = -1;
	int iOffset = GetEntProp(entityIndex, Prop_Send, "m_iPrimaryAmmoType", 1) * 4;
	int iAmmoTable = FindSendPropInfo("CTFPlayer", "m_iAmmo");
	Address attribAddress;

	if((attribAddress = TF2Attrib_GetByName(entityIndex, "maxammo primary increased")) != Address_Null ||
		(attribAddress = TF2Attrib_GetByName(entityIndex, "maxammo secondary increased")) != Address_Null ||
		(attribAddress = TF2Attrib_GetByName(entityIndex, "maxammo primary reduced")) != Address_Null ||
		(attribAddress = TF2Attrib_GetByName(entityIndex, "maxammo secondary reduced")) != Address_Null)
	{
		ammoCount = RoundToCeil(GetEntData(client, iAmmoTable + iOffset) * TF2Attrib_GetValue(attribAddress));
	}
	else if((attribAddress = TF2Attrib_GetByName(entityIndex, "maxammo grenades1 increased")) != Address_Null)
	{
		ammoCount = RoundToCeil(TF2Attrib_GetValue(attribAddress));
	}
	else
	{
		return;
	}

	SetEntData(client, iAmmoTable+iOffset, ammoCount, 4, true);
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if(StrContains(classname, "item_ammopack")!=-1 || StrEqual(classname, "tf_ammo_pack"))
	{
		SDKHook(entity, SDKHook_Spawn, OnItemSpawned);
	}
}

public void OnItemSpawned(int entity)
{
	SDKHook(entity, SDKHook_StartTouch, OnPickup);
	SDKHook(entity, SDKHook_Touch, OnPickup);
}

public Action OnPickup(int entity, int client)
{
	if(aprilFools && IsValidClient(client) && hasBazooka[client])
	{
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

/******************************************************************

Stock Functions In Gameplay

******************************************************************/

bool IsValidClient(int client)
{
	return client > 0 && client <= MaxClients && IsClientConnected(client)
	&& !IsFakeClient(client) && IsClientInGame(client)
	&& !GetEntProp(client, Prop_Send, "m_bIsCoaching")
	&& !IsClientSourceTV(client) && !IsClientReplay(client);
}

void ResetVariables(int client)
{
	cabers[client] = 0;
	dalokohsSeconds[client] = 0;
	dalokohs[client] = 0;
	//headsTaken[client] = 0;
	amputatorHealing[client] = 0;
	hasCaber[client] = false;
	hasManmelter[client] = false;
	takesHeads[client] = false;
	hasBazooka[client] = false;
	chargeBegin[client] = 0.0;
}

void UpdateVariables(int client)
{
	int primary = GetPlayerWeaponSlot(client, TFWeaponSlot_Primary);
	int secondary = GetPlayerWeaponSlot_Wearable(client, TFWeaponSlot_Secondary);
	int melee = GetPlayerWeaponSlot(client, TFWeaponSlot_Melee);

	if(!IsValidEntity(secondary))
	{
		secondary = GetPlayerWeaponSlot(client, TFWeaponSlot_Secondary);
	}

	if(IsValidEntity(primary))
	{
		hasBazooka[client] = GetEntProp(primary, Prop_Send, "m_iItemDefinitionIndex") == 730;
	}
	else
	{
		hasBazooka[client] = false;
	}

	if(IsValidEntity(secondary))
	{
		hasManmelter[client] = WeaponHasAttribute(client, secondary, "extinguish earns revenge crits");
	}
	else
	{
		hasManmelter[client] = false;
	}

	if(IsValidEntity(melee))
	{
		hasCaber[client] = GetEntProp(melee, Prop_Send, "m_iItemDefinitionIndex") == 307;
		takesHeads[client] = WeaponHasAttribute(client, melee, "decapitate type");
	}
	else
	{
		hasCaber[client] = hasManmelter[client] = hasBazooka[client] = takesHeads[client] = false;
	}

	cabers[client] = hasCaber[client] ? 10 : 0;

	dalokohs[client] = 0;
}

public Action Timer_RemoveDuck(Handle timer, any duckRef)
{
	int duck = EntRefToEntIndex(duckRef);
	if(cvarEnabled.BoolValue && IsValidEntity(duck) && duck > MaxClients)
	{
		AcceptEntityInput(duck, "Kill");
	}
	return Plugin_Continue;
}

stock void TF2_SetHealth(int client, int health)
{
	if(IsValidClient(client))
	{
		SetEntProp(client, Prop_Send, "m_iHealth", health);
		SetEntProp(client, Prop_Data, "m_iHealth", health);
	}
}

stock int GetPlayerWeaponSlot_Wearable(int client, int slot)
{
	int edict = MaxClients + 1;
	if(slot == TFWeaponSlot_Secondary)
	{
		while((edict = FindEntityByClassname2(edict, "tf_wearable_demoshield")) != -1)
		{
			int idx = GetEntProp(edict, Prop_Send, "m_iItemDefinitionIndex");
			if((idx == 131 || idx == 406) && GetEntPropEnt(edict, Prop_Send, "m_hOwnerEntity") == client && !GetEntProp(edict, Prop_Send, "m_bDisguiseWearable"))
			{
				return edict;
			}
		}
	}

	edict = MaxClients+1;
	while((edict = FindEntityByClassname2(edict, "tf_wearable")) != -1)
	{
		char netclass[32];
		if(GetEntityNetClass(edict, netclass, sizeof(netclass)) && StrEqual(netclass, "CTFWearable"))
		{
			int idx = GetEntProp(edict, Prop_Send, "m_iItemDefinitionIndex");
			if(((slot == TFWeaponSlot_Primary && (idx == 405 || idx == 608))
				|| (slot == TFWeaponSlot_Secondary && (idx == 57 || idx == 133 || idx == 231 || idx == 444 || idx == 642)))
				&& GetEntPropEnt(edict, Prop_Send, "m_hOwnerEntity") == client && !GetEntProp(edict, Prop_Send, "m_bDisguiseWearable"))
			{
				return edict;
			}
		}
	}
	return -1;
}

stock int FindEntityByClassname2(int startEnt, const char[] classname)
{
	while(startEnt > -1 && !IsValidEntity(startEnt))
	{
		startEnt--;
	}
	return FindEntityByClassname(startEnt, classname);
}

//I have this in case TF2Attrib_GetByName acts up
stock bool WeaponHasAttribute(int client, int entity, char[] name)
{
	if(TF2Attrib_GetByName(entity, name) != Address_Null)
	{
		return true;
	}

	if(StrEqual(name, "backstab shield") && (GetPlayerWeaponSlot_Wearable(client, TFWeaponSlot_Secondary) == 57))
	{
		return true;
	}

	int itemIndex = GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex");

	return (StrEqual(name, "sapper kills collect crits") && (itemIndex == 525))
		|| (StrEqual(name, "mod sentry killed revenge") &&
		(itemIndex == 141 || itemIndex == 1004))
		|| (StrEqual(name, "decapitate type") &&
		(itemIndex == 132 || itemIndex == 266 || itemIndex == 482 || itemIndex == 1082))
		|| (StrEqual(name, "ullapool caber") && (itemIndex == 307))
		|| (StrEqual(name, "extinguish earns revenge crits") && (itemIndex == 595));
}
