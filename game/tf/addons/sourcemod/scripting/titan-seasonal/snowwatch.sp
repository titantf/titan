// titan-seasonal: watches for players who drop while it snows
// (titantf/titan#1326), included by weather.sp before snowfall.sp.
//
// Every drop of a player in game is logged with the map, the players and
// whether it snowed, and so is every ten minutes of play, so the log alone
// answers "drops per ten minutes, with and without snow" (as counted on
// titantf/titan#900). Two games that go quiet within a minute while it snows,
// and then drop, turn the snow off on this server until an admin runs
// titan_snow_reset. The moment a player leaves says little: that came up to
// three minutes after the last packet (#4268). A file in
// data/ keeps that over restarts. A player without a class is still coming
// in: some maps drop them there without snow too, so that drop is logged and
// does not count for the two (#2895). No names or accounts in the log.

#define SNOWWATCH_FILE     "data/titan-snow-off.txt"
#define SNOWWATCH_SAMPLES  10 // minutes in a block
#define SNOWWATCH_QUIET    4  // CNetChan::IsTimingOut: seconds without a packet

static bool s_bSnowBlocked;      // two players dropped while it snowed
static int s_iSnowDrops[SNOWWATCH_DROPS]; // when the games of the last drops went quiet, 0 = none yet
static int s_iSnowQuiet[MAXPLAYERS + 1];  // the last packet of a game that is quiet now, 0 = it answers
static int s_iSnowMinute;
static int s_iSnowBlockMin;
static int s_iSnowBlockMax;
static int s_iSnowBlockDrops;
static int s_iSnowBlockSnow;     // minutes of the block with snow

void SnowWatch_Init()
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), SNOWWATCH_FILE);
	s_bSnowBlocked = FileExists(path);
	RegServerCmd("titan_snow_reset", Command_SnowReset, "Lets it snow again after two players dropped within a minute (titantf/titan#1326).");
	HookEvent("player_disconnect", Event_SnowDrop, EventHookMode_Pre);
	CreateTimer(60.0, Timer_SnowBlock, _, TIMER_REPEAT);
	CreateTimer(1.0, Timer_SnowQuiet, _, TIMER_REPEAT);
	SnowWatch_NewBlock();
	if (s_bSnowBlocked)
	{
		LogMessage("[Snow] stays off: two players dropped within a minute before (titan_snow_reset lets it snow again)");
	}
}

/** The snow turned itself off on this server. */
bool SnowWatch_Blocked()
{
	return s_bSnowBlocked;
}

static void SnowWatch_NewBlock()
{
	s_iSnowMinute = 0;
	s_iSnowBlockMin = MAXPLAYERS;
	s_iSnowBlockMax = 0;
	s_iSnowBlockDrops = 0;
	s_iSnowBlockSnow = 0;
}

static int SnowWatch_Players()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		count += Seasonal_IsHuman(client) ? 1 : 0;
	}
	return count;
}

public Action Timer_SnowBlock(Handle timer)
{
	int players = SnowWatch_Players();
	s_iSnowBlockMin = players < s_iSnowBlockMin ? players : s_iSnowBlockMin;
	s_iSnowBlockMax = players > s_iSnowBlockMax ? players : s_iSnowBlockMax;
	s_iSnowBlockSnow += Weather_Snowing() ? 1 : 0;
	if (++s_iSnowMinute < SNOWWATCH_SAMPLES)
	{
		return Plugin_Continue;
	}
	if (s_iSnowBlockMax > 0)
	{
		char map[PLATFORM_MAX_PATH];
		GetCurrentMap(map, sizeof(map));
		LogMessage("[Snow] ten minutes: map=%s players=%d to %d drops=%d snow=%d of %d minutes",
			map, s_iSnowBlockMin, s_iSnowBlockMax, s_iSnowBlockDrops, s_iSnowBlockSnow, SNOWWATCH_SAMPLES);
	}
	SnowWatch_NewBlock();
	return Plugin_Continue;
}

public Action Timer_SnowQuiet(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Seasonal_IsHuman(client) || !IsClientTimingOut(client))
		{
			s_iSnowQuiet[client] = 0;
		}
		else if (s_iSnowQuiet[client] == 0)
		{
			s_iSnowQuiet[client] = GetTime() - SNOWWATCH_QUIET;
		}
	}
	return Plugin_Continue;
}

public Action Event_SnowDrop(Event event, const char[] name, bool dontBroadcast)
{
	char reason[128];
	event.GetString("reason", reason, sizeof(reason));
	// A player who is still loading the map is not one: slow downloads time out too.
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!SnowWatch_IsDrop(reason) || !Seasonal_IsHuman(client))
	{
		return Plugin_Continue;
	}
	bool snow = Weather_Snowing();
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	s_iSnowBlockDrops++;
	bool playing = TF2_GetPlayerClass(client) != TFClass_Unknown;
	int now = GetTime();
	int quiet = s_iSnowQuiet[client] > 0 ? s_iSnowQuiet[client] : now;
	s_iSnowQuiet[client] = 0;
	bool group = playing && SnowWatch_Group(s_iSnowDrops, quiet);
	LogMessage("[Snow] drop: map=%s players=%d snow=%s quiet=%ds%s", map, SnowWatch_Players(), snow ? "on" : "off", now - quiet,
		!playing ? " (no class yet, not counted)" : group ? " (second within a minute)" : "");
	if (group && snow)
	{
		SnowWatch_Block(map);
	}
	return Plugin_Continue;
}

static void SnowWatch_Block(const char[] map)
{
	s_bSnowBlocked = true;
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), SNOWWATCH_FILE);
	File file = OpenFile(path, "w");
	if (file != null)
	{
		file.WriteLine("%d %s", GetTime(), map);
		delete file;
	}
	LogError("[Snow] off for good: two players dropped within a minute on %s (titan_snow_reset lets it snow again)", map);
	Weather_Refresh();
}

public Action Command_SnowReset(int args)
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), SNOWWATCH_FILE);
	if (FileExists(path))
	{
		DeleteFile(path);
	}
	s_bSnowBlocked = false;
	for (int i = 0; i < SNOWWATCH_DROPS; i++)
	{
		s_iSnowDrops[i] = 0;
	}
	LogMessage("[Snow] reset: it may snow again where titan_weather_snowfall allows it");
	Weather_Refresh();
	return Plugin_Handled;
}
