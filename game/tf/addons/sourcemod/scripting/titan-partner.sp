// titan-partner — titan XP on partner servers (titantf/titan#1146).
//
// For community servers titan does not run (Renown first). It counts what each
// human player does (time on a team while not AFK, kills and assists on human
// players, rounds played and won; robots, giants, tanks, waves and missions in
// Mann vs. Machine) and reports it to titan.tf every few minutes and at map end.
// titan.tf pays the XP at its own rates, within its own caps: the plugin only
// says how often something happened.
//
// Reports are signed with the server's partner key and queued on disk
// (titan-partner/queue.sp), so nothing is lost while titan.tf is down. Needs
// the REST in Pawn extension (ripext). Does nothing on titan's own servers
// (titan-api loaded) or without a key.
//
// On partner servers titan trusts, titan.tf staff are also SourceMod admins
// here, kept in sync with titan.tf (titan-partner/admins.sp, titantf/titan#57).
//
// Setup (docs: titan.tf/docs/servers/partners): put the key staff gave you in
// cfg/sourcemod/titan-partner.cfg as titan_partner_key, then change the map.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <ripext>
#include <titan/version>
#include <titan/common/tag>

#define TEAM_RED 2
#define TEAM_BLU 3
#define TICK_SECONDS 10
#define AFK_SECONDS 120.0
#define WINDOW_MAX 3600
#define PLAYERS_MAX 101
#define TF_DEATHFLAG_DEADRINGER 32

#define COUNTERS 9
enum
{
	C_Assist = 0,
	C_GiantKill,
	C_Kill,
	C_MissionCompleted,
	C_RobotKill,
	C_RoundComplete,
	C_RoundWon,
	C_TankDestroyed,
	C_WaveCompleted
};

/** The API's names (PARTNER_COUNTERS of @hype/contracts/partner-xp), same order. */
char g_sCounterNames[COUNTERS][] = {
	"assist",
	"giantKill",
	"kill",
	"missionCompleted",
	"robotKill",
	"roundComplete",
	"roundWon",
	"tankDestroyed",
	"waveCompleted"
};

enum struct PartnerLine
{
	char steamId[24];
	int seconds;
	int counts[COUNTERS];
}

public Plugin myinfo =
{
	name = "Titan Partner",
	author = "Titan",
	description = "Pays titan.tf XP to players on partner servers",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

ConVar g_cvKey;
ConVar g_cvUrl;
ConVar g_cvInterval;
ConVar g_cvNotify;
ConVar g_cvAdmins;
bool g_bKeyOk;
bool g_bTitanServer;
bool g_bMvM;
char g_sPartnerId[25];
char g_sKeyHash[65];
int g_iWindowFrom;
ArrayList g_hLines;
int g_iSeconds[MAXPLAYERS + 1];
int g_iCounts[MAXPLAYERS + 1][COUNTERS];
float g_fLastMove[MAXPLAYERS + 1];
float g_vLastAngles[MAXPLAYERS + 1][3];
float g_vLastOrigin[MAXPLAYERS + 1][3];
bool g_bToldHeld[MAXPLAYERS + 1];

#include "titan-partner/sha256.sp"
#include "titan-partner/queue.sp"
#include "titan-partner/admins.sp"

public void OnPluginStart()
{
	g_cvKey = CreateConVar("titan_partner_key", "", "Partner key from titan.tf staff (tpk_...). Keep it secret", FCVAR_PROTECTED);
	g_cvUrl = CreateConVar("titan_partner_url", "https://titan.tf/api/partner/v1/xp-reports", "Where XP reports go", FCVAR_PROTECTED);
	g_cvInterval = CreateConVar("titan_partner_interval", "300", "Seconds between XP reports", _, true, 60.0, true, 900.0);
	g_cvNotify = CreateConVar("titan_partner_notify", "1", "Tell players in chat what Titan XP they earned", _, true, 0.0, true, 1.0);
	g_cvAdmins = CreateConVar("titan_partner_admins", "1", "Make titan.tf staff SourceMod admins here when titan.tf staff turned it on for this server", _, true, 0.0, true, 1.0);
	AutoExecConfig(true, "titan-partner");
	g_cvKey.AddChangeHook(OnKeyChanged);
	g_cvAdmins.AddChangeHook(OnAdminsChanged);

	g_hLines = new ArrayList(sizeof(PartnerLine));
	g_iWindowFrom = GetTime();
	Queue_Init();
	Staff_Init();

	HookEvent("player_death", Event_PlayerDeath);
	HookEvent("teamplay_round_win", Event_RoundWin);
	HookEvent("teamplay_round_start", Event_RoundStart, EventHookMode_PostNoCopy);
	HookEventEx("mvm_wave_complete", Event_MvmWave, EventHookMode_PostNoCopy);
	HookEventEx("mvm_mission_complete", Event_MvmMission, EventHookMode_PostNoCopy);
	HookEventEx("mvm_tank_destroyed_by_players", Event_MvmTank, EventHookMode_PostNoCopy);

	RegAdminCmd("sm_titan_partner", Command_Status, ADMFLAG_RCON, "titan-partner status: key, queued reports, last answer");
	RegAdminCmd("sm_titan_partner_selftest", Command_SelfTest, ADMFLAG_RCON, "Checks the report signature against the titan.tf test vector");
	CreateTimer(float(TICK_SECONDS), Timer_Tick, _, TIMER_REPEAT);
}

public void OnAllPluginsLoaded()
{
	g_bTitanServer = LibraryExists("titan-api");
	if (g_bTitanServer)
	{
		LogMessage("titan-api is loaded: this is a Titan server, titan-partner stays idle");
	}
}

public void OnConfigsExecuted()
{
	Key_Load();
	Staff_Fetch();
}

public void OnKeyChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Key_Load();
	Staff_Fetch();
}

public void OnAdminsChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Staff_Fetch();
}

/** Reads `tpk_<24 hex>_<secret>`; keeps the partner id and the secret's sha256, never the secret. */
void Key_Load()
{
	bool before = g_bKeyOk;
	g_bKeyOk = false;
	char key[128];
	g_cvKey.GetString(key, sizeof(key));
	TrimString(key);
	if (key[0] == '\0' || g_bTitanServer)
	{
		return;
	}
	bool valid = strlen(key) >= 50 && strncmp(key, "tpk_", 4) == 0 && key[28] == '_';
	for (int i = 4; valid && i < 28; i++)
	{
		valid = (key[i] >= '0' && key[i] <= '9') || (key[i] >= 'a' && key[i] <= 'f');
	}
	if (!valid)
	{
		LogError("titan_partner_key is not a Titan partner key (tpk_<id>_<secret>)");
		return;
	}
	strcopy(g_sPartnerId, sizeof(g_sPartnerId), key[4]);
	Sha256Hex(key[29], strlen(key[29]), g_sKeyHash, sizeof(g_sKeyHash));
	g_bKeyOk = true;
	if (!before)
	{
		LogMessage("titan-partner %s: reporting XP to titan.tf as partner %s", TITAN_VERSION, g_sPartnerId);
	}
}

public void OnMapStart()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	char display[PLATFORM_MAX_PATH];
	GetMapDisplayName(map, display, sizeof(display));
	g_bMvM = StrContains(display, "mvm_", false) == 0;
	float now = GetGameTime();
	for (int i = 1; i <= MaxClients; i++)
	{
		g_fLastMove[i] = now;
	}
}

public void OnMapEnd()
{
	Report_Build();
}

public void OnPluginEnd()
{
	Report_Build();
}

public void OnClientPutInServer(int client)
{
	g_fLastMove[client] = GetGameTime();
	g_bToldHeld[client] = false;
}

public void OnClientDisconnect(int client)
{
	if (IsClientInGame(client) && !IsFakeClient(client))
	{
		Stash(client);
	}
	Reset(client);
}

/** A human on RED or BLU (spectators and bots never count). */
bool Counted(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client)
		&& GetClientTeam(client) >= TEAM_RED;
}

bool IsAfk(int client)
{
	return GetGameTime() - g_fLastMove[client] > AFK_SECONDS;
}

void Reset(int client)
{
	g_iSeconds[client] = 0;
	for (int c = 0; c < COUNTERS; c++)
	{
		g_iCounts[client][c] = 0;
	}
}

bool HasCounts(const int[] counts)
{
	for (int c = 0; c < COUNTERS; c++)
	{
		if (counts[c] > 0)
		{
			return true;
		}
	}
	return false;
}

/** Moves a player's counts into the report lines (one line per SteamID). */
void Stash(int client)
{
	if (g_iSeconds[client] <= 0 && !HasCounts(g_iCounts[client]))
	{
		return;
	}
	char steamId[24];
	if (!GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId), true))
	{
		Reset(client);
		return;
	}
	PartnerLine line;
	int index = -1;
	for (int i = 0; i < g_hLines.Length; i++)
	{
		g_hLines.GetArray(i, line);
		if (StrEqual(line.steamId, steamId))
		{
			index = i;
			break;
		}
	}
	if (index == -1)
	{
		PartnerLine fresh;
		line = fresh;
		strcopy(line.steamId, sizeof(line.steamId), steamId);
	}
	line.seconds += g_iSeconds[client];
	for (int c = 0; c < COUNTERS; c++)
	{
		line.counts[c] += g_iCounts[client][c];
	}
	if (index == -1)
	{
		g_hLines.PushArray(line);
	}
	else
	{
		g_hLines.SetArray(index, line);
	}
	Reset(client);
}

public Action Timer_Tick(Handle timer)
{
	if (!g_bKeyOk)
	{
		return Plugin_Continue;
	}
	float now = GetGameTime();
	float angles[3], origin[3];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Counted(i))
		{
			continue;
		}
		GetClientEyeAngles(i, angles);
		GetClientAbsOrigin(i, origin);
		if (GetVectorDistance(angles, g_vLastAngles[i]) > 0.5 || GetVectorDistance(origin, g_vLastOrigin[i]) > 8.0)
		{
			g_fLastMove[i] = now;
		}
		g_vLastAngles[i] = angles;
		g_vLastOrigin[i] = origin;
		if (!IsAfk(i))
		{
			g_iSeconds[i] += TICK_SECONDS;
		}
	}
	if (GetTime() - g_iWindowFrom >= g_cvInterval.IntValue)
	{
		Report_Build();
	}
	Queue_Flush();
	Staff_Tick();
	return Plugin_Continue;
}

/** Ends the window: every player's counts into queued reports of PLAYERS_MAX at most (none when nobody played). */
void Report_Build()
{
	int now = GetTime();
	int from = g_iWindowFrom;
	g_iWindowFrom = now;
	if (!g_bKeyOk)
	{
		g_hLines.Clear();
		return;
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i))
		{
			Stash(i);
		}
	}
	if (now - from > WINDOW_MAX)
	{
		from = now - WINDOW_MAX;
	}
	if (g_hLines.Length == 0 || now <= from)
	{
		g_hLines.Clear();
		return;
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	char display[64];
	GetMapDisplayName(map, display, sizeof(display));
	for (int i = 0; display[i] != '\0'; i++)
	{
		if (!(IsCharAlpha(display[i]) || IsCharNumeric(display[i]) || display[i] == '_' || display[i] == '-' || display[i] == '.'))
		{
			display[i] = '_';
		}
	}
	int next = 0;
	for (int number = GetURandomInt() % 1000000; next < g_hLines.Length; number++)
	{
		next = Report_Write(next, from, now, display, number % 1000000);
	}
	g_hLines.Clear();
}

/** Queues one report with the lines from `first` on, as many as fit (one at least). Gives the first line left over. */
static int Report_Write(int first, int from, int now, const char[] display, int number)
{
	char id[64];
	FormatEx(id, sizeof(id), "r%d-%d-%06d", now, FindConVar("hostport").IntValue, number);
	int pos = FormatEx(g_sPayload, sizeof(g_sPayload), "{\"v\":1,\"id\":\"%s\",\"from\":%d,\"at\":%d,\"mvm\":%s,\"map\":\"%s\",\"players\":[",
		id, from, now, g_bMvM ? "true" : "false", display);
	int written = 0;
	PartnerLine line;
	while (first + written < g_hLines.Length && written < PLAYERS_MAX && pos < sizeof(g_sPayload) - 512)
	{
		g_hLines.GetArray(first + written, line);
		int seconds = line.seconds > now - from + TICK_SECONDS ? now - from + TICK_SECONDS : line.seconds;
		if (seconds > WINDOW_MAX)
		{
			seconds = WINDOW_MAX;
		}
		pos += FormatEx(g_sPayload[pos], sizeof(g_sPayload) - pos, "%s{\"steamId\":\"%s\",\"seconds\":%d",
			written > 0 ? "," : "", line.steamId, seconds);
		for (int c = 0; c < COUNTERS; c++)
		{
			if (line.counts[c] > 0)
			{
				pos += FormatEx(g_sPayload[pos], sizeof(g_sPayload) - pos, ",\"%s\":%d", g_sCounterNames[c], line.counts[c]);
			}
		}
		pos += FormatEx(g_sPayload[pos], sizeof(g_sPayload) - pos, "}");
		written++;
	}
	FormatEx(g_sPayload[pos], sizeof(g_sPayload) - pos, "]}");
	Queue_Write(id, g_sPayload);
	return first + written;
}

int FindClientBySteamId(const char[] steamId)
{
	char other[24];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i)
			&& GetClientAuthId(i, AuthId_SteamID64, other, sizeof(other), true) && StrEqual(other, steamId))
		{
			return i;
		}
	}
	return 0;
}

/** The API's answer to a paid report: one chat line per player still here. */
void Report_Notify(JSONObject data)
{
	if (!g_cvNotify.BoolValue || data.GetBool("duplicate"))
	{
		return;
	}
	JSONArray players = view_as<JSONArray>(data.Get("players"));
	if (players == null)
	{
		return;
	}
	char steamId[24];
	for (int i = 0; i < players.Length; i++)
	{
		JSONObject entry = view_as<JSONObject>(players.Get(i));
		entry.GetString("steamId", steamId, sizeof(steamId));
		int xp = entry.GetInt("xp");
		bool held = entry.GetBool("held");
		delete entry;
		int client = FindClientBySteamId(steamId);
		if (client == 0)
		{
			continue;
		}
		if (held && !g_bToldHeld[client])
		{
			g_bToldHeld[client] = true;
			PrintToChat(client, TITAN_PLAIN ... "Sign in once at titan.tf with Steam to earn Titan XP on this server.");
		}
		else if (!held && xp > 0)
		{
			PrintToChat(client, TITAN_PLAIN ... "+%d Titan XP for playing here", xp);
		}
	}
	delete players;
}

#include "titan-partner/events.sp"
