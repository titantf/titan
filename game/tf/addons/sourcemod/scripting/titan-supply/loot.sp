// economy.loot emission and result display. The plugin reports WHAT was picked
// up; the server rolls amounts, applies hourly caps and grants (§13). Effects
// shown to players come from TitanAPI_OnEventResult (persistent forward, §4.2).
// Every loot XP gain is also pushed to the level HUD as "+N" (titan-hud only
// shows titan-economy's live gains once it has them, so loot XP never showed
// there), and each floor XP badge (medal) shows "XP Medal +N" with the level in
// the hint panel like titan-economy's XP lines (setting dropXp, #931). Text only
// for XP the server really added: a refused medal says nothing, and a player at
// the hourly medal cap no longer picks medals up.

/** Medal XP lines within this many seconds add up to one total. */
#define LOOT_MEDAL_WINDOW 3.5
/** Seconds without medals after the server refused one at the hourly cap (then one more try). */
#define LOOT_MEDAL_CAP_PAUSE 300.0
/** No answer for a picked-up item or fragment by then: say that it is saved. */
#define LOOT_SLOW_SECONDS 5.0
/** Every this many seconds: is the player who found something in the game by now? */
#define LOOT_LOADING_TICK 5.0
/** The server refuses pickups for the rest of the minute: say so once in this many seconds. */
#define LOOT_TOO_FAST_SECONDS 60.0
#define LOOT_RESULT_BYTES 2048

/** XP and medals of the answer being read, shown one frame later (Loot_FrameMedalXp). */
static int g_iLootMedalNewXp[MAXPLAYERS + 1];
static int g_iLootMedalNewCount[MAXPLAYERS + 1];
/** Event id of the last medal: a refusal does not say which kind of loot it was for. */
static char g_sLootMedalEvent[MAXPLAYERS + 1][64];
/** Event id of the last item or fragment without an answer yet, "" when none. */
static char s_sLootWait[MAXPLAYERS + 1][64];
/** The container (CONTAINER_*) that event was for, -1 for other loot: a refusal does not say. */
static int s_iLootWaitContainer[MAXPLAYERS + 1] = { -1, ... };
static float g_flLootMedalPausedUntil[MAXPLAYERS + 1];
static int g_iLootMedalXp[MAXPLAYERS + 1];
static int g_iLootMedalCount[MAXPLAYERS + 1];
static float g_flLootMedalAt[MAXPLAYERS + 1];
/** When the player was last told that they pick up too much at once, 0 = never. */
static float s_flLootTooFastAt[MAXPLAYERS + 1];

/** Broke a special faucet (paid 2x): its result line says so, as legacy faucet.sp did. */
static bool g_bLootFaucetBreaker[MAXPLAYERS + 1];

/** Set before each faucet Loot_Emit, so a lost result never leaves a stale flag for the next faucet. */
void Loot_SetFaucetBreaker(int client, bool breaker)
{
	g_bLootFaucetBreaker[client] = breaker;
}

/** Forget a leaving player's medals. */
void Loot_ResetClient(int client)
{
	g_iLootMedalNewXp[client] = 0;
	g_iLootMedalNewCount[client] = 0;
	g_sLootMedalEvent[client][0] = '\0';
	s_sLootWait[client][0] = '\0';
	g_flLootMedalPausedUntil[client] = 0.0;
	g_iLootMedalXp[client] = 0;
	g_iLootMedalCount[client] = 0;
	g_flLootMedalAt[client] = 0.0;
	s_flLootTooFastAt[client] = 0.0;
}

/** More pickups in one minute than the server takes (#5311): these gave nothing, whatever they were. */
static void Loot_ShowTooFast(int client)
{
	float now = GetEngineTime();
	if (!IsClientInGame(client) || (s_flLootTooFastAt[client] != 0.0 && now - s_flLootTooFastAt[client] < LOOT_TOO_FAST_SECONDS))
	{
		return;
	}
	s_flLootTooFastAt[client] = now;
	PrintToChat(client, "\x07FFFFFFYou picked up too much at once. The last pickups gave nothing, wait a minute.");
}

/** At the hourly medal cap: medals stay on the floor, as they would give nothing. */
bool Loot_MedalsPaused(int client)
{
	return GetEngineTime() < g_flLootMedalPausedUntil[client];
}

/** "+N" on the level HUD for XP the server granted (titan-hud's TitanHud_AddLevelXp). */
static void Loot_PushLevelXp(int client, int xp)
{
	if (g_bHud && xp > 0 && GetFeatureStatus(FeatureType_Native, "TitanHud_AddLevelXp") == FeatureStatus_Available)
	{
		TitanHud_AddLevelXp(client, xp * 1000);
	}
}

/**
 * XP of one medal. The answer's new score and level reach the snapshot right
 * after its results, so the line is written one frame later, once for all
 * medals of that answer.
 */
static void Loot_AddMedalXp(int client, int xp)
{
	if (g_iLootMedalNewCount[client] == 0)
	{
		RequestFrame(Loot_FrameMedalXp, GetClientUserId(client));
	}
	g_iLootMedalNewXp[client] += xp;
	g_iLootMedalNewCount[client]++;
}

/**
 * Hint line of the medals, the style of titan-economy's XP lines: "XP Medal +N"
 * and "Total +N XP [450/1,000] (12)", the total adding up the medals of one
 * burst. Off with the dropXp setting at 0, like the other XP lines.
 */
public void Loot_FrameMedalXp(any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || g_iLootMedalNewCount[client] == 0)
	{
		return;
	}
	int xp = g_iLootMedalNewXp[client];
	int medals = g_iLootMedalNewCount[client];
	g_iLootMedalNewXp[client] = 0;
	g_iLootMedalNewCount[client] = 0;
	float now = GetEngineTime();
	if (now - g_flLootMedalAt[client] > LOOT_MEDAL_WINDOW)
	{
		g_iLootMedalXp[client] = 0;
		g_iLootMedalCount[client] = 0;
	}
	g_flLootMedalAt[client] = now;
	g_iLootMedalXp[client] += xp;
	g_iLootMedalCount[client] += medals;

	int mode = 2;
	int score, level;
	bool known = false;
	if (g_bApi)
	{
		TitanAPI_GetSetting(client, "dropXp", mode);
		known = TitanAPI_GetInt(client, "profile.score", score) && TitanAPI_GetInt(client, "profile.level", level);
	}
	LogMessage("Medal XP: %L +%d XP (%d medals, %d in a row, +%d), score %d, level %d",
		client, xp, medals, g_iLootMedalCount[client], g_iLootMedalXp[client], score, level);
	// An answer can come while the player loads the next map: no panel to write to then.
	if (mode <= 0 || !IsClientInGame(client))
	{
		return;
	}
	char amount[24], total[24], count[24], where[160];
	Titan_FormatNumber(xp, amount, sizeof(amount));
	Titan_FormatNumber(g_iLootMedalXp[client], total, sizeof(total));
	if (g_iLootMedalCount[client] > 1)
	{
		Format(count, sizeof(count), " (%d medals)", g_iLootMedalCount[client]);
	}
	if (known)
	{
		int rebirths, spentXp, boostPct;
		TitanLevel_ReadRebirth(client, rebirths, spentXp, boostPct);
		char progress[48], levelText[TITAN_LEVEL_TEXT];
		TitanLevel_FormatProgress(TitanLevel_ShownXp(score, spentXp), progress, sizeof(progress));
		TitanLevel_Format(level, levelText, sizeof(levelText), _, TitanLevel_ReadSeason(client));
		Format(where, sizeof(where), " %s (%s)", progress, levelText);
	}
	Titan_FitHint(client, "xp medal", "XP Medal +%s\nTotal +%s XP%s" ... FIT_FILLER, amount, total, count, where);
}

/** Still no answer for the item or fragment this player picked up last (#1467). */
public Action Timer_LootSlow(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	char eventId[64];
	pack.ReadString(eventId, sizeof(eventId));
	if (client != 0 && StrEqual(s_sLootWait[client], eventId))
	{
		PrintToChat(client, "\x07FFFFFFThe server is slow. What you picked up is saved and shows here soon.");
	}
	return Plugin_Stop;
}

/** Report a pickup. `rollId`/`role` only for faucets. */
void Loot_Emit(int client, const char[] kind, int source, const char[] rollId = "", const char[] role = "")
{
	if (!g_bApi || !Titan_IsValidClient(client, false))
	{
		return;
	}
	char sourceName[16];
	Supply_SourceName(source, sourceName, sizeof(sourceName));
	JSONObject payload = new JSONObject();
	payload.SetString("kind", kind);
	payload.SetString("source", sourceName);
	if (rollId[0] != '\0')
	{
		payload.SetString("rollId", rollId);
	}
	if (role[0] != '\0')
	{
		payload.SetString("role", role);
	}
	bool medal = StrEqual(kind, "xpBadge");
	int container = Container_OfKind(kind);
	// The roll after 20 minutes of play is no pickup: nobody waits for its answer.
	bool timer = source == SOURCE_TIMER;
	bool shown = !timer && (container != -1 || StrEqual(kind, "item") || StrEqual(kind, "fragment"));
	if (shown)
	{
		s_iLootWaitContainer[client] = container;
		if (TitanAPI_EmitEx(client, TITAN_EV_ECONOMY_LOOT, payload, TITAN_EV_ECONOMY_LOOT_FLAGS,
			s_sLootWait[client], sizeof(s_sLootWait[])))
		{
			DataPack pack;
			CreateDataTimer(LOOT_SLOW_SECONDS, Timer_LootSlow, pack, TIMER_FLAG_NO_MAPCHANGE);
			pack.WriteCell(GetClientUserId(client));
			pack.WriteString(s_sLootWait[client]);
		}
	}
	else if (medal)
	{
		TitanAPI_EmitEx(client, TITAN_EV_ECONOMY_LOOT, payload, TITAN_EV_ECONOMY_LOOT_FLAGS,
			g_sLootMedalEvent[client], sizeof(g_sLootMedalEvent[]));
	}
	else
	{
		TitanAPI_Emit(client, TITAN_EV_ECONOMY_LOOT, payload, TITAN_EV_ECONOMY_LOOT_FLAGS);
	}
	delete payload;
	if (medal || shown || timer)
	{
		TitanAPI_RequestFlush(); // the player waits to see what it gave: not with the next 5 s batch
	}
}

/** XP for non-loot pickups (oddities): through titan-economy when loaded, else the counter directly. */
void Loot_AwardXP(int client, int baseMilli, const char[] reason)
{
	if (Util_IsFarmMode())
	{
		return;
	}
	if (g_bEconomy)
	{
		TitanEconomy_AwardXP(client, baseMilli, reason);
	}
	else if (g_bApi)
	{
		char key[64];
		Format(key, sizeof(key), "xp:%s", reason);
		TitanAPI_AddCounter(client, key, baseMilli);
	}
}

static void Loot_FirstItem(JSONObject granted, char[] name, int nameLen, char[] quality, int qualityLen)
{
	name[0] = '\0';
	quality[0] = '\0';
	JSONArray items = view_as<JSONArray>(granted.Get("items"));
	if (items == null)
	{
		return;
	}
	if (items.Length > 0)
	{
		JSONObject item = view_as<JSONObject>(items.Get(0));
		item.GetString("name", name, nameLen);
		item.GetString("quality", quality, qualityLen);
		delete item;
	}
	delete items;
	TitanAPI_SanitizeRemoteText(name, nameLen);
	TitanAPI_SanitizeRemoteText(quality, qualityLen);
}

/** Hex colour of a rarity: the shared table of all 15 qualities (#821). */
static void Loot_RarityColor(const char[] rarity, char[] out, int maxlen)
{
	TitanItems_RarityColor(rarity, out, maxlen);
}

/** Rare or rarer (ITEM_RARITY_ORDER from Rare up); unknown rarities are not. */
static bool Loot_IsRareOrAbove(const char[] rarity)
{
	static const char rare[][] = { "Rare", "Epic", "Legendary", "Mythic", "Holy", "Divine", "Grand", "Sacred", "Exotic", "Corrupted", "Lost", "Iconic", "Titanium" };
	for (int i = 0; i < sizeof(rare); i++)
	{
		if (StrEqual(rarity, rare[i]))
		{
			return true;
		}
	}
	return false;
}

/**
 * A dropped item, like TF2: Rare and rarer are announced to everyone on the
 * server at the moment of the drop ("<name> has found: <item>"), anything
 * else only to the player. Never later: the found-items inbox only tells the
 * player (titan-players found.sp).
 */
static void Loot_AnnounceItem(int client, const char[] verb, const char[] quality, const char[] name)
{
	char color[16];
	Loot_RarityColor(quality, color, sizeof(color));
	if (Loot_IsRareOrAbove(quality))
	{
		Util_AnnounceAll(client, verb, color, name);
	}
	else
	{
		PrintToChat(client, "\x07FFFFFFYou have %s: \x07%s%s", verb, color, name);
	}
}

/** The items after the first: the play timer can give a blueprint on top of its item (#1895). */
static void Loot_AnnounceMore(int client, JSONObject granted)
{
	JSONArray items = view_as<JSONArray>(granted.Get("items"));
	if (items == null)
	{
		return;
	}
	char name[128], quality[32];
	for (int i = 1; i < items.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		item.GetString("name", name, sizeof(name));
		item.GetString("quality", quality, sizeof(quality));
		delete item;
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanAPI_SanitizeRemoteText(quality, sizeof(quality));
		Loot_AnnounceItem(client, "found", quality, name);
	}
	delete items;
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
	TitanEventStatus status, const char[] code, JSONObject result)
{
	if (!StrEqual(type, TITAN_EV_ECONOMY_LOOT))
	{
		return;
	}
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client == 0)
	{
		return;
	}
	int container = -1;
	bool waited = StrEqual(eventId, s_sLootWait[client]);
	if (waited)
	{
		container = s_iLootWaitContainer[client];
		s_sLootWait[client][0] = '\0';
	}
	if (status == TitanEvent_Rejected && StrEqual(code, "LOOT_CAP"))
	{
		if (g_sLootMedalEvent[client][0] != '\0' && StrEqual(eventId, g_sLootMedalEvent[client]))
		{
			g_flLootMedalPausedUntil[client] = GetEngineTime() + LOOT_MEDAL_CAP_PAUSE;
			LogMessage("Medal XP: %L is at the hourly cap, no medals for %.0f s", client, LOOT_MEDAL_CAP_PAUSE);
		}
		else if (container != -1)
		{
			Container_ShowCap(client, container);
		}
		else if (waited && IsClientInGame(client))
		{
			PrintToChat(client, "\x07FFFFFFThere was nothing in it. You have found a lot in the last hour, try again in a while.");
		}
		return;
	}
	if (status == TitanEvent_Rejected && StrEqual(code, "RATE_LIMITED"))
	{
		Loot_ShowTooFast(client);
		return;
	}
	// A duplicate: the server applied it, but its first answer never arrived (#1467).
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null)
	{
		return;
	}
	if (!IsClientInGame(client))
	{
		Loot_ShowLater(client, result);
		return;
	}
	Loot_Show(client, result);
}

/**
 * The map changed before the answer came and the player still loads the new one:
 * chat to them fails now, and the server takes the item as shown. So it is kept
 * and shown once they are in the game.
 */
static void Loot_ShowLater(int client, JSONObject result)
{
	char kind[16], text[LOOT_RESULT_BYTES];
	result.GetString("kind", kind, sizeof(kind));
	// Gems show no line, and medals only a short hint.
	if (StrEqual(kind, "gems") || StrEqual(kind, "xpBadge") || StrEqual(kind, "crumpkin")
		|| !result.ToString(text, sizeof(text), JSON_COMPACT))
	{
		return;
	}
	DataPack pack;
	CreateDataTimer(LOOT_LOADING_TICK, Timer_LootShowLater, pack, TIMER_REPEAT); // goes on through another map change
	pack.WriteCell(GetClientUserId(client));
	pack.WriteString(text);
}

public Action Timer_LootShowLater(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	if (client == 0)
	{
		return Plugin_Stop;
	}
	if (!IsClientInGame(client))
	{
		return Plugin_Continue;
	}
	char text[LOOT_RESULT_BYTES];
	pack.ReadString(text, sizeof(text));
	JSONObject result = JSONObject.FromString(text);
	if (result != null)
	{
		Loot_Show(client, result);
		delete result;
	}
	return Plugin_Stop;
}

/** Tell a player in the game, or everyone, what a pickup gave. */
static void Loot_Show(int client, JSONObject result)
{
	char kind[16];
	result.GetString("kind", kind, sizeof(kind));
	JSONObject granted = view_as<JSONObject>(result.Get("granted"));
	if (granted == null)
	{
		return;
	}
	int xp = granted.GetInt("xp");
	int container = Container_OfKind(kind);
	int gems = granted.GetInt("gems"), cents = granted.GetInt("cents"), luckyCoins = granted.GetInt("luckycoins");
	char name[128], quality[32], amount[24];
	Loot_FirstItem(granted, name, sizeof(name), quality, sizeof(quality));
	Loot_AnnounceMore(client, granted);
	delete granted;
	Titan_FormatNumber(xp, amount, sizeof(amount));
	Loot_PushLevelXp(client, xp);
	if (StrEqual(kind, "xpBadge") && xp > 0)
	{
		Loot_AddMedalXp(client, xp);
	}
	else if (StrEqual(kind, "xpVial") && xp > 0)
	{
		Format(amount, sizeof(amount), "%s XP", amount);
		Util_AnnounceAll(client, "collected an XP drop", SUPPLY_RARITY_MYTHIC, amount);
	}
	else if (StrEqual(kind, "faucet") && xp > 0)
	{
		Format(amount, sizeof(amount), "%s XP", amount);
		Util_AnnounceAll(client, g_bLootFaucetBreaker[client] ? "looted from breaking a supply faucet" : "earned from a supply faucet",
			SUPPLY_RARITY_MYTHIC, amount);
		g_bLootFaucetBreaker[client] = false;
	}
	else if (container != -1)
	{
		if (name[0] != '\0')
		{
			Loot_AnnounceItem(client, "found", quality, name);
			Loot_OfferChest(client, kind, name);
		}
		else
		{
			Container_ShowFind(client, container, gems, cents, luckyCoins, xp);
		}
	}
	else if ((StrEqual(kind, "item") || StrEqual(kind, "fragment")) && name[0] != '\0')
	{
		Loot_AnnounceItem(client, StrEqual(kind, "item") ? "found" : "looted", quality, name);
		Loot_OfferChest(client, kind, name);
	}
}

/**
 * A supply chest or supply drop fragment (opened like a chest) or a found
 * chest: titan-items asks "Open your <name> now?" (#141).
 */
static void Loot_OfferChest(int client, const char[] kind, const char[] name)
{
	bool chest = StrEqual(kind, "fragment")
		|| (StrContains(name, "chest", false) != -1 && StrContains(name, "fragment", false) == -1);
	if (chest && GetFeatureStatus(FeatureType_Native, "TitanItems_OfferChest") == FeatureStatus_Available)
	{
		TitanItems_OfferChest(client, name);
	}
}
