// titan-missions: the start and end reports of the kinds of sidequest-*.sp
// (#865, #1251), sent as every team contract is (contract.sp). A race (#941)
// starts as team "both" and ends as the winning team, or "both" when it fails.

/** "red" or "blue", "both" for a race nobody has won and for a co-op boss contract (#1274). */
static void SideQuestApi_Team(bool won, char[] out, int maxlen)
{
	if (g_bSqCoop || (g_bSqRace && !won))
	{
		strcopy(out, maxlen, "both");
		return;
	}
	Mission_TeamName(g_iSqTeam, out, maxlen);
}

void SideQuestApi_Start()
{
	char team[8];
	SideQuestApi_Team(false, team, sizeof(team));
	Contract_SendStart(g_sSqKindIds[g_iSqKind], g_sSqRunKey, team, g_sSqGoal, g_iSqStartedAt, g_iSqSeconds);
}

/** The end: the server pays `contributors` (clients) when `won`. */
void SideQuestApi_Complete(bool won, const int[] contributors, int count)
{
	char team[8];
	SideQuestApi_Team(won, team, sizeof(team));
	Contract_SendEnd(g_sSqKindIds[g_iSqKind], g_sSqRunKey, team, won, g_iSqStartedAt, contributors, count);
}
