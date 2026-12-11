// economy.loot emission and result display. The plugin reports WHAT was picked
// up; the server rolls amounts, applies hourly caps and grants (§13). Effects
// shown to players come from TitanAPI_OnEventResult (persistent forward, §4.2).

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
	TitanAPI_Emit(client, TITAN_EV_ECONOMY_LOOT, payload, TITAN_EV_ECONOMY_LOOT_FLAGS);
	delete payload;
}

/** XP for non-loot pickups (oddities): through titan-economy when loaded, else the counter directly. */
void Loot_AwardXP(int client, int baseMilli, const char[] reason)
{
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

static void Loot_RarityColor(const char[] rarity, char[] out, int maxlen)
{
	if (StrEqual(rarity, "Uncommon"))
	{
		strcopy(out, maxlen, "00AA4C");
	}
	else if (StrEqual(rarity, "Rare"))
	{
		strcopy(out, maxlen, "008EC1");
	}
	else if (StrEqual(rarity, "Epic"))
	{
		strcopy(out, maxlen, "ac00e6");
	}
	else if (StrEqual(rarity, "Legendary"))
	{
		strcopy(out, maxlen, "DB9E1C");
	}
	else
	{
		strcopy(out, maxlen, "7E7E7E");
	}
}

/** Rare or rarer (ITEM_RARITY_ORDER from Rare up); unknown rarities are not. */
static bool Loot_IsRareOrAbove(const char[] rarity)
{
	static const char rare[][] = { "Rare", "Epic", "Legendary", "Mythic", "Sacred", "Exotic", "Corrupted", "Lost", "Titanium" };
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
	if (status == TitanEvent_Rejected && StrEqual(code, "LOOT_CAP"))
	{
		PrintHintText(client, "You reached the loot limit for this hour.");
		return;
	}
	// Duplicates were already shown when first applied.
	if (status != TitanEvent_Applied || result == null)
	{
		return;
	}
	char kind[16];
	result.GetString("kind", kind, sizeof(kind));
	JSONObject granted = view_as<JSONObject>(result.Get("granted"));
	if (granted == null)
	{
		return;
	}
	int xp = granted.GetInt("xp");
	char name[128], quality[32], amount[24];
	Loot_FirstItem(granted, name, sizeof(name), quality, sizeof(quality));
	delete granted;
	Titan_FormatNumber(xp, amount, sizeof(amount));
	if (StrEqual(kind, "xpVial") && xp > 0)
	{
		Format(amount, sizeof(amount), "%s XP", amount);
		Util_AnnounceAll(client, "collected an XP drop", SUPPLY_RARITY_MYTHIC, amount);
	}
	else if (StrEqual(kind, "faucet") && xp > 0)
	{
		Format(amount, sizeof(amount), "%s XP", amount);
		Util_AnnounceAll(client, "earned from a supply faucet", SUPPLY_RARITY_MYTHIC, amount);
	}
	else if ((StrEqual(kind, "item") || StrEqual(kind, "fragment")) && name[0] != '\0')
	{
		Loot_AnnounceItem(client, StrEqual(kind, "item") ? "found" : "looted", quality, name);
	}
}
