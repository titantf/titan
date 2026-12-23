// titan-cosmetics — player cosmetics and fun menus (docs/game/ARCHITECTURE.md
// §10.1 "titan-cosmetics", §16 rows 1–15). Replaces the legacy titan/misc/**
// except soldierstatue.sp (titan-seasonal) and gold/pitch and the
// pyrovision command (dropped; the Pyrovision setting is applied on spawn,
// pyrovision.sp): skin.sp, body.sp, respawn.sp, thirdperson.sp, taunt.sp, pose.sp,
// zombie.sp, speak/*, command.sp; plus titan/radio/*, titan/effect.sp,
// titan/spray.sp and the spawn cosmetics of titan/event.sp
// (Event_PlayerSpawn thirdperson, TF2_OnConditionAdded zoom / cloak).
//
// No SQL: skins, body colour and the respawn effect come from the public
// snapshot section `cosmetics` (cached on load / section update) and are
// written with `cosmetics.set` (allow-listed and Titan+-checked server-side,
// last-write-wins against website edits). Third person and "hide effects"
// are `Profile.gameSettings` keys written with TitanAPI_SetSetting.
//
// Modules (titan-cosmetics/*.sp): globals, effects, skin_data, skin, skin_apply, skin_statue, skin_copy,
// skin_covers, skin_weapons, ragdolls, body, respawn_data, respawn, thirdperson, taunt_data, taunt, pose, zombie,
// speak_data, speak, radio_data, radio, pyrovision, choices, footprints, killstreak, pets.
//
// Footprints, killstreaks, sheens, building hats, say sounds, the spray rules and the pet used
// to be saved per server by other plugins; choices.sp and pets.sp keep them on the account.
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
#include <titan/common/entity>
#include <titan/common/color>
#include <titan/common/ragdoll>
#include <titan/common/model>
#include <titan/common/tag>
#include <titan/common/utf8>
#include <titan/hidden>
#include <titan/skin-copy>
#include <titan/settings>
#include <titan/events/foundation>
#include <titan/events/presentation-gamemodes>
#undef REQUIRE_PLUGIN
#include <tf2attributes>
#include <titan/cheats>
#define REQUIRE_PLUGIN
// TF2Items is not part of the pinned runtime (game/vendor/lock.json): an
// optional extension, so the plugin loads without it and only the features
// that gives an item (the skin wearable) is skipped; item taunts do not need it
// (Cosmetics_HasTF2Items). scripts/game/plugin-deps.ts enforces this.
#undef REQUIRE_EXTENSIONS
#include <tf2items>
// Only for the choices of the old plugins (choices.sp).
#include <clientprefs>
#define REQUIRE_EXTENSIONS

#include "titan-cosmetics/globals.sp"
#include "titan-cosmetics/effects.sp"
#include "titan-cosmetics/skin_data.sp"
#include "titan-cosmetics/skin_fitted.sp"
#include "titan-cosmetics/skin.sp"
#include "titan-cosmetics/skin_apply.sp"
#include "titan-cosmetics/skin_statue.sp"
#include "titan-cosmetics/skin_copy.sp"
#include "titan-cosmetics/skin_covers.sp"
#include "titan-cosmetics/skin_weapons.sp"
#include "titan-cosmetics/ragdolls.sp"
#include "titan-cosmetics/body.sp"
#include "titan-cosmetics/respawn_data.sp"
#include "titan-cosmetics/respawn.sp"
#include "titan-cosmetics/thirdperson.sp"
#include "titan-cosmetics/taunt_data.sp"
#include "titan-cosmetics/taunt.sp"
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
#include "titan-cosmetics/footprints.sp"
#include "titan-cosmetics/killstreak.sp"
#include "titan-cosmetics/pets.sp"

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
	// tf2items.inc has no __ext_tf2items_SetNTVOptional: mark what we call.
	MarkNativeAsOptional("TF2Items_CreateItem");
	MarkNativeAsOptional("TF2Items_SetClassname");
	MarkNativeAsOptional("TF2Items_SetItemIndex");
	MarkNativeAsOptional("TF2Items_SetQuality");
	MarkNativeAsOptional("TF2Items_SetLevel");
	MarkNativeAsOptional("TF2Items_SetNumAttributes");
	MarkNativeAsOptional("TF2Items_GiveNamedItem");
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Globals_LoadGameData();
	Effects_Init();
	Skin_Init();
	SkinStatue_Init();
	SkinWeapons_Init();
	Ragdolls_Init();
	Body_Init();
	Respawn_Init();
	ThirdPerson_Init();
	Taunt_Init();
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
		}
	}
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
	SkinStatue_OnMapStart();
	SkinFitted_OnMapStart();
}

public void OnMapEnd()
{
	SkinCopy_OnMapEnd();
	Taunt_OnMapEnd();
	Radio_OnMapEnd();
}

public void OnEntityCreated(int entity, const char[] classname)
{
	SkinCovers_OnCreated(entity, classname);
}

public void OnEntityDestroyed(int entity)
{
	SkinCopy_OnDestroyed(entity);
}

public void OnClientPutInServer(int client)
{
	Ragdolls_OnClient(client);
	SkinWeapons_OnClient(client);
}

public void OnClientDisconnect(int client)
{
	Ragdolls_Reset(client);
	Respawn_Remove(client);
	Zombie_OnDisconnect(client);
	Speak_OnDisconnect(client);
	Radio_OnDisconnect(client);
	Pyrovision_Reset(client);
	Choices_Reset(client);
	Footprints_Reset(client);
	Killstreak_Reset(client);
	Cosmetics_ResetClient(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cosmetics_Load(client);
	Choices_Update(client);
}

public void OnClientCookiesCached(int client)
{
	Choices_Update(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "cosmetics") || StrEqual(section, "profile"))
	{
		char before[SKIN_VALUE_MAX];
		Skin_Current(client, before, sizeof(before));
		Cosmetics_Load(client);
		Skin_OnReload(client, before);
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
	}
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
		Cosmetics_Reply(client, "Your cosmetic could not be saved (%s).", code[0] != '\0' ? code : "offline");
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
	SkinApply_OnDeath(client, feign);
	Ragdolls_OnDeath(client, GetClientOfUserId(event.GetInt("attacker")), feign);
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
		Zombie_OnClass(client);
	}
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	// Bots too: the live test drives the skin on bots (skin_livetest.sp).
	SkinApply_OnCondition(client, condition, true);
	if (!Cosmetics_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (Titan_HidesCondition(condition))
	{
		Respawn_Remove(client);
	}
	else if (condition == TFCond_Zoomed)
	{
		ThirdPerson_OnZoom(client, true);
	}
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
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
	}
}
