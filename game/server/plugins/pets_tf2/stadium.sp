// pets_tf2: the pet stadium of this map (titantf/titan#3613). A while after the map started everybody reads who holds
// it and what its lead pet is called, once per map; the website says when it changes hands (sm_ga_chat). Taking one,
// fighting for it and feeding the pets there happen in the menu of `!pets stadium` (stadium-menu.sp) or on its page.
// - Not asked on a server without players: the first look with a human on it asks.
// - None in Slender Fortress, whose survivors need their chat, and none on a map without a stadium.
// The log line "[pets] stadium: <map>, held by <holder>" says that it works.

#define STADIUM_TICK  15.0 // seconds between two looks
#define STADIUM_FIRST 45.0 // seconds from the start of a map to the first
#define STADIUM_NAME  96

static float s_LookAt;  // engine time of the first look on this map
static bool s_Said;     // asked on this map
static int s_MapSerial; // an answer that comes on the next map is dropped

/** OnPluginStart. */
void Stadium_Init()
{
	s_LookAt = GetEngineTime() + STADIUM_FIRST;
	CreateTimer(STADIUM_TICK, Timer_Stadium, _, TIMER_REPEAT);
}

/** OnMapStart. */
void Stadium_MapStart()
{
	s_LookAt = GetEngineTime() + STADIUM_FIRST;
	s_Said = false;
	s_MapSerial++;
}

/** This map without its workshop path. */
void Stadium_Map(char[] map, int maxlength)
{
	char path[PLATFORM_MAX_PATH];
	GetCurrentMap(path, sizeof path);
	GetMapDisplayName(path, map, maxlength);
}

public Action Timer_Stadium(Handle timer)
{
	if (s_Said || !g_Api || GetEngineTime() < s_LookAt || TitanSlender_IsRunning())
		return Plugin_Continue;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || IsFakeClient(i))
			continue;
		s_Said = true;
		char map[64];
		Stadium_Map(map, sizeof map);
		StringMap query = new StringMap();
		query.SetString("map", map);
		TitanAPI_Get("/pets/stadium", query, Stadium_OnRead, s_MapSerial);
		delete query;
		break;
	}
	return Plugin_Continue;
}

public void Stadium_OnRead(int httpStatus, JSON body, const char[] error, any serial)
{
	// No answer, or a website that does not know stadiums yet: nothing to say on this map.
	if (serial != s_MapSerial || httpStatus != 200 || body == null)
		return;
	JSONObject stadium = view_as<JSONObject>(body);
	if (!stadium.GetBool("stadium"))
		return;
	char name[STADIUM_NAME], holder[STADIUM_NAME], lead[STADIUM_NAME];
	stadium.GetString("name", name, sizeof name);
	stadium.GetString("holder", holder, sizeof holder);
	stadium.GetString("lead", lead, sizeof lead);
	TitanAPI_SanitizeRemoteText(name, sizeof name);
	TitanAPI_SanitizeRemoteText(holder, sizeof holder);
	TitanAPI_SanitizeRemoteText(lead, sizeof lead);
	if (holder[0] == '\0')
		PrintToChatAll(TITAN_TAG ... "Nobody holds the pet stadium of %s. Type !pets stadium to put a pet in.", name);
	else
		PrintToChatAll(TITAN_TAG ... "%s holds the pet stadium of %s with %s. Type !pets stadium to fight for it.", holder, name, lead);
	LogMessage("[pets] stadium: %s, held by %s", name, holder[0] == '\0' ? "nobody" : holder);
}

/** The page of this map's stadium, signed in. */
void ShowStadiumPage(int client)
{
	char map[64], path[96];
	Stadium_Map(map, sizeof map);
	FormatEx(path, sizeof path, "/pets/stadiums/%s", map);
	ShowPetPage(client, "Pet stadium", path);
}
