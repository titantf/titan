// titan-players — player features of the players-chat domain (docs/game/ARCHITECTURE.md §10.1).
//
// Settings menu, profile viewer, rank / leaderboards / top nations, the today
// hub and events browser, the help menu, MOTD pages with game sign-in
// (one-time links), website notification reminders, the first join, the
// weekly playtime rewards display, party invites from the website (party.sp),
// the `playtime:*` counters (AFK aware), the name-change sync,
// the ad window between rounds (ads.sp) and the join messages of core.sp
// ("is joining." / "joined from", setting `connectNotifications`),
// the found-items inbox on join (`items.found.claim`, found.sp), the Titan+
// join line / once-per-map chat tip (plus.sp) and the look report behind the
// profile's "Worn in game" card (`players.look`, look.sp). Leaderboard and
// time played rows open that player's profile (board_profile.sp).
//
// Persistence only through titan-api natives (settings, events, counters,
// snapshot reads, GET reads). Remote text goes through
// TitanAPI_SanitizeRemoteText and is printed as "%s".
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
#include <ripext>
#include <titan/api>
#include <titan/level>
#include <titan/settings>
#include <titan/version>
#include <titan/common/format>
#include <titan/common/chat>
#include <titan/common/time>
#include <titan/common/zone>
#include <titan/common/loading>
#include <titan/events/players-chat>
#include <titan/events/items>
#include <geoip>

#undef REQUIRE_PLUGIN
#include <idlesystem>
#include <titan/afk>
#include <titan/autoplay>
#include <tf2attributes>
#include <titan/items>
#include <titan/skin-copy>
#define REQUIRE_PLUGIN

#include "titan-players/globals.sp"
#include "titan-players/stocks.sp"
#include "titan-players/cache.sp"
#include "titan-players/motd.sp"
#include "titan-players/playtime.sp"
#include "titan-players/name_pure.sp"
#include "titan-players/idle.sp"
#include "titan-players/arena_afk.sp"
#include "titan-players/name.sp"
#include "titan-players/look_pure.sp"
#include "titan-players/look.sp"
#include "titan-players/notifications.sp"
#include "titan-players/discord.sp"
#include "titan-players/weekly.sp"
#include "titan-players/party.sp"
#include "titan-players/settings.sp"
#include "titan-players/fov.sp"
#include "titan-players/bhop.sp"
#include "titan-players/profile.sp"
#include "titan-players/board_profile.sp"
#include "titan-players/rank.sp"
#include "titan-players/around.sp"
#include "titan-players/playtime_board.sp"
#include "titan-players/events_data.sp"
#include "titan-players/events.sp"
#include "titan-players/events_boosts.sp"
#include "titan-players/today_timexp.sp"
#include "titan-players/today.sp"
#include "titan-players/help_pure.sp"
#include "titan-players/help_text.sp"
#include "titan-players/help_guide.sp"
#include "titan-players/help_actions.sp"
#include "titan-players/help.sp"
#include "titan-players/ads.sp"
#include "titan-players/plus.sp"
#include "titan-players/connect.sp"
#include "titan-players/found.sp"

public Plugin myinfo =
{
	name = "Titan Players",
	author = "Titan",
	description = "Settings, profiles, ranks, today hub, help, MOTD, playtime",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Idle_CreateNatives();
	Motd_CreateNatives();
	Discord_MarkOptional();
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Motd_Init();
	Playtime_Init();
	Idle_Init();
	ArenaAfk_Init(); // AFK players sit out arena modes (#1210)
	Name_Init();
	Look_Init();
	Notifications_Init();
	Discord_Init();
	Settings_Init();
	Fov_Init();
	Bhop_Init();
	Profile_Init();
	Rank_Init();
	Around_Init();
	TopTime_Init();
	Events_Init();
	Today_Init();
	Help_Init();
	HelpGuide_Init();
	Ads_Init();
	Connect_Init();
	Plus_Init();
}

public void OnAllPluginsLoaded()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bIdleSystem = LibraryExists("idlesystem");
	g_bAttrib = LibraryExists("tf2attributes");
	Fov_OnAllPluginsLoaded();
	if (g_bApi)
	{
		for (int client = 1; client <= MaxClients; client++)
		{
			if (Players_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
			{
				Cache_Load(client);
			}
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
	else if (StrEqual(name, "idlesystem"))
	{
		g_bIdleSystem = false;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = false;
	}
}

public void OnMapStart()
{
	PrecacheSound("ui/quest_alert.wav");
	Playtime_OnMapStart();
	ArenaAfk_OnMapStart();
	Notifications_OnMapStart();
	Plus_OnMapStart();
	Bhop_OnMapStart();
	HelpGuide_OnMapStart();
	Ads_OnMapStart();
}

public void OnClientPutInServer(int client)
{
	Cache_Reset(client);
	Idle_OnClientPutInServer(client);
	Fov_OnClientPutInServer(client);
	Bhop_OnClientPutInServer(client);
}

public void OnClientDisconnect(int client)
{
	Name_OnDisconnect(client);
	Look_OnDisconnect(client);
	Discord_OnDisconnect(client);
	Rank_OnDisconnect(client);
	Around_OnDisconnect(client);
	TopTime_OnDisconnect(client);
	Board_OnDisconnect(client);
	Ads_OnDisconnect(client);
	Idle_OnDisconnect(client);
	Cache_Reset(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_Load(client);
	Fov_Load(client);
	Bhop_Load(client);
	Name_OnPlayerLoaded(client);
	Discord_OnPlayerLoaded(client, fromCache);
	if (!fromCache)
	{
		Connect_OnPlayerLoaded(client);
		Found_OnPlayerLoaded(client);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
	TitanEventStatus status, const char[] code, JSONObject result)
{
	Found_OnEventResult(type, steamId64, status, result);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	Cache_Load(client);
	if (StrEqual(section, "settings"))
	{
		Fov_Load(client);
		Bhop_Load(client);
	}
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	// Last chance to add the seconds since the last tick before the flush.
	Playtime_Tick(client);
	Connect_OnUnloading(client, mapChange);
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (client > 0 && StrEqual(kind, "players.weeklyReward"))
	{
		Weekly_OnReward(client, data);
	}
	else if (client > 0 && StrEqual(kind, "party.invite"))
	{
		Party_OnInvite(client, data);
	}
}
