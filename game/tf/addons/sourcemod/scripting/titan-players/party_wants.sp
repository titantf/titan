// titan-players: `!wants` (titantf/titan#2202), who wants to play what: the list
// of titan.tf/servers in its order, with "me too", off the list, the party of a
// row, and for a leader "my party plays this". `!wants <words>` keeps the rows
// with these words. GET /players/:id/party/wants; a press goes through party_menu.sp.

#define PARTY_WANTS_PATH "Who wants to play what"
#define PARTY_QUERY_LEN 64

static JSONObject s_Wants[MAXPLAYERS + 1];  // the last answer
static int s_iWantsRequest[MAXPLAYERS + 1]; // its number: an older answer is dropped
static int s_iWantsFirst[MAXPLAYERS + 1];   // first row of the page they were on
static char s_sWantsQuery[MAXPLAYERS + 1][PARTY_QUERY_LEN];

void PartyWants_Init()
{
	RegConsoleCmd("sm_wants", Command_Wants, "Who wants to play what: join in, or find it by name: sm_wants [words]");
}

void PartyWants_OnDisconnect(int client)
{
	delete s_Wants[client];
	s_iWantsFirst[client] = 0;
	s_sWantsQuery[client][0] = '\0';
}

public Action Command_Wants(int client, int args)
{
	if (Players_IsHuman(client))
	{
		Lists_Typed(args, s_sWantsQuery[client], sizeof(s_sWantsQuery[]));
		s_iWantsFirst[client] = 0;
		PartyWants_Load(client, 0);
	}
	return Plugin_Handled;
}

/** The whole list, from the page they were on. */
void PartyWants_Open(int client)
{
	s_sWantsQuery[client][0] = '\0';
	PartyWants_Load(client, 0);
}

/* ---------------------------------- load ----------------------------------- */

/** Also "Retry" of the loading panel. */
static void PartyWants_Load(int client, any data)
{
	char steamId[24], path[64];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	Titan_ShowLoading(client, "Loading who wants to play");
	Titan_LoadingRetry(client, PartyWants_Load);
	s_iWantsRequest[client] = (s_iWantsRequest[client] + 1) & 0x7FFF;
	FormatEx(path, sizeof(path), "/players/%s/party/wants", steamId);
	TitanAPI_Get(path, null, PartyWants_OnLoaded, GetClientUserId(client) | (s_iWantsRequest[client] << 16));
}

public void PartyWants_OnLoaded(int status, JSON body, const char[] error, any data)
{
	int asked = data;
	int client = GetClientOfUserId(asked & 0xFFFF);
	if (!Players_IsHuman(client) || (asked >>> 16) != s_iWantsRequest[client] || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, "The list did not load.");
		return;
	}
	delete s_Wants[client];
	s_Wants[client] = view_as<JSONObject>(CloneHandle(body)); // `body` is only valid during the callback
	PartyWants_Show(client);
}

/* ---------------------------------- list ----------------------------------- */

static void PartyWants_Show(int client)
{
	if (s_Wants[client] == null)
	{
		PartyWants_Load(client, 0);
		return;
	}
	char title[PARTY_TITLE_LEN], number[16], how[16], shown[PARTY_ROW_LEN], row[PARTY_ROW_LEN], info[8];
	Menu menu = new Menu(Menu_PartyWants, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	JSONArray items = view_as<JSONArray>(s_Wants[client].Get("items"));
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		PartyMenu_Text(item, "title", title, sizeof(title));
		PartyMenu_Text(item, "on", how, sizeof(how));
		Party_Count(number, sizeof(number), item.GetInt("count"), item.GetInt("needed"));
		delete item;
		if (s_sWantsQuery[client][0] != '\0' && StrContains(title, s_sWantsQuery[client], false) < 0)
		{
			continue;
		}
		// "+": they take part already.
		TitanMenu_Fit(shown, sizeof(shown), title, TITAN_MENU_WIDTH - 5 - strlen(number));
		FormatEx(row, sizeof(row), "%s%s (%s)", how[0] != '\0' ? "+ " : "", shown, number);
		IntToString(i, info, sizeof(info));
		menu.AddItem(info, row);
	}
	delete items;
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", s_sWantsQuery[client][0] != '\0' ? "Nothing with that name" : "Nobody asked for anything yet", ITEMDRAW_DISABLED);
	}
	Titan_MenuTitle(menu, "%s\n \nPick one to join in.", PARTY_WANTS_PATH);
	menu.ExitBackButton = true;
	Titan_FitMenu(menu, "party-wants");
	if (s_iWantsFirst[client] >= menu.ItemCount)
	{
		s_iWantsFirst[client] = 0;
	}
	menu.DisplayAt(client, s_iWantsFirst[client], MENU_TIME_FOREVER);
}

public int Menu_PartyWants(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Players_IsHuman(client))
	{
		s_iWantsFirst[client] = 0;
		PartyMenu_Open(client);
	}
	else if (action == MenuAction_Select && Players_IsHuman(client))
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		s_iWantsFirst[client] = menu.Selection;
		PartyWants_ShowOne(client, StringToInt(info));
	}
	return 0;
}

/* ---------------------------------- a row ---------------------------------- */

static JSONObject PartyWants_At(int client, int index)
{
	JSONArray items = s_Wants[client] != null ? view_as<JSONArray>(s_Wants[client].Get("items")) : null;
	JSONObject item = items != null && index >= 0 && index < items.Length ? view_as<JSONObject>(items.Get(index)) : null;
	delete items;
	return item;
}

static void PartyWants_ShowOne(int client, int index)
{
	JSONObject item = PartyWants_At(client, index);
	if (item == null)
	{
		PartyWants_Show(client);
		return;
	}
	char title[PARTY_TITLE_LEN], note[128], how[16], mine[64], number[16], row[64], info[16];
	PartyMenu_Text(item, "title", title, sizeof(title));
	PartyMenu_Text(item, "note", note, sizeof(note));
	PartyMenu_Text(item, "on", how, sizeof(how));
	Party_On(mine, sizeof(mine), how);
	Party_Count(number, sizeof(number), item.GetInt("count"), item.GetInt("needed"));
	Titan_WrapText(title, title, sizeof(title), TITAN_MENU_WIDTH);
	Titan_WrapText(note, note, sizeof(note), TITAN_MENU_WIDTH);

	Menu menu = new Menu(Menu_PartyWant, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%s\n \n%s%s%s\n \nPlayers: %s%s%s", PARTY_WANTS_PATH, title, note[0] != '\0' ? "\n" : "", note,
		number, mine[0] != '\0' ? "\n" : "", mine);
	if (item.GetBool("mine"))
	{
		FormatEx(info, sizeof(info), "u%d", index);
		menu.AddItem(info, "Off the list");
	}
	else if (how[0] == '\0')
	{
		FormatEx(info, sizeof(info), "w%d", index);
		menu.AddItem(info, "Me too");
	}
	if (!item.IsNull("party"))
	{
		char mode[16];
		JSONObject party = view_as<JSONObject>(item.Get("party"));
		party.GetString("joinMode", mode, sizeof(mode));
		bool asked = party.GetBool("asked");
		Party_JoinRow(row, sizeof(row), StrEqual(mode, "ask"), party.GetInt("count"), party.GetInt("size"));
		delete party;
		FormatEx(info, sizeof(info), "j%d", index);
		menu.AddItem(info, asked ? "You asked to join" : row, asked ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	if (s_Wants[client].GetBool("leading") && !StrEqual(how, "party"))
	{
		FormatEx(info, sizeof(info), "p%d", index);
		menu.AddItem(info, "My party plays this");
	}
	delete item;
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "Your party", ITEMDRAW_DEFAULT);
	}
	menu.ExitBackButton = true;
	Titan_FitMenu(menu, "party-want");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_PartyWant(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Players_IsHuman(client))
	{
		PartyWants_Show(client);
		return 0;
	}
	if (action != MenuAction_Select || !Players_IsHuman(client))
	{
		return 0;
	}
	char info[16];
	menu.GetItem(item, info, sizeof(info));
	if (info[0] == '\0')
	{
		PartyMenu_Open(client);
		return 0;
	}
	JSONObject want = PartyWants_At(client, StringToInt(info[1]));
	if (want == null)
	{
		PartyWants_Show(client);
		return 0;
	}
	char target[PARTY_TARGET_LEN], partyId[32];
	want.GetString("target", target, sizeof(target));
	if (info[0] == 'j' && !want.IsNull("party"))
	{
		JSONObject party = view_as<JSONObject>(want.Get("party"));
		party.GetString("id", partyId, sizeof(partyId));
		delete party;
	}
	delete want;
	switch (info[0])
	{
		case 'j': PartyMenu_Press(client, "join", "partyId", partyId, PartyScreen_Main);
		case 'p': PartyMenu_Press(client, "pick", "target", target, PartyScreen_Main);
		case 'u': PartyMenu_Press(client, "unwant", "target", target, PartyScreen_Wants);
		default: PartyMenu_Press(client, "want", "target", target, PartyScreen_Wants);
	}
	return 0;
}
