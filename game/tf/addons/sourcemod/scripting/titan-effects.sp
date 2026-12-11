// titan-effects — in-game item effects of the items domain (docs/game/ARCHITECTURE.md §10.1).
//
// Every equipped cosmetic that does something in the game: emotes (sprite above
// the head, random-on-spawn, AFK sprite), sprays, battle cries, medic calls,
// taunt / ubercharge reactions, death cries, round-end music (REM), trails,
// dispenser themes and weapon items. Replaces titan/item/type/{emote,spray,
// battlecall,mediccry,taunt,ubercharge,deathcry,rem,trail,dispenser,weapon,
// function}.sp and the cosmetic hooks of titan/item/function/event.sp.
//
// No persistence: the equipped items come from the `loadout` snapshot section
// and the viewer's sound settings from `settings` (titan-api getters, cached on
// load/update, never read in hot paths).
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
#include <titan/common/string>
#include <titan/common/tf2>
#include <titan/effects>

#undef REQUIRE_PLUGIN
#include <idlesystem>
#include <titan/items>
#define REQUIRE_PLUGIN

#include "titan-effects/globals.sp"
#include "titan-effects/cache.sp"
#include "titan-effects/sound.sp"
#include "titan-effects/voice.sp"
#include "titan-effects/visibility.sp"
#include "titan-effects/emote.sp"
#include "titan-effects/spray.sp"
#include "titan-effects/battlecall.sp"
#include "titan-effects/mediccry.sp"
#include "titan-effects/reactions.sp"
#include "titan-effects/deathcry.sp"
#include "titan-effects/rem.sp"
#include "titan-effects/trail.sp"
#include "titan-effects/dispenser.sp"
#include "titan-effects/weapon.sp"
#include "titan-effects/natives.sp"

public Plugin myinfo =
{
	name = "Titan Effects",
	author = "Titan",
	description = "Item effects: emotes, sprays, voice items, reactions, REM, trails, dispenser themes, weapons",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Natives_Register();
	MarkNativeAsOptional("SF2_IsClientInGhostMode");
	RegPluginLibrary(TITAN_EFFECTS_LIBRARY);
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Emote_Init();
	Spray_Init();
	BattleCall_Init();
	MedicCry_Init();
	Reactions_Init();
	DeathCry_Init();
	Rem_Init();
	Trail_Init();
	Dispenser_Init();
}

public void OnAllPluginsLoaded()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bIdleSystem = LibraryExists("idlesystem");
	for (int client = 1; client <= MaxClients; client++)
	{
		Cache_Reset(client);
		if (g_bApi && Effects_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Cache_Load(client);
		}
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
	else if (StrEqual(name, "idlesystem"))
	{
		g_bIdleSystem = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "idlesystem"))
	{
		g_bIdleSystem = false;
	}
}

public void OnPluginEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Emote_Remove(client, false);
			Trail_Remove(client);
		}
	}
	Dispenser_StopAll();
}

public void OnMapStart()
{
	PrecacheModel(EMOTE_DUMMY_MODEL, true);
	PrecacheModel(EMOTE_AFK_SPRITE, true);
	PrecacheSound(SOUND_SPRAY, true);
	Dispenser_OnMapStart();
}

public void OnClientPutInServer(int client)
{
	Cache_Reset(client);
	Emote_OnClientPutInServer(client);
	Sound_ClearVoice(client);
}

public void OnClientDisconnect(int client)
{
	Emote_Remove(client, false);
	Trail_Remove(client);
	Sound_ClearVoice(client);
	Cache_Reset(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_Load(client);
	Trail_OnLoadoutChanged(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "loadout") || StrEqual(section, "settings"))
	{
		Cache_Load(client);
		Trail_OnLoadoutChanged(client);
	}
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	Emote_Remove(client, false);
	Trail_Remove(client);
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if (Effects_IsCloakCondition(condition) && Effects_IsHuman(client) && IsPlayerAlive(client))
	{
		Trail_Remove(client);
		Emote_Hide(client);
	}
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	if (Effects_IsCloakCondition(condition) && Effects_IsHuman(client) && IsPlayerAlive(client))
	{
		Trail_Schedule(client);
		Emote_Show(client);
	}
}
