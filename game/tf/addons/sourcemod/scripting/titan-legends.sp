// titan-legends — Defeat the 7 Legends (Return of the Legends season event).
// Seven legend bosses each have one health pool shared by every game server.
// On Machine Attacks (mvm_ maps) and Attack on Teufort servers this plugin
// polls the awake legends (`GET /legends`, every minute and on map start),
// turns one robot per wave into a giant legend robot (class, weapons and
// cosmetics by defindex, robot health, name, power; in a one-wave mission a
// new one every titan_legends_single_wave_interval seconds after the last one
// left, #910) and reports the fight. A Machine Attacks map (titan_legends_story_maps,
// #1155) brings its own story boss: no wave, cadence or egg legend there, only
// sm_spawnlegend. The fight:
// - counter `legend:<legendId>`: damage a player dealt to the legend robot,
//   each hit capped at 150 (law `boss_damage` like titan-seasonal/boss.sp; on
//   a robot server the hit still deals all its damage, mvm-boss.sp #1294; on
//   x1000 in pool points, a part of the damage, spawn-options.sp #1464);
// - `legend.killed` {killer, legendId, remaining}: the robot died; `remaining`
//   is the pool points no scored hit took (0 when every hit scored whole);
// - `legend.wave.lost` {legendId}: the robots won a wave with the legend
//   alive (the legend heals 2% of its pool), once per wave.
// On every server, while a legend is awake, what players do hits the legend
// at the front: counter `legend:do:<code>` for each Titan Law code of the
// shared damage table (kills, captures, tanks, buildings, revives, healing,
// the weak points); the API applies the rate (fight.sp Fight_OnLaw).
// - `legend.loot` {hitters, legendId, life}: right after `legend.killed`,
//   each human hitter's damage to that robot; the API rolls the robot loot
//   (robot-loot.sp, #863).
// A killed legend robot drops its signature weapon for a player of its class
// to fight with (weapon-drop.sp, weapon-hold.sp, #863). Every server prints
// the community target of the rotation and when the next takes over
// (target.sp, #871). On a robot server a legend only spawns or teleports
// where robots walk on from, a stuck one is moved back to the robots' path,
// and none is left in play with the spawn room shield (unstick.sp, #1272).
// There a legend never takes the bomb or a gate, is no wave member and hunts
// the defenders (mvm-boss.sp, #1294); on MvM it is a support robot, so no
// group and no wave waits for it (mvm-support.sp, #1840).
// The legend fights on the robots' side (BLU, or RED when the humans play
// BLU). Its robot health grows with the humans and by mode (scale.sp, #1052).
// On a normal server (no robots) a neutral legend comes every
// titan_legends_normal_interval seconds: a bot both teams fight (neutral.sp,
// #862). Admins spawn, remove and list legends (admin.sp, #898), a spawn with
// its own health and size (spawn-options.sp, #1081). A legend shows TF2's boss
// health bar at the top of the screen (bossbar.sp, #1082).
// A scheduled raid (#383) of this server keeps a legend coming from start to
// end; `!raids` lists every server's raids with a connect box (raids.sp).
// The Legend Eggs of titan-consumables hatch a legend by slot through the
// natives of <titan/legends> on the same spawn path; an egg legend drops robot
// loot but never touches the pool (egg.sp, #1075).
// A legend's healer escort (#1002) is a Medic robot that follows and heals
// it on robot servers, and chat lines on normal ones (escort.sp).
// Several legends may be out at once (#1080), up to titan_legends_max_active:
// each has its own slot (globals.sp g_iBoss[] ...), fight, power, boss bar
// share and side; a wave still brings one pool legend at a time, and the
// neutral cadence one of its own, while admins and eggs may add more.
// A legend whose pool is empty or that left the list is despawned. Names and
// loadouts come from the API (the roster is data); nothing here names a player.
// Optional dependencies: tf2attributes (required to spawn a legend: robot
// health and giant attributes), tf_econ_data (weapons; without it the robot
// keeps its own), titan-law (law progress).
//
// Modules (titan-legends/*.sp): pure, pure-scale, globals, poll, spawn,
// spawn-items, fight, fight-log, fight-rules, larper, powers, signature, signature-skills, weapon-pure,
// weapon-hold, weapon-give, weapon-copies, weapon-drop, weapon-pickup, weapon-letgo, weapon-names,
// robot-loot, target-pure, target, scale,
// neutral-place, neutral-player, neutral-bots, neutral, neutral-fight, neutral-board, guest, guest-move, neutral-hunt, neutral-log, admin, egg-pure, egg, playerlook,
// stats, spawn-options, bossbar, killfeed, unstick, mvm-boss, mvm-support, escort, raids, egg-roster.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <dhooks>
#include <ripext>
#include <titan/api>
#include <titan/common/chat>
#include <titan/version>
#include <titan/nopay>
#include <titan/botwalk>
#include <titan/common/entity>
#include <titan/common/fit>
#include <titan/common/hudplace>
#include <titan/common/number>
#include <titan/common/particle>
#include <titan/common/worldtext>
#include <titan/common/tf2>
#include <titan/hidden>
#include <titan/overhead>
#include <titan/spots>
#include <titan/difficulty>
#include <titan/events/presentation-gamemodes>
#include <titan/legends>
#undef REQUIRE_PLUGIN
#include <tf2attributes>
#include <titan/autoplay>
#include <titan/found-weapon>
#include <titan/law>
#include <titan/modes>
#include <titan/mvm-upgrades>
#include <titan/skin-copy>
#include <titan/x1000>
#define REQUIRE_PLUGIN

#include "titan-legends/pure.sp"
#include "titan-legends/pure-scale.sp"
#include "titan-legends/egg-pure.sp"
#include "titan-legends/globals.sp"
#include "titan-legends/poll.sp"
#include "titan-legends/egg-roster.sp"
#include "titan-legends/heal.sp"
#include "titan-legends/escort.sp"
#include "titan-legends/spawn.sp"
#include "titan-legends/spawn-items.sp"
#include "titan-legends/fight.sp"
#include "titan-legends/fight-contract.sp"
#include "titan-legends/fight-log.sp"
#include "titan-legends/hit-guard.sp"
#include "titan-legends/fight-rules.sp"
#include "titan-legends/larper.sp"
#include "titan-legends/powers.sp"
#include "titan-legends/signature.sp"
#include "titan-legends/signature-skills.sp"
#include "titan-legends/weapon-pure.sp"
#include "titan-legends/weapon-hold.sp"
#include "titan-legends/weapon-give.sp"
#include "titan-legends/weapon-copies.sp"
#include "titan-legends/weapon-drop.sp"
#include "titan-legends/weapon-pickup.sp"
#include "titan-legends/weapon-letgo.sp"
#include "titan-legends/weapon-names.sp"
#include "titan-legends/robot-loot.sp"
#include "titan-legends/target-pure.sp"
#include "titan-legends/target.sp"
#include "titan-legends/scale.sp"
#include "titan-legends/neutral-place.sp"
#include "titan-legends/neutral-player.sp"
#include "titan-legends/neutral-bots.sp"
#include "titan-legends/neutral.sp"
#include "titan-legends/neutral-fight.sp"
#include "titan-legends/guest.sp"
#include "titan-legends/guest-move.sp"
#include "titan-legends/neutral-hunt.sp"
#include "titan-legends/neutral-log.sp"
#include "titan-legends/admin.sp"
#include "titan-legends/egg.sp"
#include "titan-legends/playerlook.sp"
#include "titan-legends/stats.sp"
#include "titan-legends/spawn-options.sp"
#include "titan-legends/bossbar.sp"
#include "titan-legends/killfeed.sp"
#include "titan-legends/unstick.sp"
#include "titan-legends/mvm-boss.sp"
#include "titan-legends/mvm-support.sp"
#include "titan-legends/raids.sp"

public Plugin myinfo =
{
	name = "Titan Legends",
	author = "Titan",
	description = "Defeat the 7 Legends: legend boss robots with a health pool shared by every server",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Spawn_MarkOptional();
	Signature_MarkOptional();
	WeaponDrop_MarkOptional();
	WeaponPickup_RegisterNatives();
	WeaponLetGo_RegisterNatives();
	Egg_RegisterNatives();
	NeutralLog_RegisterNatives();
	Guest_RegisterNatives();
	PlayerLook_RegisterNatives(); // the "Be Legend" items (#1229)
	NeutralPlayer_RegisterNatives(); // both teams against a player boss (#1904)
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases"); // FindTarget's answers
	g_hHud = CreateHudSynchronizer();
	Legends_LoadGameData();
	LogMessage("titan-legends: menu sweep, !raids offers only raids you can join (#2029)");
	g_cvSingleWaveInterval = CreateConVar("titan_legends_single_wave_interval", "300",
		"Seconds after a legend leaves before the next one joins a one-wave MvM mission (0 = one legend per wave)",
		_, true, 0.0);
	g_cvMaxActive = CreateConVar("titan_legends_max_active", "3",
		"Most legends out at once on this server (#1080): wave, neutral, admin and Legend Egg legends together, bots coming included",
		_, true, 1.0, true, float(MAX_LEGENDS_ACTIVE));
	g_cvStoryMaps = CreateConVar("titan_legends_story_maps", LEGENDS_STORY_MAPS,
		"Map prefixes (space separated, any case) whose story has its own boss: no wave, cadence or egg legend there, only sm_spawnlegend (#1155)");
	Larper_Init();
	Fight_Init();
	FightRules_Init(); // no player heals a legend (#1208)

	MvmSupport_Init(); // on MvM no wave waits for a legend (#1840); its death hook comes before the loot's
	HookEvent("player_spawn", Spawn_OnPlayerSpawn);
	HookEvent("player_death", Fight_OnPlayerDeath);
	HookEvent("player_death", Powers_OnPlayerDeath);
	HookEvent("teamplay_round_start", Fight_OnRoundStart);
	HookEvent("teamplay_round_win", Fight_OnRoundWin);
	HookEvent("object_destroyed", Powers_OnObjectDestroyed);
	HookEventEx("mvm_begin_wave", Fight_OnWaveBegin);
	HookEventEx("mvm_wave_complete", Fight_OnWaveComplete);
	HookEventEx("mvm_wave_failed", Fight_OnWaveFailed);
	Signature_Init();
	KillFeed_Init();
	WeaponDrop_Start();
	RobotLoot_Start();
	Target_Init();
	Scale_Init();
	Neutral_Init();
	NeutralLog_Init();
	LogMessage("legends: the screen text is the name, the health now and in total, and your damage, with no stage (#1839)");
	Guest_Init(); // the special robots other plugins bring to normal servers (#1589)
	Hunt_Init(); // neutral robots hunt players, not objectives (#1960)
	Admin_Register();
	Egg_Init();
	EggRoster_Init(); // all seven for the eggs, from disk until the API answers (#1974)
	LogMessage("legends: a beaten Legend stays beaten: no wave or timed spawn brings one back, only a Legend Egg or staff (#1975)");
	LogMessage("legends: a Legend from an egg drops no items (#1974)");
	Escort_Init(); // the healer escort: a Medic robot by the legend on robot servers (#1002)
	Raids_Init(); // !raids: the scheduled raids of every server (#383)

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bLaw = LibraryExists("titan-law");
	g_bAttrib = LibraryExists("tf2attributes");
	g_bEcon = LibraryExists("tf_econ_data");
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Poll_Now();
	}
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = true;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = true;
	}
	else if (StrEqual(name, "tf_econ_data"))
	{
		g_bEcon = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = false;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = false;
	}
	else if (StrEqual(name, "tf_econ_data"))
	{
		g_bEcon = false;
	}
}

public void OnMapStart()
{
	Legends_Precache();
	Powers_Precache();
	Signature_Precache();
	WeaponDrop_Precache();
	Target_OnMapStart();
	Neutral_OnMapStart();
	Guest_OnMapStart();
	Hunt_OnMapStart();
	Unstick_OnMapStart(); // the spot finder's spawn room self check (#1265)
	Raids_OnMapStart();
	EggRoster_OnMapStart();
	g_iLastSlot = -1;
	g_bWindowOpen = false;
	Poll_Start();
}

public void OnConfigsExecuted()
{
	g_bRobotServer = Legends_IsRobotServer();
	g_bStoryMap = Legends_IsStoryMap();
	Poll_Now();
}

public void OnMapEnd()
{
	// The map change frees the timers (TIMER_FLAG_NO_MAPCHANGE) and the entities.
	g_hPollTimer = null;
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		g_hBossTick[slot] = null;
		g_iBoss[slot] = 0;
		g_iBossUserId[slot] = 0;
		g_iBossNameTag[slot] = INVALID_ENT_REFERENCE;
		g_iBossOrigin[slot] = LEGENDS_ORIGIN_POOL;
		g_bBossNeutral[slot] = false;
		g_iBossFatalRemaining[slot] = -1;
	}
	g_bWindowOpen = false;
	g_bRobotServer = false;
	g_bStoryMap = false;
	Stats_Reset();
	SpawnOpts_Reset();
	BossBar_Reset();
	WeaponDrop_Reset();
	NeutralPlayer_Shutdown();
	Neutral_Shutdown();
}

public void OnEntityCreated(int entity, const char[] classname)
{
	WeaponHold_OnEntityCreated(entity, classname);
	Neutral_OnEntityCreated(entity, classname);
}

public void OnClientPutInServer(int client)
{
	Neutral_OnClientPutInServer(client);
	Guest_OnClientPutInServer(client);
	WeaponNames_OnPutInServer(client);
}

public void OnClientPostAdminCheck(int client)
{
	FightLog_GiveBack(client);
}

public void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	Fight_OnLaw(client, code, amount, client2);
}

public void OnClientDisconnect(int client)
{
	Fight_OnDisconnect(client);
	Hunt_Stop(client);
	Neutral_OnDisconnect(client);
	NeutralPlayer_Clear(client);
	Guest_OnDisconnect(client);
	WeaponHold_OnDisconnect(client);
}

public void OnPluginEnd()
{
	WeaponDrop_Unload();
	int clients[MAX_LEGENDS_ACTIVE];
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		clients[slot] = g_iBoss[slot];
	}
	Spawn_ClearAll();
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		if (clients[slot] != 0 && IsClientInGame(clients[slot]) && IsPlayerAlive(clients[slot]))
		{
			ForcePlayerSuicide(clients[slot]);
		}
	}
	NeutralPlayer_Shutdown();
	Neutral_Shutdown();
	TitanSpots_Cleanup();
	BotWalk_Cleanup();
}
