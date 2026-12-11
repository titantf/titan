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
// Modules (titan-cosmetics/*.sp): globals, effects, skin_data, skin, body,
// respawn_data, respawn, thirdperson, taunt_data, taunt, pose, zombie, speak_data,
// speak, radio_data, radio, pyrovision.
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
#include <titan/events/presentation-gamemodes>
#undef REQUIRE_PLUGIN
#include <tf2attributes>
#define REQUIRE_PLUGIN
// TF2Items is not part of the pinned runtime (game/vendor/lock.json): an
// optional extension, so the plugin loads without it and only the features
// that gives an item (the skin wearable) is skipped; item taunts do not need it
// (Cosmetics_HasTF2Items). scripts/game/plugin-deps.ts enforces this.
#undef REQUIRE_EXTENSIONS
#include <tf2items>
#define REQUIRE_EXTENSIONS

#include "titan-cosmetics/globals.sp"
#include "titan-cosmetics/effects.sp"
#include "titan-cosmetics/skin_data.sp"
#include "titan-cosmetics/skin.sp"
#include "titan-cosmetics/body.sp"
#include "titan-cosmetics/respawn_data.sp"
#include "titan-cosmetics/respawn.sp"
#include "titan-cosmetics/thirdperson.sp"
#include "titan-cosmetics/taunt_data.sp"
#include "titan-cosmetics/taunt.sp"
#if defined TITAN_LIVETEST
#include <titan/test>
#include "titan-cosmetics/livetest.sp"
#endif
#include "titan-cosmetics/pose.sp"
#include "titan-cosmetics/zombie.sp"
#include "titan-cosmetics/speak_data.sp"
#include "titan-cosmetics/speak.sp"
#include "titan-cosmetics/radio_data.sp"
#include "titan-cosmetics/radio.sp"
#include "titan-cosmetics/pyrovision.sp"

public Plugin myinfo =
{
	name = "Titan Cosmetics",
	author = "Titan",
	description = "Skins, body colour, respawn effects, third person, taunts, voice lines and radio",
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
	Body_Init();
	Respawn_Init();
	ThirdPerson_Init();
	Taunt_Init();
#if defined TITAN_LIVETEST
	LiveTest_Init();
#endif
	Pose_Init();
	Zombie_Init();
	Speak_Init();
	Radio_Init();

	HookEvent("player_spawn", Event_PlayerSpawn);
	HookEvent("player_death", Event_PlayerDeath);
	HookEvent("post_inventory_application", Event_Inventory);
	HookEvent("player_changeclass", Event_ChangeClass);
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
}

public void OnMapEnd()
{
	Radio_OnMapEnd();
}

public void OnClientDisconnect(int client)
{
	Respawn_Remove(client);
	Zombie_OnDisconnect(client);
	Speak_OnDisconnect(client);
	Radio_OnDisconnect(client);
	Pyrovision_Reset(client);
	Cosmetics_ResetClient(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cosmetics_Load(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "cosmetics") || StrEqual(section, "profile"))
	{
		Cosmetics_Load(client);
	}
	else if (StrEqual(section, "settings"))
	{
		Effects_LoadSettings(client);
		Pyrovision_Apply(client);
		Radio_OnSettings(client);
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
}

public void Event_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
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
}

public void Event_ChangeClass(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Cosmetics_IsHuman(client))
	{
		Skin_OnChangeClass(client);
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
	if (!Cosmetics_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (condition == TFCond_Cloaked || condition == TFCond_DeadRingered || condition == TFCond_Stealthed)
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
	if (condition == TFCond_Zoomed && Cosmetics_IsHuman(client) && IsPlayerAlive(client))
	{
		ThirdPerson_OnZoom(client, false);
	}
}
