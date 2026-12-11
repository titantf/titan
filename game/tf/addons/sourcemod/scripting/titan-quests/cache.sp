// Snapshot → quest slots (legacy Client_GetQuests / T_GetQuests). Runs on
// player load and on `quests` section updates (rev bumps and the hot
// `quests.items.<i>.progress` patches), never on hot paths. Filters are
// compiled only when the quest in a slot changes.

void Cache_Reset(int client)
{
	g_bLoaded[client] = false;
	g_iQuestCount[client] = 0;
	g_iNextDropAt[client] = 0;
	g_iReplaceAvailableAt[client] = 0;
	g_iCompleted[client] = 0;
	g_iMilestone[client] = 0;
	g_bNotify[client] = true;
	g_bSyncNotify[client] = true;
	g_sReportQuest[client][0] = '\0';
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		Cache_ClearSlot(client, slot);
	}
}

static void Cache_ClearSlot(int client, int slot)
{
	int index = Quest_Index(client, slot);
	g_Quest[index].used = false;
	g_Quest[index].id[0] = '\0';
	g_Quest[index].questId[0] = '\0';
	g_Quest[index].description[0] = '\0';
	g_Quest[index].code[0] = '\0';
	g_Quest[index].goal = 0;
	g_Quest[index].progress = 0;
	g_Quest[index].pinned = false;
	g_Quest[index].hard = false;
	g_Quest[index].rewardXp = 0;
	g_Quest[index].rewardGems = 0;
	g_Quest[index].rewardBattlepassXp = 0;
	g_Quest[index].filterReady = false;
	g_Quest[index].completedLocal = false;
	LawState_Reset(g_QuestState[index]);
}

static int Cache_GetInt(int client, const char[] format, int slot, const char[] field, int fallback = 0)
{
	char path[96];
	Format(path, sizeof(path), format, slot, field);
	int value;
	return TitanAPI_GetInt(client, path, value) ? value : fallback;
}

static bool Cache_GetBool(int client, int slot, const char[] field)
{
	char path[96];
	Format(path, sizeof(path), "quests.items.%d.%s", slot, field);
	bool value;
	return TitanAPI_GetBool(client, path, value) && value;
}

static void Cache_GetString(int client, int slot, const char[] field, char[] out, int maxlen)
{
	char path[96];
	Format(path, sizeof(path), "quests.items.%d.%s", slot, field);
	if (!TitanAPI_GetString(client, path, out, maxlen))
	{
		out[0] = '\0';
	}
}

/** Compile the slot's LawFilter (null filter = any event of the module). */
static void Cache_CompileFilter(int client, int slot)
{
	int index = Quest_Index(client, slot);
	char path[64];
	Format(path, sizeof(path), "quests.items.%d.filter", slot);
	JSONObject filter = view_as<JSONObject>(TitanAPI_GetJSON(client, path));
	if (filter == null)
	{
		// No JSON: either the quest has no filter, or the player came from the
		// SQLite cache (flat values only). A filter always carries `v`.
		Format(path, sizeof(path), "quests.items.%d.filter.v", slot);
		int version;
		bool hasFilter = TitanAPI_GetInt(client, path, version);
		Law_CompileFilter(null, g_QuestFilter[index]);
		Law_CompileExtra(null, g_QuestExtra[index]);
		g_Quest[index].filterReady = !hasFilter;
		return;
	}
	Law_CompileFilter(filter, g_QuestFilter[index]);
	Law_CompileExtra(filter, g_QuestExtra[index]);
	g_Quest[index].filterReady = true;
	delete filter;
}

void Cache_Load(int client)
{
	if (!QL_IsHuman(client) || !TitanAPI_IsPlayerLoaded(client))
	{
		return;
	}
	int count = TitanAPI_GetArrayLength(client, "quests.items");
	if (count < 0)
	{
		count = 0;
	}
	if (count > QUESTS_MAX)
	{
		count = QUESTS_MAX;
	}
	char id[QUEST_ID_LEN];
	char key[48];
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		int index = Quest_Index(client, slot);
		if (slot >= count)
		{
			Cache_ClearSlot(client, slot);
			continue;
		}
		Cache_GetString(client, slot, "id", id, sizeof(id));
		if (id[0] == '\0')
		{
			Cache_ClearSlot(client, slot);
			continue;
		}
		bool changed = !g_Quest[index].used || !StrEqual(g_Quest[index].id, id) || !g_Quest[index].filterReady;
		if (changed)
		{
			Cache_ClearSlot(client, slot);
			g_Quest[index].used = true;
			strcopy(g_Quest[index].id, QUEST_ID_LEN, id);
			Cache_GetString(client, slot, "questId", g_Quest[index].questId, QUEST_ID_LEN);
			Cache_GetString(client, slot, "description", g_Quest[index].description, QUEST_DESC_LEN);
			TitanAPI_SanitizeRemoteText(g_Quest[index].description, QUEST_DESC_LEN);
			Cache_GetString(client, slot, "code", g_Quest[index].code, 64);
			Cache_CompileFilter(client, slot);
		}
		g_Quest[index].goal = Cache_GetInt(client, "quests.items.%d.%s", slot, "goal", 1);
		if (g_Quest[index].goal < 1)
		{
			g_Quest[index].goal = 1;
		}
		Format(key, sizeof(key), "%s:%s", TITAN_COUNTER_QUEST, id);
		int progress = Cache_GetInt(client, "quests.items.%d.%s", slot, "progress") + TitanAPI_GetPendingCounter(client, key);
		g_Quest[index].progress = progress > g_Quest[index].goal ? g_Quest[index].goal : progress;
		g_Quest[index].completedLocal = g_Quest[index].progress >= g_Quest[index].goal;
		g_Quest[index].pinned = Cache_GetBool(client, slot, "pinned");
		g_Quest[index].hard = Cache_GetBool(client, slot, "hard");
		g_Quest[index].rewardXp = Cache_GetInt(client, "quests.items.%d.reward.%s", slot, "xp");
		g_Quest[index].rewardGems = Cache_GetInt(client, "quests.items.%d.reward.%s", slot, "gems");
		g_Quest[index].rewardBattlepassXp = Cache_GetInt(client, "quests.items.%d.reward.%s", slot, "battlepassXp");
	}
	g_iQuestCount[client] = count;

	int value;
	g_iNextDropAt[client] = TitanAPI_GetInt(client, "quests.nextDropAt", value) ? value : 0;
	g_iReplaceAvailableAt[client] = TitanAPI_GetInt(client, "quests.replaceAvailableAt", value) ? value : 0;
	g_iMilestone[client] = TitanAPI_GetInt(client, "quests.milestone", value) ? value : 0;
	if (TitanAPI_GetInt(client, "quests.completed", value))
	{
		g_iCompleted[client] = value;
	}
	Cache_LoadStats(client);
	Cache_LoadSettings(client);
	g_bLoaded[client] = true;
}

void Cache_LoadStats(int client)
{
	int value;
	if (TitanAPI_GetInt(client, "stats.questsCompleted", value) && value > g_iCompleted[client])
	{
		g_iCompleted[client] = value;
	}
}

void Cache_LoadSettings(int client)
{
	g_bNotify[client] = QL_SettingEnabled(client, "questNotifications");
	g_bSyncNotify[client] = QL_SettingEnabled(client, "syncNotifications");
}
