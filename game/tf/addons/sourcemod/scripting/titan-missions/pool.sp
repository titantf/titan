// Mission pool (legacy `SELECT … FROM mission M, law_module L WHERE …` with
// Mission_GetSQLGamemodeTypes): GET /missions/pool?categories=&gamemode=&map=&objective=,
// filtered server-side by gamemode category, server type, map and what the map
// is played for (law/map.inc; Run_Draw checks it again), cached by
// titan-api in SQLite for degraded mode. Refetched on map start and when the
// bootstrap `law.missionsRev` changes.

#define MISSION_POOL_CACHE 3600

/** Legacy category per gamemode (MvM → Co-Op, Orange / Hightower → PvP, VSH / FF2 → Boss, Zombie). */
static void Pool_Category(char[] out, int maxlen)
{
	out[0] = '\0';
	if (QL_IsMvM())
	{
		strcopy(out, maxlen, "Co-Op");
	}
	else if (QL_MapContains("cp_orange_") || QL_MapContains("plr_hightower") || QL_MapContains("plr_highertower") || QL_MapContains("plr_2xhighertower"))
	{
		strcopy(out, maxlen, "PvP");
	}
	else if (QL_IsBossMode())
	{
		strcopy(out, maxlen, "Boss");
	}
	else if (QL_IsZombie())
	{
		strcopy(out, maxlen, "Zombie");
	}
}

/** Keep only characters the API accepts (`[A-Za-z0-9 _.-]`, spaces optional). */
static void Pool_Clean(char[] text, bool allowSpace)
{
	int out = 0;
	for (int i = 0; text[i] != '\0'; i++)
	{
		int c = text[i];
		if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '.' || c == '-'
			|| (allowSpace && c == ' '))
		{
			text[out++] = text[i];
		}
	}
	text[out] = '\0';
	TrimString(text);
}

/** Hostname without the brand and region (legacy g_sHostname_NoRegion). */
static void Pool_ServerType(char[] out, int maxlen)
{
	out[0] = '\0';
	ConVar hostname = FindConVar("hostname");
	if (hostname == null)
	{
		return;
	}
	char name[256];
	hostname.GetString(name, sizeof(name));
	ReplaceString(name, sizeof(name), "titan.tf ", "", false);
	ReplaceString(name, sizeof(name), "✦", "");
	ReplaceString(name, sizeof(name), "►", "");
	ReplaceString(name, sizeof(name), "◄", "");
	TrimString(name);
	char parts[2][128];
	if (ExplodeString(name, " - ", parts, sizeof(parts), sizeof(parts[])) >= 2)
	{
		strcopy(out, maxlen, parts[1]);
	}
	Pool_Clean(out, true);
	if (strlen(out) > 63)
	{
		out[63] = '\0';
	}
}

void Pool_Fetch(bool fresh = false)
{
	char category[16];
	char serverType[64];
	char map[PLATFORM_MAX_PATH];
	char display[128];
	Pool_Category(category, sizeof(category));
	Pool_ServerType(serverType, sizeof(serverType));
	GetCurrentMap(map, sizeof(map));
	if (!GetMapDisplayName(map, display, sizeof(display)))
	{
		strcopy(display, sizeof(display), map);
	}
	Pool_Clean(display, false);
	char objective[LAW_OBJECTIVE_LEN];
	Law_MapObjective(objective, sizeof(objective));
	LogMessage("Goal contract pool for %s: %s, played for %s.", display, g_sLawMapMode[view_as<int>(Law_MapMode())],
		objective[0] == '\0' ? "(not known yet)" : objective);

	StringMap query = new StringMap();
	query.SetString("categories", category);
	query.SetString("gamemode", serverType);
	query.SetString("map", display);
	query.SetString("objective", objective);
	TitanAPI_Get("/missions/pool", query, Pool_OnResponse, 0, fresh ? 0 : MISSION_POOL_CACHE);
	delete query;
}

void Pool_OnBootstrap()
{
	char rev[32];
	if (TitanAPI_GetServerString("law.missionsRev", rev, sizeof(rev)) && !StrEqual(rev, g_sPoolRev))
	{
		Pool_Fetch(g_sPoolRev[0] != '\0');
	}
}

public void Pool_OnResponse(int status, JSON body, const char[] error, any data)
{
	if (status != 200 || body == null)
	{
		LogError("Goal contract pool unavailable (HTTP %d): %s", status, error);
		return;
	}
	JSONObject response = view_as<JSONObject>(body);
	JSONArray items = view_as<JSONArray>(response.Get("items"));
	if (items == null)
	{
		return;
	}
	g_hPool.Clear();
	MissionDef def;
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		if (item == null)
		{
			continue;
		}
		item.GetString("key", def.key, sizeof(def.key));
		item.GetString("name", def.name, sizeof(def.name));
		TitanAPI_SanitizeRemoteText(def.name, sizeof(def.name));
		item.GetString("code", def.code, sizeof(def.code));
		def.points = item.GetInt("points");
		def.score = item.GetInt("score");
		def.filter[0] = '\0';
		if (item.HasKey("filter") && !item.IsNull("filter"))
		{
			JSONObject filter = view_as<JSONObject>(item.Get("filter"));
			if (filter != null)
			{
				filter.ToString(def.filter, sizeof(def.filter));
				delete filter;
			}
		}
		if (def.key[0] != '\0' && def.code[0] != '\0' && def.points > 0)
		{
			g_hPool.PushArray(def);
		}
		delete item;
	}
	delete items;
	response.GetString("rev", g_sPoolRev, sizeof(g_sPoolRev));
}
