// titan-farm: the player's choices as game events (`farm.water`,
// `farm.harvest`, `farm.plant`). One request at a time per player. On send the
// kept menu is redrawn at once with "Watering…" and its actions disabled; the
// answer prints what happened and redraws the menu from the new farm.

static bool Actions_Emit(int client, const char[] type, JSONObject payload, TitanEmitFlags flags, const char[] doing)
{
	float startedAt = GetEngineTime();
	if (g_Pending[client])
	{
		Titan_PrintToChat(client, "Your last farm action is still on its way.");
		delete payload;
		return false;
	}
	if (!g_bApi || !TitanAPI_IsOnline())
	{
		Farm_Unavailable(client);
		delete payload;
		return false;
	}
	g_Pending[client] = TitanAPI_EmitWithCallback(client, type, payload, flags, Actions_OnResult, GetClientUserId(client));
	delete payload;
	if (!g_Pending[client])
	{
		Farm_Unavailable(client);
		return false;
	}
	// Instant feedback: the same menu, actions disabled, until the server answers.
	g_PendingAt[client] = startedAt;
	strcopy(g_PendingText[client], sizeof(g_PendingText[]), doing);
	if (Farm_HasView(client))
	{
		Menu_Show(client);
	}
	TitanPerf_Log("farm-action", "cache", startedAt);
	return true;
}

void Actions_Water(int client, const char[] mode)
{
	JSONObject payload = new JSONObject();
	payload.SetString("mode", mode);
	Actions_Emit(client, TITAN_EV_FARM_WATER, payload, TITAN_EV_FARM_WATER_FLAGS, "Watering…");
}

void Actions_Harvest(int client)
{
	Actions_Emit(client, TITAN_EV_FARM_HARVEST, new JSONObject(), TITAN_EV_FARM_HARVEST_FLAGS, "Harvesting…");
}

void Actions_Plant(int client, const char[] cropId)
{
	JSONObject payload = new JSONObject();
	payload.SetString("cropId", cropId);
	Actions_Emit(client, TITAN_EV_FARM_PLANT, payload, TITAN_EV_FARM_PLANT_FLAGS, "Planting…");
}

/** Player-facing text of a refusal code (the server's codes, see the contract). */
static void Actions_FailureText(TitanEventStatus status, const char[] code, char[] out, int maxlen)
{
	if (status == TitanEvent_Expired || status == TitanEvent_Offline || status == TitanEvent_Dropped)
	{
		strcopy(out, maxlen, "The farm is unavailable right now. Nothing was spent.");
	}
	else if (StrEqual(code, "NO_DRIPS"))
	{
		strcopy(out, maxlen, "You are out of drips. A new one comes every 4 minutes.");
	}
	else if (StrEqual(code, "NOT_RIPE"))
	{
		strcopy(out, maxlen, "Your crop is not ready to harvest yet.");
	}
	else if (StrEqual(code, "CROP_RIPE"))
	{
		strcopy(out, maxlen, "Your crop is ready. Harvest it first.");
	}
	else if (StrEqual(code, "NO_CROP"))
	{
		strcopy(out, maxlen, "Nothing is planted. Plant a seed first.");
	}
	else if (StrEqual(code, "NO_SEED"))
	{
		strcopy(out, maxlen, "You have no seed of that crop.");
	}
	else if (StrEqual(code, "FIELD_IN_USE"))
	{
		strcopy(out, maxlen, "Something is already growing.");
	}
	else if (StrEqual(code, "FORBIDDEN_TYPE"))
	{
		strcopy(out, maxlen, "The farm is only available on official servers.");
	}
	else
	{
		Format(out, maxlen, "The farm could not do that (%s).", code);
	}
}

static void Actions_Announce(int client, const char[] type, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_FARM_WATER))
	{
		Titan_PrintToChat(client, "You poured %s%d%s drips.", TITAN_COLOR_GOOD, result.GetInt("poured"), TITAN_COLOR_DEFAULT);
	}
	else if (StrEqual(type, TITAN_EV_FARM_PLANT))
	{
		Titan_PrintToChat(client, "Planted! Water it to make it grow.");
	}
	else if (StrEqual(type, TITAN_EV_FARM_HARVEST))
	{
		char name[FARM_NAME_LEN], money[24], item[FARM_NAME_LEN];
		result.GetString("cropName", name, sizeof(name));
		result.GetString("itemName", item, sizeof(item));
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanAPI_SanitizeRemoteText(item, sizeof(item));
		Titan_FormatCredits(result.GetInt("creditsCents"), money, sizeof(money));
		Titan_PrintPlain(client, "You harvested %s%s%s: %s%s%s and %d XP.", TITAN_COLOR_GOOD, name, TITAN_COLOR_DEFAULT,
			TITAN_COLOR_GOLD, money, TITAN_COLOR_DEFAULT, result.GetInt("xp"));
		if (result.GetInt("cappedCents") > 0)
		{
			Titan_PrintPlain(client, "You reached this week's farm credit limit. Credits return on Monday (UTC).");
		}
		if (result.GetBool("seedBack"))
		{
			Titan_PrintPlain(client, "Lucky! You got a %s seed back.", name);
		}
		if (item[0] != '\0')
		{
			Titan_PrintPlain(client, "The harvest also dropped a %s%s%s!", TITAN_COLOR_GOLD, item, TITAN_COLOR_DEFAULT);
		}
	}
}

public void Actions_OnResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userId)
{
	int client = GetClientOfUserId(userId);
	if (status == TitanEvent_Retry || !Farm_IsHuman(client))
	{
		return;
	}
	bool waiting = g_Pending[client];
	bool late = waiting && GetEngineTime() - g_PendingAt[client] > 5.0;
	if (waiting)
	{
		TitanPerf_Log("farm-action", "api", g_PendingAt[client]);
	}
	g_Pending[client] = false;
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		char text[128];
		Actions_FailureText(status, code, text, sizeof(text));
		Titan_PrintToChat(client, "%s", text);
		// The kept farm was wrong or old: show it again and read the real one behind.
		Menu_Load(client, true);
		return;
	}
	if (result == null)
	{
		Menu_Load(client, true);
		return;
	}
	char type[32];
	Actions_TypeOf(result, type, sizeof(type));
	// A duplicate still waited for: its first answer never arrived (#1467).
	if (status == TitanEvent_Applied || waiting)
	{
		Actions_Announce(client, type, result);
	}
	JSONObject state = view_as<JSONObject>(result.Get("state"));
	if (state == null)
	{
		Menu_Load(client, true);
		return;
	}
	// Newer than any read in flight: that read must not overwrite it.
	g_Epoch[client]++;
	Farm_StoreState(client, state);
	delete state;
	if (!late) // a late answer says it in chat, no menu over a fight
	{
		Menu_Show(client);
	}
}

/** Which event a result answers, from its shape (the callback has no type). */
static void Actions_TypeOf(JSONObject result, char[] out, int maxlen)
{
	if (result.HasKey("creditsCents"))
	{
		strcopy(out, maxlen, TITAN_EV_FARM_HARVEST);
	}
	else if (result.HasKey("poured"))
	{
		strcopy(out, maxlen, TITAN_EV_FARM_WATER);
	}
	else
	{
		strcopy(out, maxlen, TITAN_EV_FARM_PLANT);
	}
}
