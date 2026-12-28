// titan-hire: the clock of each job. Once a second it asks whether both are
// here, on opposite teams, with the target in place, and counts the seconds
// that are. The site gets the total with `hire.clock` at every full minute, at
// least every 30 seconds while the clock runs, and when it starts or stops.
// The site shares out the gems; nothing here moves any.

// The target spot comes from achievement_strange (#1754). On a server with an
// older one, an AFK player counts as in place: it stands those in the enemy spawn.
static bool Clock_HasSpot()
{
	return GetFeatureStatus(FeatureType_Native, "TitanIdleFarm_OnSpot") == FeatureStatus_Available
		&& GetFeatureStatus(FeatureType_Native, "TitanIdleFarm_GoToSpot") == FeatureStatus_Available;
}

static bool Clock_InPlace(int target)
{
	return IsPlayerAlive(target) && (Clock_HasSpot() ? TitanIdleFarm_OnSpot(target) : TitanAfk_Is(target));
}

bool Clock_Opposite(int one, int two)
{
	int a = GetClientTeam(one);
	int b = GetClientTeam(two);
	return a != b && a > 1 && b > 1;
}

/** Put the target on the spot when the job is on. False when they have to go there themselves. */
bool Clock_Place(int job, int hirer, int target)
{
	return Hire_IsOpen(job) && hirer != 0 && target != 0 && Clock_HasSpot() && IsPlayerAlive(target)
		&& Clock_Opposite(hirer, target) && !TitanIdleFarm_OnSpot(target) && TitanIdleFarm_GoToSpot(target);
}

public void Clock_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int userId = event.GetInt("userid");
	int client = GetClientOfUserId(userId);
	if (g_JobCount > 0 && Hire_IsHuman(client))
	{
		CreateTimer(0.3, Clock_AfterSpawn, userId, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Clock_AfterSpawn(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	int job = Hire_IsHuman(client) ? Hire_JobOf(client) : -1;
	if (job != -1)
	{
		int hirer, target;
		Board_Players(job, hirer, target);
		if (target == client)
		{
			Clock_Place(job, hirer, target); // an AFK target is there already
		}
	}
	return Plugin_Stop;
}

/** "run", or why the clock stands still now. */
static void Clock_StateOf(int job, int hirer, int target, float now, char[] out, int maxlen)
{
	if (hirer == 0 || target == 0)
	{
		// After a map change both are still loading: that is nobody leaving.
		strcopy(out, maxlen, StrEqual(g_Jobs[job].state, "map") ? "map" : "left");
		return;
	}
	if (!Clock_Opposite(hirer, target))
	{
		strcopy(out, maxlen, "team");
		return;
	}
	if (Clock_InPlace(target))
	{
		g_Jobs[job].inPlaceAt = now;
	}
	bool inPlace = g_Jobs[job].inPlaceAt > 0.0 && now - g_Jobs[job].inPlaceAt <= HIRE_PLACE_GRACE;
	strcopy(out, maxlen, inPlace ? "run" : "away");
}

public Action Clock_Tick(Handle timer)
{
	static float last;
	float now = GetEngineTime();
	float passed = now - last;
	last = now;
	if (passed > 2.0)
	{
		passed = 1.0; // the server stood still, so did the job
	}
	char state[HIRE_WORD_LEN];
	for (int job = 0; job < g_JobCount; job++)
	{
		if (!Hire_IsOpen(job))
		{
			continue;
		}
		int hirer, target;
		Board_Players(job, hirer, target);
		Clock_StateOf(job, hirer, target, now, state, sizeof(state));
		if (StrEqual(state, "run") && StrEqual(g_Jobs[job].state, "run"))
		{
			float full = float(g_Jobs[job].minutes * 60);
			g_Jobs[job].worked = g_Jobs[job].worked + passed < full ? g_Jobs[job].worked + passed : full;
		}
		strcopy(g_Jobs[job].state, sizeof(HireJob::state), state);
		if (Clock_IsDue(job, now))
		{
			if (!StrEqual(g_Jobs[job].state, g_Jobs[job].sent))
			{
				Clock_Tell(job, hirer, target);
			}
			Clock_Report(job, now);
		}
	}
	return Plugin_Continue;
}

static bool Clock_IsDue(int job, float now)
{
	float since = now - g_Jobs[job].sentAt;
	if (!StrEqual(g_Jobs[job].state, g_Jobs[job].sent))
	{
		return since >= HIRE_SWITCH_SECONDS;
	}
	return StrEqual(g_Jobs[job].state, "run")
		&& (Hire_Minutes(job) > g_Jobs[job].sentMinute || since >= HIRE_REPORT_SECONDS);
}

static void Clock_Report(int job, float now)
{
	if (!g_bApi)
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("jobId", g_Jobs[job].id);
	payload.SetString("state", g_Jobs[job].state);
	payload.SetInt("worked", RoundToFloor(g_Jobs[job].worked));
	bool queued = TitanAPI_EmitWithCallback(0, TITAN_EV_HIRE_CLOCK, payload, TITAN_EV_HIRE_CLOCK_FLAGS, Clock_OnReported);
	delete payload;
	g_Jobs[job].sentAt = now;
	if (queued)
	{
		strcopy(g_Jobs[job].sent, sizeof(HireJob::sent), g_Jobs[job].state);
		g_Jobs[job].sentMinute = Hire_Minutes(job);
		TitanAPI_RequestFlush();
	}
}

public void Clock_OnReported(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		Board_StoreResult(result);
	}
	else if (status == TitanEvent_Rejected)
	{
		LogMessage("[hire] the site refused a clock report: %s", code);
	}
}

/** The map ends: every clock stops, and nobody is at fault. */
void Clock_MapEnd()
{
	float now = GetEngineTime();
	bool reported = false;
	for (int job = 0; job < g_JobCount; job++)
	{
		if (Hire_IsOpen(job))
		{
			strcopy(g_Jobs[job].state, sizeof(HireJob::state), "map");
			Clock_Report(job, now);
			reported = true;
		}
	}
	if (reported)
	{
		TitanAPI_FlushNow();
	}
}

/**
 * How long a job that stands still has: "5 minutes", or what is left of the wait before it. The site
 * keeps the first deadline until the clock ran again, so a new reason gives no new time.
 */
static void Clock_WaitLeft(int job, char[] out, int maxlen)
{
	int seconds = HIRE_WAIT_SECONDS;
	if (g_Jobs[job].waitIn > 0 && !StrEqual(g_Jobs[job].sent, "run"))
	{
		seconds = Hire_Left(g_Jobs[job].waitIn, g_Jobs[job].at);
	}
	int minutes = seconds > 60 ? (seconds + 30) / 60 : 1;
	Format(out, maxlen, "%d minute%s", minutes, minutes == 1 ? "" : "s");
}

/** Say once why the clock stands still, or that it runs. Before its report: `sent` is still the state before. */
static void Clock_Tell(int job, int hirer, int target)
{
	char left[32], wait[24], text[160];
	Clock_WaitLeft(job, wait, sizeof(wait));
	Titan_DurationToString(Hire_SecondsLeft(job), left, sizeof(left));
	if (StrEqual(g_Jobs[job].state, "run"))
	{
		LogMessage("[hire] job %s: the clock runs, %d of %d min worked", g_Jobs[job].id, Hire_Minutes(job), g_Jobs[job].minutes);
		Clock_Say(hirer, target, "The clock runs", left);
	}
	else if (StrEqual(g_Jobs[job].state, "left"))
	{
		Format(text, sizeof(text), "The other player left. They have %s to come back. The clock stands still", wait);
		Clock_Say(hirer, target, text, left);
	}
	else if (StrEqual(g_Jobs[job].state, "team"))
	{
		Format(text, sizeof(text), "You two have to be on opposite teams, or the job ends in %s. The clock stands still", wait);
		Clock_Say(hirer, target, text, left);
	}
	else if (StrEqual(g_Jobs[job].state, "away"))
	{
		Format(text, sizeof(text), "Your target is not in place. They have %s to go back. The clock stands still", wait);
		Clock_Say(hirer, 0, text, left);
		if (target != 0)
		{
			Titan_PrintToChat(target, "You are not in place, so the clock stands still. The job ends in %s. %s", wait,
				Clock_HasSpot() ? "Type !farmmarket to go to your spot." : "Type !afk to stand in place.");
		}
	}
}

static void Clock_Say(int hirer, int target, const char[] text, const char[] left)
{
	if (hirer != 0)
	{
		Titan_PrintToChat(hirer, "%s, %s%s%s left.", text, TITAN_COLOR_GOLD, left, TITAN_COLOR_DEFAULT);
	}
	if (target != 0)
	{
		Titan_PrintToChat(target, "%s, %s%s%s left.", text, TITAN_COLOR_GOLD, left, TITAN_COLOR_DEFAULT);
	}
}

/** Works this player as a target right now, with the clock running? */
bool Clock_IsTarget(int client)
{
	if (g_JobCount == 0 || !Hire_IsHuman(client))
	{
		return false;
	}
	int job = Hire_JobOf(client);
	return job != -1 && Hire_IsOpen(job) && StrEqual(g_Jobs[job].state, "run")
		&& Hire_FindClient(g_Jobs[job].target) == client;
}
