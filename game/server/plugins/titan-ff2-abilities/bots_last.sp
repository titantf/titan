// titan-ff2-abilities: bots are the boss only when no person wants to be (titantf/titan#7080).
//
// Freak Fortress 2 gives everybody 10 queue points after a round, bots too, and makes the one with the most the boss.
// So on a server that bots fill up, a person waits behind them. Here a bot's points stay below 0, and a person's never
// are, so every person in the queue comes first. Without one a bot is the boss.
//
//   titan_ff2_bots_last  1: on. 0, the default: Freak Fortress as it is

#define BOTS_LAST_LOOK 0.5 // seconds, far less than from the end of a round to the next setup
#define BOTS_LAST_POINTS -1

native int FF2_GetQueuePoints(int client);
native void FF2_SetQueuePoints(int client, int value);

ConVar g_cvBotsLast;

void BotsLast_Start()
{
	g_cvBotsLast = CreateConVar("titan_ff2_bots_last", "0", "1: a bot is the boss only when no person in the queue can be", _, true, 0.0, true, 1.0);
	CreateTimer(BOTS_LAST_LOOK, Timer_BotsLast, _, TIMER_REPEAT);
}

Action Timer_BotsLast(Handle timer)
{
	if (!g_cvBotsLast.BoolValue)
	{
		return Plugin_Continue;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsFakeClient(client) && FF2_GetQueuePoints(client) >= 0)
		{
			FF2_SetQueuePoints(client, BOTS_LAST_POINTS);
		}
	}
	return Plugin_Continue;
}
