// titan-admin: `sm_strike <target> <reason>` and "Give a strike" under Player
// Commands in the admin menu (#221). A strike is a warning that counts: the
// website keeps the count, says "Strike 2 of 3" and makes the permanent ban
// that the last strike brings. This plugin only sends `admin.strike` and prints
// the answer: it never counts, never bans by itself and has no local fallback.
//
// One target per strike. LogMessage, not LogAction: the website writes the
// staff log line itself, and log.sp would send the same line a second time.
// A strike given on the website reaches a player in game as the notice
// `admin.strike` (Strike_OnNotice).

#define STRIKE_NOTICE "admin.strike"
#define STRIKE_MIN_REASON 3
#define STRIKE_MENU_ITEM "sm_strike"

// Reasons of the admin menu; `!strike` takes any other text.
static const char STRIKE_REASONS[][] = {
	"Disrespect or harassment",
	"Hate speech",
	"Chat or mic spam",
	"Griefing or stalling",
	"Exploiting a bug",
	"Impersonating others",
	"Vote or !call abuse",
	"Inappropriate name or spray"
};

static TopMenu g_hStrikeAdminMenu;
// Who the admin picked in the menu (userid, 0 = nobody).
static int g_iStrikeTarget[MAXPLAYERS + 1];

void Strike_Init()
{
	RegAdminCmd("sm_strike", Admin_Strike, ADMFLAG_KICK, "sm_strike <target> <reason> - give a player a strike (at the limit: a permanent ban)");
}

void Strike_Reset(int client)
{
	g_iStrikeTarget[client] = 0;
}

/* ------------------------------- admin menu -------------------------------- */

/** The admin menu that was loaded before this plugin. */
void Strike_FindAdminMenu()
{
	TopMenu menu;
	if (LibraryExists(ADMINMENU_LIBRARY) && (menu = GetAdminTopMenu()) != null)
	{
		OnAdminMenuReady(menu);
	}
}

void Strike_AdminMenuGone()
{
	g_hStrikeAdminMenu = null;
}

public void OnAdminMenuReady(Handle topmenu)
{
	TopMenu menu = TopMenu.FromHandle(topmenu);
	if (menu == g_hStrikeAdminMenu)
	{
		return; // called again for the same menu
	}
	g_hStrikeAdminMenu = menu;
	TestMenu_Add(menu);
	TopMenuObject category = menu.FindCategory(ADMINMENU_PLAYERCOMMANDS);
	if (category != INVALID_TOPMENUOBJECT)
	{
		menu.AddItem(STRIKE_MENU_ITEM, Strike_TopMenu, category, "sm_strike", ADMFLAG_KICK);
	}
}

public void Strike_TopMenu(TopMenu topmenu, TopMenuAction action, TopMenuObject topobj_id, int param, char[] buffer, int maxlength)
{
	if (action == TopMenuAction_DisplayOption)
	{
		strcopy(buffer, maxlength, "Give a strike");
	}
	else if (action == TopMenuAction_SelectOption)
	{
		Strike_ShowPlayers(param);
	}
}

static void Strike_ShowPlayers(int client)
{
	Menu menu = new Menu(Strike_PlayerMenu);
	Titan_MenuTitle(menu, "Give a strike");
	char userid[12], name[MAX_NAME_LENGTH];
	for (int target = 1; target <= MaxClients; target++)
	{
		if (target != client && Admin_IsHuman(target) && CanUserTarget(client, target))
		{
			IntToString(GetClientUserId(target), userid, sizeof(userid));
			GetClientName(target, name, sizeof(name));
			menu.AddItem(userid, name);
		}
	}
	if (menu.ItemCount == 0)
	{
		delete menu;
		PrintToChat(client, "%sThere is nobody here you can give a strike.", TITAN_CHAT_TAG);
		return;
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Strike_PlayerMenu(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack && g_hStrikeAdminMenu != null && Admin_IsHuman(client))
		{
			g_hStrikeAdminMenu.Display(client, TopMenuPosition_LastCategory);
		}
	}
	else if (action == MenuAction_Select)
	{
		char userid[12];
		menu.GetItem(item, userid, sizeof(userid));
		g_iStrikeTarget[client] = StringToInt(userid);
		Strike_ShowReasons(client);
	}
	return 0;
}

static void Strike_ShowReasons(int client)
{
	int target = Strike_MenuTarget(client);
	if (target == 0)
	{
		return;
	}
	Menu menu = new Menu(Strike_ReasonMenu);
	Titan_MenuTitle(menu, "Give a strike -> %N\nOther reasons: !strike <player> <reason>", target);
	for (int i = 0; i < sizeof(STRIKE_REASONS); i++)
	{
		menu.AddItem(STRIKE_REASONS[i], STRIKE_REASONS[i]);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Strike_ReasonMenu(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack && Admin_IsHuman(client))
		{
			Strike_ShowPlayers(client);
		}
	}
	else if (action == MenuAction_Select)
	{
		char reason[64];
		menu.GetItem(item, reason, sizeof(reason));
		// Checked again: the player may have left, or their rank changed.
		int target = Strike_MenuTarget(client);
		g_iStrikeTarget[client] = 0;
		if (target != 0)
		{
			Strike_Give(client, target, reason);
		}
	}
	return 0;
}

/** The player picked in the menu while they may still be struck, else 0 (the admin is told). */
static int Strike_MenuTarget(int client)
{
	int target = GetClientOfUserId(g_iStrikeTarget[client]);
	if (!Admin_IsHuman(target))
	{
		PrintToChat(client, "%sThat player left the server.", TITAN_CHAT_TAG);
		return 0;
	}
	// The menu may be open for longer than the admin's rights.
	if (!CheckCommandAccess(client, "sm_strike", ADMFLAG_KICK) || !CanUserTarget(client, target))
	{
		PrintToChat(client, "%sYou can not give this player a strike.", TITAN_CHAT_TAG);
		return 0;
	}
	return target;
}

/* --------------------------------- command --------------------------------- */

public Action Admin_Strike(int client, int args)
{
	if (args < 2)
	{
		ReplyToCommand(client, "%sUsage: !strike <userid|name> <reason>", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (!Admin_IsHuman(client))
	{
		// A strike always has a giver; the console has no account.
		ReplyToCommand(client, "%sGive a strike in game or on the website.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char pattern[MAX_NAME_LENGTH], reason[256];
	Admin_ReadReason(pattern, sizeof(pattern), reason, sizeof(reason));
	char name[MAX_TARGET_LENGTH];
	bool ml;
	int targets[1];
	int count = ProcessTargetString(pattern, client, targets, sizeof(targets), COMMAND_FILTER_NO_MULTI | COMMAND_FILTER_NO_BOTS, name, sizeof(name), ml);
	if (count <= 0)
	{
		ReplyToTargetError(client, count);
		return Plugin_Handled;
	}
	Strike_Give(client, targets[0], reason);
	return Plugin_Handled;
}

/* ---------------------------------- event ---------------------------------- */

/** Send the strike. The website decides who may strike whom and what follows. */
static void Strike_Give(int actor, int target, const char[] reason)
{
	if (actor == target)
	{
		PrintToChat(actor, "%sYou can not give yourself a strike.", TITAN_CHAT_TAG);
		return;
	}
	char text[256], steamId[32];
	// Not Bans_Reason: that fills in "No reason given", and a strike needs one.
	strcopy(text, sizeof(text), reason);
	IpBans_Redact(text, sizeof(text));
	TrimString(text);
	if (strlen(text) < STRIKE_MIN_REASON)
	{
		PrintToChat(actor, "%sGive a reason of at least %d characters.", TITAN_CHAT_TAG, STRIKE_MIN_REASON);
		return;
	}
	if (!Admin_CanEmit() || !TitanAPI_GetSteamId64(target, steamId, sizeof(steamId)))
	{
		PrintToChat(actor, "%sStrikes are not available on this server now. Use the website.", TITAN_CHAT_TAG);
		return;
	}
	char name[MAX_NAME_LENGTH], targetName[MAX_NAME_LENGTH];
	GetClientName(actor, name, sizeof(name));
	GetClientName(target, targetName, sizeof(targetName));
	JSONObject payload = new JSONObject();
	payload.SetString("name", name);
	payload.SetString("reason", text);
	payload.SetString("targetName", targetName);
	payload.SetString("targetSteamId", steamId);
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(actor));
	pack.WriteCell(GetClientUserId(target));
	pack.WriteString(targetName);
	pack.WriteString(text);
	bool queued = TitanAPI_EmitWithCallback(actor, TITAN_EV_ADMIN_STRIKE, payload, TITAN_EV_ADMIN_STRIKE_FLAGS, Strike_OnResult, pack);
	delete payload;
	if (!queued)
	{
		delete pack;
		PrintToChat(actor, "%sThe strike was not sent. Give it on the website.", TITAN_CHAT_TAG);
		return;
	}
	// The website may be down: without a word the strike is given again, and both count later.
	char styled[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(target, styled, sizeof(styled));
	Titan_PrintNamed(actor, "%sStrike for %s sent. You read here when the website has it, so do not give it again.", TITAN_CHAT_TAG, styled);
	LogMessage("\"%L\" sent a strike for \"%L\" (reason \"%s\")", actor, target, text);
}

/** Why the website has no strike, in plain words. */
static void Strike_RefusalText(TitanEventStatus status, const char[] code, char[] text, int maxlen)
{
	if (status != TitanEvent_Rejected)
	{
		strcopy(text, maxlen, "the website can not be reached");
	}
	else if (StrEqual(code, "STRIKE_TOO_SOON"))
	{
		strcopy(text, maxlen, "they got one less than 10 minutes ago, and one incident is one strike");
	}
	else if (StrEqual(code, "RATE_LIMITED"))
	{
		strcopy(text, maxlen, "you gave too many strikes in game this hour");
	}
	else if (StrEqual(code, "NO_ACCOUNT"))
	{
		strcopy(text, maxlen, "they have no account on the website");
	}
	else
	{
		Bans_RefusalText(code, text, maxlen); // the other rules are the ones of a ban
	}
}

/** titan-api calls this once per strike, also when it only says "still queued". */
public void Strike_OnResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int actor = GetClientOfUserId(pack.ReadCell());
	int target = GetClientOfUserId(pack.ReadCell());
	char targetName[MAX_NAME_LENGTH], reason[256];
	pack.ReadString(targetName, sizeof(targetName));
	pack.ReadString(reason, sizeof(reason));
	delete pack;
	bool actorHere = Admin_IsHuman(actor);
	if (status == TitanEvent_Retry)
	{
		if (actorHere)
		{
			PrintToChat(actor, "%sThe strike for %s is queued: the website is slow to answer. Do not give it again.", TITAN_CHAT_TAG, targetName);
		}
		return;
	}
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null)
	{
		if (actorHere)
		{
			char why[128];
			Strike_RefusalText(status, code, why, sizeof(why));
			PrintToChat(actor, "%s%s got no strike: %s.", TITAN_CHAT_TAG, targetName, why);
		}
		return;
	}
	int limit = result.GetInt("limit");
	int active = Strike_Count(result.GetInt("active"), limit);
	bool banned = result.GetBool("banned");
	if (Admin_IsHuman(target))
	{
		Strike_Tell(target, active, limit, banned, reason);
	}
	if (!actorHere)
	{
		return;
	}
	Titan_PrintToChat(actor, "%s got strike %d of %d: %s", targetName, active, limit, reason);
	if (banned)
	{
		PrintToChat(actor, "%s%s is now banned for good, on the website and every server.", TITAN_CHAT_TAG, targetName);
	}
	else if (result.GetBool("waiting"))
	{
		PrintToChat(actor, "%s%s is banned for 7 days on your servers. The permanent ban waits for staff with rights on every server.", TITAN_CHAT_TAG, targetName);
	}
}

/** A strike from the website, for a player in game. */
void Strike_OnNotice(int client, JSONObject data)
{
	if (!Admin_IsHuman(client) || data == null)
	{
		return;
	}
	char reason[512]; // the website allows 300 characters
	data.GetString("reason", reason, sizeof(reason));
	TitanAPI_SanitizeRemoteText(reason, sizeof(reason));
	int limit = data.GetInt("limit");
	Strike_Tell(client, Strike_Count(data.GetInt("active"), limit), limit, data.GetBool("banned"), reason);
}

/** Never "Strike 4 of 3": the limit is a setting that can go down. */
static int Strike_Count(int active, int limit)
{
	return active > limit ? limit : active;
}

static void Strike_Tell(int client, int active, int limit, bool banned, const char[] reason)
{
	Titan_PrintToChat(client, "You got a strike from staff: %s", reason);
	if (banned)
	{
		PrintToChat(client, "%sStrike %d of %d: you are banned for good.", TITAN_CHAT_TAG, active, limit);
	}
	else
	{
		PrintToChat(client, "%sStrike %d of %d. Strikes do not expire. See them on titan.tf/bans", TITAN_CHAT_TAG, active, limit);
	}
	// TF2 drops a longer line in the middle of the screen, as it does in chat.
	char middle[TITAN_CHAT_PRINT_BYTES];
	FormatEx(middle, sizeof(middle), "Strike %d of %d: %s", active, limit, reason);
	PrintCenterText(client, "%s", middle);
}
