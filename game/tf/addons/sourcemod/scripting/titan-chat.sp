// titan-chat — in-game chat of the players-chat domain (docs/game/ARCHITECTURE.md §10.1).
//
// The ONLY plugin that hooks `say` / `say_team` (legacy core.sp:181-182 and
// titan/chat/function.sp). It formats and broadcasts every chat line itself
// (rank/level prefixes, name and chat dyes, name tags, Titan+ tags, the admin
// rank badge of staff with the level for staff viewers (#1164), mentions,
// spoilers, easter eggs), logs it as `chat.message`, keeps private messages out of all of
// that (#1967: `!dm`, `!r`, the conversations of titan.tf/messages), relays the cross-server
// "IRC" chat (`!gc`, one open GET /chat/messages listen call), runs the anti-spam, the
// `!report` flow (`support.report`), the rotating tips, the sponsor line, the bot names, the
// built-in weddings (#764: `!marry`, `!proposals`, `!divorce`, `!couple`, `!couples`,
// the couple score and time together; couples.sp), the text items
// (Prefix Divider, Spectator and *DEAD* Tags, Join, Leave and Join Team Messages, Voice Line
// Messages), "Did you mean !ready?" after a wrong command (#1959) and the Chat Bubble menu `!cb` (include/titan/item-effects.inc). It implements include/titan/chat.inc
// (TitanChat_CaptureInput / TitanChat_CancelCapture).
//
// Persistence only through titan-api natives; remote text goes through
// TitanAPI_SanitizeRemoteText and is printed as "%s".
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <geoip>
#include <ripext>
#include <titan/api>
#include <titan/level>
#include <titan/menu>
#include <titan/settings>
#include <titan/search>
#include <titan/item-effects>
#include <titan/passives>
#include <titan/version>
#include <titan/nopay>
#include <titan/common/format>
#include <titan/common/nametext>
#include <titan/common/chatsplit>
#include <titan/common/chat-state>
#include <titan/common/shimmer>
#include <titan/common/loading>
#include <titan/common/private-line>
#include <titan/common/time>
#include <titan/common/utf8>
#include <titan/common/wrap>
#include <titan/common/aot-side>
#include <titan/common/zone>
#include <titan/common/wrap>
#include <titan/hidden>
#include <titan/menu>
#include <titan/botname>
#include <titan/events/players-chat>

#undef REQUIRE_PLUGIN
#include <basecomm>
#include <titan/effects>
#define REQUIRE_PLUGIN

#include "titan-chat/globals.sp"
#include "titan-chat/stocks.sp"
#include "titan-chat/lenny_data.sp"
#include "titan-chat/lenny.sp"
#include "titan-chat/faces.sp"
#include "titan-chat/cache.sp"
#include "titan-chat/nametags-pure.sp"
#include "titan-chat/rainbow-pure.sp"
#include "titan-chat/replace-pure.sp"
#include "titan-chat/nametags.sp"
#include "titan-chat/adminbadge.sp"
#include "titan-chat/custom-tag.sp"
#include "titan-chat/boosters-pure.sp"
#include "titan-chat/boosters.sp"
#include "titan-chat/format.sp"
#include "titan-chat/capture.sp"
#include "titan-chat/mention-sound.sp"
#include "titan-chat/mentions.sp"
#include "titan-chat/replace.sp"
#include "titan-chat/say.sp"
#include "titan-chat/dm-pure.sp"
#include "titan-chat/dm.sp"
#include "titan-chat/dm_menu.sp"
#include "titan-chat/dm_talk.sp"
#include "titan-chat/dm_pick.sp"
#include "titan-chat/dm_send.sp"
#include "titan-chat/dm_deliver.sp"
#include "titan-chat/dm_party.sp"
#include "titan-chat/item-messages.sp"
#include "titan-chat/bubbles.sp"
#include "titan-chat/prefix.sp"
#include "titan-chat/global.sp"
#include "titan-chat/report.sp"
#include "titan-chat/tips_data.sp"
#include "titan-chat/tips-pure.sp"
#include "titan-chat/tips.sp"
#include "titan-chat/slender_light.sp"
#include "titan-chat/didyoumean-pure.sp"
#include "titan-chat/didyoumean.sp"
#include "titan-chat/bots.sp"
#include "titan-chat/couples.sp"
#include "titan-chat/couples_events.sp"
#include "titan-chat/couples_menus.sp"
#include "titan-chat/couples_board.sp"
#include "titan-chat/posts.sp"
#include "titan-chat/throwback.sp"
#include "titan-chat/voice.sp"
#include "titan-chat/tips_arcade.sp"
#include "titan-chat/discord_advert.sp"
#include "titan-chat/sponsor.sp"

public Plugin myinfo =
{
	name = "Titan Chat",
	author = "Titan",
	description = "Chat formatting, global chat, private messages, reports, tips, bot names, weddings",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Capture_RegisterNatives();
	Format_RegisterNatives();
	Bots_MarkOptionalNatives();
	Dym_AskPluginLoad();
	Titan_MarkAotOptional(); // tips.sp: {{BLU}}
	RegPluginLibrary("titan-chat");
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Say_Init();
	Dm_Init();
	Prefix_Init();
	Global_Init();
	Report_Init();
	Tips_Init();
	SlenderLight_Init();
	Dym_Init();
	DiscordAdvert_Init();
	Sponsor_Init();
	Bots_Init();
	Posts_Init();
	Throwback_Init();
	ItemMessages_Init();
	Bubbles_Init();
	Voice_Init();
	AdminBadge_Init();
	Boosters_Init();
	Couples_Init();

	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Cache_Reset(client);
			Couples_Reset(client);
		}
	}
	Cache_BeginBatch(true);
	LogMessage("titan-chat: menu sweep, report typed in chat, message list keeps its page, proposals stay open, marry by name");
}

public void OnAllPluginsLoaded()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bBaseComm = LibraryExists("basecomm");
	if (g_bApi)
	{
		Chat_OnApiReady();
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Chat_OnApiReady();
	}
	else if (StrEqual(name, "basecomm"))
	{
		g_bBaseComm = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
		g_bListening = false;
		g_bDmListening = false;
	}
	else if (StrEqual(name, "basecomm"))
	{
		g_bBaseComm = false;
	}
}

/** titan-api (re)appeared: reload every connected player's cache and resume the relay. */
void Chat_OnApiReady()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Cache_Load(client);
			Couples_OnPlayerLoaded(client);
			if (!TitanAPI_IsPlayerFromCache(client))
			{
				Cache_OnLive(client);
				Dm_OnPlayerLoaded(client);
			}
		}
	}
	Boosters_OnBootstrap(); // a reload of this plugin: titan-api may have it already
	Global_Listen();
	Dm_Listen();
}

public void OnMapStart()
{
	Cache_BeginBatch(false);
	Tips_OnMapStart();
	Dym_OnMapStart();
	Sponsor_OnMapStart();
	Boosters_OnMapStart();
	Bots_OnMapStart();
	Global_Listen();
	Dm_Listen();
}

public void OnConfigsExecuted()
{
	Dym_OnConfigsExecuted();
}

public void OnMapEnd()
{
	Dym_OnMapEnd();
}

public void OnClientConnected(int client)
{
	Cache_OnConnected(client);
}

public void OnClientPutInServer(int client)
{
	Dm_OnPutInServer(client);
	SlenderLight_OnPutInServer(client);
	ItemMessages_OnPutInServer(client);
	Bubbles_OnPutInServer(client);
	Couples_Reset(client);
	Cache_OnPutInServer(client); // last: its load fills the item messages and bubbles reset above
}

public void OnClientDisconnect(int client)
{
	Dm_OnDisconnect(client); // before the capture ends, so it says nothing
	Report_OnDisconnect(client); // the same
	Capture_OnDisconnect(client);
	Say_OnDisconnect(client);
	Mentions_OnDisconnect(client);
	Dym_OnDisconnect(client);
	Prefix_OnDisconnect(client);
	Sponsor_OnDisconnect(client);
	Boosters_OnDisconnect(client);
	Bubbles_OnDisconnect(client);
	CouplesMenus_OnDisconnect(client);
	Couples_Reset(client);
	Cache_OnDisconnect(client);
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	Bubbles_OnConditionAdded(client, condition);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_Load(client);
	Boosters_Check(client);
	if (!fromCache)
	{
		Cache_OnLive(client);
		Dm_OnPlayerLoaded(client);
	}
	ItemMessages_OnLoaded(client);
	Tips_OnPlayerLoaded(client, fromCache);
	Couples_OnPlayerLoaded(client);
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	if (!mapChange)
	{
		Cache_Forget(client);
	}
	Couples_OnPlayerUnloading(client);
	ItemMessages_OnUnloading(client, mapChange);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	Cache_Load(client);
}

public void TitanAPI_OnBootstrap()
{
	Cache_LoadServer();
	Boosters_OnBootstrap();
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (StrEqual(kind, "players.invite"))
	{
		Tips_OnInvite(client, data);
	}
	else if (StrEqual(kind, "party.chat"))
	{
		DmParty_OnNotice(client, data);
	}
}

public void TitanAPI_OnStateChanged(TitanApiState oldState, TitanApiState newState)
{
	if (newState == TitanApi_Online)
	{
		Global_Listen();
		Dm_Listen();
	}
}
