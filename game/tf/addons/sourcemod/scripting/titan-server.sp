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
// one with outdated content packs how to update them (#1442). joinhelp.sp tells a
// player whose game has no copy of the map what to do (#1584). idle.sp makes this
// an idle server (#1530). dropwatch.sp
// logs the moment a player's game goes silent before a "timed out" (#1453).
// reserved.sp keeps the last free slots for Titan+ members and staff (#1479).
// netlimits.sp keeps values in the range TF2 can send, so the console stays readable (#1580).
// voicelines.sp precaches a listed voice line when it first plays (#1579).
//
// Persistence only through titan-api: reads via TitanAPI_Get / bootstrap
// server sections, writes as `server.*` events (outbox). No SQL.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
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
#include <titan/events/server-admin>
#include <titan/common/chat>
#include <titan/common/loading>
#include <titan/common/entity>
#include <titan/site>
#include <titan/common/number>
#include <titan/common/string>
#include <titan/common/time>

#undef REQUIRE_EXTENSIONS
#include <SteamWorks>
#define REQUIRE_EXTENSIONS

#include "titan-server/pure.sp"
#include "titan-server/names.sp"
#include "titan-server/globals.sp"
#include "titan-server/util.sp"
#include "titan-server/cvars.sp"
#include "titan-server/idle.sp"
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
#include "titan-server/voicelines.sp"
#include "titan-server/content.sp"
#include "titan-server/restart.sp"
#include "titan-server/tf2update.sp"
#include "titan-server/staged.sp"
#include "titan-server/fixes.sp"
#include "titan-server/broadcast.sp"
#include "titan-server/sponsor.sp"
#include "titan-server/join.sp"
#include "titan-server/packwarn.sp"
#include "titan-server/joinhelp.sp"
#include "titan-server/launcherlog.sp"
#include "titan-server/dropwatch.sp"
#include "titan-server/gameevents.sp"
#include "titan-server/mappool.sp"
#include "titan-server/mapvotes.sp"
#include "titan-server/plugins.sp"
#include "titan-server/pluginreport.sp"
#include "titan-server/template.sp"
#include "titan-server/edicts.sp"
#include "titan-server/saysounds.sp"
#include "titan-server/botquota.sp"
#include "titan-server/setspawn.sp"
#include "titan-server/teamguard.sp"
#include "titan-server/afkvotes.sp"
#include "titan-server/votetally.sp"
#include "titan-server/reserved.sp"
#include "titan-server/netlimits.sp"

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
	// Newer than some titan-api builds: version.sp checks it before the call.
	MarkNativeAsOptional("TitanAPI_HasLiveVersion");
	// Newer than some titan-api builds: plugins.sp checks it before the call.
	MarkNativeAsOptional("TitanAPI_Post");
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Globals_Init();
	Cvars_Init();
	Idle_Init();
	Saysounds_Init();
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
	AfkVotes_Init();
	Staged_Init();
	Reserved_Init();
	NetLimits_Init();
	AutoExecConfig(true, "titan-server");
}

public void OnPluginEnd()
{
	Cvars_OnPluginEnd();
	Edicts_OnPluginEnd();
	BotQuota_OnPluginEnd();
	NetLimits_RestoreEyes();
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
	}
}

public void OnMapStart()
{
	VoiceLines_OnMapStart();
	Content_OnMapStart();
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
	Edicts_OnMapStart();
	BotQuota_OnMapStart();
	TeamGuard_OnMapStart();
	DropWatch_OnMapStart();
	Reserved_OnMapStart();
}

public void OnMapEnd()
{
	Status_OnMapEnd();
	Edicts_OnMapEnd();
	Plugins_OnMapEnd();
	Template_OnMapEnd();
	Tf2Update_OnMapEnd();
	BotQuota_OnMapEnd();
}

public void OnGameFrame()
{
	NetLimits_RestoreEyes();
}

public void OnEntityCreated(int entity, const char[] classname)
{
	NetLimits_OnEntityCreated(entity, classname);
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
}

public bool OnClientConnect(int client, char[] rejectmsg, int maxlen)
{
	return JoinHelp_OnClientConnect(client, rejectmsg, maxlen);
}

public void OnClientConnected(int client)
{
	DropWatch_OnClientConnected(client);
	TeamGuard_OnClientConnected(client);
	LauncherLog_OnClientConnected(client);
}

public void OnClientAuthorized(int client, const char[] auth)
{
	LauncherLog_OnClientAuthorized(client);
}

public void OnClientPutInServer(int client)
{
	Join_OnClientPutInServer(client);
	LauncherLog_OnClientPutInServer(client);
	DropWatch_OnClientPutInServer(client);
	PackWarn_OnClientPutInServer(client);
	NetLimits_OnClientPutInServer(client);
}

public void OnClientPostAdminCheck(int client)
{
	if (!IsFakeClient(client) && Reserved_OnClientJoined(client))
	{
		Sponsor_OnClientJoined(client);
		Status_OnClientJoined(client);
	}
}

public void OnClientDisconnect(int client)
{
	Fun_OnClientDisconnect(client);
	Commands_OnClientDisconnect(client);
	Join_OnClientDisconnect(client);
	Status_OnClientDisconnect(client);
	Version_OnClientDisconnect(client);
	Setspawn_OnClientDisconnect(client);
	TeamGuard_OnClientDisconnect(client);
	AfkVotes_OnClientDisconnect(client);
	NetLimits_OnClientDisconnect(client);
}

public void TitanAPI_OnBootstrap()
{
	Sponsor_OnBootstrap();
	Content_OnBootstrap();
	Version_OnBootstrap();
}

public void TitanAPI_OnStateChanged(TitanApiState oldState, TitanApiState newState)
{
	if (newState == TitanApi_Online && oldState != TitanApi_Online)
	{
		Content_OnBootstrap();
		Rcon_OnApiOnline();
	}
}
