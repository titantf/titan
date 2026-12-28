// pets_tf2: the player's own pets in !pets (titantf/titan#2012): the list, and "wear this one". The website answers
// with the pets and puts the chosen one in the Pet slot; it comes out when the loadout is read again (item.sp).
// A player without a pet reads where eggs come from.

#define EVENT_ID_LEN 80
#define TRIPS_ROW    "trips" // the row of the expeditions (#3612); no copy is called that
#define STADIUM_ROW  "stadium" // the row of the map's stadium (#3613)
#define OWN_LINE     192 // bytes of a row before it is cut to the width of a menu
#define LITTERS_MAX  5   // litters a pet can have in its life (PET_LITTER_LIMIT of the website)

static char s_WearId[MAXPLAYERS + 1][EVENT_ID_LEN]; // the open request to wear a pet, "" = none
static float s_WearAt[MAXPLAYERS + 1];              // when it was sent

void Own_Reset(int client)
{
	s_WearId[client][0] = '\0';
	s_WearAt[client] = 0.0;
}

/** Asks for the player's pets; the menu comes with the answer. */
void ShowOwn(int client)
{
	char steamId[32], path[64];
	if (!g_FoodLive || !g_Api || !TitanAPI_GetSteamId64(client, steamId, sizeof steamId))
	{
		Own_NoList(client);
		return;
	}
	FormatEx(path, sizeof path, "/players/%s/pets", steamId);
	Titan_ShowLoading(client, "Loading your pets");
	Titan_LoadingRetry(client, Own_Retry);
	TitanAPI_Get(path, null, Own_OnList, GetClientUserId(client));
}

/** "Retry" of the loading panel. */
static void Own_Retry(int client, any data)
{
	ShowOwn(client);
}

/** The pets could not be read (offline, 404, 500). */
static void Own_NoList(int client)
{
	PrintToChat(client, TITAN_TAG ... "Your pets can't be loaded right now. Try again in a moment, or pick your pet on titan.tf.");
	if (Staff_Has(client))
		ShowStaff(client, 0);
}

public void Own_OnList(int httpStatus, JSON body, const char[] error, any data)
{
	int client = GetClientOfUserId(data);
	if (client == 0 || !Titan_HideLoading(client)) // cancelled, or another menu is open by now
		return;
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("pets") || root.IsNull("pets"))
	{
		Own_NoList(client);
		return;
	}
	Menu menu = new Menu(Own_Handler);
	menu.ExitBackButton = Item_Filled(client);
	char egg[64];
	Egg_Line(root.HasKey("eggReadyAt") ? root.GetInt("eggReadyAt") : 0, egg, sizeof egg);
	menu.SetTitle("Animal Shelter - Your Pets\nPick the one that follows you.\n%s%s \n", egg, egg[0] == '\0' ? "" : "\n");
	JSONArray pets = view_as<JSONArray>(root.Get("pets"));
	for (int i = 0; i < pets.Length; i++)
	{
		JSONObject pet = view_as<JSONObject>(pets.Get(i));
		AddOwn(menu, pet);
		delete pet;
	}
	delete pets;
	bool staff = Staff_Has(client);
	if (menu.ItemCount == 0)
	{
		delete menu;
		int old = LockedPet(client);
		if (old > 0 && !g_Pet[old].staff) // picked before #2012 and just come from this server's cookie
		{
			PrintToChat(client, TITAN_TAG ... "Your old pet %s is on its way: within about 10 minutes it is yours as an item.", g_Pet[old].name);
			if (staff)
				ShowStaff(client, 0);
			return;
		}
		if (egg[0] != '\0') // its parents have another owner now
			PrintToChat(client, TITAN_TAG ... "%s", egg);
		PrintToChat(client, TITAN_TAG ... "You have no pet yet. Pets hatch from Pet Eggs: find one while you play, buy one in the shop, or get one every month with Titan+.");
		PrintToChat(client, TITAN_TAG ... "Are your pets out on an expedition? Type !pets trips to see them.");
		PrintToChat(client, TITAN_TAG ... "All about eggs and pets: titan.tf/docs/economy/pets");
		if (Stray_Live())
			PrintToChat(client, TITAN_TAG ... "Or adopt a stray one: now and then one stands on the map. Go to it and press E to feed it.");
		if (staff)
			ShowStaff(client, 0);
		return;
	}
	menu.AddItem(TRIPS_ROW, "Expeditions");
	menu.AddItem(STADIUM_ROW, "Pet Stadium");
	if (Stray_Live())
		menu.AddItem(STRAY_ROW, "Stray Pets");
	if (staff)
		menu.AddItem(STAFF_ROW, "Staff Pets");
	menu.Display(client, MENU_TIME_FOREVER);
}

/** The egg of two of the player's pets (#2017): "Your egg is ready in 2 days"; nothing without one. */
static void Egg_Line(int readyAt, char[] text, int maxlength)
{
	char left[16];
	if (Wait_Text(readyAt, left, sizeof left))
		FormatEx(text, maxlength, "Your egg is ready in %s", left);
	else if (readyAt > 0)
		strcopy(text, maxlength, "Egg ready: hatch it on titan.tf");
}

/** "3 days", "5 h", "12 min"; false when the time is over. */
static bool Wait_Text(int until, char[] text, int maxlength)
{
	int now = GetTime(), minutes = Wait_Left(until, now, 60), hours = Wait_Left(until, now, 3600);
	if (hours > 48)
		FormatEx(text, maxlength, "%d days", Wait_Left(until, now, DAY));
	else if (minutes >= 60)
		FormatEx(text, maxlength, "%d h", hours);
	else if (minutes > 0)
		FormatEx(text, maxlength, "%d min", minutes);
	return minutes > 0;
}

/** ", rests 4 days" between two litters, else ", 2 of 5 litters"; nothing for a pet that never had one. */
static void Litter_Text(JSONObject pet, char[] text, int maxlength)
{
	char left[16];
	int litters = pet.HasKey("litters") ? pet.GetInt("litters") : 0;
	if (pet.HasKey("restsUntil") && Wait_Text(pet.GetInt("restsUntil"), left, sizeof left))
		FormatEx(text, maxlength, ", rests %s", left);
	else if (litters > 0)
		FormatEx(text, maxlength, ", %d of %d litters", litters, LITTERS_MAX);
}

/** "Rex, Rare Crow, female, level 3"; one without a name is "Rare Crow, male baby, level 1".
 * An Unusual one is a "Rare Unusual Crow". The worn one can't be picked again. In a long row the litters and "(on)"
 * stay and the rest is cut: "Rare Crow, female.., rests 5 h". */
static void AddOwn(Menu menu, JSONObject pet)
{
	char copy[COPY_LEN], name[NAME_LEN], rarity[RARITY_LEN], line[OWN_LINE], text[OWN_LINE];
	if (!pet.GetString("copy", copy, sizeof copy) || copy[0] == '\0')
		return;
	if (pet.HasKey("name") && pet.GetString("name", name, sizeof name) && name[0] != '\0')
	{
		TitanAPI_SanitizeRemoteText(name, sizeof name);
		Titan_Utf8Clean(name);
		StrCat(name, sizeof name, ", ");
	}
	if (pet.HasKey("rarity") && pet.GetString("rarity", rarity, sizeof rarity))
		TitanAPI_SanitizeRemoteText(rarity, sizeof rarity);
	char gender[16], kind[24];
	if (pet.HasKey("gender"))
		pet.GetString("gender", gender, sizeof gender);
	Age_Kind(Age_Gender(gender), pet.HasKey("baby") && pet.GetBool("baby"), kind, sizeof kind);
	if (kind[0] != '\0')
		StrCat(kind, sizeof kind, ", ");
	int species = pet.HasKey("species") ? pet.GetInt("species") : 0;
	bool worn = pet.HasKey("equipped") && pet.GetBool("equipped");
	bool unusual = pet.HasKey("unusual") && pet.GetBool("unusual");
	FormatEx(line, sizeof line, "%s%s %s%s, %slevel %d", name, rarity, unusual ? "Unusual " : "", species > 0 && species <= g_PetCount ? g_Pet[species].name : "pet", kind,
		pet.HasKey("level") ? pet.GetInt("level") : 1);
	char end[40];
	Litter_Text(pet, end, sizeof end);
	if (worn)
		StrCat(end, sizeof end, " (on)");
	TitanMenu_Fit(text, sizeof text - strlen(end), line, TITAN_MENU_WIDTH - strlen(end));
	StrCat(text, sizeof text, end);
	menu.AddItem(copy, text, worn ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
}

public int Own_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowMain(client);
	else if (action == MenuAction_Select)
	{
		char info[COPY_LEN];
		menu.GetItem(item, info, sizeof info);
		if (StrEqual(info, STAFF_ROW))
			ShowStaff(client, 0);
		else if (StrEqual(info, TRIPS_ROW))
			ShowTrips(client);
		else if (StrEqual(info, STADIUM_ROW))
			ShowStadium(client);
		else if (StrEqual(info, STRAY_ROW))
			StrayMenu_Help(client);
		else
			Own_Wear(client, info);
	}
	return 0;
}

/** Puts the pet in the Pet slot of the active preset. One request at a time; one that did not go out is not kept. */
static void Own_Wear(int client, const char[] copy)
{
	if (s_WearId[client][0] != '\0' && GetEngineTime() - s_WearAt[client] < FOOD_WAIT)
	{
		PrintToChat(client, TITAN_TAG ... "One moment, please.");
		return;
	}
	s_WearId[client][0] = '\0';
	JSONObject payload = new JSONObject();
	payload.SetString("inventoryId", copy);
	bool sent = g_Api && TitanAPI_EmitEx(client, TITAN_EV_ITEMS_EQUIP, payload, TitanEmit_Immediate | TitanEmit_FailIfOffline,
		s_WearId[client], EVENT_ID_LEN);
	delete payload;
	if (sent)
		s_WearAt[client] = GetEngineTime();
	else
	{
		s_WearId[client][0] = '\0';
		Food_TryAgain(client);
	}
}

/** The answer of the website. Other plugins equip items too, so only the player's open request counts. */
void Own_OnWorn(int client, const char[] eventId, bool applied, const char[] code)
{
	if (s_WearId[client][0] == '\0' || !StrEqual(eventId, s_WearId[client]))
		return;
	s_WearId[client][0] = '\0';
	if (applied)
	{
		PrintToChat(client, TITAN_TAG ... "Saved. This pet follows you now.");
		TitanAPI_RefreshPlayer(client, "loadout"); // the pet comes out with the new Pet slot
	}
	else if (StrEqual(code, "ITEM_NOT_FOUND") || StrEqual(code, "ITEM_WRAPPED"))
		PrintToChat(client, TITAN_TAG ... "You no longer have that pet.");
	else
		Food_TryAgain(client);
}
