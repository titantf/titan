// ff2.sp: pcf_rounds, one round start after the other, for the scene ff2-round-starts (#5209).

#define ROUND_SECONDS 5

bool g_bRounds;
int g_iActive; // seconds this round runs

void Rounds_Init()
{
	RegServerCmd("pcf_rounds", Command_Rounds);
	HookEvent("teamplay_round_start", OnRoundStart, EventHookMode_PostNoCopy);
}

Action Command_Rounds(int args)
{
	char value[16];
	GetCmdArg(1, value, sizeof(value));
	g_bRounds = StringToInt(value) != 0;
	g_bPlay = false; // people may die again, and the boss plays as he likes
	g_iActive = 0;
	return Plugin_Handled;
}

void OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bRounds)
	{
		PrintToServer("PCS adds: a round starts, %d alive", Alive());
	}
}

void Rounds_Step(bool second)
{
	if (!g_bRounds || !second)
	{
		return;
	}
	g_iActive = RoundRuns() ? g_iActive + 1 : 0;
	if (g_iActive == ROUND_SECONDS)
	{
		NewRound();
	}
}
