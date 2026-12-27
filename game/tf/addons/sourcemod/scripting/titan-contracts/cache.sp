// titan-contracts: snapshot `contracts` section → held contracts + task objectives
// (legacy Contracts_GetActive / T_Contracts_GetActive* in titan/contract/function.sp;
// the 120 s Timer_UpdateJobs / Client_SyncJobs push is replaced by hot counters,
// and the overdue charge by the server's `game-contracts-overdue` job).
// Every held contract is in `contracts.list` (#1858). An API or a saved snapshot
// from before that has only the single `contracts.active`, read as a list of one.

/** The section has `contracts.list`; false: only `contracts.active`. */
static bool s_bList[MAXPLAYERS + 1];
/** Task i of a loaded run was built from its rule (false: none in the live section yet, #1097). */
static bool s_bRuled[MAXPLAYERS + 1][CONTRACT_HELD_MAX * CONTRACT_TASKS_MAX];
/** Runs that have their log line (Cache_LogRuns), or were taken in this server's menu. */
static StringMap s_hKnown;
/** Runs whose player was told in chat that they can't progress on a map: once per run. */
static StringMap s_hTold;

/** What a reload keeps of the runs that stay: a streak or a timer goes on when another contract comes or goes. */
static ContractTask s_Kept[CONTRACT_HELD_MAX * CONTRACT_TASKS_MAX];
static int s_iKept;
static char s_sKeptRuns[CONTRACT_HELD_MAX][32];
static int s_iKeptRuns;

void Cache_Clear(int client)
{
	delete g_hFilters[client];
	for (int n = 0; n < CONTRACT_HELD_MAX; n++)
	{
		g_Contract[client][n].active = false;
		g_Contract[client][n].taskCount = 0;
		g_Contract[client][n].completing = false;
	}
	g_iHeld[client] = 0;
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

static bool Cache_Bool(int client, const char[] path)
{
	bool value = false;
	TitanAPI_GetBool(client, path, value);
	return value;
}

/** Path of `field` of held contract `n` in the snapshot. */
void Cache_Path(int client, int n, const char[] field, char[] out, int maxlen)
{
	if (s_bList[client])
	{
		FormatEx(out, maxlen, "contracts.list.%d.%s", n, field);
	}
	else
	{
		FormatEx(out, maxlen, "contracts.active.%s", field);
	}
}

static void Cache_TaskPath(int client, int n, int i, const char[] field, char[] out, int maxlen)
{
	char task[32];
	FormatEx(task, sizeof(task), "tasks.%d.%s", i, field);
	Cache_Path(client, n, task, out, maxlen);
}

static int Cache_FieldInt(int client, int n, const char[] field)
{
	char path[64];
	Cache_Path(client, n, field, path, sizeof(path));
	return Cache_Int(client, path);
}

static void Cache_FieldString(int client, int n, const char[] field, char[] out, int maxlen)
{
	char path[64];
	Cache_Path(client, n, field, path, sizeof(path));
	Cache_String(client, path, out, maxlen);
}

/** Held contracts in the snapshot; says from here on which of the two shapes is read. */
static int Cache_Listed(int client)
{
	int count = TitanAPI_GetArrayLength(client, "contracts.list");
	s_bList[client] = count >= 0;
	if (!s_bList[client])
	{
		char runId[32];
		Cache_String(client, "contracts.active.runId", runId, sizeof(runId));
		return runId[0] == '\0' ? 0 : 1;
	}
	return count > CONTRACT_HELD_MAX ? CONTRACT_HELD_MAX : count;
}

static void Cache_Status(int client, int n)
{
	char status[16];
	Cache_FieldString(client, n, "status", status, sizeof(status));
	if (g_Contract[client][n].status != CONTRACT_STATUS_TURNING_IN)
	{
		g_Contract[client][n].status = StrEqual(status, "complete") ? CONTRACT_STATUS_COMPLETE : CONTRACT_STATUS_ACTIVE;
	}
}

/** Remember the runs and their streaks before a reload. */
static void Cache_Keep(int client)
{
	s_iKept = 0;
	s_iKeptRuns = g_iHeld[client];
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		strcopy(s_sKeptRuns[n], sizeof(s_sKeptRuns[]), g_Contract[client][n].runId);
		for (int i = 0; i < g_Contract[client][n].taskCount; i++)
		{
			if (s_bRuled[client][TASK(n, i)])
			{
				s_Kept[s_iKept] = g_Tasks[client][TASK(n, i)];
				s_iKept++;
			}
		}
	}
}

static bool Cache_WasHeld(const char[] runId)
{
	for (int n = 0; n < s_iKeptRuns; n++)
	{
		if (StrEqual(s_sKeptRuns[n], runId))
		{
			return true;
		}
	}
	return false;
}

/** The streak and timers of a task that was loaded before; its rules are the new ones. */
static void Cache_Resume(ContractTask task)
{
	for (int k = 0; k < s_iKept; k++)
	{
		if (StrEqual(s_Kept[k].key, task.key))
		{
			Objective_ResumeState(task.st, s_Kept[k].st);
			return;
		}
	}
}

/** Rebuild the held contracts of `client` (filters compiled once). */
void Cache_Load(int client)
{
	Cache_Keep(client);
	Cache_Clear(client);
	if (!g_bApi || !Contracts_IsHuman(client))
	{
		return;
	}
	int count = Cache_Listed(client);
	if (count == 0)
	{
		return;
	}
	g_hFilters[client] = new ArrayList(sizeof(LawCompiledFilter));
	for (int n = 0; n < count; n++)
	{
		Cache_LoadRun(client, n);
	}
	g_iHeld[client] = count;
}

static void Cache_LoadRun(int client, int n)
{
	ContractState c;
	Cache_FieldString(client, n, "runId", c.runId, sizeof(c.runId));
	c.active = c.runId[0] != '\0';
	c.fresh = !Cache_WasHeld(c.runId);
	Cache_FieldString(client, n, "contractId", c.contractId, sizeof(c.contractId));
	Cache_FieldString(client, n, "name", c.name, sizeof(c.name));
	Cache_FieldString(client, n, "description", c.description, sizeof(c.description));
	Cache_FieldString(client, n, "author", c.author, sizeof(c.author));
	Cache_FieldString(client, n, "category", c.category, sizeof(c.category));
	char kind[16];
	Cache_FieldString(client, n, "kind", kind, sizeof(kind));
	c.scoreMode = StrEqual(kind, "score");
	c.level = Cache_FieldInt(client, n, "level");
	c.goal = Cache_FieldInt(client, n, "goal");
	c.score = Cache_FieldInt(client, n, "score");
	c.acceptedAt = Cache_FieldInt(client, n, "acceptedAt");
	c.deadline = Cache_FieldInt(client, n, "deadline");
	c.timeLimit = Cache_FieldInt(client, n, "timeLimit");
	// A reload while the turn in of this run waits for its answer.
	if (Contracts_ActionBusy(client) && g_bActionTurnIn[client] && StrEqual(g_sActionRun[client], c.runId))
	{
		c.status = CONTRACT_STATUS_TURNING_IN;
	}
	g_Contract[client][n] = c;
	Cache_Status(client, n);
	g_Contract[client][n].completing = g_Contract[client][n].status == CONTRACT_STATUS_ACTIVE && Titan_GoalWaiting(client, c.runId);

	char path[64];
	Cache_Path(client, n, "tasks", path, sizeof(path));
	int count = TitanAPI_GetArrayLength(client, path);
	for (int i = 0; i < count && i < CONTRACT_TASKS_MAX; i++)
	{
		Cache_LoadTask(client, n, i);
		g_Contract[client][n].taskCount++;
	}
}

static void Cache_LoadTask(int client, int n, int i)
{
	char path[64];
	ContractTask task;
	Cache_TaskPath(client, n, i, "id", path, sizeof(path));
	Cache_String(client, path, task.id, sizeof(task.id));
	Format(task.key, sizeof(task.key), "%s:%s:%s", TITAN_COUNTER_CONTRACT, g_Contract[client][n].runId, task.id);
	Cache_TaskPath(client, n, i, "name", path, sizeof(path));
	Cache_String(client, path, task.name, sizeof(task.name));
	Cache_TaskPath(client, n, i, "module", path, sizeof(path));
	Cache_String(client, path, task.module, sizeof(task.module));
	Cache_TaskPath(client, n, i, "goal", path, sizeof(path));
	task.goal = Cache_Int(client, path);
	Cache_TaskPath(client, n, i, "progress", path, sizeof(path));
	task.progress = Cache_Int(client, path);
	Cache_TaskPath(client, n, i, "bonus", path, sizeof(path));
	task.bonus = Cache_Bool(client, path);
	Cache_TaskPath(client, n, i, "bonusCents", path, sizeof(path));
	task.bonusCents = Cache_Int(client, path);
	task.filter = -1;
	task.local = false;
	Cache_TaskPath(client, n, i, "filter", path, sizeof(path));
	JSONObject filter = view_as<JSONObject>(TitanAPI_GetJSON(client, path));
	s_bRuled[client][TASK(n, i)] = filter != null;
	if (filter != null)
	{
		Objective_ReadState(filter, task.st);
		Cache_Resume(task);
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
	g_Tasks[client][TASK(n, i)] = task;
}

/**
 * Whether the live section now has a rule a loaded task was built without: a
 * load from the SQLite cache has no live JSON, and the same run's later
 * snapshot only patched progress, so its tasks never counted (#1097).
 */
static bool Cache_RulesArrived(int client, int n)
{
	char path[64];
	for (int i = 0; i < g_Contract[client][n].taskCount; i++)
	{
		if (s_bRuled[client][TASK(n, i)])
		{
			continue;
		}
		Cache_TaskPath(client, n, i, "filter", path, sizeof(path));
		JSON filter = TitanAPI_GetJSON(client, path);
		if (filter != null)
		{
			delete filter;
			return true;
		}
	}
	return false;
}

/** Tasks of a loaded run that count on this server. */
static int Cache_LocalTasks(int client, int n)
{
	int local = 0;
	for (int i = 0; i < g_Contract[client][n].taskCount; i++)
	{
		if (g_Tasks[client][TASK(n, i)].local)
		{
			local++;
		}
	}
	return local;
}

/** `runId` needs no log line (any more): it has one, or was taken in this server's menu. */
void Cache_MarkKnown(const char[] runId)
{
	if (s_hKnown == null)
	{
		s_hKnown = new StringMap();
	}
	s_hKnown.SetValue(runId, true);
}

static bool Cache_IsKnown(const char[] runId)
{
	bool known;
	return s_hKnown != null && s_hKnown.GetValue(runId, known);
}

/**
 * One log line for each run that was not taken in this server's menu: how many
 * tasks were loaded and how many count here (#1097). Only from live data, so
 * "0 tasks" really means that the API sent none (#1501).
 */
static void Cache_LogRuns(int client, bool midGame)
{
	bool live = false;
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		if (!g_Contract[client][n].active || Cache_IsKnown(g_Contract[client][n].runId))
		{
			continue;
		}
		if (Contracts_ActionBusy(client))
		{
			return; // it can be the one this server's menu just took: its answer says so (#1097)
		}
		if (!live)
		{
			JSON section = TitanAPI_GetJSON(client, s_bList[client] ? "contracts.list" : "contracts.active");
			if (section == null)
			{
				return;
			}
			delete section;
			live = true;
		}
		Cache_MarkKnown(g_Contract[client][n].runId);
		LogMessage("[titan-contracts] %L: contract run %s %s: loaded %d tasks, %d count on this server",
			client, g_Contract[client][n].runId,
			midGame && g_Contract[client][n].fresh ? "taken outside this server's menu (website take)" : "carried over by a join",
			g_Contract[client][n].taskCount, Cache_LocalTasks(client, n));
	}
}

/**
 * The run is going, its rules are here, and none of its open tasks can
 * progress on this map (#1501): the menu says so, the side panel leaves it
 * out (#1419).
 */
bool Cache_StuckHere(int client, int n)
{
	if (!g_Contract[client][n].active || g_Contract[client][n].status != CONTRACT_STATUS_ACTIVE || g_Contract[client][n].completing)
	{
		return false;
	}
	bool open = false;
	for (int i = 0; i < g_Contract[client][n].taskCount; i++)
	{
		bool ruled = s_bRuled[client][TASK(n, i)];
		if (open && !ruled)
		{
			continue; // waits for the task before it (#1003)
		}
		if (!ruled)
		{
			return false; // not known yet
		}
		if (!g_Contract[client][n].scoreMode && Contracts_TaskCurrent(client, n, i) >= g_Tasks[client][TASK(n, i)].goal)
		{
			continue;
		}
		if (g_Tasks[client][TASK(n, i)].local)
		{
			return false;
		}
		open = true;
	}
	return open;
}

/** Tell the player, once per run, that a contract can't progress on this map (#1501). */
void Cache_TellStuck(int client)
{
	if (!g_bApi || !Contracts_IsHuman(client) || GetClientTeam(client) <= view_as<int>(TFTeam_Spectator))
	{
		return;
	}
	if (s_hTold == null)
	{
		s_hTold = new StringMap();
	}
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		if (Cache_StuckHere(client, n) && s_hTold.SetValue(g_Contract[client][n].runId, true, false))
		{
			Titan_PrintToChat(client, "Your contract \"%s\" can't progress on this map. It stays open for a map where it can.", g_Contract[client][n].name);
		}
	}
}

/** The player's data came in (TitanAPI_OnPlayerLoaded): the runs they brought along. */
void Cache_OnPlayerLoaded(int client)
{
	Cache_Load(client);
	Cache_LogRuns(client, false);
	Cache_TellStuck(client);
}

/** Whether the loaded contracts are still the ones of the section, in the same places. */
static bool Cache_SameRuns(int client)
{
	if (Cache_Listed(client) != g_iHeld[client])
	{
		return false;
	}
	char runId[32], path[64];
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		Cache_FieldString(client, n, "runId", runId, sizeof(runId));
		Cache_Path(client, n, "tasks", path, sizeof(path));
		if (!g_Contract[client][n].active || !StrEqual(runId, g_Contract[client][n].runId) || Cache_RulesArrived(client, n)
			|| TitanAPI_GetArrayLength(client, path) != g_Contract[client][n].taskCount)
		{
			return false;
		}
	}
	return true;
}

/** Hot patches (score / task progress) keep the compiled filters; anything else reloads. */
void Cache_OnSectionUpdated(int client)
{
	if (!g_bApi || !Contracts_IsHuman(client))
	{
		return; // still joining: Cache_OnPlayerLoaded loads the runs once they are in game
	}
	if (!Cache_SameRuns(client))
	{
		Cache_Load(client);
		Cache_LogRuns(client, true);
		Cache_TellStuck(client);
		return;
	}
	char path[64];
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		g_Contract[client][n].score = Cache_FieldInt(client, n, "score");
		Cache_Status(client, n);
		for (int i = 0; i < g_Contract[client][n].taskCount; i++)
		{
			Cache_TaskPath(client, n, i, "progress", path, sizeof(path));
			g_Tasks[client][TASK(n, i)].progress = Cache_Int(client, path);
		}
	}
}
