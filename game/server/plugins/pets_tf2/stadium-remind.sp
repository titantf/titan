// pets_tf2: a reminder of this map's pet stadium (titantf/titan#6994): after the first round and at the end of the map, one
// line for a player who could take it: it is free or somebody else's, and a grown, fed pet of theirs is at home.
// - Twice a map at most, and once when the two come close to each other. Off with the setting petMessages.
// - The website is asked for one player after another, not for all of them in one frame.
// The log line "[pets] stadium: reminded 3 of 12 players" says that it works.

#define REMIND_STEP  0.3   // seconds between two players
#define REMIND_APART 240.0 // least seconds between the two reminders of a map
#define REMIND_WAIT  10.0  // seconds for the last answers, before the log line

static ArrayList s_RemindQueue; // userids
static Handle s_RemindTimer;
static float s_RemindedAt;      // engine time of this map's last one, 0 = none yet
static bool s_RemindRound;      // the one after the first round is done
static bool s_RemindEnd;        // the one at the end of the map is done
static int s_RemindAsked;
static int s_RemindTold;
static int s_RemindMap;         // an answer that comes on the next map is dropped

/** OnPluginStart. */
void StadiumRemind_Init()
{
	s_RemindQueue = new ArrayList();
	HookEventEx("teamplay_round_win", Event_StadiumRound, EventHookMode_PostNoCopy);
	HookEventEx("arena_win_panel", Event_StadiumRound, EventHookMode_PostNoCopy);
	HookEventEx("mvm_wave_complete", Event_StadiumRound, EventHookMode_PostNoCopy);
	HookEventEx("teamplay_game_over", Event_StadiumEnd, EventHookMode_PostNoCopy);
	HookEventEx("tf_game_over", Event_StadiumEnd, EventHookMode_PostNoCopy);
	HookEventEx("mvm_mission_complete", Event_StadiumEnd, EventHookMode_PostNoCopy);
}

/** OnMapStart: the timer went with the last map. */
void StadiumRemind_MapStart()
{
	s_RemindQueue.Clear();
	s_RemindTimer = null;
	s_RemindedAt = 0.0;
	s_RemindRound = false;
	s_RemindEnd = false;
	s_RemindMap++;
}

public void Event_StadiumRound(Event event, const char[] name, bool dontBroadcast)
{
	if (s_RemindRound || s_RemindEnd || !Stadium_IsHere())
		return;
	s_RemindRound = true;
	StadiumRemind_Start();
}

public void Event_StadiumEnd(Event event, const char[] name, bool dontBroadcast)
{
	if (s_RemindEnd || !Stadium_IsHere())
		return;
	s_RemindEnd = true;
	if (s_RemindedAt == 0.0 || GetEngineTime() - s_RemindedAt >= REMIND_APART)
		StadiumRemind_Start();
}

static void StadiumRemind_Start()
{
	s_RemindedAt = GetEngineTime();
	s_RemindQueue.Clear();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && !StadiumBattle_IsQuiet(i))
			s_RemindQueue.Push(GetClientUserId(i));
	}
	s_RemindAsked = 0;
	s_RemindTold = 0;
	if (s_RemindQueue.Length > 0 && s_RemindTimer == null)
		s_RemindTimer = CreateTimer(REMIND_STEP, Timer_StadiumRemind, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_StadiumRemind(Handle timer)
{
	if (s_RemindQueue.Length == 0)
	{
		s_RemindTimer = null;
		CreateTimer(REMIND_WAIT, Timer_StadiumReminded, _, TIMER_FLAG_NO_MAPCHANGE);
		return Plugin_Stop;
	}
	int client = GetClientOfUserId(s_RemindQueue.Get(0));
	s_RemindQueue.Erase(0);
	char steamId[32], path[64], map[64];
	if (client == 0 || !IsClientInGame(client) || !g_Api || !TitanAPI_GetSteamId64(client, steamId, sizeof steamId))
		return Plugin_Continue;
	Stadium_Map(map, sizeof map);
	FormatEx(path, sizeof path, "/players/%s/stadium", steamId);
	StringMap query = new StringMap();
	query.SetString("map", map);
	s_RemindAsked++;
	DataPack data = new DataPack();
	data.WriteCell(GetClientUserId(client));
	data.WriteCell(s_RemindMap);
	TitanAPI_Get(path, query, StadiumRemind_OnRead, data);
	delete query;
	return Plugin_Continue;
}

public Action Timer_StadiumReminded(Handle timer)
{
	LogMessage("[pets] stadium: reminded %d of %d players", s_RemindTold, s_RemindAsked);
	return Plugin_Stop;
}

public void StadiumRemind_OnRead(int httpStatus, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int map = pack.ReadCell();
	delete pack;
	JSONObject root = view_as<JSONObject>(body);
	if (client == 0 || !IsClientInGame(client) || map != s_RemindMap || httpStatus != 200 || root == null || !root.HasKey("pets"))
		return;
	int now = GetTime();
	if (!root.GetBool("stadium") || root.GetBool("own") || root.GetInt("barredUntil") > now || root.GetInt("protectedUntil") > now)
		return;
	char pet[NAME_LEN], holder[STADIUM_NAME];
	if (!StadiumRemind_Pet(root, pet, sizeof pet))
		return;
	StadiumMenu_Text(root, "holder", holder, sizeof holder);
	if (holder[0] == '\0')
		PrintToChat(client, TITAN_PLAIN ... "Nobody holds the pet stadium of this map, and %s is ready to go in: !pets stadium", pet);
	else
		PrintToChat(client, TITAN_PLAIN ... "%s holds the pet stadium of this map. %s is ready to fight for it: !pets stadium", holder, pet);
	s_RemindTold++;
}

/** The strongest pet at home that is ready. */
static bool StadiumRemind_Pet(JSONObject root, char[] name, int maxlength)
{
	char state[8];
	bool found = false;
	JSONArray pets = view_as<JSONArray>(root.Get("pets"));
	if (pets.Length > 0) // those that are ready come first
	{
		JSONObject pet = view_as<JSONObject>(pets.Get(0));
		StadiumMenu_Text(pet, "state", state, sizeof state);
		found = StrEqual(state, "ready");
		StadiumMenu_Text(pet, "name", name, maxlength);
		int species = pet.GetInt("species");
		if (name[0] == '\0')
			strcopy(name, maxlength, species > 0 && species <= g_PetCount ? g_Pet[species].name : "your pet");
		delete pet;
	}
	delete pets;
	return found;
}
