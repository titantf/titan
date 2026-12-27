// titan-tf2loadout: the loadouts of each player (#1726), one per class at most,
// from GET /players/:steamId64/tf2-loadouts: at the map start, when their
// account loads and when the loadout changes on titan.tf. The site can switch
// the feature off for everyone (`enabled`). POST /tf2-loadout picks another
// loadout for a class (menu.sp) and answers the same body. When the site does
// not answer, the last answer stays and it is asked again until it does
// (titan/ask-again, #2652). A player without an answer gets the one titan-api
// saved, a day old at most (#2654). Random slots (#2285): fetch_random.sp.

/** Seconds titan-api keeps an answer for when the site is away. */
#define FETCH_SAVED 86400

/* The items of each player, every class (Tf2Item), and the loadouts they are of (Tf2Loadout). */
static ArrayList s_hItems[MAXPLAYERS + 1];
static ArrayList s_hLoadouts[MAXPLAYERS + 1];
/* What their Strange items counted (#1886, #1911): Tf2L_CountKey and count. The site hears of a kill up to half a
   minute later, so its count only raises this one while the player is here. */
static ArrayList s_hCounts[MAXPLAYERS + 1];
static bool s_bLoaded[MAXPLAYERS + 1];
/* The site's own switch, as of the last answer. */
static bool s_bSiteOn[MAXPLAYERS + 1];
static bool s_bFetching[MAXPLAYERS + 1];
static bool s_bAgain[MAXPLAYERS + 1];
/* A timer waits to ask again (Fetch_AskLater). */
static bool s_bWaits[MAXPLAYERS + 1];
/* A pick from the menu is on its way: its answer tells the player, not the reload the site asks for. */
static bool s_bPicking[MAXPLAYERS + 1];
static int s_iSignature[MAXPLAYERS + 1];
/* How often it was asked again since the last answer. */
static int s_iTries[MAXPLAYERS + 1];
/* One log line per map when the site does not answer. */
static bool s_bToldFailed;

void Fetch_Start()
{
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_hItems[client] = new ArrayList(sizeof(Tf2Item));
		s_hLoadouts[client] = new ArrayList(sizeof(Tf2Loadout));
		s_hCounts[client] = new ArrayList(2);
	}
	Fetch_StartRandom();
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		Fetch_Forget(client);
	}
	g_cvEnabled.AddChangeHook(Fetch_OnSwitch);
}

/** The player left or the map ends. */
void Fetch_Forget(int client)
{
	s_hItems[client].Clear();
	s_hLoadouts[client].Clear();
	s_hCounts[client].Clear();
	Fetch_ClearRandom(client);
	s_bLoaded[client] = false;
	s_bSiteOn[client] = false;
	s_bFetching[client] = false;
	s_bAgain[client] = false;
	s_bWaits[client] = false;
	s_bPicking[client] = false;
	s_iSignature[client] = 0;
	s_iTries[client] = 0;
}

/** titan-api went away: the answers that were on their way never come (#2655). */
void Fetch_OnApiGone()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		s_bFetching[client] = false;
		s_bAgain[client] = false;
		s_bPicking[client] = false;
	}
}

void Fetch_Reset()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		Fetch_Forget(client);
	}
	s_bToldFailed = false;
}

public void Fetch_OnSwitch(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Fetch_LoadAll();
}

void Fetch_LoadAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bApi && Tf2L_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Fetch_Ask(client);
		}
	}
}

/** Also from the saved copy: with the site away that is all there is (#2654). */
public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Fetch_Ask(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "loadout"))
	{
		Fetch_Ask(client);
	}
}

/** One request at a time per player; a change meanwhile asks again after the answer. */
void Fetch_Ask(int client)
{
	if (!g_bApi || g_cvEnabled.IntValue == 0 || !Tf2L_IsHuman(client))
	{
		return;
	}
	if (s_bFetching[client])
	{
		s_bAgain[client] = true;
		return;
	}
	char steamId[32], path[96];
	if (!TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return;
	}
	Format(path, sizeof(path), "/players/%s/tf2-loadouts", steamId);
	s_bFetching[client] = true;
	TitanAPI_Get(path, null, Fetch_OnAnswer, GetClientUserId(client), FETCH_SAVED);
}

public void Fetch_OnAnswer(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (!Tf2L_IsHuman(client))
	{
		return;
	}
	s_bFetching[client] = false;
	if (s_bAgain[client])
	{
		s_bAgain[client] = false;
		Fetch_Ask(client);
		return;
	}
	int before = s_iSignature[client];
	bool loaded = s_bLoaded[client];
	// The site did not answer and titan-api gave its saved copy, which never replaces an answer that is here.
	bool saved = httpStatus == 200 && (error[0] != '\0' || !TitanAPI_IsOnline());
	if ((saved && loaded) || !Fetch_Take(client, httpStatus, body, error))
	{
		Fetch_AskLater(client);
		return;
	}
	if (saved)
	{
		Fetch_AskLater(client);
	}
	else
	{
		s_iTries[client] = 0;
	}
	if (!loaded)
	{
		Late_Give(client);
	}
	else if (!s_bPicking[client] && before != s_iSignature[client] && IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x05Your TF2 loadout changed:\x01 taunts work now, the rest at your next resupply.");
	}
}

/** No answer of the site: ask again a little later, for as long as the player is here. One timer at a time. */
static void Fetch_AskLater(int client)
{
	if (s_bWaits[client])
	{
		return;
	}
	s_bWaits[client] = true;
	CreateTimer(Titan_AskWait(s_iTries[client]), Fetch_RetryTimer, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	s_iTries[client]++;
}

public Action Fetch_RetryTimer(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client != 0)
	{
		s_bWaits[client] = false;
		if (s_iTries[client] > 0) // else the site answered meanwhile
		{
			Fetch_Ask(client);
		}
	}
	return Plugin_Stop;
}

/** The site's answer (of the read and of a pick) becomes the player's loadouts. False when it is none. */
bool Fetch_Take(int client, int httpStatus, JSON body, const char[] error)
{
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("loadouts") || !root.HasKey("enabled"))
	{
		if (!s_bToldFailed)
		{
			s_bToldFailed = true;
			LogMessage("TF2 loadouts: no answer from the site (HTTP %d %s), players keep the last one", httpStatus, error);
		}
		return false;
	}
	s_hItems[client].Clear();
	s_hLoadouts[client].Clear();
	Fetch_ClearRandom(client);
	Worn_Stale(client);
	s_bSiteOn[client] = root.GetBool("enabled");
	int sum = s_bSiteOn[client] ? 1 : 0;
	JSONArray loadouts = view_as<JSONArray>(root.Get("loadouts"));
	for (int i = 0; i < loadouts.Length; i++)
	{
		JSONObject from = view_as<JSONObject>(loadouts.Get(i));
		sum += Fetch_AddLoadout(client, from);
		delete from;
	}
	delete loadouts;
	s_iSignature[client] = sum;
	s_bLoaded[client] = true;
	return true;
}

/** One class's loadout of the answer. Returns its part of the signature. */
static int Fetch_AddLoadout(int client, JSONObject from)
{
	Tf2Loadout loadout;
	loadout.classType = from.GetInt("classType");
	if (loadout.classType < 1 || loadout.classType > 9)
	{
		return 0;
	}
	from.GetString("slug", loadout.slug, sizeof(Tf2Loadout::slug));
	from.GetString("name", loadout.name, sizeof(Tf2Loadout::name));
	TitanAPI_SanitizeRemoteText(loadout.name, sizeof(Tf2Loadout::name));
	s_hLoadouts[client].PushArray(loadout, sizeof(loadout));
	int sum = 0;
	ArrayList numbers = new ArrayList();
	JSONArray items = view_as<JSONArray>(from.Get("items"));
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject one = view_as<JSONObject>(items.Get(i));
		Tf2Item item;
		item.classType = loadout.classType;
		int number = -1;
		if (Fetch_Item(one, item))
		{
			Fetch_SeeItem(client, item);
			number = s_hItems[client].PushArray(item, sizeof(item));
			sum += Tf2L_Sign(item);
		}
		numbers.Push(number);
		delete one;
	}
	delete items;
	sum += Fetch_AddRandom(client, loadout.classType, from, numbers);
	delete numbers;
	return sum;
}

/** The counts of an item of the answer. */
void Fetch_SeeItem(int client, const Tf2Item item)
{
	if (Tf2L_CountsKills(item.quality, item.slot))
	{
		Fetch_SeeCount(client, item.defindex, TF2L_KILLS, item.kills);
		for (int part = 0; part < item.partCount; part++)
		{
			Fetch_SeeCount(client, item.defindex, item.partTypes[part], item.partCounts[part]);
		}
	}
	for (int n = 0; n < item.counterCount; n++)
	{
		Fetch_SeeCount(client, item.defindex, Tf2L_CountType(item.counterTypes[n]), item.counterCounts[n]);
	}
}

/** One item of the answer; false for one that can not be given. */
bool Fetch_Item(JSONObject from, Tf2Item item)
{
	char slot[16];
	from.GetString("slot", slot, sizeof(slot));
	item.slot = Tf2L_SlotOf(slot);
	item.defindex = from.GetInt("defindex");
	if (item.slot == Tf2Slot_None || item.defindex < 0)
	{
		return false;
	}
	item.skin = from.GetInt("skin");
	item.wear = from.GetInt("wear");
	item.unusual = from.GetInt("unusual");
	item.australium = from.GetBool("australium");
	item.festive = from.GetBool("festive");
	item.killstreak = from.GetInt("killstreak");
	item.sheen = from.GetInt("sheen");
	item.killstreaker = from.GetInt("killstreaker");
	item.paint = from.GetInt("paint");
	item.paint2 = from.GetInt("paint2");
	item.style = from.GetInt("style");
	// Not in the answer of a site from before #1886.
	item.quality = from.HasKey("quality") ? from.GetInt("quality") : -1;
	item.kills = from.HasKey("kills") ? from.GetInt("kills") : 0;
	// The answer of a site from before #2014 has one taunt.
	item.place = from.HasKey("place") ? from.GetInt("place") : (item.slot == Tf2Slot_Taunt ? 1 : 0);
	if (from.HasKey("titanTaunt"))
	{
		from.GetString("titanTaunt", item.titanTaunt, sizeof(Tf2Item::titanTaunt));
	}
	Fetch_Parts(from, item);
	Fetch_Counters(from, item);
	item.spellCount = 0;
	JSONArray spells = view_as<JSONArray>(from.Get("spells"));
	for (int i = 0; i < spells.Length && item.spellCount < TF2L_SPELLS; i++)
	{
		JSONObject spell = view_as<JSONObject>(spells.Get(i));
		int attr = spell.GetInt("attribute");
		if (attr >= TF2L_SPELL_FIRST && attr <= TF2L_SPELL_LAST)
		{
			// Every spell value is a whole number.
			item.spellAttrs[item.spellCount] = attr;
			item.spellValues[item.spellCount] = float(spell.GetInt("value"));
			item.spellCount++;
		}
		delete spell;
	}
	delete spells;
	return true;
}

/** The Strange Parts of a Strange weapon; none in the answer of a site from before #1911. */
static void Fetch_Parts(JSONObject from, Tf2Item item)
{
	item.partCount = 0;
	if (!Tf2L_CountsKills(item.quality, item.slot) || !from.HasKey("parts"))
	{
		return;
	}
	JSONArray parts = view_as<JSONArray>(from.Get("parts"));
	for (int i = 0; i < parts.Length && item.partCount < TF2L_PARTS; i++)
	{
		JSONObject part = view_as<JSONObject>(parts.Get(i));
		int type = part.GetInt("type");
		if (type > TF2L_KILLS && type < TF2L_TYPES)
		{
			item.partTypes[item.partCount] = type;
			item.partCounts[item.partCount] = part.GetInt("count");
			item.partCount++;
		}
		delete part;
	}
	delete parts;
}

/** What a Strange item counts by itself; the kills of a weapon in the answer of a site from before it said so. */
static void Fetch_Counters(JSONObject from, Tf2Item item)
{
	item.counterCount = 0;
	if (item.quality != TF2L_STRANGE)
	{
		return;
	}
	if (!from.HasKey("counters"))
	{
		if (Tf2L_CountsKills(item.quality, item.slot))
		{
			item.counterTypes[0] = TF2L_KILLS;
			item.counterCounts[0] = item.kills;
			item.counterCount = 1;
		}
		return;
	}
	JSONArray counters = view_as<JSONArray>(from.Get("counters"));
	for (int i = 0; i < counters.Length && item.counterCount < TF2L_COUNTERS; i++)
	{
		JSONObject counter = view_as<JSONObject>(counters.Get(i));
		int type = counter.GetInt("type");
		if (type >= TF2L_KILLS && type < TF2L_TYPES)
		{
			item.counterTypes[item.counterCount] = type;
			item.counterCounts[item.counterCount] = counter.GetInt("count");
			item.counterCount++;
		}
		delete counter;
	}
	delete counters;
}

/** The site's count of a Strange weapon; ours stays when it is ahead. */
static void Fetch_SeeCount(int client, int defindex, int type, int count)
{
	int key = Tf2L_CountKey(defindex, type);
	int i = s_hCounts[client].FindValue(key, 0);
	if (i == -1)
	{
		i = s_hCounts[client].Push(key);
		s_hCounts[client].Set(i, count, 1);
	}
	else if (count > s_hCounts[client].Get(i, 1))
	{
		s_hCounts[client].Set(i, count, 1);
	}
}

/** How many of `type` this Strange item of the player counted. */
int Fetch_CountOf(int client, int defindex, int type)
{
	int i = s_hCounts[client].FindValue(Tf2L_CountKey(defindex, type), 0);
	return i == -1 ? 0 : s_hCounts[client].Get(i, 1);
}

/** `add` more of `type`. Returns the new count. */
int Fetch_AddCount(int client, int defindex, int type, int add)
{
	int count = Tf2L_Sum(Fetch_CountOf(client, defindex, type), add);
	Fetch_SeeCount(client, defindex, type, count);
	return count;
}

/* ---------------------------------- reads --------------------------------- */

/** The player's loadouts are here: of the site, or the saved copy. */
bool Fetch_HasAnswer(int client)
{
	return s_bLoaded[client];
}

/** The site has loadouts switched on, or did not answer for this player yet. */
bool Fetch_IsOn(int client)
{
	return s_bSiteOn[client] || !s_bLoaded[client];
}

/** The loadout in use for this class; false when the player uses their own items. */
bool Fetch_Loadout(int client, int classType, Tf2Loadout loadout)
{
	for (int i = 0; s_bSiteOn[client] && i < s_hLoadouts[client].Length; i++)
	{
		s_hLoadouts[client].GetArray(i, loadout, sizeof(loadout));
		if (loadout.classType == classType)
		{
			return true;
		}
	}
	return false;
}

/** The items of every class as saved: how many, and one of them. What a player gets of them: worn.sp. */
int Fetch_Count(int client)
{
	return s_hItems[client].Length;
}

void Fetch_Get(int client, int i, Tf2Item item)
{
	s_hItems[client].GetArray(i, item, sizeof(item));
}

/** The newest counts go on the item. */
void Fetch_Refresh(int client, Tf2Item item)
{
	if (Tf2L_CountsKills(item.quality, item.slot))
	{
		item.kills = Fetch_CountOf(client, item.defindex, TF2L_KILLS);
		for (int part = 0; part < item.partCount; part++)
		{
			item.partCounts[part] = Fetch_CountOf(client, item.defindex, item.partTypes[part]);
		}
	}
	for (int n = 0; n < item.counterCount; n++)
	{
		item.counterCounts[n] = Fetch_CountOf(client, item.defindex, Tf2L_CountType(item.counterTypes[n]));
	}
}

bool Fetch_IsPicking(int client)
{
	return s_bPicking[client];
}

void Fetch_SetPicking(int client, bool picking)
{
	s_bPicking[client] = picking;
}
