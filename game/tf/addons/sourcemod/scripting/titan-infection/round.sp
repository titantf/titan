// titan-infection: a round. Prepare: all are human, and after the map's setup time a countdown picks the first
// infected. Live: the clock runs. Over: the game's own round end; its next round starts again with Prepare.

#define ROUND_OVER_LIMIT 40 // the game started no new round: prepare again anyway

static Handle s_hTick;
static Handle s_hTouch;
static int s_iOver;
static int s_iEmpty;

void Round_Hook()
{
	HookEvent("teamplay_round_start", Round_OnStart);
	HookEvent("teamplay_round_win", Round_OnWin);
	s_iEmpty = 0;
	s_hTick = CreateTimer(1.0, Round_Tick, _, TIMER_REPEAT);
	if (g_Kind == InfectionKind_Infection)
	{
		s_hTouch = CreateTimer(0.2, Round_Touch, _, TIMER_REPEAT);
	}
}

void Round_Unhook()
{
	UnhookEvent("teamplay_round_start", Round_OnStart);
	UnhookEvent("teamplay_round_win", Round_OnWin);
	delete s_hTick;
	delete s_hTouch;
}

/** Everybody is human and on RED, and the countdown starts over. */
void Round_Prepare()
{
	Round_ClearGoals();
	g_Phase = InfectionPhase_Prepare;
	g_iCountdown = INF_PREPARE_SECONDS;
	s_iOver = 0;
	Server_HoldMap();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i))
		{
			continue;
		}
		Players_SetRole(i, InfectionRole_None);
		if (Inf_Plays(i))
		{
			Players_SetRole(i, InfectionRole_Human);
			if (GetClientTeam(i) != INF_TEAM_HUMANS)
			{
				Players_Move(i, INF_TEAM_HUMANS);
			}
		}
	}
}

void Round_ClearGoals()
{
	Samples_Clear();
	Evac_Clear();
}

public void Round_OnStart(Event event, const char[] name, bool dontBroadcast)
{
	RequestFrame(Frame_RoundPrepare); // once the game has put everybody in his spawn
}

public void Frame_RoundPrepare()
{
	if (g_Kind != InfectionKind_None)
	{
		Round_Prepare();
	}
}

/** Won, by us or by something else on the map. */
public void Round_OnWin(Event event, const char[] name, bool dontBroadcast)
{
	g_Phase = InfectionPhase_Over;
	s_iOver = 0;
	Round_ClearGoals();
}

public Action Round_Tick(Handle timer)
{
	bool people = false;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i))
		{
			continue;
		}
		people = people || !IsFakeClient(i);
		if (Inf_Plays(i))
		{
			Players_Tick(i);
		}
		else if (g_Role[i] != InfectionRole_None)
		{
			Players_SetRole(i, InfectionRole_None); // spectating: he comes back as anybody who joins
		}
	}
	s_iEmpty = people ? 0 : s_iEmpty + 1;
	if (s_iEmpty >= INF_EMPTY_SECONDS)
	{
		s_iEmpty = 0;
		RequestFrame(Frame_ControlEmpty); // not here: stopping ends this timer
		return Plugin_Continue;
	}
	Server_HoldMap();
	switch (g_Phase)
	{
		case InfectionPhase_Prepare: Round_TickPrepare();
		case InfectionPhase_Live: Round_TickLive();
		case InfectionPhase_Over:
		{
			if (++s_iOver >= ROUND_OVER_LIMIT)
			{
				Round_Prepare();
			}
		}
	}
	Hud_Draw();
	return Plugin_Continue;
}

public Action Round_Touch(Handle timer)
{
	if (g_Phase == InfectionPhase_Live)
	{
		Samples_Touch();
	}
	return Plugin_Continue;
}

/** Does the countdown run? Not while the map waits, sets up or has too few players. */
bool Round_IsReady()
{
	return GameRules_GetRoundState() == RoundState_RoundRunning && GameRules_GetProp("m_bInWaitingForPlayers") == 0
		&& GameRules_GetProp("m_bInSetup") == 0 && Inf_CountPlayers() >= RULES_MIN_PLAYERS;
}

static void Round_TickPrepare()
{
	if (!Round_IsReady())
	{
		g_iCountdown = INF_PREPARE_SECONDS;
		return;
	}
	if (--g_iCountdown <= 0)
	{
		Round_Begin();
	}
}

static void Round_Begin()
{
	int players = Inf_CountPlayers();
	int first = Rules_FirstInfected(players, g_cvRatio.IntValue);
	TitanSpots_ReadMap(); // the spawn rooms, for who stays in one
	g_iTimeLeft = g_cvRoundTime.IntValue;
	g_Phase = InfectionPhase_Live;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Inf_Plays(i) && Inf_IsHuman(i) && !IsPlayerAlive(i))
		{
			Players_Move(i, INF_TEAM_HUMANS); // nobody starts the round dead
		}
	}
	for (int i = 0; i < first; i++)
	{
		Round_PickFirst();
	}
	Inf_Sound(g_Kind == InfectionKind_Escape ? SOUND_PICK_ROBOT : SOUND_PICK_ZOMBIE);
	if (g_Kind == InfectionKind_Escape)
	{
		PrintToChatAll("%sThe robots are here! Stay alive until the way out opens.", TITAN_PLAIN);
	}
	else
	{
		PrintToChatAll("%sThe infection is here! Guard the scientists while they collect the samples.", TITAN_PLAIN);
		Samples_Start(players);
	}
}

/** One living human becomes one of the first infected; who was it before goes last. */
static void Round_PickFirst()
{
	int chosen = Round_RandomHuman(true);
	if (chosen == 0)
	{
		for (int i = 1; i <= MaxClients; i++)
		{
			g_bWasFirst[i] = false;
		}
		chosen = Round_RandomHuman(false);
	}
	if (chosen == 0)
	{
		return;
	}
	if (g_Role[chosen] == InfectionRole_Scientist)
	{
		Samples_Forget(chosen);
	}
	Players_Infect(chosen, true);
	Players_Move(chosen, INF_TEAM_INFECTED);
	PrintCenterText(chosen, "You are one of the first infected. Get the humans!");
}

static int Round_RandomHuman(bool fresh)
{
	int chosen = 0, seen = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Inf_IsLivingHuman(i) && !(fresh && g_bWasFirst[i]) && GetRandomInt(0, seen++) == 0)
		{
			chosen = i;
		}
	}
	return chosen;
}

static void Round_TickLive()
{
	g_iTimeLeft--;
	if (Inf_CountInfected() == 0 && Inf_CountHumans() > 1)
	{
		Round_PickFirst(); // they all left
	}
	if (g_Kind == InfectionKind_Infection)
	{
		Samples_Tick();
	}
	else
	{
		Evac_Tick();
	}
	Round_Judge();
}

public void Frame_RoundJudge()
{
	Round_Judge();
}

static void Round_Judge()
{
	if (g_Phase != InfectionPhase_Live)
	{
		return;
	}
	InfectionSide side = Rules_Judge(g_Kind, Inf_CountHumans(), g_iTimeLeft, g_iSamples, g_iSamplesNeeded, Evac_IsOpen(), Evac_Safe());
	if (side == InfectionSide_None)
	{
		return;
	}
	g_Phase = InfectionPhase_Over;
	s_iOver = 0;
	bool escape = g_Kind == InfectionKind_Escape;
	if (side == InfectionSide_Humans)
	{
		if (escape)
		{
			PrintToChatAll("%sThe humans got away!", TITAN_PLAIN);
		}
		else
		{
			PrintToChatAll("%sThe vaccine is ready: the humans win!", TITAN_PLAIN);
		}
	}
	else if (escape)
	{
		PrintToChatAll("%sNobody got away: the robots win!", TITAN_PLAIN);
	}
	else
	{
		PrintToChatAll("%sNo vaccine in time: the infected win!", TITAN_PLAIN);
	}
	Round_ClearGoals();
	Round_Win(side == InfectionSide_Humans ? INF_TEAM_HUMANS : INF_TEAM_INFECTED);
}

/** The game's own round win, so the round pays and the map resets as always. */
static void Round_Win(int team)
{
	int entity = CreateEntityByName("game_round_win");
	if (entity == -1)
	{
		return; // ROUND_OVER_LIMIT starts the next round
	}
	char number[4];
	IntToString(team, number, sizeof(number));
	DispatchKeyValue(entity, "TeamNum", number);
	DispatchKeyValue(entity, "force_map_reset", "1");
	DispatchSpawn(entity);
	SetVariantInt(team);
	AcceptEntityInput(entity, "SetTeam");
	AcceptEntityInput(entity, "RoundWin");
	RemoveEntity(entity);
}
