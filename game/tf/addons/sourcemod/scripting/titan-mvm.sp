// titan-mvm — Mann vs. Machine glue and Novus stats (docs/game/ARCHITECTURE.md §10.1 "titan-mvm", §13
// presentation-gamemodes, §16.2 I11): random missions, wave announcements, holiday models. Per-player wave
// stats are sent as `mvm.wave` and `mvm.mission.complete` (the server writes the Novus rows). TF2's cash stays in game.
// Robots scale to the number of human defenders (scale.sp, #615): health and damage, and below 6 defenders smaller waves
// and fewer robots alive at once (#1073). With TF2x1000 the mission's difficulty counts too (scale-x1000.sp, #1464).
// !mission changes the mission between waves (#683). Escort, Raid and the like are team contracts of titan-missions (#1290).
// Modules (titan-mvm/*.sp), those whose name does not say enough:
// scale-big: less of the x1000 factor for robots with very high health. scale-result: one log line for every wave that
// ends, on every map (#1855). tank-line and tank-line-pure: the health of a new tank in chat and in the HUD (#1694).
// mission-files: custom files of the map's missions, downloaded and precached (#890, #1690); -walk: after a switch. mission-pool, -list and
// -files: the missions staff switched on for this server, and files that do not ship with it (#1488). ma-intel lets RED
// humans take the buff intel of the Machine Attacks maps (#987); ma-bonus, -pure: one on other maps (#1792). chaos, -*:
// Chaos mode in every MvM game (#1645), voted on with !chaos, with an effect vote every minute (#693). chaos-mission:
// where Chaos may run, judged on the mission running now (#1291). ma-vanilla: which Machine Attacks features run on the
// map (#307, #1345), with a log line per map; ma-robots: robot settings there that TF2 refuses (#5436); ma-pens: robots in a pen wall (#5730). ready: AFK
// defenders are readied up between waves (#1154). fast: 30,000 starting cash and waves that ready up on their own (!fastmode, #1150).
// stall: staff alert for a wave that is stuck (#411). cash: MvM cash past TF2's 30,000 cap (CTFPlayer::AddCurrency detour, #1381). cash-keep: cash given by Set
// Cash or a Cash Pack stays after a lost wave (TitanMvm_GiveCash, #1327). cash-carry, -pure: a Cash Pack used in setup
// carries over when the mission changes first (#1539). cash-reach: every class collects money from as far as a Scout
// (#2903). bullets and bullet-limit: a gun fires at most 3 times its bullets, with the same damage. On Machine Attacks
// maps: ma-weapon-bans (#1453). quiet: fewer effects on a map that crashed players' games (#1453). upgrade-net: a big upgrade buy no longer overflows the player's connection (#900).
// upgrade-refund: a full refund gives the kit once, not once for each upgrade step (#1675). upgrade-sum: a buy adds up
// what the player spent once, not once for each upgrade they own (#3476). inspect-cash: the real cash of
// the player you inspect, in chat (#1327). sentry-refill, -pure: a dispenser slowly refills the shells and rockets of
// a sentry next to it (#1929). disposable, -pure: at most two disposable sentries per player (#3467).
// hud-long, -pure: an on-screen text that TF2 refuses is shortened (#3504).
// upgrade-lists, -*: each player their own upgrade list on Machine Attacks (#1675).
// upgrade-extended, -*: more upgrades at the station of the other MvM maps, off by default (#1640). autoupgrade-carry:
// a slot's upgrades work on a robot, Legend or loadout weapon in it too (#1647). Renown's robot features (#883), each
// with its own titan_mvm_* switch: charge, charge-* (Overclocked, gold Australium and purple Cursed robots, the
// Overcharge Storm; charge-network, -pure: the Storms all servers have at the same moment, #1973; charge-guest: such a
// robot joins a normal server now and then, #1589; charge-gold: the gold body of an Australium one, #1711; special, -*:
// staff bring such robots in on MvM maps or turn living ones, for no reward, #1639), boss, -* (Halloween bosses join a
// wave), last, -pure (outlines on the last robots, !spot), walls (robots stuck in a wall), stuck, -pure (robots that
// get nowhere, #1543), tank-stuck, -pure (tanks that are stuck or off their path, #1853), navfix (spots of a map robots
// get stuck in, #1543), mods, -* (run modifiers, !mvmmod), heads (robots leave their head, an item to keep), spells, -*
// (spell books robots drop, H or !spell), perks, -* (a perk after every won wave, !perk), extras (what these share).
// times, -*: the time of each wave and mission, records in chat, !times, and what makes a run unranked (#1443) or
// invalid (#1831, titan/cheat-commands.inc); times-ask: a command that ends a ranked run asks first, and !validrun
// (#1982). wave-afk, -pure: AFK time per player (#1985). versions, -pure: what it was played with (#1845). timer,
// -pure: clock, best times and stars on screen (#1653). guide, -file, -show, -live, -hold, -pure: help when stuck on Machine Attacks,
// !hint (#1603). rating, -pure: stars, credit grade, bonus XP (#1483); rating-rewards: paid records (#1980);
// rating-load, -pure, -times: star times in the mission file; rating-left: what it still sends (#4444). late-cash: money picked up after a won wave (#4723). records, -*: !records (#1913). buffs, -*: !buffs (#2006). wave-team: team size (#1443).
// commands: what a player's game sends with values, at the station and for spells.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#include <titan/economy>
#define TITAN_AFK_WATCH
#include <titan/afk>
#include <titan/autoplay>
#include <titan/slender>
#include <titan/legends>
#include <titan/hud>
#include <titan/law>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <profiler>
#include <titan/api>
#include <titan/lowperf>
#include <titan/version>
#include <titan/common/number>
#include <titan/common/chat>
#include <titan/common/fit>
#include <titan/common/hudplace>
#include <titan/common/particle>
#include <titan/common/worldtext>
#include <titan/overhead>
#include <titan/events/items>
#include <titan/events/presentation-gamemodes>
#include <titan/staff-alert>
#include <titan/spots>
#include <titan/spots/spread>
#include <titan/difficulty>
#include <entitylump>
#include <titan/giant>
#include <titan/mvm-cash>
#include <titan/gold-robot>
#include <titan/gold-weapon>
#include <titan/readyvote>
#include <titan/cheat-commands>
#include <titan/weapon-rarity>

#include "titan-mvm/globals.sp"
#include "titan-mvm/mission.sp"
#include "titan-mvm/mission-pool.sp"
#include "titan-mvm/mission-pool-list.sp"
#include "titan-mvm/mission-pool-files.sp"
#include "titan-mvm/catalog.sp"
#include "titan-mvm/native-votes.sp"
#include "titan-mvm/vote.sp"
#include "titan-mvm/menu.sp"
#include "titan-mvm/wave-flag-pure.sp"
#include "titan-mvm/wave.sp"
#include "titan-mvm/entities.sp"
#include "titan-mvm/tank-line-pure.sp"
#include "titan-mvm/tank-line.sp"
#include "titan-mvm/novus.sp"
#include "titan-mvm/upgrade-files.sp"
#include "titan-mvm/mission-files.sp"
#include "titan-mvm/mission-files-assets.sp"
#include "titan-mvm/mission-files-walk.sp"
#include "titan-mvm/scale-pure.sp"
#include "titan-mvm/scale.sp"
#include "titan-mvm/scale-x1000.sp"
#include "titan-mvm/scale-result.sp"
#include "titan-mvm/scale-tank.sp"
#include "titan-mvm/scale-wave.sp"
#include "titan-mvm/ma-intel.sp"
#include "titan-mvm/ma-intel-near.sp"
#include "titan-mvm/ma-bonus-pure.sp"
#include "titan-mvm/ma-bonus.sp"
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
#include "titan-mvm/cash-reach.sp"
#include "titan-mvm/bullets.sp"
#include "titan-mvm/bullet-limit.sp"
#include "titan-mvm/quiet.sp"
#include "titan-mvm/upgrade-net.sp"
#include "titan-mvm/upgrade-refund.sp"
#include "titan-mvm/upgrade-sum.sp"
#include "titan-mvm/inspect-cash.sp"
#include "titan-mvm/sentry-refill-pure.sp"
#include "titan-mvm/sentry-refill.sp"
#include "titan-mvm/disposable-pure.sp"
#include "titan-mvm/disposable.sp"
#include "titan-mvm/hud-long-pure.sp"
#include "titan-mvm/hud-long.sp"
#include "titan-mvm/charge-pure.sp"
#include "titan-mvm/charge.sp"
#include "titan-mvm/charge-contract.sp"
#include "titan-mvm/charge-look.sp"
#include "titan-mvm/charge-gold.sp"
#include "titan-mvm/charge-name.sp"
#include "titan-mvm/charge-boost.sp"
#include "titan-mvm/charge-chaos.sp"
#include "titan-mvm/charge-storm.sp"
#include "titan-mvm/charge-network-pure.sp"
#include "titan-mvm/charge-network.sp"
#include "titan-mvm/charge-guest.sp"
#include "titan-mvm/scale-big.sp"
#include "titan-mvm/special.sp"
#include "titan-mvm/special-raise.sp"
#include "titan-mvm/special-command.sp"
#include "titan-mvm/special-menu.sp"
#include "titan-mvm/boss-pure.sp"
#include "titan-mvm/boss.sp"
#include "titan-mvm/boss-spawn.sp"
#include "titan-mvm/last-pure.sp"
#include "titan-mvm/last.sp"
#include "titan-mvm/walls.sp"
#include "titan-mvm/stuck-pure.sp"
#include "titan-mvm/stuck.sp"
#include "titan-mvm/tank-stuck-pure.sp"
#include "titan-mvm/tank-stuck.sp"
#include "titan-mvm/navfix.sp"
#include "titan-mvm/mods-pure.sp"
#include "titan-mvm/mods.sp"
#include "titan-mvm/mods-respawn.sp"
#include "titan-mvm/mods-menu.sp"
#include "titan-mvm/extras.sp"
#include "titan-mvm/heads.sp"
#include "titan-mvm/spells.sp"
#include "titan-mvm/spells-cast.sp"
#include "titan-mvm/perks-pure.sp"
#include "titan-mvm/perks.sp"
#include "titan-mvm/perks-effects.sp"
#include "titan-mvm/perks-menu.sp"
#include "titan-mvm/times-pure.sp"
#include "titan-mvm/rating-pure.sp"
#include "titan-mvm/times.sp"
#include "titan-mvm/times-cheats.sp"
#include "titan-mvm/times-ask.sp"
#include "titan-mvm/times-answer.sp"
#include "titan-mvm/versions-pure.sp"
#include "titan-mvm/versions.sp"
#include "titan-mvm/guide-pure.sp"
#include "titan-mvm/guide-file.sp"
#include "titan-mvm/guide-show.sp"
#include "titan-mvm/guide.sp"
#include "titan-mvm/rating.sp"
#include "titan-mvm/rating-rewards.sp"
#include "titan-mvm/timer.sp"
#include "titan-mvm/rating-load-pure.sp"
#include "titan-mvm/rating-left.sp"
#include "titan-mvm/rating-load.sp"
#include "titan-mvm/rating-times.sp"
#include "titan-mvm/episode.sp"
#include "titan-mvm/records.sp"
#include "titan-mvm/buffs.sp"
#include "titan-mvm/commands.sp"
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
	g_bLate = late;
	Mvm_MarkOptional();
	Vote_MarkOptional();
	Pool_MarkOptional();
	AutoUpgrade_MarkOptional();
	CashKeep_CreateNative();
	RatingTimes_CreateNative();
	Special_CreateNatives();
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
	MaBonus_Init();
	MaVanilla_Init();
	ScaleTank_Init();
	Chaos_Init();
	Fast_Init();
	Ready_Init();
	Stall_Init();
	Cash_Init();
	CashKeep_Init();
	CashCarry_Init();
	CashReach_Init();
	UpgradeNet_Init();
	UpRefund_Init();
	UpLists_Init();
	SentryRefill_Init();
	Disposable_Init();
	HudLong_Init();
	Charge_Init();
	Special_Init();
	Boss_Init();
	Last_Init();
	Walls_Init();
	Stuck_Init();
	TankStuck_Init();
	Mods_Init();
	Heads_Init();
	Spells_Init();
	Perks_Init();
	Buffs_Init();
	Times_Init();
	Rating_Init();
	Timer_Init();
	Episode_Init();
	Guide_Init();
	Records_Init();
	Bullets_Init();
	for (int client = 1; client <= MaxClients; client++)
	{
		Mvm_ResetClient(client);
		if (IsClientInGame(client))
		{
			Bullets_ClientIn(client);
		}
		if (g_bApi && Mvm_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Mvm_LoadSettings(client);
		}
	}
	if (g_bApi)
	{
		Holiday_Load();
	}
	Extras_TellReloaded();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Holiday_Load();
	}
	else if (StrEqual(name, "tf_econ_data"))
	{
		AutoCarry_OnEcon();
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
	ScaleTank_Reset();
	Scale_Reset();
	Scale_Update();
	MaIntel_OnMapStart();
	MaBonus_OnMapStart();
	Wave_OnMapStart();
	Chaos_OnMapStart();
	Ready_OnMapStart();
	Stall_OnMapStart();
	Charge_OnMapStart();
	Boss_OnMapStart();
	Last_OnMapStart();
	Walls_OnMapStart();
	Stuck_OnMapStart();
	TankStuck_OnMapStart();
	NavFix_OnMapStart();
	Mods_OnMapStart();
	Heads_OnMapStart();
	Spells_OnMapStart();
	Perks_OnMapStart();
	Buffs_OnMapStart();
	CashKeep_OnMapStart();
	CashCarry_OnMapStart();
	UpgradeNet_OnMapStart();
	Times_OnMapStart();
	Versions_OnMapStart();
	Rating_OnMapStart();
	Timer_OnMapStart();
	Episode_OnMapStart();
	Guide_OnMapStart();
	Records_OnMapStart();
}

public void OnGameFrame()
{
	Timer_OnGameFrame();
}

public void OnConfigsExecuted()
{
	MaVanilla_OnConfigsExecuted();
	UpLists_OnConfigsExecuted();
	UpExt_OnConfigsExecuted();
	Buffs_OnConfigsExecuted();
	Quiet_OnConfigsExecuted();
}

public void OnMapEnd()
{
	Mission_OnMapEnd();
	TankLine_OnMapEnd();
	Rating_OnMapEnd();
	Guide_OnMapEnd();
	Chaos_OnMapEnd();
	Fast_OnMapEnd();
	Charge_OnMapEnd();
	Boss_OnMapEnd();
	Last_OnMapEnd();
	Mods_OnMapEnd();
	Heads_OnMapEnd();
	Spells_OnMapEnd();
	Perks_OnMapEnd();
	Buffs_OnMapEnd();
	Quiet_Off();
	// TF2 sets up the next map's robots with tf_mvm_max_invaders: the server's own value.
	Scale_EndMap();
}

public void OnPluginEnd()
{
	Scale_Reset();
	MaBonus_OnPluginEnd();
	Charge_OnPluginEnd();
	Boss_OnPluginEnd();
	Last_OnPluginEnd();
	Mods_OnPluginEnd();
	Heads_OnPluginEnd();
	Spells_OnPluginEnd();
	Perks_OnPluginEnd();
	Buffs_OnPluginEnd();
	Cash_OnPluginEnd();
	Rating_OnPluginEnd();
	Guide_OnPluginEnd();
	UpLists_OnPluginEnd();
	Bullets_End();
	Quiet_Off();
}

public void OnClientPutInServer(int client)
{
	Bullets_ClientIn(client);
	Quiet_ClientIn(client);
}

public void OnClientDisconnect_Post(int client)
{
	Scale_Update();
}

public void OnClientCookiesCached(int client)
{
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
	Heads_OnDisconnect(client);
	Spells_OnDisconnect(client);
	Perks_OnDisconnect(client);
	Buffs_OnDisconnect(client);
	InspectCash_OnDisconnect(client);
	UpgradeNet_OnDisconnect(client);
	UpLists_OnDisconnect(client);
	Timer_OnDisconnect(client);
	RatingTimes_OnDisconnect(client);
	Guide_OnDisconnect(client);
	Records_OnDisconnect(client);
	Bullets_Forget(client);
	Mvm_ResetClient(client);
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
	Perks_OnEntityCreated(entity, classname);
	Buffs_OnEntityCreated(entity, classname);
	UpLists_OnEntityCreated(entity, classname);
}

public void OnEntityDestroyed(int entity)
{
	MaIntel_OnDestroyed(entity);
	ScaleX1000_OnDestroyed(entity);
	ScaleTank_OnDestroyed(entity);
}
