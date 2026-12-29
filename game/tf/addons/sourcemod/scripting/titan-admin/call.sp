// titan-admin: `!calladmin` / `!call` (#1875). A player picks who it is about
// and a reason (this file), and staff get it on Discord (call_send.sp): titan-api posts it to
// `POST /server/staff-call`, which keeps it as a player report and answers what
// really became of it. Staff who play on this server read it in chat too.
//
// The functions are StaffCall_*: Call_Finish and its kin are natives of SourceMod.
//
// The website decides how long a player waits and that one player gets one
// alert. The same numbers are kept here only for a server that can not reach it
// (or has no rights for it): then staff in game are told, and nobody else.
//
// A post, not an event: a call that arrives after an hour helps nobody, and the
// caller has to read the truth now. LogMessage, not LogAction: a call is not a
// staff action (log.sp).

#define CALL_ROUTE "/server/staff-call"
#define CALL_PAGE "titan.tf/support/report"
// STAFF_CALL_* of packages/game-contract/src/domains/server-staff-call.ts.
#define CALL_WAIT 180
#define CALL_TARGET_WAIT 600
#define CALL_MIN_REASON 3
#define CALL_REASON_LEN 201
// How long a player has to type a reason of their own.
#define CALL_TYPE_TIME 120
#define CALL_OWN_REASON "own"
// Longer than titan-api waits; an answer lost in a plugin reload blocks nobody for good.
#define CALL_SEND_TIME 30
// The website may have the call, but no answer that says so came back.
#define CALL_UNSURE "unsure"
// So many seconds into a map players may still be loading it.
#define CALL_JOIN_TIME 90.0
// A typed word this long can be the start of a player's name; a shorter one is a word.
#define CALL_NAME_LEN 4

static const char CALL_REASONS[][] = {
	"Cheating",
	"Harassment or hate speech",
	"Chat or mic spam",
	"Griefing or stalling",
	"Exploiting a bug",
	"Scamming",
	"Inappropriate name or spray"
};

// Who the player picked in the menu (userid, 0 = nobody).
int g_iCallTarget[MAXPLAYERS + 1];
// Until when `!call <text>` is the reason for that player (0 = no).
int g_iCallTyping[MAXPLAYERS + 1];
// Until when a call of this player waits for its answer (0 = none on its way).
int g_iCallSending[MAXPLAYERS + 1];
// "by:<account>" and "for:<account>" -> until when. By account: a reconnect keeps it.
StringMap g_hCallWaits;

void StaffCall_Init()
{
	g_hCallWaits = new StringMap();
	RegConsoleCmd("sm_calladmin", Command_Call, "Call staff to this server about a player: sm_call [player] [reason]");
	RegConsoleCmd("sm_call", Command_Call, "Call staff to this server about a player: sm_call [player] [reason]");
}

void StaffCall_Reset(int client)
{
	g_iCallTarget[client] = 0;
	g_iCallTyping[client] = 0;
	g_iCallSending[client] = 0;
}

/* --------------------------------- command --------------------------------- */

public Action Command_Call(int client, int args)
{
	if (!Admin_IsHuman(client))
	{
		ReplyToCommand(client, "%sCall staff in game.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	// The whole line, not its arguments: those split "can't" in three.
	char line[MAX_NAME_LENGTH + CALL_REASON_LEN], pattern[MAX_NAME_LENGTH];
	GetCmdArgString(line, sizeof(line));
	TrimString(line);
	int rest = BreakString(line, pattern, sizeof(pattern));
	// "#12" of a player here is always that player, never the start of a reason.
	bool byId = pattern[0] == '#' && GetClientOfUserId(StringToInt(pattern[1])) != 0;
	if (args > 0 && !byId && g_iCallTyping[client] > GetTime())
	{
		if (rest == -1 || !StaffCall_AskWho(client, pattern))
		{
			StripQuotes(line);
			StaffCall_FromMenu(client, line);
		}
		return Plugin_Handled;
	}
	g_iCallTyping[client] = 0;
	if (!StaffCall_MayCall(client))
	{
		return Plugin_Handled;
	}
	if (args < 1)
	{
		StaffCall_ShowPlayers(client);
		return Plugin_Handled;
	}
	char name[MAX_TARGET_LENGTH];
	bool ml;
	int targets[1];
	// Staff can be called for as well, so immunity does not count here.
	int count = ProcessTargetString(pattern, client, targets, sizeof(targets), COMMAND_FILTER_NO_MULTI | COMMAND_FILTER_NO_BOTS | COMMAND_FILTER_NO_IMMUNITY, name, sizeof(name), ml);
	if (count <= 0)
	{
		ReplyToTargetError(client, count);
		PrintToChat(client, "%sType !call alone to pick the player from a list.", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	if (rest == -1)
	{
		g_iCallTarget[client] = GetClientUserId(targets[0]);
		StaffCall_ShowReasons(client);
		return Plugin_Handled;
	}
	// "!call the sniper cheats" also finds "Matthew": a word from the middle of a name reports nobody.
	if (pattern[0] != '#' && pattern[0] != '@' && !StaffCall_StartsName(targets[0], pattern))
	{
		PrintToChat(client, "%sNot sent yet: who is it about?", TITAN_CHAT_TAG);
		StaffCall_HowTo(client, targets[0]);
		StaffCall_ShowPlayers(client);
		return Plugin_Handled;
	}
	char reason[CALL_REASON_LEN];
	strcopy(reason, sizeof(reason), line[rest]);
	StripQuotes(reason);
	StaffCall_Send(client, targets[0], reason);
	return Plugin_Handled;
}

/**
 * A reason was asked for, but the text starts with the name of another player
 * than the one picked: `!call Bob cheating`. Asks who is meant and sends
 * nothing, so nobody is reported by mistake. False when it is just a reason.
 */
static bool StaffCall_AskWho(int client, const char[] word)
{
	int picked = GetClientOfUserId(g_iCallTarget[client]);
	if (!Admin_IsHuman(picked) || StaffCall_StartsName(picked, word))
	{
		return false;
	}
	for (int other = 1; other <= MaxClients; other++)
	{
		if (other == client || other == picked || !Admin_IsHuman(other) || !StaffCall_StartsName(other, word))
		{
			continue;
		}
		PrintToChat(client, "%sNot sent yet: who is it about?", TITAN_CHAT_TAG);
		StaffCall_HowTo(client, picked);
		StaffCall_HowTo(client, other);
		return true;
	}
	return false;
}

/** How to call staff about `target` and nobody else. */
static void StaffCall_HowTo(int client, int target)
{
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(target, name, sizeof(name));
	Titan_PrintNamed(client, "%s%s: type /call #%d and your reason.", TITAN_CHAT_TAG, name, GetClientUserId(target));
}

/** True when `word` is the player's name, or a long enough start of it. */
static bool StaffCall_StartsName(int client, const char[] word)
{
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	return StrEqual(name, word, false) || (strlen(word) >= CALL_NAME_LEN && StrContains(name, word, false) == 0);
}

/** False (and the player is told) while a call is on its way or the last one is too fresh. */
static bool StaffCall_MayCall(int client)
{
	if (g_iCallSending[client] > GetTime())
	{
		PrintToChat(client, "%sYour call is being sent.", TITAN_CHAT_TAG);
		return false;
	}
	int left = StaffCall_Wait("by", GetSteamAccountID(client));
	if (left > 0)
	{
		PrintToChat(client, "%sYou just called staff. You can call again in %d %s.", TITAN_CHAT_TAG, left, left == 1 ? "second" : "seconds");
		return false;
	}
	return true;
}

/* ---------------------------------- menus ---------------------------------- */

static void StaffCall_ShowPlayers(int client)
{
	Menu menu = new Menu(StaffCall_PlayerMenu);
	Titan_MenuTitle(menu, "Call staff\nWho is it about?");
	char userid[12], name[MAX_NAME_LENGTH];
	// Admin_IsHuman leaves out bots, SourceTV and the robots of MvM.
	for (int target = 1; target <= MaxClients; target++)
	{
		if (target != client && Admin_IsHuman(target))
		{
			IntToString(GetClientUserId(target), userid, sizeof(userid));
			GetClientName(target, name, sizeof(name));
			menu.AddItem(userid, name);
		}
	}
	if (menu.ItemCount == 0)
	{
		delete menu;
		PrintToChat(client, "%sThere is no other player here to call staff about.", TITAN_CHAT_TAG);
		PrintToChat(client, "%sReport a player who left on %s", TITAN_CHAT_TAG, CALL_PAGE);
		return;
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int StaffCall_PlayerMenu(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char userid[12];
		menu.GetItem(item, userid, sizeof(userid));
		g_iCallTarget[client] = StringToInt(userid);
		StaffCall_ShowReasons(client);
	}
	return 0;
}

static void StaffCall_ShowReasons(int client)
{
	int target = StaffCall_MenuTarget(client);
	if (target == 0)
	{
		return;
	}
	Menu menu = new Menu(StaffCall_ReasonMenu);
	Titan_MenuTitle(menu, "Call staff -> %N\nWhat is wrong?", target);
	for (int i = 0; i < sizeof(CALL_REASONS); i++)
	{
		menu.AddItem(CALL_REASONS[i], CALL_REASONS[i]);
	}
	menu.AddItem(CALL_OWN_REASON, "Type my own reason");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int StaffCall_ReasonMenu(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack && Admin_IsHuman(client))
		{
			StaffCall_ShowPlayers(client);
		}
	}
	else if (action == MenuAction_Select)
	{
		char reason[64];
		menu.GetItem(item, reason, sizeof(reason));
		if (!StrEqual(reason, CALL_OWN_REASON))
		{
			StaffCall_FromMenu(client, reason);
			return 0;
		}
		int target = StaffCall_MenuTarget(client);
		if (target != 0)
		{
			g_iCallTyping[client] = GetTime() + CALL_TYPE_TIME;
			// With a slash the line stays out of the chat.
			PrintToChat(client, "%sType /call and your reason, for example: /call blocks the door", TITAN_CHAT_TAG);
		}
	}
	return 0;
}

/** Send the call about the player picked in the menu. */
static void StaffCall_FromMenu(int client, const char[] reason)
{
	// Checked again: the player may have left since.
	int target = StaffCall_MenuTarget(client);
	if (target != 0 && StaffCall_MayCall(client))
	{
		StaffCall_Send(client, target, reason);
	}
}

/** The player picked in the menu while they are here, else 0 (the caller is told). */
static int StaffCall_MenuTarget(int client)
{
	int target = GetClientOfUserId(g_iCallTarget[client]);
	if (!Admin_IsHuman(target))
	{
		g_iCallTarget[client] = 0;
		g_iCallTyping[client] = 0;
		PrintToChat(client, "%sThat player left the server. Report them on %s", TITAN_CHAT_TAG, CALL_PAGE);
		return 0;
	}
	return target;
}
