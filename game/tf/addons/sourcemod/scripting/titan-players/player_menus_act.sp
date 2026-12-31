// titan-players: what a pick in an in-game menu of titan.tf does (titantf/titan#1954):
// open a page, ask to confirm, take a line from chat, and send it. The pages
// themselves are in player_menus.sp.

/** Seconds a player has to type. */
#define PMENU_TYPE_SECONDS 90

static int s_iPicked[MAXPLAYERS + 1];        // the row on the confirm screen, or being typed for
static char s_sKey[MAXPLAYERS + 1][40];      // one per confirm: titan.tf never does the same one twice
static bool s_bSending[MAXPLAYERS + 1];
static bool s_bTyping[MAXPLAYERS + 1];

void PMenuAct_OnDisconnect(int client)
{
	s_bSending[client] = false;
	s_bTyping[client] = false;
}

void PMenu_Pick(int client, int index)
{
	if (index < 0 || index >= g_hPMenuRows[client].Length)
	{
		return;
	}
	PMenu_StopTyping(client); // a line typed for an earlier row is not for this one
	PMenuRow row;
	g_hPMenuRows[client].GetArray(index, row);
	s_iPicked[client] = index;
	if (StrEqual(row.kind, "page"))
	{
		PMenu_Push(client, row.id);
		PMenu_Ask(client);
	}
	else if (StrEqual(row.kind, "site"))
	{
		Pages_OpenPath(client, row.id);
		PMenu_Show(client);
	}
	else if (StrEqual(row.kind, "cmd"))
	{
		FakeClientCommand(client, "sm_%s", row.id);
	}
	else if (StrEqual(row.kind, "say"))
	{
		PMenu_Type(client, row);
	}
	else if (StrEqual(row.kind, "act"))
	{
		PMenu_NewKey(client);
		if (row.confirm[0] == '\0')
		{
			PMenu_Send(client, "");
		}
		else
		{
			PMenu_Confirm(client, row);
		}
	}
}

/* ---------------------------------- confirm -------------------------------- */

static void PMenu_Confirm(int client, PMenuRow row)
{
	char about[288];
	Titan_WrapText(row.confirm, about, sizeof(about));
	Menu menu = new Menu(Menu_PlayerMenuConfirm);
	Titan_MenuTitle(menu, "%s\n \n%s", g_sPMenuTitle[client], about);
	menu.AddItem("yes", row.yes);
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_PlayerMenuConfirm(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			PMenu_Send(client, "");
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				PMenu_Show(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

/* --------------------------------- chat text ------------------------------- */

/** Take the player's next chat line for `row`: titan-chat keeps it from everyone else. */
static void PMenu_Type(int client, PMenuRow row)
{
	if (!LibraryExists("titan-chat"))
	{
		Players_Reply(client, "Typing in chat is not available right now. Please try again later.");
		return;
	}
	if (!TitanChat_CaptureInput(client, PMenu_OnTyped, GetClientUserId(client), float(PMENU_TYPE_SECONDS)))
	{
		Players_Reply(client, "Another menu waits for your chat text. Finish that first.");
		return;
	}
	s_bTyping[client] = true;
	char about[288];
	Titan_WrapText(row.confirm, about, sizeof(about));
	Players_Reply(client, "Waiting for input... %s", row.confirm);
	Menu menu = new Menu(Menu_PlayerMenuTyping);
	Titan_MenuTitle(menu, "%s\n \n%s", g_sPMenuTitle[client], about);
	menu.AddItem("", "Cancel");
	menu.ExitBackButton = true;
	menu.Display(client, PMENU_TYPE_SECONDS);
}

public int Menu_PlayerMenuTyping(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			PMenu_StopTyping(client);
			PMenu_Show(client);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack || item == MenuCancel_Exit)
			{
				PMenu_StopTyping(client);
			}
			if (item == MenuCancel_ExitBack)
			{
				PMenu_Show(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

void PMenu_StopTyping(int client)
{
	if (s_bTyping[client])
	{
		s_bTyping[client] = false;
		TitanChat_CancelCapture(client);
	}
}

public void PMenu_OnTyped(int client, const char[] text, any userId)
{
	if (GetClientOfUserId(userId) != client || !s_bTyping[client] || g_hPMenuRows[client] == null)
	{
		return;
	}
	s_bTyping[client] = false;
	if (text[0] == '\0')
	{
		return; // nothing typed in time: the menu closes by itself
	}
	PMenu_NewKey(client);
	PMenu_Send(client, text);
}

/* ----------------------------------- act ----------------------------------- */

/** A random UUID (version 4). */
static void PMenu_NewKey(int client)
{
	FormatEx(s_sKey[client], sizeof(s_sKey[]), "%08x-%04x-4%03x-8%03x-%04x%08x",
		GetURandomInt(), GetURandomInt() & 0xFFFF, GetURandomInt() & 0xFFF,
		GetURandomInt() & 0xFFF, GetURandomInt() & 0xFFFF, GetURandomInt());
}

/** The picked row goes to titan.tf, which answers with a chat line and the page to show. */
static void PMenu_Send(int client, const char[] typed)
{
	if (s_bSending[client])
	{
		Players_Reply(client, "Your last pick is still on its way. Try again in a moment.");
		return;
	}
	char steamId[24];
	if (!g_bApi || GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available
		|| !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	PMenuRow row;
	PMenuPlace place;
	g_hPMenuRows[client].GetArray(s_iPicked[client], row);
	PMenu_Here(client, place);
	JSONObject body = new JSONObject();
	body.SetString("steamId", steamId);
	body.SetString("menu", g_PlayerMenus[g_iPMenu[client]].name);
	body.SetString("page", place.page);
	body.SetString("action", row.id);
	body.SetString("key", s_sKey[client]);
	body.SetString("text", typed);
	s_bSending[client] = true;
	Titan_ShowLoading(client, "Sending");
	TitanAPI_Post("/player-menu", body, PMenu_OnSent, GetClientUserId(client));
	delete body;
}

public void PMenu_OnSent(int status, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0)
	{
		return;
	}
	s_bSending[client] = false;
	bool wanted = Titan_HideLoading(client) && g_hPMenuPlaces[client] != null;
	if (status == 200 && body != null)
	{
		PMenu_Sent(client, view_as<JSONObject>(body), wanted);
		return;
	}
	char reason[192];
	PMenu_Reason(body, reason, sizeof(reason));
	LogMessage("menus: %L could not use %s (HTTP %d)", client, g_PlayerMenus[g_iPMenu[client]].name, status);
	if (status == 0 && StrEqual(error, "offline"))
	{
		Players_Reply(client, "titan.tf can not be reached now, so nothing was done. Please try again later.");
	}
	else if (status >= 400 && status < 500 && reason[0] != '\0')
	{
		Players_Reply(client, "%s", reason);
	}
	else
	{
		// titan.tf may have done it: the page shows what it has.
		Players_Reply(client, "titan.tf did not confirm it. Look at the menu to see if it worked.");
	}
	if (wanted)
	{
		PMenu_Ask(client);
	}
}

static void PMenu_Sent(int client, JSONObject answer, bool show)
{
	char message[256];
	if (answer.GetString("message", message, sizeof(message)) && message[0] != '\0')
	{
		TitanAPI_SanitizeRemoteText(message, sizeof(message));
		Players_Reply(client, "%s", message);
	}
	TitanAPI_RefreshPlayer(client, "wallet");
	JSONObject screen = view_as<JSONObject>(answer.Get("screen"));
	if (screen == null)
	{
		return;
	}
	if (show)
	{
		PMenu_Read(client, screen);
		PMenu_Show(client);
	}
	delete screen;
}

/** The server's reason in an error answer ({ error: { message } }), "" when none. */
static void PMenu_Reason(JSON body, char[] out, int maxlen)
{
	out[0] = '\0';
	if (body == null || !view_as<JSONObject>(body).HasKey("error"))
	{
		return;
	}
	JSONObject reason = view_as<JSONObject>(view_as<JSONObject>(body).Get("error"));
	if (reason == null)
	{
		return;
	}
	if (!reason.GetString("message", out, maxlen))
	{
		out[0] = '\0';
	}
	delete reason;
	TitanAPI_SanitizeRemoteText(out, maxlen);
}
