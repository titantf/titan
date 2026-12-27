// The Group contracts pages of !quest (titantf/titan#196): the list with the
// points of the player's server, team or party, and one page per contract with
// their own part, the least they must add, the reward and when it starts again.
// Drawn from memory; opening one asks the API for the player's part at most
// every GROUPMENU_REFRESH_SECONDS, for what their party did on other servers.

#define GROUPMENU_PATH "Contracts -> Group contracts"
#define GROUPMENU_REFRESH_SECONDS 20.0
/** Only an answer this soon draws the open page again: later it would move the cursor. */
#define GROUPMENU_REDRAW_SECONDS 4.0

#define GROUPMENU_CLOSED -2
#define GROUPMENU_LIST -1

static int s_iPage[MAXPLAYERS + 1] = { GROUPMENU_CLOSED, ... }; // or the slot of the open page
static float s_fAskedAt[MAXPLAYERS + 1];
/** First row of the page of the list the player is on, also while they only turn pages (#1915). */
static int s_iListFirst[MAXPLAYERS + 1];

static void GroupMenu_Ask(int client)
{
	float now = GetEngineTime();
	if (s_fAskedAt[client] > 0.0 && now >= s_fAskedAt[client] && now - s_fAskedAt[client] < GROUPMENU_REFRESH_SECONDS)
	{
		return;
	}
	s_fAskedAt[client] = now;
	TitanAPI_RefreshPlayer(client, "groupQuests");
}

/** The player's part came: draw the page they just opened again. */
void GroupMenu_OnUpdated(int client)
{
	if (s_iPage[client] == GROUPMENU_CLOSED || !QL_IsHuman(client)
		|| GetEngineTime() - s_fAskedAt[client] > GROUPMENU_REDRAW_SECONDS)
	{
		return;
	}
	if (s_iPage[client] == GROUPMENU_LIST)
	{
		GroupMenu_DrawList(client);
	}
	else
	{
		GroupMenu_DrawPage(client, s_iPage[client]);
	}
}

void GroupMenu_Show(int client)
{
	s_iListFirst[client] = 0;
	GroupMenu_Ask(client);
	GroupMenu_DrawList(client);
}

/** One contract's page, from a search (search.sp). */
void GroupMenu_Open(int client, int slot)
{
	s_iListFirst[client] = 0;
	GroupMenu_Ask(client);
	GroupMenu_DrawPage(client, slot);
}

void GroupMenu_Scope(int slot, char[] out, int maxlen)
{
	switch (g_Group[slot].scope)
	{
		case GroupScope_Team: strcopy(out, maxlen, "Team");
		case GroupScope_Party: strcopy(out, maxlen, "Party");
		default: strcopy(out, maxlen, "Server");
	}
}

/** A team contract needs a side, a party contract a party. */
static bool GroupMenu_InGroup(int client, int slot)
{
	if (g_Group[slot].scope == GroupScope_Party)
	{
		return Group_InParty(client);
	}
	return g_Group[slot].scope == GroupScope_Server || GetClientTeam(client) > view_as<int>(TFTeam_Spectator);
}

/** "Server: Eliminate Op.. 320/500": one list line of TITAN_MENU_WIDTH. */
void GroupMenu_Line(int client, int slot, char[] out, int maxlen)
{
	char have[16], goal[16], count[40], scope[16], name[QUEST_DESC_LEN];
	QL_Number(Group_Total(client, slot), have, sizeof(have));
	QL_Number(g_Group[slot].goal, goal, sizeof(goal));
	FormatEx(count, sizeof(count), " %s/%s", have, goal);
	if (!GroupMenu_InGroup(client, slot))
	{
		count[0] = '\0';
	}
	GroupMenu_Scope(slot, scope, sizeof(scope));
	int width = TITAN_MENU_WIDTH - strlen(count) - strlen(scope) - 2;
	TitanMenu_Fit(name, sizeof(name), g_Group[slot].description, width < 8 ? 8 : width);
	FormatEx(out, maxlen, "%s: %s%s", scope, name, count);
}

static void GroupMenu_DrawList(int client)
{
	Group_CheckDay();
	Menu menu = new Menu(GroupMenu_ListHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End | MenuAction_DisplayItem);
	TitanMenu_SetTitle(menu, GROUPMENU_PATH, "Filled together.\nEveryone who adds enough is paid.");
	char text[128], info[8];
	for (int slot = 0; slot < Group_Count(); slot++)
	{
		GroupMenu_Line(client, slot, text, sizeof(text));
		IntToString(slot, info, sizeof(info));
		menu.AddItem(info, text);
	}
	if (Group_Count() == 0)
	{
		menu.AddItem("", "No group contracts right now", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	// Display closes the page before it (its Cancel marks it closed), so this comes after.
	bool shown = menu.DisplayAt(client, Menu_FirstRow(menu, s_iListFirst[client]), MENU_TIME_FOREVER);
	s_iPage[client] = shown ? GROUPMENU_LIST : GROUPMENU_CLOSED;
}

public int GroupMenu_ListHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_DisplayItem)
	{
		// Called for each row that is drawn: a row outside the page starts another one.
		if (item < s_iListFirst[client] || item >= s_iListFirst[client] + TITAN_MENU_PAGE_ITEMS)
		{
			s_iListFirst[client] = item;
		}
	}
	else if (action == MenuAction_Select)
	{
		s_iPage[client] = GROUPMENU_CLOSED;
		s_iListFirst[client] = menu.Selection;
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		GroupMenu_DrawPage(client, StringToInt(info));
	}
	else if (action == MenuAction_Cancel)
	{
		s_iPage[client] = GROUPMENU_CLOSED;
		if (item == MenuCancel_ExitBack)
		{
			Menu_ShowQuests(client);
		}
	}
	return 0;
}

static void GroupMenu_Reward(int client, int slot, char[] out, int maxlen)
{
	int part = Group_Part(client, slot);
	char xp[16], gems[16];
	QL_Number(g_GroupPart[part].rewardXp, xp, sizeof(xp));
	QL_Number(g_GroupPart[part].rewardGems, gems, sizeof(gems));
	FormatEx(out, maxlen, "%s XP", xp);
	if (g_GroupPart[part].rewardBattlepassXp > 0)
	{
		Format(out, maxlen, "%s + %d Pass XP", out, g_GroupPart[part].rewardBattlepassXp);
	}
	if (g_GroupPart[part].rewardGems > 0)
	{
		Format(out, maxlen, "%s + %s Gems", out, gems);
	}
}

/** "Progress: 320/500", "Your part: 12, at least 10" and what they mean here. */
static void GroupMenu_Progress(int client, int slot, char[] out, int maxlen)
{
	if (!GroupMenu_InGroup(client, slot))
	{
		strcopy(out, maxlen, g_Group[slot].scope == GroupScope_Party ? "You are in no party." : "Join a team to help.");
		return;
	}
	char have[16], goal[16], mine[16], least[16];
	QL_Number(Group_Total(client, slot), have, sizeof(have));
	QL_Number(g_Group[slot].goal, goal, sizeof(goal));
	QL_Number(Group_Mine(client, slot), mine, sizeof(mine));
	QL_Number(g_Group[slot].minPart, least, sizeof(least));
	FormatEx(out, maxlen, "Progress: %s/%s\nYour part: %s (needs %s)", have, goal, mine, least);
	if (g_GroupPart[Group_Part(client, slot)].paid)
	{
		StrCat(out, maxlen, "\nPaid today");
	}
	else if (!Group_FitsMap(slot))
	{
		StrCat(out, maxlen, "\nDoes not count on this map");
	}
}

/** One contract's page. */
static void GroupMenu_DrawPage(int client, int slot)
{
	if (slot < 0 || slot >= Group_Count())
	{
		GroupMenu_DrawList(client);
		return;
	}
	Group_CheckDay();
	char about[448], name[256], scope[16], progress[128], reward[64], left[32];
	Titan_WrapText(g_Group[slot].description, name, sizeof(name), TITAN_MENU_WIDTH);
	GroupMenu_Scope(slot, scope, sizeof(scope));
	GroupMenu_Progress(client, slot, progress, sizeof(progress));
	GroupMenu_Reward(client, slot, reward, sizeof(reward));
	FormatEx(about, sizeof(about), "%s\n%s contract%s\n \n%s\n \nReward: %s", name, scope,
		g_Group[slot].hard ? " (Hard)" : "", progress, reward);
	bool party = g_Group[slot].scope == GroupScope_Party;
	if (!party || Group_InParty(client))
	{
		QL_Remaining(Group_SecondsLeft(client, slot), left, sizeof(left));
		Format(about, sizeof(about), "%s\n%s %s", about, party ? "Your party ends in" : "Starts again in", left);
	}

	Menu menu = new Menu(GroupMenu_PageHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	TitanMenu_SetTitle(menu, GROUPMENU_PATH, about);
	if (party && CommandExists("sm_party"))
	{
		if (Group_InParty(client))
		{
			menu.AddItem("party", "Your party");
		}
		else
		{
			menu.AddItem("wants", "Find a party");
		}
	}
	menu.AddItem("web", "Open on titan.tf");
	menu.ExitBackButton = true;
	bool shown = menu.Display(client, MENU_TIME_FOREVER);
	s_iPage[client] = shown ? slot : GROUPMENU_CLOSED;
}

public int GroupMenu_PageHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		s_iPage[client] = GROUPMENU_CLOSED;
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "party"))
		{
			FakeClientCommand(client, "sm_party");
			return 0;
		}
		if (StrEqual(info, "wants"))
		{
			FakeClientCommand(client, "sm_wants");
			return 0;
		}
		char url[256];
		g_cvWebUrl.GetString(url, sizeof(url));
		Titan_ShowSite(client, "Group contracts", url);
	}
	else if (action == MenuAction_Cancel)
	{
		s_iPage[client] = GROUPMENU_CLOSED;
		if (item == MenuCancel_ExitBack)
		{
			if (!Search_Back(client))
			{
				GroupMenu_DrawList(client);
			}
		}
	}
	return 0;
}
