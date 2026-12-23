// pets_tf2: the Animal Shelter menu (!pets), adoption (a list for each pet group, #1444), dye, breed, !petname,
// !petstatus and !reloadpets.

#define NO_PET "-1" // the "No Pet" item of the group menu

public Action Command_Menu(int client, int args)
{
	if (client > 0 && IsClientInGame(client))
		ShowMain(client);
	return Plugin_Handled;
}

public Action Command_Reload(int client, int args)
{
	LoadConfig();
	Anim_CheckAll();
	ReplyToCommand(client, "Pets config has been successfully reloaded.");
	return Plugin_Handled;
}

public Action Command_Name(int client, int args)
{
	if (client < 1 || !IsClientInGame(client))
		return Plugin_Handled;
	GetCmdArgString(g_Name[client], sizeof g_Name[]);
	StripQuotes(g_Name[client]);
	TrimString(g_Name[client]);
	if (AreClientCookiesCached(client))
		g_cName.Set(client, g_Name[client]);
	return Plugin_Handled;
}

void ShowMain(int client)
{
	Access_Check(client);
	int type = PetType(client);
	Menu menu = new Menu(Main_Handler);
	menu.SetTitle("Animal Shelter\n \n");
	menu.AddItem("0", "Check Health");
	menu.AddItem("1", "Adopt Pet");
	menu.AddItem("2", "Dye Pet", type > 0 && g_Pet[type].canBeColored ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.AddItem("3", "Change Breed", type > 0 && g_Pet[type].skins > 1 ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	if (StrEqual(g_Name[client], UNNAMED))
		PrintToChat(client, "\x01" ... COLOR_GREY ... "Tip | " ... COLOR_WHITE ... "You do not have a name for your pet yet. Type "
			... COLOR_BLUE ... "/petname <name> " ... COLOR_WHITE ... "in chat to give your pet a name.");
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
			case 1: ShowGroups(client);
			case 2: ShowDye(client, 0);
			case 3: ShowBreed(client, 0);
		}
	}
	return 0;
}

/** Whether the player sees pet `i` in its list. A locked Titan+ pet shows, a staff pet only to staff. */
static bool PetListed(int client, int i)
{
	if (g_Pet[i].missing)
		return false; // the server has no model for it (#48)
	if (strlen(g_Pet[i].name) < 2)
		return false;
	return PetAllowed(client, i) || (g_Pet[i].group == GROUP_PLUS && !g_Pet[i].hidden);
}

static void AdoptTitle(int client, Menu menu, const char[] title)
{
	int type = PetType(client);
	int locked = LockedPet(client);
	if (type > 0)
		menu.SetTitle("Animal Shelter - %s\nAdopted Pet: %s\n \n", title, g_Pet[type].name);
	else if (locked > 0 && g_Pet[locked].group == GROUP_PLUS)
		menu.SetTitle("Animal Shelter - %s\nSaved Pet: %s (needs Titan+)\n \n", title, g_Pet[locked].name);
	else
		menu.SetTitle("Animal Shelter - %s\nAdopted Pet: None :(\n \n", title);
}

/** Adopt Pet: the groups, each opens its list (#1444). */
void ShowGroups(int client)
{
	Access_Check(client);
	int count[GROUP_COUNT];
	for (int i = 1; i <= g_PetCount; i++)
	{
		if (PetListed(client, i))
			count[g_Pet[i].group]++;
	}
	Menu menu = new Menu(Groups_Handler);
	menu.ExitBackButton = true;
	AdoptTitle(client, menu, "Adoption");
	menu.AddItem(NO_PET, "No Pet");
	char info[8], text[64];
	for (int group = 0; group < GROUP_COUNT; group++)
	{
		if (count[group] == 0)
			continue;
		IntToString(group, info, sizeof info);
		FormatEx(text, sizeof text, "%s Pets (%d)", g_GroupName[group], count[group]);
		menu.AddItem(info, text);
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Groups_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowMain(client);
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		if (StrEqual(info, NO_PET))
		{
			Adopt(client, 0);
			ShowGroups(client);
		}
		else
			ShowAdopt(client, StringToInt(info), 0);
	}
	return 0;
}

void ShowAdopt(int client, int group, int first)
{
	Access_Check(client);
	Menu menu = new Menu(Adopt_Handler);
	menu.ExitBackButton = true;
	char info[8], text[NAME_LEN + 16];
	FormatEx(text, sizeof text, "%s Pets", g_GroupName[group]);
	AdoptTitle(client, menu, text);
	for (int i = 1; i <= g_PetCount; i++)
	{
		if (g_Pet[i].group != group || !PetListed(client, i))
			continue;
		IntToString(i, info, sizeof info);
		// A locked pet can be chosen: the answer says how to get Titan+.
		FormatEx(text, sizeof text, PetAllowed(client, i) ? "%s" : "%s (Titan+)", g_Pet[i].name);
		menu.AddItem(info, text);
	}
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int Adopt_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowGroups(client);
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		int type = StringToInt(info);
		int position = GetMenuSelectionPosition();
		if (!PetExists(type)) // pets.cfg was read again while the menu was open
		{
			ShowGroups(client);
			return 0;
		}
		Adopt(client, type);
		ShowAdopt(client, g_Pet[type].group, position);
	}
	return 0;
}

/** Saves pet `type` (0 = no pet) as the player's pet and shows it. A pet the player may not have is not saved. */
static void Adopt(int client, int type)
{
	Access_Check(client); // Titan+ may have ended while the menu was open
	if (type > 0 && !PetAllowed(client, type))
	{
		Access_Refuse(client, type);
		return;
	}
	if (g_Cooldown[client])
	{
		PrintToChat(client, TITAN_TAG ... "You can't change your pet right now. Please try again later.");
		return;
	}
	if (type == g_Type[client])
		return;
	if (AreClientCookiesCached(client))
	{
		char info[8];
		IntToString(type, info, sizeof info);
		g_cType.Set(client, info);
	}
	g_Type[client] = type;
	g_Skin[client] = 0;
	KillPet(client, true);
	if (type == 0)
		return;
	LogMessage("player #%d: pet %d (%s) adopted from %s Pets", GetClientUserId(client), type, g_Pet[type].name,
		g_GroupName[g_Pet[type].group]);
	if (g_cvCooldown.IntValue >= 1)
	{
		g_Cooldown[client] = true;
		CreateTimer(float(g_cvCooldown.IntValue), Timer_Cooldown, GetClientUserId(client));
	}
	if (IsPlayerAlive(client))
		SpawnPet(client);
}

public Action Timer_Cooldown(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0)
		g_Cooldown[client] = false;
	return Plugin_Stop;
}

void ShowDye(int client, int first)
{
	int dye = g_Dye[client] >= 0 && g_Dye[client] < DYE_COUNT ? g_Dye[client] : DYE_NONE;
	Menu menu = new Menu(Dye_Handler);
	menu.ExitBackButton = true;
	menu.SetTitle("Animal Shelter - Pet Dye\nCurrent Dye: %s\n \n", g_DyeName[dye]);
	char info[8];
	for (int i = 0; i < DYE_COUNT; i++)
	{
		IntToString(i, info, sizeof info);
		menu.AddItem(info, g_DyeName[i]);
	}
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int Dye_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowMain(client);
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		if (AreClientCookiesCached(client))
			g_cColor.Set(client, info);
		g_Dye[client] = StringToInt(info);
		int type = PetType(client);
		int pet = PetEntity(client);
		if (type == 0 || !g_Pet[type].canBeColored)
			PrintToChat(client, TITAN_TAG ... "Your pet cannot be permed.");
		else if (pet != -1)
			ApplyDye(client, pet);
		ShowDye(client, GetMenuSelectionPosition());
	}
	return 0;
}

/** Name of skin `n` (from 1) of pet `type`, "" when pets.cfg has none. */
void SkinName(int type, int n, char[] name, int maxlength)
{
	char key[32];
	FormatEx(key, sizeof key, "skin %d %d", type, n);
	if (!g_Text.GetString(key, name, maxlength))
		name[0] = '\0';
}

void ShowBreed(int client, int first)
{
	int type = PetType(client);
	if (type == 0)
	{
		ShowMain(client);
		return;
	}
	Menu menu = new Menu(Breed_Handler);
	menu.ExitBackButton = true;
	menu.SetTitle("Animal Shelter - Choose Breed\n \n");

	char name[NAME_LEN], text[NAME_LEN + 16], info[8];
	SkinName(type, g_Skin[client] + 1, name, sizeof name);
	if (name[0] != '\0')
	{
		FormatEx(text, sizeof text, "Current Breed: %s", name);
		menu.AddItem("X", text, ITEMDRAW_DISABLED);
	}
	for (int n = 1; n <= g_Pet[type].skins && n <= MAX_SKINS; n++)
	{
		SkinName(type, n, name, sizeof name);
		if (name[0] == '\0')
			continue;
		IntToString(n - 1, info, sizeof info);
		menu.AddItem(info, name);
	}
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int Breed_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowMain(client);
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		if (AreClientCookiesCached(client))
			g_cSkin.Set(client, info);
		g_Skin[client] = StringToInt(info);
		int type = PetType(client);
		int pet = PetEntity(client);
		if (type > 0 && pet != -1)
			SetEntProp(pet, Prop_Send, "m_nSkin", g_Skin[client] > 0 ? g_Skin[client] : g_Pet[type].skin);
		ShowBreed(client, GetMenuSelectionPosition());
	}
	return 0;
}

public Action Command_Status(int client, int args)
{
	if (client < 1 || !IsClientInGame(client))
		return Plugin_Handled;
	Access_Check(client);
	int type = PetType(client);
	int locked = LockedPet(client);
	if (type == 0)
	{
		if (locked > 0 && g_Pet[locked].group == GROUP_PLUS)
			PrintToChat(client, TITAN_TAG ... "Your pet %s needs Titan+ (titan.tf/plus). Adopt a free one from the Animal Shelter!", g_Pet[locked].name);
		else
			PrintToChat(client, TITAN_TAG ... "You do not own a pet. Adopt one from the Animal Shelter!");
		ShowMain(client);
		return Plugin_Handled;
	}
	if (strlen(g_Name[client]) < 2)
		strcopy(g_Name[client], sizeof g_Name[], UNNAMED);

	char line[NAME_LEN + 48];
	Panel panel = new Panel();
	FormatEx(line, sizeof line, "%s the %s", g_Name[client], g_Pet[type].name);
	panel.SetTitle(line);
	if (g_cvMood.BoolValue)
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
