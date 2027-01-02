// titan-mvm: reads the website's answers for the records menu (#1913) into what a player looks at
// (RecordsState in records.sp). The shapes are MvmRecords*Schema and MissionStarTimes in
// packages/game-contract and packages/contracts.

/** The missions of an answer. The best hits of a search come first. */
ArrayList Records_ReadList(JSONObject root, const char[] typed)
{
	int fits[RECORDS_LIST];
	RecordsEntry entry;
	ArrayList read = new ArrayList(sizeof(RecordsEntry));
	JSONArray items = view_as<JSONArray>(root.Get("items"));
	for (int i = 0; i < items.Length && i < RECORDS_LIST; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		item.GetString("id", entry.id, sizeof(entry.id));
		item.GetString("map", entry.map, sizeof(entry.map));
		item.GetString("name", entry.name, sizeof(entry.name));
		entry.stars = item.GetInt("stars");
		delete item;
		fits[i] = typed[0] == '\0' ? TitanFit_None : Records_SearchFit(entry.name, entry.id, entry.map, typed);
		read.PushArray(entry);
	}
	delete items;
	if (typed[0] == '\0')
	{
		return read;
	}
	ArrayList list = new ArrayList(sizeof(RecordsEntry));
	for (int fit = TitanFit_Word; fit >= TitanFit_None; fit--)
	{
		for (int i = 0; i < read.Length; i++)
		{
			if (fits[i] == fit)
			{
				read.GetArray(i, entry);
				list.PushArray(entry);
			}
		}
	}
	delete read;
	return list;
}

/** The star times of the picked team size; without a pick the wished one, else the most played. */
void Records_ReadTimes(int client, JSONObject root)
{
	Records_ReadGroups(client, root);
	int most = -1;
	int pick = 0;
	JSONArray teams = view_as<JSONArray>(root.Get("teams"));
	for (int i = 0; i < teams.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(teams.Get(i));
		int size = row.GetInt("teamSize");
		int clears = size == g_Records[client].wish ? 0x7FFFFFFF : row.GetInt("clears");
		delete row;
		Records_AddTeam(client, size);
		if (clears > most)
		{
			most = clears;
			pick = size;
		}
	}
	g_Records[client].sizes = teams.Length > 0;
	if (g_Records[client].team < 0)
	{
		g_Records[client].team = pick;
	}
	for (int i = 0; i < teams.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(teams.Get(i));
		if (row.GetInt("teamSize") == g_Records[client].team)
		{
			Records_ReadLimits(client, row);
		}
		delete row;
	}
	delete teams;
}

/** The mission's own times are the first row, those of a wave the row of its number. */
static void Records_ReadLimits(int client, JSONObject row)
{
	int four[RATING_TIMES];
	JSONArray list = view_as<JSONArray>(row.Get("times"));
	g_Records[client].hasTimes = Records_ReadFour(list, four);
	g_Records[client].estimated = row.HasKey("estimated") && row.GetBool("estimated");
	g_Records[client].limits.PushArray(four);
	delete list;
	list = view_as<JSONArray>(row.Get("waves"));
	for (int i = 0; i < list.Length; i++)
	{
		JSONArray wave = view_as<JSONArray>(list.Get(i));
		Records_ReadFour(wave, four);
		g_Records[client].limits.PushArray(four);
		delete wave;
	}
	delete list;
}

/** The slowest seconds for 5, 4, 3 and 2 stars; zeros when they are not all there. */
static bool Records_ReadFour(JSONArray list, int four[RATING_TIMES])
{
	bool all = list.Length == RATING_TIMES;
	for (int i = 0; i < RATING_TIMES; i++)
	{
		four[i] = all ? list.GetInt(i) : 0;
	}
	return all && four[0] > 0;
}

/** The difficulty of an answer and the ones that have something. */
static void Records_ReadGroups(int client, JSONObject root)
{
	int group = Records_Group(root.GetBool("x1000"), root.GetBool("extended"));
	g_Records[client].group = group;
	g_Records[client].groups |= 1 << group;
	JSONArray groups = view_as<JSONArray>(root.Get("groups"));
	for (int i = 0; i < groups.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(groups.Get(i));
		g_Records[client].groups |= 1 << Records_Group(row.GetBool("x1000"), row.GetBool("extended"));
		delete row;
	}
	delete groups;
}

static void Records_AddTeam(int client, int size)
{
	if (g_Records[client].teams.FindValue(size) == -1)
	{
		g_Records[client].teams.Push(size);
	}
}

/** The best runs, the best time of each wave and the player's own best. */
void Records_ReadBoard(int client, JSONObject root)
{
	Records_ReadGroups(client, root);
	g_Records[client].board = true;
	JSONObject one = view_as<JSONObject>(root.Get("mission"));
	char map[RECORDS_ID];
	one.GetString("map", map, sizeof(map));
	if (map[0] != '\0') // else nobody finished it: the name of the server's own list stays
	{
		one.GetString("name", g_Records[client].name, RECORDS_NAME);
	}
	delete one;
	JSONArray list = view_as<JSONArray>(root.Get("teams"));
	for (int i = 0; i < list.Length; i++)
	{
		Records_AddTeam(client, list.GetInt(i));
	}
	delete list;
	if (!root.IsNull("own"))
	{
		one = view_as<JSONObject>(root.Get("own"));
		RecordsRow own;
		Records_ReadRow(one, own);
		strcopy(g_Records[client].ownId, RECORDS_RUN_ID, own.id);
		g_Records[client].ownTime = own.time;
		g_Records[client].ownStars = own.stars;
		delete one;
	}
	Records_ReadRows(root, "runs", g_Records[client].runs);
	Records_ReadRows(root, "waves", g_Records[client].waves);
}

/** The rows of one list of an answer. */
void Records_ReadRows(JSONObject root, const char[] key, ArrayList rows)
{
	RecordsRow row;
	JSONArray list = view_as<JSONArray>(root.Get(key));
	for (int i = 0; i < list.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(list.Get(i));
		Records_ReadRow(item, row);
		rows.PushArray(row);
		delete item;
	}
	delete list;
}

void Records_ReadRow(JSONObject item, RecordsRow row)
{
	row.id[0] = '\0';
	row.who[0] = '\0';
	if (item.HasKey("id"))
	{
		item.GetString("id", row.id, sizeof(row.id));
	}
	if (item.HasKey("who"))
	{
		item.GetString("who", row.who, sizeof(row.who));
	}
	row.wave = item.HasKey("wave") ? item.GetInt("wave") : 0;
	row.team = item.HasKey("team") ? item.GetInt("team") : 0;
	row.time = Records_Time(item.GetInt("ms"), item.GetInt("seconds"));
	row.stars = item.GetInt("stars");
}
