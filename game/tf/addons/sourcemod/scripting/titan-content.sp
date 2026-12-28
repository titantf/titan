// titan-content — content pack tracking of the players-chat domain
// (docs/game/ARCHITECTURE.md §10.1; legacy content.sp + the content-pack nag of
// titan/event.sp, row 281).
//
// - On the content-distributor server (`titan_content_distributor 1`) a player
//   who joined has downloaded the latest content: `players.contentInstalled`
//   (server: gameSettings.installed = true, mute = false).
// - On every other server, at round / mission end, players who installed the
//   pack are told whether a newer content update was released (their `mute`
//   setting is set again when an update ships) or that they are up to date.
// Persistence only through titan-api natives; no database of its own.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/api>
#include <titan/common/convar>
#include <titan/version>
#include <titan/events/players-chat>

public Plugin myinfo =
{
	name = "Titan Content",
	author = "Titan",
	description = "Content distributor tracking and content-pack reminders",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

static bool g_bApi;
static ConVar g_cvDistributor;
static bool g_bSent[MAXPLAYERS + 1];

public void OnPluginStart()
{
	g_cvDistributor = CreateConVar("titan_content_distributor", "0", "1 on the content-distributor server: joining marks the player's content pack as installed", _, true, 0.0, true, 1.0);
	AutoExecConfig(true, "titan-content");
	HookEvent("teamplay_round_win", Event_ContentPack, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Event_ContentPack, EventHookMode_PostNoCopy);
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

public void OnClientDisconnect(int client)
{
	g_bSent[client] = false;
}

/** Distributor: one `players.contentInstalled` per connection (map changes do not repeat it). */
public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	if (!g_bApi || !g_cvDistributor.BoolValue || g_bSent[client] || IsFakeClient(client))
	{
		return;
	}
	int installed, mute;
	bool known = TitanAPI_GetSetting(client, "installed", installed) && TitanAPI_GetSetting(client, "mute", mute);
	g_bSent[client] = true;
	if (known && installed != 0 && mute == 0)
	{
		return;
	}
	JSONObject payload = new JSONObject();
	TitanAPI_Emit(client, TITAN_EV_PLAYERS_CONTENT_INSTALLED, payload, TITAN_EV_PLAYERS_CONTENT_INSTALLED_FLAGS);
	delete payload;
}

/** Round / mission end reminder (legacy Event_ContentPack). */
public void Event_ContentPack(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bApi || g_cvDistributor.BoolValue)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || IsFakeClient(client) || !TitanAPI_IsPlayerLoaded(client))
		{
			continue;
		}
		// Outdated content: titan-server told them what to do (packwarn.sp, titantf/titan#1442).
		int installed, mute, off;
		if (!TitanAPI_GetSetting(client, "installed", installed) || installed == 0
			|| (TitanAPI_GetSetting(client, "contentOff", off) && off != 0))
		{
			continue;
		}
		TitanAPI_GetSetting(client, "mute", mute);
		if (mute != 0)
		{
			PrintToChat(client, "\x01\x07FF4040A content update is out. Get it in game with custom downloads allowed, or with Titan Launcher, then turn Custom Item Sounds on again at titan.tf/settings/game.");
		}
		else
		{
			PrintToChat(client, "\x01\x0764E765Your content pack is up to date.");
		}
	}
}
