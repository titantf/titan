// pets_tf2: what the menu of this map's pet stadium reads and sends (titantf/titan#6994); the menus are in stadium-menu.sp.
// The website keeps the rules, fights the battle and answers; the menu shows what it read a moment before, so an answer can
// still be "no". In Slender Fortress, and with a website that has no such read, the page of the stadium opens instead.

// The event names of packages/game-contract, for a titan/api that does not have them yet.
#if !defined TITAN_EV_ITEMS_STADIUM_PLACE
 #define TITAN_EV_ITEMS_STADIUM_PLACE "items.stadium.place"
#endif
#if !defined TITAN_EV_ITEMS_STADIUM_CHALLENGE
 #define TITAN_EV_ITEMS_STADIUM_CHALLENGE "items.stadium.challenge"
#endif
#if !defined TITAN_EV_ITEMS_STADIUM_FEED
 #define TITAN_EV_ITEMS_STADIUM_FEED "items.stadium.feed"
#endif
#if !defined TITAN_EV_ITEMS_STADIUM_CALL_BACK
 #define TITAN_EV_ITEMS_STADIUM_CALL_BACK "items.stadium.callBack"
#endif

#define STADIUM_PICKS 3  // most pets in one challenge (STADIUM_CHALLENGE_PETS of the website)
#define STADIUM_LINE  96 // bytes of a row

enum { STADIUM_PUT = 1, STADIUM_FIGHT, STADIUM_FEED, STADIUM_BACK }; // what an open request does

/** A pet at home, or one in the stadium. */
enum struct StadiumPet
{
	char copy[COPY_LEN];   // of a pet at home
	char state[8];         // the same: "ready", "baby", "hungry" or "trade"
	char player[NAME_LEN]; // the owner of one in the stadium
	char name[NAME_LEN];   // or its species
	int power;
	int food;
}

enum struct StadiumFood
{
	char key[FOOD_LEN];
	char name[NAME_LEN];
	int count;
}

/** What a player's menu was made from. */
enum struct StadiumView
{
	char map[64];
	char name[STADIUM_NAME];
	char holder[STADIUM_NAME];
	char sent[NAME_LEN]; // the pet of the open request; of a challenge: how many
	int heldSince;       // unix times, 0 = none
	int protectedUntil;
	int barredUntil;
	int todayCents;
	bool own;
	bool room;
	int mine;            // the player's pet in `inside`, -1 = none
	int picks;
	int pick[STADIUM_PICKS]; // rows of `pets`, in the order they fight
	float askedAt;       // when the open request was sent, 0 = none is open
	ArrayList pets;      // StadiumPet
	ArrayList inside;    // StadiumPet
	ArrayList foods;     // StadiumFood
}

StadiumView g_StadiumView[MAXPLAYERS + 1];

/** Why the website said no; the pet and the food stay as they were. */
static const char s_NoCode[][] = {
	"STADIUM_NOT_FOUND", "STADIUM_HELD", "STADIUM_FULL", "STADIUM_BARRED", "STADIUM_BUSY", "STADIUM_EMPTY", "STADIUM_OWN",
	"STADIUM_PROTECTED", "STADIUM_LIMIT", "PET_THERE", "NO_PET_THERE", "PET_FULL", "NOT_OWNED", "ITEM_NOT_FOUND", "BABY",
	"TOO_HUNGRY", "PET_IN_TRADE"
};
static const char s_NoText[][] = {
	"This map has no pet stadium.",
	"Somebody took the stadium a moment ago. Now you have to fight for it.",
	"There is no room for another pet.",
	"You lost this stadium. You can come back 2 hours after that.",
	"Somebody was faster. Please try again.",
	"Nobody holds the stadium any more. Type !pets stadium to put a pet in.",
	"This stadium is yours already.",
	"The stadium was taken a moment ago and is safe for now.",
	"You hold as many stadiums as you can. Call a pet back from another one first.",
	"You have a pet in this stadium already.",
	"Your pet is not in this stadium any more.",
	"Your pet is full. You keep the food.",
	"You have none of that food left.",
	"You no longer have that pet.",
	"A baby is too young for this.",
	"Each pet needs 30% food for this. Feed it first: !pets feed",
	"That pet is in an open trade. Close the trade first."
};

/** OnClientConnected and OnClientDisconnect. */
void StadiumMenu_Reset(int client)
{
	delete g_StadiumView[client].pets;
	delete g_StadiumView[client].inside;
	delete g_StadiumView[client].foods;
	g_StadiumView[client].askedAt = 0.0;
	g_StadiumView[client].picks = 0;
	g_StadiumView[client].mine = -1;
}

/** `!pets stadium`: asks for the stadium of this map; the menu comes with the answer. */
void ShowStadium(int client)
{
	if (TitanSlender_IsRunning())
	{
		ShowStadiumPage(client);
		return;
	}
	char steamId[32], path[64], map[64];
	if (!g_FoodLive || !g_Api || !TitanAPI_GetSteamId64(client, steamId, sizeof steamId))
	{
		StadiumMenu_NoRead(client);
		return;
	}
	Stadium_Map(map, sizeof map);
	FormatEx(path, sizeof path, "/players/%s/stadium", steamId);
	StringMap query = new StringMap();
	query.SetString("map", map);
	Titan_ShowLoading(client, "Loading the pet stadium");
	Titan_LoadingRetry(client, StadiumMenu_Retry);
	TitanAPI_Get(path, query, StadiumMenu_OnRead, GetClientUserId(client));
	delete query;
}

/** "Retry" of the loading panel. */
static void StadiumMenu_Retry(int client, any data)
{
	ShowStadium(client);
}

static void StadiumMenu_NoRead(int client)
{
	Titan_LoadingRetry(client, StadiumMenu_Retry);
	Titan_LoadingFailed(client, "The pet stadium can't be loaded\nright now. Try again in a\nmoment.");
}

public void StadiumMenu_OnRead(int httpStatus, JSON body, const char[] error, any data)
{
	int client = GetClientOfUserId(data);
	if (client == 0 || !Titan_HideLoading(client)) // cancelled, or another menu is open by now
		return;
	if (httpStatus == 404) // a website without this read
	{
		ShowStadiumPage(client);
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("defenders") || !root.HasKey("pets") || !root.HasKey("foods"))
	{
		StadiumMenu_NoRead(client);
		return;
	}
	if (!root.GetBool("stadium"))
	{
		ShowNote(client, "Pet Stadium", "There is no pet stadium on this\nmap. See all of them on titan.tf:\nPets, then Stadiums.");
		return;
	}
	StadiumMenu_Keep(client, root);
	StadiumMenu_Main(client);
}

// ---- what was read -------------------------------------------------------------------

static void StadiumMenu_Keep(int client, JSONObject root)
{
	float askedAt = g_StadiumView[client].askedAt; // a request can be open while the menu is read again
	StadiumMenu_Reset(client);
	g_StadiumView[client].askedAt = askedAt;
	Stadium_Map(g_StadiumView[client].map, sizeof(StadiumView::map));
	StadiumMenu_Text(root, "name", g_StadiumView[client].name, sizeof(StadiumView::name));
	StadiumMenu_Text(root, "holder", g_StadiumView[client].holder, sizeof(StadiumView::holder));
	g_StadiumView[client].heldSince = root.GetInt("heldSince");
	g_StadiumView[client].protectedUntil = root.GetInt("protectedUntil");
	g_StadiumView[client].barredUntil = root.GetInt("barredUntil");
	g_StadiumView[client].todayCents = root.GetInt("todayCents");
	g_StadiumView[client].own = root.GetBool("own");
	g_StadiumView[client].room = root.GetBool("room");
	g_StadiumView[client].pets = StadiumMenu_Pets(root, "pets");
	g_StadiumView[client].inside = StadiumMenu_Pets(root, "defenders", g_StadiumView[client].mine);
	g_StadiumView[client].foods = new ArrayList(sizeof(StadiumFood));
	JSONArray foods = view_as<JSONArray>(root.Get("foods"));
	StadiumFood food;
	for (int i = 0; i < foods.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(foods.Get(i));
		StadiumMenu_Text(row, "key", food.key, sizeof food.key);
		StadiumMenu_Text(row, "name", food.name, sizeof food.name);
		food.count = row.GetInt("count");
		if (food.count > 0)
			g_StadiumView[client].foods.PushArray(food);
		delete row;
	}
	delete foods;
}

/** The pets of a list; `mine` is the row of the player's own, -1 without one. */
static ArrayList StadiumMenu_Pets(JSONObject root, const char[] key, int &mine = -1)
{
	ArrayList list = new ArrayList(sizeof(StadiumPet));
	JSONArray pets = view_as<JSONArray>(root.Get(key));
	mine = -1;
	for (int i = 0; i < pets.Length; i++)
	{
		StadiumPet pet;
		JSONObject row = view_as<JSONObject>(pets.Get(i));
		StadiumMenu_Text(row, "copy", pet.copy, sizeof pet.copy);
		StadiumMenu_Text(row, "state", pet.state, sizeof pet.state);
		StadiumMenu_Text(row, "player", pet.player, sizeof pet.player);
		StadiumMenu_Text(row, "name", pet.name, sizeof pet.name);
		int species = row.GetInt("species");
		if (pet.name[0] == '\0')
			strcopy(pet.name, sizeof pet.name, species > 0 && species <= g_PetCount ? g_Pet[species].name : "Pet");
		pet.power = row.GetInt("power");
		pet.food = row.GetInt("food");
		if (row.HasKey("mine") && row.GetBool("mine"))
			mine = i;
		list.PushArray(pet);
		delete row;
	}
	delete pets;
	return list;
}

/** A text of the website as players may see it; "" when there is none. */
static void StadiumMenu_Text(JSONObject from, const char[] key, char[] text, int maxlength)
{
	text[0] = '\0';
	if (!from.HasKey(key) || from.IsNull(key) || !from.GetString(key, text, maxlength))
		return;
	TitanAPI_SanitizeRemoteText(text, maxlength);
	Titan_Utf8Clean(text);
}

// ---- what the player does ----------------------------------------------------------------

/** One request at a time for each player: a second press waits for the first answer. Closes `payload`. */
void StadiumMenu_Send(int client, int action, const char[] type, JSONObject payload, const char[] pet)
{
	if (g_StadiumView[client].askedAt > 0.0 && GetEngineTime() - g_StadiumView[client].askedAt < FOOD_WAIT)
	{
		delete payload;
		PrintToChat(client, TITAN_TAG ... "One moment, please.");
		return;
	}
	payload.SetString("map", g_StadiumView[client].map);
	strcopy(g_StadiumView[client].sent, sizeof(StadiumView::sent), pet);
	g_StadiumView[client].askedAt = GetEngineTime();
	// The answer may come during the call. Its data: what was done, and by whom.
	int about = action << 16 | (GetClientUserId(client) & 0xFFFF);
	bool sent = g_Api && TitanAPI_EmitWithCallback(client, type, payload, TitanEmit_Immediate | TitanEmit_FailIfOffline,
		StadiumMenu_OnDone, about);
	delete payload;
	if (!sent && g_StadiumView[client].askedAt > 0.0)
	{
		g_StadiumView[client].askedAt = 0.0;
		Food_TryAgain(client);
	}
}

public void StadiumMenu_OnDone(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if (status == TitanEvent_Retry)
		return;
	int client = GetClientOfUserId(data & 0xFFFF);
	if (client == 0 || !IsClientInGame(client)) // they left; the website has done it, or not
		return;
	g_StadiumView[client].askedAt = 0.0;
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		StadiumMenu_Refused(client, code);
		return;
	}
	TitanAPI_RefreshPlayer(client, "loadout"); // the pet of the Pet slot may have gone in or come home
	switch (data >> 16)
	{
		case STADIUM_PUT: StadiumMenu_WentIn(client, result);
		case STADIUM_FIGHT: StadiumMenu_Fought(client, result);
		case STADIUM_FEED: StadiumMenu_Ate(client, result);
		case STADIUM_BACK:
		{
			PrintToChat(client, TITAN_TAG ... "%s is home again. What it earned is yours.", g_StadiumView[client].sent);
			LogMessage("[pets] stadium: %L called a pet back from %s", client, g_StadiumView[client].map);
		}
	}
}

static void StadiumMenu_Refused(int client, const char[] code)
{
	for (int i = 0; i < sizeof s_NoCode; i++)
	{
		if (StrEqual(code, s_NoCode[i]))
		{
			PrintToChat(client, TITAN_TAG ... "%s", s_NoText[i]);
			return;
		}
	}
	Food_TryAgain(client);
}

static void StadiumMenu_WentIn(int client, JSONObject result)
{
	bool first = result != null && result.HasKey("first") && result.GetBool("first");
	if (first)
		PrintToChatAll(TITAN_TAG_NAMES ... "%N took the empty pet stadium of %s with %s!", client, g_StadiumView[client].name, g_StadiumView[client].sent);
	PrintToChat(client, TITAN_TAG ... "%s is in the stadium and earns credits for every full hour. Keep it fed: !pets stadium", g_StadiumView[client].sent);
	LogMessage("[pets] stadium: %L put a pet in, %s%s", client, g_StadiumView[client].map, first ? ", it was empty" : "");
}

/** Everybody reads who won; the challenger also reads the rounds. */
static void StadiumMenu_Fought(int client, JSONObject result)
{
	if (result == null || !result.HasKey("rounds") || !result.HasKey("won"))
		return;
	char mine[NAME_LEN], theirs[NAME_LEN];
	JSONArray rounds = view_as<JSONArray>(result.Get("rounds"));
	int count = rounds.Length;
	for (int i = 0; i < count; i++)
	{
		JSONObject row = view_as<JSONObject>(rounds.Get(i));
		StadiumMenu_Text(row, "challenger", mine, sizeof mine);
		StadiumMenu_Text(row, "defender", theirs, sizeof theirs);
		bool up = row.GetBool("won");
		PrintToChat(client, TITAN_TAG ... "Round %d: your %s %s %s (%d health left).", i + 1, mine, up ? "beat" : "lost to", theirs, row.GetInt("healthLeft"));
		delete row;
	}
	delete rounds;
	bool won = result.GetBool("won");
	if (won)
		PrintToChatAll(TITAN_TAG_NAMES ... "%N won the pet stadium of %s!", client, g_StadiumView[client].name);
	else
		PrintToChatAll(TITAN_TAG_NAMES ... "%N fought for the pet stadium of %s and lost.", client, g_StadiumView[client].name);
	LogMessage("[pets] stadium: %L challenged %s with %s pets: %s, %d rounds", client, g_StadiumView[client].map, g_StadiumView[client].sent, won ? "won" : "lost", count);
}

static void StadiumMenu_Ate(int client, JSONObject result)
{
	if (result != null && result.HasKey("food") && result.HasKey("left"))
		PrintToChat(client, TITAN_TAG ... "%s eats. Food: %d of 100. You have %d of it left.", g_StadiumView[client].sent, result.GetInt("food"), result.GetInt("left"));
	else
		PrintToChat(client, TITAN_TAG ... "%s eats. Yum!", g_StadiumView[client].sent);
	LogMessage("[pets] stadium: %L fed a pet in %s", client, g_StadiumView[client].map);
}
