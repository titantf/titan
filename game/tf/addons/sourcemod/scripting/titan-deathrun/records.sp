// titan-deathrun: a finished run on its way to the website, and its answer (#4164). `deathrun.run` waits in the
// queue of titan-api while the website is away, so no time is lost: the runner is told when it takes longer.
//
// Log lines, without names:
//   run: 1:02.345 on <map> (x1000), sent
//   run: 1:02.345 on <map> (x1000) saved, PR yes (before 1:06.595), WR no (0:58.100), place 3 of 12

#define RECORDS_SLOW 5.0      // seconds without an answer until the runner is told
#define RECORDS_LATE 60.0     // an answer that comes later than this is only logged

/** A run that waits for its answer. */
enum struct DrSent
{
	int number;
	int userid;
	int ms;
	bool free;
	int group;
	float at;
	bool told;       // that the website is slow
	char map[PLATFORM_MAX_PATH];
	char name[MAX_NAME_LENGTH];
}

static ArrayList s_hRecordsSent;      // DrSent
static int s_iRecordsNumber;
static int s_iRecordsBest[MAXPLAYERS + 1][2]; // the player's best time, [1] of the free runs; 0 for none
static int s_iRecordsAsk[MAXPLAYERS + 1];
static int s_iRecordsAsks;

void Records_Init()
{
	s_hRecordsSent = new ArrayList(sizeof(DrSent));
}

int Records_Best(int client, int free)
{
	return s_iRecordsBest[client][free];
}

void Records_OnDisconnect(int client)
{
	s_iRecordsBest[client][0] = 0;
	s_iRecordsBest[client][1] = 0;
	s_iRecordsAsk[client] = 0;
}

// --- the player's best times ---------------------------------------------------

void Records_LoadAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Records_Load(client);
	}
}

void Records_Load(int client)
{
	Records_OnDisconnect(client);
	char steamId[32], group[8];
	if (!g_bApi || !g_bDrMode || !Dr_IsHuman(client) || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return;
	}
	Dr_GroupId(g_iDrGroup, group, sizeof(group));
	StringMap query = new StringMap();
	query.SetString("map", g_sDrMap);
	query.SetString("group", group);
	query.SetString("steamId", steamId);
	s_iRecordsAsks = s_iRecordsAsks % 0x7FFFFF + 1;
	s_iRecordsAsk[client] = s_iRecordsAsks;
	TitanAPI_Get("/deathrun/own", query, Records_OnOwn, s_iRecordsAsks << 8 | client);
	delete query;
}

public void Records_OnOwn(int httpStatus, JSON body, const char[] error, any data)
{
	int client = data & 0xFF;
	if (httpStatus != 200 || body == null || s_iRecordsAsk[client] != data >> 8)
	{
		return;
	}
	JSONObject own = view_as<JSONObject>(body);
	Records_ReadOwn(own, "normal", client, 0);
	Records_ReadOwn(own, "free", client, 1);
}

static void Records_ReadOwn(JSONObject own, const char[] key, int client, int free)
{
	if (own.IsNull(key))
	{
		return;
	}
	JSONObject best = view_as<JSONObject>(own.Get(key));
	Records_Beat(client, free, best.GetInt("ms"));
	delete best;
}

/** A time of the player: their best one when it is faster. */
static void Records_Beat(int client, int free, int ms)
{
	if (ms > 0 && (s_iRecordsBest[client][free] == 0 || ms < s_iRecordsBest[client][free]))
	{
		s_iRecordsBest[client][free] = ms;
	}
}

// --- a finished run ------------------------------------------------------------

void Records_Send(int client, int ms, bool free)
{
	char clock[TIMES_LEN], kind[24], group[8];
	Times_Text(ms, clock, sizeof(clock));
	Dr_KindText(g_iDrGroup, free, kind, sizeof(kind));
	DrSent sent;
	s_iRecordsNumber++;
	sent.number = s_iRecordsNumber;
	sent.userid = GetClientUserId(client);
	sent.ms = ms;
	sent.free = free;
	sent.group = g_iDrGroup;
	sent.at = GetEngineTime();
	strcopy(sent.map, sizeof(DrSent::map), g_sDrMap);
	GetClientName(client, sent.name, sizeof(DrSent::name));
	Dr_GroupId(g_iDrGroup, group, sizeof(group));
	bool queued;
	if (g_bApi)
	{
		JSONObject payload = new JSONObject();
		payload.SetBool("free", free);
		payload.SetString("group", group);
		payload.SetString("map", g_sDrMap);
		payload.SetInt("ms", ms);
		s_hRecordsSent.PushArray(sent); // before the call: its answer can come inside it
		queued = TitanAPI_EmitWithCallback(client, TITAN_EV_DEATHRUN_RUN, payload, TITAN_EV_DEATHRUN_RUN_FLAGS, Records_OnAnswer, sent.number);
		delete payload;
	}
	LogMessage("run: %s on %s (%s), %s", clock, g_sDrMap, kind[0] == '\0' ? "normal weapons" : kind, queued ? "sent" : "not sent, no titan-api");
	Records_Beat(client, free ? 1 : 0, ms);
	if (queued)
	{
		CreateTimer(RECORDS_SLOW, Records_OnSlow, sent.number, TIMER_FLAG_NO_MAPCHANGE);
		return;
	}
	Records_Take(sent.number, sent);
	Titan_PrintToChat(client, "Your time is %s. It cannot be saved: this server has no connection to the website.", clock);
}

/** Takes a run out of the list. False when it is not there. */
static bool Records_Take(int number, DrSent sent)
{
	int row = s_hRecordsSent.FindValue(number, DrSent::number);
	if (row == -1)
	{
		return false;
	}
	s_hRecordsSent.GetArray(row, sent);
	s_hRecordsSent.Erase(row);
	return true;
}

public Action Records_OnSlow(Handle timer, any number)
{
	int row = s_hRecordsSent.FindValue(number, DrSent::number);
	if (row == -1)
	{
		return Plugin_Stop;
	}
	DrSent sent;
	s_hRecordsSent.GetArray(row, sent);
	sent.told = true;
	s_hRecordsSent.SetArray(row, sent);
	int client = GetClientOfUserId(sent.userid);
	if (client > 0)
	{
		char clock[TIMES_LEN];
		Times_Text(sent.ms, clock, sizeof(clock));
		Titan_PrintToChat(client, "Your time is %s. The website does not answer now: it is saved as soon as it does.", clock);
	}
	return Plugin_Stop;
}

public void Records_OnAnswer(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any number)
{
	DrSent sent;
	if (status == TitanEvent_Retry || !Records_Take(number, sent))
	{
		return; // still in the queue
	}
	char clock[TIMES_LEN], kind[24];
	Times_Text(sent.ms, clock, sizeof(clock));
	Dr_KindText(sent.group, sent.free, kind, sizeof(kind));
	int client = GetClientOfUserId(sent.userid);
	bool here = StrEqual(sent.map, g_sDrMap) && sent.group == g_iDrGroup;
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null || !result.HasKey("personalRecord"))
	{
		LogMessage("run: %s on %s (%s) not saved: %s", clock, sent.map, kind[0] == '\0' ? "normal weapons" : kind, code);
		if (client > 0)
		{
			Titan_PrintToChat(client, "Your time of %s was not saved.", clock);
			if (here)
			{
				Records_Load(client);
			}
		}
		return;
	}
	bool personal = result.GetBool("personalRecord");
	bool record = result.GetBool("record");
	int before = result.IsNull("previousBest") ? 0 : result.GetInt("previousBest");
	int rank = result.GetInt("rank"), players = result.GetInt("players"), last;
	char holder[64];
	if (!result.IsNull("previousRecord"))
	{
		JSONObject previous = view_as<JSONObject>(result.Get("previousRecord"));
		last = previous.GetInt("ms");
		previous.GetString("name", holder, sizeof(holder));
		TitanAPI_SanitizeRemoteText(holder, sizeof(holder));
		delete previous;
	}
	char own[TIMES_LEN], best[TIMES_LEN];
	Times_Text(before, own, sizeof(own));
	Times_Text(last, best, sizeof(best));
	LogMessage("run: %s on %s (%s) saved, PR %s (before %s), WR %s (%s), place %d of %d", clock, sent.map,
		kind[0] == '\0' ? "normal weapons" : kind, personal ? "yes" : "no", before > 0 ? own : "none", record ? "yes" : "no",
		last > 0 ? best : "none", rank, players);
	int free = sent.free ? 1 : 0;
	if (here && record && (g_iDrRecord[free] == 0 || sent.ms < g_iDrRecord[free]))
	{
		g_iDrRecord[free] = sent.ms;
		strcopy(g_sDrHolder[free], sizeof(g_sDrHolder[]), sent.name);
		Timer_Holder(g_sDrHolder[free]);
	}
	if (here && client > 0)
	{
		Records_Beat(client, free, result.GetInt("best"));
	}
	if (GetEngineTime() - sent.at > RECORDS_LATE)
	{
		if (client > 0 && sent.told)
		{
			Titan_PrintToChat(client, "Your time of %s is saved now.", clock);
		}
		return;
	}
	char text[192];
	if (client > 0)
	{
		Dr_ResultText(sent.ms, before, personal, rank, players, text, sizeof(text));
		Titan_PrintToChat(client, "%s%s%s", personal ? TITAN_COLOR_GOOD : TITAN_COLOR_DEFAULT, text, TITAN_COLOR_DEFAULT);
	}
	if (record)
	{
		char name[TITAN_CHAT_NAME_BYTES];
		if (client > 0)
		{
			TitanChat_StyledName(client, name, sizeof(name), "\x07FF4040");
		}
		else
		{
			strcopy(name, sizeof(name), sent.name);
		}
		Dr_RecordText(sent.map, kind, sent.ms, last, holder, text, sizeof(text));
		Titan_PrintNamed(0, "%s %s%s", name, TITAN_COLOR_GOLD, text);
	}
}
