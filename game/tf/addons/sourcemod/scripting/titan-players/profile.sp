// titan-players: profile viewer (legacy titan/profile.sp). !profile [name]
// lists the players (or opens one), shows user id, country, session time,
// level/XP, ranks and balances, plus a statistics page. Everything comes from
// the cached snapshot; nothing is queried. Fixes the legacy KDR, which used
// the viewer's kills instead of the target's.

void Profile_Init()
{
	RegConsoleCmd("sm_p", Command_Profiles, "View player profiles");
	RegConsoleCmd("sm_pro", Command_Profiles, "View player profiles");
	RegConsoleCmd("sm_prof", Command_Profiles, "View player profiles");
	RegConsoleCmd("sm_profile", Command_Profiles, "View player profiles");
	RegConsoleCmd("sm_profiles", Command_Profiles, "View player profiles");
}

public Action Command_Profiles(int client, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args > 0)
	{
		char pattern[MAX_NAME_LENGTH];
		GetCmdArgString(pattern, sizeof(pattern));
		StripQuotes(pattern);
		int target = FindTarget(client, pattern, true, false);
		if (target > 0)
		{
			Profile_Show(client, target);
		}
		return Plugin_Handled;
	}
	Menu menu = new Menu(Menu_Profiles, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Profiles\n \n");
	menu.AddItem("web", "[Web UI: My Profile]");
	char id[16], name[MAX_NAME_LENGTH];
	IntToString(GetClientUserId(client), id, sizeof(id));
	menu.AddItem(id, "Mine");
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != client && Players_IsHuman(i))
		{
			IntToString(GetClientUserId(i), id, sizeof(id));
			GetClientName(i, name, sizeof(name));
			menu.AddItem(id, name);
		}
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
	return Plugin_Handled;
}

public int Menu_Profiles(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[16];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "web"))
			{
				char steamId[24], path[64];
				GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId));
				Format(path, sizeof(path), "/u/%s", steamId);
				Motd_OpenSite(client, path);
			}
			else
			{
				int target = GetClientOfUserId(StringToInt(info));
				if (target > 0)
				{
					Profile_Show(client, target);
				}
			}
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Today_Show(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

static bool Profile_IsPlus(int target)
{
	return g_Player[target].plus || CheckCommandAccess(target, "custom6_admin", ADMFLAG_CUSTOM6, false);
}

/** XP inside the current level and the level's span (display). */
void Profile_LevelXp(int target, int &current, int &span)
{
	int level = g_Player[target].level;
	if (g_Player[target].score <= 25000)
	{
		span = level <= 1 ? 2000 : 1000;
	}
	else
	{
		span = 20000;
	}
	current = RoundToFloor(g_Player[target].levelProgress * float(span));
}

void Profile_Show(int client, int target)
{
	if (!Players_IsHuman(target))
	{
		return;
	}
	char userId[32], level[16], xp[16], span[16], total[16], rank[16], national[16], gems[16], credits[24], lucky[16];
	int current, levelSpan;
	Profile_LevelXp(target, current, levelSpan);
	strcopy(userId, sizeof(userId), g_Player[target].userId);
	Titan_FormatNumber(g_Player[target].level, level, sizeof(level));
	Titan_FormatNumber(current, xp, sizeof(xp));
	Titan_FormatNumber(levelSpan, span, sizeof(span));
	Titan_FormatNumber(g_Player[target].score, total, sizeof(total));
	Titan_FormatNumber(g_Player[target].rankGlobal, rank, sizeof(rank));
	Titan_FormatNumber(g_Player[target].rankNational, national, sizeof(national));
	Titan_FormatNumber(g_Player[target].gems, gems, sizeof(gems));
	Titan_FormatCredits(g_Player[target].credits, credits, sizeof(credits));
	Titan_FormatNumber(g_Player[target].lucky, lucky, sizeof(lucky));

	Menu menu = new Menu(Menu_Profile, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("%N's Profile\n%s\n \nUser Id: %s\nCountry: %s\nSession: %.0f min\n \nLevel: %s\nXP: %s / %s\nTotal XP: %s\nGlobal Rank: #%s\nNational Rank: #%s\n \nGems: %s\nCredits: %s\nLucky Coins: %s\n \n",
		target, Profile_IsPlus(target) ? "Titan Plus" : "Player", userId[0] != '\0' ? userId : "-",
		g_Player[target].country[0] != '\0' ? g_Player[target].country : "Unknown", GetClientTime(target) / 60.0,
		level, xp, span, total, rank, national, gems, credits, lucky);
	char info[24];
	Format(info, sizeof(info), "%d,Statistics", GetClientUserId(target));
	menu.AddItem(info, "Statistics");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_Profile(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[24], parts[2][16];
			menu.GetItem(item, info, sizeof(info));
			ExplodeString(info, ",", parts, sizeof(parts), sizeof(parts[]));
			int target = GetClientOfUserId(StringToInt(parts[0]));
			if (target > 0 && StrEqual(parts[1], "Statistics"))
			{
				Profile_ShowStatistics(client, target);
			}
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Command_Profiles(client, 0);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

void Profile_ShowStatistics(int client, int target)
{
	Menu menu = new Menu(Menu_ProfileStatistics, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("%N's Statistics\n%s\n \n", target, Profile_IsPlus(target) ? "Titan Plus" : "Player");
	char id[16], text[512], kills[16], assists[16], deaths[16], rounds[16];
	IntToString(GetClientUserId(target), id, sizeof(id));
	Titan_FormatNumber(g_Player[target].kills, kills, sizeof(kills));
	Titan_FormatNumber(g_Player[target].assists, assists, sizeof(assists));
	Titan_FormatNumber(g_Player[target].deaths, deaths, sizeof(deaths));
	Titan_FormatNumber(g_Player[target].roundsWon, rounds, sizeof(rounds));
	Format(text, sizeof(text), "PvP\n  Kills: %s\n  Crit Kills: -\n  Assists: %s\n  Deaths: %s\n  KDR: %.2f\n  Headshots: -\n  Backstabs: -\n  Deflects: -\n  Rounds Won: %s\n \n",
		kills, assists, deaths, Players_Kdr(g_Player[target].kills, g_Player[target].deaths), rounds);
	menu.AddItem(id, text);
	Titan_FormatNumber(g_Player[target].robotKills, kills, sizeof(kills));
	Titan_FormatNumber(g_Player[target].robotAssists, assists, sizeof(assists));
	Titan_FormatNumber(g_Player[target].robotDeaths, deaths, sizeof(deaths));
	Format(text, sizeof(text), "PvE\n  Kills: %s\n  Assists: %s\n  Deaths: %s\n  KDR: %.2f\n  G. Kills: -\n  G. Assists: -\n  G. Deaths: -\n  Waves Won: -\n  Missions Completed: -\n \n",
		kills, assists, deaths, Players_Kdr(g_Player[target].robotKills, g_Player[target].robotDeaths));
	menu.AddItem(id, text);
	menu.AddItem(id, "Titan\n  Items Used: -\n  Consumables Used: -\n  Chests Opened: -\n  S. Drop Fragments: -\n  S. Chests Opened: -\n \n");
	menu.AddItem(id, "Back");
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_ProfileStatistics(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		char id[16];
		menu.GetItem(item, id, sizeof(id));
		int target = GetClientOfUserId(StringToInt(id));
		if (target > 0)
		{
			Profile_Show(client, target);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}
