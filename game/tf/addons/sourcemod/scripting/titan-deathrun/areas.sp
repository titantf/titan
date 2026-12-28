// titan-deathrun: the start and the finish of this map (#4164). The website has them for every server
// (GET /deathrun/map), with the records of the map; staff change them with !drarea (area-menu.sp). A map
// without both shows the clock and saves no time.
//
// Log line, when the areas of a map arrive or change:
//   areas: start <box> and finish <box> of <map>

int g_iDrStart[6];
int g_iDrFinish[6];
bool g_bDrAreas;                      // both are known
int g_iDrRecord[2];                   // the best time, [1] of the free runs; 0 for none
char g_sDrHolder[2][64];
static int s_iAreasAsk;               // number of the last question: an older answer is not used

bool Areas_Read(JSONObject from, const char[] key, int box[6])
{
	int none[6];
	box = none;
	if (!from.HasKey(key) || from.IsNull(key))
	{
		return false;
	}
	JSONArray list = view_as<JSONArray>(from.Get(key));
	if (list.Length == 6)
	{
		for (int i = 0; i < 6; i++)
		{
			box[i] = list.GetInt(i);
		}
	}
	delete list;
	return Dr_BoxKnown(box);
}

/** Another map, or another game mode. */
void Areas_Clear()
{
	int none[6];
	g_iDrStart = none;
	g_iDrFinish = none;
	g_bDrAreas = false;
	s_iAreasAsk++;
	Areas_ClearRecords();
}

/** Another weapon group: its records are not those of the last one. */
void Areas_ClearRecords()
{
	for (int free = 0; free < 2; free++)
	{
		g_iDrRecord[free] = 0;
		g_sDrHolder[free][0] = '\0';
	}
}

/** Asks for the areas and records of this map; an answer younger than `fresh` seconds is used again, 0 for a new one. */
void Areas_Load(int fresh = 30)
{
	if (!g_bApi || !g_bDrMode)
	{
		return;
	}
	char group[8];
	Dr_GroupId(g_iDrGroup, group, sizeof(group));
	StringMap query = new StringMap();
	query.SetString("map", g_sDrMap);
	query.SetString("group", group);
	TitanAPI_Get("/deathrun/map", query, Areas_OnMap, ++s_iAreasAsk, 86400, 0, fresh);
	delete query;
}

public void Areas_OnMap(int httpStatus, JSON body, const char[] error, any ask)
{
	if (ask != s_iAreasAsk || !g_bDrMode)
	{
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		LogMessage("areas: the website did not answer for %s (%d)", g_sDrMap, httpStatus);
		return;
	}
	JSONObject map = view_as<JSONObject>(body);
	Areas_Use(map);
	JSONObject records = view_as<JSONObject>(map.Get("records"));
	Areas_ReadRecord(records, "normal", 0);
	Areas_ReadRecord(records, "free", 1);
	delete records;
}

static void Areas_ReadRecord(JSONObject records, const char[] key, int free)
{
	g_iDrRecord[free] = 0;
	g_sDrHolder[free][0] = '\0';
	if (records.IsNull(key))
	{
		return;
	}
	JSONObject record = view_as<JSONObject>(records.Get(key));
	g_iDrRecord[free] = record.GetInt("ms");
	record.GetString("name", g_sDrHolder[free], sizeof(g_sDrHolder[]));
	TitanAPI_SanitizeRemoteText(g_sDrHolder[free], sizeof(g_sDrHolder[]));
	Timer_Holder(g_sDrHolder[free]);
	delete record;
}

/** The `start` and `finish` of an answer. */
void Areas_Use(JSONObject from)
{
	int start[6], finish[6];
	bool known = Areas_Read(from, "start", start);
	known = Areas_Read(from, "finish", finish) && known;
	bool same = known == g_bDrAreas;
	for (int i = 0; i < 6 && same; i++)
	{
		same = start[i] == g_iDrStart[i] && finish[i] == g_iDrFinish[i];
	}
	if (same)
	{
		return;
	}
	g_iDrStart = start;
	g_iDrFinish = finish;
	g_bDrAreas = known;
	char first[64], last[64];
	Areas_Text(start, first, sizeof(first));
	Areas_Text(finish, last, sizeof(last));
	LogMessage("areas: start %s and finish %s of %s", first, last, g_sDrMap);
	Runs_OnAreas();
}

void Areas_Text(const int box[6], char[] out, int maxlen)
{
	if (!Dr_BoxKnown(box))
	{
		strcopy(out, maxlen, "none");
		return;
	}
	FormatEx(out, maxlen, "%d %d %d to %d %d %d", box[0], box[1], box[2], box[3], box[4], box[5]);
}
