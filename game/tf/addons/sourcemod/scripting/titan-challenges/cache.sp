// titan-challenges: snapshot `challenges` section → per-player objectives
// (legacy Client_GetChallenges / T_GetChallenges in titan/challenge/function.sp;
// the 120 s Timer_UpdateChallenges / Client_SyncChallenges push is replaced by
// debounced hot counters), and the challenge catalog for menu names.

void Cache_Clear(int client)
{
	delete g_hSlots[client];
	delete g_hFilters[client];
}

static void Cache_Path(int index, const char[] field, char[] out, int maxlen)
{
	Format(out, maxlen, "challenges.items.%d.%s", index, field);
}

static int Cache_GetInt(int client, int index, const char[] field)
{
	char path[64];
	Cache_Path(index, field, path, sizeof(path));
	int value = 0;
	TitanAPI_GetInt(client, path, value);
	return value;
}

static void Cache_GetString(int client, int index, const char[] field, char[] out, int maxlen)
{
	char path[64];
	Cache_Path(index, field, path, sizeof(path));
	out[0] = '\0';
	if (TitanAPI_GetString(client, path, out, maxlen))
	{
		TitanAPI_SanitizeRemoteText(out, maxlen);
	}
}

static bool Cache_GetBool(int client, int index, const char[] field)
{
	char path[64];
	Cache_Path(index, field, path, sizeof(path));
	bool value = false;
	TitanAPI_GetBool(client, path, value);
	return value;
}

/**
 * On the player's tracked list (#748), so ★ is what the side panel shows
 * on a map where it can progress (#1419);
 * the `pinned` field before the `tracking` section is there.
 */
static bool Cache_Tracked(int client, int index, const char[] id)
{
	if (TitanTracking_Count(client) >= 0)
	{
		return TitanTracking_Is(client, "challenge", id);
	}
	return Cache_GetBool(client, index, "pinned");
}

/** The tracked list changed (the site or another menu): the stars follow it. */
void Cache_OnTrackingUpdated(int client)
{
	for (int i = 0; g_bApi && i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		slot.pinned = Cache_Tracked(client, slot.index, slot.id);
		g_hSlots[client].SetArray(i, slot, sizeof(slot));
	}
}

/** Rebuild every objective of `client` from the snapshot (filters compiled once). */
void Cache_Load(int client)
{
	Cache_Clear(client);
	if (!g_bApi || !Challenges_IsHuman(client))
	{
		return;
	}
	g_hSlots[client] = new ArrayList(sizeof(ChallengeSlot));
	g_hFilters[client] = new ArrayList(sizeof(LawCompiledFilter));
	int count = TitanAPI_GetArrayLength(client, "challenges.items");
	for (int i = 0; i < count && i < CHALLENGES_MAX; i++)
	{
		ChallengeSlot slot;
		Cache_GetString(client, i, "id", slot.id, sizeof(slot.id));
		if (slot.id[0] == '\0')
		{
			continue;
		}
		Format(slot.key, sizeof(slot.key), "%s:%s", TITAN_COUNTER_CHALLENGE, slot.id);
		Cache_GetString(client, i, "module", slot.module, sizeof(slot.module));
		Cache_GetString(client, i, "name", slot.name, sizeof(slot.name));
		Cache_GetString(client, i, "setId", slot.setId, sizeof(slot.setId));
		Cache_GetString(client, i, "setName", slot.setName, sizeof(slot.setName));
		Cache_GetString(client, i, "categoryId", slot.categoryId, sizeof(slot.categoryId));
		slot.index = i;
		slot.goal = Cache_GetInt(client, i, "goal");
		slot.progress = Cache_GetInt(client, i, "progress");
		slot.expiresAt = Cache_GetInt(client, i, "expiresAt");
		slot.pinned = Cache_Tracked(client, i, slot.id);
		slot.completing = Titan_GoalWaiting(client, slot.id);
		slot.filter = -1;
		slot.local = false;

		char path[64];
		Cache_Path(i, "filter", path, sizeof(path));
		JSONObject filter = view_as<JSONObject>(TitanAPI_GetJSON(client, path));
		// Loaded from cache (no live JSON): shown, but not progressed until the snapshot arrives.
		slot.ruled = filter != null;
		if (filter != null)
		{
			Objective_ReadState(filter, slot.st);
			if (!Law_CompileFilter(filter, g_Scratch))
			{
				Law_ReportUnread("challenge", slot.id, slot.name);
			}
			slot.classMask = g_Scratch.self.classMask;
			slot.local = Objective_IsLocal(g_Scratch, g_sGamemode) && Law_CodeFitsMap(slot.module);
			if (slot.local)
			{
				slot.filter = g_hFilters[client].PushArray(g_Scratch, sizeof(g_Scratch));
			}
			delete filter;
		}
		g_hSlots[client].PushArray(slot, sizeof(slot));
	}
}

/**
 * The live section now has the rule of a slot built without one: a load from
 * the SQLite cache has no live JSON, and progress patches alone would leave
 * the objective not counting (#1501, like #1097).
 */
static bool Cache_RuleArrived(int client, const ChallengeSlot slot)
{
	if (slot.ruled)
	{
		return false;
	}
	char path[64];
	Cache_Path(slot.index, "filter", path, sizeof(path));
	JSON filter = TitanAPI_GetJSON(client, path);
	if (filter == null)
	{
		return false;
	}
	delete filter;
	return true;
}

/** Same objectives in the same order: patch progress/pinned only (hot patches). */
void Cache_OnSectionUpdated(int client)
{
	if (g_hSlots[client] == null)
	{
		Cache_Load(client);
		return;
	}
	int count = TitanAPI_GetArrayLength(client, "challenges.items");
	if (count != g_hSlots[client].Length)
	{
		Cache_Load(client);
		return;
	}
	char id[32];
	for (int i = 0; i < count; i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		Cache_GetString(client, slot.index, "id", id, sizeof(id));
		if (!StrEqual(id, slot.id) || Cache_RuleArrived(client, slot))
		{
			Cache_Load(client);
			return;
		}
		slot.progress = Cache_GetInt(client, slot.index, "progress");
		slot.pinned = Cache_Tracked(client, slot.index, slot.id);
		if (slot.progress < slot.goal && !Titan_GoalWaiting(client, slot.id))
		{
			slot.completing = false;
		}
		g_hSlots[client].SetArray(i, slot, sizeof(slot));
	}
}

/** Position of challenge `id` in the client's slots (-1 when absent). */
int Cache_Find(int client, const char[] id, ChallengeSlot slot)
{
	if (g_hSlots[client] == null)
	{
		return -1;
	}
	for (int i = 0; i < g_hSlots[client].Length; i++)
	{
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		if (StrEqual(slot.id, id))
		{
			return i;
		}
	}
	return -1;
}

int Cache_Count(int client)
{
	return g_hSlots[client] == null ? 0 : g_hSlots[client].Length;
}

/* --------------------------------- catalog --------------------------------- */

void Cache_LoadCatalog()
{
	if (g_bApi)
	{
		// Start time rides in `data` for the background perf log.
		TitanAPI_Get("/challenges/catalog", null, Cache_OnCatalog, GetEngineTime(), 300);
	}
}

static void Cache_ReadNames(JSONObject body, const char[] key)
{
	if (!body.HasKey(key))
	{
		return;
	}
	JSONArray list = view_as<JSONArray>(body.Get(key));
	char id[32], name[128], description[256];
	for (int i = 0; list != null && i < list.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(list.Get(i));
		if (row == null)
		{
			continue;
		}
		row.GetString("id", id, sizeof(id));
		row.GetString("name", name, sizeof(name));
		row.GetString("description", description, sizeof(description));
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanAPI_SanitizeRemoteText(description, sizeof(description));
		g_hCatalogName.SetString(id, name);
		g_hCatalogDesc.SetString(id, description);
		delete row;
	}
	delete list;
}

public void Cache_OnCatalog(int httpStatus, JSON body, const char[] error, any data)
{
	TitanPerf_Log("challenge", "bg", view_as<float>(data));
	if (httpStatus != 200 || body == null)
	{
		return;
	}
	g_hCatalogName.Clear();
	g_hCatalogDesc.Clear();
	Cache_ReadNames(view_as<JSONObject>(body), "categories");
	Cache_ReadNames(view_as<JSONObject>(body), "sets");
}

/** Catalog name of a category/set (fallback when the catalog is not loaded yet). */
void Cache_CatalogName(const char[] id, const char[] fallback, char[] out, int maxlen)
{
	if (!g_hCatalogName.GetString(id, out, maxlen))
	{
		strcopy(out, maxlen, fallback);
	}
}

void Cache_CatalogDescription(const char[] id, char[] out, int maxlen)
{
	if (!g_hCatalogDesc.GetString(id, out, maxlen))
	{
		out[0] = '\0';
	}
}
