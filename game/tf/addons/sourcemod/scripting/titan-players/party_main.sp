// titan-players: the menu of `!party` itself (#2202), drawn from the last answer
// (party_menu.sp). An empty line between every part.

void PartyMenu_Main(int client)
{
	JSONObject state = PartyMenu_State(client);
	if (state == null)
	{
		PartyMenu_Open(client);
		return;
	}
	char title[384];
	JSONObject party = PartyMenu_Party(client);
	Menu menu = new Menu(Menu_Party, MENU_ACTIONS_DEFAULT);
	PartyMenu_AddGo(menu, state);
	if (party == null)
	{
		strcopy(title, sizeof(title), "You are in no party.");
		PartyMenu_AddInvites(menu, state);
		menu.AddItem("start", "Start a party");
	}
	else
	{
		PartyMenu_About(party, title, sizeof(title));
	}
	bool waits = PartyMenu_AddPlay(state, title, sizeof(title));
	if (party != null)
	{
		PartyMenu_AddParty(client, menu, party, waits);
	}
	else if (waits)
	{
		menu.AddItem("stop", "Stop waiting");
	}
	menu.AddItem("wants", "Who wants to play what");
	if (party != null)
	{
		PartyMenu_AddInvites(menu, state);
		menu.AddItem("leave", "Leave the party");
	}
	delete party;
	Titan_MenuTitle(menu, "%s\n \n%s", PARTY_PATH, title);
	Titan_FitMenu(menu, "party");
	menu.Display(client, MENU_TIME_FOREVER);
}

/** What the party plays and how many are in it and ready. */
static void PartyMenu_About(JSONObject party, char[] out, int maxlen)
{
	char title[PARTY_TITLE_LEN], plays[PARTY_TITLE_LEN + 16];
	PartyMenu_Text(party, "title", title, sizeof(title));
	FormatEx(plays, sizeof(plays), "Plays: %s", title[0] != '\0' ? title : "nothing picked yet");
	Titan_WrapText(plays, plays, sizeof(plays), TITAN_MENU_WIDTH);
	JSONArray members = view_as<JSONArray>(party.Get("members"));
	int ready = 0;
	for (int i = 0; i < members.Length; i++)
	{
		JSONObject member = view_as<JSONObject>(members.Get(i));
		ready += member.GetBool("ready") ? 1 : 0;
		delete member;
	}
	FormatEx(out, maxlen, "%s\nPlayers: %d/%d, %d ready", plays, members.Length, party.GetInt("size"), ready);
	delete members;
}

/** Where the queue or Challenge now stands, as a part of the title. True while they wait for a server. */
static bool PartyMenu_AddPlay(JSONObject state, char[] title, int maxlen)
{
	char kind[16], text[192], name[PARTY_TITLE_LEN], line[320];
	JSONObject play = view_as<JSONObject>(state.Get("play"));
	play.GetString("kind", kind, sizeof(kind));
	PartyMenu_Text(play, "text", text, sizeof(text));
	PartyMenu_Text(play, "title", name, sizeof(name));
	delete play;
	if (StrEqual(kind, "none"))
	{
		return false;
	}
	FormatEx(line, sizeof(line), "%s: %s", StrEqual(kind, "queue") ? "Queue" : "Challenge now", name);
	Titan_WrapText(line, line, sizeof(line), TITAN_MENU_WIDTH);
	Titan_WrapText(text, text, sizeof(text), TITAN_MENU_WIDTH);
	Format(title, maxlen, "%s\n \n%s\n%s", title, line, text);
	return true;
}

static void PartyMenu_AddGo(Menu menu, JSONObject state)
{
	if (state.IsNull("go"))
	{
		return;
	}
	char name[PARTY_NAME_LEN], label[PARTY_ROW_LEN], row[PARTY_ROW_LEN];
	JSONObject go = view_as<JSONObject>(state.Get("go"));
	PartyMenu_Text(go, "name", name, sizeof(name));
	delete go;
	FormatEx(label, sizeof(label), "Go to %s", name);
	TitanMenu_Fit(row, sizeof(row), label);
	menu.AddItem("go", row);
}

static void PartyMenu_AddInvites(Menu menu, JSONObject state)
{
	JSONArray invites = view_as<JSONArray>(state.Get("invites"));
	int count = invites.Length;
	delete invites;
	if (count > 0)
	{
		char row[48];
		FormatEx(row, sizeof(row), "Invites for you (%d)", count);
		menu.AddItem("invites", row);
	}
}

/** The rows of a player in a party; the leader has more of them. */
static void PartyMenu_AddParty(int client, Menu menu, JSONObject party, bool waits)
{
	char row[64], steamId[24], id[24];
	TitanAPI_GetSteamId64(client, steamId, sizeof(steamId));
	bool leading = party.GetBool("leading");
	bool ready = false;
	JSONArray members = view_as<JSONArray>(party.Get("members"));
	int count = members.Length;
	for (int i = 0; i < count; i++)
	{
		JSONObject member = view_as<JSONObject>(members.Get(i));
		member.GetString("steamId", id, sizeof(id));
		if (StrEqual(id, steamId))
		{
			ready = member.GetBool("ready");
		}
		delete member;
	}
	delete members;
	if (ready)
	{
		menu.AddItem("unready", "I am not ready");
	}
	else
	{
		menu.AddItem("ready", "I am ready");
	}
	if (waits)
	{
		menu.AddItem("stop", "Stop waiting");
	}
	else if (leading && !party.IsNull("target"))
	{
		menu.AddItem("play", party.GetBool("challenge") ? "Challenge now" : "Queue");
	}
	if (leading)
	{
		menu.AddItem("pick", "Pick what you play");
		JSONArray requests = view_as<JSONArray>(party.Get("requests"));
		if (requests.Length > 0)
		{
			FormatEx(row, sizeof(row), "Who wants to join (%d)", requests.Length);
			menu.AddItem("requests", row);
		}
		delete requests;
	}
	FormatEx(row, sizeof(row), "Players (%d)", count);
	menu.AddItem("players", row);
	menu.AddItem("invite", "Invite a player here");
	if (CommandExists("sm_pc"))
	{
		int unread = party.GetInt("unread");
		if (unread > 0)
		{
			FormatEx(row, sizeof(row), "Party chat (%d new)", unread);
		}
		else
		{
			strcopy(row, sizeof(row), "Party chat");
		}
		menu.AddItem("chat", row);
	}
}

public int Menu_Party(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select || !Players_IsHuman(client))
	{
		return 0;
	}
	char info[16];
	menu.GetItem(item, info, sizeof(info));
	if (StrEqual(info, "go"))
	{
		PartyReady_Go(client);
	}
	else if (StrEqual(info, "invites"))
	{
		PartyMenu_ShowInvites(client);
	}
	else if (StrEqual(info, "players"))
	{
		PartyMenu_ShowPlayers(client);
	}
	else if (StrEqual(info, "requests"))
	{
		PartyMenu_ShowRequests(client);
	}
	else if (StrEqual(info, "invite"))
	{
		PartyMenu_ShowHere(client);
	}
	else if (StrEqual(info, "pick"))
	{
		PartyMenu_ShowPick(client);
	}
	else if (StrEqual(info, "chat"))
	{
		FakeClientCommand(client, "sm_pc");
	}
	else if (StrEqual(info, "wants"))
	{
		PartyWants_Open(client);
	}
	else if (StrEqual(info, "leave"))
	{
		PartyMenu_ShowLeave(client);
	}
	else
	{
		// start, ready, unready, play and stop: the API's own words.
		PartyMenu_Press(client, info, "", "", PartyScreen_Main);
	}
	return 0;
}

static void PartyMenu_ShowLeave(int client)
{
	Menu menu = new Menu(Menu_PartyLeave, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%s -> Leave\n \nLeave the party?", PARTY_PATH);
	menu.AddItem("yes", "Leave the party");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_PartyLeave(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Players_IsHuman(client))
	{
		PartyMenu_Main(client);
	}
	else if (action == MenuAction_Select && Players_IsHuman(client))
	{
		PartyMenu_Press(client, "leave", "", "", PartyScreen_Main);
	}
	return 0;
}
