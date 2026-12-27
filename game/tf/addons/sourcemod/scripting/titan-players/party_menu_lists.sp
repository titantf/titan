// titan-players: the lists under `!party` (#2202): the players of the party, who
// asked to join, the invites for the player, who of this server to invite, and
// what the party plays. Drawn from the last answer (party_menu.sp).

/** Room for a "+7656..." or "-<party id>" row. */
#define PARTY_INFO_LEN 40

static void PartyMenu_Display(int client, Menu menu, const char[] key)
{
	menu.ExitBackButton = true;
	Titan_FitMenu(menu, key);
	menu.Display(client, MENU_TIME_FOREVER);
}

/** Closed or Back: true when that was handled here. */
static bool PartyMenu_Left(Menu menu, MenuAction action, int client, int item, PartyScreen back)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return true;
	}
	if (!Players_IsHuman(client) || (action != MenuAction_Select && action != MenuAction_Cancel))
	{
		return true;
	}
	if (action == MenuAction_Select)
	{
		return false;
	}
	if (item == MenuCancel_ExitBack)
	{
		switch (back)
		{
			case PartyScreen_Players: PartyMenu_ShowPlayers(client);
			case PartyScreen_Requests: PartyMenu_ShowRequests(client);
			case PartyScreen_Invites: PartyMenu_ShowInvites(client);
			default: PartyMenu_Main(client);
		}
	}
	return true;
}

/**
 * The entry of `list` with `key` = `value`, null when it is gone since. The
 * caller deletes it.
 */
static JSONObject PartyMenu_Find(JSONArray list, const char[] key, const char[] value)
{
	char found[32];
	for (int i = 0; i < list.Length; i++)
	{
		JSONObject entry = view_as<JSONObject>(list.Get(i));
		entry.GetString(key, found, sizeof(found));
		if (StrEqual(found, value))
		{
			return entry;
		}
		delete entry;
	}
	return null;
}

/* --------------------------------- players --------------------------------- */

void PartyMenu_ShowPlayers(int client)
{
	JSONObject party = PartyMenu_Party(client);
	if (party == null)
	{
		PartyMenu_Main(client);
		return;
	}
	char me[24], steamId[24], name[PARTY_NAME_LEN], leader[PARTY_NAME_LEN], server[PARTY_NAME_LEN], note[64], shown[PARTY_NAME_LEN], row[PARTY_ROW_LEN];
	leader[0] = '\0';
	TitanAPI_GetSteamId64(client, me, sizeof(me));
	bool leading = party.GetBool("leading");
	JSONArray members = view_as<JSONArray>(party.Get("members"));
	Menu menu = new Menu(Menu_PartyPlayers, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	for (int i = 0; i < members.Length; i++)
	{
		JSONObject member = view_as<JSONObject>(members.Get(i));
		member.GetString("steamId", steamId, sizeof(steamId));
		PartyMenu_Text(member, "name", name, sizeof(name));
		PartyMenu_Text(member, "server", server, sizeof(server));
		Party_MemberNote(note, sizeof(note), member.GetBool("ready"), member.GetBool("away"), member.GetBool("here"), server);
		if (member.GetBool("leader"))
		{
			strcopy(leader, sizeof(leader), name);
		}
		delete member;
		TitanMenu_Fit(shown, sizeof(shown), name, TITAN_MENU_WIDTH - 2 - strlen(note));
		FormatEx(row, sizeof(row), "%s: %s", shown, note);
		menu.AddItem(steamId, row, leading && !StrEqual(steamId, me) ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	}
	delete members;
	delete party;
	Titan_MenuTitle(menu, "%s -> Players\n \nLeader: %s", PARTY_PATH, leader);
	PartyMenu_Display(client, menu, "party-players");
}

public int Menu_PartyPlayers(Menu menu, MenuAction action, int client, int item)
{
	if (!PartyMenu_Left(menu, action, client, item, PartyScreen_Main))
	{
		char steamId[PARTY_INFO_LEN];
		menu.GetItem(item, steamId, sizeof(steamId));
		PartyMenu_ShowPlayer(client, steamId);
	}
	return 0;
}

/** One member, for the leader. */
static void PartyMenu_ShowPlayer(int client, const char[] steamId)
{
	JSONObject party = PartyMenu_Party(client);
	if (party == null)
	{
		PartyMenu_Main(client);
		return;
	}
	JSONArray members = view_as<JSONArray>(party.Get("members"));
	JSONObject member = PartyMenu_Find(members, "steamId", steamId);
	delete members;
	delete party;
	if (member == null)
	{
		PartyMenu_ShowPlayers(client);
		return;
	}
	char name[PARTY_NAME_LEN], server[PARTY_NAME_LEN], info[PARTY_INFO_LEN];
	PartyMenu_Text(member, "name", name, sizeof(name));
	PartyMenu_Text(member, "server", server, sizeof(server));
	Menu menu = new Menu(Menu_PartyPlayer, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%s -> %s\n \n%s%s%s", PARTY_PATH, name, member.GetBool("ready") ? "Ready" : "Not ready",
		server[0] != '\0' ? "\nPlays on " : "", server);
	delete member;
	FormatEx(info, sizeof(info), "+%s", steamId);
	menu.AddItem(info, "Make them the leader");
	FormatEx(info, sizeof(info), "-%s", steamId);
	menu.AddItem(info, "Take them out");
	PartyMenu_Display(client, menu, "party-player");
}

public int Menu_PartyPlayer(Menu menu, MenuAction action, int client, int item)
{
	if (!PartyMenu_Left(menu, action, client, item, PartyScreen_Players))
	{
		char info[PARTY_INFO_LEN];
		menu.GetItem(item, info, sizeof(info));
		PartyMenu_Press(client, info[0] == '+' ? "lead" : "remove", "steamId", info[1], PartyScreen_Players);
	}
	return 0;
}

/* --------------------------------- requests -------------------------------- */

void PartyMenu_ShowRequests(int client)
{
	JSONObject party = PartyMenu_Party(client);
	JSONArray requests = party != null ? view_as<JSONArray>(party.Get("requests")) : null;
	delete party;
	if (requests == null || requests.Length == 0)
	{
		delete requests;
		PartyMenu_Main(client);
		return;
	}
	char steamId[24], name[PARTY_NAME_LEN], row[PARTY_ROW_LEN];
	Menu menu = new Menu(Menu_PartyRequests, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%s -> Who wants to join", PARTY_PATH);
	for (int i = 0; i < requests.Length; i++)
	{
		JSONObject person = view_as<JSONObject>(requests.Get(i));
		person.GetString("steamId", steamId, sizeof(steamId));
		PartyMenu_Text(person, "name", name, sizeof(name));
		delete person;
		TitanMenu_Fit(row, sizeof(row), name);
		menu.AddItem(steamId, row);
	}
	delete requests;
	PartyMenu_Display(client, menu, "party-requests");
}

public int Menu_PartyRequests(Menu menu, MenuAction action, int client, int item)
{
	if (PartyMenu_Left(menu, action, client, item, PartyScreen_Main))
	{
		return 0;
	}
	char steamId[24], name[PARTY_ROW_LEN], info[PARTY_INFO_LEN];
	int style;
	menu.GetItem(item, steamId, sizeof(steamId), style, name, sizeof(name));
	Menu ask = new Menu(Menu_PartyRequest, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(ask, "%s -> Who wants to join\n \n%s", PARTY_PATH, name);
	FormatEx(info, sizeof(info), "+%s", steamId);
	ask.AddItem(info, "Let them in");
	FormatEx(info, sizeof(info), "-%s", steamId);
	ask.AddItem(info, "Say no");
	PartyMenu_Display(client, ask, "party-request");
	return 0;
}

public int Menu_PartyRequest(Menu menu, MenuAction action, int client, int item)
{
	if (!PartyMenu_Left(menu, action, client, item, PartyScreen_Requests))
	{
		char info[PARTY_INFO_LEN];
		menu.GetItem(item, info, sizeof(info));
		PartyMenu_Press(client, info[0] == '+' ? "accept" : "refuse", "steamId", info[1], PartyScreen_Requests);
	}
	return 0;
}

/* --------------------------------- invites --------------------------------- */

void PartyMenu_ShowInvites(int client)
{
	JSONObject state = PartyMenu_State(client);
	JSONArray invites = state != null ? view_as<JSONArray>(state.Get("invites")) : null;
	if (invites == null || invites.Length == 0)
	{
		delete invites;
		PartyMenu_Main(client);
		return;
	}
	char id[32], from[PARTY_NAME_LEN], title[PARTY_TITLE_LEN], label[PARTY_ROW_LEN + 8], row[PARTY_ROW_LEN];
	Menu menu = new Menu(Menu_PartyInvites, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%s -> Invites for you", PARTY_PATH);
	for (int i = 0; i < invites.Length; i++)
	{
		JSONObject invite = view_as<JSONObject>(invites.Get(i));
		invite.GetString("id", id, sizeof(id));
		PartyMenu_Text(invite, "from", from, sizeof(from));
		PartyMenu_Text(invite, "title", title, sizeof(title));
		delete invite;
		FormatEx(label, sizeof(label), "%s%s%s", from, title[0] != '\0' ? ": " : "", title);
		TitanMenu_Fit(row, sizeof(row), label);
		menu.AddItem(id, row);
	}
	delete invites;
	PartyMenu_Display(client, menu, "party-invites");
}

public int Menu_PartyInvites(Menu menu, MenuAction action, int client, int item)
{
	if (!PartyMenu_Left(menu, action, client, item, PartyScreen_Main))
	{
		char id[PARTY_INFO_LEN];
		menu.GetItem(item, id, sizeof(id));
		PartyMenu_ShowInvite(client, id);
	}
	return 0;
}

static void PartyMenu_ShowInvite(int client, const char[] id)
{
	JSONObject state = PartyMenu_State(client);
	JSONArray invites = state != null ? view_as<JSONArray>(state.Get("invites")) : null;
	JSONObject invite = invites != null ? PartyMenu_Find(invites, "id", id) : null;
	delete invites;
	if (invite == null)
	{
		PartyMenu_Main(client);
		return;
	}
	char from[PARTY_NAME_LEN], title[PARTY_TITLE_LEN], plays[PARTY_TITLE_LEN + 16], info[PARTY_INFO_LEN];
	PartyMenu_Text(invite, "from", from, sizeof(from));
	PartyMenu_Text(invite, "title", title, sizeof(title));
	FormatEx(plays, sizeof(plays), "Plays: %s", title[0] != '\0' ? title : "nothing picked yet");
	Titan_WrapText(plays, plays, sizeof(plays), TITAN_MENU_WIDTH);
	Menu menu = new Menu(Menu_PartyInvite, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%s -> Invites for you\n \n%s invited you.\n \n%s\nPlayers: %d/%d", PARTY_PATH, from, plays,
		invite.GetInt("count"), invite.GetInt("size"));
	delete invite;
	FormatEx(info, sizeof(info), "+%s", id);
	menu.AddItem(info, "Join");
	FormatEx(info, sizeof(info), "-%s", id);
	menu.AddItem(info, "Say no");
	PartyMenu_Display(client, menu, "party-invite");
}

public int Menu_PartyInvite(Menu menu, MenuAction action, int client, int item)
{
	if (!PartyMenu_Left(menu, action, client, item, PartyScreen_Invites))
	{
		char info[PARTY_INFO_LEN];
		menu.GetItem(item, info, sizeof(info));
		bool join = info[0] == '+';
		PartyMenu_Press(client, join ? "join" : "decline", "partyId", info[1], join ? PartyScreen_Main : PartyScreen_Invites);
	}
	return 0;
}

/* --------------------------- players on this server ------------------------ */

void PartyMenu_ShowHere(int client)
{
	JSONObject party = PartyMenu_Party(client);
	if (party == null)
	{
		PartyMenu_Main(client);
		return;
	}
	char steamId[24], name[PARTY_NAME_LEN], row[PARTY_ROW_LEN];
	JSONArray members = view_as<JSONArray>(party.Get("members"));
	delete party;
	Menu menu = new Menu(Menu_PartyHere, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%s -> Invite a player here", PARTY_PATH);
	for (int other = 1; other <= MaxClients; other++)
	{
		if (other == client || !Players_IsHuman(other) || !TitanAPI_GetSteamId64(other, steamId, sizeof(steamId)))
		{
			continue;
		}
		JSONObject member = PartyMenu_Find(members, "steamId", steamId);
		if (member != null)
		{
			delete member;
			continue;
		}
		GetClientName(other, name, sizeof(name));
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanMenu_Fit(row, sizeof(row), name);
		menu.AddItem(steamId, row);
	}
	delete members;
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "Nobody else is here", ITEMDRAW_DISABLED);
	}
	PartyMenu_Display(client, menu, "party-here");
}

public int Menu_PartyHere(Menu menu, MenuAction action, int client, int item)
{
	if (!PartyMenu_Left(menu, action, client, item, PartyScreen_Main))
	{
		char steamId[PARTY_INFO_LEN];
		menu.GetItem(item, steamId, sizeof(steamId));
		PartyMenu_Press(client, "invite", "steamId", steamId, PartyScreen_Main);
	}
	return 0;
}

/* ----------------------------- what it plays ------------------------------- */

void PartyMenu_ShowPick(int client)
{
	JSONObject state = PartyMenu_State(client);
	JSONObject party = PartyMenu_Party(client);
	if (party == null)
	{
		PartyMenu_Main(client);
		return;
	}
	char title[PARTY_TITLE_LEN], label[PARTY_ROW_LEN], row[PARTY_ROW_LEN];
	Menu menu = new Menu(Menu_PartyPick, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%s -> Pick what you play", PARTY_PATH);
	menu.AddItem("wants", "What players want to play");
	if (!state.IsNull("here"))
	{
		JSONObject here = view_as<JSONObject>(state.Get("here"));
		PartyMenu_Text(here, "title", title, sizeof(title));
		delete here;
		FormatEx(label, sizeof(label), "Now here: %s", title);
		TitanMenu_Fit(row, sizeof(row), label);
		menu.AddItem("here", row);
	}
	if (!party.IsNull("target"))
	{
		menu.AddItem("none", "Nothing for now");
	}
	delete party;
	PartyMenu_Display(client, menu, "party-pick");
}

public int Menu_PartyPick(Menu menu, MenuAction action, int client, int item)
{
	if (PartyMenu_Left(menu, action, client, item, PartyScreen_Main))
	{
		return 0;
	}
	char info[16];
	menu.GetItem(item, info, sizeof(info));
	JSONObject state = PartyMenu_State(client);
	if (StrEqual(info, "wants"))
	{
		PartyWants_Open(client);
	}
	else if (StrEqual(info, "none"))
	{
		PartyMenu_Press(client, "pick", "", "", PartyScreen_Main);
	}
	else if (state != null && !state.IsNull("here"))
	{
		char target[PARTY_TARGET_LEN];
		JSONObject here = view_as<JSONObject>(state.Get("here"));
		here.GetString("target", target, sizeof(target));
		delete here;
		PartyMenu_Press(client, "pick", "target", target, PartyScreen_Main);
	}
	return 0;
}
