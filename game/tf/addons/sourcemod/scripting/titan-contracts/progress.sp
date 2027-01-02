// titan-contracts: law progress (the contract part of legacy titan/law/function.sp
// `Client_ProgressLaw` + titan/contract/complete.sp `Client_CheckJob`).
// Task contracts add the law points to `contract:<runId>:<taskId>`; score
// contracts add one hit per qualifying event (the server adds the task CP).
// When the goal is reached locally the counters are flushed at once; the
// server marks the run complete (notice `contracts.completed`). After that only
// a bonus that pays credits still counts, until the turn in (#1795).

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
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		for (int i = 0; i < g_Contract[client][n].taskCount; i++)
		{
			Objective_OnSpawn(g_Tasks[client][TASK(n, i)].st);
		}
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
		for (int n = 0; n < g_iHeld[client]; n++)
		{
			for (int i = 0; i < g_Contract[client][n].taskCount; i++)
			{
				Objective_OnRound(g_Tasks[client][TASK(n, i)].st);
			}
		}
	}
}

static bool Progress_GoalReached(int client, int n)
{
	if (g_Contract[client][n].scoreMode)
	{
		return Contracts_ScoreCurrent(client, n) >= g_Contract[client][n].goal;
	}
	for (int i = 0; i < g_Contract[client][n].taskCount; i++)
	{
		if (!g_Tasks[client][TASK(n, i)].bonus && Contracts_TaskCurrent(client, n, i) < g_Tasks[client][TASK(n, i)].goal)
		{
			return false;
		}
	}
	return g_Contract[client][n].taskCount > 0;
}

/** New values of the contracts, or points the server refused: look again once all of it is in. */
void Progress_CheckGoalSoon(int client)
{
	if (client <= 0)
	{
		return;
	}
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		if (g_Contract[client][n].active && Titan_GoalWaiting(client, g_Contract[client][n].runId))
		{
			RequestFrame(Progress_CheckGoals, GetClientUserId(client)); // one look at all of them
			return;
		}
	}
}

/** Points of contract `n` the server has not answered yet. */
bool Progress_Pending(int client, int n)
{
	for (int i = 0; i < g_Contract[client][n].taskCount; i++)
	{
		if (TitanAPI_GetPendingCounter(client, g_Tasks[client][TASK(n, i)].key) != 0)
		{
			return true;
		}
	}
	return false;
}

/**
 * The server holds a batch of this player: the contracts with points in it
 * finish later, also one that was finished before a map change.
 */
void Progress_HoldGoals(int client)
{
	if (!Contracts_IsHuman(client))
	{
		return;
	}
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		if (!g_Contract[client][n].active || !Progress_Pending(client, n))
		{
			continue;
		}
		bool reached = g_Contract[client][n].status == CONTRACT_STATUS_ACTIVE && Progress_GoalReached(client, n);
		if (reached || Titan_GoalWaiting(client, g_Contract[client][n].runId))
		{
			g_Contract[client][n].completing = g_Contract[client][n].status == CONTRACT_STATUS_ACTIVE;
			Titan_GoalHeld(client, g_Contract[client][n].runId, g_Contract[client][n].name);
		}
	}
}

public void Progress_CheckGoals(any userid)
{
	int client = GetClientOfUserId(userid);
	if (!Contracts_IsHuman(client))
	{
		return;
	}
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		Progress_CheckGoal(client, n);
	}
}

static void Progress_CheckGoal(int client, int n)
{
	if (!g_Contract[client][n].active || !Titan_GoalWaiting(client, g_Contract[client][n].runId))
	{
		return;
	}
	if (g_Contract[client][n].status == CONTRACT_STATUS_COMPLETE)
	{
		// A contract made by a player has no notice: its status is the answer.
		Titan_GoalConfirmed(client, g_Contract[client][n].runId);
		Titan_PrintPlain(client, "Your contract " ... TITAN_CONTRACT_NAME ... " is ready to turn in.", g_Contract[client][n].name);
	}
	else if (g_Contract[client][n].status == CONTRACT_STATUS_ACTIVE && !Progress_Pending(client, n) && !Progress_GoalReached(client, n))
	{
		Titan_GoalRefused(client, g_Contract[client][n].runId);
		g_Contract[client][n].completing = false;
		Titan_PrintPlain(client, "The server counted fewer points for " ... TITAN_CONTRACT_NAME ... ", so it is not complete yet. Keep going.", g_Contract[client][n].name);
	}
}

/** What the hint, the menu and the side panel call contract `n`, in the words of the site (#1558). */
void Progress_Label(int client, int n, char[] out, int maxlen)
{
	if (ConTracker_IsSide(client, n))
	{
		strcopy(out, maxlen, "Side Contract");
		return;
	}
	if (ConTracker_IsEgg(client, n))
	{
		strcopy(out, maxlen, "Hatch Contract");
		return;
	}
	strcopy(out, maxlen, StrEqual(g_Contract[client][n].category, "class") ? "Class Contract" : "Market Contract");
}

/** The round summary (#347): what a task gained, or the score of a contract that counts one. */
static void Progress_Summary(int client, int n, int task, const char[] label, int before)
{
	if (g_Contract[client][n].scoreMode)
	{
		int score = Contracts_ScoreCurrent(client, n);
		Titan_SummaryAdd(client, g_Contract[client][n].runId, label, g_Contract[client][n].name, score - before, score, g_Contract[client][n].goal);
		return;
	}
	int current = Contracts_TaskCurrent(client, n, task);
	Titan_SummaryAdd(client, g_Tasks[client][TASK(n, task)].key, label, g_Tasks[client][TASK(n, task)].name, current - before, current, g_Tasks[client][TASK(n, task)].goal);
}

/** Whether contract `n` counts now. */
static bool Progress_Runs(int client, int n)
{
	return g_Contract[client][n].active && g_Contract[client][n].status == CONTRACT_STATUS_ACTIVE
		&& !g_Contract[client][n].completing && Contracts_Now() >= g_Contract[client][n].acceptedAt;
}

/** Whether an event counts for task `i` of contract `n`, its streak and timers included. */
static bool Progress_TaskHit(int client, int n, int i, bool late, const char[] code, int amount, int client2, int extra)
{
	int task = TASK(n, i);
	if (late && g_Tasks[client][task].bonusCents <= 0)
	{
		return false;
	}
	if (!g_Tasks[client][task].local || g_Tasks[client][task].filter < 0 || !StrEqual(g_Tasks[client][task].module, code))
	{
		return false;
	}
	if (!g_Contract[client][n].scoreMode && Contracts_TaskCurrent(client, n, i) >= g_Tasks[client][task].goal)
	{
		return false;
	}
	g_hFilters[client].GetArray(g_Tasks[client][task].filter, g_Scratch, sizeof(g_Scratch));
	return Law_TaskMatches(g_Scratch, "contract task", g_Tasks[client][task].name, code, client, amount, client2, extra, g_sGamemode)
		&& Objective_Gate(g_Tasks[client][task].st, amount, g_fRoundStart);
}

/** Told at once, and sent at once: a turn in right after it pays the bonus (#1795). */
static void Progress_BonusDone(int client, int n, int task)
{
	TitanAPI_FlushCounters(client, true);
	Titan_PrintPlain(client, "Bonus done for " ... TITAN_CONTRACT_NAME ... ": " ... TITAN_COLOR_GOOD ... "%d more Credits" ... TITAN_COLOR_DEFAULT ... " when you turn it in.", g_Contract[client][n].name, g_Tasks[client][task].bonusCents / 100);
}

/** Count one event for contract `n` and add its lines to `hint`. False when none of its tasks moved. */
static bool Progress_Count(int client, int n, bool late, const char[] label, const char[] code, int amount, int client2, int extra, char[] hint, int maxlen)
{
	bool moved = false;
	char line[256], gained[16], current[16], goal[16];
	for (int i = 0; i < g_Contract[client][n].taskCount; i++)
	{
		if (!Progress_TaskHit(client, n, i, late, code, amount, client2, extra))
		{
			continue;
		}
		int task = TASK(n, i);
		int before = g_Contract[client][n].scoreMode ? Contracts_ScoreCurrent(client, n) : Contracts_TaskCurrent(client, n, i);
		if (g_Contract[client][n].scoreMode)
		{
			TitanAPI_AddCounter(client, g_Tasks[client][task].key, 1);
			Objective_Number(g_Tasks[client][task].goal, gained, sizeof(gained));
			Objective_Number(Contracts_ScoreCurrent(client, n), current, sizeof(current));
			Objective_Number(g_Contract[client][n].goal, goal, sizeof(goal));
		}
		else
		{
			TitanAPI_AddCounter(client, g_Tasks[client][task].key, amount);
			Objective_Number(amount, gained, sizeof(gained));
			Objective_Number(Contracts_TaskCurrent(client, n, i), current, sizeof(current));
			Objective_Number(g_Tasks[client][task].goal, goal, sizeof(goal));
		}
		Progress_Summary(client, n, i, label, before);
		Titan_ContractLine(line, sizeof(line), label, g_Tasks[client][task].name, gained, current, goal);
		Titan_HintAdd(hint, maxlen, line);
		if (g_Tasks[client][task].bonusCents > 0 && Contracts_TaskCurrent(client, n, i) >= g_Tasks[client][task].goal)
		{
			Progress_BonusDone(client, n, task);
		}
		moved = true;
	}
	return moved;
}

/** One event counts for every held contract it fits, once for each (#1858), and shows as one hint. */
void Progress_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	if (!g_bApi || amount <= 0 || !Contracts_IsHuman(client))
	{
		return;
	}
	char hint[TITAN_HINT_ROOM], label[32], shared[32];
	int done[CONTRACT_HELD_MAX];
	int reached = 0;
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		bool late = !Progress_Runs(client, n);
		if (late && Contracts_BonusOpen(client, n) <= 0)
		{
			continue;
		}
		Progress_Label(client, n, label, sizeof(label));
		if (!Progress_Count(client, n, late, label, code, amount, client2, extra, hint, sizeof(hint)))
		{
			continue;
		}
		// The name of the hint in the log: the kind, or all of them.
		if (shared[0] == '\0')
		{
			strcopy(shared, sizeof(shared), label);
		}
		else if (!StrEqual(shared, label))
		{
			strcopy(shared, sizeof(shared), "Contracts");
		}
		if (!late && Progress_GoalReached(client, n))
		{
			g_Contract[client][n].completing = true;
			done[reached++] = n;
		}
	}
	if (shared[0] == '\0')
	{
		return;
	}
	if (reached > 0)
	{
		TitanAPI_FlushCounters(client, true);
	}
	for (int i = 0; i < reached; i++)
	{
		Progress_TellReached(client, done[i], i == 0);
	}
	if (Contracts_Setting(client, "jobProgress"))
	{
		Titan_HintShow(client, hint, shared);
		if (reached == 0)
		{
			EmitSoundToClient(client, SND_TICK);
		}
	}
}

/** Told at once (#1516); the server's answer makes it ready to turn in (Actions_OnCompleted). */
static void Progress_TellReached(int client, int n, bool sound)
{
	char label[32], done[192];
	Progress_Label(client, n, label, sizeof(label));
	Titan_ContractChatDone(done, sizeof(done), label, g_Contract[client][n].name);
	if (Titan_GoalReached(client, g_Contract[client][n].runId, g_Contract[client][n].name, "",
		ConTracker_IsEgg(client, n) ? "%s. Your egg is ready to hatch in a moment." : "%s. You can turn it in for the rewards in a moment.", done) && sound)
	{
		Contracts_PlayComplete(client, g_Contract[client][n].level);
	}
}
