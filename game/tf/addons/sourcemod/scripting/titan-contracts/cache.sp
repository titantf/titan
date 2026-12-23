// titan-contracts: snapshot `contracts` section → active contract + task objectives
// (legacy Contracts_GetActive / T_Contracts_GetActive* in titan/contract/function.sp;
// the 120 s Timer_UpdateJobs / Client_SyncJobs push is replaced by hot counters,
// and the overdue charge by the server's `game-contracts-overdue` job).

/** Task i of the loaded run was built from its rule (false: none in the live section yet, #1097). */
static bool s_bRuled[MAXPLAYERS + 1][CONTRACT_TASKS_MAX];
/** The run Cache_LogRun last wrote a line for. */
static char s_sLogged[MAXPLAYERS + 1][32];
/** Runs whose player was told in chat that they can't progress on a map: once per run. */
static StringMap s_hTold;

void Cache_Clear(int client)
{
	delete g_hFilters[client];
	g_Contract[client].active = false;
	g_Contract[client].taskCount = 0;
	g_Contract[client].completing = false;
}

static int Cache_Int(int client, const char[] path)
{
	int value = 0;
	TitanAPI_GetInt(client, path, value);
	return value;
}

static void Cache_String(int client, const char[] path, char[] out, int maxlen)
{
	out[0] = '\0';
	if (TitanAPI_GetString(client, path, out, maxlen))
	{
		TitanAPI_SanitizeRemoteText(out, maxlen);
	}
}

static void Cache_Status(int client)
{
	char status[16];
	Cache_String(client, "contracts.active.status", status, sizeof(status));
	if (g_Contract[client].status != CONTRACT_STATUS_TURNING_IN)
	{
		g_Contract[client].status = StrEqual(status, "complete") ? CONTRACT_STATUS_COMPLETE : CONTRACT_STATUS_ACTIVE;
	}
}

/** Rebuild the active contract of `client` (filters compiled once). */
void Cache_Load(int client)
{
	Cache_Clear(client);
	if (!g_bApi || !Contracts_IsHuman(client))
	{
		return;
	}
	ContractState c;
	Cache_String(client, "contracts.active.runId", c.runId, sizeof(c.runId));
	if (c.runId[0] == '\0')
	{
		g_Contract[client] = c;
		return;
	}
	c.active = true;
	Cache_String(client, "contracts.active.contractId", c.contractId, sizeof(c.contractId));
	Cache_String(client, "contracts.active.name", c.name, sizeof(c.name));
	Cache_String(client, "contracts.active.description", c.description, sizeof(c.description));
	Cache_String(client, "contracts.active.author", c.author, sizeof(c.author));
	Cache_String(client, "contracts.active.category", c.category, sizeof(c.category));
	char kind[16];
	Cache_String(client, "contracts.active.kind", kind, sizeof(kind));
	c.scoreMode = StrEqual(kind, "score");
	c.level = Cache_Int(client, "contracts.active.level");
	c.goal = Cache_Int(client, "contracts.active.goal");
	c.score = Cache_Int(client, "contracts.active.score");
	c.acceptedAt = Cache_Int(client, "contracts.active.acceptedAt");
	c.deadline = Cache_Int(client, "contracts.active.deadline");
	c.timeLimit = Cache_Int(client, "contracts.active.timeLimit");
	g_Contract[client] = c;
	Cache_Status(client);
	g_Contract[client].completing = g_Contract[client].status == CONTRACT_STATUS_ACTIVE && Titan_GoalWaiting(client, c.runId);

	g_hFilters[client] = new ArrayList(sizeof(LawCompiledFilter));
	int count = TitanAPI_GetArrayLength(client, "contracts.active.tasks");
	char path[64];
	for (int i = 0; i < count && i < CONTRACT_TASKS_MAX; i++)
	{
		ContractTask task;
		Format(path, sizeof(path), "contracts.active.tasks.%d.id", i);
		Cache_String(client, path, task.id, sizeof(task.id));
		Format(task.key, sizeof(task.key), "%s:%s:%s", TITAN_COUNTER_CONTRACT, c.runId, task.id);
		Format(path, sizeof(path), "contracts.active.tasks.%d.name", i);
		Cache_String(client, path, task.name, sizeof(task.name));
		Format(path, sizeof(path), "contracts.active.tasks.%d.module", i);
		Cache_String(client, path, task.module, sizeof(task.module));
		Format(path, sizeof(path), "contracts.active.tasks.%d.goal", i);
		task.goal = Cache_Int(client, path);
		Format(path, sizeof(path), "contracts.active.tasks.%d.progress", i);
		task.progress = Cache_Int(client, path);
		task.filter = -1;
		task.local = false;
		Format(path, sizeof(path), "contracts.active.tasks.%d.filter", i);
		JSONObject filter = view_as<JSONObject>(TitanAPI_GetJSON(client, path));
		s_bRuled[client][i] = filter != null;
		if (filter != null)
		{
			Objective_ReadState(filter, task.st);
			if (!Law_CompileFilter(filter, g_Scratch))
			{
				Law_ReportUnread("contract task", task.id, task.name);
			}
			task.classMask = g_Scratch.self.classMask;
			task.local = Objective_IsLocal(g_Scratch, g_sGamemode) && Law_CodeFitsMap(task.module);
			if (task.local)
			{
				task.filter = g_hFilters[client].PushArray(g_Scratch, sizeof(g_Scratch));
			}
			delete filter;
		}
		g_Tasks[client][i] = task;
		g_Contract[client].taskCount++;
	}
}

/**
 * Whether the live section now has a rule a loaded task was built without: a
 * load from the SQLite cache has no live JSON, and the same run's later
 * snapshot only patched progress, so its tasks never counted (#1097).
 */
static bool Cache_RulesArrived(int client)
{
	char path[64];
	for (int i = 0; i < g_Contract[client].taskCount; i++)
	{
		if (s_bRuled[client][i])
		{
			continue;
		}
		Format(path, sizeof(path), "contracts.active.tasks.%d.filter", i);
		JSON filter = TitanAPI_GetJSON(client, path);
		if (filter != null)
		{
			delete filter;
			return true;
		}
	}
	return false;
}

/** Tasks of the loaded run that count on this server. */
static int Cache_LocalTasks(int client)
{
	int local = 0;
	for (int i = 0; i < g_Contract[client].taskCount; i++)
	{
		if (g_Tasks[client][i].local)
		{
			local++;
		}
	}
	return local;
}

/**
 * One log line for a run that was not taken in this server's menu: how many
 * tasks were loaded and how many count here (#1097). Only from live data, so
 * "0 tasks" really means that the API sent none (#1501).
 */
static void Cache_LogRun(int client, bool midGame)
{
	if (!g_Contract[client].active || StrEqual(s_sLogged[client], g_Contract[client].runId)
		|| Actions_TakenHere(client, g_Contract[client].runId))
	{
		return;
	}
	JSON live = TitanAPI_GetJSON(client, "contracts.active");
	if (live == null)
	{
		return;
	}
	delete live;
	strcopy(s_sLogged[client], sizeof(s_sLogged[]), g_Contract[client].runId);
	LogMessage("[titan-contracts] %L: contract run %s %s: loaded %d tasks, %d count on this server",
		client, g_Contract[client].runId, midGame ? "taken outside this server's menu (website take)" : "carried over by a join",
		g_Contract[client].taskCount, Cache_LocalTasks(client));
}

/**
 * The run is going, its rules are here, and none of its open tasks can
 * progress on this map (#1501): the menu says so, the side panel leaves it
 * out (#1419).
 */
bool Cache_StuckHere(int client)
{
	if (!g_Contract[client].active || g_Contract[client].status != CONTRACT_STATUS_ACTIVE || g_Contract[client].completing)
	{
		return false;
	}
	bool open = false;
	for (int i = 0; i < g_Contract[client].taskCount; i++)
	{
		if (!s_bRuled[client][i])
		{
			return false; // not known yet
		}
		if (!g_Contract[client].scoreMode && Contracts_TaskCurrent(client, i) >= g_Tasks[client][i].goal)
		{
			continue;
		}
		if (g_Tasks[client][i].local)
		{
			return false;
		}
		open = true;
	}
	return open;
}

/** Tell the player, once per run, that their contract can't progress on this map (#1501). */
void Cache_TellStuck(int client)
{
	if (!g_bApi || !Contracts_IsHuman(client) || GetClientTeam(client) <= view_as<int>(TFTeam_Spectator) || !Cache_StuckHere(client))
	{
		return;
	}
	if (s_hTold == null)
	{
		s_hTold = new StringMap();
	}
	if (s_hTold.SetValue(g_Contract[client].runId, true, false))
	{
		Titan_PrintToChat(client, "Your contract \"%s\" can't progress on this map. It stays open for a map where it can.", g_Contract[client].name);
	}
}

/** The player's data came in (TitanAPI_OnPlayerLoaded): the run they brought along. */
void Cache_OnPlayerLoaded(int client)
{
	Cache_Load(client);
	Cache_LogRun(client, false);
	Cache_TellStuck(client);
}

/** Hot patches (score / task progress) keep the compiled filters; anything else reloads. */
void Cache_OnSectionUpdated(int client)
{
	if (!g_bApi || !Contracts_IsHuman(client))
	{
		return; // still joining: Cache_OnPlayerLoaded loads the run once they are in game
	}
	char runId[32];
	Cache_String(client, "contracts.active.runId", runId, sizeof(runId));
	bool changed = !StrEqual(runId, g_Contract[client].runId);
	if (!g_Contract[client].active || changed || Cache_RulesArrived(client)
		|| TitanAPI_GetArrayLength(client, "contracts.active.tasks") != g_Contract[client].taskCount)
	{
		Cache_Load(client);
		Cache_LogRun(client, changed);
		Cache_TellStuck(client);
		return;
	}
	g_Contract[client].score = Cache_Int(client, "contracts.active.score");
	Cache_Status(client);
	char path[64];
	for (int i = 0; i < g_Contract[client].taskCount; i++)
	{
		Format(path, sizeof(path), "contracts.active.tasks.%d.progress", i);
		g_Tasks[client][i].progress = Cache_Int(client, path);
	}
}
