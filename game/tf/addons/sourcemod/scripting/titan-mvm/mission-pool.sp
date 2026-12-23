// titan-mvm: the missions staff switched on for this server (mission pools of
// the admin panel, `GET /mvm/missions`, #1488). The list covers every map. An
// installed mission that is not on it is off: not in the random pick, the menu
// or votes. A map with none of its installed missions on plays all of them, and
// so does every map without a list or with an empty one. Missions pulled from
// play (#708, mission.sp) stay out either way.
//
// The list is asked for 20 seconds after an mvm_ map starts and every 5 minutes,
// and kept on disk: while titan.tf is away the last one goes on. It is only
// stored during a map. The next map start puts it to use (Pool_OnMapStart), so
// nothing changes in the middle of a map.
//
// mission-pool-list.sp asks for the list and keeps it, mission-pool-files.sp
// fetches the missions that do not ship with the servers. Once per map the
// server tells what it plays (`POST /mvm/missions/report`), for the warnings in
// the admin panel.

#define POOL_AFTER_MAP_START 20.0
#define POOL_INTERVAL 300.0
#define POOL_NAME_LEN 64
#define POOL_LABEL_LEN 96
#define POOL_MAKER_LEN 64
#define POOL_HASH_LEN 17
#define POOL_SHA_LEN 65
/** Most names in the `missing` list of a report. */
#define POOL_MISSING_MAX 20

enum struct PoolMission
{
	char name[POOL_NAME_LEN];
	char label[POOL_LABEL_LEN]; // staff's name for it, empty: the menu's own
	char maker[POOL_MAKER_LEN]; // player who made it, empty: not known
	char sha[POOL_SHA_LEN];     // of the file titan.tf keeps, empty: it ships with the servers
	int weight;
}

/** An installed mission that is not on the list. */
enum struct PoolOff
{
	char name[PLATFORM_MAX_PATH];
	int map; // index in g_hMvmMaps
}

// Set by mission-pool-list.sp.
ArrayList g_hPoolMissions;          // PoolMission: the list in use; empty: every installed mission plays
StringMap g_hPoolIndex;             // lower-case name → index in it
char g_sPoolHash[POOL_HASH_LEN];    // of the list in use, empty: none
char g_sPoolStored[POOL_HASH_LEN];  // of the newest list on disk

// What Mission_GenerateMapData found with the list in use.
static StringMap g_hPoolSeen;   // lower-case names of the list that are installed
static StringMap g_hPoolOff;    // lower-case names installed but off
static ArrayList g_hPoolOffs;   // PoolOff, only while the missions are listed
static ArrayList g_hPoolMissing; // on, of an installed map, but no file: the first POOL_MISSING_MAX
static int g_iPoolMissing;       // all of those
static int g_iPoolAllMaps;       // maps with none on, which play all their installed missions

int g_iPoolMap;                  // counts map starts, so an answer for the last map is not used
static bool g_bPoolReported;

/** titan-api builds before TitanAPI_Post still load this plugin. */
void Pool_MarkOptional()
{
	MarkNativeAsOptional("TitanAPI_Post");
}

/** Before the first Mission_GenerateMapData: the list kept from last time. */
void Pool_Init()
{
	Pool_Read();
	if (g_sPoolHash[0] != '\0')
	{
		// The missions folder may be new: the first map start puts the fetched files in it again.
		PoolFiles_Changed();
	}
}

/** Before the map's mission is picked: the newest list and files come into use. */
void Pool_OnMapStart()
{
	g_iPoolMap++;
	g_bPoolReported = false;
	PoolFiles_OnMapStart();
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (StrContains(map, "mvm_", false) != 0)
	{
		return;
	}
	if (PoolFiles_HasNew() || !StrEqual(g_sPoolStored, g_sPoolHash))
	{
		Pool_Read();
		if (g_sPoolHash[0] != '\0')
		{
			PoolFiles_Install(g_hPoolMissions);
		}
		Mission_GenerateMapData();
		Catalog_Clear();
	}
	Pool_LogLoad(map);
	CreateTimer(POOL_AFTER_MAP_START, Timer_PoolAsk, _, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(POOL_INTERVAL, Timer_PoolAsk, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** One line per map, so a wrong list shows in the log. */
static void Pool_LogLoad(const char[] map)
{
	ArrayList popfiles = Mission_CurrentPopfiles();
	int offered = popfiles != null ? popfiles.Length : 0;
	if (g_hPoolMissions.Length == 0)
	{
		LogMessage("Mission pool: no list for this server, all %d installed missions are on, map %s plays %d", Pool_Playable(), map, offered);
		return;
	}
	LogMessage("Mission pool: %d missions on, %d installed here, %d not on this server, %d off, %d maps with none on play all of theirs, map %s plays %d",
		g_hPoolMissions.Length, g_hPoolSeen.Size, g_iPoolMissing, g_hPoolOff.Size, g_iPoolAllMaps, map, offered);
}

/** Missions of all installed maps that the server plays. */
static int Pool_Playable()
{
	int count;
	for (int i = 0; i < g_hMvmMaps.Length; i++)
	{
		count += Mission_ListOf(i).Length;
	}
	return count;
}

/** Names are looked up in lower case. */
void Pool_Key(const char[] name, char[] key, int maxlen)
{
	strcopy(key, maxlen, name);
	Mission_Lower(key);
}

/** The mission on the list in use, upper and lower case alike. */
bool Pool_Find(const char[] name, PoolMission mission)
{
	char key[PLATFORM_MAX_PATH];
	Pool_Key(name, key, sizeof(key));
	int index;
	if (!g_hPoolIndex.GetValue(key, index))
	{
		return false;
	}
	g_hPoolMissions.GetArray(index, mission);
	return true;
}

// ---- which installed missions are on ----------------------------------------------

/** Mission_GenerateMapData starts to list the installed missions. */
void Pool_BeginListing()
{
	delete g_hPoolSeen;
	delete g_hPoolOff;
	delete g_hPoolOffs;
	delete g_hPoolMissing;
	g_hPoolSeen = new StringMap();
	g_hPoolOff = new StringMap();
	g_hPoolOffs = new ArrayList(sizeof(PoolOff));
	g_hPoolMissing = new ArrayList(ByteCountToCells(POOL_NAME_LEN));
	g_iPoolMissing = 0;
	g_iPoolAllMaps = 0;
}

/** True when an installed mission is on; one that is off is kept for Pool_EndListing. `map`: index in g_hMvmMaps. */
bool Pool_Take(const char[] popfile, int map)
{
	if (g_hPoolMissions.Length == 0)
	{
		return true;
	}
	char key[PLATFORM_MAX_PATH];
	Pool_Key(popfile, key, sizeof(key));
	int index;
	if (g_hPoolIndex.GetValue(key, index))
	{
		g_hPoolSeen.SetValue(key, index);
		return true;
	}
	bool known;
	if (!g_hPoolOff.GetValue(key, known))
	{
		PoolOff off;
		strcopy(off.name, sizeof(off.name), popfile);
		off.map = map;
		g_hPoolOff.SetValue(key, true);
		g_hPoolOffs.PushArray(off);
	}
	return false;
}

/** All installed missions are listed: maps with none on get theirs back, and the missing files are counted. */
void Pool_EndListing()
{
	ArrayList none = new ArrayList(); // per map: no mission on
	for (int i = 0; i < g_hMvmMaps.Length; i++)
	{
		none.Push(Mission_ListOf(i).Length == 0);
	}
	PoolOff off;
	char key[PLATFORM_MAX_PATH];
	for (int i = 0; i < g_hPoolOffs.Length; i++)
	{
		g_hPoolOffs.GetArray(i, off);
		if (!none.Get(off.map))
		{
			continue;
		}
		ArrayList list = Mission_ListOf(off.map);
		if (list.Length == 0)
		{
			g_iPoolAllMaps++;
		}
		list.PushString(off.name);
		Pool_Key(off.name, key, sizeof(key));
		g_hPoolOff.Remove(key);
	}
	delete none;
	delete g_hPoolOffs;

	PoolMission mission;
	int seen;
	for (int i = 0; i < g_hPoolMissions.Length; i++)
	{
		g_hPoolMissions.GetArray(i, mission);
		Pool_Key(mission.name, key, sizeof(key));
		if (g_hPoolSeen.GetValue(key, seen) || Mission_Pulled(mission.name) || Mission_MapOf(mission.name) == -1)
		{
			continue;
		}
		if (g_iPoolMissing++ < POOL_MISSING_MAX)
		{
			g_hPoolMissing.PushString(mission.name);
		}
	}
}

/** True for an installed mission that staff switched off or that is out of play (#708). */
bool Pool_IsOff(const char[] popfile)
{
	char key[PLATFORM_MAX_PATH];
	Pool_Key(popfile, key, sizeof(key));
	bool off;
	return g_hPoolOff.GetValue(key, off) || Mission_Pulled(popfile);
}

/** A random index of a map's missions: one with weight 3 comes up three times as often as one with 1. */
int Pool_Pick(ArrayList popfiles)
{
	char popfile[PLATFORM_MAX_PATH];
	PoolMission mission;
	ArrayList weights = new ArrayList();
	int total;
	for (int i = 0; i < popfiles.Length; i++)
	{
		popfiles.GetString(i, popfile, sizeof(popfile));
		int weight = Pool_Find(popfile, mission) ? mission.weight : 1;
		weights.Push(weight);
		total += weight;
	}
	int left = GetRandomInt(1, total);
	int pick;
	while (pick < weights.Length - 1)
	{
		left -= weights.Get(pick);
		if (left <= 0)
		{
			break;
		}
		pick++;
	}
	delete weights;
	return pick;
}

/** Staff's name for a mission in place of the menu's own, and who made it (empty when not known). */
void Pool_Names(const char[] popfile, char[] label, int labelLen, char[] maker, int makerLen)
{
	PoolMission mission;
	maker[0] = '\0';
	if (Pool_Find(popfile, mission))
	{
		strcopy(maker, makerLen, mission.maker);
		if (mission.label[0] != '\0')
		{
			strcopy(label, labelLen, mission.label);
		}
	}
}

// ---- report -----------------------------------------------------------------------

/** Once per map: the list in use and what is wrong with it. */
void Pool_Report()
{
	ArrayList popfiles = Mission_CurrentPopfiles();
	if (g_bPoolReported || popfiles == null
		|| GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available)
	{
		return;
	}
	char map[PLATFORM_MAX_PATH], nav[PLATFORM_MAX_PATH], name[POOL_NAME_LEN];
	GetCurrentMap(map, sizeof(map));
	FormatEx(nav, sizeof(nav), "maps/%s.nav", map);
	JSONArray missing = new JSONArray();
	for (int i = 0; i < g_hPoolMissing.Length; i++)
	{
		g_hPoolMissing.GetString(i, name, sizeof(name));
		missing.PushString(name);
	}
	JSONObject body = new JSONObject();
	if (g_sPoolHash[0] != '\0')
	{
		body.SetString("hash", g_sPoolHash);
	}
	else
	{
		body.SetNull("hash");
	}
	body.SetInt("installedOff", g_hPoolOff.Size);
	body.SetString("map", map);
	body.Set("missing", missing);
	body.SetInt("missingCount", g_iPoolMissing);
	body.SetBool("nav", FileExists(nav, true));
	body.SetInt("offered", popfiles.Length);
	body.SetInt("playable", Pool_Playable());
	body.SetBool("rafmod", FindConVar("sig_banned_missions_file") != null);
	delete missing;
	g_bPoolReported = true;
	TitanAPI_Post("/mvm/missions/report", body, Pool_OnReported, g_iPoolMap);
	delete body;
}

public void Pool_OnReported(int httpStatus, JSON body, const char[] error, any data)
{
	if ((httpStatus == 0 || httpStatus == 429 || httpStatus >= 500) && data == g_iPoolMap)
	{
		g_bPoolReported = false; // offline or restarting: again after the next list answer
	}
	else if (httpStatus != 0 && httpStatus != 200)
	{
		LogMessage("Mission pool: titan.tf did not take the report (HTTP %d %s)", httpStatus, error);
	}
}
