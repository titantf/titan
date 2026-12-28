// titan-cosmetics: player cosmetics and fun menus (docs/game/ARCHITECTURE.md §10.1, §16 rows 1–15).
// No SQL: skins, body colour and the respawn effect come from the public snapshot section `cosmetics`
// and are written with `cosmetics.set` (allow-listed and Titan+-checked server-side, last write wins).
// The choices of choices.sp, server_choices.sp, pets.sp, resize.sp and glow.sp are `Profile.gameSettings` keys.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/lowperf>
#include <titan/version>
#include <titan/nopay>
#include <titan/common/entity>
#include <titan/common/color>
#include <titan/common/loading>
#include <titan/common/ragdoll>
#include <titan/common/model>
#include <titan/common/tag>
#include <titan/common/utf8>
#include <titan/rolemenu>
#include <titan/search>
#include <titan/giant>
#include <titan/hidden>
#include <titan/disguise>
#include <titan/effect-end>
#include <titan/skin-copy>
#include <titan/settings>
#include <titan/events/foundation>
#include <titan/events/presentation-gamemodes>
#undef REQUIRE_PLUGIN
#include <tf2attributes>
#include <titan/cheats>
#include <titan/store>
#include <titan/tf2loadout>
#define REQUIRE_PLUGIN
// Optional: TF2Items is not in game/vendor/lock.json. Without it plain items are built by hand (Cosmetics_HasTF2Items).
#undef REQUIRE_EXTENSIONS
#include <tf2items>
#include <clientprefs> // only for the choices of the old plugins (choices.sp)
#define REQUIRE_EXTENSIONS

#include "titan-cosmetics/globals.sp"
#include "titan-cosmetics/search_pure.sp"
#include "titan-cosmetics/search.sp"
#include "titan-cosmetics/effects.sp"
#include "titan-cosmetics/skin_data.sp"
#include "titan-cosmetics/skin_fitted.sp"
#include "titan-cosmetics/skin.sp"
#include "titan-cosmetics/skin_menu.sp"
#include "titan-cosmetics/skin_apply.sp"
#include "titan-cosmetics/skin_prop.sp"
#include "titan-cosmetics/skin_statue.sp"
#include "titan-cosmetics/skin_tail.sp"
#include "titan-cosmetics/skin_offered.sp"
#include "titan-cosmetics/skin_cast_data.sp"
#include "titan-cosmetics/skin_cast.sp"
#include "titan-cosmetics/skin_stock.sp"
#include "titan-cosmetics/skin_paint.sp"
#include "titan-cosmetics/skin_copy.sp"
#include "titan-cosmetics/skin_covers.sp"
#include "titan-cosmetics/skin_weapons.sp"
#include "titan-cosmetics/skin_weapons_check.sp"
#include "titan-cosmetics/skin_bow.sp"
#include "titan-cosmetics/skin_worn.sp"
#include "titan-cosmetics/skin_taunt.sp"
#include "titan-cosmetics/skin_robot.sp"
#include "titan-cosmetics/medal_data.sp"
#include "titan-cosmetics/medal.sp"
#include "titan-cosmetics/ragdolls.sp"
#include "titan-cosmetics/bodies_off.sp"
#include "titan-cosmetics/body.sp"
#include "titan-cosmetics/respawn_data.sp"
#include "titan-cosmetics/respawn.sp"
#include "titan-cosmetics/disguise.sp"
#include "titan-cosmetics/disguise_skin.sp"
#include "titan-cosmetics/disguise_model.sp"
#include "titan-cosmetics/disguise_items.sp"
#include "titan-cosmetics/thirdperson.sp"
#include "titan-cosmetics/taunt_data.sp"
#include "titan-cosmetics/taunt.sp"
#include "titan-cosmetics/taunt_loadout.sp"
#include "titan-cosmetics/custom_taunts_rows.sp"
#include "titan-cosmetics/custom_taunts_owned.sp"
#include "titan-cosmetics/custom_taunts_viewers.sp"
#include "titan-cosmetics/custom_taunts_dance.sp"
#include "titan-cosmetics/custom_taunts.sp"
#include "titan-cosmetics/taunt_slots.sp"
#include "titan-cosmetics/taunt_search.sp"
#if defined TITAN_LIVETEST
#include <titan/test>
#include "titan-cosmetics/livetest.sp"
#include "titan-cosmetics/skin_livetest.sp"
#endif
#include "titan-cosmetics/pose.sp"
#include "titan-cosmetics/zombie.sp"
#include "titan-cosmetics/speak_data.sp"
#include "titan-cosmetics/speak.sp"
#include "titan-cosmetics/radio_data.sp"
#include "titan-cosmetics/radio.sp"
#include "titan-cosmetics/pyrovision.sp"
#include "titan-cosmetics/choices.sp"
#include "titan-cosmetics/server_choices.sp"
#include "titan-cosmetics/footprints.sp"
#include "titan-cosmetics/killstreak.sp"
#include "titan-cosmetics/pets.sp"
#include "titan-cosmetics/resize.sp"
#include "titan-cosmetics/glow.sp"

public Plugin myinfo =
{
	name = "Titan Cosmetics",
	author = "Titan",
	description = "Skins, body colour, respawn effects, third person, taunts, voice lines, radio, footprints and killstreaks",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int err_max)
{
	SkinViewers_CreateNatives();
	Globals_MarkOptional();
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Globals_LoadGameData();
	Effects_Init();
	Skin_Init();
	SkinStatue_Init();
	SkinStock_Init();
	SkinWeapons_Init();
	SkinBow_Init();
	Medal_Init();
	Ragdolls_Init();
	BodiesOff_Init();
	Body_Init();
	Respawn_Init();
	Disguise_Init();
	ThirdPerson_Init();
	Taunt_Init();
	CustomTaunts_Init();
#if defined TITAN_LIVETEST
	LiveTest_Init();
	SkinLiveTest_Init();
#endif
	Pose_Init();
	Zombie_Init();
	Speak_Init();
	Radio_Init();
	Choices_Init();
	Footprints_Init();
	Killstreak_Init();
	Resize_Init();
	Glow_Init();

	HookEvent("player_spawn", Event_PlayerSpawn);
	HookEvent("player_death", Event_PlayerDeath);
	HookEvent("player_team", Event_PlayerTeam);
	HookEvent("post_inventory_application", Event_Inventory);
	HookEvent("player_class", Event_PlayerClass);

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bAttrib = LibraryExists("tf2attributes");
	for (int client = 1; client <= MaxClients; client++)
	{
		Cosmetics_ResetClient(client);
		if (g_bApi && Cosmetics_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Cosmetics_Load(client);
			TauntOwned_Check(client);
		}
	}
}

public void OnPluginEnd()
{
	CustomTaunts_StopAll();
	SkinRobot_OnPluginEnd();
	SkinBow_OnPluginEnd();
	for (int client = 1; client <= MaxClients; client++)
	{
		Titan_DisguiseReset(client);
		SkinProp_OnPluginEnd(client);
		Medal_Remove(client);
	}
	Respawn_OnPluginEnd();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = false;
	}
}

public void OnMapStart()
{
	Respawn_OnMapStart();
	Skin_OnMapStart();
	BodiesOff_OnMapStart();
	CustomTaunts_OnMapStart();
	TauntLoadout_OnMapStart();
}

public void OnMapEnd()
{
	SkinRobot_OnMapEnd();
	SkinCopy_OnMapEnd();
	Taunt_OnMapEnd();
	Radio_OnMapEnd();
	Titan_EffectsLogMap();
}

public void OnEntityCreated(int entity, const char[] classname)
{
	SkinCovers_OnCreated(entity, classname);
	SkinTaunt_OnCreated(entity, classname);
	SkinBow_OnCreated(entity, classname);
	BodiesHidden_OnCreated(entity, classname);
}

public void OnEntityDestroyed(int entity)
{
	SkinCopy_OnDestroyed(entity);
	DisguiseModel_OnDestroyed(entity);
	SkinProp_OnDestroyed(entity);
}

public void OnClientPutInServer(int client)
{
	Ragdolls_OnClient(client);
	BodiesOff_OnClient(client);
	SkinWeapons_OnClient(client);
	CustomTaunts_OnClient(client);
}

public void OnClientDisconnect(int client)
{
	Titan_DisguiseReset(client);
	SkinRobot_Reset(client);
	Ragdolls_Reset(client);
	CustomTaunts_OnDisconnect(client);
	Respawn_Remove(client);
	Medal_Remove(client);
	Zombie_OnDisconnect(client);
	Speak_OnDisconnect(client);
	Radio_OnDisconnect(client);
	Search_Reset(client);
	g_bPoseFirst[client] = false;
	Pyrovision_Reset(client);
	Choices_Reset(client);
	Footprints_Reset(client);
	Killstreak_Reset(client);
	Resize_Reset(client);
	Glow_Reset(client);
	Cosmetics_ResetClient(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Skin_Reload(client);
	Choices_Update(client);
	TauntOwned_Check(client);
	Medal_Later(client);
}

public void OnClientCookiesCached(int client)
{
	Choices_Update(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "cosmetics") || StrEqual(section, "profile"))
	{
		Skin_Reload(client);
	}
	else if (StrEqual(section, "settings"))
	{
		bool thirdPerson = g_bThirdPerson[client];
		Effects_LoadSettings(client);
		SkinWeapons_Load(client);
		ThirdPerson_OnSettings(client, thirdPerson);
		Pyrovision_Apply(client);
		Radio_OnSettings(client);
		Choices_Update(client);
		Footprints_Update(client);
		Killstreak_Update(client);
		Resize_Sync(client, false);
		Glow_Sync(client, false);
	}
	else if (StrEqual(section, "inventory"))
	{
		TauntOwned_Check(client);
	}
	Medal_OnSection(client, section);
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (!StrEqual(type, TITAN_EV_COSMETICS_SET)
		|| (status != TitanEvent_Rejected && status != TitanEvent_Expired && status != TitanEvent_Offline))
	{
		return;
	}
	int client = g_bApi ? TitanAPI_FindClientBySteamId64(steamId64) : 0;
	if (!Cosmetics_IsHuman(client))
	{
		return;
	}
	if (StrEqual(code, "PLUS_REQUIRED"))
	{
		Cosmetics_Reply(client, "You must be a Titan Plus subscriber to use this cosmetic.");
	}
	else
	{
		Cosmetics_Reply(client, "Your cosmetic could not be saved. Please try again later.");
	}
	TitanAPI_RefreshPlayer(client, "cosmetics");
}

public void Event_PlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Cosmetics_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	TauntDance_End(client);
	ThirdPerson_OnSpawn(client);
	Respawn_OnSpawn(client);
	Zombie_OnSpawn(client);
	Pyrovision_Apply(client);
	RequestFrame(Frame_SpawnChoices, GetClientUserId(client));
}

/** After the old footprints and killstreak plugins set their own values at the spawn. */
public void Frame_SpawnChoices(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && IsClientInGame(client) && IsPlayerAlive(client))
	{
		Footprints_Apply(client);
		Killstreak_OnSpawn(client);
		Resize_Sync(client, true);
		Glow_Sync(client, true);
	}
}

public void Event_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client == 0)
	{
		return;
	}
	// 32: TF_DEATHFLAG_DEADRINGER, a Dead Ringer's fake death.
	bool feign = (event.GetInt("death_flags") & 32) != 0;
	if (!feign)
	{
		SkinRobot_OnDeath(client);
	}
	// First: the body must look like the player, not like the taunt's model.
	TauntDance_Stop(client, false);
	TauntLoadout_Remove(client);
	SkinApply_OnDeath(client, feign);
	if (!BodiesOff_OnDeath(client))
	{
		Ragdolls_OnDeath(client, GetClientOfUserId(event.GetInt("attacker")), feign);
	}
	if (Cosmetics_IsHuman(client))
	{
		Respawn_Remove(client);
	}
}

/** A team change ends the respawn effect too (it may last until death, #331). */
public void Event_PlayerTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Cosmetics_IsHuman(client))
	{
		TauntDance_End(client);
		Respawn_Remove(client);
	}
}

public void Event_Inventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Cosmetics_IsHuman(client))
	{
		return;
	}
	TauntDance_End(client);
	Skin_OnInventory(client);
	Zombie_OnInventory(client);
	RequestFrame(Frame_InventoryChoices, GetClientUserId(client));
}

public void Frame_InventoryChoices(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && IsClientInGame(client))
	{
		Killstreak_ApplySheen(client);
	}
}

public void Event_PlayerClass(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Cosmetics_IsHuman(client))
	{
		TauntDance_End(client);
		Zombie_OnClass(client);
	}
}

/** The player's TF2 loadout came after their own items (#1726): the sheen goes on those weapons too, a second medal comes off. */
public void TitanTf2Loadout_OnGiven(int client)
{
	Killstreak_ApplySheen(client);
	Medal_Later(client);
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if (Titan_DisguiseHides(condition))
	{
		Disguise_Hide(client);
	}
	Titan_DisguiseOnCondition(client, condition, true);
	// Bots too: the live test drives the skin on bots (skin_livetest.sp).
	SkinApply_OnCondition(client, condition, true);
	if (!Cosmetics_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (Titan_HidesCondition(condition))
	{
		Respawn_Remove(client);
		TauntLoadout_Remove(client);
		Medal_Remove(client);
	}
	else if (condition == TFCond_Zoomed)
	{
		ThirdPerson_OnZoom(client, true);
	}
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	Titan_DisguiseOnCondition(client, condition, false);
	if (condition == TFCond_Taunting)
	{
		TauntDance_Stop(client, true);
		TauntLoadout_Remove(client);
	}
	SkinApply_OnCondition(client, condition, false);
	if (!Cosmetics_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (condition == TFCond_Zoomed)
	{
		ThirdPerson_OnZoom(client, false);
	}
	else if (Titan_HidesCondition(condition))
	{
		RequestFrame(Frame_RespawnBack, GetClientUserId(client));
		Medal_Later(client);
	}
}
