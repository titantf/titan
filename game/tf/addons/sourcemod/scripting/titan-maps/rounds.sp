// titan-maps: rounds (`maps.round.end`). A round runs from
// teamplay_round_active (or arena_round_start) to teamplay_round_win or
// teamplay_round_stalemate. Rounds in waiting for players, on MvM (titan-mvm
// sends its waves) and rounds with no human on RED or BLU are not sent. At
// round end, in order: the buffered kills, the round (with every human's
// best life and who really played it, roundtime.sp), every human's play time; then the rating check (rating.sp).
// A won MvM mission has no teamplay_round_win: it only runs the rating check (#3912).

bool g_bRoundActive;
float g_flRoundStart;

void Rounds_Init()
{
	HookEvent("teamplay_round_active", Event_RoundActive);
	HookEvent("arena_round_start", Event_RoundActive);
	HookEvent("teamplay_round_win", Event_RoundWin);
	HookEvent("teamplay_round_stalemate", Event_RoundStalemate);
	HookEvent("mvm_mission_complete", Event_MissionWon, EventHookMode_PostNoCopy);
}

void Rounds_OnMapStart()
{
	g_bRoundActive = false;
	RoundTime_Reset();
}

public void Event_RoundActive(Event event, const char[] name, bool dontBroadcast)
{
	g_bRoundActive = Maps_RoundsCount();
	g_flRoundStart = GetEngineTime();
	Combat_OnRoundStart();
	RoundTime_Reset();
}

public void Event_RoundWin(Event event, const char[] name, bool dontBroadcast)
{
	int team = event.GetInt("team");
	Rounds_End(Maps_IsPlayingTeam(team) ? team : 0);
}

public void Event_RoundStalemate(Event event, const char[] name, bool dontBroadcast)
{
	Rounds_End(0);
}

public void Event_MissionWon(Event event, const char[] name, bool dontBroadcast)
{
	Rating_OnRoundEnd();
}

/** winner: MAPS_TEAM_RED, MAPS_TEAM_BLU or 0 (stalemate). */
void Rounds_End(int winner)
{
	// Only once per round: some modes send teamplay_round_stalemate and then
	// teamplay_round_win, and a round already running when the plugin loaded
	// has no start time.
	bool active = g_bRoundActive;
	g_bRoundActive = false;
	if (active)
	{
		Combat_Flush();
		if (g_bMapValid && Maps_RoundsCount() && Maps_HumansPlaying() > 0)
		{
			Events_RoundEnd(winner, RoundToFloor(GetEngineTime() - g_flRoundStart));
		}
	}
	// The rating check runs once per player and visit (rating.sp), so a
	// second call in the same round end does nothing.
	Rating_OnRoundEnd();
}
