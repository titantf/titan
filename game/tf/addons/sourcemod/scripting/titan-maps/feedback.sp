// titan-maps: `!feedback <text>` (#421). Written feedback about the current
// map for staff, who read it on the map's page of the website. The server
// stores it with the map, the server and the player, and decides how often a
// player may send (`maps.feedback`, immediate).

#define FEEDBACK_TEXT_LEN 512

void Feedback_Init()
{
	RegConsoleCmd("sm_feedback", Command_Feedback, "Tell staff what you think of the current map: !feedback <text>");
}

public Action Command_Feedback(int client, int args)
{
	if (!Maps_IsHuman(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Players send map feedback in the game.");
		return Plugin_Handled;
	}
	char text[FEEDBACK_TEXT_LEN];
	GetCmdArgString(text, sizeof(text));
	StripQuotes(text);
	TrimString(text);
	if (text[0] == '\0')
	{
		Titan_PrintToChat(client, "Type !feedback and what you think of %s.", g_sMap);
		return Plugin_Handled;
	}
	if (!g_bMapValid || !Maps_IsTracked(client))
	{
		Feedback_PrintFailed(client);
		return Plugin_Handled;
	}
	JSONObject payload = Payload_Feedback(text);
	bool queued = TitanAPI_EmitWithCallback(client, TITAN_EV_MAPS_FEEDBACK, payload, TITAN_EV_MAPS_FEEDBACK_FLAGS,
		Feedback_OnResult, GetClientUserId(client));
	delete payload;
	if (!queued)
	{
		Feedback_PrintFailed(client);
	}
	return Plugin_Handled;
}

static void Feedback_PrintFailed(int client)
{
	Titan_PrintToChat(client, "Your feedback could not be sent. Try again in a minute.");
}

public void Feedback_OnResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client <= 0 || !Maps_IsHuman(client))
	{
		return;
	}
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null)
	{
		Feedback_PrintFailed(client);
		return;
	}
	char outcome[16];
	result.GetString("outcome", outcome, sizeof(outcome));
	if (StrEqual(outcome, "stored"))
	{
		Titan_PrintToChat(client, "Thanks. Staff can read your feedback on the map's page.");
	}
	else if (StrEqual(outcome, "wait"))
	{
		int minutes = RoundToCeil(float(result.GetInt("waitSeconds")) / 60.0);
		if (minutes < 1)
		{
			minutes = 1;
		}
		Titan_PrintToChat(client, "You can send feedback again in %d minute%s.", minutes, minutes == 1 ? "" : "s");
	}
	else
	{
		Titan_PrintToChat(client, "Map feedback only works on official Titan servers.");
	}
}
