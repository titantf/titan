// Globals of titan-mvm-challenges: one Challenge per config block, with its
// detection (read once per map) and its run state.

#define MVMC_KEY 48
#define MVMC_SIG 192
#define MVMC_LIST 512
#define MVMC_MAX_NEED 16

enum struct Challenge
{
	char id[MVMC_KEY];
	char pack[16];
	char mission[MVMC_KEY];
	char name[64];
	char desc[160];
	bool win;
	bool normal;              // an ordinary step of the mission: reported without a team announcement

	// Detection (config).
	char start[MVMC_SIG];     // arms (and re-arms) the window; empty = armed from map load
	char goal[MVMC_LIST];     // '|' list: the signals that count; empty with a robot filter = the kill itself
	char fail[MVMC_LIST];     // '|' list: fails the window once more than `lives` fire
	char skip[MVMC_SIG];      // the map's secret way past the goal: fails the window at once, whatever `lives` says
	char need[MVMC_LIST];     // '|' list: each must fire inside the window before the goal counts
	char popfile[64];         // glob the running popfile must match (30-wave missions, Hellburg)
	int count;                // goal hits needed (default 1)
	float within;             // seconds from arming; 0 = no limit
	int lives;                // fail hits tolerated
	int wave;                 // goal "wave_start": wave number reached
	int streak;               // clean waves in a row (no RED death) instead of a goal
	bool everyone;            // every active RED player must have activated the goal (or be in `area`)
	bool hasArea;
	float area[6];            // with `everyone`: the finish area (mins, maxs); the goal opens it
	int activators;           // distinct activators needed instead of `count`, at most the active RED players
	bool retry;               // a lost wave starts the challenge again
	// Kill filter (robot deaths): any set field must match.
	char robot[MVMC_LIST];    // '|' list of pop-name globs
	char icon[64];            // class icon glob (m_iszClassIcon)
	char items[64];           // ' ' list of item definition indexes of the killing weapon
	char weapon[32];          // substring of the kill's weapon log name ("spellbook")
	bool melee;
	bool crit;
	bool headshot;
	bool giant;
	int ordinal;              // only the n-th death of that robot name counts
	bool distinct;            // count distinct robot names
	bool once;                // `start` arms the window only the first time
	bool fromstart;           // counts only on a run from wave 1 with no wave skipped

	// Run state.
	bool armed;
	bool failed;
	bool done;
	bool dirty;               // a RED death since the last wave started (streak)
	float armedAt;
	int progress;
	int fails;
	int needSeen;             // bit per `need` entry
	StringMap seen;           // activators (userid) or distinct robot names
	bool watching;            // the goal opened the `area`: who stands in it counts
}

ArrayList g_Challenges;
StringMap g_Deaths;           // lower-case robot name -> deaths this map
bool g_bApi;
bool g_bLoaded;               // this map has a challenges config
int g_iWave;                  // current wave number (1-based)
bool g_bWaveOn;               // a wave is running (the game also "fails" a wave when a mission loads)
bool g_bLost;                 // the last wave was lost
bool g_bSkipped;              // this run started past wave 1 or jumped a wave
bool g_bFinished;             // `finish` fired this map
char g_sFinish[MVMC_LIST];    // '|' list: signals that end the map (the config's "finish")
char g_sMap[PLATFORM_MAX_PATH];
char g_sPopfile[PLATFORM_MAX_PATH];   // the mission the goals count for now

/** The running mission's popfile; false when the map has none. */
bool Mvmc_Popfile(char[] pop, int maxlen)
{
	pop[0] = '\0';
	int res = FindEntityByClassname(-1, "tf_objective_resource");
	if (res == -1)
	{
		return false;
	}
	GetEntPropString(res, Prop_Send, "m_iszMvMPopfileName", pop, maxlen);
	return pop[0] != '\0';
}

/** RED humans in game (not bots, not spectators). */
bool Mvmc_IsRedHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client)
		&& GetClientTeam(client) == view_as<int>(TFTeam_Red);
}

/** RED humans who play: an AFK player never holds up the team. */
bool Mvmc_IsActive(int client)
{
	return Mvmc_IsRedHuman(client) && !TitanAfk_Is(client);
}

int Mvmc_ActiveCount()
{
	int n;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvmc_IsActive(client))
		{
			n++;
		}
	}
	return n;
}

/** A BLU robot. */
bool Mvmc_IsRobot(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && IsFakeClient(client)
		&& GetClientTeam(client) == view_as<int>(TFTeam_Blue);
}
