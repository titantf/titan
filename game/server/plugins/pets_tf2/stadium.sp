// pets_tf2: the pet stadium of this map (titantf/titan#3613). A while after the map started everybody reads who holds
// it and what its lead pet is called, once per map; the website says when it changes hands (sm_ga_chat). Taking one,
// fighting for it and feeding the pets there happen in the menu of `!pets stadium` (stadium-menu.sp) or on its page.
// It is read again every STADIUM_ASK seconds and after what a player did here, for the pet in the spawn rooms
// (stadium-pet.sp).
// - Not asked on a server without players: the first look with a human on it asks.
// - None in Slender Fortress, whose survivors need their chat, and none on a map without a stadium.
// The log line "[pets] stadium: <map>, held by <holder>" says that it works.

#define STADIUM_TICK  15.0 // seconds between two looks
#define STADIUM_FIRST 45.0 // seconds from the start of a map to the first
#define STADIUM_ASK   300.0 // and from one answer to the next question
#define STADIUM_NAME  96

static float s_LookAt;  // engine time of the next question
static bool s_Said;     // everybody read who holds it on this map
static bool s_Here;     // the website answered: this map has a stadium
static ConVar s_Today;   // the map with the stadium of the day, for the map vote (umc-core)
static char s_TodayName[STADIUM_NAME]; // as players read it, "" = none
static int s_MapSerial; // an answer that comes on the next map is dropped

/** OnPluginStart. */
void Stadium_Init()
{
	s_Today = CreateConVar("titan_stadium_today", "", "The map with the pet stadium of the day. Set by the plugin.", FCVAR_DONTRECORD);
	s_LookAt = GetEngineTime() + STADIUM_FIRST;
	CreateTimer(STADIUM_TICK, Timer_Stadium, _, TIMER_REPEAT);
	StadiumBattle_Init();
	StadiumRemind_Init();
}

/** OnMapStart. */
void Stadium_MapStart()
{
	s_LookAt = GetEngineTime() + STADIUM_FIRST;
	s_Said = false;
	s_Here = false;
	s_MapSerial++;
	StadiumPet_MapStart();
	StadiumBattle_MapStart();
	StadiumRemind_MapStart();
}

/** The stadium of this map changed: read it at the next look. */
void Stadium_Again()
{
	if (s_Said)
		s_LookAt = 0.0;
}

/** This map has a pet stadium, and the website is there. */
bool Stadium_IsHere()
{
	return s_Here && g_FoodLive;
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
	if (!g_Api || GetEngineTime() < s_LookAt || TitanSlender_IsRunning())
		return Plugin_Continue;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || IsFakeClient(i))
			continue;
		s_LookAt = GetEngineTime() + STADIUM_ASK;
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
	bool today = Stadium_ReadToday(stadium);
	if (!stadium.GetBool("stadium"))
		return;
	char name[STADIUM_NAME], holder[STADIUM_NAME], lead[STADIUM_NAME];
	stadium.GetString("name", name, sizeof name);
	stadium.GetString("holder", holder, sizeof holder);
	stadium.GetString("lead", lead, sizeof lead);
	TitanAPI_SanitizeRemoteText(name, sizeof name);
	TitanAPI_SanitizeRemoteText(holder, sizeof holder);
	TitanAPI_SanitizeRemoteText(lead, sizeof lead);
	s_Here = true;
	StadiumPet_Set(stadium, holder, lead);
	if (s_Said)
		return;
	s_Said = true;
	if (holder[0] == '\0')
		PrintToChatAll(TITAN_PLAIN ... "Nobody holds the pet stadium of %s. Type !pets stadium to put a pet in.", name);
	else
		PrintToChatAll(TITAN_PLAIN ... "%s holds the pet stadium of %s with %s. Type !pets stadium to fight for it.", holder, name, lead);
	if (today)
		PrintToChatAll(TITAN_PLAIN ... "It is the pet stadium of the day: pets in it earn double credits.");
	LogMessage("[pets] stadium: %s, held by %s%s", name, holder[0] == '\0' ? "nobody" : holder, today ? ", the stadium of the day" : "");
}

/** Where the stadium of the day is; true: on this map. */
static bool Stadium_ReadToday(JSONObject stadium)
{
	char map[64], old[64];
	StadiumMenu_Text(stadium, "todayMap", map, sizeof map);
	StadiumMenu_Text(stadium, "todayName", s_TodayName, sizeof s_TodayName);
	s_Today.GetString(old, sizeof old);
	if (!StrEqual(map, old))
		s_Today.SetString(map);
	return stadium.HasKey("today") && stadium.GetBool("today");
}

/** Forward of the stock map vote, whose rows can't be marked; umc-core marks its own with titan_stadium_today. */
public void OnMapVoteStarted()
{
	if (s_TodayName[0] != '\0')
		PrintToChatAll(TITAN_PLAIN ... "Pet stadium of the day: %s. Pets in it earn double credits.", s_TodayName);
}

/** The page of this map's stadium, signed in. */
void ShowStadiumPage(int client)
{
	char map[64], path[96];
	Stadium_Map(map, sizeof map);
	FormatEx(path, sizeof path, "/pets/stadiums/%s", map);
	ShowPetPage(client, "Pet stadium", path);
}
