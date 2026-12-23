// titan-mvm — Mann vs. Machine glue and Novus stats (docs/game/ARCHITECTURE.md
// §10.1 "titan-mvm", §13 presentation-gamemodes, §16.2 I11). Replaces the
// legacy mvm_helper.sp (random mission per map), titan/gamemode/mvm.sp
// (wave announcement, final-wave map vote, holiday bomb models) and the MvM
// parts of titan/event.sp (holiday cash models, power-up runes in spawn rooms,
// "Tank Inbound" HUD, vaccinator wearable fix). New: Novus stats ingestion —
// per-player wave stats are sent as `mvm.wave` when a wave ends (won or lost)
// and `mvm.mission.complete` when the mission is won (server-scoped events;
// the server writes NovusSession / NovusWave / NovusMissionCompletion).
//
// MvM currency stays in game (TF2's own cash); credit/item rewards of waves
// are economy's (`xp:waveCompleted` …) and never sent from here.
//
// Robots scale to the number of human defenders (scale.sp, #615): health and
// damage, and below 6 defenders smaller waves and fewer robots alive at once
// (#1073). With TF2x1000 the mission's difficulty counts too (scale-x1000.sp, #1464).
//
// Players change the mission between waves with !mission (#683). Escort, Raid,
// Demolition, Civilian and Defend the Fort are team contracts of titan-missions
// (sidequest-kinds.sp, #1290, #1503), not missions of this menu.
//
// Modules (titan-mvm/*.sp): globals, mission, mission-pool, mission-pool-list,
// mission-pool-files, catalog, menu, vote, wave, entities, novus, upgrade-files,
// mission-files, mission-files-assets, scale-pure, scale, scale-x1000,
// scale-wave, ma-intel.
// mission-files puts the custom files of the map's missions in the download list and precaches them (#890).
// mission-pool, mission-pool-list and mission-pool-files: the missions staff switched on for
// this server in the admin panel, and the files of those that do not ship with the servers (#1488).
// ma-intel lets RED humans take the buff intel of the Machine Attacks maps,
// which MvM itself never lets defenders pick up (#987).
// chaos, chaos-pure and chaos-effects: Chaos mode on Machine Attacks maps and
// Nightmare missions, voted on with !chaos, with an effect vote every minute (#693).
// chaos-mission: where Chaos may run, judged on the mission running now (#1291).
// ma-vanilla: the Machine Attacks features that need no Machine Attacks map (Chaos) on
// every mvm_ map (titan_mvm_ma_vanilla, #307), with a log line per map of what runs.
// ready: AFK defenders are readied up between waves (#1154). fast: Fast mode,
// 30,000 starting cash and waves that ready up on their own (titan_mvm_fast or
// a !fastmode vote, #1150).
// stall: staff alert when robots stop spawning in an active wave or the wave
// stays at 0 with humans on (admin.log mvmStalled, #411).
// cash: MvM cash past TF2's 30,000 cap (CTFPlayer::AddCurrency detour, #1381). cash-keep: cash given
// by Set Cash or a Cash Pack stays after a lost wave (TitanMvm_GiveCash, #1327). cash-carry and
// cash-carry-pure: a Cash Pack used in setup carries over when the mission changes first (#1539).
// inspect-cash: the real cash of the player you inspect, in chat (#1327).
// Renown's robot features (#883), each with its own titan_mvm_* switch: charge,
// charge-pure, charge-look, charge-name, charge-boost, charge-chaos and charge-storm (Overclocked, gold
// Australium and purple Cursed robots, the Overcharge Storm), boss, boss-pure and boss-spawn (Halloween
// bosses join a wave), last and last-pure (outlines on the last robots, !spot), walls
// (robots stuck in a wall), stuck and stuck-pure (robots that get nowhere, #1543), navfix (spots
// of a map robots get stuck in, #1543), mods, mods-pure, mods-respawn and mods-menu (run modifiers,
// !mvmmod).
// times and times-pure: how long each wave and the mission took, the best ranked time and new
// records in chat, !times and the run timer, and what keeps a run off the ranked boards (#1443).
// guide, guide-file, guide-show and guide-pure: help on Machine Attacks maps when the team is stuck, and !hint (#1603).
// rating and rating-pure: 1 to 5 stars for the mission's time, a grade for the credits picked up and
// the bonus XP of both; the star times before and during the run (#1483).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#include <titan/economy>
#define TITAN_AFK_WATCH
#include <titan/afk>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/number>
#include <titan/common/chat>
#include <titan/common/particle>
#include <titan/common/worldtext>
#include <titan/overhead>
#include <titan/events/presentation-gamemodes>
#include <titan/events/server-admin>
#include <titan/spots>
#include <titan/difficulty>
#include <entitylump>
#include <titan/giant>
#include <titan/readyvote>

#include "titan-mvm/globals.sp"
#include "titan-mvm/mission.sp"
#include "titan-mvm/mission-pool.sp"
#include "titan-mvm/mission-pool-list.sp"
#include "titan-mvm/mission-pool-files.sp"
#include "titan-mvm/catalog.sp"
#include "titan-mvm/vote.sp"
#include "titan-mvm/menu.sp"
#include "titan-mvm/wave.sp"
#include "titan-mvm/entities.sp"
#include "titan-mvm/novus.sp"
#include "titan-mvm/upgrade-files.sp"
#include "titan-mvm/mission-files.sp"
#include "titan-mvm/mission-files-assets.sp"
#include "titan-mvm/scale-pure.sp"
#include "titan-mvm/scale.sp"
#include "titan-mvm/scale-x1000.sp"
#include "titan-mvm/scale-wave.sp"
#include "titan-mvm/ma-intel.sp"
#include "titan-mvm/ma-intel-near.sp"
#include "titan-mvm/ma-vanilla.sp"
#include "titan-mvm/chaos-pure.sp"
#include "titan-mvm/chaos.sp"
#include "titan-mvm/chaos-effects.sp"
#include "titan-mvm/chaos-mission.sp"
#include "titan-mvm/fast.sp"
#include "titan-mvm/ready.sp"
#include "titan-mvm/stall.sp"
#include "titan-mvm/cash.sp"
#include "titan-mvm/cash-keep.sp"
#include "titan-mvm/cash-carry-pure.sp"
#include "titan-mvm/cash-carry.sp"
#include "titan-mvm/inspect-cash.sp"
#include "titan-mvm/charge-pure.sp"
#include "titan-mvm/charge.sp"
#include "titan-mvm/charge-look.sp"
#include "titan-mvm/charge-name.sp"
#include "titan-mvm/charge-boost.sp"
#include "titan-mvm/charge-chaos.sp"
#include "titan-mvm/charge-storm.sp"
#include "titan-mvm/boss-pure.sp"
#include "titan-mvm/boss.sp"
#include "titan-mvm/boss-spawn.sp"
#include "titan-mvm/last-pure.sp"
#include "titan-mvm/last.sp"
#include "titan-mvm/walls.sp"
#include "titan-mvm/stuck-pure.sp"
#include "titan-mvm/stuck.sp"
#include "titan-mvm/navfix.sp"
#include "titan-mvm/mods-pure.sp"
#include "titan-mvm/mods.sp"
#include "titan-mvm/mods-respawn.sp"
#include "titan-mvm/mods-menu.sp"
#include "titan-mvm/times-pure.sp"
#include "titan-mvm/times.sp"
#include "titan-mvm/guide-pure.sp"
#include "titan-mvm/guide-file.sp"
#include "titan-mvm/guide-show.sp"
#include "titan-mvm/guide.sp"
#include "titan-mvm/rating-pure.sp"
#include "titan-mvm/rating.sp"
#if defined TITAN_LIVETEST
#include <titan/test>
#include "titan-mvm/livetest.sp"
#endif

public Plugin myinfo =
{
	name = "Titan MvM",
	author = "Titan",
	description = "MvM missions, wave announcements, holiday models and Novus stats",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Vote_MarkOptional();
	Pool_MarkOptional();
	AutoUpgrade_MarkOptional();
	CashKeep_CreateNative();
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	Mission_Init();
	Vote_Init();
	Menu_Init();
#if defined TITAN_LIVETEST
	LiveTest_Init();
#endif
	Wave_Init();
	Novus_Init();
	Scale_Init();
	MaIntel_Init();
	MaVanilla_Init();
	Chaos_Init();
	Fast_Init();
	Ready_Init();
	Stall_Init();
	Cash_Init();
	CashKeep_Init();
	CashCarry_Init();
	Charge_Init();
	Boss_Init();
	Last_Init();
	Walls_Init();
	Stuck_Init();
	Mods_Init();
	Times_Init();
	Rating_Init();
	Guide_Init();
	for (int client = 1; client <= MaxClients; client++)
	{
		Mvm_ResetClient(client);
		if (g_bApi && Mvm_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Mvm_LoadSettings(client);
		}
	}
	if (g_bApi)
	{
		Holiday_Load();
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Holiday_Load();
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
}

public void OnMapStart()
{
	Novus_OnMapStart();
	UpgradeFiles_OnMapStart();
	Pool_OnMapStart(); // before anything reads the map's missions
	Mission_LoadRandom();
	MissionFiles_OnMapStart();
	Scale_Reset();
	Scale_Update();
	MaIntel_OnMapStart();
	Chaos_OnMapStart();
	Ready_OnMapStart();
	Stall_OnMapStart();
	Charge_OnMapStart();
	Boss_OnMapStart();
	Last_OnMapStart();
	Walls_OnMapStart();
	Stuck_OnMapStart();
	NavFix_OnMapStart();
	Mods_OnMapStart();
	CashKeep_OnMapStart();
	CashCarry_OnMapStart();
	Times_OnMapStart();
	Rating_OnMapStart();
	Guide_OnMapStart();
}

public void OnConfigsExecuted()
{
	MaVanilla_OnConfigsExecuted();
}

public void OnMapEnd()
{
	Mission_OnMapEnd();
	Rating_OnMapEnd();
	Guide_OnMapEnd();
	Chaos_OnMapEnd();
	Fast_OnMapEnd();
	Charge_OnMapEnd();
	Boss_OnMapEnd();
	Last_OnMapEnd();
	Mods_OnMapEnd();
	// TF2 sets up the next map's robots with tf_mvm_max_invaders: the server's own value.
	Scale_Reset();
}

public void OnPluginEnd()
{
	Scale_Reset();
	Charge_OnPluginEnd();
	Boss_OnPluginEnd();
	Last_OnPluginEnd();
	Mods_OnPluginEnd();
	Cash_OnPluginEnd();
	Rating_OnPluginEnd();
	Guide_OnPluginEnd();
}

public void OnClientDisconnect_Post(int client)
{
	Scale_Update();
}

public void OnClientCookiesCached(int client)
{
	Times_OnCookies(client);
	Guide_OnCookies(client);
}

public void OnClientDisconnect(int client)
{
	Novus_OnDisconnect(client);
	Scale_OnDisconnect(client);
	MaIntel_OnDisconnect(client);
	Chaos_OnDisconnect(client);
	Fast_OnDisconnect(client);
	Ready_OnDisconnect(client);
	Charge_OnDisconnect(client);
	Boss_OnDisconnect(client);
	Last_OnDisconnect(client);
	Walls_OnDisconnect(client);
	Stuck_OnDisconnect(client);
	Mods_OnDisconnect(client);
	InspectCash_OnDisconnect(client);
	Times_OnDisconnect(client);
	Guide_OnDisconnect(client);
	Mvm_ResetClient(client);
}

/** Buying upgrades is being there: idlesystem sees no keys in that menu (#1154). */
public Action OnClientCommandKeyValues(int client, KeyValues kv)
{
	char section[32];
	if (!kv.GetSectionName(section, sizeof(section)))
	{
		return Plugin_Continue;
	}
	if (strncmp(section, "MVM_", 4, false) == 0)
	{
		TitanAfk_Touch(client);
	}
	InspectCash_OnCommand(client, section);
	return Plugin_Continue;
}

public void TitanAPI_OnBootstrap()
{
	Holiday_Load();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Mvm_LoadSettings(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "settings"))
	{
		Mvm_LoadSettings(client);
	}
}

public void OnEntityCreated(int entity, const char[] classname)
{
	Entities_OnCreated(entity, classname);
	MaIntel_OnCreated(entity, classname);
	Boss_OnEntityCreated(entity, classname);
	Mods_OnEntityCreated(entity, classname);
}

public void OnEntityDestroyed(int entity)
{
	MaIntel_OnDestroyed(entity);
	ScaleX1000_OnDestroyed(entity);
}
