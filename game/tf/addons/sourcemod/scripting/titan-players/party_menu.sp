// titan-players: `!party` (titantf/titan#2202), the party of titan.tf/servers in
// game: who is in it, what it plays and where the queue stands, invites and join
// requests, and for its leader everything the website's page does. The API has
// every rule (services/game/players-chat/party); a press is one POST and its
// answer is the new state, so the menu always shows what is true now.
// party_main.sp draws the menu, party_menu_lists.sp the lists under it, party_wants.sp
// who wants to play what, party_ready.sp the server that is ready, and `!pc` (titan-chat) the chat.

#include <titan/menu>
#include <titan/common/wrap>

#define PARTY_PATH "Your party"

/** Which menu opens after an answer. */
enum PartyScreen
{
	PartyScreen_Main = 0,
	PartyScreen_Players,
	PartyScreen_Requests,
	PartyScreen_Invites,
	PartyScreen_Wants
}

static JSONObject s_Party[MAXPLAYERS + 1];     // the last answer
static int s_iPartyRequest[MAXPLAYERS + 1];    // its number: an older answer is dropped
static PartyScreen s_PartyNext[MAXPLAYERS + 1];
static char s_sPartyJoin[MAXPLAYERS + 1][32];  // the party asked for, for "leave yours first?"

void PartyMenu_Init()
{
	RegConsoleCmd("sm_party", Command_Party, "Your party: play together, invite players and get a server.");
	RegConsoleCmd("sm_parties", Command_Party, "Your party: play together, invite players and get a server.");
}

void PartyMenu_OnDisconnect(int client)
{
	delete s_Party[client];
	s_sPartyJoin[client][0] = '\0';
	s_PartyNext[client] = PartyScreen_Main;
}

public Action Command_Party(int client, int args)
{
	if (Players_IsHuman(client))
	{
		if (args > 0)
		{
			Players_Reply(client, "Write to your party with %s!pc <message>%s. Nobody else sees it.", C_BLUE, C_WHITE);
		}
		PartyMenu_Open(client);
	}
	return Plugin_Handled;
}

/** The last state, null before the first answer. Not a copy: do not delete it. */
JSONObject PartyMenu_State(int client)
{
	return s_Party[client];
}

/** The party in the last state, null for none. The caller deletes it. */
JSONObject PartyMenu_Party(int client)
{
	if (s_Party[client] == null || s_Party[client].IsNull("party"))
	{
		return null;
	}
	return view_as<JSONObject>(s_Party[client].Get("party"));
}

/** A text of the API, safe to show. */
void PartyMenu_Text(JSONObject from, const char[] key, char[] out, int maxlen)
{
	if (from.IsNull(key) || !from.GetString(key, out, maxlen))
	{
		out[0] = '\0';
		return;
	}
	TitanAPI_SanitizeRemoteText(out, maxlen);
}

/* ---------------------------------- load ----------------------------------- */

/** Read the party, then show it. */
void PartyMenu_Open(int client, PartyScreen next = PartyScreen_Main)
{
	PartyMenu_Load(client, next);
}

/** Also "Retry" of the loading panel. */
static void PartyMenu_Load(int client, any next)
{
	char steamId[24], path[64];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	Titan_ShowLoading(client, "Loading your party");
	Titan_LoadingRetry(client, PartyMenu_Load, next);
	s_PartyNext[client] = view_as<PartyScreen>(next);
	FormatEx(path, sizeof(path), "/players/%s/party", steamId);
	TitanAPI_Get(path, null, PartyMenu_OnLoaded, PartyMenu_Ask(client));
}

/** The number of a new request together with the userid, for its callback. */
static int PartyMenu_Ask(int client)
{
	s_iPartyRequest[client] = (s_iPartyRequest[client] + 1) & 0x7FFF;
	return GetClientUserId(client) | (s_iPartyRequest[client] << 16);
}

/** The player who asked, 0 when they left or asked for something else since. */
static int PartyMenu_Asker(int asked)
{
	int client = GetClientOfUserId(asked & 0xFFFF);
	return Players_IsHuman(client) && (asked >>> 16) == s_iPartyRequest[client] ? client : 0;
}

public void PartyMenu_OnLoaded(int status, JSON body, const char[] error, any data)
{
	int client = PartyMenu_Asker(data);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, "Your party did not load.");
		return;
	}
	delete s_Party[client];
	s_Party[client] = view_as<JSONObject>(CloneHandle(body)); // `body` is only valid during the callback
	PartyMenu_Show(client);
}

/* ---------------------------------- press ---------------------------------- */

/**
 * One press: `action` with `key` = `value` ("" for none), then the menu `next`.
 * `leave`: out of the party they are in, for "join".
 */
void PartyMenu_Press(int client, const char[] action, const char[] key, const char[] value, PartyScreen next, bool leave = false)
{
	char steamId[24], path[64];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	s_sPartyJoin[client][0] = '\0';
	if (StrEqual(action, "join"))
	{
		strcopy(s_sPartyJoin[client], sizeof(s_sPartyJoin[]), value);
	}
	Titan_ShowLoading(client, "One moment");
	// Not the press again: it may have worked. "Retry" shows how it stands.
	Titan_LoadingRetry(client, PartyMenu_Load, next);
	s_PartyNext[client] = next;
	JSONObject body = new JSONObject();
	body.SetString("action", action);
	if (key[0] != '\0')
	{
		body.SetString(key, value);
	}
	if (leave)
	{
		body.SetBool("leave", true);
	}
	FormatEx(path, sizeof(path), "/players/%s/party", steamId);
	TitanAPI_Post(path, body, PartyMenu_OnPressed, PartyMenu_Ask(client));
	delete body;
	if (StrEqual(action, "play"))
	{
		PartyCheck_Soon();
	}
}

public void PartyMenu_OnPressed(int status, JSON body, const char[] error, any data)
{
	int client = PartyMenu_Asker(data);
	if (client == 0)
	{
		return;
	}
	bool open = Titan_HideLoading(client);
	if (status != 200 || body == null)
	{
		if (open)
		{
			Titan_LoadingFailed(client, "titan.tf did not answer.\nRetry shows how it stands now.");
		}
		return;
	}
	JSONObject answer = view_as<JSONObject>(body);
	char result[16], message[256];
	answer.GetString("status", result, sizeof(result));
	PartyMenu_Text(answer, "message", message, sizeof(message));
	delete s_Party[client];
	s_Party[client] = view_as<JSONObject>(answer.Get("state"));
	if (StrEqual(result, "switch") && open)
	{
		PartyMenu_ShowSwitch(client);
		return;
	}
	if (message[0] != '\0')
	{
		Players_Reply(client, "%s", message);
	}
	if (open && !StrEqual(result, "not_linked"))
	{
		PartyMenu_Show(client);
	}
}

/** In one party already: leave it for the other one? */
static void PartyMenu_ShowSwitch(int client)
{
	Menu menu = new Menu(Menu_PartySwitch, MENU_ACTIONS_DEFAULT);
	Titan_MenuTitle(menu, "%s\n \nYou are in another party.\nLeave it and go to this one?", PARTY_PATH);
	menu.AddItem("yes", "Leave my party");
	menu.AddItem("no", "Stay in my party");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_PartySwitch(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select && Players_IsHuman(client))
	{
		if (item == 0 && s_sPartyJoin[client][0] != '\0')
		{
			char partyId[32];
			strcopy(partyId, sizeof(partyId), s_sPartyJoin[client]);
			PartyMenu_Press(client, "join", "partyId", partyId, PartyScreen_Main, true);
		}
		else
		{
			PartyMenu_Main(client);
		}
	}
	return 0;
}

static void PartyMenu_Show(int client)
{
	if (!s_Party[client].GetBool("linked"))
	{
		Players_Reply(client, "Sign in on %stitan.tf%s once to use parties.", C_BLUE, C_WHITE);
		return;
	}
	switch (s_PartyNext[client])
	{
		case PartyScreen_Players: PartyMenu_ShowPlayers(client);
		case PartyScreen_Requests: PartyMenu_ShowRequests(client);
		case PartyScreen_Invites: PartyMenu_ShowInvites(client);
		case PartyScreen_Wants: PartyWants_Open(client);
		default: PartyMenu_Main(client);
	}
}
