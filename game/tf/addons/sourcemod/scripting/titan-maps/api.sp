// titan-maps: rating requests to the API. The server decides everything:
//   - GET /maps/rating?map=&steamId= (MapRatingStatus): may the player rate
//     (MAP_RATING_MIN_MINUTES recorded on this map), minutes still to play,
//     the player's stars and menu choice, the map's average and count;
//   - `maps.rate` (immediate, fails fast when offline): the vote; its result
//     carries the outcome and the map's new average for the chat line;
//   - `maps.rate.prompt`: "Ask me later" / "Never ask for this map".
// A status read made right after a play time flush waits for that flush's
// result first, so the seconds just played already count. `!rate` waits for
// RATING_WAIT seconds at most: in an outage the play time stays in the queue (#6519).

#define RATING_WAIT 5.0

/** Why the status is read: the round end prompt, `!rate` or `!rating`. */
enum RatingAsk
{
	RatingAsk_Prompt = 0,
	RatingAsk_Rate,
	RatingAsk_Score
}

enum struct RatingStatus
{
	bool canRate;
	int minutesToRate;
	bool neverAsk;
	int stars;          // 0 = not rated
	float average;
	int count;
}

static int g_iRatingWait[MAXPLAYERS + 1]; // `!rate` waits for its play time: the packed value, 0 = no

/** Packs a client's userid and the reason into one callback value. */
static int Api_Pack(int client, RatingAsk ask)
{
	return (GetClientUserId(client) << 2) | view_as<int>(ask);
}

static int Api_Unpack(int data, RatingAsk &ask)
{
	ask = view_as<RatingAsk>(data & 3);
	return GetClientOfUserId(data >>> 2);
}

/**
 * Reads the player's rating status; when the visit has unsent play time,
 * sends it first and reads once the server answered. `!rating` shows the map's
 * score only, and nothing is answered while offline: these read at once.
 */
void Api_RatingStatus(int client, RatingAsk ask)
{
	int data = Api_Pack(client, ask);
	if (ask == RatingAsk_Rate)
	{
		g_iRatingWait[client] = data;
	}
	if (ask == RatingAsk_Score || (ask == RatingAsk_Rate && (!g_bApi || !TitanAPI_IsOnline()))
		|| !PlayTime_Flush(client, Api_OnPlayTimeFlushed, data))
	{
		if (ask == RatingAsk_Rate)
		{
			g_iRatingWait[client] = 0;
		}
		Api_RequestStatus(client, ask);
		return;
	}
	if (ask == RatingAsk_Rate)
	{
		CreateTimer(RATING_WAIT, Timer_RatingWait, data, TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** The play time of a `!rate` was not answered in time: read without it. */
public Action Timer_RatingWait(Handle timer, any data)
{
	RatingAsk ask;
	int client = Api_Unpack(data, ask);
	if (client > 0 && g_iRatingWait[client] == data)
	{
		g_iRatingWait[client] = 0;
		Api_RequestStatus(client, ask);
	}
	return Plugin_Stop;
}

public void Api_OnPlayTimeFlushed(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	RatingAsk ask;
	int client = Api_Unpack(data, ask);
	if (client <= 0)
	{
		return;
	}
	if (ask == RatingAsk_Rate)
	{
		if (g_iRatingWait[client] != data)
		{
			return; // Timer_RatingWait has read it
		}
		g_iRatingWait[client] = 0;
	}
	// Also after a rejected or late flush: the server's recorded time still answers.
	Api_RequestStatus(client, ask);
}

static void Api_RequestStatus(int client, RatingAsk ask)
{
	char steamId[24];
	if (!g_bApi || !Maps_IsTracked(client) || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		RatingStatus none;
		Rating_OnStatus(client, ask, false, none);
		return;
	}
	StringMap query = new StringMap();
	query.SetString("map", g_sMap);
	query.SetString("steamId", steamId);
	TitanAPI_Get("/maps/rating", query, Api_OnStatus, Api_Pack(client, ask));
	delete query;
}

public void Api_OnStatus(int httpStatus, JSON body, const char[] error, any data)
{
	RatingAsk ask;
	int client = Api_Unpack(data, ask);
	if (client <= 0)
	{
		return;
	}
	RatingStatus status;
	bool ok = httpStatus == 200 && body != null;
	if (ok)
	{
		JSONObject obj = view_as<JSONObject>(body);
		status.canRate = obj.GetBool("canRate");
		status.minutesToRate = obj.GetInt("minutesToRate");
		char prompt[16];
		obj.GetString("prompt", prompt, sizeof(prompt));
		status.neverAsk = StrEqual(prompt, "never");
		status.stars = obj.IsNull("stars") ? 0 : obj.GetInt("stars");
		status.average = obj.GetFloat("average");
		status.count = obj.GetInt("count");
	}
	Rating_OnStatus(client, ask, ok, status);
}

/** Sends the vote (1 to 5 stars); the answer comes to Rating_OnVoteResult. */
void Api_RatingVote(int client, int stars)
{
	JSONObject payload = Payload_Rate(stars);
	bool queued = TitanAPI_EmitWithCallback(client, TITAN_EV_MAPS_RATE, payload, TITAN_EV_MAPS_RATE_FLAGS, Api_OnVote,
		GetClientUserId(client));
	delete payload;
	if (!queued)
	{
		RatingStatus none;
		Rating_OnVoteResult(client, false, "", none);
	}
}

public void Api_OnVote(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client <= 0)
	{
		return;
	}
	RatingStatus answer;
	char outcome[16];
	bool ok = (status == TitanEvent_Applied || status == TitanEvent_Duplicate) && result != null;
	if (ok)
	{
		result.GetString("outcome", outcome, sizeof(outcome));
		answer.canRate = !StrEqual(outcome, "too-early");
		answer.minutesToRate = result.GetInt("minutesToRate");
		answer.stars = result.IsNull("stars") ? 0 : result.GetInt("stars");
		answer.average = result.GetFloat("average");
		answer.count = result.GetInt("count");
	}
	Rating_OnVoteResult(client, ok, outcome, answer);
}

/** "Ask me later" (never = false) or "Never ask for this map" (never = true). */
void Api_RatingPrompt(int client, bool never)
{
	JSONObject payload = Payload_RatePrompt(never ? "never" : "later");
	TitanAPI_Emit(client, TITAN_EV_MAPS_RATE_PROMPT, payload, TITAN_EV_MAPS_RATE_PROMPT_FLAGS);
	delete payload;
}
