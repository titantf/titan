// titan-ff2-abilities: a boss who presses nothing in the first 15 seconds of a round is slain, so that nobody waits for
// them. The rule of the old afkff2bossslayer (2017, no source), which failed when that boss left the server first
// (titantf/titan#5304). titan-players benches AFK players too, but only after about a minute.

#define AFK_BOSS_SECONDS 15

bool g_bAfkBoss[MAXPLAYERS + 1]; // a boss who has pressed nothing since the round started
int g_iAfkRound; // a timer of an older round does nothing

void AfkBoss_Clear()
{
	g_iAfkRound++;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bAfkBoss[client] = false;
	}
}

void AfkBoss_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	AfkBoss_Clear();
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bAfkBoss[client] = IsClientInGame(client) && !IsFakeClient(client) && IsPlayerAlive(client)
			&& FF2R_GetBossData(client) != null;
	}
	CreateTimer(float(AFK_BOSS_SECONDS), Timer_AfkBoss, g_iAfkRound, TIMER_FLAG_NO_MAPCHANGE);
}

Action Timer_AfkBoss(Handle timer, int round)
{
	if (round != g_iAfkRound)
	{
		return Plugin_Stop;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bAfkBoss[client])
		{
			continue;
		}
		g_bAfkBoss[client] = false;
		if (IsClientInGame(client) && IsPlayerAlive(client) && FF2R_GetBossData(client) != null)
		{
			LogMessage("AFK boss: %L pressed nothing for %d seconds and is slain", client, AFK_BOSS_SECONDS);
			PrintToChatAll("\x01%sThe boss was AFK for %d seconds and is out.", TITAN_TAG_TEXT_COLOR, AFK_BOSS_SECONDS);
			ForcePlayerSuicide(client);
		}
	}
	return Plugin_Stop;
}
