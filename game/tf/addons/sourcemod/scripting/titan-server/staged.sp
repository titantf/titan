// titan-server: a plugin update that waited too long (titantf/titan#1527).
// plugin-pull (game/server/PLUGIN-UPDATES.md) puts new plugin files on disk and
// SourceMod loads them at the next map change. On an empty server that is at
// once (#1170). With players on, an x1000 map can last 24 hours, so the update
// waited just as long. Every release has a new titan-server.smx, so a new file
// time of this plugin's own .smx means an update waits. After STAGED_WAIT the
// map changes when a round ends; on a map whose rounds do not end, after twice
// that time, with a warning 10, 5 and 1 min before. Nothing waiting: long maps
// stay. Left alone: Mann vs. Machine (its maps change with the missions) and
// sandbox maps (a map change removes what players built). In the minutes of a
// New Year show the map does not change for an update either (#2770).

#define STAGED_WAIT 10800          // seconds an update may wait before the map changes at a round end
#define STAGED_CHECK 30.0
#define STAGED_COUNTDOWN 600       // the first warning before a change without a round end
#define STAGED_ROUND_DELAY 4.0     // after the round end: time to read who won, and before the next round (5 s, #7064)

static int s_iStagedLoaded = -1;   // file time of this plugin's .smx when it loaded
static int s_iStagedSince;         // when the update was first seen, 0 = none waits
static int s_iStagedWarned;        // lowest minute mark announced
static bool s_bStagedAnnounced;    // the "when this round ends" line was shown
static bool s_bStagedChanging;

void Staged_Init()
{
	s_iStagedLoaded = Version_FileTime();
	HookEvent("teamplay_round_win", Staged_OnRoundWin);
}

void Staged_OnMapStart()
{
	// Still the same plugin instance: SourceMod did not take the file for a newer one. It is
	// not waiting for a map change, so the map must not change for it again.
	if (s_iStagedSince > 0)
	{
		s_iStagedLoaded = Version_FileTime();
	}
	s_iStagedSince = 0;
	s_iStagedWarned = 0;
	s_bStagedAnnounced = false;
	s_bStagedChanging = false;
	CreateTimer(STAGED_CHECK, Timer_Staged, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

static bool Staged_MapAllowed()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return strncmp(map, "gm_", 3, false) != 0 && GameRules_GetProp("m_bPlayingMannVsMachine") == 0;
}

/** The map to go to: the next map, or this one again (idle.sp). */
static void Staged_NextMap(char[] map, int maxlen, char[] name, int nameLen)
{
	Idle_ReloadMap(map, maxlen);
	if (!GetMapDisplayName(map, name, nameLen))
	{
		strcopy(name, nameLen, map);
	}
}

static void Staged_Announce(const char[] message)
{
	PrintCenterTextAll("%s", message);
	PrintToChatAll("\x07FFB000[Update]\x01 %s", message);
}

public Action Timer_Staged(Handle timer)
{
	if (s_bStagedChanging)
	{
		return Plugin_Continue;
	}
	int now = GetTime();
	int file = Version_FileTime();
	if (file == -1 || s_iStagedLoaded == -1 || file == s_iStagedLoaded)
	{
		s_iStagedSince = 0; // rolled back to the running file, or unknown
		return Plugin_Continue;
	}
	if (s_iStagedSince == 0)
	{
		s_iStagedSince = now;
	}
	int waited = now - s_iStagedSince;
	// No change in a New Year show, and no countdown that would end in one: it starts after the show.
	if (Staged_ShowPause(now) || (s_iStagedWarned == 0 && Staged_ShowPause(now + STAGED_COUNTDOWN)))
	{
		int most = 2 * STAGED_WAIT - STAGED_COUNTDOWN - 1;
		if (waited > most)
		{
			s_iStagedSince = now - most;
		}
		s_iStagedWarned = 0;
		return Plugin_Continue;
	}
	StagedStep step = Staged_StepAt(waited, STAGED_WAIT);
	// Nobody on: plugin-pull and version.sp change the map themselves.
	if (step == StagedStep_Wait || Server_CountConnectedHumans() == 0 || !Staged_MapAllowed())
	{
		return Plugin_Continue;
	}
	char map[PLATFORM_MAX_PATH], name[PLATFORM_MAX_PATH], message[192];
	Staged_NextMap(map, sizeof(map), name, sizeof(name));
	if (!s_bStagedAnnounced)
	{
		s_bStagedAnnounced = true;
		LogMessage("Plugin update waiting for %d min: the map changes to %s when this round ends", waited / 60, map);
		Format(message, sizeof(message), "A server update is ready. The map changes to %s when this round ends.", name);
		Staged_Announce(message);
		return Plugin_Continue;
	}
	int mark = Staged_WarnMark(waited, STAGED_WAIT, s_iStagedWarned);
	if (mark > 0)
	{
		s_iStagedWarned = mark;
		Format(message, sizeof(message), "The map changes to %s in %d minute%s to install a server update.", name, mark, mark == 1 ? "" : "s");
		Staged_Announce(message);
	}
	else if (step == StagedStep_Now && s_iStagedWarned == 1)
	{
		Staged_Change("no round end");
	}
	return Plugin_Continue;
}

public void Staged_OnRoundWin(Event event, const char[] eventName, bool dontBroadcast)
{
	// full_round is 0 between the stages of a multi-stage map.
	if (s_bStagedChanging || s_iStagedSince == 0 || !event.GetBool("full_round")
		|| Staged_StepAt(GetTime() - s_iStagedSince, STAGED_WAIT) == StagedStep_Wait
		|| Staged_ShowPause(GetTime()) || Server_CountConnectedHumans() == 0 || !Staged_MapAllowed())
	{
		return;
	}
	Staged_Change("round end");
}

static void Staged_Change(const char[] why)
{
	s_bStagedChanging = true;
	char map[PLATFORM_MAX_PATH], name[PLATFORM_MAX_PATH], message[192];
	Staged_NextMap(map, sizeof(map), name, sizeof(name));
	LogMessage("Plugin update waited %d min: changing the map to %s (%s)", (GetTime() - s_iStagedSince) / 60, map, why);
	Format(message, sizeof(message), "Changing the map to %s to install a server update.", name);
	Staged_Announce(message);
	CreateTimer(STAGED_ROUND_DELAY, Timer_StagedChange, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_StagedChange(Handle timer)
{
	if (IsVoteInProgress())
	{
		return Plugin_Continue; // may be a map vote: its winner becomes the next map
	}
	char map[PLATFORM_MAX_PATH], name[PLATFORM_MAX_PATH];
	Staged_NextMap(map, sizeof(map), name, sizeof(name));
	ForceChangeLevel(map, "Titan update");
	return Plugin_Stop;
}
