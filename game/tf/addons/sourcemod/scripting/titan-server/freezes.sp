// titan-server: a line in the log for each moment the server stood still while people played (titantf/titan#2505).
//
// The time between two frames is about 15 ms. While one frame takes 100 ms or more, everybody on the server stands still.
// Nothing recorded that, so a freeze was only known when a player wrote about it. Each line has what is needed to group
// them: how long, the map, how far into it, who was on, the entities made in that frame and the event just before.
// After 25 lines on a map there is one line per minute, so a long row of freezes still shows when it began and ended.
// The line at the end of the map has the count, the worst one and the total. A frame that never ends (the watchdog stops
// the server) leaves no line here.
//
// The start of a map gets two more lines, so a slow first minute can be told from a slow download: "Loaded:" for each
// player who gets into the map, and "Start of" at the end of the map with the slow frames of its first 5 minutes.

#include <profiler>

Profiler g_hFreezeClock;      // runs from one frame to the next; GetEngineTime() is too coarse after days of uptime
bool g_bFreezeClock;          // the clock runs
float g_flFreezeMapStart;     // GetEngineTime()
int g_iFreezeCount;           // this map
int g_iFreezeTotal;           // ms, this map
int g_iFreezeWorst;           // ms, this map
int g_iFreezeGroupCount;      // freezes after the first FREEZE_LINES that wait for the line of their minute
int g_iFreezeGroupTotal;      // ms
int g_iFreezeGroupWorst;      // ms
int g_iFreezeGroupHumans;     // the most players on in one of them
float g_flFreezeGroupStart;   // GetEngineTime() of the first of them
int g_iFreezeMade;            // entities made since the last frame
Profiler g_hFreezePart;       // the same, up to the parts of a round start (#2834)
float g_flFreezePart;         // ms in this frame that g_hFreezePart has counted
int g_iFreezeFirst = -1;      // ms from the start of the frame to its first new entity
int g_iFreezeRound = -1;      // ms from the start of the frame to its round start event
char g_sFreezeEvent[32];      // the last event that makes the server work
float g_flFreezeEvent;        // GetEngineTime() of it
int g_iFreezeSpanCount[FREEZE_SPANS]; // slow frames in the first minutes of this map
int g_iFreezeSpanWorst[FREEZE_SPANS]; // ms
int g_iFreezeJoined;          // players who got into this map
int g_iFreezeLastMap[MAXPLAYERS + 1]; // user id of who was on when the last map ended
ConVar g_cvFreezeSpeed;       // host_timescale: some bosses slow the game down
float g_flFreezeSpeed = 1.0;  // its value in the last frame

void Freezes_Init()
{
	g_hFreezeClock = new Profiler();
	g_hFreezePart = new Profiler();
	g_cvFreezeSpeed = FindConVar("host_timescale");
	HookEvent("teamplay_round_start", Event_FreezeRound, EventHookMode_Pre); // before the work of the other plugins
	HookEvent("teamplay_round_win", Event_FreezeRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_begin_wave", Event_FreezeWave, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_FreezeWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Event_FreezeWaveLost, EventHookMode_PostNoCopy);
	g_flFreezeMapStart = GetEngineTime();
	LogMessage("Freezes: each frame of %d ms or more with players on is logged", FREEZE_MS);
}

public Action Event_FreezeRound(Event event, const char[] name, bool dontBroadcast)
{
	Freezes_Note("round start");
	g_iFreezeRound = Freezes_Part();
	return Plugin_Continue;
}

/** ms since the start of this frame, -1 before the first one of a map. */
static int Freezes_Part()
{
	if (!g_bFreezeClock)
	{
		return -1;
	}
	g_hFreezePart.Stop();
	g_flFreezePart += g_hFreezePart.Time * 1000.0;
	g_hFreezePart.Start();
	return RoundToNearest(g_flFreezePart);
}

public void Event_FreezeRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	Freezes_Note("round end");
}

public void Event_FreezeWave(Event event, const char[] name, bool dontBroadcast)
{
	Freezes_Note("wave start");
}

public void Event_FreezeWaveEnd(Event event, const char[] name, bool dontBroadcast)
{
	Freezes_Note("wave won");
}

public void Event_FreezeWaveLost(Event event, const char[] name, bool dontBroadcast)
{
	Freezes_Note("wave lost");
}

static void Freezes_Note(const char[] what)
{
	strcopy(g_sFreezeEvent, sizeof(g_sFreezeEvent), what);
	g_flFreezeEvent = GetEngineTime();
}

void Freezes_OnClientPutInServer(int client)
{
	if (!IsFakeClient(client))
	{
		Freezes_Note("player joined");
		Freezes_LogLoaded(client);
	}
}

/** How long a player needed to get into this map. No name: only the times are of use. */
static void Freezes_LogLoaded(int client)
{
	g_iFreezeJoined++;
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	int table = FindStringTable("downloadables");
	int files = table == INVALID_STRING_TABLE ? 0 : GetStringTableNumStrings(table);
	float into = GetEngineTime() - g_flFreezeMapStart;
	if (g_iFreezeLastMap[client] == GetClientUserId(client))
	{
		LogMessage("Loaded: %s, %.0f s after the map change, %d files in the download list", map, into, files);
		g_iFreezeLastMap[client] = 0; // once per map
		return;
	}
	LogMessage("Loaded: %s, %.0f s into the map, a new player after %.0f s, %d files in the download list",
		map, into, GetClientTime(client), files);
}

void Freezes_OnEntityCreated()
{
	if (g_iFreezeMade++ == 0)
	{
		g_iFreezeFirst = Freezes_Part();
	}
}

void Freezes_OnMapStart()
{
	g_flFreezeMapStart = GetEngineTime();
	g_iFreezeCount = g_iFreezeTotal = g_iFreezeWorst = g_iFreezeMade = 0;
	g_iFreezeGroupCount = 0;
	g_sFreezeEvent[0] = '\0';
	g_iFreezeJoined = 0;
	for (int span = 0; span < FREEZE_SPANS; span++)
	{
		g_iFreezeSpanCount[span] = g_iFreezeSpanWorst[span] = 0;
	}
	Freezes_StopClock();
}

void Freezes_OnMapEnd()
{
	Freezes_LogGroup();
	if (g_iFreezeCount > 0)
	{
		LogMessage("Freezes on this map: %d of %d ms or more with players on, the worst %d ms, %d ms in total",
			g_iFreezeCount, FREEZE_MS, g_iFreezeWorst, g_iFreezeTotal);
	}
	g_iFreezeCount = 0;
	if (g_iFreezeJoined > 0)
	{
		char map[PLATFORM_MAX_PATH];
		GetCurrentMap(map, sizeof(map));
		LogMessage("Start of %s: frames of %d ms or more with players on: %d up to 10 s (worst %d ms), %d up to 1 min (worst %d ms), %d up to 5 min (worst %d ms); %d players got in, the map ran %.0f s",
			map, FREEZE_MS, g_iFreezeSpanCount[0], g_iFreezeSpanWorst[0], g_iFreezeSpanCount[1], g_iFreezeSpanWorst[1],
			g_iFreezeSpanCount[2], g_iFreezeSpanWorst[2], g_iFreezeJoined, GetEngineTime() - g_flFreezeMapStart);
		g_iFreezeJoined = 0;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iFreezeLastMap[client] = IsClientConnected(client) && !IsFakeClient(client) ? GetClientUserId(client) : 0;
	}
	Freezes_StopClock();
}

/** The change of the map is no freeze: the clock starts again on the next frame. */
static void Freezes_StopClock()
{
	if (g_bFreezeClock)
	{
		g_hFreezeClock.Stop();
		g_bFreezeClock = false;
	}
}

void Freezes_OnGameFrame()
{
	int ms;
	if (g_bFreezeClock)
	{
		g_hFreezeClock.Stop();
		ms = RoundToNearest(g_hFreezeClock.Time * 1000.0);
	}
	g_hFreezeClock.Start();
	g_hFreezePart.Start();
	g_bFreezeClock = true;
	int first = g_iFreezeFirst, round = g_iFreezeRound;
	g_iFreezeFirst = g_iFreezeRound = -1;
	g_flFreezePart = 0.0;
	// The frame in which the speed goes back to normal was still a slow one.
	float speed = g_cvFreezeSpeed == null ? 1.0 : g_cvFreezeSpeed.FloatValue;
	ms = Freeze_Beyond(ms, GetTickInterval(), speed < g_flFreezeSpeed ? speed : g_flFreezeSpeed);
	g_flFreezeSpeed = speed;
	int made = g_iFreezeMade;
	g_iFreezeMade = 0;
	if (ms >= FREEZE_MS)
	{
		Freezes_Log(ms, made, first, round);
	}
	if (g_iFreezeGroupCount > 0 && Freeze_GroupOver(g_iFreezeGroupCount, g_flFreezeGroupStart, GetEngineTime()))
	{
		Freezes_LogGroup();
	}
}

/** The line for the freezes of one minute, after the first FREEZE_LINES of a map. */
static void Freezes_LogGroup()
{
	if (g_iFreezeGroupCount == 0)
	{
		return;
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	LogMessage("Freezes in a minute: %d on %s, the first %.0f s into the map, the worst %d ms, %d ms in total, up to %d players",
		g_iFreezeGroupCount, map, g_flFreezeGroupStart - g_flFreezeMapStart, g_iFreezeGroupWorst, g_iFreezeGroupTotal, g_iFreezeGroupHumans);
	g_iFreezeGroupCount = 0;
}

static void Freezes_AddToGroup(int ms, float now, int humans)
{
	if (g_iFreezeGroupCount++ == 0)
	{
		g_flFreezeGroupStart = now;
		g_iFreezeGroupTotal = g_iFreezeGroupWorst = g_iFreezeGroupHumans = 0;
	}
	g_iFreezeGroupTotal += ms;
	if (ms > g_iFreezeGroupWorst)
	{
		g_iFreezeGroupWorst = ms;
	}
	if (humans > g_iFreezeGroupHumans)
	{
		g_iFreezeGroupHumans = humans;
	}
}

static void Freezes_Log(int ms, int made, int first, int round)
{
	int humans, bots;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			if (IsFakeClient(client))
			{
				bots++;
			}
			else
			{
				humans++;
			}
		}
	}
	float now = GetEngineTime();
	float into = now - g_flFreezeMapStart;
	int span = Freeze_Span(into);
	if (span != -1 && humans > 0)
	{
		g_iFreezeSpanCount[span]++;
		if (ms > g_iFreezeSpanWorst[span])
		{
			g_iFreezeSpanWorst[span] = ms;
		}
	}
	if (!Freeze_Is(ms, into, humans))
	{
		return;
	}
	g_iFreezeCount++;
	g_iFreezeTotal += ms;
	if (ms > g_iFreezeWorst)
	{
		g_iFreezeWorst = ms;
	}
	if (g_iFreezeCount > FREEZE_LINES)
	{
		Freezes_AddToGroup(ms, now, humans);
		return;
	}
	char map[PLATFORM_MAX_PATH], before[64], parts[128];
	GetCurrentMap(map, sizeof(map));
	// The event can be inside the slow frame itself, so the time counts from the start of that frame.
	float ago = now - float(ms) / 1000.0 - g_flFreezeEvent;
	Freeze_Before(g_sFreezeEvent, ago < 0.0 ? 0.0 : ago, before, sizeof(before));
	Freeze_Parts(ms, first, round, parts, sizeof(parts));
	LogMessage("Freeze: %d ms on %s, %.0f s into the map, %d players and %d bots, %d entities made in it, %d in use, %s%s",
		ms, map, into, humans, bots, made, Edicts_InUse(), before, parts);
}
