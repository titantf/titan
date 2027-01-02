// titan-mapfetch: which map changes go ahead, wait or are dropped (see state.sp; included by
// ../titan-mapfetch.sp).

// A server changelevel to map. True = it must not run (now).
bool StopChange(const char[] map)
{
	if (DirectComing() && SameMap(map, g_sDirect))
	{
		return false; // announced by an admin or a vote: always goes
	}
	bool asked = SameMap(map, g_sAsked) || SameMap(map, g_sRaw);
	if (g_bLeaving)
	{
		return g_bLeftEnd && asked && !SameMap(map, g_sGone);
	}
	if (g_bLeftovers && GetGameTime() < LEFTOVER_SECONDS && (asked || SameMap(map, g_sGone)))
	{
		LogMessage("dropped a leftover map change to %s: %s stays", map, g_sCurrent);
		return true;
	}
	if (GetGameTime() < LEFTOVER_SECONDS && SameMap(map, g_sWon))
	{
		LogMessage("dropped the old map's vote change to %s: %s stays", map, g_sCurrent);
		g_sWon[0] = '\0'; // mapchooser asks once
		return true;
	}
	if (!GameOver())
	{
		return g_sVoted[0] != '\0' && StrEqual(map, g_sVoted, false) && HoldChange();
	}
	if (!SameMap(map, g_sNext) && !StrEqual(map, g_sVoted, false))
	{
		if (g_sNext[0] != '\0' && !g_bHeld && !g_bReleased)
		{
			return false; // not the game's ask: somebody's choice
		}
		// sm_nextmap is empty, so the game's own pick comes through; it asks again every tick.
		if (g_sRaw[0] == '\0')
		{
			strcopy(g_sRaw, sizeof(g_sRaw), map);
		}
		if (!StrEqual(map, g_sRaw, false))
		{
			return false;
		}
	}
	else if (g_bHeld && g_sRaw[0] == '\0' && SameMap(map, g_sNext) && ++g_iNextAsks > 10)
	{
		strcopy(g_sRaw, sizeof(g_sRaw), map); // asked on every tick: its own pick is the next map
	}
	if (Waiting(false))
	{
		return HoldChange();
	}
	char pick[MAP_LEN];
	if (Nominated(pick, sizeof(pick)) && !SameMap(pick, map))
	{
		char asks[MAP_LEN];
		strcopy(asks, sizeof(asks), g_sNext);
		Claim(pick, Why_Nomination, "");
		SetNextMap(pick);
		ServerCommand("changelevel %s", pick);
		Leave(pick, asks);
		return true;
	}
	if (g_sNext[0] != '\0' && !SameMap(map, g_sNext))
	{
		// the game's own pick, asked while the change was held: the next map instead
		if (!g_bReleased)
		{
			ReleaseChange();
		}
		return true;
	}
	return false;
}

// True while the game's change has to wait. The game asks on every tick, so only the timer
// (once a second) counts how long no vote is on the screen.
static bool Waiting(bool second)
{
	if (g_sVoted[0] != '\0' || DirectComing() || ChangeWaits())
	{
		return true;
	}
	if (g_fMapVote == 0.0)
	{
		return false;
	}
	if (second)
	{
		g_iVoteQuiet = IsVoteInProgress() ? 0 : g_iVoteQuiet + 1;
	}
	if (g_iVoteQuiet > 2 || GetEngineTime() - g_fMapVote > VOTE_SECONDS)
	{
		g_fMapVote = 0.0; // cancelled
		return false;
	}
	return true;
}

// The game's map change waits; Timer_Waiting lets it go.
static bool HoldChange()
{
	if (!g_bHeld)
	{
		g_bHeld = true;
		g_iVoteQuiet = 0;
		g_sRaw[0] = '\0'; // it changes from map to map
		g_iNextAsks = 0;
		if (g_sVoted[0] != '\0')
		{
			PrintToChatAll("%sThe map changes to %s as soon as its download is done.", TITAN_PLAIN, g_sVoted);
		}
		LogMessage("map change held: %s", g_sVoted[0] != '\0' ? g_sVoted : DirectComing() ? g_sDirect : ChangeWaits() ? "an asked change downloads" : "a map vote is running");
		CreateTimer(1.0, Timer_Waiting, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	return true;
}

public Action Timer_Waiting(Handle timer)
{
	static int seconds;
	if (!g_bHeld)
	{
		seconds = 0;
		return Plugin_Stop;
	}
	if (!Waiting(true))
	{
		seconds = 0;
		ReleaseChange();
		return Plugin_Stop;
	}
	if (++seconds % 10 == 0 && g_sVoted[0] != '\0')
	{
		PrintToChatAll("%sStill downloading %s (%d s)...", TITAN_PLAIN, g_sVoted, RoundToFloor(GetEngineTime() - g_fVotedSince));
	}
	return Plugin_Continue;
}

void ReleaseChange()
{
	g_bHeld = false;
	g_bReleased = true;
	if (g_sNext[0] != '\0')
	{
		SetNextMap(g_sNext); // empty while held
		ServerCommand("changelevel %s", g_sNext);
	}
}

// A change to map goes ahead: log it, and drop what the game still asks for. asks: what that is,
// when it is not the next map.
void Leave(const char[] map, const char[] asks = "")
{
	char text[128] = "admin, console or plugin";
	if (g_bLeaving && SameMap(map, g_sGone))
	{
		return;
	}
	if (DirectComing() && SameMap(map, g_sDirect))
	{
		strcopy(text, sizeof(text), g_sDirectBy);
		g_sDirect[0] = '\0';
	}
	else if (SameMap(map, g_sNext))
	{
		WhyText(g_NextWhy, g_sNextBy, text, sizeof(text));
	}
	if (!g_bLeaving)
	{
		strcopy(g_sAsked, sizeof(g_sAsked), SameMap(map, g_sNext) ? "" : g_sNext);
		if (asks[0] != '\0')
		{
			strcopy(g_sAsked, sizeof(g_sAsked), asks);
		}
	}
	g_bLeaving = true;
	g_bHeld = false;
	g_bReleased = false;
	g_bLeftEnd = GameOver();
	strcopy(g_sGone, sizeof(g_sGone), map);
	LogMessage("map change: %s -> %s (%s)", g_sCurrent, map, text);
	WriteState(map, map, text, g_bLeftEnd);
	delete g_hLeave;
	g_hLeave = CreateTimer(LEAVE_SECONDS, Timer_LeaveFailed);
}

// Still here: the map did not load. At the end of a game the rotation goes on without it.
public Action Timer_LeaveFailed(Handle timer)
{
	g_hLeave = null;
	g_bLeaving = false;
	LogError("the change to %s did not happen", g_sGone);
	char next[MAP_LEN];
	if (SameMap(g_sGone, g_sNext) && NextInCycle(g_sGone, next, sizeof(next)))
	{
		SetNextMap(next);
	}
	SaveState();
	if (g_bLeftEnd && GameOver())
	{
		ServerCommand("changelevel %s", g_sNext);
	}
	return Plugin_Stop;
}

void NextmapMapStart()
{
	delete g_hLeave;
	g_bLeftovers = g_bLeaving && g_bLeftEnd;
	g_bLeaving = false;
	g_bHeld = false;
	g_bReleased = false;
	g_fMapVote = 0.0;
	if (g_sWon[0] != '\0' && GetEngineTime() - g_fWon > VOTE_SECONDS)
	{
		g_sWon[0] = '\0';
	}
	// The old map's vote announced its winner: here that change would throw everybody out again.
	if (SameMap(g_sWon, g_sDirect))
	{
		g_sDirect[0] = '\0';
	}
	if (!g_bLeftovers)
	{
		g_sAsked[0] = '\0';
	}
}

// One frame after the map's configs: nextmap.smx has moved the rotation on.
public void Frame_NextmapReady(any data)
{
	char next[MAP_LEN], text[128];
	if (SameMap(g_sNext, g_sCurrent) || g_sNext[0] == '\0' || HeldAt(g_sNext) != -1)
	{
		g_NextWhy = Why_Rotation;
		g_sNextBy[0] = '\0';
		// nextmap.smx stops at a rotation map that is not on disk
		if (g_sNext[0] != '\0' && NextInCycle(g_sCurrent, next, sizeof(next)))
		{
			SetNextMap(next);
		}
	}
	Season_Nextmap();
	g_bNextKept = true;
	WhyText(g_NextWhy, g_sNextBy, text, sizeof(text));
	LogMessage("map started: %s, next map: %s (%s)", g_sCurrent, g_sNext, text);
	SaveState();
	HeldMapStart();
}

void SaveState()
{
	char text[128];
	if (g_bLeaving)
	{
		return; // Leave() wrote where we are going
	}
	if (g_sVoted[0] != '\0')
	{
		WhyText(g_VotedWhy, g_sVotedBy, text, sizeof(text));
		WriteState(g_sCurrent, g_sVoted, text);
		return;
	}
	WhyText(g_NextWhy, g_sNextBy, text, sizeof(text));
	WriteState(g_sCurrent, g_NextWhy > Why_Stay && !g_bNextKept ? g_sNext : "", text);
}
