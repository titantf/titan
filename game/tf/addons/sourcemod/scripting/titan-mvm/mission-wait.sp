// titan-mvm: a mission asked for in the first ten seconds of a map (#612, #1894).
// rafmod refuses every full mission name in that time, so the command waits here
// and runs again when it is over. The game clock stands still while nobody is on
// the server, so on an empty one those ten seconds never end: the mission loaded
// only when somebody joined, and "Challenge now" gave up before that. The short
// name of a mission ("intermediate" of mvm_decoy_intermediate) is one rafmod
// takes at any time, because it is on its list of votes for this map. Not when
// Attack on Teufort has a mission of that name: TF2 would load that one (#4649).

#define RAFMOD_VOTE_WINDOW 10.5

static char g_sWaitingPopfile[PLATFORM_MAX_PATH];
static char g_sLetThrough[PLATFORM_MAX_PATH]; // the short name that goes to the game now; "" = none
static Handle g_hWaitingPopfile;

/** Keeps the last mission asked for in rafmod's first ten seconds for later. */
Action Mission_OnPopfileCommand(int client, const char[] command, int argc)
{
	float wait = RAFMOD_VOTE_WINDOW - GetGameTime();
	if (client != 0 || argc < 1 || wait <= 0.0 || FindConVar("sig_banned_missions_file") == null)
	{
		return Plugin_Continue;
	}
	char popfile[PLATFORM_MAX_PATH];
	GetCmdArg(1, popfile, sizeof(popfile));
	if (g_sLetThrough[0] != '\0' && StrEqual(popfile, g_sLetThrough))
	{
		g_sLetThrough[0] = '\0';
		return Plugin_Continue;
	}
	strcopy(g_sWaitingPopfile, sizeof(g_sWaitingPopfile), popfile);
	if (g_hWaitingPopfile == null)
	{
		g_hWaitingPopfile = CreateTimer(wait, Mission_LoadWaiting);
	}
	return Plugin_Stop;
}

Action Mission_LoadWaiting(Handle timer)
{
	g_hWaitingPopfile = null;
	// The seconds went by but not on the game clock: nobody is on.
	if (GetGameTime() < RAFMOD_VOTE_WINDOW && Mission_ShortName(g_sWaitingPopfile, g_sLetThrough, sizeof(g_sLetThrough)))
	{
		ServerCommand("tf_mvm_popfile \"%s\"", g_sLetThrough);
		return Plugin_Stop;
	}
	ServerCommand("tf_mvm_popfile \"%s\"", g_sWaitingPopfile);
	return Plugin_Stop;
}

/**
 * A mission of this map without the map's name; the map's own mission keeps its name. False for one of another
 * map, and for a short name that is a file of its own: TF2 loads scripts/population/<short>.pop before the map's
 * mission, and Attack on Teufort's are there (#959, #4649). The full name then waits until somebody joins.
 */
static bool Mission_ShortName(const char[] popfile, char[] name, int maxlen)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	int len = strlen(map);
	if (StrContains(popfile, map) != 0 || (popfile[len] != '_' && popfile[len] != '\0'))
	{
		return false;
	}
	if (popfile[len] == '\0')
	{
		strcopy(name, maxlen, popfile);
		return true;
	}
	char path[PLATFORM_MAX_PATH];
	Format(path, sizeof(path), "%s%s.pop", POPULATION_PATH, popfile[len + 1]);
	if (popfile[len + 1] == '\0' || FileExists(path, true))
	{
		return false;
	}
	strcopy(name, maxlen, popfile[len + 1]);
	return true;
}

void MissionWait_OnMapEnd()
{
	delete g_hWaitingPopfile;
	g_sLetThrough[0] = '\0';
}
