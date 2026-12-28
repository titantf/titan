// titan-ware: lets TF2Ware Ultimate (workshop 3413262999, tf2ware_ultimate_fix) run with sv_cheats
// held at 0 (titantf/titan#636).
//
// The map's script will not start a round on a dedicated server until it finds the ware_version
// cvar, and it sends its requests as tf_map_time_remaining events. The author's plugin answers
// them by turning sv_cheats on for the whole map, which titan-lock does not allow. This one
// leaves sv_cheats and host_timescale alone, so the game plays without its speed-ups.
// Chat proxy and request names follow ficool2's tf2ware_ultimate.sp 1.4.1 (MIT).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/version>
#include <sdktools>

// Newest version of the author's plugin the script may expect.
#define WARE_VERSION "1.4.1"
#define REQUEST_EVENT "tf_map_time_remaining"

public Plugin myinfo =
{
	name = "Titan Ware",
	author = "Titan",
	description = "Runs TF2Ware Ultimate without sv_cheats",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

ConVar g_cvFlood;
float g_flFlood;
bool g_bFloodOff;
int g_iProxy = INVALID_ENT_REFERENCE;
bool g_bWare; // a TF2Ware map, or its script has sent a request
bool g_bAnswered[MAXPLAYERS + 1]; // the script took the last chat line of this player

public void OnPluginStart()
{
	// The map needs more than 256 MB of model data and can crash on load with less.
	ConVar cache = FindConVar("datacachesize");
	if (cache != null && cache.IntValue < 512) cache.IntValue = 512;
	CreateConVar("ware_version", WARE_VERSION, "Version of the TF2Ware Ultimate plugin this stands in for");
	HookEvent(REQUEST_EVENT, OnRequest, EventHookMode_Pre);
	// Pre: these run before the map script reads the event, so the player is set up in time.
	HookEvent("player_spawn", OnPlayerEvent, EventHookMode_Pre);
	HookEvent("post_inventory_application", OnPlayerEvent, EventHookMode_Pre);
}

// The script sets a player up (ware_data) only on their first spawn without a team. A player
// put on a team before that spawn is never set up, and the script's own spawn and loadout
// handlers then fail with "the index 'ware_data' does not exist", so they can't play. Set such
// players up with the script's own Ware_PlayerInit, once, in a pre hook: SourceMod sees the
// event before the map script does, so the data exists when the script reads it. 1.0.1 did
// this one frame later, after the script had already failed on that spawn. Only on TF2Ware maps:
// the game compiles the script for each call, 1 to 2 ms of a full round start (#2632).
public Action OnPlayerEvent(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bWare) return Plugin_Continue;
	int client = GetClientOfUserId(event.GetInt("userid"));
	// Players without a team are left to the script, which sets them up itself.
	if (client > 0 && IsClientInGame(client) && GetClientTeam(client) >= 2 && !IsClientSourceTV(client) && !IsClientReplay(client))
	{
		SetVariantString("if ((\"Ware_PlayerInit\" in getroottable()) && !(\"ware_data\" in self.GetScriptScope()) && Ware_Players.find(self) == null) Ware_PlayerInit()");
		AcceptEntityInput(client, "RunScriptCode");
	}
	return Plugin_Continue;
}

public void OnAllPluginsLoaded()
{
	g_cvFlood = FindConVar("sm_flood_time");
}

public void OnMapStart()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (StrContains(map, "tf2ware", false) != -1) g_bWare = true; // never false here: a request can come first
}

public void OnMapEnd()
{
	g_bWare = false;
	g_iProxy = INVALID_ENT_REFERENCE;
	SetFlood(false);
}

public void OnPluginEnd()
{
	SetFlood(false);
}

// Minigames answered in chat need players to type quickly.
void SetFlood(bool off)
{
	if (g_cvFlood == null || off == g_bFloodOff) return;
	if (off) g_flFlood = g_cvFlood.FloatValue;
	g_cvFlood.FloatValue = off ? -1.0 : g_flFlood;
	g_bFloodOff = off;
}

public Action OnRequest(Event event, const char[] name, bool dontBroadcast)
{
	char text[32];
	event.GetString("id", text, sizeof(text));
	if (!StrEqual(text, "tf2ware_ultimate")) return Plugin_Continue;
	g_bWare = true;
	event.GetString("routine", text, sizeof(text));
	if (StrEqual(text, "flood_off")) SetFlood(true);
	else if (StrEqual(text, "flood_on")) SetFlood(false);
	return Plugin_Handled;
}

// The script reads chat answers through this entity and says whether to hide the message.
public Action OnClientSayCommand(int client, const char[] command, const char[] sArgs)
{
	if (client <= 0) return Plugin_Continue;
	g_bAnswered[client] = false;
	int proxy = EntRefToEntIndex(g_iProxy);
	if (proxy == INVALID_ENT_REFERENCE)
	{
		proxy = FindEntityByClassname(-1, "ware_textproxy");
		if (proxy == -1) return Plugin_Continue;
		g_iProxy = EntIndexToEntRef(proxy);
	}
	SetEntPropEnt(proxy, Prop_Data, "m_hDamageFilter", client);
	SetEntPropString(proxy, Prop_Send, "m_szText", sArgs);
	SetVariantString("Ware_OnPlayerSayProxy");
	AcceptEntityInput(proxy, "CallScriptFunction", client, client);
	g_bAnswered[client] = GetEntProp(proxy, Prop_Data, "m_iHammerID") == 1;
	return g_bAnswered[client] ? Plugin_Handled : Plugin_Continue;
}

/** <titan/chat>: a word of the map's script is no wrong command. */
public Action TitanChat_OnUnknownCommand(int client, const char[] word, const char[] line)
{
	return g_bAnswered[client] ? Plugin_Handled : Plugin_Continue;
}
