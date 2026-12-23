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
	Cache_TellStuck(client);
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

/** New values of the contract, or points the server refused: look again once all of it is in. */
void Progress_CheckGoalSoon(int client)
{
	if (client > 0 && g_Contract[client].active && Titan_GoalWaiting(client, g_Contract[client].runId))
	{
		RequestFrame(Progress_CheckGoal, GetClientUserId(client));
	}
}

/** Points of this contract the server has not answered yet. */
static bool Progress_Pending(int client)
{
	for (int i = 0; i < g_Contract[client].taskCount; i++)
	{
		if (TitanAPI_GetPendingCounter(client, g_Tasks[client][i].key) != 0)
		{
			return true;
		}
	}
	return false;
}

public void Progress_CheckGoal(any userid)
{
	int client = GetClientOfUserId(userid);
	if (!Contracts_IsHuman(client) || !g_Contract[client].active || !Titan_GoalWaiting(client, g_Contract[client].runId))
	{
		return;
	}
	if (g_Contract[client].status == CONTRACT_STATUS_COMPLETE)
	{
		// A contract made by a player has no notice: its status is the answer.
		Titan_GoalConfirmed(client, g_Contract[client].runId);
		Titan_PrintToChat(client, "Your contract '%s' is ready to turn in.", g_Contract[client].name);
	}
	else if (g_Contract[client].status == CONTRACT_STATUS_ACTIVE && !Progress_Pending(client) && !Progress_GoalReached(client))
	{
		Titan_GoalRefused(client, g_Contract[client].runId);
		g_Contract[client].completing = false;
		Titan_PrintToChat(client, "The server counted fewer points for '%s', so it is not complete yet. Keep going.", g_Contract[client].name);
	}
}

/** What the hint calls the player's contract, in the words of the site (#1558). */
void Progress_Label(int client, char[] out, int maxlen)
{
	if (ConTracker_IsSide(client))
	{
		strcopy(out, maxlen, "Side Contract");
		return;
	}
	strcopy(out, maxlen, StrEqual(g_Contract[client].category, "class") ? "Class Contract" : "Market Contract");
}

void Progress_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	if (!g_bApi || amount <= 0 || !Contracts_IsHuman(client) || !g_Contract[client].active
		|| g_Contract[client].status != CONTRACT_STATUS_ACTIVE || g_Contract[client].completing
		|| Contracts_Now() < g_Contract[client].acceptedAt)
	{
		return;
	}
	char hint[256], line[256], label[32];
	hint[0] = '\0';
	Progress_Label(client, label, sizeof(label));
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
		if (!Law_TaskMatches(g_Scratch, "contract task", g_Tasks[client][i].name, code, client, amount, client2, extra, g_sGamemode)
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
		Titan_ContractLine(line, sizeof(line), label, g_Tasks[client][i].name, "", gained, current, goal);
		Titan_HintAdd(hint, sizeof(hint), line);
	}
	if (hint[0] == '\0')
	{
		return;
	}
	bool reached = Progress_GoalReached(client);
	if (reached)
	{
		// Told at once (#1516); the server's answer makes it ready to turn in (Actions_OnCompleted).
		g_Contract[client].completing = true;
		TitanAPI_FlushCounters(client, true);
		if (Titan_GoalReached(client, g_Contract[client].runId, g_Contract[client].name, "",
			"%s complete: '%s'. You can turn it in for the rewards in a moment.", label, g_Contract[client].name))
		{
			Contracts_PlayComplete(client, g_Contract[client].level);
		}
	}
	if (Contracts_Setting(client, "jobProgress"))
	{
		PrintHintText(client, "%s", hint);
		Titan_HintProof(label, hint);
		if (!reached)
		{
			EmitSoundToClient(client, SND_TICK);
		}
	}
}
