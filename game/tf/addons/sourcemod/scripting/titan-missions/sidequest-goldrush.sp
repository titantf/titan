// titan-missions: the gold rush race (#941 item 4). Australium bars (TF2's
// gold ingot model, the stock map prop: there is no stock Australium bar
// model) lie at free nav spots fair to both teams (titan/spots.inc, never a
// spawn room or an objective), with a gold outline and a marker each. A RED
// or BLU player who walks over one takes it for the team; it comes back at
// a new spot SQ_GOLD_RESPAWN seconds later. 3 bars are out with few players,
// one more for every 4 humans, at most SQ_PICKUP_MAX (8). When the clock
// (titan_sidequests_goldrush_seconds, 60 s) runs out the team with more bars
// wins; a tie or no bar fails (sidequest-race.sp).

#define SQ_GOLD_RESPAWN 3.0

bool SideQuestGoldrush_Setup(char[] why, int maxlen)
{
	int want = SideQuest_PickupCount(SideQuest_CountPlaying(), 3, 4, SQ_PICKUP_MAX);
	if (SideQuestPickups_Begin(g_sSqGoldModel, SQ_GOLD_SOUND, want, SQ_GOLD_RESPAWN) < 2)
	{
		strcopy(why, maxlen, "not enough free spots for the gold bars on this map");
		return false;
	}
	SideQuestPickups_Schedule(SQ_GOLD_RESPAWN, 0.0); // a bar that could not be made is tried again
	strcopy(g_sSqGoal, SQ_GOAL_LEN, "Grab more Australium bars than the other team");
	return true;
}

int SideQuestGoldrush_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	SideQuestPickups_Due(false);
	char score[40];
	SideQuestRace_Score(score, sizeof(score));
	int out = SideQuestPickups_Live();
	FormatEx(status, maxlen, "%s, %d bar%s out", score, out, out == 1 ? "" : "s");
	int red = RoundToFloor(g_flSqRaceScore[SQ_TEAM_RED]);
	int blu = RoundToFloor(g_flSqRaceScore[SQ_TEAM_BLU]);
	int end = SideQuest_CountRaceEnd(red, blu, -1, timeUp);
	if (end == 0)
	{
		return 0;
	}
	return SideQuestRace_Decide(end > 0 ? end : 0, why, whyLen);
}

void SideQuestGoldrush_Markers()
{
	SideQuestPickups_Markers("Gold bar");
}
