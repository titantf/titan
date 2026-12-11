// titan-contracts: law progress (the contract part of legacy titan/law/function.sp
// `Client_ProgressLaw` + titan/contract/complete.sp `Client_CheckJob`).
// Task contracts add the law points to `contract:<runId>:<taskId>`; score
// contracts add one hit per qualifying event (the server adds the task CP).
// When the goal is reached locally the counters are flushed at once; the
// server marks the run complete (notice `contracts.completed`).

void Progress_Init()
{
	HookEvent("player_spawn", Progress_OnPlayerSpawn);
	HookEvent("teamplay_round_start", Progress_OnRound);
	HookEvent("teamplay_round_win", Progress_OnRound);
	HookEvent("arena_round_start", Progress_OnRound);
}

public void Progress_OnPlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Contracts_IsHuman(client))
	{
		return;
	}
	for (int i = 0; i < g_Contract[client].taskCount; i++)
	{
		Objective_OnSpawn(g_Tasks[client][i].st);
	}
}

public void Progress_OnRound(Event event, const char[] name, bool dontBroadcast)
{
	if (!StrEqual(name, "teamplay_round_win"))
	{
		g_fRoundStart = GetGameTime();
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		for (int i = 0; i < g_Contract[client].taskCount; i++)
		{
			Objective_OnRound(g_Tasks[client][i].st);
		}
	}
}

static bool Progress_GoalReached(int client)
{
	if (g_Contract[client].scoreMode)
	{
		return Contracts_ScoreCurrent(client) >= g_Contract[client].goal;
	}
	for (int i = 0; i < g_Contract[client].taskCount; i++)
	{
		if (Contracts_TaskCurrent(client, i) < g_Tasks[client][i].goal)
		{
			return false;
		}
	}
	return g_Contract[client].taskCount > 0;
}

void Progress_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	if (!g_bApi || amount <= 0 || !Contracts_IsHuman(client) || !g_Contract[client].active
		|| g_Contract[client].status != CONTRACT_STATUS_ACTIVE || g_Contract[client].completing
		|| Contracts_Now() < g_Contract[client].acceptedAt)
	{
		return;
	}
	char hint[192];
	hint[0] = '\0';
	for (int i = 0; i < g_Contract[client].taskCount; i++)
	{
		if (!g_Tasks[client][i].local || g_Tasks[client][i].filter < 0 || !StrEqual(g_Tasks[client][i].module, code))
		{
			continue;
		}
		if (!g_Contract[client].scoreMode && Contracts_TaskCurrent(client, i) >= g_Tasks[client][i].goal)
		{
			continue;
		}
		g_hFilters[client].GetArray(g_Tasks[client][i].filter, g_Scratch, sizeof(g_Scratch));
		if (!Law_CompiledMatches(g_Scratch, client, client2, extra, g_sGamemode)
			|| !Objective_Gate(g_Tasks[client][i].st, amount, g_fRoundStart))
		{
			continue;
		}
		char gained[16], current[16], goal[16];
		if (g_Contract[client].scoreMode)
		{
			TitanAPI_AddCounter(client, g_Tasks[client][i].key, 1);
			Objective_Number(g_Tasks[client][i].goal, gained, sizeof(gained));
			Objective_Number(Contracts_ScoreCurrent(client), current, sizeof(current));
			Objective_Number(g_Contract[client].goal, goal, sizeof(goal));
		}
		else
		{
			TitanAPI_AddCounter(client, g_Tasks[client][i].key, amount);
			Objective_Number(amount, gained, sizeof(gained));
			Objective_Number(Contracts_TaskCurrent(client, i), current, sizeof(current));
			Objective_Number(g_Tasks[client][i].goal, goal, sizeof(goal));
		}
		Format(hint, sizeof(hint), "Contract: %s +%s [%s/%s]", g_Tasks[client][i].name, gained, current, goal);
	}
	if (hint[0] == '\0')
	{
		return;
	}
	if (Progress_GoalReached(client))
	{
		g_Contract[client].completing = true;
		TitanAPI_FlushCounters(client, true);
	}
	if (Contracts_Setting(client, "jobProgress"))
	{
		PrintHintText(client, "%s", hint);
		EmitSoundToClient(client, SND_TICK);
	}
}
