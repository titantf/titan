// pets_tf2: a new expedition in the game (titantf/titan#6995): the map, the length and the pets. Part of trips.sp, which
// has the list of trips, the requests and the answers.

enum struct TripPlace
{
	char key[TRIP_KEY];
	char name[NAME_LEN];
	char level[24];
	bool daily;
}

enum struct TripPet
{
	char copy[COPY_LEN];
	char name[NAME_LEN];
	char stays[12]; // why it can't go, "" = it can
	int adds;       // to the chance, in tenths of a percent
	bool picked;
}

/** The maps and lengths of the last answer; they are the same for everyone. */
static ArrayList s_Places;
static int s_Hours[TRIP_HOURS];
static int s_HourCount;

/** What the player is putting together. */
static ArrayList s_Team[MAXPLAYERS + 1];
static char s_Place[MAXPLAYERS + 1][TRIP_KEY];
static char s_PlaceName[MAXPLAYERS + 1][NAME_LEN];
static int s_For[MAXPLAYERS + 1];            // hours
static int s_Food[MAXPLAYERS + 1];           // that each pet uses up
static int s_Chance[MAXPLAYERS + 1][2];      // the least and the most, in percent

/** What the player was putting together is gone. */
void Trips_ResetTeam(int client)
{
	delete s_Team[client];
	s_Place[client][0] = '\0';
	s_PlaceName[client][0] = '\0';
	s_For[client] = 0;
}

/** Is there a map to send pets to? */
bool Trips_HasPlaces()
{
	return s_Places.Length > 0 && s_HourCount > 0;
}

void Trips_ReadPlaces(JSONObject root)
{
	if (s_Places == null)
		s_Places = new ArrayList(sizeof(TripPlace));
	s_Places.Clear();
	JSONArray places = view_as<JSONArray>(root.Get("places"));
	for (int i = 0; i < places.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(places.Get(i));
		TripPlace place;
		if (row.GetString("key", place.key, sizeof place.key) && Trips_Text(row, "name", place.name, sizeof place.name)
			&& Trips_Text(row, "level", place.level, sizeof place.level))
		{
			place.daily = row.HasKey("daily") && row.GetBool("daily");
			s_Places.PushArray(place);
		}
		delete row;
	}
	delete places;
	JSONArray hours = view_as<JSONArray>(root.Get("hours"));
	s_HourCount = 0;
	for (int i = 0; i < hours.Length && s_HourCount < TRIP_HOURS; i++)
		s_Hours[s_HourCount++] = hours.GetInt(i);
	delete hours;
}

void Trips_ShowPlaces(int client)
{
	Menu menu = new Menu(Trips_PlaceHandler);
	menu.ExitBackButton = true;
	menu.SetTitle(TRIP_TITLE ... "\nWhere do they go? Maps of today\nhave better finds.\n \n");
	TripPlace place;
	char end[40];
	for (int i = 0; i < s_Places.Length; i++)
	{
		s_Places.GetArray(i, place);
		FormatEx(end, sizeof end, " (%s%s)", place.level, place.daily ? ", today" : "");
		Trips_Row(menu, place.key, place.name, end);
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Trips_PlaceHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowTrips(client);
	else if (action == MenuAction_Select)
	{
		char key[TRIP_KEY];
		menu.GetItem(item, key, sizeof key);
		int at = s_Places.FindString(key, TripPlace::key);
		if (at == -1) // the maps of the day changed while the menu was open
		{
			PrintToChat(client, TITAN_TAG ... "That map is closed now. Please pick another one.");
			Trips_ShowPlaces(client);
			return 0;
		}
		TripPlace place;
		s_Places.GetArray(at, place);
		strcopy(s_Place[client], sizeof s_Place[], place.key);
		strcopy(s_PlaceName[client], sizeof s_PlaceName[], place.name);
		Trips_ShowHours(client);
	}
	return 0;
}

static void Trips_ShowHours(int client)
{
	char title[TRIP_LINE], info[8], text[24];
	TitanMenu_Fit(title, sizeof title, s_PlaceName[client], TITAN_MENU_WIDTH);
	Menu menu = new Menu(Trips_HoursHandler);
	menu.ExitBackButton = true;
	menu.SetTitle(TRIP_TITLE ... "\n%s\nHow long? Longer trips find\nmore.\n \n", title);
	for (int i = 0; i < s_HourCount; i++)
	{
		IntToString(s_Hours[i], info, sizeof info);
		FormatEx(text, sizeof text, "%d hour%s", s_Hours[i], s_Hours[i] == 1 ? "" : "s");
		menu.AddItem(info, text);
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Trips_HoursHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		Trips_ShowPlaces(client);
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		s_For[client] = StringToInt(info);
		Trips_AskTeam(client);
	}
	return 0;
}

/** Asks for the pets of the player, with what each adds on this map. */
static void Trips_AskTeam(int client)
{
	char steamId[32], path[64], hours[8];
	if (!g_Api || !TitanAPI_GetSteamId64(client, steamId, sizeof steamId))
	{
		Trips_NoTeam(client);
		return;
	}
	FormatEx(path, sizeof path, "/players/%s/pets/trips/team", steamId);
	IntToString(s_For[client], hours, sizeof hours);
	StringMap query = new StringMap();
	query.SetString("hours", hours);
	query.SetString("place", s_Place[client]);
	Titan_ShowLoading(client, "Loading your pets");
	Titan_LoadingRetry(client, Trips_RetryTeam);
	TitanAPI_Get(path, query, Trips_OnTeam, GetClientUserId(client));
	delete query;
}

static void Trips_RetryTeam(int client, any data)
{
	Trips_AskTeam(client);
}

static void Trips_NoTeam(int client)
{
	Titan_LoadingRetry(client, Trips_RetryTeam);
	Titan_LoadingFailed(client, "Your pets can't be loaded right\nnow. Try again in a moment.");
}

public void Trips_OnTeam(int httpStatus, JSON body, const char[] error, any data)
{
	int client = GetClientOfUserId(data);
	if (client == 0 || !Titan_HideLoading(client))
		return;
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("pets"))
	{
		Trips_NoTeam(client);
		return;
	}
	s_Food[client] = root.GetInt("food");
	s_Chance[client][0] = root.GetInt("minChance");
	s_Chance[client][1] = root.GetInt("maxChance");
	delete s_Team[client];
	s_Team[client] = new ArrayList(sizeof(TripPet));
	JSONArray pets = view_as<JSONArray>(root.Get("pets"));
	for (int i = 0; i < pets.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(pets.Get(i));
		TripPet pet;
		if (row.GetString("copy", pet.copy, sizeof pet.copy) && Trips_Text(row, "name", pet.name, sizeof pet.name))
		{
			row.GetString("stays", pet.stays, sizeof pet.stays);
			pet.adds = row.GetInt("adds");
			s_Team[client].PushArray(pet);
		}
		delete row;
	}
	delete pets;
	if (s_Team[client].Length == 0)
		ShowNote(client, "Expeditions", "You have no pet at home. Pets\nhatch from Pet Eggs: find one\nwhile you play, or buy one in\nthe shop on titan.tf.");
	else
		Trips_ShowTeam(client, 0);
}

/** The pets to pick, from row `first`; the chance in the title goes with the picks. */
static void Trips_ShowTeam(int client, int first)
{
	char title[TRIP_LINE], chance[TRIP_LINE], end[24], info[8];
	int picked, adds;
	TripPet pet;
	for (int i = 0; i < s_Team[client].Length; i++)
	{
		s_Team[client].GetArray(i, pet);
		if (pet.picked)
		{
			picked++;
			adds += pet.adds;
		}
	}
	if (picked == 0)
		FormatEx(chance, sizeof chance, "Pick up to %d pets", TRIP_PETS);
	else
	{
		int percent = (adds + 5) / 10;
		if (percent < s_Chance[client][0])
			percent = s_Chance[client][0];
		if (percent > s_Chance[client][1])
			percent = s_Chance[client][1];
		FormatEx(chance, sizeof chance, "Chance that it goes well: %d%%", percent);
	}
	FormatEx(end, sizeof end, ", %d h", s_For[client]);
	TitanMenu_Fit(title, sizeof title - strlen(end), s_PlaceName[client], TITAN_MENU_WIDTH - strlen(end));
	StrCat(title, sizeof title, end);

	Menu menu = new Menu(Trips_TeamHandler);
	menu.ExitBackButton = true;
	menu.SetTitle(TRIP_TITLE ... "\n%s\nEach pet uses up %d food.\n%s\n \n", title, s_Food[client], chance);
	menu.AddItem("go", "Send them", picked > 0 ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	for (int i = 0; i < s_Team[client].Length; i++)
	{
		s_Team[client].GetArray(i, pet);
		IntToString(i, info, sizeof info);
		if (pet.stays[0] == '\0')
		{
			FormatEx(end, sizeof end, ", +%d%%", (pet.adds + 5) / 10);
			Format(pet.name, sizeof pet.name, "%s%s", pet.picked ? "[x] " : "", pet.name);
			Trips_Row(menu, info, pet.name, end, picked < TRIP_PETS || pet.picked ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
		}
		else
			Trips_Row(menu, info, pet.name, StrEqual(pet.stays, "baby") ? ", a baby" : StrEqual(pet.stays, "hungry") ? ", too hungry" : ", in a trade",
				ITEMDRAW_DISABLED);
	}
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int Trips_TeamHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		Trips_ShowHours(client);
	else if (action == MenuAction_Select && s_Team[client] != null)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		if (StrEqual(info, "go"))
		{
			Trips_Send(client);
			return 0;
		}
		int at = StringToInt(info);
		if (at < s_Team[client].Length)
			s_Team[client].Set(at, !s_Team[client].Get(at, TripPet::picked), TripPet::picked);
		Trips_ShowTeam(client, menu.Selection);
	}
	return 0;
}

static void Trips_Send(int client)
{
	JSONArray pets = new JSONArray();
	TripPet pet;
	for (int i = 0; i < s_Team[client].Length; i++)
	{
		s_Team[client].GetArray(i, pet);
		if (pet.picked)
			pets.PushString(pet.copy);
	}
	JSONObject payload = new JSONObject();
	payload.SetString("place", s_Place[client]);
	payload.SetInt("hours", s_For[client]);
	payload.Set("pets", pets);
	delete pets;
	Trips_Emit(client, TITAN_EV_ITEMS_PET_TRIP_SEND, payload);
	delete payload;
}
