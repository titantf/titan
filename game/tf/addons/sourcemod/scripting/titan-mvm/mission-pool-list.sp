// titan-mvm: the list of missions that are on (`GET /mvm/missions`, #1488), as
// it comes from titan.tf and as it is kept in POOL_LIST. What it means for the
// installed missions is in mission-pool.sp.

/** The last list, below addons/sourcemod/: its hash, then name, weight, label, maker and sha256 with tabs between. */
#define POOL_LIST "data/titan_missions.txt"
#define POOL_WEIGHT_MAX 10

public Action Timer_PoolAsk(Handle timer)
{
	if (g_bApi)
	{
		StringMap query = new StringMap();
		if (g_sPoolStored[0] != '\0')
		{
			query.SetString("have", g_sPoolStored);
		}
		TitanAPI_Get("/mvm/missions", query, Pool_OnList, g_iPoolMap);
		delete query;
	}
	return Plugin_Continue;
}

public void Pool_OnList(int httpStatus, JSON body, const char[] error, any data)
{
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || data != g_iPoolMap || !root.HasKey("hash") || !root.HasKey("missions"))
	{
		return;
	}
	char hash[POOL_HASH_LEN];
	root.GetString("hash", hash, sizeof(hash));
	// `missions` is null when the list on disk is the newest one.
	if (!root.IsNull("missions") && Pool_IsHex(hash, POOL_HASH_LEN - 1))
	{
		JSONArray missions = view_as<JSONArray>(root.Get("missions"));
		Pool_Write(hash, missions);
		delete missions;
	}
	PoolFiles_Fetch();
	Pool_Report();
}

/** Stores a list for the next map start, next to the old one and then in its place. */
static void Pool_Write(const char[] hash, JSONArray missions)
{
	char path[PLATFORM_MAX_PATH], next[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), POOL_LIST);
	FormatEx(next, sizeof(next), "%s.new", path);
	File file = OpenFile(next, "w");
	bool done = file != null && file.WriteLine("%s", hash);
	int refused;
	PoolMission mission;
	PoolFiles_Forget();
	for (int i = 0; i < missions.Length && done; i++)
	{
		JSONObject entry = view_as<JSONObject>(missions.Get(i));
		bool usable = Pool_ReadEntry(entry, mission);
		delete entry;
		if (!usable)
		{
			refused++;
			continue;
		}
		done = file.WriteLine("%s\t%d\t%s\t%s\t%s", mission.name, mission.weight, mission.label, mission.maker, mission.sha);
		PoolFiles_Want(mission);
	}
	delete file;
	if (!done || !RenameFile(path, next))
	{
		LogError("titan-mvm: cannot write %s; the mission list stays as it was", path);
		return;
	}
	strcopy(g_sPoolStored, sizeof(g_sPoolStored), hash);
	LogMessage("Mission pool: a new list of %d missions is used from the next map on", missions.Length - refused);
	if (refused > 0)
	{
		LogError("titan-mvm: %d missions of the new list have a name this server cannot use", refused);
	}
}

/** One mission of the answer; false when its name cannot be a file name here. */
static bool Pool_ReadEntry(JSONObject entry, PoolMission mission)
{
	mission.name[0] = '\0';
	mission.label[0] = '\0';
	mission.maker[0] = '\0';
	mission.sha[0] = '\0';
	entry.GetString("name", mission.name, sizeof(mission.name));
	mission.weight = Pool_ClampWeight(entry.GetInt("weight"));
	if (!entry.IsNull("label"))
	{
		entry.GetString("label", mission.label, sizeof(mission.label));
		TitanAPI_SanitizeRemoteText(mission.label, sizeof(mission.label));
	}
	if (!entry.IsNull("maker"))
	{
		entry.GetString("maker", mission.maker, sizeof(mission.maker));
		TitanAPI_SanitizeRemoteText(mission.maker, sizeof(mission.maker));
	}
	if (!entry.IsNull("sha256"))
	{
		entry.GetString("sha256", mission.sha, sizeof(mission.sha));
		if (!Pool_IsHex(mission.sha, POOL_SHA_LEN - 1) || StrContains(mission.name, "mvm_", false) != 0)
		{
			return false;
		}
	}
	return Pool_ValidName(mission.name, mission.sha[0] != '\0');
}

static int Pool_ClampWeight(int weight)
{
	return weight < 1 ? 1 : (weight > POOL_WEIGHT_MAX ? POOL_WEIGHT_MAX : weight);
}

/** Fetched files get their name from the list, so theirs has only plain letters. */
static bool Pool_ValidName(const char[] name, bool fetched)
{
	if (name[0] == '\0' || name[0] == '.' || name[0] == '-' || StrContains(name, "..") != -1)
	{
		return false;
	}
	for (int i = 0; name[i] != '\0'; i++)
	{
		int c = name[i];
		if (IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '-' || c == '.')
		{
			continue;
		}
		if (fetched || c < ' ' || c == '/' || c == '\\' || c == '"')
		{
			return false;
		}
	}
	return true;
}

static bool Pool_IsHex(const char[] text, int len)
{
	for (int i = 0; i < len; i++)
	{
		if (!IsCharNumeric(text[i]) && (text[i] < 'a' || text[i] > 'f'))
		{
			return false;
		}
	}
	return text[len] == '\0';
}

/** The list on disk comes into use; none when there is no file or it is not one of ours. */
void Pool_Read()
{
	delete g_hPoolMissions;
	delete g_hPoolIndex;
	g_hPoolMissions = new ArrayList(sizeof(PoolMission));
	g_hPoolIndex = new StringMap();
	g_sPoolHash[0] = '\0';
	PoolFiles_Forget();
	char path[PLATFORM_MAX_PATH], line[512];
	BuildPath(Path_SM, path, sizeof(path), POOL_LIST);
	File file = OpenFile(path, "r");
	if (file != null)
	{
		if (file.ReadLine(line, sizeof(line)))
		{
			TrimString(line);
			if (Pool_IsHex(line, POOL_HASH_LEN - 1))
			{
				strcopy(g_sPoolHash, sizeof(g_sPoolHash), line);
			}
		}
		while (g_sPoolHash[0] != '\0' && file.ReadLine(line, sizeof(line)))
		{
			Pool_ReadLine(line);
		}
		delete file;
	}
	strcopy(g_sPoolStored, sizeof(g_sPoolStored), g_sPoolHash);
}

/** A line of POOL_LIST: name, weight, label, maker, sha256. */
static void Pool_ReadLine(char[] line)
{
	char parts[5][POOL_LABEL_LEN];
	TrimString(line);
	if (ExplodeString(line, "\t", parts, sizeof(parts), sizeof(parts[])) < 2)
	{
		return;
	}
	PoolMission mission;
	strcopy(mission.name, sizeof(mission.name), parts[0]);
	mission.weight = Pool_ClampWeight(StringToInt(parts[1]));
	strcopy(mission.label, sizeof(mission.label), parts[2]);
	strcopy(mission.maker, sizeof(mission.maker), parts[3]);
	strcopy(mission.sha, sizeof(mission.sha), parts[4]);
	if (!Pool_ValidName(mission.name, mission.sha[0] != '\0'))
	{
		return;
	}
	char key[PLATFORM_MAX_PATH];
	Pool_Key(mission.name, key, sizeof(key));
	g_hPoolIndex.SetValue(key, g_hPoolMissions.Length);
	g_hPoolMissions.PushArray(mission);
	PoolFiles_Want(mission);
}
