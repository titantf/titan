// titan-challenges: law progress (the challenge/community part of legacy
// titan/law/function.sp `Client_ProgressLaw` + titan/challenge/function.sp
// `Client_CheckChallenge`). Every qualifying law event adds a hot counter; when
// snapshot progress + pending reaches the goal the counters are flushed at once
// (urgent) and the server completes the challenge and grants the rewards.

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
	if (!Challenges_IsHuman(client))
	{
		return;
	}
	Community_ResetClient(client, true);
	Objectives_Reset(client, true);
	if (g_hSlots[client] == null)
	{
		return;
	}
	for (int i = 0; i < g_hSlots[client].Length; i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		Objective_OnSpawn(slot.st);
		g_hSlots[client].SetArray(i, slot, sizeof(slot));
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
		if (!Challenges_IsHuman(client))
		{
			continue;
		}
		Community_ResetClient(client, false);
		Objectives_Reset(client, false);
		if (g_hSlots[client] == null)
		{
			continue;
		}
		for (int i = 0; i < g_hSlots[client].Length; i++)
		{
			ChallengeSlot slot;
			g_hSlots[client].GetArray(i, slot, sizeof(slot));
			Objective_OnRound(slot.st);
			g_hSlots[client].SetArray(i, slot, sizeof(slot));
		}
	}
}

/** The goal is reached: told at once (#1516); the rewards are named when the server gave them (notices.sp). */
static void Progress_Reached(int client, ChallengeSlot slot, char[] doneHint, int maxlen)
{
	char line[256];
	Titan_ContractChatDone(line, sizeof(line), "Campaign Contract", slot.name);
	slot.completing = true;
	TitanAPI_FlushCounters(client, true);
	Titan_GoalReached(client, slot.id, slot.name, SND_CHALLENGE_COMPLETE, "%s. Your rewards are on the way.", line);
	Titan_ContractText(line, sizeof(line), "Campaign Contract complete", slot.name, "");
	Titan_HintAdd(doneHint, maxlen, line);
}

/** One law event: advance every matching local challenge and the community challenge. */
void Progress_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	if (!g_bApi || amount <= 0 || !Challenges_IsHuman(client))
	{
		return;
	}
	char challengeHint[TITAN_HINT_ROOM], doneHint[TITAN_HINT_ROOM], line[256];
	bool ticked = false;
	bool completed = false;
	// Every player gets this at each death and each half second: only the slots that count `code` are read.
	int mask[CODES_WORDS];
	if (g_hSlots[client] != null && Codes_Get(g_hCodes[client], code, mask))
	{
		int now = TitanAPI_Now();
		for (int i = 0; i < g_hSlots[client].Length; i++)
		{
			if (!Codes_Has(mask, i))
			{
				continue;
			}
			ChallengeSlot slot;
			g_hSlots[client].GetArray(i, slot, sizeof(slot));
			if (!slot.local || slot.completing || slot.opensAt > now || (slot.expiresAt > 0 && now >= slot.expiresAt))
			{
				continue;
			}
			if (Challenges_Current(client, slot) >= slot.goal)
			{
				continue; // reached before a map change, and the website has not answered yet (#6912)
			}
			if (slot.objectives > 0)
			{
				ticked = Objectives_OnLaw(client, slot, code, amount, client2, extra, challengeHint, sizeof(challengeHint)) || ticked;
				if (Challenges_Current(client, slot) >= slot.goal)
				{
					Progress_Reached(client, slot, doneHint, sizeof(doneHint));
					completed = true;
				}
				g_hSlots[client].SetArray(i, slot, sizeof(slot));
				continue;
			}
			if (slot.filter < 0 || !StrEqual(slot.module, code))
			{
				continue;
			}
			g_hFilters[client].GetArray(slot.filter, g_Scratch, sizeof(g_Scratch));
			if (!Law_TaskMatches(g_Scratch, "challenge", slot.name, code, client, amount, client2, extra, g_sGamemode))
			{
				continue;
			}
			bool counts = Objective_Gate(slot.st, amount, g_fRoundStart);
			if (counts)
			{
				int before = Challenges_Current(client, slot);
				TitanAPI_AddCounter(client, slot.key, amount);
				int current = Challenges_Current(client, slot);
				Summary_Add(client, slot.id, "Campaign Contract", slot.name, current - before, current, slot.goal);
				if (current >= slot.goal)
				{
					Progress_Reached(client, slot, doneHint, sizeof(doneHint));
					completed = true;
				}
				else if (Progress_HintDue(client, slot.id, current - amount, current, slot.goal))
				{
					char points[16], progress[16], goal[16];
					Objective_Number(amount, points, sizeof(points));
					Objective_Number(current, progress, sizeof(progress));
					Objective_Number(slot.goal, goal, sizeof(goal));
					Titan_ContractLine(line, sizeof(line), "Campaign Contract", slot.name, points, progress, goal);
					Titan_HintAdd(challengeHint, sizeof(challengeHint), line);
					ticked = true;
				}
			}
			g_hSlots[client].SetArray(i, slot, sizeof(slot));
		}
	}
	char communityHint[160];
	communityHint[0] = '\0';
	Community_OnLaw(client, code, amount, client2, extra, communityHint, sizeof(communityHint));
	if ((!ticked && !completed && communityHint[0] == '\0') || !Challenges_Setting(client, "challengeNotifications"))
	{
		return;
	}
	// Finished ones first; lines that do not fit show next.
	if (completed)
	{
		Titan_HintAdd(doneHint, sizeof(doneHint), "Rewards on the way");
	}
	Titan_HintAdd(doneHint, sizeof(doneHint), challengeHint);
	Titan_HintAdd(doneHint, sizeof(doneHint), communityHint);
	Titan_HintShow(client, doneHint, completed ? "Campaign Contract complete" : ticked ? "Campaign Contract" : "Community goal");
	// Legacy: community-only progress has no tick sound.
	if (ticked && !completed)
	{
		EmitSoundToClient(client, SND_CHALLENGE_TICK);
	}
}

/**
 * A running counter (distance every half second, play time every minute)
 * would show a hint and a tick every time. Show them at most once per
 * CHALLENGE_HINT_GAP seconds for each player and challenge, but always at
 * once when progress enters a new step (a tenth of the goal) or reaches the
 * goal. Past the goal (a community week keeps counting) and with no goal there
 * are no more steps, so the gap applies. Only the hint and the tick wait;
 * every point is still counted.
 */
bool Progress_HintDue(int client, const char[] id, int before, int current, int goal)
{
	if (g_hHintNext[client] == null)
	{
		g_hHintNext[client] = new StringMap();
	}
	float now = GetEngineTime();
	float next;
	bool reached = goal > 0 && before < goal && current >= goal;
	bool step = reached || Progress_Step(before, goal) != Progress_Step(current, goal);
	if (!step && g_hHintNext[client].GetValue(id, next) && now < next)
	{
		return false;
	}
	g_hHintNext[client].SetValue(id, now + CHALLENGE_HINT_GAP);
	return true;
}

/** A counter batch was answered: once its new values are in, look at the goals still waiting. */
void Progress_CheckGoalsSoon(int client)
{
	if (client > 0 && Titan_GoalsOpen(client))
	{
		RequestFrame(Progress_CheckGoals, GetClientUserId(client));
	}
}

/**
 * The server holds a batch of this player: the goals with points in it finish
 * later. After a map change the points are back but the goal was not told here:
 * it counts as told, so the next kill does not announce it again.
 */
void Progress_HoldGoals(int client)
{
	if (!Challenges_IsHuman(client))
	{
		return;
	}
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		bool reached = slot.progress < slot.goal && Challenges_Current(client, slot) >= slot.goal;
		if ((reached || Titan_GoalWaiting(client, slot.id)) && Objectives_Pending(client, slot) != 0)
		{
			slot.completing = true;
			g_hSlots[client].SetArray(i, slot, sizeof(slot));
			Titan_GoalHeld(client, slot.id, slot.name);
		}
	}
}

/**
 * Every point was answered and no completion came with it: the server counted
 * fewer than this server did. Say so, and let the challenge go on.
 */
public void Progress_CheckGoals(any userid)
{
	int client = GetClientOfUserId(userid);
	if (!Challenges_IsHuman(client))
	{
		return;
	}
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		if (slot.progress >= slot.goal || !Titan_GoalWaiting(client, slot.id) || Objectives_Pending(client, slot) != 0)
		{
			continue;
		}
		Titan_GoalRefused(client, slot.id);
		slot.completing = false;
		g_hSlots[client].SetArray(i, slot, sizeof(slot));
		Titan_PrintPlain(client, "The server counted fewer points for " ... TITAN_CONTRACT_NAME ... ", so it is not complete yet. Keep going.", slot.name);
	}
}

static int Progress_Step(int value, int goal)
{
	if (goal <= 0)
	{
		return 0;
	}
	return value >= goal ? CHALLENGE_HINT_STEPS : RoundToFloor(float(value) * float(CHALLENGE_HINT_STEPS) / float(goal));
}
