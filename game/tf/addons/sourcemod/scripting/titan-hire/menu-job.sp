// titan-hire: the screens of a player's own question or job in `!farmmarket`
// (menu.sp has the offers): answer it, take it back, go to the spot, end it.

/** The player's own question or job; the first screen without one. */
void Menu_ShowJob(int client)
{
	int job = Hire_JobOf(client);
	if (job == -1)
	{
		Menu_Open(client);
		return;
	}
	char steamId[HIRE_STEAM_LEN], text[256];
	Hire_SteamOf(client, steamId, sizeof(steamId));
	bool isTarget = StrEqual(g_Jobs[job].target, steamId);
	bool isAsker = StrEqual(g_Jobs[job].asker, steamId);
	Menu menu = new Menu(Menu_JobHandler);
	if (Hire_IsOpen(job))
	{
		Panel_Text(client, job, text, sizeof(text));
		Titan_MenuTitle(menu, "Farm Market -> Your job\n%s\n%d of %d minutes worked", text, Hire_Minutes(job), g_Jobs[job].minutes);
		Menu_AddAction(menu, "look", job, "Refresh");
		if (isTarget)
		{
			Menu_AddAction(menu, "spot", job, "Go to my spot");
		}
		Menu_AddAction(menu, "stop", job, "End the job");
	}
	else
	{
		char name[HIRE_NAME_LEN];
		Hire_NameOf(job, isTarget, name, sizeof(name));
		Menu_Terms(g_Jobs[job].minutes, g_Jobs[job].price, g_Jobs[job].feePercent, isTarget, text, sizeof(text));
		int left = Hire_Left(g_Jobs[job].answerIn, g_Jobs[job].at);
		Titan_MenuTitle(menu, "Farm Market -> %s\n%s\n%d %s left to answer", name, text, left, left == 1 ? "second" : "seconds");
		if (isAsker)
		{
			Menu_AddAction(menu, "end", job, "Take my question back");
		}
		else
		{
			Titan_MenuOffWeapons(menu); // an offer opens by itself
			Menu_AddAction(menu, "yes", job, isTarget ? "Yes, I stand as the target" : "Yes, hire this player");
			Menu_AddAction(menu, "no", job, "No, thanks");
		}
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

/** An item that remembers its job: another one may be on by the time it is chosen. */
static void Menu_AddAction(Menu menu, const char[] action, int job, const char[] label)
{
	char info[48];
	FormatEx(info, sizeof(info), "%s:%s", action, g_Jobs[job].id);
	menu.AddItem(info, label);
}

public int Menu_JobHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[48], parts[2][HIRE_ID_LEN];
		menu.GetItem(param, info, sizeof(info));
		ExplodeString(info, ":", parts, sizeof(parts), sizeof(parts[]));
		if (StrEqual(parts[0], "yes") || StrEqual(parts[0], "no"))
		{
			Actions_Answer(client, parts[1], StrEqual(parts[0], "yes"));
		}
		else if (StrEqual(parts[0], "end"))
		{
			Actions_End(client, parts[1]);
		}
		else if (StrEqual(parts[0], "stop"))
		{
			Menu_ShowStop(client, parts[1]);
		}
		else if (StrEqual(parts[0], "spot"))
		{
			Menu_GoToSpot(client, parts[1]);
		}
		else
		{
			Menu_ShowJob(client);
		}
	}
	return 0;
}

static void Menu_GoToSpot(int client, const char[] jobId)
{
	int job = Hire_FindJob(jobId);
	if (job == -1)
	{
		Titan_PrintToChat(client, "This job is over already.");
		return;
	}
	int hirer, target;
	Board_Players(job, hirer, target);
	if (target == client && !Clock_Place(job, hirer, target))
	{
		Titan_PrintToChat(client, "You are there already, or it does not work right now. %s!afk%s puts you in the enemy spawn too.",
			TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT);
	}
	Menu_ShowJob(client);
}

/** Ending early: both the split and the way back. */
static void Menu_ShowStop(int client, const char[] jobId)
{
	int job = Hire_FindJob(jobId);
	if (job == -1)
	{
		Titan_PrintToChat(client, "This job is over already.");
		return;
	}
	int minutes = Hire_Minutes(job);
	Menu menu = new Menu(Menu_JobHandler);
	Titan_MenuTitle(menu, "Farm Market -> End the job\n%d full %s worked.\nThe target gets %d gems,\n%d gems go back to the hirer.",
		minutes, minutes == 1 ? "minute was" : "minutes were", Hire_Payout(minutes, g_Jobs[job].price, g_Jobs[job].feePercent),
		g_Jobs[job].total - minutes * g_Jobs[job].price);
	Menu_AddAction(menu, "end", job, "End it now");
	Menu_AddAction(menu, "look", job, "Go on");
	menu.Display(client, MENU_TIME_FOREVER);
}
