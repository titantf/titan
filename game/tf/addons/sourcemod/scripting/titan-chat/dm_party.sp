// titan-chat: the chat of a player's party (titantf/titan#2202), the same one as on
// titan.tf/servers.
//   !pc <message>   write to the party, on any server or on the website
//   !pc             its last lines
// It is as private as `!dm`: Dm_TakeLine (dm.sp) takes the typed line out before
// anybody sees it, dm_send.sp sends it, and what others write comes as the notice
// `party.chat` ({ from, text }) and is printed to that player only. The API keeps
// the lines and has the rules.

#define C_PARTY C_GREEN2
/** One line of the chat as a panel shows it. */
#define PARTY_TEXT_LEN 320
/** Bytes of the lines of one panel, which holds 511 in all. */
#define PARTY_PANEL_BYTES 330
#define PARTY_PANEL_WIDTH 40

static int s_iPartyChatAsked[MAXPLAYERS + 1]; // number of the last read: an older answer is dropped

public Action Command_DmParty(int client, int args)
{
	if (Chat_IsHuman(client))
	{
		char text[DM_TEXT_LEN];
		GetCmdArgString(text, sizeof(text));
		DmParty_Run(client, text);
	}
	return Plugin_Handled;
}

/** `typed` is what follows the command. */
void DmParty_Run(int client, const char[] typed)
{
	char line[DM_TEXT_LEN];
	strcopy(line, sizeof(line), typed);
	Chat_StripColorBytes(line);
	Titan_Utf8Clean(line);
	TrimString(line);
	StripQuotes(line);
	TrimString(line);
	if (line[0] == '\0')
	{
		DmParty_Open(client, 0);
		return;
	}
	Dm_Send(client, DM_TO_PARTY, "", line);
}

/** A line of the party's chat, for `client` alone. `hint`: how to answer. */
void DmParty_Print(int client, const char[] name, const char[] text, bool hint)
{
	char line[CHAT_MAX_FORMATTED];
	FormatEx(line, sizeof(line), "\x01%sParty %s:%s %s%s%s", C_PARTY, name, C_WHITE, text, hint ? C_GREY : "", hint ? " (!pc to answer)" : "");
	Chat_SendRaw(client, 0, line);
}

/** Notice `party.chat`: somebody of the party wrote. */
void DmParty_OnNotice(int client, JSONObject data)
{
	char name[DM_NAME_LEN], text[PARTY_TEXT_LEN];
	if (!Chat_IsHuman(client) || data == null || !data.GetString("from", name, sizeof(name))
		|| !data.GetString("text", text, sizeof(text)))
	{
		return;
	}
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(text, sizeof(text));
	if (text[0] != '\0')
	{
		DmParty_Print(client, name, text, true);
	}
}

/* ------------------------------- last lines -------------------------------- */

/** Also "Retry" of the loading panel. */
static void DmParty_Open(int client, any data)
{
	char steamId[DM_STEAMID_LEN], path[64];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Chat_Reply(client, "Party chat does not work right now.");
		return;
	}
	Titan_ShowLoading(client, "Loading your party's chat");
	Titan_LoadingRetry(client, DmParty_Open);
	s_iPartyChatAsked[client] = (s_iPartyChatAsked[client] + 1) & 0x7FFF;
	FormatEx(path, sizeof(path), "/players/%s/party/chat", steamId);
	TitanAPI_Get(path, null, DmParty_OnLines, GetClientUserId(client) | (s_iPartyChatAsked[client] << 16));
}

public void DmParty_OnLines(int status, JSON body, const char[] error, any data)
{
	int asked = data;
	int client = GetClientOfUserId(asked & 0xFFFF);
	if (!Chat_IsHuman(client) || (asked >>> 16) != s_iPartyChatAsked[client] || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, "The party chat did not load.");
		return;
	}
	char message[192];
	JSONObject answer = view_as<JSONObject>(body);
	answer.GetString("message", message, sizeof(message));
	TitanAPI_SanitizeRemoteText(message, sizeof(message));
	if (message[0] != '\0')
	{
		Chat_Reply(client, "%s", message);
		return;
	}
	JSONArray items = view_as<JSONArray>(answer.Get("items"));
	DmParty_Panel(client, items);
	delete items;
}

/** As many of the newest lines as fit, the oldest on top. */
static void DmParty_Panel(int client, JSONArray items)
{
	char lines[PARTY_PANEL_BYTES + 8], line[PARTY_PANEL_BYTES];
	int count = items != null ? items.Length : 0;
	for (int i = count - 1; i >= 0; i--)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		DmParty_Line(item, line, sizeof(line));
		delete item;
		if (lines[0] != '\0' && strlen(lines) + strlen(line) + 1 > PARTY_PANEL_BYTES)
		{
			break;
		}
		Format(lines, sizeof(lines), "%s%s%s", line, lines[0] != '\0' ? "\n" : "", lines);
	}
	Panel panel = TitanMenu_Page("Your party -> Chat");
	panel.DrawText(" ");
	panel.DrawText(lines[0] != '\0' ? lines : "Nobody wrote yet.");
	panel.DrawText(" ");
	panel.DrawText("Write: !pc <message>");
	panel.DrawText(" ");
	panel.CurrentKey = 1;
	panel.DrawItem("Look again");
	TitanMenu_PageEnd(panel, true, false);
	Titan_ResetLoading(client);
	panel.Send(client, DmParty_Handler, MENU_TIME_FOREVER);
	delete panel;
}

/** "Bob: hello", or "Bob joined" for what happened. */
static void DmParty_Line(JSONObject item, char[] out, int maxlen)
{
	char name[DM_NAME_LEN], text[PARTY_TEXT_LEN], line[PARTY_TEXT_LEN + DM_NAME_LEN];
	item.GetString("name", name, sizeof(name));
	item.GetString("text", text, sizeof(text));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(text, sizeof(text));
	bool event = item.GetBool("event");
	FormatEx(line, sizeof(line), "%s%s %s", item.GetBool("mine") && !event ? "You" : name, event ? "" : ":", text);
	Titan_WrapText(line, out, maxlen, PARTY_PANEL_WIDTH);
}

public int DmParty_Handler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Chat_IsHuman(client))
	{
		return 0;
	}
	if (key == 1)
	{
		DmParty_Open(client, 0);
	}
	else if (key == TITAN_MENU_KEY_BACK)
	{
		Chat_OpenPartyMenu(client);
	}
	return 0;
}
