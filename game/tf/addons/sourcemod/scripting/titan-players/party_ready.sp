// titan-players: the server a party or a queue waited for is ready (#2202). The
// website's services keep a place there and queue the `party.ready` notice
// (`GamePartyReadyNotice`: address, map, name, seconds, title) for every member
// who plays on one of our servers. A chat line, a sound and a menu with one key
// to go there: nobody is moved without pressing it, and `!party` has the same
// key while the place is kept.
//
// Neither the queue nor Challenge now has a job: they go on when somebody asks.
// On the website that is the open page; here this server asks for its players
// (POST /party/check), as often as the answer says.

/** Between two checks when the API does not say, and right after a press. */
#define PARTY_CHECK_SECONDS 60.0
#define PARTY_CHECK_SOON 8.0
#define PARTY_CHECK_MIN 5
#define PARTY_READY_SOUND "ui/quest_alert.wav"

static Handle s_hPartyCheck;
static int s_iPartyGo[MAXPLAYERS + 1]; // number of the last "is my place still there"

void PartyCheck_Init()
{
	PartyCheck_In(PARTY_CHECK_SECONDS);
}

/** Somebody here just asked for a server: look sooner. */
void PartyCheck_Soon()
{
	PartyCheck_In(PARTY_CHECK_SOON);
}

static void PartyCheck_In(float seconds)
{
	delete s_hPartyCheck;
	s_hPartyCheck = CreateTimer(seconds, Timer_PartyCheck);
}

public Action Timer_PartyCheck(Handle timer)
{
	s_hPartyCheck = null;
	// Also the wait after a check without an answer.
	PartyCheck_In(PARTY_CHECK_SECONDS);
	for (int client = 1; g_bApi && client <= MaxClients; client++)
	{
		if (Players_IsHuman(client))
		{
			JSONObject body = new JSONObject();
			TitanAPI_Post("/party/check", body, PartyCheck_OnAnswer);
			delete body;
			break;
		}
	}
	return Plugin_Stop;
}

public void PartyCheck_OnAnswer(int status, JSON body, const char[] error, any data)
{
	if (status != 200 || body == null)
	{
		return;
	}
	JSONObject answer = view_as<JSONObject>(body);
	int seconds = answer.GetInt("checkInSeconds");
	PartyCheck_In(float(seconds > PARTY_CHECK_MIN ? seconds : PARTY_CHECK_MIN));
	char steamId[24], text[256];
	JSONArray lines = view_as<JSONArray>(answer.Get("lines"));
	for (int i = 0; lines != null && i < lines.Length; i++)
	{
		JSONObject line = view_as<JSONObject>(lines.Get(i));
		line.GetString("steamId", steamId, sizeof(steamId));
		PartyMenu_Text(line, "text", text, sizeof(text));
		delete line;
		int client = TitanAPI_FindClientBySteamId64(steamId);
		if (Players_IsHuman(client) && text[0] != '\0')
		{
			Titan_PrintPlain(client, "%s", text);
		}
	}
	delete lines;
}

/* --------------------------------- notice ---------------------------------- */

void PartyReady_OnNotice(int client, JSONObject data)
{
	if (!Players_IsHuman(client) || data == null)
	{
		return;
	}
	char name[PARTY_NAME_LEN], map[64], title[PARTY_TITLE_LEN], left[32], wait[PARTY_TITLE_LEN + 8];
	PartyMenu_Text(data, "name", name, sizeof(name));
	PartyMenu_Text(data, "map", map, sizeof(map));
	PartyMenu_Text(data, "title", title, sizeof(title));
	Party_Left(left, sizeof(left), data.GetInt("seconds"));
	if (name[0] == '\0')
	{
		return;
	}
	Titan_PrintPlain(client, "Your server is ready: %s%s%s. Type %s!party%s to go there.", C_LIGHTYELLOW, name, C_WHITE, C_BLUE, C_WHITE);
	EmitSoundToClient(client, PARTY_READY_SOUND);

	Titan_WrapText(title, wait, sizeof(wait), TITAN_MENU_WIDTH);
	Titan_WrapText(name, name, sizeof(name), TITAN_MENU_WIDTH);
	Titan_ResetLoading(client);
	Menu menu = new Menu(Menu_PartyReady, MENU_ACTIONS_DEFAULT);
	Titan_MenuTitle(menu, "Your server is ready\n \n%s\n \n%s\nMap: %s\n \nWe keep your place for %s.", wait, name, map, left);
	Titan_MenuOffWeapons(menu);
	menu.AddItem("go", "Go there now");
	menu.AddItem("stop", "Not now, give up my place");
	Titan_FitMenu(menu, "party-ready");
	int seconds = data.GetInt("seconds");
	menu.Display(client, seconds > 0 ? seconds : 1);
}

public int Menu_PartyReady(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select && Players_IsHuman(client))
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "go"))
		{
			PartyReady_Go(client);
		}
		else
		{
			PartyMenu_Press(client, "stop", "", "", PartyScreen_Main);
		}
	}
	return 0;
}

/* ----------------------------------- go ------------------------------------ */

/** Ask whether the place is still theirs, then go. */
void PartyReady_Go(int client)
{
	PartyReady_Check(client, 0);
}

static void PartyReady_Check(int client, any data)
{
	char steamId[24], path[64];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	Titan_ShowLoading(client, "Taking you there");
	Titan_LoadingRetry(client, PartyReady_Check);
	s_iPartyGo[client] = (s_iPartyGo[client] + 1) & 0x7FFF;
	FormatEx(path, sizeof(path), "/players/%s/party", steamId);
	TitanAPI_Get(path, null, PartyReady_OnChecked, GetClientUserId(client) | (s_iPartyGo[client] << 16));
}

public void PartyReady_OnChecked(int status, JSON body, const char[] error, any data)
{
	int asked = data;
	int client = GetClientOfUserId(asked & 0xFFFF);
	// Cancel on the loading panel keeps them here.
	if (!Players_IsHuman(client) || (asked >>> 16) != s_iPartyGo[client] || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, "titan.tf did not answer.");
		return;
	}
	JSONObject state = view_as<JSONObject>(body);
	if (state.IsNull("go"))
	{
		Players_Reply(client, "That place is gone. Type %s!party%s to look for a server again.", C_BLUE, C_WHITE);
		return;
	}
	char name[PARTY_NAME_LEN], address[64];
	JSONObject go = view_as<JSONObject>(state.Get("go"));
	PartyMenu_Text(go, "name", name, sizeof(name));
	go.GetString("address", address, sizeof(address));
	delete go;
	Titan_ConnectTo(client, name, address);
}
