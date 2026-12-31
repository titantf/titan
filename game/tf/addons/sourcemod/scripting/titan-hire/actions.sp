// titan-hire: the player's choices as game events (`hire.offer`,
// `hire.offerClose`, `hire.ask`, `hire.answer`, `hire.end`). One at a time per
// player; the site decides and its answer goes into the board. A quick answer
// about a job opens the market again, so the player sees what is on (#2029).

#define HIRE_REOPEN_SECONDS 5.0     // a later answer opens no menu (#1467)

static float s_SentAt[MAXPLAYERS + 1]; // GetEngineTime() of the last choice sent
static HireChoice s_Sent[MAXPLAYERS + 1]; // that choice: g_Choice goes on with the menus while the answer is on its way

static bool Actions_Emit(int client, const char[] type, JSONObject payload, TitanEmitFlags flags, TitanResultCallback callback)
{
	if (g_Pending[client])
	{
		Titan_PrintToChat(client, "Your last choice is still on its way.");
		delete payload;
		return false;
	}
	if (!g_bApi || !TitanAPI_IsOnline())
	{
		Hire_Unavailable(client);
		delete payload;
		return false;
	}
	g_Pending[client] = TitanAPI_EmitWithCallback(client, type, payload, flags, callback, GetClientUserId(client));
	delete payload;
	if (!g_Pending[client])
	{
		Hire_Unavailable(client);
	}
	s_SentAt[client] = GetEngineTime();
	s_Sent[client] = g_Choice[client];
	return g_Pending[client];
}

void Actions_Offer(int client)
{
	JSONObject payload = new JSONObject();
	payload.SetString("kind", g_Choice[client].asTarget ? "target" : "hirer");
	payload.SetInt("pricePerMinute", g_Choice[client].price);
	payload.SetInt("minMinutes", g_Choice[client].minMinutes);
	payload.SetInt("maxMinutes", g_Choice[client].maxMinutes);
	int own = Hire_OfferOf(client);
	if (own != -1)
	{
		payload.SetString("note", g_Offers[own].note); // written on the site, kept here
	}
	if (Actions_Emit(client, TITAN_EV_HIRE_OFFER, payload, TITAN_EV_HIRE_OFFER_FLAGS, Actions_OnOffer))
	{
		Menu_RememberOffer(client);
	}
}

void Actions_OfferClose(int client)
{
	Actions_Emit(client, TITAN_EV_HIRE_OFFER_CLOSE, new JSONObject(), TITAN_EV_HIRE_OFFER_CLOSE_FLAGS, Actions_OnOfferClosed);
}

void Actions_Ask(int client)
{
	int offer = Hire_FindOffer(g_Choice[client].offerId);
	if (offer == -1)
	{
		Titan_PrintToChat(client, "This offer is gone.");
		return;
	}
	char steamId[HIRE_STEAM_LEN];
	Hire_SteamOf(client, steamId, sizeof(steamId));
	JSONObject payload = new JSONObject();
	payload.SetString("offerId", g_Choice[client].offerId);
	payload.SetInt("minutes", g_Choice[client].minutes);
	payload.SetInt("pricePerMinute", g_Choice[client].price);
	payload.SetInt("feePercent", g_Choice[client].feePercent);
	payload.SetBool("sameAddress", Hire_SameAddress(steamId, g_Offers[offer].steamId));
	Actions_Emit(client, TITAN_EV_HIRE_ASK, payload, TITAN_EV_HIRE_ASK_FLAGS, Actions_OnAsk);
}

void Actions_Answer(int client, const char[] jobId, bool accept)
{
	int job = Hire_FindJob(jobId);
	if (job == -1)
	{
		Titan_PrintToChat(client, "This question has run out. No gems were taken.");
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("jobId", jobId);
	payload.SetBool("accept", accept);
	payload.SetBool("sameAddress", Hire_SameAddress(g_Jobs[job].hirer, g_Jobs[job].target));
	Actions_Emit(client, TITAN_EV_HIRE_ANSWER, payload, TITAN_EV_HIRE_ANSWER_FLAGS, Actions_OnJob);
}

void Actions_End(int client, const char[] jobId)
{
	int job = Hire_FindJob(jobId);
	if (job == -1)
	{
		Titan_PrintToChat(client, "This job is over already.");
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("jobId", jobId);
	payload.SetInt("worked", RoundToFloor(g_Jobs[job].worked));
	Actions_Emit(client, TITAN_EV_HIRE_END, payload, TITAN_EV_HIRE_END_FLAGS, Actions_OnJob);
}

/** The player of an answer, once it is final; 0 when there is nothing to show. */
static int Actions_Done(TitanEventStatus status, const char[] code, any userId, bool &ok)
{
	ok = status == TitanEvent_Applied || status == TitanEvent_Duplicate;
	int client = GetClientOfUserId(userId);
	if (status == TitanEvent_Retry || !Hire_IsHuman(client))
	{
		return 0;
	}
	g_Pending[client] = false;
	if (!ok)
	{
		char text[160];
		Actions_FailureText(status, code, text, sizeof(text));
		Titan_PrintToChat(client, "%s", text);
		Board_Poll();
	}
	return client;
}

/** The market again after a quick answer, never over another menu. */
static void Actions_Reopen(int client)
{
	if (GetEngineTime() - s_SentAt[client] <= HIRE_REOPEN_SECONDS && GetClientMenu(client) == MenuSource_None)
	{
		Menu_Open(client);
	}
}

public void Actions_OnOffer(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userId)
{
	bool ok;
	int client = Actions_Done(status, code, userId, ok);
	if (client != 0 && ok)
	{
		Titan_PrintToChat(client, "Your offer is up: %s%d %s%s a minute. You get a message when someone takes it.",
			TITAN_COLOR_GOLD, s_Sent[client].price, s_Sent[client].price == 1 ? "gem" : "gems", TITAN_COLOR_DEFAULT);
		g_Epoch++;
		Board_Poll();
	}
}

public void Actions_OnOfferClosed(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userId)
{
	bool ok;
	int client = Actions_Done(status, code, userId, ok);
	if (client != 0 && ok)
	{
		Titan_PrintToChat(client, "Your offer is down.");
		g_Epoch++;
		Board_Poll();
	}
}

public void Actions_OnAsk(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userId)
{
	bool ok;
	int client = Actions_Done(status, code, userId, ok);
	if (ok)
	{
		Board_StoreResult(result);
	}
	if (client != 0 && ok)
	{
		Titan_PrintToChat(client, "%s%s%s has 2 minutes to answer. No gems are taken before the yes.",
			TITAN_COLOR_GOLD, s_Sent[client].name, TITAN_COLOR_DEFAULT);
		Actions_Reopen(client);
	}
}

public void Actions_OnJob(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userId)
{
	bool ok;
	int client = Actions_Done(status, code, userId, ok);
	if (ok)
	{
		Board_StoreResult(result); // tells both players
	}
	if (client != 0 && ok)
	{
		Actions_Reopen(client);
	}
}

/** What a refusal of the site means to the player. */
static void Actions_FailureText(TitanEventStatus status, const char[] code, char[] out, int maxlen)
{
	if (status == TitanEvent_Expired || status == TitanEvent_Offline || status == TitanEvent_Dropped)
	{
		strcopy(out, maxlen, "The farm market is unavailable right now. No gems were taken.");
	}
	else if (StrEqual(code, "INSUFFICIENT_FUNDS"))
	{
		strcopy(out, maxlen, "There are not enough gems for this job. No gems were taken.");
	}
	else if (StrEqual(code, "HIRE_OFFER_CHANGED"))
	{
		strcopy(out, maxlen, "This offer has just changed or is gone. Look at it again with !farmmarket.");
	}
	else if (StrEqual(code, "HIRE_BUSY"))
	{
		strcopy(out, maxlen, "One of you already has a job. One job at a time.");
	}
	else if (StrEqual(code, "HIRE_NOT_HERE"))
	{
		strcopy(out, maxlen, "You both have to be on the Idle server.");
	}
	else if (StrEqual(code, "HIRE_NOT_ALLOWED"))
	{
		strcopy(out, maxlen, "You two cannot make this deal. titan.tf/hire shows what you need.");
	}
	else if (StrEqual(code, "HIRE_WRONG_STATE") || StrEqual(code, "HIRE_NOT_FOUND"))
	{
		strcopy(out, maxlen, "This is over already.");
	}
	else
	{
		strcopy(out, maxlen, "That did not work. No gems were taken. Please try again later.");
	}
}
