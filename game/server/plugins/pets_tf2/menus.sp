// pets_tf2: the Animal Shelter menu (!pets, `!pets feed` and `!pets title`) of the pet in the player's Pet slot,
// !petname, !petstatus and !reloadpets. A pet is an item (titantf/titan#2012): without one in the Pet slot !pets lists
// the player's own pets (own-menu.sp). Staff have a list of their own (staff.sp).

public Action Command_Menu(int client, int args)
{
	if (client < 1 || !IsClientInGame(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "This command is for players in the game.");
		return Plugin_Handled;
	}
	char word[16];
	GetCmdArg(1, word, sizeof word);
	if (StrEqual(word, "feed", false))
		ShowFeed(client); // the player's pets when none is in their Pet slot
	else if (StrEqual(word, "title", false) || StrEqual(word, "titles", false))
		ShowTitles(client);
	else if (StrEqual(word, "trips", false) || StrEqual(word, "trip", false) || StrEqual(word, "expeditions", false))
		ShowTrips(client);
	else if (StrEqual(word, "stadium", false) || StrEqual(word, "stadiums", false))
		ShowStadium(client);
	else
		ShowMain(client);
	return Plugin_Handled;
}

/** The page of the pet expeditions (titantf/titan#3612), signed in: send pets out, see who is away, collect. */
void ShowTrips(int client)
{
	ShowPetPage(client, "Pet expeditions", "/pets/expeditions");
}

/** A page of titan.tf about pets, signed in. */
void ShowPetPage(int client, const char[] title, const char[] path)
{
	char site[128], url[256];
	ConVar cv = FindConVar("titan_site_url"); // of titan-players
	if (cv != null)
		cv.GetString(site, sizeof site);
	int len = strlen(site);
	if (len == 0)
		strcopy(site, sizeof site, "https://titan.tf");
	else if (site[len - 1] == '/')
		site[len - 1] = '\0';
	FormatEx(url, sizeof url, "%s%s", site, path);
	Titan_ShowSite(client, title, url);
}

public Action Command_Reload(int client, int args)
{
	LoadConfig();
	Pets_CheckAll();
	ReplyToCommand(client, "Pets config has been successfully reloaded.");
	return Plugin_Handled;
}

public Action Command_Name(int client, int args)
{
	if (client < 1 || !IsClientInGame(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "This command is for players in the game.");
		return Plugin_Handled;
	}
	char name[256];
	GetCmdArgString(name, sizeof name);
	StripQuotes(name);
	if (Item_Filled(client)) // the name of an item is saved with it, and checked there
	{
		Food_Rename(client, name);
		return Plugin_Handled;
	}
	Access_Check(client);
	if (Loan_Type(client) > 0)
	{
		PrintToChat(client, TITAN_TAG ... "This pet stays with you until the map ends, so it can't get a name.");
		return Plugin_Handled;
	}
	if (OwnPet(client) == 0) // only a staff pet keeps its name here
	{
		PrintToChat(client, TITAN_TAG ... "You have no pet with you. Type !pets to pick one.");
		return Plugin_Handled;
	}
	Titan_Utf8Clean(name);
	TrimString(name);
	if (strlen(name) < 2) // a shorter one counts as no name; without a name the old one stays
	{
		PrintToChat(client, TITAN_TAG ... "Type /petname <name> to give your pet a name of 2 letters or more.");
		return Plugin_Handled;
	}
	strcopy(g_Name[client], sizeof g_Name[], name);
	Titan_Utf8Clean(g_Name[client]); // a long name may be cut inside a letter
	if (AreClientCookiesCached(client))
		g_cName.Set(client, g_Name[client]);
	PrintToChat(client, TITAN_TAG ... "Your pet is now called %s.", g_Name[client]);
	return Plugin_Handled;
}

/**
 * An answer that is no list, on a page of its own with Back to the pet menu (titantf/titan#3578). As a chat line with
 * the pet menu open again it looked as if the choice did nothing. The caller breaks `text` at TITAN_MENU_WIDTH.
 */
void ShowNote(int client, const char[] title, const char[] text)
{
	char path[64];
	FormatEx(path, sizeof path, "Animal Shelter - %s", title);
	Panel panel = TitanMenu_Page(path);
	panel.DrawText(text);
	TitanMenu_PageEnd(panel, true, false);
	panel.Send(client, Note_Handler, MENU_TIME_FOREVER);
	delete panel;
}

public int Note_Handler(Menu menu, MenuAction action, int client, int key)
{
	if (action == MenuAction_Select && key == TITAN_MENU_KEY_BACK)
		ShowMain(client);
	return 0;
}

/** The menu of the pet in the Pet slot; without one, the list of the player's pets. */
void ShowMain(int client)
{
	Access_Check(client);
	if (!Item_Filled(client))
	{
		ShowOwn(client);
		return;
	}
	char name[NAME_LEN], shown[NAME_LEN];
	Pet_Name(client, name, sizeof name);
	TitanMenu_Fit(shown, sizeof shown, name, TITAN_MENU_WIDTH - strlen(", level 10"));
	Menu menu = new Menu(Main_Handler);
	char age[AGE_LEN];
	Age_Title(client, age, sizeof age);
	menu.SetTitle("Animal Shelter\n%s, level %d%s%s\n \n", shown, g_Item[client].level, age[0] == '\0' ? "" : "\n", age);
	menu.AddItem("0", "Check Health");
	menu.AddItem("1", "Change Pet");
	if (g_FoodLive)
	{
		menu.AddItem("2", "Feed Pet");
		menu.AddItem("3", "Pet Title");
	}
	menu.AddItem("4", "Name Your Pet");
	menu.AddItem("6", "Change Look");
	if (g_FoodLive)
	{
		menu.AddItem("8", "Expeditions");
		menu.AddItem("9", "Pet Stadium");
	}
	if (Stray_Live())
		menu.AddItem("7", "Stray Pets");
	if (Staff_Has(client))
		menu.AddItem("5", "Staff Pets");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Main_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		switch (StringToInt(info))
		{
			case 0: Command_Status(client, 0);
			case 1: ShowOwn(client);
			case 2: ShowFeed(client);
			case 3: ShowTitles(client);
			case 4: ShowNote(client, "Name Your Pet", "Type this in chat:\n/petname <name>");
			case 5: ShowStaff(client, 0);
			case 6: ShowLooks(client);
			case 7: StrayMenu_Help(client);
			case 8: ShowTrips(client);
			case 9: ShowStadium(client);
		}
	}
	return 0;
}

public Action Command_Status(int client, int args)
{
	if (client < 1 || !IsClientInGame(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "This command is for players in the game.");
		return Plugin_Handled;
	}
	Access_Check(client);
	int type = OwnPet(client);
	if (Loan_Type(client) > 0)
	{
		char text[NAME_LEN + 80];
		FormatEx(text, sizeof text, "%s\nstays with you until the map\nends. Then your own pet is back.", g_Pet[type].name);
		ShowNote(client, "Check Health", text);
		return Plugin_Handled;
	}
	if (type == 0)
	{
		if (Item_Filled(client))
			ShowNote(client, "Check Health", "Your pet can't come out here:\nthis server does not have\nits model.");
		else
			ShowMain(client); // without a pet: their pets, or where eggs come from
		return Plugin_Handled;
	}
	if (strlen(g_Name[client]) < 2)
		strcopy(g_Name[client], sizeof g_Name[], UNNAMED);

	char line[2 * NAME_LEN + PERKS_LEN];
	Panel panel = new Panel();
	Pet_Title(client, type, line, sizeof line);
	panel.SetTitle(line);
	if (Item_Filled(client))
	{
		if (type != Item_Kind(client, type))
		{
			FormatEx(line, sizeof line, "Looks like: %s", g_Pet[type].name);
			panel.DrawText(line);
		}
		FormatEx(line, sizeof line, "%s, level %d", g_Item[client].rarity[0] == '\0' ? "Pet" : g_Item[client].rarity, g_Item[client].level);
		panel.DrawText(line);
		if (Age_Title(client, line, sizeof line))
			panel.DrawText(line);
		if (g_Item[client].birthday)
			panel.DrawText("Today is its birthday!");
		if (g_Item[client].title[0] != '\0')
		{
			FormatEx(line, sizeof line, "Title: %s", g_Item[client].title);
			panel.DrawText(line);
		}
		FormatEx(line, sizeof line, "Hunger: %s", g_HungerWord[g_Item[client].hunger]);
		panel.DrawText(line);
		FormatEx(line, sizeof line, "Personality: %s", g_MoodWord[g_Item[client].mood]);
		panel.DrawText(line);
		if (g_Item[client].attack > 0)
		{
			FormatEx(line, sizeof line, "Attack %d, Defence %d\nHealth %d", g_Item[client].attack, g_Item[client].defence, g_Item[client].health);
			panel.DrawText(line);
		}
		FormatEx(line, sizeof line, "Perks: %s", g_Item[client].perks[0] == '\0' ? "none" : g_Item[client].perks);
		ReplaceString(line, sizeof line, ", ", "\n"); // a second perk gets a line of its own: both are too long for one
		panel.DrawText(line);
	}
	else if (g_cvMood.BoolValue)
	{
		int mood = g_Happiness[client];
		if (mood == 0)
			strcopy(line, sizeof line, "Mood: Unknown");
		else if (mood >= 16)
			strcopy(line, sizeof line, "Mood: Supreme");
		else if (mood >= 8)
			strcopy(line, sizeof line, "Mood: Content");
		else if (mood >= 4)
			strcopy(line, sizeof line, "Mood: Poor");
		else
			strcopy(line, sizeof line, "Mood: Terrible");
		panel.DrawText(line);
	}
	panel.DrawItem("Back");
	panel.Send(client, Status_Handler, MENU_TIME_FOREVER);
	delete panel;
	return Plugin_Handled;
}

public int Status_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
		ShowMain(client);
	return 0;
}
