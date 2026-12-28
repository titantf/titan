// Goal contracts in Slender Fortress (#1732): only the players in the round
// play one. RED there is the round, BLU is everyone who waits or was caught, so
// BLU, ghosts and proxies make no progress, are not counted for the goal and
// can't win. Who helped and was caught later keeps the reward. A map with one
// page a round gets no page contract, and a map without an exit no escape one.

#include <titan/slender-map>

/** Seconds between two "ignored" log lines of one player. */
#define SLENDER_LOG_GAP 30.0

/** Made progress in the goal contract that runs now. */
bool g_bHelped[MAXPLAYERS + 1];

static float s_flIgnored[MAXPLAYERS + 1];

/** Counts for a goal contract: everyone outside Slender, the players in the round there. */
bool SlenderGoal_Counts(int client)
{
	return !QL_IsSlender() || TitanSlender_InRound(client);
}

/**
 * Can the players in the round do this on this map? Pages need a map that has more
 * than one a round, an escape needs an exit (titan/slender-map.inc).
 */
bool SlenderGoal_FitsMap(const char[] code)
{
	if (!TitanSlender_GoalCode(code))
	{
		return false;
	}
	bool pageGoal = StrEqual(code, "sf_finditem");
	if (!pageGoal && !StrEqual(code, "sf_escape"))
	{
		return true;
	}
	int pages;
	bool escape = TitanSlender_MapGoals(pages);
	return pageGoal ? pages > 1 : escape;
}

/** Server log of what counted and what did not, in Slender only. */
void SlenderGoal_Log(int client, const char[] goal, int amount, bool counts)
{
	if (!QL_IsSlender())
	{
		return;
	}
	if (counts)
	{
		LogMessage("Goal contract in Slender: +%d for \"%s\" by a player in the round.", amount, goal);
		return;
	}
	if (GetGameTime() < s_flIgnored[client])
	{
		return;
	}
	s_flIgnored[client] = GetGameTime() + SLENDER_LOG_GAP;
	LogMessage("Goal contract in Slender: \"%s\" by a player who is not in the round (team %d) ignored.", goal, GetClientTeam(client));
}

void SlenderGoal_Forget(int client)
{
	g_bHelped[client] = false;
	s_flIgnored[client] = 0.0;
}

void SlenderGoal_Reset()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		SlenderGoal_Forget(client);
	}
}
