// titan-missions: the hot zone race (#941 item 6, king of the hill as a side
// quest). A temporary hill opens at a free nav spot fair to both teams
// (titan/spots.inc through SideQuestZone_Find): a ring on the ground and a
// marker with both scores. For the whole clock (titan_sidequests_hotzone_seconds,
// 90 s) the team standing in it alone scores its time; contested or empty
// time counts for nobody. When the clock runs out the team that held it
// longest wins; a tie or no score fails (sidequest-race.sp).

bool SideQuestHotzone_Setup(char[] why, int maxlen)
{
	float spot[3];
	if (!SideQuestZone_Find(spot, 0))
	{
		strcopy(why, maxlen, "no free spot on this map");
		return false;
	}
	SideQuestZone_Set(spot);
	strcopy(g_sSqGoal, SQ_GOAL_LEN, "Hold the hot zone longer than the other team");
	return true;
}

int SideQuestHotzone_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	int red;
	int blu;
	SideQuestZone_CountTeams(red, blu);
	int holder = SideQuest_RaceHolder(red, blu);
	if (holder != 0)
	{
		g_flSqRaceScore[holder] += SQ_TICK;
	}
	SideQuestZone_RingFor(holder, red > 0 && blu > 0);
	SideQuestPoint_Tick(holder, red > 0 && blu > 0);
	SideQuestRace_Status(red, blu, "", status, maxlen);
	if (!timeUp)
	{
		return 0;
	}
	return SideQuestRace_Decide(SideQuest_RaceWinner(g_flSqRaceScore[SQ_TEAM_RED], g_flSqRaceScore[SQ_TEAM_BLU]), why, whyLen);
}
