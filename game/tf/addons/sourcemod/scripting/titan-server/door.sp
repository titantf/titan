// titan-server: the door of an event (titantf/titan#385). For the first
// minutes of a photo session on this server only players who answered Going or
// Interested on titan.tf/events, and staff, can join. Everyone else is told
// when to come back.
//
// - The website says when (`GET /events/door`, every five minutes) and who
//   (`GET /events/door/<steamid64>`, only while the door is on).
// - Only the player who is joining is ever refused. Everyone let in once stays
//   for their whole connection, also across map changes (the user id is kept).
// - Fail open: with no answer from the website the player stays.

#define DOOR_AFTER_MAP_START 10.0
#define DOOR_INTERVAL 300.0

/** Unix times of the door that is on or comes next; 0 = none. */
static int s_iDoorFrom;
static int s_iDoorUntil;
/** User id of the player let in on this client slot (0 = nobody yet). */
static int s_iLetIn[MAXPLAYERS + 1];

void Door_Init()
{
	// Loaded while people play (plugin update): they are all in already, also who still loads the map (#3949).
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientConnected(client) && !IsFakeClient(client))
		{
			Door_LetIn(client);
		}
	}
}

void Door_OnMapStart()
{
	CreateTimer(DOOR_AFTER_MAP_START, Timer_Door, _, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(DOOR_INTERVAL, Timer_Door, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_Door(Handle timer)
{
	if (g_bApi)
	{
		TitanAPI_Get("/events/door", null, Door_OnTimes);
	}
	return Plugin_Continue;
}

public void Door_OnTimes(int httpStatus, JSON body, const char[] error, any data)
{
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("door"))
	{
		return;
	}
	int from = 0, until = 0;
	if (!root.IsNull("door"))
	{
		JSONObject door = view_as<JSONObject>(root.Get("door"));
		from = door.GetInt("from");
		until = door.GetInt("until");
		delete door;
	}
	if (from != s_iDoorFrom && from > 0)
	{
		LogMessage("Event door: signed-up players only for %d minutes, starting in %d (#385)", Door_MinutesLeft(from, until), Door_MinutesLeft(GetTime(), from));
	}
	s_iDoorFrom = from;
	s_iDoorUntil = until;
}

static void Door_LetIn(int client)
{
	s_iLetIn[client] = GetClientUserId(client);
}

/** A human passed the admin check, so their flags are known. */
void Door_OnClientJoined(int client)
{
	int userId = GetClientUserId(client);
	if (s_iLetIn[client] == userId)
	{
		return;
	}
	bool staff = (GetUserFlagBits(client) & (ADMFLAG_GENERIC | ADMFLAG_ROOT)) != 0;
	char steamId[32];
	if (staff || !g_bApi || !Door_IsOn(GetTime(), s_iDoorFrom, s_iDoorUntil)
		|| !GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)))
	{
		Door_LetIn(client);
		return;
	}
	char path[64];
	FormatEx(path, sizeof(path), "/events/door/%s", steamId);
	TitanAPI_Get(path, null, Door_OnAnswer, userId);
}

public void Door_OnAnswer(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0)
	{
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	bool refused = httpStatus == 200 && root != null && root.HasKey("allowed") && !root.GetBool("allowed");
	int minutes = Door_MinutesLeft(GetTime(), s_iDoorUntil);
	if (!refused || minutes <= 0)
	{
		Door_LetIn(client);
		return;
	}
	LogMessage("Event door: %L has not signed up, asked to come back in %d min (#385)", client, minutes);
	KickClient(client, "This event opens first for players who signed up. Answer Going on titan.tf/events, or come back in %d min", minutes);
}
