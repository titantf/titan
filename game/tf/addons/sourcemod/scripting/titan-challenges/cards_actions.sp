// titan-challenges: what a player does with a challenge card (#111): start,
// stop, rate, delete and create, each an immediate event. The rules are on the
// server (services/challenge-cards); a refusal comes back as a code, and
// Cards_Refused has the line for each.

/* ---------------------------------- reads ---------------------------------- */

/** The request a player waits for; an answer with another number is late. */
int g_iCardAsk[MAXPLAYERS + 1];

/** A number for a request of `client`: the answer finds the player with CardsAction_Asked. */
int CardsAction_NewAsk(int client)
{
	static int last;
	last++;
	g_iCardAsk[client] = last;
	return last;
}

/** Who waits for request `ask` (0: nobody any more). */
int CardsAction_Asked(int ask)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iCardAsk[client] == ask && Challenges_IsHuman(client))
		{
			g_iCardAsk[client] = 0;
			return client;
		}
	}
	return 0;
}

/* --------------------------------- actions --------------------------------- */

static void CardsAction_Ref(int client, const char[] type, const char[] cardId, TitanEmitFlags flags, TitanResultCallback callback)
{
	JSONObject payload = new JSONObject();
	payload.SetString("cardId", cardId);
	TitanAPI_EmitWithCallback(client, type, payload, flags, callback, GetClientUserId(client));
	delete payload;
}

void CardsAction_Start(int client, const char[] cardId)
{
	CardsAction_Ref(client, TITAN_EV_CARDS_START, cardId, TITAN_EV_CARDS_START_FLAGS, CardsAction_OnStarted);
}

void CardsAction_Stop(int client, const char[] cardId)
{
	TitanAPI_FlushCounters(client, true); // the server counts no points on a card that is stopped (#4001)
	CardsAction_Ref(client, TITAN_EV_CARDS_STOP, cardId, TITAN_EV_CARDS_STOP_FLAGS, CardsAction_OnStopped);
}

void CardsAction_Delete(int client, const char[] cardId)
{
	CardsAction_Ref(client, TITAN_EV_CARDS_DELETE, cardId, TITAN_EV_CARDS_DELETE_FLAGS, CardsAction_OnDeleted);
}

void CardsAction_Rate(int client, const char[] cardId, int stars)
{
	JSONObject payload = new JSONObject();
	payload.SetString("cardId", cardId);
	payload.SetInt("stars", stars);
	TitanAPI_EmitWithCallback(client, TITAN_EV_CARDS_RATE, payload, TITAN_EV_CARDS_RATE_FLAGS, CardsAction_OnRated, GetClientUserId(client));
	delete payload;
}

void CardsAction_Create(int client, const char[] name, const char[] code, int goal)
{
	JSONObject payload = new JSONObject();
	payload.SetString("name", name);
	payload.SetString("code", code);
	payload.SetInt("goal", goal);
	TitanAPI_EmitWithCallback(client, TITAN_EV_CARDS_CREATE, payload, TITAN_EV_CARDS_CREATE_FLAGS, CardsAction_OnCreated, GetClientUserId(client));
	delete payload;
}

/* --------------------------------- answers --------------------------------- */

public void CardsAction_OnStarted(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userid)
{
	int client = CardsAction_Done(userid, status, code);
	if (client > 0)
	{
		Titan_PrintToChat(client, "You play this challenge card now. Your points count from here on.");
		CardsMenu_Reload(client);
	}
	else
	{
		CardsAction_ShowAgain(userid, status);
	}
}

public void CardsAction_OnStopped(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userid)
{
	int client = CardsAction_Done(userid, status, code);
	if (client > 0)
	{
		Titan_PrintToChat(client, "Stopped. Your progress on this challenge card is kept.");
		CardsMenu_Reload(client);
	}
	else
	{
		CardsAction_ShowAgain(userid, status);
	}
}

public void CardsAction_OnRated(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userid)
{
	int client = CardsAction_Done(userid, status, code);
	if (client > 0)
	{
		Titan_PrintToChat(client, "Thanks, your rating is saved. You can change it at any time.");
		CardsMenu_Reload(client);
	}
	else
	{
		CardsAction_ShowAgain(userid, status);
	}
}

public void CardsAction_OnDeleted(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userid)
{
	int client = CardsAction_Done(userid, status, code);
	if (client > 0)
	{
		Titan_PrintToChat(client, "Your challenge card is deleted. Players who started it can finish it.");
		CardsMenu_ForgetCard(client);
		CardsMenu_Reload(client); // the list it was picked in, on the same page
	}
	else
	{
		CardsAction_ShowAgain(userid, status);
	}
}

public void CardsAction_OnCreated(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userid)
{
	int client = CardsAction_Done(userid, status, code);
	if (client > 0)
	{
		Titan_PrintToChat(client, "Your challenge card is made. Others find it under Challenge cards in !challenges.");
		CardsMenu_OpenIfFree(client, "mine");
		return;
	}
	client = GetClientOfUserId(userid);
	if (status == TitanEvent_Rejected && Challenges_IsHuman(client) && GetClientMenu(client) == MenuSource_None)
	{
		CardsCreate_Confirm(client); // they can change what was wrong
	}
}

/** After a refusal: the card as it is now, not an empty screen (#2029). */
static void CardsAction_ShowAgain(int userid, TitanEventStatus status)
{
	int client = GetClientOfUserId(userid);
	if (status == TitanEvent_Rejected && Challenges_IsHuman(client))
	{
		CardsMenu_Reload(client);
	}
}

/** The player when the action worked, else 0; a player still here hears why not. */
static int CardsAction_Done(int userid, TitanEventStatus status, const char[] code)
{
	int client = GetClientOfUserId(userid);
	if (!Challenges_IsHuman(client))
	{
		return 0;
	}
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		return client;
	}
	if (status == TitanEvent_Rejected)
	{
		Cards_Refused(client, code);
	}
	else if (status == TitanEvent_Retry)
	{
		Titan_PrintToChat(client, "The server is slow. Your change can still go through in a moment.");
	}
	else
	{
		Titan_PrintToChat(client, "The server did not answer, so nothing changed. Please try again.");
	}
	return 0;
}

/** One line for each code of services/challenge-cards/errors.ts. */
static void Cards_Refused(int client, const char[] code)
{
	if (StrEqual(code, "CARD_NAME_LENGTH"))
	{
		Titan_PrintToChat(client, "The name must have %d to %d characters.", CARD_NAME_MIN, CARD_NAME_MAX);
	}
	else if (StrEqual(code, "CARD_NAME_BLOCKED"))
	{
		Titan_PrintToChat(client, "That name has a word that is not allowed here. Please pick another name.");
	}
	else if (StrEqual(code, "CARD_OBJECTIVE"))
	{
		Titan_PrintToChat(client, "That objective is not available right now. Please pick another one.");
	}
	else if (StrEqual(code, "CARD_GOAL"))
	{
		Titan_PrintToChat(client, "That goal is too low or too high for this objective.");
	}
	else if (StrEqual(code, "CARD_LIMIT"))
	{
		Titan_PrintToChat(client, "You have the most challenge cards you can have open. Delete one first.");
	}
	else if (StrEqual(code, "CARD_DAILY_LIMIT"))
	{
		Titan_PrintToChat(client, "You made the most challenge cards you can make in 24 hours. Try again later.");
	}
	else if (StrEqual(code, "CARD_NOT_ALLOWED"))
	{
		Titan_PrintToChat(client, "You can't make challenge cards while you are muted or gagged.");
	}
	else if (StrEqual(code, "CARD_ACTIVE_LIMIT"))
	{
		Titan_PrintToChat(client, "You can play %d challenge cards at once. Stop one first.", CARDS_MAX);
	}
	else if (StrEqual(code, "CARD_COMPLETED"))
	{
		Titan_PrintToChat(client, "You already completed this challenge card.");
	}
	else if (StrEqual(code, "CARD_NOT_PLAYED"))
	{
		Titan_PrintToChat(client, "Make some progress on this challenge card before you rate it.");
	}
	else if (StrEqual(code, "CARD_OWN"))
	{
		Titan_PrintToChat(client, "You can't rate your own challenge card.");
	}
	else if (StrEqual(code, "CARD_NOT_FOUND"))
	{
		Titan_PrintToChat(client, "This challenge card is not there any more.");
	}
	else
	{
		Titan_PrintToChat(client, "That did not work. Please try again.");
	}
}
