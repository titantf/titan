// pets_tf2: the menus of this map's pet stadium (titantf/titan#6994), `!pets stadium`: who holds it, and what the player can
// do there: put a pet in, challenge the holder with up to 3 pets, feed their pet and call it back (stadium-view.sp reads and
// sends). The page of the stadium is the last row.

/** "<text><end>" in the width of a row: a long text is cut, its end stays. */
static void StadiumMenu_Row(char[] row, int maxlength, const char[] text, const char[] end)
{
	TitanMenu_Fit(row, maxlength - strlen(end), text, TITAN_MENU_WIDTH - strlen(end));
	StrCat(row, maxlength, end);
}

void StadiumMenu_Main(int client)
{
	char line[STADIUM_LINE], end[32], left[16], title[256], text[STADIUM_LINE];
	TitanMenu_Fit(line, sizeof line, g_StadiumView[client].name);
	FormatEx(title, sizeof title, "Animal Shelter - Pet Stadium\n%s", line);
	bool held = g_StadiumView[client].inside.Length > 0;
	if (held)
	{
		int now = GetTime(), since = g_StadiumView[client].heldSince;
		if (since > 0 && Wait_Text(now + (now - since), left, sizeof left))
			FormatEx(end, sizeof end, " for %s", left);
		FormatEx(text, sizeof text, "Held by %s", g_StadiumView[client].holder);
		StadiumMenu_Row(line, sizeof line, text, end);
	}
	else
		strcopy(line, sizeof line, "Nobody holds it. Take it!");
	Format(title, sizeof title, "%s\n%s", title, line);
	if (held && g_StadiumView[client].own)
		Format(title, sizeof title, "%s\nYou earn 10%% more XP on this map", title);
	if (g_StadiumView[client].todayCents > 0)
		Format(title, sizeof title, "%s\nYour pets earned $%d.%02d today", title, g_StadiumView[client].todayCents / 100, g_StadiumView[client].todayCents % 100);

	Menu menu = new Menu(StadiumMenu_MainHandler);
	menu.ExitBackButton = true;
	menu.SetTitle("%s\n \n", title);
	bool barred = Wait_Text(g_StadiumView[client].barredUntil, left, sizeof left);
	if (g_StadiumView[client].room)
	{
		strcopy(line, sizeof line, held ? "Add a pet of yours" : "Put a pet in");
		if (barred)
			Format(line, sizeof line, "%s (in %s)", line, left);
		menu.AddItem("put", line, barred ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	else if (held && !g_StadiumView[client].own)
	{
		strcopy(line, sizeof line, "Challenge them");
		bool wait = barred || Wait_Text(g_StadiumView[client].protectedUntil, left, sizeof left);
		if (wait)
			Format(line, sizeof line, "%s (in %s)", line, left);
		menu.AddItem("fight", line, wait ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	if (g_StadiumView[client].mine >= 0)
	{
		StadiumPet pet;
		g_StadiumView[client].inside.GetArray(g_StadiumView[client].mine, pet);
		FormatEx(end, sizeof end, " (%d%%)", pet.food);
		FormatEx(text, sizeof text, "Feed %s", pet.name);
		StadiumMenu_Row(line, sizeof line, text, end);
		menu.AddItem("feed", line);
		FormatEx(text, sizeof text, "Call %s", pet.name);
		StadiumMenu_Row(line, sizeof line, text, " back");
		menu.AddItem("back", line);
	}
	if (held)
	{
		FormatEx(line, sizeof line, "Pets inside (%d)", g_StadiumView[client].inside.Length);
		menu.AddItem("inside", line);
	}
	menu.AddItem("site", "Open on titan.tf");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int StadiumMenu_MainHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		if (Item_Filled(client))
			ShowMain(client);
		else
			ShowOwn(client);
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		g_StadiumView[client].picks = 0;
		if (StrEqual(info, "put"))
			StadiumMenu_Pick(client, false);
		else if (StrEqual(info, "fight"))
			StadiumMenu_Pick(client, true);
		else if (StrEqual(info, "feed"))
			StadiumMenu_Food(client);
		else if (StrEqual(info, "back"))
			StadiumMenu_AskBack(client);
		else if (StrEqual(info, "inside"))
			StadiumMenu_Inside(client);
		else
			ShowStadiumPage(client);
	}
	return 0;
}

/** The player's pets at home: one to put in, or up to STADIUM_PICKS to fight with. `first` is the row to open at. */
static void StadiumMenu_Pick(int client, bool fight, int first = 0)
{
	ArrayList pets = g_StadiumView[client].pets;
	if (pets.Length == 0)
	{
		ShowNote(client, "Pet Stadium", "You have no pet at home.\nPets hatch from Pet Eggs: you\nfind some while you play, or buy\none in the shop on titan.tf.");
		return;
	}
	Menu menu = new Menu(fight ? StadiumMenu_FightHandler : StadiumMenu_PutHandler);
	menu.ExitBackButton = true;
	char line[STADIUM_LINE], end[32], info[8], text[STADIUM_LINE];
	if (fight)
	{
		menu.SetTitle("Animal Shelter - Challenge\nPick up to %d pets. They fight in\nthis order, for 15%% food each.\n \n", STADIUM_PICKS);
		int picks = g_StadiumView[client].picks;
		FormatEx(line, sizeof line, picks == 0 ? "Fight (pick a pet first)" : picks == 1 ? "Fight with 1 pet" : "Fight with %d pets", picks);
		menu.AddItem("go", line, picks == 0 ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	else
		menu.SetTitle("Animal Shelter - Pet Stadium\nWhich pet goes in? It stays until\nits food is gone, or 3 days.\n \n");
	StadiumPet pet;
	for (int i = 0; i < pets.Length; i++)
	{
		pets.GetArray(i, pet);
		bool ready = StrEqual(pet.state, "ready");
		if (ready)
			FormatEx(end, sizeof end, ", %d power", pet.power);
		else
			strcopy(end, sizeof end, StrEqual(pet.state, "baby") ? " (baby)" : StrEqual(pet.state, "hungry") ? " (too hungry)" : " (in a trade)");
		int place = fight ? StadiumMenu_Picked(client, i) : -1;
		if (place >= 0)
			FormatEx(text, sizeof text, "[%d] %s", place + 1, pet.name);
		else
			strcopy(text, sizeof text, pet.name);
		StadiumMenu_Row(line, sizeof line, text, end);
		IntToString(i, info, sizeof info);
		menu.AddItem(info, line, ready ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	}
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

/** The turn of a picked pet, from 0; -1 when it is not picked. */
static int StadiumMenu_Picked(int client, int row)
{
	for (int i = 0; i < g_StadiumView[client].picks; i++)
	{
		if (g_StadiumView[client].pick[i] == row)
			return i;
	}
	return -1;
}

/** Picks a pet, or takes it out again. */
static void StadiumMenu_Toggle(int client, int row)
{
	int at = StadiumMenu_Picked(client, row), picks = g_StadiumView[client].picks;
	if (at >= 0)
	{
		for (int i = at; i < picks - 1; i++)
			g_StadiumView[client].pick[i] = g_StadiumView[client].pick[i + 1];
		g_StadiumView[client].picks--;
	}
	else if (picks < STADIUM_PICKS)
		g_StadiumView[client].pick[g_StadiumView[client].picks++] = row;
	else
		PrintToChat(client, TITAN_TAG ... "You can fight with %d pets. Press one of them again to leave it at home.", STADIUM_PICKS);
}

public int StadiumMenu_PutHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		StadiumMenu_Main(client);
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		StadiumPet pet;
		g_StadiumView[client].pets.GetArray(StringToInt(info), pet);
		JSONObject payload = new JSONObject();
		payload.SetString("pet", pet.copy);
		StadiumMenu_Send(client, STADIUM_PUT, TITAN_EV_ITEMS_STADIUM_PLACE, payload, pet.name);
	}
	return 0;
}

public int StadiumMenu_FightHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		StadiumMenu_Main(client);
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		if (StrEqual(info, "go"))
			StadiumMenu_Fight(client);
		else
		{
			StadiumMenu_Toggle(client, StringToInt(info));
			// With all picked, "Fight" is what comes next: back to the page it is on.
			StadiumMenu_Pick(client, true, g_StadiumView[client].picks == STADIUM_PICKS ? 0 : menu.Selection);
		}
	}
	return 0;
}

static void StadiumMenu_Fight(int client)
{
	StadiumPet pet;
	JSONArray pets = new JSONArray();
	for (int i = 0; i < g_StadiumView[client].picks; i++)
	{
		g_StadiumView[client].pets.GetArray(g_StadiumView[client].pick[i], pet);
		pets.PushString(pet.copy);
	}
	JSONObject payload = new JSONObject();
	payload.Set("pets", pets);
	delete pets;
	char count[8];
	IntToString(g_StadiumView[client].picks, count, sizeof count);
	StadiumMenu_Send(client, STADIUM_FIGHT, TITAN_EV_ITEMS_STADIUM_CHALLENGE, payload, count);
}

static void StadiumMenu_Food(int client)
{
	ArrayList foods = g_StadiumView[client].foods;
	if (foods.Length == 0)
	{
		ShowNote(client, "Pet Stadium", "You have no pet food.\nYou can get some in the shop\non titan.tf.");
		return;
	}
	StadiumPet pet;
	g_StadiumView[client].inside.GetArray(g_StadiumView[client].mine, pet);
	char line[STADIUM_LINE], end[32];
	FormatEx(end, sizeof end, ", %d%% food", pet.food);
	StadiumMenu_Row(line, sizeof line, pet.name, end);
	Menu menu = new Menu(StadiumMenu_FoodHandler);
	menu.ExitBackButton = true;
	menu.SetTitle("Animal Shelter - Feed Pet\n%s\n \n", line);
	StadiumFood food;
	for (int i = 0; i < foods.Length; i++)
	{
		foods.GetArray(i, food);
		FormatEx(end, sizeof end, " (%d)", food.count);
		StadiumMenu_Row(line, sizeof line, food.name, end);
		menu.AddItem(food.key, line);
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int StadiumMenu_FoodHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		StadiumMenu_Main(client);
	else if (action == MenuAction_Select)
	{
		char key[FOOD_LEN];
		menu.GetItem(item, key, sizeof key);
		StadiumPet pet;
		g_StadiumView[client].inside.GetArray(g_StadiumView[client].mine, pet);
		JSONObject payload = new JSONObject();
		payload.SetString("food", key);
		StadiumMenu_Send(client, STADIUM_FEED, TITAN_EV_ITEMS_STADIUM_FEED, payload, pet.name);
	}
	return 0;
}

/** Calling the last pet back gives the stadium away, so it is asked once more. */
static void StadiumMenu_AskBack(int client)
{
	StadiumPet pet;
	g_StadiumView[client].inside.GetArray(g_StadiumView[client].mine, pet);
	char line[STADIUM_LINE], text[STADIUM_LINE];
	FormatEx(text, sizeof text, "Call %s", pet.name);
	StadiumMenu_Row(line, sizeof line, text, " back?");
	Menu menu = new Menu(StadiumMenu_BackHandler);
	menu.ExitBackButton = true;
	menu.SetTitle("Animal Shelter - Pet Stadium\n%s\n%s\n \n", line,
		g_StadiumView[client].inside.Length == 1 ? "Then nobody holds the stadium." : "The other pets stay there.");
	menu.AddItem("", "Yes, call it back");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int StadiumMenu_BackHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		StadiumMenu_Main(client);
	else if (action == MenuAction_Select)
	{
		StadiumPet pet;
		g_StadiumView[client].inside.GetArray(g_StadiumView[client].mine, pet);
		StadiumMenu_Send(client, STADIUM_BACK, TITAN_EV_ITEMS_STADIUM_CALL_BACK, new JSONObject(), pet.name);
	}
	return 0;
}

/** The pets in the stadium in the order they fight, each with its owner. */
static void StadiumMenu_Inside(int client)
{
	char line[STADIUM_LINE], end[40], text[STADIUM_LINE];
	StadiumPet pet;
	Panel panel = TitanMenu_Page("Animal Shelter - Pets Inside");
	for (int i = 0; i < g_StadiumView[client].inside.Length; i++)
	{
		g_StadiumView[client].inside.GetArray(i, pet);
		FormatEx(text, sizeof text, "%d. %s", i + 1, pet.name);
		FormatEx(end, sizeof end, ", %d power", pet.power);
		StadiumMenu_Row(line, sizeof line, text, end);
		panel.DrawText(line);
		FormatEx(end, sizeof end, ", %d%% food", pet.food);
		FormatEx(text, sizeof text, "   of %s", pet.player[0] == '\0' ? "a player" : pet.player);
		StadiumMenu_Row(line, sizeof line, text, end);
		panel.DrawText(line);
	}
	TitanMenu_PageEnd(panel, true, false);
	panel.Send(client, StadiumMenu_InsideHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int StadiumMenu_InsideHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action == MenuAction_Select && key == TITAN_MENU_KEY_BACK)
		StadiumMenu_Main(client);
	return 0;
}
