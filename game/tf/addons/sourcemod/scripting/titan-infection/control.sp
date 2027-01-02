// titan-infection: start, stop and the staff command.

public Action Command_Infection(int client, int args)
{
	char word[16];
	GetCmdArg(1, word, sizeof(word));
	if (StrEqual(word, "stop", false))
	{
		if (g_Kind == InfectionKind_None)
		{
			ReplyToCommand(client, "%sNo zombie mode runs.", TITAN_TAG_PLAIN);
			return Plugin_Handled;
		}
		Control_Stop(true);
		LogAction(client, -1, "\"%L\" stopped the zombie mode", client);
		PrintToChatAll("%sThe zombie mode is over. Back to the normal game!", TITAN_PLAIN);
		ReplyToCommand(client, "%sStopped, everything is as before.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	InfectionKind kind = Rules_ParseKind(word);
	if (kind == InfectionKind_None)
	{
		Control_Status(client);
		return Plugin_Handled;
	}
	if (g_Kind != InfectionKind_None)
	{
		ReplyToCommand(client, "%sA zombie mode runs already: sm_infection stop first.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char reason[96];
	if (!Control_Start(kind, reason, sizeof(reason)))
	{
		ReplyToCommand(client, "%sNot started: %s.", TITAN_TAG_PLAIN, reason);
		return Plugin_Handled;
	}
	LogAction(client, -1, "\"%L\" started %s", client, kind == InfectionKind_Escape ? INF_TYPE_ESCAPE : INF_TYPE_INFECTION);
	ReplyToCommand(client, "%sStarted. It runs until sm_infection stop or the end of the map.", TITAN_TAG_PLAIN);
	if (!Look_HasAttributes())
	{
		ReplyToCommand(client, "%stf2attributes is not loaded: the infected are no faster or tougher than others.", TITAN_TAG_PLAIN);
	}
	return Plugin_Handled;
}

static void Control_Status(int client)
{
	static const char phases[][] = { "off", "waiting for the first infected", "running", "round over" };
	if (g_Kind == InfectionKind_None)
	{
		char reason[96];
		if (Server_CanRun(reason, sizeof(reason)))
		{
			ReplyToCommand(client, "%sOff. It can run here: sm_infection <infection | escape>.", TITAN_TAG_PLAIN);
		}
		else
		{
			ReplyToCommand(client, "%sOff. It cannot run here: %s.", TITAN_TAG_PLAIN, reason);
		}
		return;
	}
	ReplyToCommand(client, "%s%s: %s, humans %d, infected %d, time left %d s.", TITAN_TAG_PLAIN,
		g_Kind == InfectionKind_Escape ? INF_TYPE_ESCAPE : INF_TYPE_INFECTION, phases[view_as<int>(g_Phase)],
		Inf_CountHumans(), Inf_CountInfected(), g_iTimeLeft);
}

static bool Control_Start(InfectionKind kind, char[] reason, int maxlen)
{
	if (!Server_CanRun(reason, maxlen))
	{
		return false;
	}
	if (!g_bSpotsRead)
	{
		TitanSpots_OnMapStart();
		g_bSpotsRead = true;
	}
	if (kind == InfectionKind_Infection && !Samples_CanPlace())
	{
		strcopy(reason, maxlen, "there is no place for the samples on this map");
		return false;
	}
	g_Kind = kind;
	if (kind == InfectionKind_Escape)
	{
		Look_Precache();
		Evac_Precache();
	}
	else
	{
		Samples_Precache();
	}
	Sounds_Start(kind);
	Hud_Start();
	Server_Apply(kind);
	Players_Hook();
	Round_Hook();
	Round_Prepare();
	return true;
}

/** Everything as before: from the command, when nobody is here, at the end of the map and when the plugin unloads. */
void Control_Stop(bool respawn)
{
	if (g_Kind == InfectionKind_None)
	{
		return;
	}
	Round_Unhook();
	Players_Unhook();
	Sounds_Stop();
	Round_ClearGoals();
	Hud_Stop();
	g_Phase = InfectionPhase_Off;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i))
		{
			Players_SetRole(i, InfectionRole_None); // takes the look and the attributes off
		}
		g_bWasFirst[i] = false;
	}
	g_Kind = InfectionKind_None;
	g_iTimeLeft = 0;
	if (respawn)
	{
		Control_Split();
	}
	Server_ReleaseMap(respawn);
	Server_Restore();
}

/** Two even teams again, everybody in his spawn with his weapons back. */
static void Control_Split()
{
	int team = GetRandomInt(INF_TEAM_HUMANS, INF_TEAM_INFECTED);
	for (int people = 0; people < 2; people++) // bots first, then players: both even
	{
		for (int i = 1; i <= MaxClients; i++)
		{
			if (Inf_Plays(i) && IsFakeClient(i) == (people == 0))
			{
				Players_Move(i, team);
				team = team == INF_TEAM_HUMANS ? INF_TEAM_INFECTED : INF_TEAM_HUMANS;
			}
		}
	}
}

public void Frame_ControlEmpty()
{
	if (g_Kind != InfectionKind_None)
	{
		LogMessage("Nobody is here: the zombie mode ends");
		Control_Stop(true);
	}
}
