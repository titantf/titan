// titan-players: `playtime:*` hot counters (ARCHITECTURE.md §6.1, rows 21–24).
// Every 10 s each loaded human adds the seconds since the last tick to
// `playtime:red|blu|spectator` (unassigned counts as spectator) and, while the
// idle detector flags them, also to `playtime:afk`. titan-api debounces and
// flushes them; the server derives weekly hours, ServerPlaytime (legacy
// `mostactive`) and the weekly rewards. Replaces the legacy 60 s
// Timer_WeeklyChests poll of the `disconnect` table.

#define PLAYTIME_TICK 10.0

static float g_fLastTick[MAXPLAYERS + 1];

void Playtime_Init()
{
	CreateTimer(PLAYTIME_TICK, Timer_Playtime, _, TIMER_REPEAT);
}

void Playtime_OnMapStart()
{
	float now = GetEngineTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		g_fLastTick[client] = now;
	}
}

public Action Timer_Playtime(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Playtime_Tick(client);
	}
	return Plugin_Continue;
}

/** Add the whole seconds since the last tick (also called on unload, before the final flush). */
void Playtime_Tick(int client)
{
	float now = GetEngineTime();
	if (!g_bApi || !Players_IsHuman(client) || !TitanAPI_IsPlayerLoaded(client))
	{
		g_fLastTick[client] = now;
		return;
	}
	if (g_fLastTick[client] <= 0.0 || now < g_fLastTick[client])
	{
		g_fLastTick[client] = now;
		return;
	}
	int seconds = RoundToFloor(now - g_fLastTick[client]);
	if (seconds <= 0)
	{
		return;
	}
	// Never more than one tick plus slack (a stalled server must not mint time).
	if (seconds > 15)
	{
		seconds = 15;
	}
	g_fLastTick[client] += float(RoundToFloor(now - g_fLastTick[client]));
	switch (GetClientTeam(client))
	{
		case 2: TitanAPI_AddCounter(client, "playtime:red", seconds);
		case 3: TitanAPI_AddCounter(client, "playtime:blu", seconds);
		default: TitanAPI_AddCounter(client, "playtime:spectator", seconds);
	}
	if (Idle_IsIdle(client))
	{
		TitanAPI_AddCounter(client, "playtime:afk", seconds);
	}
}
