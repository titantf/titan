// titan-mvm: the !times menu (#1443), the waves of the run with their times, stars and best times. The run itself is
// times.sp's.

public Action Command_Times(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "%sThe times are a menu in the game.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	Times_Menu(client);
	return Plugin_Handled;
}

/** Rows on a page of the !times menu: a wave takes two lines, and a page holds 511 bytes. */
#define TIMES_MENU_ROWS 5

static void Times_Menu(int client)
{
	char run[TIMES_LEN], rank[80], line[128], stars[128], lost[32];
	bool last, other;
	bool shown = Times_Shown(last, other);
	Times_Text(Times_RunMs(), run, sizeof(run));
	Times_Rank(rank, sizeof(rank));
	Titan_WrapText(rank, rank, sizeof(rank));
	if (!(shown && other) && Rating_Times(stars, sizeof(stars)))
	{
		Format(stars, sizeof(stars), "\n%s", stars);
	}
	Menu menu = new Menu(Times_OnMenu);
	if (!shown)
	{
		Titan_MenuTitle(menu, "Run times\nThe won waves of a run count." ... FIT_FILLER, stars);
	}
	else
	{
		if (Times_Lost() > 0)
		{
			FormatEx(lost, sizeof(lost), ", lost tries: %d", Times_Lost());
		}
		Titan_MenuTitle(menu, "%s %s%s\n%s" ... FIT_FILLER, last ? "Last run" : "This run", run, lost, rank, stars);
	}
	menu.AddItem("records", "Star times and best runs");
	int waves = Mvm_TotalWaves();
	for (int wave = 1; wave <= TIMES_WAVES; wave++)
	{
		int ms = shown ? Times_WonMs(wave) : 0;
		if (shown && other)
		{
			if (ms > 0)
			{
				Times_Text(ms, run, sizeof(run));
				FormatEx(line, sizeof(line), "Wave %d: %s", wave, run);
				menu.AddItem("", line, ITEMDRAW_DISABLED);
			}
		}
		else if ((wave <= waves || ms > 0) && Rating_WaveLine(client, wave, ms, line, sizeof(line)))
		{
			menu.AddItem("", line, ITEMDRAW_DISABLED);
		}
	}
	if (menu.ItemCount == 1)
	{
		menu.AddItem("", "No wave won yet", ITEMDRAW_DISABLED);
	}
	menu.Pagination = TIMES_MENU_ROWS;
	Titan_FitMenu(menu, "run times menu");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Times_OnMenu(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		Records_OpenHere(client); // the one row that can be picked
	}
	return 0;
}
