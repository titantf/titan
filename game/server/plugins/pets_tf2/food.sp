// pets_tf2: food and the name of a pet that is an item (titantf/titan#1608): "Feed Pet" in !pets, `!pets feed`, and
// !petname; its title is in title-menu.sp and is sent from here (#1949). The website counts the food and the hunger;
// this plugin asks, and shows the answer. A meal names the food, not one copy of it, and titan-api sends a repeat with the same event id, so one press never costs two.
// Only a player with a pet in their Pet slot sees any of it.

// The event names of packages/contracts, for a titan/api that does not have them yet.
#if !defined TITAN_EV_ITEMS_PET_FEED
 #define TITAN_EV_ITEMS_PET_FEED "items.pet.feed"
#endif
#if !defined TITAN_EV_ITEMS_PET_RENAME
 #define TITAN_EV_ITEMS_PET_RENAME "items.pet.rename"
#endif
#if !defined TITAN_EV_ITEMS_PET_TITLE
 #define TITAN_EV_ITEMS_PET_TITLE "items.pet.title"
#endif
#if !defined TITAN_EV_ITEMS_EQUIP
 #define TITAN_EV_ITEMS_EQUIP "items.equip" // own-menu.sp
#endif
#define TRIP_EVENTS "items.pet.trip." // trips.sp

/** titan-api answers for pets. False switches it off here: nothing is asked or sent, and "Feed Pet" is not in the menu. */
bool g_FoodLive = true;

#define FOOD_WAIT 20.0 // seconds until a meal or a name without an answer no longer blocks the next one
#define PETNAME_CHARS 32
#define PETNAME_BYTES 63

static float s_AskedAt[MAXPLAYERS + 1]; // when the open request was sent, 0 = none is open

void Food_Reset(int client)
{
	s_AskedAt[client] = 0.0;
	Trips_Reset(client);
}

/** Asks for the food the player has; the menu comes with the answer. */
void ShowFeed(int client)
{
	if (!Item_Filled(client))
	{
		PrintToChat(client, TITAN_TAG ... "You have no pet with you. Only the pet that follows you can eat.");
		ShowMain(client);
		return;
	}
	char steamId[32], path[64];
	if (!g_FoodLive || !g_Api || !TitanAPI_GetSteamId64(client, steamId, sizeof steamId))
	{
		Food_NoList(client);
		return;
	}
	FormatEx(path, sizeof path, "/players/%s/pets", steamId);
	Titan_ShowLoading(client, "Loading your pet food");
	Titan_LoadingRetry(client, Food_Retry);
	TitanAPI_Get(path, null, Food_OnList, GetClientUserId(client));
}

/** "Retry" of the loading panel. */
static void Food_Retry(int client, any data)
{
	ShowFeed(client);
}

/** The food could not be read (offline, 404, 500): the reason with Retry, never an empty menu. */
static void Food_NoList(int client)
{
	Titan_LoadingRetry(client, Food_Retry);
	Titan_LoadingFailed(client, "Your pet food can't be loaded\nright now. Try again, or feed\nyour pet on titan.tf.");
}

void Food_TryAgain(int client)
{
	PrintToChat(client, TITAN_TAG ... "That did not work right now. Please try again in a moment.");
}

public void Food_OnList(int httpStatus, JSON body, const char[] error, any data)
{
	int client = GetClientOfUserId(data);
	if (client == 0 || !Titan_HideLoading(client) || !Item_Filled(client)) // cancelled, or another menu is open by now
		return;
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("foods") || root.IsNull("foods"))
	{
		Food_NoList(client);
		return;
	}
	char name[NAME_LEN], key[40], text[NAME_LEN + 16];
	Pet_Name(client, name, sizeof name);
	Menu menu = new Menu(Food_Handler);
	menu.ExitBackButton = true;
	menu.SetTitle("Animal Shelter - Feed Pet\n%s\nLevel %d, %s\n \n", name, g_Item[client].level, g_HungerWord[g_Item[client].hunger]);
	JSONArray foods = view_as<JSONArray>(root.Get("foods"));
	for (int i = 0; i < foods.Length; i++)
	{
		JSONObject food = view_as<JSONObject>(foods.Get(i));
		int count = food.HasKey("count") ? food.GetInt("count") : 0;
		if (count > 0 && food.GetString("key", key, sizeof key) && food.GetString("name", name, sizeof name))
		{
			TitanAPI_SanitizeRemoteText(name, sizeof name);
			Titan_Utf8Clean(name);
			FormatEx(text, sizeof text, "%s (%d)", name, count);
			menu.AddItem(key, text);
		}
		delete food;
	}
	delete foods;
	if (menu.ItemCount == 0)
	{
		delete menu;
		ShowNote(client, "Feed Pet", "You have no pet food.\nYou can get some in the shop\non titan.tf.");
		return;
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Food_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowMain(client);
	else if (action == MenuAction_Select)
	{
		char key[40];
		menu.GetItem(item, key, sizeof key);
		Food_Send(client, TITAN_EV_ITEMS_PET_FEED, "food", key);
	}
	return 0;
}

/** One request at a time for each player: a second press waits for the first answer. `key2` "" = only one field. */
void Food_Send(int client, const char[] type, const char[] key, const char[] value, const char[] key2 = "", const char[] value2 = "")
{
	if (!Item_Filled(client)) // the slot was emptied while the menu was open
	{
		PrintToChat(client, TITAN_TAG ... "You have no pet with you any more.");
		return;
	}
	if (!g_FoodLive)
	{
		Food_TryAgain(client);
		return;
	}
	if (s_AskedAt[client] > 0.0 && GetEngineTime() - s_AskedAt[client] < FOOD_WAIT)
	{
		PrintToChat(client, TITAN_TAG ... "One moment, please.");
		return;
	}
	char eventId[80];
	JSONObject payload = new JSONObject();
	payload.SetString("copy", g_Item[client].copy);
	payload.SetString(key, value);
	if (key2[0] != '\0')
		payload.SetString(key2, value2);
	bool sent = g_Api && TitanAPI_EmitEx(client, type, payload, TitanEmit_Immediate | TitanEmit_FailIfOffline, eventId, sizeof eventId);
	delete payload;
	if (!sent)
	{
		Food_TryAgain(client);
		return;
	}
	s_AskedAt[client] = GetEngineTime();
}

/** !petname with a pet in the Pet slot: the name belongs to that pet, on every server and on the website. */
void Food_Rename(int client, char[] name)
{
	Titan_Utf8Clean(name);
	TrimString(name);
	int chars = 0, bytes = strlen(name);
	for (int i = 0; i < bytes; i++)
	{
		if ((name[i] & 0xC0) != 0x80)
			chars++;
	}
	if (chars == 0)
		PrintToChat(client, TITAN_TAG ... "Type /petname <name> to give your pet a name.");
	else if (chars > PETNAME_CHARS || bytes > PETNAME_BYTES)
		PrintToChat(client, TITAN_TAG ... "That name is too long. A pet's name has at most %d characters.", PETNAME_CHARS);
	else
		Food_Send(client, TITAN_EV_ITEMS_PET_RENAME, "name", name);
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
	TitanEventStatus status, const char[] code, JSONObject result)
{
	bool fed = StrEqual(type, TITAN_EV_ITEMS_PET_FEED), titled = StrEqual(type, TITAN_EV_ITEMS_PET_TITLE);
	bool worn = StrEqual(type, TITAN_EV_ITEMS_EQUIP), trip = StrContains(type, TRIP_EVENTS) == 0;
	if (status == TitanEvent_Retry || (!fed && !titled && !worn && !trip && !StrEqual(type, TITAN_EV_ITEMS_PET_RENAME)))
		return;
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client == 0 || !IsClientInGame(client))
		return;
	if (trip)
	{
		Trips_OnResult(client, type, status == TitanEvent_Applied || status == TitanEvent_Duplicate, code, result);
		return;
	}
	if (worn)
	{
		Own_OnWorn(client, eventId, status == TitanEvent_Applied || status == TitanEvent_Duplicate, code);
		return;
	}
	s_AskedAt[client] = 0.0;
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "PET_FULL"))
			PrintToChat(client, TITAN_TAG ... "Your pet is full. You keep the food.");
		else if (StrEqual(code, "NOT_OWNED"))
			PrintToChat(client, TITAN_TAG ... "You have none of that food left.");
		else if (StrEqual(code, "ITEM_NOT_FOUND"))
			PrintToChat(client, TITAN_TAG ... "You no longer have that %s.", titled ? "pet or title" : "pet");
		else if (StrEqual(code, "INVALID_NAME") || StrEqual(code, "NAME_NOT_ALLOWED"))
			PrintToChat(client, TITAN_TAG ... "Your pet can't have that name. Please try another one.");
		else if (StrEqual(code, "TITLE_NOT_EARNED"))
			PrintToChat(client, TITAN_TAG ... "Your pet has not earned that title.");
		else if (StrEqual(code, "NOT_A_PET_TITLE") || StrEqual(code, "ITEM_WRAPPED"))
			PrintToChat(client, TITAN_TAG ... "Your pet can't have that title.");
		else
			Food_TryAgain(client);
		return;
	}
	if (fed)
		Food_OnFed(client, result);
	else if (titled)
		Titles_OnSet(client, result);
	else
		Food_OnNamed(client, result);
	TitanAPI_RefreshPlayer(client, "loadout"); // hunger, perks and the title come with the slot
}

static void Food_OnFed(int client, JSONObject result)
{
	char name[NAME_LEN];
	Pet_Name(client, name, sizeof name);
	Pet_Eat(client);
	if (result == null || !result.HasKey("food") || !result.HasKey("left"))
	{
		PrintToChat(client, TITAN_TAG ... "%s eats. Yum!", name);
		return;
	}
	bool favourite = result.HasKey("favourite") && result.GetBool("favourite");
	PrintToChat(client, TITAN_TAG ... "%s eats. %s Food: %d of 100. You have %d of it left.", name,
		favourite ? "It loves this one!" : "Yum!", result.GetInt("food"), result.GetInt("left"));
}

static void Food_OnNamed(int client, JSONObject result)
{
	char name[NAME_LEN];
	if (result == null || !result.HasKey("name") || !result.GetString("name", name, sizeof name))
		return;
	TitanAPI_SanitizeRemoteText(name, sizeof name);
	Titan_Utf8Clean(name);
	strcopy(g_Item[client].name, NAME_LEN, name);
	PrintToChat(client, TITAN_TAG ... "Your pet is now called %s.", name);
}

#include "trips.sp"
