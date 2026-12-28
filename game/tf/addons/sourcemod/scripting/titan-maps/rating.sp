// titan-maps: the map rating menu (map database spec, section 2). The server
// decides who may rate (MAP_RATING_MIN_MINUTES of recorded play time on the
// map, summed across visits) and stores the votes and the menu choices; the
// plugin asks it at round end, after the round's play time was sent: a small panel
// at most once per map visit, never mid-fight, whose key 7 opens the menu:
//
//     Rate cp_badlands
//     1. 5 stars  Love it
//     2. 4 stars  Good
//     3. 3 stars  Fine
//     4. 2 stars  Meh
//     5. 1 star   Skip it
//     6. Ask me later
//     7. Never ask for this map
//     0. Exit
//
// The round end menu skips players who rated the map already or chose
// "Never ask for this map". `!rate` opens the menu any time once the server
// says the player may rate (it shows the stars given before); `!rating`
// prints the score. After a vote: "Thanks. cp_badlands is rated 4.3 by 812
// players."

#define RATING_MENU_SECONDS 30
// Not on 8 or 9: those are Back and Next in every other menu (#1915).
#define RATING_KEY_LATER    6
#define RATING_KEY_NEVER    7

static const char g_sRatingLines[][] = {
	"5 stars  Love it",
	"4 stars  Good",
	"3 stars  Fine",
	"2 stars  Meh",
	"1 star   Skip it",
};

/** The round end check ran for the player on this map visit (asked or not). */
bool g_bRatingChecked[MAXPLAYERS + 1];
/** A round end check is waiting for the server (no second one meanwhile). */
bool g_bRatingPending[MAXPLAYERS + 1];

void Rating_Init()
{
	RegConsoleCmd("sm_rate", Command_Rate, "Rate the current map (1 to 5 stars)");
	RegConsoleCmd("sm_rating", Command_Rating, "Show the current map's rating");
}

/** The key of the round end question that opens the menu. */
#define RATING_KEY_ASK 7

void Rating_ResetClient(int client)
{
	g_bRatingChecked[client] = false;
	g_bRatingPending[client] = false;
}

/** Round end: one check per player and map visit. */
void Rating_OnRoundEnd()
{
	if (!g_bApi || !g_bMapValid)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bRatingChecked[client] && !g_bRatingPending[client] && Maps_IsTracked(client)
			&& Maps_IsPlayingTeam(GetClientTeam(client)))
		{
			g_bRatingPending[client] = true;
			Api_RatingStatus(client, RatingAsk_Prompt);
		}
	}
}

/** The server's answer to a status read (api.sp). */
void Rating_OnStatus(int client, RatingAsk ask, bool ok, RatingStatus status)
{
	if (!Maps_IsHuman(client))
	{
		return;
	}
	switch (ask)
	{
		case RatingAsk_Prompt:
		{
			// Too early: the next round end checks again.
			g_bRatingPending[client] = false;
			if (ok && status.canRate)
			{
				g_bRatingChecked[client] = true;
				if (!status.neverAsk && status.stars == 0)
				{
					Rating_ShowAsk(client);
				}
			}
		}
		case RatingAsk_Rate:
		{
			if (!ok)
			{
				Rating_PrintUnavailable(client);
			}
			else if (!status.canRate)
			{
				Rating_PrintTooEarly(client, status.minutesToRate);
			}
			else
			{
				Rating_ShowMenu(client, status.stars);
			}
		}
		case RatingAsk_Score:
		{
			if (!ok)
			{
				Rating_PrintUnavailable(client);
			}
			else
			{
				Rating_PrintScore(client, "", status);
			}
		}
	}
}

static void Rating_PrintUnavailable(int client)
{
	Titan_PrintToChat(client, "Map ratings are unavailable right now. Try again in a minute.");
}

static void Rating_PrintTooEarly(int client, int minutes)
{
	if (minutes < 1)
	{
		minutes = 1;
	}
	Titan_PrintToChat(client, "Play %d more minute%s on %s to rate it.", minutes, minutes == 1 ? "" : "s", g_sMap);
}

static void Rating_PrintScore(int client, const char[] prefix, RatingStatus status)
{
	if (status.count == 0)
	{
		Titan_PrintToChat(client, "%s%s is not rated yet.", prefix, g_sMap);
		return;
	}
	Titan_PrintToChat(client, "%s%s is rated %.1f by %d player%s.", prefix, g_sMap, status.average, status.count,
		status.count == 1 ? "" : "s");
}

/** The question that opens by itself at round end: key 7 or 0, because 1 to 6 are weapon keys (#3931). */
static void Rating_ShowAsk(int client)
{
	Panel panel = new Panel();
	char title[192];
	FormatEx(title, sizeof(title), "How do you like %s?", g_sMap);
	Titan_PanelTitle(panel, title);
	panel.DrawText(" ");
	panel.CurrentKey = RATING_KEY_ASK;
	panel.DrawItem("Rate it, or never ask again");
	TitanMenu_PageEnd(panel, false, false);
	panel.Send(client, Panel_RatingAsk, RATING_MENU_SECONDS);
	delete panel;
}

public int Panel_RatingAsk(Menu menu, MenuAction action, int client, int key)
{
	if (action == MenuAction_Select && key == RATING_KEY_ASK && Maps_IsTracked(client) && g_bMapValid)
	{
		Rating_ShowMenu(client, 0);
	}
	return 0;
}

/** givenStars: the player's current stars (0 = none), shown under the title. */
void Rating_ShowMenu(int client, int givenStars)
{
	Panel panel = new Panel();
	char title[192];
	if (givenStars > 0)
	{
		Format(title, sizeof(title), "Rate %s\nYou gave it %d star%s\n \n", g_sMap, givenStars, givenStars == 1 ? "" : "s");
	}
	else
	{
		Format(title, sizeof(title), "Rate %s\n \n", g_sMap);
	}
	Titan_PanelTitle(panel, title);
	for (int i = 0; i < sizeof(g_sRatingLines); i++)
	{
		panel.DrawItem(g_sRatingLines[i]);
	}
	panel.CurrentKey = RATING_KEY_LATER;
	panel.DrawItem("Ask me later");
	panel.DrawItem("Never ask for this map"); // RATING_KEY_NEVER
	TitanMenu_PageEnd(panel, false, false);
	panel.Send(client, Panel_Rating, RATING_MENU_SECONDS);
	delete panel;
}

public int Panel_Rating(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Maps_IsTracked(client) || !g_bMapValid)
	{
		return 0;
	}
	if (key >= 1 && key <= sizeof(g_sRatingLines))
	{
		// Key 1 is 5 stars, key 5 is 1 star.
		Api_RatingVote(client, 6 - key);
	}
	else if (key == RATING_KEY_LATER)
	{
		Api_RatingPrompt(client, false);
		Titan_PrintToChat(client, "We will ask you again next time you play %s.", g_sMap);
	}
	else if (key == RATING_KEY_NEVER)
	{
		Api_RatingPrompt(client, true);
		Titan_PrintToChat(client, "We will not ask you to rate %s again. Type !rate to rate it any time.", g_sMap);
	}
	return 0;
}

/** The server's answer to a vote (`maps.rate` result, api.sp). */
void Rating_OnVoteResult(int client, bool ok, const char[] outcome, RatingStatus answer)
{
	if (!Maps_IsHuman(client))
	{
		return;
	}
	if (!ok)
	{
		Titan_PrintToChat(client, "Your rating could not be saved. Try !rate again in a minute.");
	}
	else if (StrEqual(outcome, "rated"))
	{
		Rating_PrintScore(client, "Thanks. ", answer);
		Titan_PrintToChat(client, "Tell staff more about the map with !feedback.");
	}
	else if (StrEqual(outcome, "too-early"))
	{
		Rating_PrintTooEarly(client, answer.minutesToRate);
	}
	else
	{
		Titan_PrintToChat(client, "Map ratings only count on official Titan servers.");
	}
}

public Action Command_Rate(int client, int args)
{
	if (!Maps_IsHuman(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Players rate the map in the game.");
		return Plugin_Handled;
	}
	if (!g_bMapValid || !Maps_IsTracked(client))
	{
		Rating_PrintUnavailable(client);
		return Plugin_Handled;
	}
	Api_RatingStatus(client, RatingAsk_Rate);
	return Plugin_Handled;
}

public Action Command_Rating(int client, int args)
{
	if (!Maps_IsHuman(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Players see the map's rating in the game.");
		return Plugin_Handled;
	}
	if (!g_bMapValid || !Maps_IsTracked(client))
	{
		Rating_PrintUnavailable(client);
		return Plugin_Handled;
	}
	Api_RatingStatus(client, RatingAsk_Score);
	return Plugin_Handled;
}
