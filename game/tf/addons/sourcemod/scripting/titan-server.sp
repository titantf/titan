// titan-server — server operations of the server-admin domain (docs/game/ARCHITECTURE.md §10.1).
//
// Live status events + heartbeat snapshot, RCON relay, build/version checks, !seed, !news, the welcome panel,
// the command reference, website/MOTD link commands, fun commands, content
// precache + downloads, the daily restart, gameplay fixes (ghost, unassigned,
// !fix, weapons nobody holds), sm_ga_chat/sm_ga_center broadcasts, the startup-sponsor tip and the
// server cvar enforcement of core.sp, the map pool and the plugins staff switch
// on and off in the admin panel and the server template (mappool.sp, plugins.sp,
// template.sp). Replaces titan/heartbeat.sp, rcon.sp,
// update.sp, seed.sp, news.sp, welcome.sp, titan/command/* (except plus.sp),
// precache.sp, download.sp, titan/sponsored/*, restart.sp, titan/fix/*,
// global.sp, the cvar/hostname/tag code of core.sp / titan-core.sp and its
// team auto-assign, class panel, join welcome window and empty-server reload
// (join.sp, pure.sp), and the
// stock broadcast suppression / custom broadcasts of titan/function/block.sp
// and broadcast.sp (gameevents.sp). The edict watchdog (edicts.sp) keeps the
// engine from running out of edicts on busy x1000 servers. tf2update.sp warns players and
// restarts the server for a TF2 update (titantf/titan#940). staged.sp changes the map when a plugin
// update waited too long (#1527). botquota.sp holds
// tf_bot_quota while every slot is taken (#824); setspawn.sp keeps the hub's
// !setspawn spots out of the enemy spawn (#63); teamguard.sp keeps team player
// lists free of dead entries that crash the server (#1124); launcherlog.sp logs
// whether a joining player has the Titan launcher (#45), and packwarn.sp tells
// one with outdated content packs how to update them and keeps custom content off for
// them until then (#1442, contentoff.sp). joinhelp.sp tells a
// player whose game has no copy of the map what to do (#1584). idle.sp makes this
// an idle server (#1530) and idle-bots.sp keeps its bots off AFK players;
// idle-name.sp gives one of them the name of the titan Steam bot while that is idle (#1332). dropwatch.sp
// logs the moment a player's game goes silent before a "timed out" (#1453), dropgroup.sp the scene when three or more do together,
// droploading.sp when three or more do while they load a map.
// boostlevel.sp puts the boost level of the server in its name, nominations.sp gives a high level more nominated maps (#6311).
// reserved.sp keeps the last free slots for Titan+ members and staff (#1479).
// door.sp lets only signed-up players in for the first minutes of an event (#385).
// netlimits.sp keeps values in the range TF2 can send, so the console stays readable (#1580).
// challenge.sp changes an empty server to the map and mission of a Challenge now request (#1894).
// botred.sp moves bots to RED on maps where every player must join RED (#173).
// botstuck.sp sends a bot that is wedged on a normal map back to its spawn (#2301).
// trains.sp kills a player who is stuck in a train of the map, or in the ground behind it (#2913).
// navmarker.sp keeps the route searches of TF2's bots and CBaseNPC apart, else a server can freeze for good (#2465).
// robotitems.sp gives robots their items without a search through all of TF2's items, else a big wave stops the server (#3473).
// navlookouts.sp spreads a slow step of TF2's navigation data over many frames, else each door can freeze the server (#3443).
// navspawns.sp has TF2 look at each spawn room once at a round start, not once for every spawn point in it (#2834).
// navguns.sp has a Spy bot that looks for a way ask once a frame where a sentry gun stands, else it can freeze the server (#5172).
// resized.sp has TF2 build the shape of a resized prop once, else a map with many of them freezes at each round start (#5312).
// hookkeep.sp keeps hooks on weapons in place between rounds, else each round start freezes the server (#2632).
// freezes.sp logs each frame of 100 ms or more while people play (#2505).
// hitloop.sp stops hits that cause each other without end, which fill the stack and crash the server (#2837).
// arrows.sp empties the list of arrows that a bow keeps like a stickybomb launcher, else a fast bow crashes the server (#6316).
// mapslots.sp keeps the "force melee" zones of maps from closing menus (#2585).
// mapprops.sp mends props, pickups and skies of maps that nobody ever shipped, and offers files that are missing (#3709, #3887, #4200).
// mapsounds.sp gives sounds of maps that nobody has a sound of the game, and old voice lines their mp3 (#5370, #5371).
// voicechat.sp switches voice chat between players (#1919).
// voicelines.sp precaches a listed voice line when it first plays (#1579).
//
// Persistence only through titan-api: reads via TitanAPI_Get / bootstrap
// server sections, writes as `server.*` events (outbox). No SQL.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <basecomm>
#define TITAN_FARMTARGET_OWNER
#include <titan/farmtarget>
#include <titan/chat>
#define TITAN_AFK_WATCH
#include <titan/afk>
#include <titan/botname>
#include <titan/legends>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <sdkhooks>
#include <entitylump>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/nopay>
#include <titan/events/server-admin>
#include <titan/common/chat>
#include <titan/common/contentfile>
#include <titan/common/fit>
#include <titan/common/loading>
#include <titan/common/entity>
#include <titan/common/tf2>
#include <titan/site>
#include <titan/common/number>
#include <titan/common/string>
#include <titan/common/aot-side>
#include <titan/common/time>
#include <titan/common/used-lately>
#include <titan/menu>
#include <titan/search>

#undef REQUIRE_EXTENSIONS
#include <SteamWorks>
#define REQUIRE_EXTENSIONS

#include "titan-server/pure.sp"
#include "titan-server/names.sp"
#include "titan-server/globals.sp"
#include "titan-server/util.sp"
#include "titan-server/boostlevel.sp"
#include "titan-server/nominations_pure.sp"
#include "titan-server/nominations.sp"
#include "titan-server/cvars.sp"
#include "titan-server/idle.sp"
#include "titan-server/idle-maps.sp"
#include "titan-server/idle-bots.sp"
#include "titan-server/idle-name.sp"
#include "titan-server/farm-target.sp"
#include "titan-server/status.sp"
#include "titan-server/heartbeat.sp"
#include "titan-server/rcon.sp"
#include "titan-server/version.sp"
#include "titan-server/seed.sp"
#include "titan-server/news.sp"
#include "titan-server/welcome.sp"
#include "titan-server/commands.sp"
#include "titan-server/links.sp"
#include "titan-server/fun.sp"
#include "titan-server/fun-affection.sp"
#include "titan-server/voicelines.sp"
#include "titan-server/content.sp"
#include "titan-server/restart.sp"
#include "titan-server/tf2update.sp"
#include "titan-server/staged-pure.sp"
#include "titan-server/staged.sp"
#include "titan-server/fixes.sp"
#include "titan-server/broadcast.sp"
#include "titan-server/sponsor.sp"
#include "titan-server/join-pure.sp"
#include "titan-server/join-party.sp"
#include "titan-server/join.sp"
#include "titan-server/contentoff.sp"
#include "titan-server/packwarn.sp"
#include "titan-server/joinhelp.sp"
#include "titan-server/launcherlog.sp"
#include "titan-server/dropgroup-pure.sp"
#include "titan-server/dropgroup.sp"
#include "titan-server/droploading.sp"
#include "titan-server/dropwatch.sp"
#include "titan-server/gameevents.sp"
#include "titan-server/mappool.sp"
#include "titan-server/mapvotes.sp"
#include "titan-server/plugin-rules.sp"
#include "titan-server/plugins.sp"
#include "titan-server/pluginreport.sp"
#include "titan-server/filereport.sp"
#include "titan-server/template.sp"
#include "titan-server/edicts.sp"
#include "titan-server/botquota.sp"
#include "titan-server/setspawn.sp"
#include "titan-server/teamguard.sp"
#include "titan-server/botred.sp"
#include "titan-server/botstuck-pure.sp"
#include "titan-server/botstuck.sp"
#include "titan-server/trains.sp"
#include "titan-server/navmarker.sp"
#include "titan-server/robotitems.sp"
#include "titan-server/navlookouts.sp"
#include "titan-server/navspawns.sp"
#include "titan-server/navguns.sp"
#include "titan-server/resized.sp"
#include "titan-server/hookkeep.sp"
#include "titan-server/arrows.sp"
#include "titan-server/mapthin.sp"
#include "titan-server/mapslots-pure.sp"
#include "titan-server/mapslots.sp"
#include "titan-server/mapprops-pure.sp"
#include "titan-server/mapfiles-pure.sp"
#include "titan-server/mapprops.sp"
#include "titan-server/mapsounds-pure.sp"
#include "titan-server/mapsounds.sp"
#include "titan-server/freezes-pure.sp"
#include "titan-server/freezes.sp"
#include "titan-server/hitloop-pure.sp"
#include "titan-server/hitloop.sp"
#include "titan-server/afkvotes.sp"
#include "titan-server/votetally.sp"
#include "titan-server/reserved-pure.sp"
#include "titan-server/reserved-early-pure.sp"
#include "titan-server/reserved.sp"
#include "titan-server/door.sp"
#include "titan-server/netlimits.sp"
#include "titan-server/challenge.sp"
#include "titan-server/voicechat.sp"

public Plugin myinfo =
{
	name = "Titan Server",
	author = "Titan",
	description = "Heartbeat, RCON, versions, seed, news, welcome, commands, content, restarts, fixes, sponsor, server cvars",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	MarkNativeAsOptional("SteamWorks_SetGameDescription");
	AfkVotes_MarkOptional();
	Titan_MarkAotOptional(); // links.sp: the side the players are on
	NavLookouts_MarkOptional();
	IdleName_RegisterNatives();
	FarmTarget_RegisterNatives();
	// Newer than some titan-api builds: version.sp checks it before the call.
	MarkNativeAsOptional("TitanAPI_HasLiveVersion");
	// Newer than some titan-api builds: plugins.sp checks it before the call.
	MarkNativeAsOptional("TitanAPI_Post");
	// Newer than some titan-api builds: contentoff.sp checks it before the call.
	MarkNativeAsOptional("TitanAPI_SetContentOff");
	MarkNativeAsOptional("TitanAPI_SetContentCore");
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Globals_Init();
	Cvars_Init();
	Idle_Init();
	FarmTarget_Init();
	Status_Init();
	Version_Init();
	Seed_Init();
	News_Init();
	Welcome_Init();
	Commands_Init();
	Links_Init();
	Fun_Init();
	VoiceLines_Init();
	Content_Init();
	Fixes_Init();
	Broadcast_Init();
	Join_Init();
	ContentOff_Init();
	PackWarn_Init();
	JoinHelp_Init();
	LauncherLog_Init();
	DropWatch_Init();
	GameEvents_Init();
	Edicts_Init();
	Plugins_Init();
	Template_Init();
	BotQuota_Init();
	Setspawn_Init();
	TeamGuard_Init();
	BotRed_Init();
	BotStuck_Init();
	Trains_Init();
	NavMarker_Separate();
	RobotItems_Init();
	NavLookouts_Init();
	NavSpawns_Init();
	NavGuns_Init();
	Resized_Init();
	HookKeep_Init();
	Arrows_Init();
	Freezes_Init();
	HitLoop_Init();
	AfkVotes_Init();
	Staged_Init();
	Tf2Update_Init();
	Reserved_Init();
	Door_Init();
	NetLimits_Init();
	Challenge_Init();
	VoiceChat_Init();
	Nominations_Init();
	AutoExecConfig(true, "titan-server");
	LogMessage("titan-server: menu sweep, news stays open after Read it");
}

public void OnPluginEnd()
{
	Template_Undo();
	Cvars_OnPluginEnd();
	Edicts_OnPluginEnd();
	ContentOff_OnPluginEnd();
	BotQuota_OnPluginEnd();
	LauncherLog_OnPluginEnd();
	NetLimits_RestoreEyes();
	Resized_OnPluginEnd();
	Nominations_OnPluginEnd();
}

public void OnAllPluginsLoaded()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
		Rcon_OnApiGone();
		Content_DropFetch();
	}
}

/** Before the map's entities exist. */
public void OnMapInit(const char[] mapName)
{
	MapThin_OnMapInit(mapName);
	MapSlots_OnMapInit(mapName);
	MapProps_OnMapInit(mapName);
	MapSounds_OnMapInit(mapName);
}

public void OnMapStart()
{
	VoiceLines_OnMapStart();
	Content_OnMapStart();
	MapProps_OnMapStart();
	Cvars_OnMapStart();
	Status_OnMapStart();
	Heartbeat_OnMapStart();
	Rcon_OnMapStart();
	Version_OnMapStart();
	Restart_OnMapStart();
	Tf2Update_OnMapStart();
	Staged_OnMapStart();
	Fixes_OnMapStart();
	Sponsor_OnMapStart();
	Join_OnMapStart();
	PackWarn_OnMapStart();
	JoinHelp_OnMapStart();
	GameEvents_OnMapStart();
	MapPool_OnMapStart();
	Plugins_OnMapStart();
	Files_OnMapStart();
	Edicts_OnMapStart();
	BotQuota_OnMapStart();
	TeamGuard_OnMapStart();
	DropWatch_OnMapStart();
	Reserved_OnMapStart();
	Door_OnMapStart();
	Challenge_OnMapStart();
	BotStuck_OnMapStart();
	Trains_OnMapStart();
	NavMarker_Separate();
	Freezes_OnMapStart();
}

public void OnMapEnd()
{
	Edicts_OnMapEnd();
	Plugins_OnMapEnd();
	Template_OnMapEnd();
	Tf2Update_OnMapEnd();
	BotQuota_OnMapEnd();
	BotRed_OnMapEnd();
	BotStuck_OnMapEnd();
	Trains_OnMapEnd();
	NavLookouts_OnMapEnd();
	NavSpawns_OnMapEnd();
	NavGuns_OnMapEnd();
	Freezes_OnMapEnd();
}

public void OnGameFrame()
{
	NetLimits_RestoreEyes();
	Freezes_OnGameFrame();
	HitLoop_OnGameFrame();
	NavLookouts_OnGameFrame();
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon, int &subtype, int &cmdnum, int &tickcount, int &seed, int mouse[2])
{
	NetLimits_OnPlayerRunCmd(client, weapon);
	return Plugin_Continue;
}

public void OnEntityCreated(int entity, const char[] classname)
{
	Freezes_OnEntityCreated();
	NetLimits_OnEntityCreated(entity, classname);
	IdleMaps_OnEntityCreated(entity, classname);
	HookKeep_OnEntityCreated(entity, classname);
	Arrows_OnEntityCreated(entity, classname);
}

public void OnEntityDestroyed(int entity)
{
	Edicts_OnEntityDestroyed(entity);
}

public void OnConfigsExecuted()
{
	Cvars_OnConfigsExecuted();
	Idle_OnConfigsExecuted();
	Template_OnConfigsExecuted();
	AfkVotes_OnConfigsExecuted();
	VoteTally_OnConfigsExecuted();
	Nominations_OnConfigsExecuted();
}

public bool OnClientConnect(int client, char[] rejectmsg, int maxlen)
{
	return JoinHelp_OnClientConnect(client, rejectmsg, maxlen);
}

public void OnClientConnected(int client)
{
	Status_OnClientConnected(client);
	DropWatch_OnClientConnected(client);
	TeamGuard_OnClientConnected(client);
	LauncherLog_OnClientConnected(client);
}

public void OnClientAuthorized(int client, const char[] auth)
{
	LauncherLog_OnClientAuthorized(client);
	Reserved_OnClientAuthorized(client, auth);
}

public void OnClientPutInServer(int client)
{
	HitLoop_OnClientPutInServer(client);
	Join_OnClientPutInServer(client);
	LauncherLog_OnClientPutInServer(client);
	DropWatch_OnClientPutInServer(client);
	Freezes_OnClientPutInServer(client);
	PackWarn_OnClientPutInServer(client);
	NetLimits_OnClientPutInServer(client);
	IdleBots_OnClientPutInServer(client);
	IdleName_OnClientPutInServer(client);
	FarmTarget_OnClientPutInServer(client);
}

public void OnClientPostAdminCheck(int client)
{
	if (!IsFakeClient(client) && !FarmTarget_Is(client) && Reserved_OnClientJoined(client))
	{
		Door_OnClientJoined(client);
		Sponsor_OnClientJoined(client);
		Status_OnClientJoined(client);
	}
}

public void OnClientDisconnect(int client)
{
	Fun_OnClientDisconnect(client);
	Commands_OnClientDisconnect(client);
	Join_OnClientDisconnect(client);
	Version_OnClientDisconnect(client);
	Setspawn_OnClientDisconnect(client);
	TeamGuard_OnClientDisconnect(client);
	BotStuck_OnClientDisconnect(client);
	NetLimits_OnClientDisconnect(client);
	PackWarn_OnClientDisconnect(client);
	ContentOff_OnClientDisconnect(client);
	FarmTarget_OnClientDisconnect(client);
	AfkVotes_OnClientDisconnect(client); // last: an error in NativeVotes would stop the rest
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	Status_OnPlayerUnloading(client, mapChange);
}

public void TitanAPI_OnBootstrap()
{
	Status_OnBootstrap();
	Sponsor_OnBootstrap();
	Content_OnBootstrap();
	Version_OnBootstrap();
	BoostLevel_OnBootstrap();
	Nominations_OnBootstrap();
}

public void TitanAPI_OnStateChanged(TitanApiState oldState, TitanApiState newState)
{
	if (newState == TitanApi_Online && oldState != TitanApi_Online)
	{
		Content_OnBootstrap();
		Rcon_OnApiOnline();
	}
	if (newState == TitanApi_Online && oldState == TitanApi_Degraded)
	{
		Heartbeat_OnApiBack();
	}
}
