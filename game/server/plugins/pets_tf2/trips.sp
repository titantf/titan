// pets_tf2: pet expeditions in the game (titantf/titan#6995): !pets trip sends pets out, sends the last team again and
// collects what they found. The website works a trip out and pays it; this plugin asks, and shows the answer. When the
// pets are back the website sends a notice, and the chat says so. One log line for each: "[pets] trip: ...".

#include <titan/common/format>

// The event names of packages/contracts, for a titan/api that does not have them yet.
#if !defined TITAN_EV_ITEMS_PET_TRIP_SEND
 #define TITAN_EV_ITEMS_PET_TRIP_SEND "items.pet.trip.send"
#endif
#if !defined TITAN_EV_ITEMS_PET_TRIP_AGAIN
 #define TITAN_EV_ITEMS_PET_TRIP_AGAIN "items.pet.trip.again"
#endif
#if !defined TITAN_EV_ITEMS_PET_TRIP_COLLECT
 #define TITAN_EV_ITEMS_PET_TRIP_COLLECT "items.pet.trip.collect"
#endif
#define TRIP_BACK_NOTICE "items.tripBack" // ITEMS_TRIP_BACK_NOTICE

#define TRIP_PETS   3  // most pets of one trip
#define TRIP_HOURS  8  // most lengths to pick from
#define TRIP_KEY    65
#define TRIP_LINE   128
#define TRIP_TITLE  "Animal Shelter - Expeditions"

// Rows of the first menu; the id of the trip follows the first two.
#define TRIP_ROW_COLLECT 'c'
#define TRIP_ROW_AGAIN   'a'
#define TRIP_ROW_SEND    's'
#define TRIP_ROW_SITE    'w'

/** When the open request was sent, 0 = none is open. */
static float s_TripAt[MAXPLAYERS + 1];

/** At connect. */
void Trips_Reset(int client)
{
	Trips_ResetTeam(client);
	s_TripAt[client] = 0.0;
}

// ---- the trips --------------------------------------------------------------------------------------------------------

/** Asks for the trips of the player; the menu comes with the answer. */
void ShowTrips(int client)
{
	char steamId[32], path[64];
	if (!g_Api || !TitanAPI_GetSteamId64(client, steamId, sizeof steamId))
	{
		Trips_NoList(client);
		return;
	}
	FormatEx(path, sizeof path, "/players/%s/pets/trips", steamId);
	Titan_ShowLoading(client, "Loading your expeditions");
	Titan_LoadingRetry(client, Trips_Retry);
	TitanAPI_Get(path, null, Trips_OnList, GetClientUserId(client));
}

/** "Retry" of the loading panel. */
static void Trips_Retry(int client, any data)
{
	ShowTrips(client);
}

static void Trips_NoList(int client)
{
	Titan_LoadingRetry(client, Trips_Retry);
	Titan_LoadingFailed(client, "Your expeditions can't be\nloaded right now. Try again, or\nsee them on titan.tf.");
}

public void Trips_OnList(int httpStatus, JSON body, const char[] error, any data)
{
	int client = GetClientOfUserId(data);
	if (client == 0 || !Titan_HideLoading(client)) // cancelled, or another menu is open by now
		return;
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("trips") || !root.HasKey("places") || !root.HasKey("hours"))
	{
		Trips_NoList(client);
		return;
	}
	Trips_ReadPlaces(root);
	int open = root.HasKey("free") ? root.GetInt("free") : 0;

	Menu menu = new Menu(Trips_Handler);
	menu.ExitBackButton = true;
	menu.SetTitle(TRIP_TITLE ... "\nYour pets visit a map and bring\nback what they find. Play on\nthat map and they come home\nsooner.\n \n");
	JSONArray trips = view_as<JSONArray>(root.Get("trips"));
	for (int i = 0; i < trips.Length; i++)
	{
		JSONObject trip = view_as<JSONObject>(trips.Get(i));
		Trips_AddTrip(menu, trip);
		delete trip;
	}
	delete trips;
	if (open > 0 && Trips_HasPlaces())
	{
		char row[2];
		row[0] = TRIP_ROW_SEND;
		menu.AddItem(row, "Send pets out");
		if (root.HasKey("again") && !root.IsNull("again"))
		{
			JSONObject again = view_as<JSONObject>(root.Get("again"));
			Trips_AddAgain(menu, again);
			delete again;
		}
	}
	char site[2];
	site[0] = TRIP_ROW_SITE;
	menu.AddItem(site, "Open on titan.tf");
	menu.Display(client, MENU_TIME_FOREVER);
}

/** A text of the website, clean; false without one. */
bool Trips_Text(JSONObject from, const char[] key, char[] text, int maxlength)
{
	text[0] = '\0';
	if (!from.HasKey(key) || from.IsNull(key) || !from.GetString(key, text, maxlength))
		return false;
	TitanAPI_SanitizeRemoteText(text, maxlength);
	Titan_Utf8Clean(text);
	return text[0] != '\0';
}

/** A row no wider than the menu: `name` is cut, `end` stays. */
void Trips_Row(Menu menu, const char[] info, const char[] name, const char[] end, int style = ITEMDRAW_DEFAULT)
{
	char text[TRIP_LINE];
	TitanMenu_Fit(text, sizeof text - strlen(end), name, TITAN_MENU_WIDTH - strlen(end));
	StrCat(text, sizeof text, end);
	menu.AddItem(info, text, style);
}

/** "Collect: Upward", or "Upward, back in 3 h 20 min", which can't be picked. */
static void Trips_AddTrip(Menu menu, JSONObject trip)
{
	char info[COPY_LEN + 1], id[COPY_LEN], place[NAME_LEN], line[TRIP_LINE], left[24];
	if (!trip.GetString("id", id, sizeof id) || !Trips_Text(trip, "place", place, sizeof place))
		return;
	int seconds = trip.GetInt("secondsLeft");
	FormatEx(info, sizeof info, "%c%s", TRIP_ROW_COLLECT, id);
	if (seconds <= 0)
	{
		FormatEx(line, sizeof line, "Collect: %s", place);
		Trips_Row(menu, info, line, "");
		return;
	}
	Trips_Wait(seconds, left, sizeof left);
	Format(left, sizeof left, ", back in %s", left);
	Trips_Row(menu, info, place, left, ITEMDRAW_DISABLED);
}

static void Trips_AddAgain(Menu menu, JSONObject again)
{
	char info[COPY_LEN + 1], id[COPY_LEN], place[NAME_LEN], line[TRIP_LINE], end[16];
	if (!again.GetString("id", id, sizeof id) || !Trips_Text(again, "place", place, sizeof place))
		return;
	FormatEx(info, sizeof info, "%c%s", TRIP_ROW_AGAIN, id);
	FormatEx(line, sizeof line, "Same team: %s", place);
	FormatEx(end, sizeof end, ", %d h", again.GetInt("hours"));
	Trips_Row(menu, info, line, end);
}

/** "3 h 20 min", "4 h", "12 min"; rounded up, so the pets are never later than it says. */
static void Trips_Wait(int seconds, char[] text, int maxlength)
{
	int minutes = (seconds + 59) / 60;
	if (minutes < 60)
		FormatEx(text, maxlength, "%d min", minutes);
	else if (minutes % 60 == 0)
		FormatEx(text, maxlength, "%d h", minutes / 60);
	else
		FormatEx(text, maxlength, "%d h %d min", minutes / 60, minutes % 60);
}

public int Trips_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowMain(client);
	else if (action == MenuAction_Select)
	{
		char info[COPY_LEN + 1];
		menu.GetItem(item, info, sizeof info);
		switch (info[0])
		{
			case TRIP_ROW_COLLECT: Trips_Ask(client, TITAN_EV_ITEMS_PET_TRIP_COLLECT, info[1]);
			case TRIP_ROW_AGAIN:   Trips_Ask(client, TITAN_EV_ITEMS_PET_TRIP_AGAIN, info[1]);
			case TRIP_ROW_SEND:    Trips_ShowPlaces(client);
			case TRIP_ROW_SITE:    ShowPetPage(client, "Pet expeditions", "/pets/expeditions");
		}
	}
	return 0;
}

// ---- requests and answers ---------------------------------------------------------------------------------------------

/** Collect a trip, or send its team again. */
static void Trips_Ask(int client, const char[] type, const char[] trip)
{
	JSONObject payload = new JSONObject();
	payload.SetString("trip", trip);
	Trips_Emit(client, type, payload);
	delete payload;
}

/** One request at a time for each player: a second press waits for the first answer. */
void Trips_Emit(int client, const char[] type, JSONObject payload)
{
	if (s_TripAt[client] > 0.0 && GetEngineTime() - s_TripAt[client] < FOOD_WAIT)
	{
		PrintToChat(client, TITAN_TAG ... "One moment, please.");
		return;
	}
	char eventId[80];
	s_TripAt[client] = GetEngineTime();
	if (g_Api && TitanAPI_EmitEx(client, type, payload, TitanEmit_Immediate | TitanEmit_FailIfOffline, eventId, sizeof eventId))
		return;
	s_TripAt[client] = 0.0;
	Food_TryAgain(client);
}

/** An answer of the website to one of the three events (TitanAPI_OnEventResult in food.sp). */
void Trips_OnResult(int client, const char[] type, bool applied, const char[] code, JSONObject result)
{
	s_TripAt[client] = 0.0;
	if (!applied)
	{
		Trips_Refused(client, code);
		return;
	}
	char place[NAME_LEN];
	if (result == null || !Trips_Text(result, "place", place, sizeof place))
		strcopy(place, sizeof place, "their trip");
	if (StrEqual(type, TITAN_EV_ITEMS_PET_TRIP_COLLECT))
	{
		Trips_Home(client, place, result);
		ShowTrips(client);
		return;
	}
	int chance, seconds;
	if (result != null)
	{
		chance = result.GetInt("chance");
		seconds = result.GetInt("secondsLeft");
	}
	char left[24];
	Trips_Wait(seconds, left, sizeof left);
	PrintToChat(client, TITAN_TAG ... "Your pets are off to %s, back in %s. Chance that it goes well: %d%%.", place, left, chance);
	PrintToChat(client, TITAN_TAG ... "Play on that map on any titan.tf server and they come home sooner.");
	LogMessage("[pets] trip: %L sent pets to %s, back in %s, chance %d%%", client, place, left, chance);
	TitanAPI_RefreshPlayer(client, "loadout"); // the pet that followed them may be away now
}

/** The pets are home: what they brought. */
static void Trips_Home(int client, const char[] place, JSONObject result)
{
	if (result == null)
		return;
	char found[192], credits[24];
	bool well = result.HasKey("success") && result.GetBool("success");
	int cents = result.GetInt("credits"), xp = result.GetInt("xp");
	Titan_FormatCredits(cents, credits, sizeof credits);
	Trips_Text(result, "found", found, sizeof found);
	PrintToChat(client, TITAN_TAG ... "Your pets are home from %s. %s Each got %d XP.", place,
		well ? "It went well!" : "It did not go well this time.", xp);
	if (cents > 0 || found[0] != '\0')
		PrintToChat(client, TITAN_TAG ... "They brought %s%s%s.", cents > 0 ? credits : "", cents > 0 && found[0] != '\0' ? " and " : "", found);
	LogMessage("[pets] trip: %L collected from %s: %s, %s, %s, %d XP each", client, place, well ? "went well" : "did not go well",
		credits, found[0] == '\0' ? "no items" : found, xp);
}

static void Trips_Refused(int client, const char[] code)
{
	if (StrEqual(code, "EXPEDITION_BUSY"))
		PrintToChat(client, TITAN_TAG ... "All your expeditions are out. Collect one first.");
	else if (StrEqual(code, "EXPEDITION_CLOSED"))
		PrintToChat(client, TITAN_TAG ... "That map is closed today. Please pick another one.");
	else if (StrEqual(code, "EXPEDITION_NOT_BACK"))
		PrintToChat(client, TITAN_TAG ... "These pets are not back yet.");
	else if (StrEqual(code, "EXPEDITION_COLLECTED"))
		PrintToChat(client, TITAN_TAG ... "You have collected this trip already.");
	else if (StrEqual(code, "TOO_HUNGRY"))
		PrintToChat(client, TITAN_TAG ... "One of these pets is too hungry. Feed it first.");
	else if (StrEqual(code, "BABY"))
		PrintToChat(client, TITAN_TAG ... "A baby pet stays home until it has grown up.");
	else if (StrEqual(code, "PET_IN_TRADE"))
		PrintToChat(client, TITAN_TAG ... "One of these pets is in a trade.");
	else if (StrEqual(code, "TEAM_CHANGED") || StrEqual(code, "ITEM_NOT_FOUND"))
		PrintToChat(client, TITAN_TAG ... "Not all of these pets are at home. Please pick a new team.");
	else
	{
		Food_TryAgain(client);
		return;
	}
	ShowTrips(client);
}

/** The website: the pets of a player on this server are back. */
public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (client <= 0 || !StrEqual(kind, TRIP_BACK_NOTICE) || !IsClientInGame(client))
		return;
	char place[NAME_LEN];
	if (data == null || !Trips_Text(data, "place", place, sizeof place))
		strcopy(place, sizeof place, "their trip");
	PrintToChat(client, TITAN_TAG ... "Your pets are back from %s. Type !pets trip to collect what they found.", place);
	LogMessage("[pets] trip: %L was told their pets are back from %s", client, place);
}

#include "trips-team.sp"
