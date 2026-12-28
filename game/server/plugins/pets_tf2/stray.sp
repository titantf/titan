// pets_tf2: stray pets and abandoned ones (titantf/titan#3610). Now and then one stands on the map for a few minutes,
// and a player who feeds it may adopt it. The website rolls everything: whether one comes, which, and who wins it.
// This plugin tells it how much is played here and asks (this file), shows the pet (stray-look.sp) and lets players feed
// it (stray-menu.sp).
// - Asked STRAY_FIRST seconds into a map and every STRAY_ASK after, only with a human on the server. While one is out here the
//   website answers with the same one, so a map change or a crash finds it again.
// - Its spot is one of the spot finder's (titan/spots): on the nav mesh where players walk to, clear of spawn rooms,
//   points, flags and carts, and clear of the payload's track (titan/spots/track). It has no collision.
// - None in Slender Fortress: its text and its light give a hiding player away.
// - A website that does not know these events yet: nothing happens until the next map.
// The log lines "[pets] stray: ... appeared" and "... adopted by ..." say that all of it works.

// The event names of packages/game-contract, for a titan/api that does not have them yet.
#if !defined TITAN_EV_ITEMS_STRAY_NEXT
 #define TITAN_EV_ITEMS_STRAY_NEXT "items.stray.next"
#endif
#if !defined TITAN_EV_ITEMS_STRAY_FEED
 #define TITAN_EV_ITEMS_STRAY_FEED "items.stray.feed"
#endif
#if !defined TITAN_EV_ITEMS_STRAY_GONE
 #define TITAN_EV_ITEMS_STRAY_GONE "items.stray.gone"
#endif

#define STRAY_ID_LEN   64
#define STRAY_TITLE    (2 * NAME_LEN + 32)
#define STRAY_FIRST    60.0  // seconds from the start of a map to the first question
#define STRAY_ASK      300.0 // and between two
#define STRAY_TICK     5     // seconds between two looks at who plays
#define STRAY_WALK     20.0  // the spot finder walks the map from the spawns first
#define STRAY_AGAIN    15.0  // seconds between two searches for a spot
#define STRAY_TRIES    3
#define STRAY_SPOTS    6     // spots of one search
#define STRAY_APART    400.0 // units between them

enum struct Stray
{
	char id[STRAY_ID_LEN]; // "" = there is none on this server
	bool abandoned;        // it had an owner
	int species;           // its number in pets.cfg
	char rarity[RARITY_LEN];
	int gender;            // GENDER_*
	int level;
	char name[NAME_LEN];
	bool dyed;
	int colour[3];
	int skin;
	float size;            // times the size of its species
	char effect[NAME_LEN];
	int unusual;           // UNUSUAL_*
	char system[UNUSUAL_SYSTEM_LEN];
	float endAt;           // engine time at which it leaves
	bool placed;           // it stands at `at`
	float at[3];
	float yaw;
}

Stray g_Stray;
int g_StraySerial;                    // another number for every stray, and after a map change

static char s_Ended[STRAY_ID_LEN];    // the last one that left or was adopted here: a late answer does not bring it back
static int s_Seconds;                 // of play since the last question
static int s_SecondsAsked;            // that the open question told
static float s_NextAsk;
static int s_Question;                // the number of the last one: an answer to an older one is too late
static bool s_Open;                   // it has no answer yet
static bool s_Silent;                 // the website does not answer on this map
static bool s_Live;                   // it has answered: strays exist
static bool s_Walked;                 // the spot finder walked this map
static int s_Tries;

/** OnPluginStart. */
void Stray_Init()
{
	CreateTimer(float(STRAY_TICK), Timer_StrayTick, _, TIMER_REPEAT);
	StrayLook_Init();
	StrayMenu_Init();
}

/** OnMapStart: the entities went with the last map. */
void Stray_MapStart()
{
	Stray none;
	g_Stray = none;
	g_StraySerial++;
	s_NextAsk = GetEngineTime() + STRAY_FIRST;
	s_Open = false;
	s_Silent = false;
	s_Walked = false;
	StrayLook_Forget();
}

/** OnConfigsExecuted: the load line of this map. */
void Stray_MapReady()
{
	char map[64];
	Stray_Map(map, sizeof map);
	if (Stray_Allowed())
		LogMessage("[pets] strays: ready on %s, asks the website after %.0f seconds and then every %.0f", map, STRAY_FIRST, STRAY_ASK);
	else
		LogMessage("[pets] strays: none on %s, a Slender Fortress map", map);
}

void Stray_Reset(int client)
{
	StrayLook_Reset(client);
	StrayMenu_Reset(client);
}

/** Strays exist: the website answered since the plugin started. */
bool Stray_Live()
{
	return s_Live;
}

static bool Stray_Allowed()
{
	return Title_Allowed() && !TitanSlender_IsRunning();
}

static void Stray_Map(char[] map, int maxlength)
{
	char path[PLATFORM_MAX_PATH];
	GetCurrentMap(path, sizeof path);
	GetMapDisplayName(path, map, maxlength);
}

/** Every few seconds: who plays counts, and the website is asked when it is time. */
public Action Timer_StrayTick(Handle timer)
{
	int humans = 0, playing = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || IsFakeClient(i))
			continue;
		humans++;
		if (GetClientTeam(i) >= 2 && !TitanAfk_Is(i))
			playing++;
	}
	if (humans == 0 || s_Silent || !g_Api || !Stray_Allowed())
		return Plugin_Continue;
	s_Seconds = Stray_Seconds(s_Seconds, playing * STRAY_TICK);
	if (GetEngineTime() >= s_NextAsk)
		Stray_Ask();
	return Plugin_Continue;
}

static void Stray_Ask()
{
	char map[64], mode[32];
	Stray_Map(map, sizeof map);
	if (GetFeatureStatus(FeatureType_Native, "TitanMode_GetId") == FeatureStatus_Available)
		TitanMode_GetId(mode, sizeof mode);
	if (mode[0] == '\0')
		strcopy(mode, sizeof mode, "normal");
	JSONObject payload = new JSONObject();
	payload.SetString("map", map);
	payload.SetString("mode", mode);
	payload.SetInt("activeSeconds", s_Seconds);
	s_NextAsk = GetEngineTime() + STRAY_ASK;
	s_Open = true;
	s_SecondsAsked = s_Seconds;
	s_Seconds = 0;
	// The answer may come during the call.
	bool sent = TitanAPI_EmitWithCallback(0, TITAN_EV_ITEMS_STRAY_NEXT, payload, TitanEmit_Immediate | TitanEmit_ServerScoped,
		Stray_OnNext, ++s_Question);
	delete payload;
	if (!sent && s_Open)
		Stray_Silent("the website does not know them yet");
}

/** Nothing more is asked on this map. The play until then is not counted later: strays would all come at once. */
static void Stray_Silent(const char[] why)
{
	s_Open = false;
	s_Seconds = 0;
	s_Silent = true;
	LogMessage("[pets] strays: %s, tried again on the next map", why);
}

public void Stray_OnNext(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if (status == TitanEvent_Retry || data != s_Question || !s_Open)
		return;
	s_Open = false;
	if (status == TitanEvent_Rejected)
	{
		char why[96];
		FormatEx(why, sizeof why, "the website said no (%s)", code);
		Stray_Silent(why);
		return;
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate) // it did not get there: told with the next question
	{
		s_Seconds = Stray_Seconds(s_Seconds, s_SecondsAsked);
		return;
	}
	if (result == null || !result.HasKey("stray"))
		return;
	s_Live = true;
	if (result.IsNull("stray"))
	{
		if (g_Stray.id[0] != '\0') // it was won or ended elsewhere
			Stray_Clear(true);
		return;
	}
	JSONObject from = view_as<JSONObject>(result.Get("stray"));
	Stray now;
	bool good = Stray_Read(from, now);
	delete from;
	if (!good || StrEqual(now.id, s_Ended))
		return;
	if (StrEqual(now.id, g_Stray.id))
	{
		g_Stray.endAt = now.endAt;
		return;
	}
	Stray_Clear(false);
	g_Stray = now;
	if (!PetExists(now.species))
	{
		LogMessage("[pets] stray: pet %d is not on this server", now.species);
		Stray_End("no_place");
		return;
	}
	s_Tries = 0;
	Stray_Plan(0.1);
}

static void Stray_Text(JSONObject from, const char[] key, char[] text, int maxlength)
{
	text[0] = '\0';
	if (from.HasKey(key) && !from.IsNull(key) && from.GetString(key, text, maxlength))
		ItemText(text, maxlength);
}

static int Stray_Int(JSONObject from, const char[] key, int other)
{
	return from.HasKey(key) && !from.IsNull(key) ? from.GetInt(key) : other;
}

/** The answer of the website; the fields mean what they mean in a Pet slot (item.sp). */
static bool Stray_Read(JSONObject from, Stray stray)
{
	Stray_Text(from, "id", stray.id, STRAY_ID_LEN);
	stray.species = Stray_Int(from, "species", 0);
	int left = Stray_Int(from, "secondsLeft", 0);
	if (stray.id[0] == '\0' || stray.species <= 0 || left <= 0)
		return false;
	stray.endAt = GetEngineTime() + float(left);

	char text[UNUSUAL_SYSTEM_LEN + 8];
	Stray_Text(from, "kind", text, sizeof text);
	stray.abandoned = StrEqual(text, "abandoned");
	Stray_Text(from, "gender", text, sizeof text);
	stray.gender = Age_Gender(text);
	Stray_Text(from, "colour", text, sizeof text);
	stray.dyed = ReadColour(text, stray.colour);
	Stray_Text(from, "effect", text, sizeof text);
	if (IsEffectName(text))
		strcopy(stray.effect, NAME_LEN, text);
	Stray_Text(from, "unusual", text, sizeof text);
	stray.unusual = Unusual_Parse(text, stray.system, UNUSUAL_SYSTEM_LEN);
	Stray_Text(from, "rarity", stray.rarity, RARITY_LEN);
	Stray_Text(from, "name", stray.name, NAME_LEN);

	bool known = stray.species <= g_PetCount;
	stray.level = Stray_Int(from, "level", 1);
	stray.skin = Stray_Int(from, "skin", 0);
	if (stray.skin < 0 || stray.skin > 255)
		stray.skin = known ? g_Pet[stray.species].skin : 0;
	stray.size = Item_Size(Stray_Int(from, "size", 100), known ? g_Pet[stray.species].sizeMin : SIZE_MIN,
		known ? g_Pet[stray.species].sizeMax : SIZE_MAX);
	return true;
}

static void Stray_Plan(float seconds)
{
	CreateTimer(seconds, Timer_StrayPlace, g_StraySerial, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_StrayPlace(Handle timer, int serial)
{
	if (serial != g_StraySerial || g_Stray.id[0] == '\0' || g_Stray.placed)
		return Plugin_Stop;
	if (!s_Walked) // only on a map that gets a stray: the walk takes a little of every frame for a while
	{
		s_Walked = true;
		TitanSpots_OnMapStart();
		Stray_Plan(STRAY_WALK);
		return Plugin_Stop;
	}
	s_Tries++;
	if (Stray_Spot() && Stray_Put())
	{
		g_Stray.placed = true;
		Stray_Appeared();
	}
	else if (s_Tries < STRAY_TRIES)
		Stray_Plan(STRAY_AGAIN);
	else
	{
		LogMessage("[pets] stray: no place for it after %d searches", s_Tries);
		Stray_End("no_place");
	}
	return Plugin_Stop;
}

/** Finds a spot and the direction it looks in. */
static bool Stray_Spot()
{
	if (!PetRoom())
		return false;
	TitanSpotOptions opt;
	opt.Init();
	opt.count = STRAY_SPOTS;
	opt.minSpacing = STRAY_APART;
	opt.side = TitanSpotSide_Any;
	opt.maxTries = 128;
	opt.remember = false;
	float spots[STRAY_SPOTS][3];
	TitanSpotSource sources[STRAY_SPOTS];
	int found = TitanSpots_Find(spots, sources, opt);
	char line[512];
	TitanSpots_Summary("strays", found, STRAY_SPOTS, sources, line, sizeof line);
	LogMessage("%s", line);
	TitanTrack_Read();
	for (int i = 0; i < found; i++)
	{
		if (TitanTrack_Near(spots[i]))
			continue;
		g_Stray.at = spots[i];
		g_Stray.yaw = StrayLook_Yaw(spots[i]);
		return true;
	}
	return false;
}

/** It stands on the map: everyone hears of it, and of a Legendary or Mythic one also what it is. */
static void Stray_Appeared()
{
	char map[64], title[STRAY_TITLE], kind[16];
	Stray_Map(map, sizeof map);
	Stray_Title(title, sizeof title);
	Age_Kind(g_Stray.gender, false, kind, sizeof kind);
	int left = RoundToNearest(g_Stray.endAt - GetEngineTime());
	LogMessage("[pets] stray: %s (%s) %s level %d, %s, appeared on %s at %.0f %.0f %.0f for %d seconds", title, g_Stray.rarity, kind,
		g_Stray.level, g_Stray.abandoned ? "abandoned" : "stray", map, g_Stray.at[0], g_Stray.at[1], g_Stray.at[2], left);

	char colour[16];
	Stray_Colour(colour, sizeof colour);
	int minutes = Wait_Left(left, 0, 60);
	if (Stray_IsGrand())
		PrintToChatAll(TITAN_TAG ... "%s%s" ... COLOR_WHITE ... "! %s %s is on this map for %d min. Find it and feed it to adopt it.", colour, g_Stray.rarity,
			g_Stray.abandoned ? "An abandoned" : "A stray", g_Pet[g_Stray.species].name, minutes);
	else
		PrintToChatAll(TITAN_TAG ... "%s pet is on this map for %d min. Find it and feed it: maybe it goes home with you.",
			g_Stray.abandoned ? "An abandoned" : "A stray", minutes);
}

/** Everyone on the server hears what this one is. */
bool Stray_IsGrand()
{
	return StrEqual(g_Stray.rarity, "Legendary") || StrEqual(g_Stray.rarity, "Mythic");
}

/** "Rex the Crow", "Unusual Crow". */
void Stray_Title(char[] text, int maxlength)
{
	bool named = g_Stray.name[0] != '\0';
	FormatEx(text, maxlength, "%s%s%s%s", g_Stray.name, named ? " the " : "", g_Stray.unusual != UNUSUAL_NONE ? "Unusual " : "",
		g_Pet[g_Stray.species].name);
}

/** The same in a sentence: "the stray Crow", "the abandoned Crow", "Rex the Crow". `start`: it is the first word. */
void Stray_Called(char[] text, int maxlength, bool start = false)
{
	Stray_Title(text, maxlength);
	if (g_Stray.name[0] == '\0')
		Format(text, maxlength, "%s %s %s", start ? "The" : "the", g_Stray.abandoned ? "abandoned" : "stray", text);
}

/** The colour of its rarity, as on the website. */
void Stray_Rgb(int rgb[3])
{
	static const char rarities[][] = { "Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic" };
	static const int colours[] = { 0x7E7E7E, 0x00AA4C, 0x008EC1, 0xAC00E6, 0xDB9E1C, 0xFFD700 };
	int value = 0xFFFFFF;
	for (int i = 0; i < sizeof rarities; i++)
	{
		if (StrEqual(g_Stray.rarity, rarities[i]))
			value = colours[i];
	}
	rgb[0] = (value >> 16) & 0xFF;
	rgb[1] = (value >> 8) & 0xFF;
	rgb[2] = value & 0xFF;
}

/** That colour for chat. */
void Stray_Colour(char[] text, int maxlength)
{
	int rgb[3];
	Stray_Rgb(rgb);
	FormatEx(text, maxlength, "\x07%02X%02X%02X", rgb[0], rgb[1], rgb[2]);
}

/** Its time is over: it walks off, and players hear that they can stop looking. */
void Stray_TimeUp()
{
	if (g_Stray.placed)
	{
		char called[STRAY_TITLE];
		Stray_Called(called, sizeof called, true);
		PrintToChatAll(TITAN_TAG ... "%s left. Another one comes when you play on.", called);
		LogMessage("[pets] stray: %s left, nobody adopted it", called);
	}
	Stray_End(g_Stray.placed ? "timeout" : "no_place");
}

/** It leaves without an owner, and the website is told: an abandoned one then waits for another time. */
static void Stray_End(const char[] reason)
{
	JSONObject payload = new JSONObject();
	payload.SetString("stray", g_Stray.id);
	payload.SetString("reason", reason);
	if (g_Api)
		TitanAPI_EmitWithCallback(0, TITAN_EV_ITEMS_STRAY_GONE, payload, TitanEmit_ServerScoped, Stray_OnGone);
	delete payload;
	Stray_Clear(true);
}

public void Stray_OnGone(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	// The website ends it by its own clock too, so nothing depends on this answer.
}

/** Takes it off the map; `puff`: players see it go. */
void Stray_Clear(bool puff)
{
	if (g_Stray.id[0] == '\0')
		return;
	strcopy(s_Ended, sizeof s_Ended, g_Stray.id);
	StrayLook_Remove(puff);
	StrayLook_Untold();
	Stray none;
	g_Stray = none;
	g_StraySerial++;
}
