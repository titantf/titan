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

/** One law event: advance every matching local challenge and the community challenge. */
void Progress_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	if (!g_bApi || amount <= 0 || !Challenges_IsHuman(client))
	{
		return;
	}
	char challengeHint[160];
	challengeHint[0] = '\0';
	bool ticked = false;
	if (g_hSlots[client] != null)
	{
		int now = TitanAPI_Now();
		for (int i = 0; i < g_hSlots[client].Length; i++)
		{
			ChallengeSlot slot;
			g_hSlots[client].GetArray(i, slot, sizeof(slot));
			if (!slot.local || slot.completing || slot.filter < 0 || !StrEqual(slot.module, code)
				|| (slot.expiresAt > 0 && now >= slot.expiresAt))
			{
				continue;
			}
			g_hFilters[client].GetArray(slot.filter, g_Scratch, sizeof(g_Scratch));
			if (!Law_CompiledMatches(g_Scratch, client, client2, extra, g_sGamemode))
			{
				continue;
			}
			bool counts = Objective_Gate(slot.st, amount, g_fRoundStart);
			if (counts)
			{
				TitanAPI_AddCounter(client, slot.key, amount);
				int current = Challenges_Current(client, slot);
				if (current >= slot.goal)
				{
					slot.completing = true;
					TitanAPI_FlushCounters(client, true);
				}
				char points[16], progress[16], goal[16];
				Objective_Number(amount, points, sizeof(points));
				Objective_Number(current, progress, sizeof(progress));
				Objective_Number(slot.goal, goal, sizeof(goal));
				Format(challengeHint, sizeof(challengeHint), "Challenge: %s +%s [%s/%s]", slot.name, points, progress, goal);
				ticked = true;
			}
			g_hSlots[client].SetArray(i, slot, sizeof(slot));
		}
	}
	char communityHint[160];
	communityHint[0] = '\0';
	Community_OnLaw(client, code, amount, client2, extra, communityHint, sizeof(communityHint));
	if ((challengeHint[0] == '\0' && communityHint[0] == '\0') || !Challenges_Setting(client, "challengeNotifications"))
	{
		return;
	}
	if (challengeHint[0] != '\0' && communityHint[0] != '\0')
	{
		PrintHintText(client, "%s\n%s", challengeHint, communityHint);
	}
	else
	{
		PrintHintText(client, "%s", challengeHint[0] != '\0' ? challengeHint : communityHint);
	}
	// Legacy: community-only progress has no tick sound.
	if (ticked)
	{
		EmitSoundToClient(client, SND_CHALLENGE_TICK);
	}
}
