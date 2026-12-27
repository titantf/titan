// titan-maps: play time per player on this map, split by team and class.
// A segment opens when a human spawns (team and class at that moment) and
// closes at the next spawn, team change, disconnect or map end; dead time
// counts for the class the player last spawned as. Spectators count nothing.
// Closed seconds wait in `pending` until they are sent (every PLAYTIME_FLUSH
// seconds, at round end before the rating check, at disconnect and map end).

// A crash loses what waits here, so not longer than a minute.
#define PLAYTIME_FLUSH 60.0
/** Index 0 is unused (TFClass_Unknown); 1..9 follow TFClassType. */
#define PLAYTIME_CLASSES 10
/** `pending` holds RED's classes, then BLU's: (team - 2) * PLAYTIME_CLASSES + class. */
#define PLAYTIME_SLOTS   20

enum struct PlayTime
{
	int team;
	int class;
	float since;
	int pending[PLAYTIME_SLOTS];
	int pendingTotal;

	void Reset()
	{
		this.team = 0;
		this.class = 0;
		this.since = 0.0;
		for (int i = 0; i < PLAYTIME_SLOTS; i++)
		{
			this.pending[i] = 0;
		}
		this.pendingTotal = 0;
	}

	/** Moves the open segment's seconds into `pending` and restarts it now. */
	void Close(float now)
	{
		if (this.since > 0.0 && Maps_IsPlayingTeam(this.team) && this.class > 0 && this.class < PLAYTIME_CLASSES)
		{
			int seconds = RoundToFloor(now - this.since);
			if (seconds > 0)
			{
				this.pending[(this.team - MAPS_TEAM_RED) * PLAYTIME_CLASSES + this.class] += seconds;
				this.pendingTotal += seconds;
				this.since += float(seconds);
			}
			return;
		}
		this.since = now;
	}

	void Open(int team, int class, float now)
	{
		this.Close(now);
		this.team = team;
		this.class = class;
		this.since = now;
	}

	void Clear()
	{
		for (int i = 0; i < PLAYTIME_SLOTS; i++)
		{
			this.pending[i] = 0;
		}
		this.pendingTotal = 0;
	}
}

PlayTime g_PlayTime[MAXPLAYERS + 1];

void PlayTime_Init()
{
	HookEvent("player_spawn", Event_PlayTimeSpawn);
	HookEvent("player_team", Event_PlayTimeTeam);
	CreateTimer(PLAYTIME_FLUSH, Timer_PlayTimeFlush, _, TIMER_REPEAT);
}

void PlayTime_ResetClient(int client)
{
	g_PlayTime[client].Reset();
}

/** Keeps the seconds so far and counts none until the next PlayTime_OnLateLoad or own spawn. */
void PlayTime_Pause(int client)
{
	g_PlayTime[client].Open(0, 0, GetEngineTime());
}

/** After a plugin reload, and when a player takes over from the server: open a segment. */
void PlayTime_OnLateLoad(int client)
{
	if (Maps_IsHuman(client) && IsPlayerAlive(client) && !TitanAutoplay_Is(client))
	{
		g_PlayTime[client].Open(GetClientTeam(client), view_as<int>(TF2_GetPlayerClass(client)), GetEngineTime());
	}
}

public void Event_PlayTimeSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Maps_IsHuman(client))
	{
		g_PlayTime[client].Open(event.GetInt("team"), TitanAutoplay_Is(client) ? 0 : event.GetInt("class"), GetEngineTime());
	}
}

public void Event_PlayTimeTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Maps_IsHuman(client) && !event.GetBool("disconnect"))
	{
		// The new team has no class until the next spawn.
		g_PlayTime[client].Open(event.GetInt("team"), 0, GetEngineTime());
	}
}

public Action Timer_PlayTimeFlush(Handle timer)
{
	PlayTime_FlushAll();
	return Plugin_Continue;
}

void PlayTime_FlushAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		PlayTime_Flush(client);
	}
}

/**
 * Sends the player's closed seconds (if any). With a callback, it runs when
 * the server answered the (last) play time event; false means nothing was
 * queued and the callback will not run.
 */
bool PlayTime_Flush(int client, TitanResultCallback callback = INVALID_FUNCTION, any data = 0)
{
	if (!Maps_IsHuman(client))
	{
		return false;
	}
	g_PlayTime[client].Close(GetEngineTime());
	if (g_PlayTime[client].pendingTotal <= 0 || !g_bMapValid || !Maps_IsTracked(client))
	{
		return false;
	}
	if (!Events_PlayTime(client, g_PlayTime[client].pending, callback, data))
	{
		return false;
	}
	g_PlayTime[client].Clear();
	return true;
}

/** Disconnect and map end: the last chance to send the visit's seconds. */
void PlayTime_OnLeave(int client)
{
	PlayTime_Flush(client);
	g_PlayTime[client].Reset();
}
