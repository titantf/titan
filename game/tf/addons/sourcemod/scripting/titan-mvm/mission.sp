// titan-mvm: a random mission on every MvM map (legacy mvm_helper.sp +
// MvM_LoadRandomMission in titan/gamemode/mvm.sp). The map list ("MvM" map
// list, mvm_* maps) is matched with the stock popfiles plus those of
// scripts/population/ (setup.sh installs the Machine Attacks popfiles there);
// each popfile belongs to the map with the longest name it starts with. On map
// start one popfile of the current map is chosen with `tf_mvm_popfile`. Staff
// switch missions on and off in the admin panel (mission-pool.sp, #1488).
//
// rafmod refuses every mission name in the first ten seconds of a map until
// somebody votes for one (it takes the start of the map for a vote), so a fresh
// server kept the map's default mission and Attack on Teufort maps had no
// robots (#612). Such a command waits here until those seconds are over.
//
// Players change the mission from a menu (catalog.sp, menu.sp, vote.sp).
//
// configs/missions-pulled.txt (game/custom/mvm) names missions that are never picked or offered: they crash, hang or
// stop in a wave (#708). It covers the old servers' missions in tf/custom too, which win over a repo copy. The missions
// of a map in configs/titan-map-trial.txt are in play on that one server all the same (#1453).

#include <titan/common/map-trial>

#define POPULATION_PATH "scripts/population/"
#define RAFMOD_VOTE_WINDOW 10.5
#define PULLED_PATH "configs/missions-pulled.txt"

StringMap g_hPopfiles;   // map name → ArrayList of popfile names
ArrayList g_hMvmMaps;    // known mvm_* maps
StringMap g_hPulled;     // lower-case popfile names out of play (#708)

static char g_sWaitingPopfile[PLATFORM_MAX_PATH];
static Handle g_hWaitingPopfile;

// TF2's own missions: popfile, the name TF2 shows, difficulty (g_sMissionTiers).
static const char g_sStockMissions[][][] =
{
	{ "mvm_bigrock", "Benign Infiltration", "norm" },
	{ "mvm_bigrock_advanced1", "Broken Parts", "adv" },
	{ "mvm_bigrock_advanced2", "Bone Shaker", "adv" },
	{ "mvm_coaltown", "Crash Course", "norm" },
	{ "mvm_coaltown_intermediate", "Cave-in", "int" },
	{ "mvm_coaltown_intermediate2", "Quarry", "int" },
	{ "mvm_coaltown_advanced", "Ctrl+Alt+Destruction", "adv" },
	{ "mvm_coaltown_advanced2", "CPU Slaughter", "adv" },
	{ "mvm_coaltown_expert1", "Cataclysm", "exp" },
	{ "mvm_decoy", "Doe's Drill", "norm" },
	{ "mvm_decoy_intermediate", "Doe's Doom", "int" },
	{ "mvm_decoy_intermediate2", "Day of Wreckening", "int" },
	{ "mvm_decoy_advanced", "Disk Deletion", "adv" },
	{ "mvm_decoy_advanced2", "Data Demolition", "adv" },
	{ "mvm_decoy_advanced3", "Disintegration", "adv" },
	{ "mvm_decoy_expert1", "Desperation", "exp" },
	{ "mvm_ghost_town", "Caliginous Caper", "666" },
	{ "mvm_ghost_town_666", "Ghost Town 666", "666" },
	{ "mvm_mannworks", "Mann-euvers", "norm" },
	{ "mvm_mannworks_intermediate", "Mean Machines", "int" },
	{ "mvm_mannworks_intermediate2", "Mann Hunt", "int" },
	{ "mvm_mannworks_advanced", "Machine Massacre", "adv" },
	{ "mvm_mannworks_ironman", "Mech Mutilation", "adv" },
	{ "mvm_mannworks_expert1", "Mannslaughter", "exp" },
	{ "mvm_mannhattan", "Big Apple Barricade", "int" },
	{ "mvm_mannhattan_advanced1", "Empire Escalation", "adv" },
	{ "mvm_mannhattan_advanced2", "Metro Malice", "adv" },
	{ "mvm_rottenburg", "Village Vanguard", "int" },
	{ "mvm_rottenburg_advanced1", "Hamlet Hostility", "adv" },
	{ "mvm_rottenburg_advanced2", "Bavarian Botbash", "adv" }
};

void Mission_Init()
{
	g_hPopfiles = new StringMap();
	g_hMvmMaps = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	Pool_Init();
	Mission_GenerateMapData();
	AddCommandListener(Mission_OnPopfileCommand, "tf_mvm_popfile");
}

/** Keeps the last mission asked for in rafmod's first ten seconds for later. */
Action Mission_OnPopfileCommand(int client, const char[] command, int argc)
{
	float wait = RAFMOD_VOTE_WINDOW - GetGameTime();
	if (client != 0 || argc < 1 || wait <= 0.0 || FindConVar("sig_banned_missions_file") == null)
	{
		return Plugin_Continue;
	}
	GetCmdArg(1, g_sWaitingPopfile, sizeof(g_sWaitingPopfile));
	if (g_hWaitingPopfile == null)
	{
		g_hWaitingPopfile = CreateTimer(wait, Mission_LoadWaiting);
	}
	return Plugin_Stop;
}

Action Mission_LoadWaiting(Handle timer)
{
	g_hWaitingPopfile = null;
	ServerCommand("tf_mvm_popfile \"%s\"", g_sWaitingPopfile);
	return Plugin_Stop;
}

void Mission_OnMapEnd()
{
	delete g_hWaitingPopfile;
	Catalog_Clear();
	Vote_OnMapEnd();
}

/** False while a wave runs and while TF2 shows how it ended. */
bool Mission_BetweenWaves()
{
	RoundState state = GameRules_GetRoundState();
	if (state == RoundState_TeamWin || state == RoundState_GameOver)
	{
		return false;
	}
	int resource = Mvm_ObjectiveResource();
	return state != RoundState_RoundRunning
		|| (resource != -1 && GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves") != 0);
}

/** The missions of every known map that staff have on (mission-pool.sp); the current map is always one of them. */
void Mission_GenerateMapData()
{
	for (int i = 0; i < g_hMvmMaps.Length; i++)
	{
		char known[PLATFORM_MAX_PATH];
		ArrayList old;
		g_hMvmMaps.GetString(i, known, sizeof(known));
		if (g_hPopfiles.GetValue(known, old))
		{
			delete old;
		}
	}
	g_hPopfiles.Clear();
	g_hMvmMaps.Clear();
	Pool_BeginListing();

	char map[PLATFORM_MAX_PATH];
	int serial = -1;
	ArrayList mapList = view_as<ArrayList>(ReadMapList(null, serial, "MvM", MAPLIST_FLAG_MAPSFOLDER | MAPLIST_FLAG_NO_DEFAULT));
	if (mapList != null)
	{
		for (int i = 0; i < mapList.Length; i++)
		{
			mapList.GetString(i, map, sizeof(map));
			Mission_AddMap(map);
		}
		delete mapList;
	}
	GetCurrentMap(map, sizeof(map));
	Mission_AddMap(map);
	if (g_hMvmMaps.Length == 0)
	{
		return;
	}

	Mission_ReadPulled();
	int noMap = 0;
	char noMapExample[PLATFORM_MAX_PATH];
	for (int i = 0; i < sizeof(g_sStockMissions); i++)
	{
		Mission_CountNoMap(Mission_AddPopfile(g_sStockMissions[i][0]), g_sStockMissions[i][0], noMap, noMapExample);
	}
	DirectoryListing dir = DirExists(POPULATION_PATH, true) ? OpenDirectory(POPULATION_PATH, true) : null;
	char file[PLATFORM_MAX_PATH];
	FileType type;
	while (dir != null && dir.GetNext(file, sizeof(file), type))
	{
		int len = strlen(file);
		if (type == FileType_File && len > 4 && StrContains(file, "mvm_", false) == 0 && StrEqual(file[len - 4], ".pop", false))
		{
			file[len - 4] = '\0';
			Mission_CountNoMap(Mission_AddPopfile(file), file, noMap, noMapExample);
		}
	}
	delete dir;
	Pool_EndListing();
	Mission_LogNoMap(noMap, noMapExample);
}

/** Counts a popfile that has no installed map; the first one is kept as the example. */
void Mission_CountNoMap(bool added, const char[] popfile, int &noMap, char noMapExample[PLATFORM_MAX_PATH])
{
	if (!added && noMap++ == 0)
	{
		strcopy(noMapExample, sizeof(noMapExample), popfile);
	}
}

/**
 * One line for all popfiles whose map is not installed; they stay out of the menu and votes.
 * A line per popfile filled the log on every load (1,020 names in a week on MvM, #714).
 */
void Mission_LogNoMap(int noMap, const char[] noMapExample)
{
	if (noMap > 0)
	{
		LogMessage("%d missions have no installed map and are left out, for example %s", noMap, noMapExample);
	}
}

void Mission_AddMap(const char[] map)
{
	if (StrContains(map, "mvm_", false) == 0 && Mission_FindMap(map) == -1)
	{
		g_hMvmMaps.PushString(map);
		g_hPopfiles.SetValue(map, new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH)));
	}
}

int Mission_FindMap(const char[] map)
{
	return Mission_FindName(g_hMvmMaps, map);
}

/** Index of a map or popfile name in a list, upper and lower case alike, or -1. */
int Mission_FindName(ArrayList list, const char[] name)
{
	char entry[PLATFORM_MAX_PATH];
	for (int i = 0; i < list.Length; i++)
	{
		list.GetString(i, entry, sizeof(entry));
		if (StrEqual(entry, name, false))
		{
			return i;
		}
	}
	return -1;
}

/** The missions in play of a map, by its index in g_hMvmMaps. Not yours to delete. */
ArrayList Mission_ListOf(int index)
{
	char map[PLATFORM_MAX_PATH];
	ArrayList list;
	g_hMvmMaps.GetString(index, map, sizeof(map));
	g_hPopfiles.GetValue(map, list);
	return list;
}

/**
 * The known map with the longest name the popfile starts with, in any case:
 * mvm_TrainHouse_Exp_Expert.pop is for mvm_trainhouse. Its index, or -1.
 */
int Mission_MapOf(const char[] popfile)
{
	int best = -1;
	int bestLen = -1;
	char map[PLATFORM_MAX_PATH];
	for (int i = 0; i < g_hMvmMaps.Length; i++)
	{
		g_hMvmMaps.GetString(i, map, sizeof(map));
		int len = strlen(map);
		if (len > bestLen && StrContains(popfile, map, false) == 0 && (popfile[len] == '_' || popfile[len] == '\0'))
		{
			best = i;
			bestLen = len;
		}
	}
	return best;
}

/**
 * Adds an installed mission to its map, unless it is pulled or staff have it off.
 * It keeps its own spelling, since file names on Linux are case-sensitive. False
 * when its map is not installed.
 */
bool Mission_AddPopfile(const char[] popfile)
{
	if (Mission_Pulled(popfile))
	{
		return true;
	}
	int map = Mission_MapOf(popfile);
	if (map == -1)
	{
		return false;
	}
	ArrayList list = Mission_ListOf(map);
	if (Pool_Take(popfile, map) && Mission_FindName(list, popfile) == -1)
	{
		list.PushString(popfile);
	}
	return true;
}

/** Reads PULLED_PATH: a popfile name per line, then `//` and why. */
void Mission_ReadPulled()
{
	delete g_hPulled;
	g_hPulled = new StringMap();
	char path[PLATFORM_MAX_PATH], line[PLATFORM_MAX_PATH * 2];
	BuildPath(Path_SM, path, sizeof(path), PULLED_PATH);
	File file = OpenFile(path, "r");
	if (file == null)
	{
		return;
	}
	while (file.ReadLine(line, sizeof(line)))
	{
		int comment = StrContains(line, "//");
		if (comment != -1)
		{
			line[comment] = '\0';
		}
		TrimString(line);
		Mission_Lower(line);
		if (line[0] != '\0')
		{
			g_hPulled.SetValue(line, true);
		}
	}
	delete file;
	LogMessage("%d missions are out of play (%s).", g_hPulled.Size, PULLED_PATH);
}

/** True for a mission of PULLED_PATH, upper and lower case alike, unless its map is on trial here. */
bool Mission_Pulled(const char[] popfile)
{
	if (g_hPulled == null)
	{
		return false;
	}
	char key[PLATFORM_MAX_PATH];
	strcopy(key, sizeof(key), popfile);
	Mission_Lower(key);
	bool pulled;
	return g_hPulled.GetValue(key, pulled) && !Titan_OnMapTrial(popfile);
}

void Mission_Lower(char[] text)
{
	for (int i = 0; text[i] != '\0'; i++)
	{
		text[i] = CharToLower(text[i]);
	}
}

/** The current map's popfiles (the plugin's own list), or null off mvm_ maps. */
ArrayList Mission_CurrentPopfiles()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	// Attack on Teufort chooses the missions of the normal maps itself.
	if (StrContains(map, "mvm_", false) != 0)
	{
		return null;
	}
	int index = Mission_FindMap(map);
	if (index == -1)
	{
		// Installed after the plugin loaded, or not in the map list.
		Mission_GenerateMapData();
		index = Mission_FindMap(map);
	}
	return Mission_ListOf(index);
}

/** Legacy MvM_LoadRandomMission: `tf_mvm_popfile <random popfile of this map>`, by weight. */
void Mission_LoadRandom()
{
	ArrayList list = Mvm_Playing() ? Mission_CurrentPopfiles() : null;
	if (list == null)
	{
		return;
	}
	if (list.Length == 0)
	{
		LogError("titan-mvm: no mission for this map");
		return;
	}
	char popfile[PLATFORM_MAX_PATH];
	list.GetString(Pool_Pick(list), popfile, sizeof(popfile));
	Mission_Load(popfile);
}

void Mission_Load(const char[] popfile)
{
	ServerCommand("tf_mvm_popfile \"%s\"", popfile);
	LogMessage("Updated mission to '%s'.", popfile);
}

/** TF2's name and difficulty for one of its own missions. */
bool Mission_Stock(const char[] popfile, char[] label, int labelLen, char[] tier, int tierLen)
{
	for (int i = 0; i < sizeof(g_sStockMissions); i++)
	{
		if (StrEqual(popfile, g_sStockMissions[i][0], false))
		{
			strcopy(label, labelLen, g_sStockMissions[i][1]);
			strcopy(tier, tierLen, g_sStockMissions[i][2]);
			return true;
		}
	}
	return false;
}
