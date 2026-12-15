// titan-legends: `GET /legends` every minute (and on map start), on every
// server: the robot servers spawn from it, every server reports play on the
// front legend while it is not empty. The list is the legends awake now, empty
// while the event is off; a legend whose pool is empty or that left the list
// is despawned here and no longer spawned.

void Poll_Start()
{
	delete g_hPollTimer;
	g_hPollTimer = CreateTimer(LEGENDS_POLL_SECONDS, Timer_Poll, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_Poll(Handle timer)
{
	Poll_Now();
	return Plugin_Continue;
}

void Poll_Now()
{
	if (!g_bApi)
	{
		return;
	}
	TitanAPI_Get("/legends", null, Poll_OnLegends);
}

public void Poll_OnLegends(int httpStatus, JSON body, const char[] error, any data)
{
	if (httpStatus == 404)
	{
		// No route (event off on this API): nothing to fight.
		g_iLegendCount = 0;
		g_fPolledAt = GetEngineTime();
		Poll_CheckBoss();
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		// Keep the last list; spawning stops once it is stale (LEGENDS_STALE_SECONDS).
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	if (!root.HasKey("legends") || root.IsNull("legends"))
	{
		return;
	}
	JSONArray list = view_as<JSONArray>(root.Get("legends"));
	if (list == null)
	{
		return;
	}
	int count = 0;
	for (int i = 0; i < list.Length && count < LEGENDS_MAX; i++)
	{
		JSONObject row = view_as<JSONObject>(list.Get(i));
		if (row == null)
		{
			continue;
		}
		if (Poll_ReadLegend(row, g_Legends[count]))
		{
			count++;
		}
		delete row;
	}
	delete list;
	g_iLegendCount = count;
	g_fPolledAt = GetEngineTime();
	Poll_CheckBoss();
}

static int Poll_Int(JSONObject row, const char[] key)
{
	if (!row.HasKey(key) || row.IsNull(key))
	{
		return 0;
	}
	return row.GetInt(key);
}

static void Poll_String(JSONObject row, const char[] key, char[] out, int maxlen)
{
	out[0] = '\0';
	if (row.HasKey(key) && !row.IsNull(key))
	{
		row.GetString(key, out, maxlen);
	}
}

/** Item defindexes of `weapons` / `cosmetics` (an item without one is skipped). */
static int Poll_ReadItems(JSONObject row, const char[] key, int[] items, int maxItems)
{
	if (!row.HasKey(key) || row.IsNull(key))
	{
		return 0;
	}
	JSONArray list = view_as<JSONArray>(row.Get(key));
	if (list == null)
	{
		return 0;
	}
	int count = 0;
	for (int i = 0; i < list.Length && count < maxItems; i++)
	{
		JSONObject item = view_as<JSONObject>(list.Get(i));
		if (item == null)
		{
			continue;
		}
		int defindex = Poll_Int(item, "defindex");
		if (defindex > 0)
		{
			items[count++] = defindex;
		}
		delete item;
	}
	delete list;
	return count;
}

/** One legend of the answer; false when it is not usable (bad id). */
static bool Poll_ReadLegend(JSONObject row, Legend legend)
{
	Poll_String(row, "id", legend.id, sizeof(legend.id));
	if (!Legends_IsObjectId(legend.id))
	{
		return false;
	}
	Poll_String(row, "name", legend.name, sizeof(legend.name));
	TitanAPI_SanitizeRemoteText(legend.name, sizeof(legend.name));
	Poll_String(row, "numeral", legend.numeral, sizeof(legend.numeral));
	TitanAPI_SanitizeRemoteText(legend.numeral, sizeof(legend.numeral));
	Poll_String(row, "power", legend.power, sizeof(legend.power));

	char key[16];
	Poll_String(row, "className", key, sizeof(key));
	legend.classType = Legends_ClassFromKey(key);
	Poll_String(row, "team", key, sizeof(key));
	legend.blu = StrEqual(key, "blu", false);

	legend.slot = Poll_Int(row, "slot");
	legend.robotHealth = Poll_Int(row, "robotHealth");
	legend.health = Poll_Int(row, "health");
	legend.maxHealth = Poll_Int(row, "maxHealth");
	legend.weaponCount = Poll_ReadItems(row, "weapons", legend.weapons, LEGENDS_ITEMS_MAX);
	legend.cosmeticCount = Poll_ReadItems(row, "cosmetics", legend.cosmetics, LEGENDS_ITEMS_MAX);
	return true;
}

/** Index of a legend in the last poll, -1 when it is not awake. */
int Poll_Find(const char[] id)
{
	for (int i = 0; i < g_iLegendCount; i++)
	{
		if (StrEqual(g_Legends[i].id, id))
		{
			return i;
		}
	}
	return -1;
}

/** A legend that can fight here: a known class, a robot and pool health left. */
static bool Poll_CanFight(const Legend legend)
{
	return legend.classType != 0 && legend.health > 0 && legend.robotHealth > 0;
}

/** A legend is awake (last good poll, not stale): play on this server hits the front one. */
bool Poll_IsLive()
{
	return g_iLegendCount > 0 && g_fPolledAt > 0.0 && GetEngineTime() - g_fPolledAt <= LEGENDS_STALE_SECONDS;
}

/** The legend to spawn now (rotating by slot); false when none or the list is stale. */
bool Poll_Pick(Legend out)
{
	if (g_iLegendCount == 0 || g_fPolledAt <= 0.0 || GetEngineTime() - g_fPolledAt > LEGENDS_STALE_SECONDS)
	{
		return false;
	}
	int slots[LEGENDS_MAX];
	bool canFight[LEGENDS_MAX];
	for (int i = 0; i < g_iLegendCount; i++)
	{
		slots[i] = g_Legends[i].slot;
		canFight[i] = Poll_CanFight(g_Legends[i]);
	}
	int index = Legends_PickIndex(slots, canFight, g_iLegendCount, g_iLastSlot);
	if (index == -1)
	{
		return false;
	}
	out = g_Legends[index];
	return true;
}

/** After a poll: the legend robot on this server leaves when its legend is beaten or asleep. */
static void Poll_CheckBoss()
{
	if (g_iBoss == 0)
	{
		return;
	}
	int index = Poll_Find(g_Boss.id);
	if (index == -1)
	{
		Fight_Despawn("has left the fight");
		return;
	}
	if (g_Legends[index].health <= 0)
	{
		Fight_Despawn("has been defeated across the servers");
		return;
	}
	g_Boss.health = g_Legends[index].health;
	g_Boss.maxHealth = g_Legends[index].maxHealth;
}
