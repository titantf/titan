// pets_tf2: feeding a stray pet (stray.sp, titantf/titan#3610). TF2 binds no key to +use, so the Medic call (E) works
// too: next to the stray it opens the food menu instead of the shout. The menu has the food the player owns, with the
// favourite of the species first. The website takes the food, rolls, and answers: adopted, not this time, or it ran off.

static float s_UsedAt[MAXPLAYERS + 1];
static int s_Buttons[MAXPLAYERS + 1];
static float s_FedAt[MAXPLAYERS + 1];         // when the open meal was sent, 0 = none is open
static int s_MenuOf[MAXPLAYERS + 1];          // the stray (g_StraySerial) that their list or menu is about

/** OnPluginStart. */
void StrayMenu_Init()
{
	AddCommandListener(Listener_StrayCall, "voicemenu");
}

void StrayMenu_Reset(int client)
{
	s_UsedAt[client] = 0.0;
	s_Buttons[client] = 0;
	s_FedAt[client] = 0.0;
	s_MenuOf[client] = 0;
}

public void OnPlayerRunCmdPost(int client, int buttons)
{
	bool pressed = (buttons & IN_USE) != 0 && (s_Buttons[client] & IN_USE) == 0;
	s_Buttons[client] = buttons;
	if (pressed && g_Stray.placed)
		StrayMenu_Use(client);
}

public Action Listener_StrayCall(int client, const char[] command, int args)
{
	if (!g_Stray.placed)
		return Plugin_Continue;
	char arg[8];
	GetCmdArgString(arg, sizeof arg);
	return StrEqual(arg, "0 0") && StrayMenu_Use(client) ? Plugin_Stop : Plugin_Continue;
}

static bool StrayMenu_Plays(int client)
{
	return g_Stray.placed && client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client)
		&& IsPlayerAlive(client) && GetClientTeam(client) >= 2;
}

/** True when the player stands at the stray and looks at it. */
static bool StrayMenu_Use(int client)
{
	if (!StrayMenu_Plays(client))
		return false;
	float feet[3], eyes[3];
	GetClientAbsOrigin(client, feet);
	GetClientEyeAngles(client, eyes);
	if (!Stray_Reaches(feet, eyes[1], g_Stray.at, Stray_Wide(Space_PetReach(g_Stray.species) * g_Stray.size)))
		return false;
	float now = GetEngineTime();
	if (now - s_UsedAt[client] >= 1.0)
	{
		s_UsedAt[client] = now;
		StrayMenu_Ask(client);
	}
	return true;
}

/** Asks for the food the player has; the menu comes with the answer. */
static void StrayMenu_Ask(int client)
{
	char steamId[32], path[64];
	s_MenuOf[client] = g_StraySerial;
	if (!g_Api || !TitanAPI_GetSteamId64(client, steamId, sizeof steamId))
	{
		StrayMenu_NoList(client);
		return;
	}
	FormatEx(path, sizeof path, "/players/%s/pets", steamId);
	Titan_ShowLoading(client, "Loading your pet food");
	Titan_LoadingRetry(client, StrayMenu_Retry);
	TitanAPI_Get(path, null, StrayMenu_OnList, GetClientUserId(client));
}

/** "Retry" of the loading panel. */
static void StrayMenu_Retry(int client, any data)
{
	if (StrayMenu_Here(client))
		StrayMenu_Ask(client);
}

static void StrayMenu_NoList(int client)
{
	Titan_LoadingRetry(client, StrayMenu_Retry);
	Titan_LoadingFailed(client, "Your pet food can't be loaded\nright now. Try again in a\nmoment.");
}

/** The stray of the menu is still here and the player is still near it; else they read why not. */
static bool StrayMenu_Here(int client)
{
	if (s_MenuOf[client] != g_StraySerial || !g_Stray.placed)
	{
		PrintToChat(client, TITAN_TAG ... "This pet is gone. You keep your food.");
		return false;
	}
	if (!StrayMenu_Plays(client))
	{
		PrintToChat(client, TITAN_TAG ... "You need to be alive to feed this pet. You keep your food.");
		return false;
	}
	float feet[3];
	GetClientAbsOrigin(client, feet);
	if (Stray_Near(feet, g_Stray.at, STRAY_AWAY * STRAY_REACH))
		return true;
	PrintToChat(client, TITAN_TAG ... "You are too far away. Go back to the pet to feed it.");
	return false;
}

public void StrayMenu_OnList(int httpStatus, JSON body, const char[] error, any data)
{
	int client = GetClientOfUserId(data);
	if (client == 0 || !Titan_HideLoading(client) || !StrayMenu_Here(client)) // cancelled, or another menu is open by now
		return;
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("foods") || root.IsNull("foods"))
	{
		StrayMenu_NoList(client);
		return;
	}
	Menu menu = new Menu(StrayMenu_Handler);
	JSONArray foods = view_as<JSONArray>(root.Get("foods"));
	StrayMenu_Add(menu, foods, true);
	StrayMenu_Add(menu, foods, false);
	delete foods;

	char title[STRAY_TITLE], shown[STRAY_TITLE], kind[24];
	Stray_Title(title, sizeof title);
	TitanMenu_Fit(shown, sizeof shown, title, TITAN_MENU_WIDTH);
	if (menu.ItemCount == 0)
	{
		delete menu;
		StrayMenu_NoFood(client, shown);
		return;
	}
	Age_Kind(g_Stray.gender, false, kind, sizeof kind);
	if (kind[0] != '\0')
		StrCat(kind, sizeof kind, ", ");
	menu.SetTitle("%s\n%s, %slevel %d\nWhat do you feed it?\n \n", shown, g_Stray.rarity, kind, g_Stray.level);
	menu.Display(client, 30);
}

/** The rows of the foods the player has: the favourite of the species, or all the others. */
static void StrayMenu_Add(Menu menu, JSONArray foods, bool favourite)
{
	char key[FOOD_LEN], name[NAME_LEN], text[NAME_LEN + 32], end[32];
	for (int i = 0; i < foods.Length; i++)
	{
		JSONObject food = view_as<JSONObject>(foods.Get(i));
		int count = food.HasKey("count") ? food.GetInt("count") : 0;
		if (count > 0 && food.GetString("key", key, sizeof key) && StrEqual(key, g_Pet[g_Stray.species].favourite) == favourite
			&& food.GetString("name", name, sizeof name))
		{
			TitanAPI_SanitizeRemoteText(name, sizeof name);
			Titan_Utf8Clean(name);
			FormatEx(end, sizeof end, " (%d)%s", count, favourite ? ", favourite" : "");
			TitanMenu_Fit(text, sizeof text - strlen(end), name, TITAN_MENU_WIDTH - strlen(end));
			StrCat(text, sizeof text, end);
			menu.AddItem(key, text);
		}
		delete food;
	}
}

static void StrayMenu_NoFood(int client, const char[] title)
{
	Panel panel = TitanMenu_Page(title);
	panel.DrawText("It is hungry, but you have no\npet food. You find some while\nyou play, or buy it in the shop\non titan.tf.");
	TitanMenu_PageEnd(panel, false, false);
	panel.Send(client, StrayMenu_NoFoodHandler, 20);
	delete panel;
}

public int StrayMenu_NoFoodHandler(Menu menu, MenuAction action, int client, int key)
{
	return 0;
}

public int StrayMenu_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Select && StrayMenu_Here(client))
	{
		char key[FOOD_LEN];
		menu.GetItem(item, key, sizeof key);
		StrayMenu_Feed(client, key);
	}
	return 0;
}

/** One meal at a time for each player: a second press waits for the first answer. */
static void StrayMenu_Feed(int client, const char[] food)
{
	if (s_FedAt[client] > 0.0 && GetEngineTime() - s_FedAt[client] < FOOD_WAIT)
	{
		PrintToChat(client, TITAN_TAG ... "One moment, please.");
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("stray", g_Stray.id);
	payload.SetString("food", food);
	s_FedAt[client] = GetEngineTime();
	// The answer may come during the call. Its data: which stray, and who.
	int about = (g_StraySerial & 0x7FFF) << 16 | (GetClientUserId(client) & 0xFFFF);
	bool sent = g_Api && TitanAPI_EmitWithCallback(client, TITAN_EV_ITEMS_STRAY_FEED, payload,
		TitanEmit_Immediate | TitanEmit_FailIfOffline, StrayMenu_OnFed, about);
	delete payload;
	if (!sent && s_FedAt[client] > 0.0)
	{
		s_FedAt[client] = 0.0;
		Food_TryAgain(client);
	}
}

public void StrayMenu_OnFed(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if (status == TitanEvent_Retry)
		return;
	int client = GetClientOfUserId(data & 0xFFFF); // 0: they left; the stray may still be won
	bool here = g_Stray.id[0] != '\0' && (data >> 16 & 0x7FFF) == (g_StraySerial & 0x7FFF);
	if (client > 0)
		s_FedAt[client] = 0.0;
	if (client > 0 && !IsClientInGame(client))
		client = 0;
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		StrayMenu_Refused(client, code, here);
		return;
	}
	if (result == null)
		return;
	if (StrayMenu_Bool(result, "won"))
		StrayMenu_Won(client, here);
	else if (StrayMenu_Bool(result, "ranOff"))
		StrayMenu_RanOff(client, here);
	else
		StrayMenu_NotYet(client, here, result);
}

static bool StrayMenu_Bool(JSONObject from, const char[] key)
{
	return from.HasKey(key) && !from.IsNull(key) && from.GetBool(key);
}

/** No food was taken. */
static void StrayMenu_Refused(int client, const char[] code, bool here)
{
	bool gone = StrEqual(code, "STRAY_GONE");
	if (client > 0)
	{
		if (gone)
			PrintToChat(client, TITAN_TAG ... "Too late: this pet is gone. You keep your food.");
		else if (StrEqual(code, "DAILY_LIMIT"))
			PrintToChat(client, TITAN_TAG ... "You adopted 2 pets today, that is the most. You keep your food. Come back tomorrow!");
		else if (StrEqual(code, "NOT_OWNED") || StrEqual(code, "ITEM_NOT_FOUND"))
			PrintToChat(client, TITAN_TAG ... "You have none of that food left.");
		else
			Food_TryAgain(client);
	}
	if (gone && here)
		Stray_Clear(true);
}

static void StrayMenu_Won(int client, bool here)
{
	if (here)
	{
		char called[STRAY_TITLE];
		Stray_Called(called, sizeof called);
		LogMessage("[pets] stray: %s (%s) adopted by %L", called, g_Stray.rarity, client);
		if (client > 0)
			PrintToChatAll(TITAN_TAG_NAMES ... "%N adopted %s (%s)!", client, called, g_Stray.rarity);
		Stray_Clear(true);
	}
	else
		LogMessage("[pets] stray: one of the last map adopted by %L", client);
	if (client > 0)
		PrintToChat(client, TITAN_TAG ... "It is yours now! Type !pets to let it follow you.");
}

/** A rare one that did not like its meal. It is gone for everyone. */
static void StrayMenu_RanOff(int client, bool here)
{
	if (!here)
		return;
	char called[STRAY_TITLE];
	Stray_Called(called, sizeof called, true);
	LogMessage("[pets] stray: %s ran off", called);
	if (client > 0)
		PrintToChatAll(TITAN_TAG_NAMES ... "%s ate the food of %N and ran off.", called, client);
	else
		PrintToChatAll(TITAN_PLAIN ... "%s ran off.", called);
	Stray_Clear(true);
}

static void StrayMenu_NotYet(int client, bool here, JSONObject result)
{
	if (here)
		StrayLook_Eat();
	if (client == 0)
		return;
	int left = result.HasKey("left") && !result.IsNull("left") ? result.GetInt("left") : 0;
	bool favourite = StrayMenu_Bool(result, "favourite");
	PrintToChat(client, TITAN_TAG ... "%s, but it does not come with you yet.%s", favourite ? "It loves that food" : "It ate the food",
		here ? " Feed it again!" : "");
	if (here && left > 0)
		PrintToChat(client, TITAN_TAG ... "You have %d more of that food.", left);
}

/** "Stray Pets" of !pets: what they are, and the one that is here now. */
void StrayMenu_Help(int client)
{
	char text[512];
	strcopy(text, sizeof text, "Now and then a stray pet comes\nto the map for a few minutes.\n \nGo to it and press E (the Medic\ncall) to feed it. The food it\nloves works best.\n \nRare ones are harder to win.\nYou can adopt 2 a day.");
	if (g_Stray.placed)
	{
		char title[STRAY_TITLE], shown[STRAY_TITLE];
		Stray_Title(title, sizeof title);
		TitanMenu_Fit(shown, sizeof shown, title, TITAN_MENU_WIDTH - strlen("Here now: "));
		Format(text, sizeof text, "Here now: %s\n%s, %d min left\n \n%s", shown, g_Stray.rarity,
			Wait_Left(RoundToNearest(g_Stray.endAt - GetEngineTime()), 0, 60), text);
	}
	ShowNote(client, "Stray Pets", text);
}
