// pets_tf2: "Pet Title" in !pets and `!pets title` (titantf/titan#1949): the titles the pet earned, which are its own
// for good, and the pet titles in the player's inventory. The website puts them on and takes them off; what is over the
// pet comes back with the Pet slot (item.sp). Only a player with a pet in their Pet slot sees any of it.

#define TITLE_ITEM   't' // the first letter of what a menu item stands for: a pet title of the inventory
#define TITLE_EARNED 'e' // or one that the pet earned; "n" is no title

/** Asks for the titles the player's pet can have; the menu comes with the answer. */
void ShowTitles(int client)
{
	if (!Item_Filled(client))
	{
		PrintToChat(client, TITAN_TAG ... "You have no pet with you. Only the pet that follows you can get a title.");
		ShowMain(client);
		return;
	}
	char steamId[32], path[64];
	if (!g_FoodLive || !g_Api || !TitanAPI_GetSteamId64(client, steamId, sizeof steamId))
	{
		Titles_NoList(client);
		return;
	}
	FormatEx(path, sizeof path, "/players/%s/pets", steamId);
	Titan_ShowLoading(client, "Loading your pet titles");
	Titan_LoadingRetry(client, Titles_Retry);
	TitanAPI_Get(path, null, Titles_OnList, GetClientUserId(client));
}

/** "Retry" of the loading panel. */
static void Titles_Retry(int client, any data)
{
	ShowTitles(client);
}

static void Titles_NoList(int client)
{
	Titan_LoadingRetry(client, Titles_Retry);
	Titan_LoadingFailed(client, "Your pet titles can't be loaded\nright now. Try again, or change\nthe title on titan.tf.");
}

public void Titles_OnList(int httpStatus, JSON body, const char[] error, any data)
{
	int client = GetClientOfUserId(data);
	if (client == 0 || !Titan_HideLoading(client) || !Item_Filled(client)) // cancelled, or another menu is open by now
		return;
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !HasList(root, "pets") || !HasList(root, "titles"))
	{
		Titles_NoList(client);
		return;
	}
	char name[NAME_LEN], now[TITLE_LEN] = "None";
	bool none = g_Item[client].title[0] == '\0';
	if (!none)
		strcopy(now, sizeof now, g_Item[client].title);
	Pet_Name(client, name, sizeof name);
	Menu menu = new Menu(Titles_Handler);
	menu.ExitBackButton = true;
	menu.SetTitle("Animal Shelter - Pet Title\n%s\nNow: %s\n \n", name, now);
	menu.AddItem("n", "No Title", none ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	AddEarned(client, menu, root);
	AddItems(client, menu, root);
	if (menu.ItemCount == 1)
	{
		delete menu;
		ShowNote(client, "Pet Title", "You have no pet titles.\nYou can get them in the shop\nand from chests on titan.tf.\nA pet also earns some by itself.");
		return;
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

static bool HasList(JSONObject json, const char[] key)
{
	return json.HasKey(key) && !json.IsNull(key);
}

/** The titles that this pet earned. */
static void AddEarned(int client, Menu menu, JSONObject root)
{
	char copy[COPY_LEN], worn[COPY_LEN], key[COPY_LEN], text[TITLE_LEN];
	JSONArray pets = view_as<JSONArray>(root.Get("pets"));
	bool found = false;
	for (int i = 0; i < pets.Length && !found; i++)
	{
		JSONObject pet = view_as<JSONObject>(pets.Get(i));
		found = pet.GetString("copy", copy, sizeof copy) && StrEqual(copy, g_Item[client].copy);
		if (found && HasList(pet, "earned"))
		{
			if (!pet.HasKey("title") || !pet.GetString("title", worn, sizeof worn))
				worn[0] = '\0';
			JSONArray earned = view_as<JSONArray>(pet.Get("earned"));
			for (int n = 0; n < earned.Length; n++)
			{
				JSONObject title = view_as<JSONObject>(earned.Get(n));
				if (title.GetString("key", key, sizeof key) && title.GetString("text", text, sizeof text))
					AddTitle(menu, TITLE_EARNED, key, text, StrEqual(key, worn) ? " (on)" : " (earned)", StrEqual(key, worn));
				delete title;
			}
			delete earned;
		}
		delete pet;
	}
	delete pets;
}

/** The pet titles in the player's inventory. */
static void AddItems(int client, Menu menu, JSONObject root)
{
	char copy[COPY_LEN], on[COPY_LEN], text[TITLE_LEN];
	JSONArray titles = view_as<JSONArray>(root.Get("titles"));
	for (int i = 0; i < titles.Length; i++)
	{
		JSONObject title = view_as<JSONObject>(titles.Get(i));
		if (title.GetString("copy", copy, sizeof copy) && title.GetString("text", text, sizeof text))
		{
			if (!title.HasKey("onPet") || !title.GetString("onPet", on, sizeof on))
				on[0] = '\0';
			if (StrEqual(on, g_Item[client].copy))
				AddTitle(menu, TITLE_ITEM, copy, text, " (on)", true);
			else
				AddTitle(menu, TITLE_ITEM, copy, text, on[0] == '\0' ? "" : " (other pet)", false);
		}
		delete title;
	}
	delete titles;
}

static void AddTitle(Menu menu, char kind, const char[] id, char text[TITLE_LEN], const char[] note, bool worn)
{
	char info[COPY_LEN + 2], line[TITLE_LEN + 24];
	TitanAPI_SanitizeRemoteText(text, sizeof text);
	Titan_Utf8Clean(text);
	FormatEx(info, sizeof info, "%c%s", kind, id);
	TitanMenu_Fit(line, sizeof line - strlen(note), text, TITAN_MENU_WIDTH - strlen(note));
	StrCat(line, sizeof line, note);
	menu.AddItem(info, line, worn ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
}

public int Titles_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowMain(client);
	else if (action == MenuAction_Select)
	{
		char info[COPY_LEN + 2], earned[COPY_LEN], title[COPY_LEN];
		menu.GetItem(item, info, sizeof info);
		if (info[0] == TITLE_EARNED)
			strcopy(earned, sizeof earned, info[1]);
		else if (info[0] == TITLE_ITEM)
			strcopy(title, sizeof title, info[1]);
		// Both fields go along: the title is one of them, and none when both are empty.
		Food_Send(client, TITAN_EV_ITEMS_PET_TITLE, "earned", earned, "title", title);
	}
	return 0;
}

/** The answer of the website: what is over the pet now. */
void Titles_OnSet(int client, JSONObject result)
{
	char text[TITLE_LEN], name[NAME_LEN];
	Pet_Name(client, name, sizeof name);
	if (result != null && result.HasKey("text") && result.GetString("text", text, sizeof text))
	{
		TitanAPI_SanitizeRemoteText(text, sizeof text);
		Titan_Utf8Clean(text);
	}
	if (text[0] == '\0')
		PrintToChat(client, TITAN_TAG ... "%s has no title now.", name);
	else
		PrintToChat(client, TITAN_TAG ... "%s is now \"%s\".", name, text);
}
