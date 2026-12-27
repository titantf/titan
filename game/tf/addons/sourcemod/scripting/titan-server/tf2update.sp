// titan-server: restart for a TF2 update while players are on (titantf/titan#940).
// game/server/tf2-update.sh checks Steam every 5 min. When TF2 has a newer build
// and players are on, it writes TF2UPDATE_FILE: one line, the latest restart
// time in unix seconds (15 min out). Steam's own restart request (SteamWorks)
// opens the same 15 min window without the file. Players are told at once and
// warned 10, 5 and 1 min before; the server restarts (systemd runs the TF2
// update before srcds starts again) at the next map change, as soon as nobody
// is on, or at the deadline. A file that tf2-update.sh removes (the build is
// current again) cancels the update; Steam's request stands.
//
// A run in MvM is not cut: from its first wave until the mission is won, the deadline waits. The server then
// restarts 1 min after the run, at the map change, or when nobody is on. A run that goes on 3 h after the deadline
// ends between two waves, and 4 h after it at once (Tf2Update_RunHolds in pure.sp; tf2-update.sh waits as long).
//
// A New Year show is not cut either (titantf/titan#2770): with players on, the restart waits until the pause of
// Staged_ShowPause is over, 20 min at most, and then comes with a 1 min warning. An empty server never waits.

// file:// so SourceMod reads the absolute path, not one under tf/ (see restart.sp).
#define TF2UPDATE_FILE "file:///srv/titan/tf2-update.pending"
#define TF2UPDATE_WINDOW 900
#define TF2UPDATE_STALE 1800  // a deadline this far past (a show waits 20 min) is an old file: ignore it

static int g_iTf2UpdateDeadline;     // 0 = no update waiting
static bool g_bTf2UpdateSteam;       // the window came from Steam's restart request
static int g_iTf2UpdateWarned;       // the lowest minute mark already announced
static bool g_bTf2UpdateOldMap;      // the update was known while an earlier map ran
static bool g_bTf2UpdateRestarting;
static bool s_bTf2UpdateWon;         // the MvM mission on this map is won: its run is over
static bool s_bTf2UpdateHeld;        // the restart waits for a run or a show, and the players know it
static int s_iTf2UpdateRelease;      // the wait ended after the deadline: the restart comes at this time, 0 none

void Tf2Update_Init()
{
	HookEvent("mvm_mission_complete", Event_Tf2UpdateWon, EventHookMode_PostNoCopy);
	HookEvent("mvm_begin_wave", Event_Tf2UpdateWave, EventHookMode_PostNoCopy);
}

public void Event_Tf2UpdateWon(Event event, const char[] name, bool dontBroadcast)
{
	s_bTf2UpdateWon = true;
}

public void Event_Tf2UpdateWave(Event event, const char[] name, bool dontBroadcast)
{
	s_bTf2UpdateWon = false;
}

/** An MvM mission is under way: a wave runs, or one is won and the next one waits. `wave`: one runs now. */
bool Tf2Update_InRun(bool &wave)
{
	wave = false;
	if (s_bTf2UpdateWon || !Server_IsPlayingMvM())
	{
		return false;
	}
	wave = GameRules_GetRoundState() == RoundState_RoundRunning;
	return wave || Server_MvMWave() > 1;
}

void Tf2Update_OnMapStart()
{
	g_bTf2UpdateRestarting = false;
	s_bTf2UpdateWon = false;
	s_bTf2UpdateHeld = false;
	s_iTf2UpdateRelease = 0;
	CreateTimer(5.0, Timer_Tf2Update, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	// The map changed with an update waiting: this is the restart point, but not in a show.
	if (g_iTf2UpdateDeadline > 0 && g_bTf2UpdateOldMap && !Staged_ShowPause(GetTime()))
	{
		Tf2Update_Restart("map change");
	}
}

void Tf2Update_OnMapEnd()
{
	g_bTf2UpdateOldMap = g_iTf2UpdateDeadline > 0;
}

public Action SteamWorks_RestartRequested()
{
	Tf2Update_Begin(GetTime() + TF2UPDATE_WINDOW, true);
	return Plugin_Continue;
}

/** The deadline in TF2UPDATE_FILE, or 0 when there is none (no file, unreadable, stale). */
static int Tf2Update_ReadFile(int now)
{
	if (!FileExists(TF2UPDATE_FILE))
	{
		return 0;
	}
	File file = OpenFile(TF2UPDATE_FILE, "r");
	if (file == null)
	{
		return 0;
	}
	char line[32];
	bool read = file.ReadLine(line, sizeof(line));
	delete file;
	if (!read)
	{
		return 0;
	}
	TrimString(line);
	int deadline = StringToInt(line);
	int stale = TF2UPDATE_STALE + (Server_IsPlayingMvM() ? TF2UPDATE_RUN_MAX : 0);
	if (deadline <= 0 || deadline < now - stale || deadline > now + 2 * TF2UPDATE_WINDOW)
	{
		return 0;
	}
	return deadline;
}

static int Tf2Update_MinutesLeft(int now)
{
	int left = g_iTf2UpdateDeadline - now;
	return left <= 0 ? 0 : (left + 59) / 60;
}

static void Tf2Update_Announce(const char[] message)
{
	PrintCenterTextAll("%s", message);
	PrintToChatAll("\x07FFB000[TF2 update]\x01 %s", message);
}

static void Tf2Update_Begin(int deadline, bool steam)
{
	if (steam)
	{
		g_bTf2UpdateSteam = true;
	}
	if (g_iTf2UpdateDeadline > 0 && g_iTf2UpdateDeadline <= deadline)
	{
		return;
	}
	bool first = g_iTf2UpdateDeadline == 0;
	g_iTf2UpdateDeadline = deadline;
	int now = GetTime();
	int minutes = Tf2Update_MinutesLeft(now);
	g_iTf2UpdateWarned = minutes;
	LogMessage("TF2 update waiting (%s): restart at the next map change or in %d min", steam ? "Steam restart request" : "tf2-update.sh", minutes);
	if (first)
	{
		bool wave;
		if (Tf2Update_InRun(wave))
		{
			s_bTf2UpdateHeld = true;
			Tf2Update_Announce("TF2 has an update. The server restarts to install it after your mission, or at the next map change.");
			return;
		}
		if (Staged_ShowPause(now))
		{
			s_bTf2UpdateHeld = true;
			Tf2Update_Announce("TF2 has an update. The server restarts to install it after the New Year show.");
			return;
		}
		char message[192];
		Format(message, sizeof(message), "TF2 has an update. The server restarts to install it at the next map change, or in %d minute%s at the latest.", minutes, minutes == 1 ? "" : "s");
		Tf2Update_Announce(message);
	}
}

static void Tf2Update_Cancel()
{
	LogMessage("TF2 update cancelled: the build is current again");
	g_iTf2UpdateDeadline = 0;
	g_bTf2UpdateOldMap = false;
	s_bTf2UpdateHeld = false;
	s_iTf2UpdateRelease = 0;
}

public Action Timer_Tf2Update(Handle timer)
{
	if (g_bTf2UpdateRestarting)
	{
		return Plugin_Continue;
	}
	int now = GetTime();
	int fromFile = Tf2Update_ReadFile(now);
	if (fromFile > 0)
	{
		Tf2Update_Begin(fromFile, false);
	}
	else if (g_iTf2UpdateDeadline > 0 && !g_bTf2UpdateSteam)
	{
		Tf2Update_Cancel();
	}
	if (g_iTf2UpdateDeadline == 0)
	{
		return Plugin_Continue;
	}
	if (Server_CountConnectedHumans() == 0)
	{
		Tf2Update_Restart("nobody on");
		return Plugin_Continue;
	}
	bool wave;
	bool run = Tf2Update_InRun(wave);
	bool runHolds = Tf2Update_RunHolds(run, wave, now - g_iTf2UpdateDeadline);
	if (runHolds || Staged_ShowPause(now))
	{
		s_iTf2UpdateRelease = 0;
		if (!s_bTf2UpdateHeld)
		{
			s_bTf2UpdateHeld = true;
			LogMessage("TF2 update: the restart waits for the %s", runHolds ? "MvM run on this map" : "New Year show");
			Tf2Update_Announce(runHolds
				? "The TF2 update waits for your mission. The server restarts after it, or at the next map change."
				: "The TF2 update waits for the New Year show. The server restarts after it.");
		}
		return Plugin_Continue;
	}
	if (s_bTf2UpdateHeld)
	{
		Tf2Update_Release(now);
		return Plugin_Continue;
	}
	if (now >= (s_iTf2UpdateRelease > 0 ? s_iTf2UpdateRelease : g_iTf2UpdateDeadline))
	{
		Tf2Update_Restart(s_iTf2UpdateRelease > 0 ? "the wait is over" : "deadline");
		return Plugin_Continue;
	}
	int minutes = Tf2Update_MinutesLeft(now);
	int marks[3] = { 10, 5, 1 };
	for (int i = 0; i < sizeof(marks); i++)
	{
		if (minutes <= marks[i] && g_iTf2UpdateWarned > marks[i])
		{
			g_iTf2UpdateWarned = marks[i];
			char message[128];
			Format(message, sizeof(message), "The server restarts for the TF2 update in %d minute%s.", marks[i], marks[i] == 1 ? "" : "s");
			Tf2Update_Announce(message);
			break;
		}
	}
	return Plugin_Continue;
}

/** The run or the show is over: what is left until the deadline counts again, or 1 min when that is nearly here or past. */
static void Tf2Update_Release(int now)
{
	s_bTf2UpdateHeld = false;
	int minutes = Tf2Update_MinutesLeft(now);
	if (minutes <= 1)
	{
		minutes = 1;
		s_iTf2UpdateRelease = now + 60;
	}
	g_iTf2UpdateWarned = minutes;
	LogMessage("TF2 update: no run or show holds the restart any more, it comes in %d min", minutes);
	char message[128];
	Format(message, sizeof(message), "The server restarts for the TF2 update in %d minute%s.", minutes, minutes == 1 ? "" : "s");
	Tf2Update_Announce(message);
}

static void Tf2Update_Restart(const char[] why)
{
	if (g_bTf2UpdateRestarting)
	{
		return;
	}
	g_bTf2UpdateRestarting = true;
	LogMessage("TF2 update: restarting the server to install it (%s)", why);
	if (Server_CountConnectedHumans() > 0)
	{
		Tf2Update_Announce("Restarting now to install the TF2 update. Rejoin in about 2 minutes.");
	}
	CreateTimer(3.0, Timer_Tf2UpdateQuit);
}

public Action Timer_Tf2UpdateQuit(Handle timer)
{
	// systemd starts srcds again, and its ExecStartPre runs the update (restart.sp, #1287).
	Restart_Quit("TF2 update");
	return Plugin_Stop;
}
