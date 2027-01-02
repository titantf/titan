// titan-ff2-abilities: some rounds are boss vs boss, each team with a boss of its own (titantf/titan#7058).
//
// Freak Fortress 2 has the mode, but only for all rounds or for none: ff2_game_bvb, the bosses per team. It reads that
// value when a round is set up and again while the round runs. So the value is chosen between two rounds, from who is on
// the teams then, and stays as it is from the setup to the end of the round.
//
//   titan_ff2_bvb_always  with fewer people than this on the teams, every round is boss vs boss. 0: off
//   titan_ff2_bvb_chance  with that many or more, the chance of it, 0 to 1. 0: off
//   titan_ff2_bvb_bots    1: bots count as people, for the tests
//
// One person alone gets the round as it always was. Both are 0 unless the server sets them in
// cfg/sourcemod/titan-ff2-abilities.cfg, and then nothing here touches ff2_game_bvb.

#define BVB_LOOK 0.5 // seconds between two looks at who is on the teams

ConVar g_cvBvbAlways;
ConVar g_cvBvbChance;
ConVar g_cvBvbBots;
ConVar g_cvBvb; // ff2_game_bvb
bool g_bBvbOpen; // between two rounds, when the value may change
bool g_bBvbSet; // this plugin turned it on
float g_flBvbRoll; // of the next round, 0 to 1
char g_sBvbTeams[2][32]; // the names of RED and BLU in the other rounds: PLAYERS and BOSS

void Bvb_Start()
{
	g_cvBvbAlways = CreateConVar("titan_ff2_bvb_always", "0", "With fewer people than this on the teams, every Freak Fortress round is boss vs boss (0 = off)", _, true, 0.0);
	g_cvBvbChance = CreateConVar("titan_ff2_bvb_chance", "0", "The chance that a round with more people is boss vs boss, 0 to 1 (0 = off)", _, true, 0.0, true, 1.0);
	g_cvBvbBots = CreateConVar("titan_ff2_bvb_bots", "0", "1: bots count as people", _, true, 0.0, true, 1.0);
	// Not AutoExecConfig: FF2 loads this plugin while the map's settings run, and SourceMod does not read its file then.
	ServerCommand("exec sourcemod/titan-ff2-abilities.cfg");
	CreateTimer(BVB_LOOK, Timer_Bvb, _, TIMER_REPEAT);
}

void Bvb_End()
{
	if (g_bBvbSet)
	{
		Bvb_Set(0);
	}
}

/** Nothing of a round stands or runs: the next one is not set up yet. */
bool Bvb_BetweenRounds()
{
	if (GameRules_GetProp("m_bInWaitingForPlayers", 1) != 0)
	{
		return true;
	}
	RoundState state = GameRules_GetRoundState();
	return state != RoundState_Preround && state != RoundState_RoundRunning && state != RoundState_Stalemate;
}

Action Timer_Bvb(Handle timer)
{
	if (!Bvb_BetweenRounds())
	{
		g_bBvbOpen = false;
		return Plugin_Continue;
	}
	if (!g_bBvbOpen)
	{
		g_bBvbOpen = true;
		g_flBvbRoll = GetURandomFloat();
	}
	if (g_cvBvb == null)
	{
		g_cvBvb = FindConVar("ff2_game_bvb");
		if (g_cvBvb == null)
		{
			return Plugin_Continue;
		}
		g_cvBvb.Flags &= ~FCVAR_NOTIFY; // no line in chat for each change
	}
	bool on = Bvb_Wanted();
	if (on != g_cvBvb.BoolValue && (on || g_bBvbSet))
	{
		Bvb_Set(on ? 1 : 0);
	}
	return Plugin_Continue;
}

/** Turns it on or off for the next round. Both teams have a boss then, so none is called BOSS. */
void Bvb_Set(int bosses)
{
	static const char names[][] = { "mp_tournament_redteamname", "mp_tournament_blueteamname" };
	static const char plain[][] = { "RED", "BLU" };
	bool on = bosses > 0;
	g_cvBvb.IntValue = bosses;
	for (int i = 0; i < sizeof(names) && on != g_bBvbSet; i++)
	{
		ConVar name = FindConVar(names[i]);
		if (on)
		{
			name.GetString(g_sBvbTeams[i], sizeof(g_sBvbTeams[]));
			name.SetString(plain[i]);
		}
		else
		{
			name.SetString(g_sBvbTeams[i]);
		}
	}
	g_bBvbSet = on;
}

bool Bvb_Wanted()
{
	int always = g_cvBvbAlways.IntValue;
	float chance = g_cvBvbChance.FloatValue;
	if (always <= 0 && chance <= 0.0)
	{
		return false;
	}
	int people = Bvb_People();
	return people > 1 && (people < always || g_flBvbRoll < chance);
}

int Bvb_People()
{
	int people = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) > view_as<int>(TFTeam_Spectator)
			&& (!IsFakeClient(client) || g_cvBvbBots.BoolValue))
		{
			people++;
		}
	}
	return people;
}

void Bvb_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bBvbSet || GameRules_GetProp("m_bInWaitingForPlayers", 1) != 0)
	{
		return;
	}
	LogMessage("Boss vs boss with %d people on the teams", Bvb_People());
	PrintToChatAll("%sBoss vs boss! Each team has its own boss. Beat the other team.", TITAN_PLAIN);
}
