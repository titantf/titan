// titan-players: guild invites in game (#718). A chat line when an invite
// arrives or is open on join, and one when it lapses or is answered or
// withdrawn elsewhere, for players with the `unreadNotifications` setting.
// `!invites` lists the open ones and answers them: nothing opens by itself, so
// nothing covers a fight. Party invites (party.sp) are a row of the same menu:
// it opens `!party` (party_menu.sp), which joins and declines them.
//
// `social.guildInvites` (kept fresh by a change-stream rev watch) says when to
// read GET /players/:id/guild-invites again; there is no polling.

/** After the join, so the line does not drown in the join messages. */
#define INVITES_JOIN_DELAY 8.0
/** An invite known before a map change is not announced again for this long. */
#define INVITES_CARRY_SECONDS 300
/** Invites named in one go; the rest is a number. */
#define INVITES_LINES 3
/** Menu row of the party invites (guild tags have no "#"). */
#define INVITES_PARTY "#party"

enum struct GuildInvite
{
	char tag[INVITE_TAG_LEN]; // first: ArrayList.FindString looks here
	char name[INVITE_NAME_LEN];
	char by[INVITE_NAME_LEN];
	int expiresAt;
}

static ArrayList s_Invites[MAXPLAYERS + 1]; // of GuildInvite, null: not read yet
static bool s_InvitesReady[MAXPLAYERS + 1]; // the join delay is over
static int s_InvitesCount[MAXPLAYERS + 1];  // the count of the last read, -1: it failed
static bool s_InvitesReading[MAXPLAYERS + 1];
static bool s_InvitesAgain[MAXPLAYERS + 1]; // something changed: the list on its way is old
static bool s_InvitesMenu[MAXPLAYERS + 1];  // open the menu when the list is here
static char s_InvitesAnswer[MAXPLAYERS + 1][INVITE_TAG_LEN]; // the answer being sent
static StringMap s_InvitesTold; // "account:TAG" -> when the player left by a map change

void Invites_Init()
{
	s_InvitesTold = new StringMap();
	RegConsoleCmd("sm_invites", Command_Invites, "See your open guild invites, and accept or decline them.");
	RegConsoleCmd("sm_guildinvites", Command_Invites, "See your open guild invites, and accept or decline them.");
}

void Invites_OnMapStart()
{
	char key[32];
	int at;
	StringMapSnapshot keys = s_InvitesTold.Snapshot();
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, key, sizeof(key));
		if (s_InvitesTold.GetValue(key, at) && GetTime() - at > INVITES_CARRY_SECONDS)
		{
			s_InvitesTold.Remove(key);
		}
	}
	delete keys;
}

void Invites_Reset(int client)
{
	delete s_Invites[client];
	s_InvitesReady[client] = false;
	s_InvitesCount[client] = 0;
	s_InvitesReading[client] = false;
	s_InvitesAgain[client] = false;
	s_InvitesMenu[client] = false;
	s_InvitesAnswer[client][0] = '\0';
}

void Invites_OnUnloading(int client, bool mapChange)
{
	char key[32], tag[INVITE_TAG_LEN];
	for (int i = 0; mapChange && s_Invites[client] != null && i < s_Invites[client].Length; i++)
	{
		s_Invites[client].GetString(i, tag, sizeof(tag));
		Invites_Key(client, tag, key, sizeof(key));
		s_InvitesTold.SetValue(key, GetTime());
	}
	Invites_Reset(client);
}

static void Invites_Key(int client, const char[] tag, char[] key, int maxlen)
{
	FormatEx(key, maxlen, "%d:%s", GetSteamAccountID(client), tag);
}

static bool Invites_WasTold(int client, const char[] tag)
{
	char key[32];
	int at;
	Invites_Key(client, tag, key, sizeof(key));
	return s_InvitesTold.GetValue(key, at) && GetTime() - at <= INVITES_CARRY_SECONDS;
}

/* ---------------------------------- list ----------------------------------- */

void Invites_OnPlayerLoaded(int client)
{
	CreateTimer(INVITES_JOIN_DELAY, Timer_InvitesReady, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_InvitesReady(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && g_bApi && Players_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
	{
		s_InvitesReady[client] = true;
		Invites_OnSocial(client);
	}
	return Plugin_Stop;
}

/** The `social` section may have changed: read the list when the count did. */
void Invites_OnSocial(int client)
{
	int count;
	if (!s_InvitesReady[client] || !g_bApi || !TitanAPI_GetInt(client, "social.guildInvites", count)
		|| count == s_InvitesCount[client])
	{
		return;
	}
	s_InvitesCount[client] = count;
	if (count > 0 || (s_Invites[client] != null && s_Invites[client].Length > 0))
	{
		Invites_Read(client);
	}
}

static void Invites_Read(int client)
{
	if (s_InvitesReading[client] || s_InvitesAnswer[client][0] != '\0')
	{
		s_InvitesAgain[client] = true;
		return;
	}
	char steamId[24], path[96];
	s_InvitesAgain[client] = false;
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Invites_ReadFailed(client);
		return;
	}
	s_InvitesReading[client] = true;
	FormatEx(path, sizeof(path), "/players/%s/guild-invites", steamId);
	TitanAPI_Get(path, null, Invites_OnList, GetClientUserId(client));
}

static void Invites_ReadFailed(int client)
{
	s_InvitesCount[client] = -1; // the player's next update tries again
	if (s_InvitesMenu[client] && Titan_HideLoading(client))
	{
		Titan_LoadingFailed(client, "Your invites did not load.");
	}
	s_InvitesMenu[client] = false;
}

public void Invites_OnList(int status, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !Players_IsHuman(client) || !s_InvitesReading[client])
	{
		return;
	}
	s_InvitesReading[client] = false;
	if (s_InvitesAgain[client])
	{
		Invites_Read(client);
		return;
	}
	if (status != 200 || body == null)
	{
		Invites_ReadFailed(client);
		return;
	}
	ArrayList now = Invites_FromJson(view_as<JSONObject>(body));
	if (Setting_Get(client, "unreadNotifications", 1) != 0)
	{
		Invites_SayEnded(client, now);
		// The menu that opens now shows the new ones.
		if (!s_InvitesMenu[client])
		{
			Invites_SayNew(client, now);
		}
	}
	delete s_Invites[client];
	s_Invites[client] = now;
	if (s_InvitesMenu[client])
	{
		s_InvitesMenu[client] = false;
		if (Titan_HideLoading(client))
		{
			Invites_Show(client);
		}
	}
}

static ArrayList Invites_FromJson(JSONObject body)
{
	ArrayList list = new ArrayList(sizeof(GuildInvite));
	JSONArray items = body.HasKey("items") ? view_as<JSONArray>(body.Get("items")) : null;
	GuildInvite invite;
	for (int i = 0; items != null && i < items.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		item.GetString("tag", invite.tag, sizeof(GuildInvite::tag));
		item.GetString("name", invite.name, sizeof(GuildInvite::name));
		item.GetString("by", invite.by, sizeof(GuildInvite::by));
		invite.expiresAt = item.GetInt("expiresAt");
		delete item;
		TitanAPI_SanitizeRemoteText(invite.name, sizeof(GuildInvite::name));
		TitanAPI_SanitizeRemoteText(invite.by, sizeof(GuildInvite::by));
		list.PushArray(invite);
	}
	delete items;
	return list;
}

/* ------------------------------- chat lines -------------------------------- */

static void Invites_SayNew(int client, ArrayList now)
{
	GuildInvite invite;
	char label[INVITE_LABEL_LEN];
	int count = 0;
	for (int i = 0; i < now.Length; i++)
	{
		now.GetArray(i, invite);
		if ((s_Invites[client] != null && s_Invites[client].FindString(invite.tag) >= 0)
			|| Invites_WasTold(client, invite.tag) || ++count > INVITES_LINES)
		{
			continue;
		}
		Invites_Label(label, sizeof(label), invite.tag, invite.name);
		if (invite.by[0] != '\0')
		{
			PrintToChat(client, "%s%s%s%s invited you to join %s%s", TITAN_PLAIN, C_BLUE, invite.by, C_WHITE, C_LIGHTYELLOW, label);
		}
		else
		{
			PrintToChat(client, "%sYou are invited to join %s%s", TITAN_PLAIN, C_LIGHTYELLOW, label);
		}
	}
	if (count == 0)
	{
		return;
	}
	if (count > INVITES_LINES)
	{
		PrintToChat(client, "%sAnd %d more guild %s.", TITAN_PLAIN, count - INVITES_LINES,
			count - INVITES_LINES == 1 ? "invite" : "invites");
	}
	PrintToChat(client, "%sType %s!invites%s to accept or decline.", TITAN_PLAIN, C_BLUE, C_WHITE);
	EmitSoundToClient(client, "ui/quest_alert.wav");
}

/** Known invites that are gone. Those answered here left the list already. */
static void Invites_SayEnded(int client, ArrayList now)
{
	GuildInvite invite;
	char label[INVITE_LABEL_LEN], text[192];
	int count = 0;
	for (int i = 0; s_Invites[client] != null && i < s_Invites[client].Length; i++)
	{
		s_Invites[client].GetArray(i, invite);
		if (now.FindString(invite.tag) >= 0 || ++count > INVITES_LINES)
		{
			continue;
		}
		Invites_Label(label, sizeof(label), invite.tag, invite.name);
		Invites_EndText(text, sizeof(text), label, Invites_HasLapsed(invite.expiresAt, TitanAPI_Now()));
		Players_Reply(client, "%s", text);
	}
	if (count > INVITES_LINES)
	{
		Players_Reply(client, "%d more guild %s no longer open.", count - INVITES_LINES,
			count - INVITES_LINES == 1 ? "invite is" : "invites are");
	}
}

/* ---------------------------------- menu ----------------------------------- */

public Action Command_Invites(int client, int args)
{
	if (Players_IsHuman(client))
	{
		Invites_Ask(client, 0);
	}
	return Plugin_Handled;
}

/** Read the list, then open the menu. Also "Retry" of the loading panel. */
public void Invites_Ask(int client, any data)
{
	Titan_ShowLoading(client, "Loading your invites");
	Titan_LoadingRetry(client, Invites_Ask);
	s_InvitesMenu[client] = true;
	Invites_Read(client);
}

static void Invites_Show(int client)
{
	GuildInvite invite;
	char label[INVITE_LABEL_LEN], row[INVITE_LABEL_LEN];
	Menu menu = new Menu(Menu_Invites, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	TitanMenu_SetTitle(menu, "Your invites");
	int count = s_Invites[client] != null ? s_Invites[client].Length : 0;
	for (int i = 0; i < count; i++)
	{
		s_Invites[client].GetArray(i, invite);
		Invites_Label(label, sizeof(label), invite.tag, invite.name);
		TitanMenu_Fit(row, sizeof(row), label);
		menu.AddItem(invite.tag, row);
	}
	if (count == 0)
	{
		menu.AddItem("", "No open guild invites", ITEMDRAW_DISABLED);
	}
	menu.AddItem(INVITES_PARTY, "Party invites: your party");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_Invites(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select && Players_IsHuman(client))
	{
		char info[INVITE_TAG_LEN];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, INVITES_PARTY))
		{
			PartyMenu_Open(client);
		}
		else
		{
			Invites_ShowOne(client, info);
		}
	}
	return 0;
}

/** The open invite from the guild with `tag`. Says what became of it when there is none. */
static bool Invites_Find(int client, const char[] tag, GuildInvite invite)
{
	int at = s_Invites[client] != null ? s_Invites[client].FindString(tag) : -1;
	if (at < 0)
	{
		Players_Reply(client, "The guild invite from [%s] was answered or withdrawn.", tag);
		return false;
	}
	s_Invites[client].GetArray(at, invite);
	if (!g_bApi || !Invites_HasLapsed(invite.expiresAt, TitanAPI_Now()))
	{
		return true;
	}
	char label[INVITE_LABEL_LEN], text[192];
	Invites_Label(label, sizeof(label), invite.tag, invite.name);
	Invites_EndText(text, sizeof(text), label, true);
	Players_Reply(client, "%s", text);
	s_Invites[client].Erase(at);
	return false;
}

static void Invites_ShowOne(int client, const char[] tag)
{
	GuildInvite invite;
	if (!Invites_Find(client, tag, invite))
	{
		return;
	}
	char by[INVITE_NAME_LEN + 16], left[24], info[INVITE_TAG_LEN + 2];
	if (invite.by[0] != '\0')
	{
		FormatEx(by, sizeof(by), "\n \nInvited by %s", invite.by);
	}
	Invites_TimeLeft(left, sizeof(left), g_bApi ? invite.expiresAt - TitanAPI_Now() : 0);
	Menu menu = new Menu(Menu_InviteOne, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "Your invites -> [%s]\n \n%s%s\n \nOpen for %s", invite.tag, invite.name, by, left);
	FormatEx(info, sizeof(info), "+%s", invite.tag);
	menu.AddItem(info, "Accept");
	FormatEx(info, sizeof(info), "-%s", invite.tag);
	menu.AddItem(info, "Decline");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_InviteOne(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Players_IsHuman(client))
	{
		Invites_Show(client);
	}
	else if (action == MenuAction_Select && Players_IsHuman(client))
	{
		char info[INVITE_TAG_LEN + 2];
		menu.GetItem(item, info, sizeof(info));
		Invites_Answer(client, info[1], info[0] == '+');
	}
	return 0;
}

/* --------------------------------- answer ---------------------------------- */

static void Invites_Answer(int client, const char[] tag, bool accept)
{
	if (s_InvitesAnswer[client][0] != '\0')
	{
		Players_Reply(client, "Your last answer is still being sent.");
		return;
	}
	GuildInvite invite;
	char steamId[24], path[96];
	if (!g_bApi || GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available
		|| !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	if (!Invites_Find(client, tag, invite))
	{
		return;
	}
	strcopy(s_InvitesAnswer[client], sizeof(s_InvitesAnswer[]), tag);
	s_InvitesAgain[client] = s_InvitesReading[client]; // a list on its way is from before this answer
	JSONObject body = new JSONObject();
	body.SetBool("accept", accept);
	body.SetString("tag", tag);
	FormatEx(path, sizeof(path), "/players/%s/guild-invites/answer", steamId);
	TitanAPI_Post(path, body, Invites_OnAnswered, GetClientUserId(client));
	delete body;
}

public void Invites_OnAnswered(int status, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !Players_IsHuman(client))
	{
		return;
	}
	char tag[INVITE_TAG_LEN];
	strcopy(tag, sizeof(tag), s_InvitesAnswer[client]);
	s_InvitesAnswer[client][0] = '\0';
	if (status != 200 || body == null)
	{
		Players_Reply(client, "titan.tf did not confirm your answer. Type !invites to check.");
		s_InvitesAgain[client] = true;
	}
	else
	{
		JSONObject answer = view_as<JSONObject>(body);
		char result[16], message[192];
		answer.GetString("status", result, sizeof(result));
		answer.GetString("message", message, sizeof(message));
		TitanAPI_SanitizeRemoteText(message, sizeof(message));
		Players_Reply(client, "%s", message);
		Invites_Forget(client, tag, result);
	}
	if (s_InvitesAgain[client])
	{
		Invites_Read(client);
	}
}

/** Take what this answer closed off the list, so no second line says so. */
static void Invites_Forget(int client, const char[] tag, const char[] result)
{
	if (s_Invites[client] == null)
	{
		return;
	}
	if (StrEqual(result, "joined"))
	{
		s_Invites[client].Clear(); // joining a guild closes the other invites
		return;
	}
	int at = s_Invites[client].FindString(tag);
	if (at >= 0 && (StrEqual(result, "declined") || StrEqual(result, "gone") || StrEqual(result, "requested")))
	{
		s_Invites[client].Erase(at);
	}
}
