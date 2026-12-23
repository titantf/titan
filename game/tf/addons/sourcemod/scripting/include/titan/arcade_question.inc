// The in-game 18+ question (#1447), part of <titan/arcade>: a player whose
// live `arcade` section says no 18+ answer is stored yet (`answer` "none")
// and who runs a gated command answers here instead of on titan.tf. The
// answer goes to the API as `casino.age.answer`, which stores it for the
// Steam account that is playing, with the website's rules: once, and under 18
// is final. The command the player typed then runs by itself. Anyone else
// (18 or older, under 18, profile not loaded, API down) never sees this.
#if defined _titan_arcade_question_included
 #endinput
#endif
#define _titan_arcade_question_included

/** The question closes by itself after this many seconds. */
#define TITAN_ARCADE_QUESTION_SECONDS 30
/** How long the held command waits for the section with the new answer. */
#define TITAN_ARCADE_ANSWER_WAIT 5.0
/** A given answer counts for this long, until the refetched section says the same. */
#define TITAN_ARCADE_ANSWER_SECONDS 60.0

#define TITAN_ARCADE_NOT_SAVED "Your answer could not be saved. Try again, or answer at " ... TITAN_COLOR_GOLD ... "titan.tf/arcade" ... TITAN_COLOR_DEFAULT ... "."
#define TITAN_ARCADE_ANSWER_FINAL "Your age answer is already saved. Contact support to change it."

/** The answer a player gave in this plugin's question. */
enum TitanArcadeAnswer
{
	TitanArcadeAnswer_None = 0,
	TitanArcadeAnswer_Adult, // sent, not refused
	TitanArcadeAnswer_Minor
};

// Per client slot: who was asked, the command to run afterwards ("" for a menu
// row) and where its replies go.
stock int g_iTitanArcadeAskUser[MAXPLAYERS + 1];
stock char g_sTitanArcadeAskLine[MAXPLAYERS + 1][TITAN_ARCADE_LINE_LEN];
stock ReplySource g_TitanArcadeAskSource[MAXPLAYERS + 1];
// Per client slot: the answer, who gave it and when.
stock int g_iTitanArcadeAnswerUser[MAXPLAYERS + 1];
stock TitanArcadeAnswer g_TitanArcadeAnswer[MAXPLAYERS + 1];
stock float g_fTitanArcadeAnswerAt[MAXPLAYERS + 1];

/** The answer this player gave here a moment ago, which the section may not show yet. */
stock TitanArcadeAnswer TitanArcade_RecentAnswer(int client)
{
	if (g_iTitanArcadeAnswerUser[client] != GetClientUserId(client)
		|| GetEngineTime() - g_fTitanArcadeAnswerAt[client] >= TITAN_ARCADE_ANSWER_SECONDS)
	{
		return TitanArcadeAnswer_None;
	}
	return g_TitanArcadeAnswer[client];
}

stock void TitanArcade_SetAnswer(int client, TitanArcadeAnswer answer)
{
	g_iTitanArcadeAnswerUser[client] = GetClientUserId(client);
	g_TitanArcadeAnswer[client] = answer;
	g_fTitanArcadeAnswerAt[client] = GetEngineTime();
}

/** Show the question; `line` is the gated command to run after an "18 or older". */
stock void TitanArcade_Ask(int client, const char[] line, ReplySource source)
{
	Panel panel = TitanMenu_Page("Are you 18 or older?");
	panel.DrawText("Saved to your titan.tf account.");
	panel.DrawText(" ");
	panel.DrawItem("I'm 18 or older"); // key 1
	panel.DrawItem("I'm under 18");    // key 2
	TitanMenu_PageEnd(panel, false, false);
	bool shown = panel.Send(client, TitanArcade_QuestionHandler, TITAN_ARCADE_QUESTION_SECONDS);
	delete panel;
	if (!shown)
	{
		Titan_PrintToChat(client, "%s", TITAN_ARCADE_REFUSAL);
		return;
	}
	g_iTitanArcadeAskUser[client] = GetClientUserId(client);
	strcopy(g_sTitanArcadeAskLine[client], sizeof(g_sTitanArcadeAskLine[]), line);
	g_TitanArcadeAskSource[client] = source;
	LogMessage("[arcade] #%d asked the 18+ question", GetClientUserId(client));
}

/** The question: 1 is 18 or older, 2 is under 18, anything else answers nothing. */
stock int TitanArcade_QuestionHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !TitanArcade_WasAsked(client))
	{
		return 0;
	}
	if (key == 1)
	{
		TitanArcade_SendAnswer(client, true);
	}
	else if (key == 2)
	{
		// Final, and key 2 is also a weapon slot: ask once more.
		Panel panel = TitanMenu_Page("Are you under 18?");
		panel.DrawText("You can't change this later.");
		panel.DrawText(" ");
		panel.DrawItem("Yes, I'm under 18"); // key 1
		panel.DrawItem("Go back");           // key 2
		TitanMenu_PageEnd(panel, false, false);
		panel.Send(client, TitanArcade_MinorHandler, TITAN_ARCADE_QUESTION_SECONDS);
		delete panel;
	}
	return 0;
}

stock int TitanArcade_MinorHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !TitanArcade_WasAsked(client))
	{
		return 0;
	}
	if (key == 1)
	{
		TitanArcade_SendAnswer(client, false);
	}
	else if (key == 2)
	{
		char line[TITAN_ARCADE_LINE_LEN];
		strcopy(line, sizeof(line), g_sTitanArcadeAskLine[client]);
		TitanArcade_Ask(client, line, g_TitanArcadeAskSource[client]);
	}
	return 0;
}

/** Whether the question on this slot was for the player who is there now. */
stock bool TitanArcade_WasAsked(int client)
{
	return TitanArcade_IsHuman(client) && g_iTitanArcadeAskUser[client] == GetClientUserId(client);
}

/** Send the answer for the player's own Steam account (titan-api adds the verified SteamID). */
stock void TitanArcade_SendAnswer(int client, bool adult)
{
	TitanArcade_SetAnswer(client, adult ? TitanArcadeAnswer_Adult : TitanArcadeAnswer_Minor);
	JSONObject payload = new JSONObject();
	payload.SetString("answer", adult ? "18plus" : "under18");
	bool queued = LibraryExists(TITAN_API_LIBRARY) && TitanAPI_EmitWithCallback(client, TITAN_EV_CASINO_AGE_ANSWER,
		payload, TITAN_EV_CASINO_AGE_ANSWER_FLAGS, TitanArcade_OnAnswer, GetClientUserId(client));
	delete payload;
	if (!queued)
	{
		TitanArcade_SetAnswer(client, TitanArcadeAnswer_None);
		Titan_PrintToChat(client, "%s", TITAN_ARCADE_NOT_SAVED);
		LogMessage("[arcade] #%d 18+ answer not sent: API unreachable", GetClientUserId(client));
	}
}

stock void TitanArcade_OnAnswer(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userId)
{
	int client = GetClientOfUserId(userId);
	// Offline: TitanArcade_SendAnswer says it. Retry: still on its way.
	if (client == 0 || !IsClientInGame(client) || status == TitanEvent_Offline || status == TitanEvent_Retry)
	{
		return;
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		bool answered = StrEqual(code, "AGE_ANSWER_FINAL");
		TitanArcade_SetAnswer(client, TitanArcadeAnswer_None);
		LogMessage("[arcade] #%d 18+ answer not saved: %s", userId, code[0] != '\0' ? code : "no result in time");
		if (answered)
		{
			Titan_PrintToChat(client, "%s", TITAN_ARCADE_ANSWER_FINAL);
			TitanAPI_RefreshPlayer(client, "arcade");
			return;
		}
		Titan_PrintToChat(client, "%s", TITAN_ARCADE_NOT_SAVED);
		return;
	}
	bool adult = result != null && result.HasKey("adult") && result.GetBool("adult");
	TitanArcade_SetAnswer(client, adult ? TitanArcadeAnswer_Adult : TitanArcadeAnswer_Minor);
	LogMessage("[arcade] #%d answered the 18+ question: %s", userId, adult ? "18 or older" : "under 18");
	TitanAPI_RefreshPlayer(client, "arcade");
	if (!adult)
	{
		Titan_PrintToChat(client, "%s", TITAN_ARCADE_REFUSAL_MINOR);
	}
	else if (g_iTitanArcadeAskUser[client] == userId && g_sTitanArcadeAskLine[client][0] != '\0')
	{
		TitanArcade_HoldLine(client, g_sTitanArcadeAskLine[client], g_TitanArcadeAskSource[client], TITAN_ARCADE_ANSWER_WAIT);
	}
	else
	{
		Titan_PrintToChat(client, "Your answer is saved. You can play now.");
	}
}
