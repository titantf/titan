// titan-challenges: snapshot `challenges` section → per-player objectives
// (legacy Client_GetChallenges / T_GetChallenges in titan/challenge/function.sp;
// the 120 s Timer_UpdateChallenges / Client_SyncChallenges push is replaced by
// debounced hot counters), and the challenge catalog for menu names.

void Cache_Clear(int client)
{
	delete g_hSlots[client];
	delete g_hFilters[client];
	delete g_hCodes[client];
	delete g_hObjectives[client];
	g_bFirstSteps[client] = false;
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

/** The challenges on the tracked list of the player Cache_ReadTracked read last. */
static StringMap s_hTracked;

/**
 * Read the player's tracked list once for all their slots: each read of it is
 * up to 10 natives. False before the `tracking` section is there.
 */
static bool Cache_ReadTracked(int client)
{
	if (s_hTracked == null)
	{
		s_hTracked = new StringMap();
	}
	s_hTracked.Clear();
	int count = TitanTracking_Count(client);
	char kind[16], id[40];
	for (int i = 0; i < count; i++)
	{
		if (TitanTracking_At(client, i, kind, sizeof(kind), id, sizeof(id)) && StrEqual(kind, "challenge"))
		{
			s_hTracked.SetValue(id, true);
		}
	}
	return count >= 0;
}

/**
 * On the player's tracked list (#748), so ★ is what the side panel shows
 * on a map where it can progress (#1419); the `pinned` field when there is no
 * list yet. `listed`: what Cache_ReadTracked said just before.
 */
static bool Cache_Tracked(int client, int index, const char[] id, bool listed)
{
	if (listed)
	{
		bool tracked;
		return s_hTracked.GetValue(id, tracked);
	}
	return Cache_GetBool(client, index, "pinned");
}

/** The tracked list changed (the site or another menu): the stars follow it. */
void Cache_OnTrackingUpdated(int client)
{
	if (!g_bApi || Cache_Count(client) == 0)
	{
		return;
	}
	bool listed = Cache_ReadTracked(client);
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		slot.pinned = Cache_Tracked(client, slot.index, slot.id, listed);
		g_hSlots[client].SetArray(i, slot, sizeof(slot));
	}
}

/** The First steps fields (#2089): which step it is, and from when it counts. */
static void Cache_ReadStep(int client, ChallengeSlot slot)
{
	slot.firstStep = Cache_GetInt(client, slot.index, "firstStep");
	slot.firstSteps = Cache_GetInt(client, slot.index, "firstSteps");
	slot.opensAt = Cache_GetInt(client, slot.index, "opensAt");
	if (slot.firstStep > 0)
	{
		g_bFirstSteps[client] = true;
	}
}

/** What the First step `slot` asks for and pays, in the server's words. */
void Cache_StepText(int client, const ChallengeSlot slot, char[] task, int taskLen, char[] pays, int paysLen)
{
	Cache_GetString(client, slot.index, "task", task, taskLen);
	Cache_GetString(client, slot.index, "reward", pays, paysLen);
}

/**
 * What a reload keeps, by counter key: a streak, or a time that runs, goes on
 * when another challenge is done or a new one comes.
 */
static StringMap s_hKept;

static void Cache_Keep(int client)
{
	if (s_hKept == null)
	{
		s_hKept = new StringMap();
	}
	s_hKept.Clear();
	TitanObjectiveState st;
	ChallengeSlot slot;
	for (int i = 0; i < Cache_Count(client); i++)
	{
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		Objective_ResumeState(st, slot.st);
		s_hKept.SetArray(slot.key, st, sizeof(st));
	}
	ChallengeObjective o;
	for (int i = 0; g_hObjectives[client] != null && i < g_hObjectives[client].Length; i++)
	{
		g_hObjectives[client].GetArray(i, o, sizeof(o));
		Objective_ResumeState(st, o.st);
		s_hKept.SetArray(o.key, st, sizeof(st));
	}
}

/** The streak and timers of `key` from before the reload; its rule is the new one. */
void Cache_Resume(const char[] key, TitanObjectiveState st)
{
	TitanObjectiveState before;
	if (s_hKept.GetArray(key, before, sizeof(before)))
	{
		Objective_ResumeState(st, before);
	}
}

/** Rebuild every objective of `client` from the snapshot (filters compiled once). */
void Cache_Load(int client)
{
	Cache_Keep(client);
	Cache_Clear(client);
	if (!g_bApi || !Challenges_IsHuman(client))
	{
		return;
	}
	g_hSlots[client] = new ArrayList(sizeof(ChallengeSlot));
	g_hFilters[client] = new ArrayList(sizeof(LawCompiledFilter));
	g_hCodes[client] = new StringMap();
	bool listed = Cache_ReadTracked(client);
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
		slot.mission = Cache_GetBool(client, i, "mission");
		slot.index = i;
		slot.goal = Cache_GetInt(client, i, "goal");
		slot.progress = Cache_GetInt(client, i, "progress");
		slot.expiresAt = Cache_GetInt(client, i, "expiresAt");
		slot.pinned = Cache_Tracked(client, i, slot.id, listed);
		Cache_ReadStep(client, slot);
		slot.completing = Titan_GoalWaiting(client, slot.id);
		slot.filter = -1;
		slot.local = false;

		char path[64];
		Cache_Path(i, "objectives", path, sizeof(path));
		slot.objectives = TitanAPI_GetArrayLength(client, path);
		if (slot.objectives > 0)
		{
			char completion[8];
			Cache_GetString(client, i, "completion", completion, sizeof(completion));
			slot.anyOne = StrEqual(completion, "any");
			Objectives_Load(client, slot);
			g_hSlots[client].PushArray(slot, sizeof(slot));
			continue;
		}
		slot.objectives = 0;
		Cache_Path(i, "filter", path, sizeof(path));
		JSONObject filter = view_as<JSONObject>(TitanAPI_GetJSON(client, path));
		// Loaded from cache (no live JSON): shown, but not progressed until the snapshot arrives.
		slot.ruled = filter != null;
		if (filter != null)
		{
			Objective_ReadState(filter, slot.st);
			Cache_Resume(slot.key, slot.st);
			if (!Law_CompileFilter(filter, g_Scratch))
			{
				Law_ReportUnread("challenge", slot.id, slot.name);
			}
			slot.classMask = g_Scratch.self.classMask;
			slot.local = Objective_IsLocal(g_Scratch, g_sGamemode) && Law_CodeFitsMap(slot.module);
			if (slot.local)
			{
				slot.filter = g_hFilters[client].PushArray(g_Scratch, sizeof(g_Scratch));
				Codes_Add(g_hCodes[client], slot.module, g_hSlots[client].Length);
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
	Cache_Path(slot.index, slot.objectives > 0 ? "objectives.0.filter" : "filter", path, sizeof(path));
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
	if (count > CHALLENGES_MAX)
	{
		count = CHALLENGES_MAX;
	}
	if (count != g_hSlots[client].Length)
	{
		Cache_Load(client);
		return;
	}
	bool listed = Cache_ReadTracked(client);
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
		if (slot.objectives > 0)
		{
			Objectives_Patch(client, slot);
		}
		slot.pinned = Cache_Tracked(client, slot.index, slot.id, listed);
		if (slot.firstStep > 0)
		{
			Cache_ReadStep(client, slot);
		}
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

/** The next campaign that has not begun (#1684): its name, and when it does (0: none). */
static char s_sSoonName[64];
static int s_iSoonAt;

/** "New Year 2027 starts in 2d 4h", false when no campaign is about to begin. */
bool Cache_SoonLine(char[] out, int maxlen)
{
	int left = s_iSoonAt - TitanAPI_Now();
	if (s_iSoonAt == 0 || left <= 0)
	{
		return false;
	}
	char time[32];
	Titan_DurationToString(left < 3600 ? left : left - left % 3600, time, sizeof(time));
	Format(out, maxlen, "%s starts in %s", s_sSoonName, time);
	return true;
}

static void Cache_ReadSoon(JSONObject row, const char[] name)
{
	int at = row.HasKey("unlockAt") ? row.GetInt("unlockAt") : 0;
	if (at > 0 && (s_iSoonAt == 0 || at < s_iSoonAt))
	{
		s_iSoonAt = at;
		strcopy(s_sSoonName, sizeof(s_sSoonName), name);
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
		Cache_ReadSoon(row, name);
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
	s_iSoonAt = 0;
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
