// titan-effects — in-game item effects of the items domain (docs/game/ARCHITECTURE.md §10.1).
//
// Every equipped cosmetic that does something in the game: emotes (sprite above
// the head, random-on-spawn, AFK sprite), sprays, battle cries, medic calls,
// taunt / ubercharge reactions, death cries, round-end music (REM), trails,
// dispenser themes, spawn music, round start music and round music (#305),
// upgrade station music (#1448), entrance
// themes (#303), spray sounds (#306), mention sounds (#2013) and backblings (#332). A weapon
// item is a custom weapon, given by titan-robotweapons (#1650). Replaces
// titan/item/type/{emote,spray,battlecall,mediccry,taunt,ubercharge,deathcry,
// rem,trail,dispenser,weapon,function}.sp and the cosmetic hooks of
// titan/item/function/event.sp.
//
// The equipped items come from the `loadout` snapshot section and the viewer's
// sound settings from `settings` (titan-api getters, cached on load/update,
// never read in hot paths). Kept on disk: only which item files players here
// wear (worn.sp, #1848).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN
#undef REQUIRE_EXTENSIONS
#include <clientprefs>
#define REQUIRE_EXTENSIONS
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/lowperf>
#include <titan/common/chat>
#include <titan/common/contentfile>
#include <titan/version>
#include <titan/common/entity>
#include <titan/effect-end>
#include <titan/common/hudplace>
#include <titan/common/particle>
#include <titan/common/shimmer>
#include <titan/common/string>
#include <titan/common/tf2>
#include <titan/hidden>
#include <titan/disguise>
#include <titan/slender>
#include <titan/overhead>
#include <titan/effects>

#undef REQUIRE_PLUGIN
#define TITAN_AFK_WATCH
#include <titan/afk>
#include <titan/items>
#include <titan/modes>
#include <titan/seasonal>
#define REQUIRE_PLUGIN

#include "titan-effects/globals.sp"
#include "titan-effects/paint.sp"
#include "titan-effects/slotmenu.sp"
#include "titan-effects/stocksounds.sp"
#include "titan-effects/cache.sp"
#include "titan-effects/sound.sp"
#include "titan-effects/voice.sp"
#include "titan-effects/visibility.sp"
#include "titan-effects/emote_pure.sp"
#include "titan-effects/afk_sprite.sp"
#include "titan-effects/emote_build.sp"
#include "titan-effects/emote.sp"
#include "titan-effects/emote_layout.sp"
#include "titan-effects/emote_unusual.sp"
#include "titan-effects/entrance.sp"
#include "titan-effects/spraysound.sp"
#include "titan-effects/spray.sp"
#include "titan-effects/battlecall.sp"
#include "titan-effects/mediccry.sp"
#include "titan-effects/mentionsound.sp"
#include "titan-effects/ubermusic_pure.sp"
#include "titan-effects/ubermusic.sp"
#include "titan-effects/reactions.sp"
#include "titan-effects/deathcry.sp"
#include "titan-effects/rem.sp"
#include "titan-effects/trail.sp"
#include "titan-effects/hidetrails.sp"
#include "titan-effects/backbling.sp"
#include "titan-effects/worn_pure.sp"
#include "titan-effects/worn.sp"
#include "titan-effects/disguise.sp"
#include "titan-effects/dispenser.sp"
#include "titan-effects/spawnmusic.sp"
#include "titan-effects/upgrademusic.sp"
#include "titan-effects/roundstart.sp"
#include "titan-effects/roundmusic.sp"
#include "titan-effects/volume.sp"
#include "titan-effects/music.sp"
#include "titan-effects/natives.sp"

public Plugin myinfo =
{
	name = "Titan Effects",
	author = "Titan",
	description = "Item effects: emotes, sprays, voice items, reactions, REM, trails, dispenser themes, spawn music, round start music, round music, upgrade station music, entrance themes, spray sounds, mention sounds, backblings",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Natives_Register();
	TitanSlender_MarkOptional();
	MarkNativeAsOptional("TitanConsumables_TakeEncore");
	MarkNativeAsOptional("TitanAPI_ReadSavedItems");
	RegPluginLibrary(TITAN_EFFECTS_LIBRARY);
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Emote_Init();
	Spray_Init();
	SpraySound_Init();
	Entrance_Init();
	BattleCall_Init();
	MedicCry_Init();
	Reactions_Init();
	DeathCry_Init();
	Rem_Init();
	Trail_Init();
	HideTrails_Init();
	Paint_Init();
	Backbling_Init();
	Dispenser_Init();
	SpawnMusic_Init();
	UpgradeMusic_Init();
	RoundStart_Init();
	RoundMusic_Init();
	Volume_Init();
	Music_Init();
	Disguise_Init();
	Worn_Init();
}

public void OnAllPluginsLoaded()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bIdleSystem = LibraryExists("idlesystem");
	Worn_FillOnce();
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
			Backbling_Remove(client);
			Titan_DisguiseReset(client);
		}
	}
	Dispenser_StopAll();
	UpgradeMusic_StopAll();
	SpawnMusic_StopAll();
	RoundStart_StopAll();
	RoundMusic_StopAll();
	UberMusic_StopAll();
	Worn_Save();
	Titan_EndEffectsNow();
}

public void OnMapStart()
{
	PrecacheModel(EMOTE_DUMMY_MODEL, true);
	AfkSprite_OnMapStart();
	Backbling_OnMapStart();
	PrecacheSound(SOUND_SPRAY, true);
	Entrance_OnMapStart();
	Dispenser_OnMapStart();
	Rem_OnMapStart();
	SpawnMusic_OnMapStart();
	UpgradeMusic_OnMapStart();
	RoundStart_OnMapStart();
	RoundMusic_OnMapStart();
	Voice_OnMapStart();
	Reactions_OnMapStart();
}

/** After every plugin's OnMapStart, so the default content is in the downloads table. */
public void OnConfigsExecuted()
{
	Worn_OnConfigsExecuted();
	HideTrails_OnConfigsExecuted();
}

public void OnMapEnd()
{
	BattleCall_OnMapEnd();
	UberMusic_OnMapEnd();
	Worn_OnMapEnd();
	Titan_EffectsLogMap();
}

public void OnEntityDestroyed(int entity)
{
	Dispenser_OnEntityDestroyed(entity);
}

public void OnClientPutInServer(int client)
{
	Cache_Reset(client);
	Backbling_Reset(client);
	Emote_OnClientPutInServer(client);
	EmoteLayout_Enlarge(client, 0.0);
	EmoteUnusual_SetRoyale(client, ROYALE_NONE);
	Sound_ClearVoice(client);
	SpawnMusic_Reset(client);
	UpgradeMusic_Reset(client);
	RoundStart_Reset(client);
	Rem_Reset(client);
	RoundMusic_Reset(client);
}

public void OnClientDisconnect(int client)
{
	Titan_DisguiseReset(client);
	Emote_Remove(client, false);
	Trail_Remove(client);
	HideTrails_Reset(client);
	Backbling_Remove(client);
	Sound_ClearVoice(client);
	UpgradeMusic_Stop(client);
	UpgradeMusic_Reset(client);
	SpawnMusic_Stop(client);
	SpawnMusic_Reset(client);
	RoundStart_Reset(client);
	Rem_Reset(client);
	RoundMusic_Stop(client);
	RoundMusic_Reset(client);
	UberMusic_OnClientDisconnect(client);
	Cache_Reset(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_Load(client);
	Rem_OnPlayerLoaded(client);
	Trail_OnLoadoutChanged(client);
	Backbling_OnLoadoutChanged(client);
	UpgradeMusic_OnLoadoutChanged(client);
	RoundStart_OnLoadoutChanged(client);
	Rem_OnLoadoutChanged(client);
	SpawnMusic_OnLoadoutChanged(client);
	RoundMusic_OnLoadoutChanged(client);
}

public void TitanMode_OnChanged(const char[] id, const char[] gamemode)
{
	Rem_OnModeChanged();
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "loadout") || StrEqual(section, "settings"))
	{
		bool music = g_Settings[client].music;
		Cache_Load(client);
		Trail_OnLoadoutChanged(client);
		Backbling_OnLoadoutChanged(client);
		UpgradeMusic_OnLoadoutChanged(client);
		RoundStart_OnLoadoutChanged(client);
		Rem_OnLoadoutChanged(client);
		SpawnMusic_OnLoadoutChanged(client);
		RoundMusic_OnLoadoutChanged(client);
		if (music && !g_Settings[client].music)
		{
			Music_Silence(client);
		}
	}
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	Emote_Remove(client, false);
	Trail_Remove(client);
	Backbling_Remove(client);
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	Titan_DisguiseOnCondition(client, condition, true);
	if (Titan_DisguiseHides(condition))
	{
		Disguise_Hide(client);
	}
	if (condition == TFCond_Disguising || condition == TFCond_Taunting)
	{
		Emote_OnAction(client, true);
	}
	if (condition == TFCond_Taunting)
	{
		Reactions_OnTaunt(client);
	}
	if (Titan_HidesCondition(condition) && Effects_IsHuman(client) && IsPlayerAlive(client))
	{
		Trail_Remove(client);
		Backbling_Remove(client);
		Emote_Hide(client);
	}
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	Titan_DisguiseOnCondition(client, condition, false);
	if (Titan_HidesCondition(condition) && Effects_IsHuman(client))
	{
		RequestFrame(Frame_EffectsUnhide, GetClientUserId(client));
	}
}

/** Chat counts as a seen action for the AFK sprite. */
public void OnClientSayCommand_Post(int client, const char[] command, const char[] sArgs)
{
	if (client > 0)
	{
		Emote_OnAction(client);
	}
}
