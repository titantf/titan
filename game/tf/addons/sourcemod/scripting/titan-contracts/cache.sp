// titan-contracts: snapshot `contracts` section → active contract + task objectives
// (legacy Contracts_GetActive / T_Contracts_GetActive* in titan/contract/function.sp;
// the 120 s Timer_UpdateJobs / Client_SyncJobs push is replaced by hot counters,
// and the overdue charge by the server's `game-contracts-overdue` job).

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
		if (filter != null)
		{
			Objective_ReadState(filter, task.st);
			Law_CompileFilter(filter, g_Scratch);
			task.local = Objective_IsLocal(g_Scratch, g_sGamemode);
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

/** Hot patches (score / task progress) keep the compiled filters; anything else reloads. */
void Cache_OnSectionUpdated(int client)
{
	char runId[32];
	Cache_String(client, "contracts.active.runId", runId, sizeof(runId));
	if (!g_Contract[client].active || !StrEqual(runId, g_Contract[client].runId)
		|| TitanAPI_GetArrayLength(client, "contracts.active.tasks") != g_Contract[client].taskCount)
	{
		Cache_Load(client);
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
