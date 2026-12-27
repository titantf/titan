// Snapshot → quest slots (legacy Client_GetQuests / T_GetQuests). Runs on
// player load and on `quests` section updates (rev bumps and the hot
// `quests.items.<i>.progress` patches), never on hot paths. Filters are
// compiled only when the quest in a slot changes.

void Cache_Reset(int client)
{
	g_bLoaded[client] = false;
	g_iQuestCount[client] = 0;
	g_iQuestLimit[client] = QUESTS_LIMIT_DEFAULT;
	g_iNextDropAt[client] = 0;
	g_iReplaceAvailableAt[client] = 0;
	g_iCompleted[client] = 0;
	g_iMilestone[client] = 0;
	g_bNotify[client] = true;
	g_sReportQuest[client][0] = '\0';
	g_fReplaceAt[client] = 0.0;
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		Cache_ClearSlot(client, slot);
	}
}

void Cache_ClearSlot(int client, int slot)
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
	g_Quest[index].rarity[0] = '\0';
	g_Quest[index].rewardXp = 0;
	g_Quest[index].rewardGems = 0;
	g_Quest[index].rewardBattlepassXp = 0;
	g_Quest[index].filterReady = false;
	g_Quest[index].completedLocal = false;
	g_Quest[index].expiresAt = 0;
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

/** Compile the slot's LawFilter. Without one that can be read in full the quest doesn't count. */
static void Cache_CompileFilter(int client, int slot)
{
	int index = Quest_Index(client, slot);
	char path[64];
	Format(path, sizeof(path), "quests.items.%d.filter", slot);
	JSONObject filter = view_as<JSONObject>(TitanAPI_GetJSON(client, path));
	if (filter == null)
	{
		// The player came from the SQLite cache (flat values only), or no rule was
		// sent: it waits for the snapshot that has it.
		Law_CompileFilter(null, g_QuestFilter[index]);
		Law_CompileExtra(null, g_QuestExtra[index]);
		g_Quest[index].filterReady = false;
		return;
	}
	if (!Law_CompileFilter(filter, g_QuestFilter[index]))
	{
		Law_ReportUnread("quest", g_Quest[index].questId, g_Quest[index].description);
	}
	Law_CompileExtra(filter, g_QuestExtra[index]);
	g_Quest[index].filterReady = true;
	delete filter;
}

/**
 * On the player's tracked list (#748), so ★ is exactly what the side panel
 * shows (#1269); the `pinned` field before the `tracking` section is there.
 */
static bool Cache_Tracked(int client, int slot, const char[] id)
{
	if (TitanTracking_Count(client) >= 0)
	{
		return TitanTracking_Is(client, "quest", id);
	}
	return Cache_GetBool(client, slot, "pinned");
}

/** The tracked list changed (the site or another menu): the stars follow it. */
void Cache_OnTrackingUpdated(int client)
{
	for (int slot = 0; g_bLoaded[client] && slot < QUESTS_MAX; slot++)
	{
		int index = Quest_Index(client, slot);
		if (g_Quest[index].used)
		{
			g_Quest[index].pinned = Cache_Tracked(client, slot, g_Quest[index].id);
		}
	}
}

/** The streaks and timers from before a reload, by the slot they were in (keep-pure.sp). */
static LawState s_KeptState[QUESTS_MAX];

static void Cache_Keep(int client)
{
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		int index = Quest_Index(client, slot);
		Keep_Set(slot, g_Quest[index].id);
		s_KeptState[slot] = g_QuestState[index];
	}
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
	int held = 0;
	Cache_Keep(client);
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
			int before = Keep_Find(id);
			if (before != -1)
			{
				g_QuestState[index] = s_KeptState[before];
			}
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
		g_Quest[index].pinned = Cache_Tracked(client, slot, id);
		g_Quest[index].hard = Cache_GetBool(client, slot, "hard");
		Cache_GetString(client, slot, "rarity", g_Quest[index].rarity, QUEST_RARITY_LEN);
		TitanAPI_SanitizeRemoteText(g_Quest[index].rarity, QUEST_RARITY_LEN);
		g_Quest[index].rewardXp = Cache_GetInt(client, "quests.items.%d.reward.%s", slot, "xp");
		g_Quest[index].rewardGems = Cache_GetInt(client, "quests.items.%d.reward.%s", slot, "gems");
		g_Quest[index].rewardBattlepassXp = Cache_GetInt(client, "quests.items.%d.reward.%s", slot, "battlepassXp");
		g_Quest[index].expiresAt = Cache_GetInt(client, "quests.items.%d.%s", slot, "expiresAt");
		if (changed && Quest_Expired(index))
		{
			// Over before it got here, or cleared by Timer_ExpireTick already: the
			// server takes it off the list at its next drop check. The other slots
			// keep their place, it is their path in the snapshot.
			Cache_ClearSlot(client, slot);
			continue;
		}
		held++;
	}
	g_iQuestCount[client] = held;

	int value;
	g_iQuestLimit[client] = TitanAPI_GetInt(client, "quests.max", value) && value > 0 ? value : QUESTS_LIMIT_DEFAULT;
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
}
