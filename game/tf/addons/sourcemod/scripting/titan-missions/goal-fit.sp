// titan-missions: a random goal contract asks only for what the MvM mission still has (#4444): giants,
// tanks and Sentry Busters. titan-mvm counts them (titan/mission-left.inc). Staff may start any goal.

/** Can the rest of the mission give this goal? True off MvM. Else `why` has the reason for the log. */
bool GoalFit_Mission(MissionDef def, bool scoring, char[] why, int maxlen)
{
	int what = GoalFit_Needs(def.code, def.filter);
	if (what == GOALFIT_ANY || !Titan_IsMvM())
	{
		return true;
	}
	// Playing to a score takes anything that comes at all: the other goals help.
	int humans = GoalFit_Humans();
	int goal = scoring ? 1 : TitanMission_Goal(def.points, humans);
	if (what == TITAN_LEFT_TANKS && GoalFit_NoFilter(def.filter))
	{
		goal = GoalFit_Shared(goal, humans); // #6425
	}
	int left = Titan_MissionLeft(what, MISSION_TIME);
	if (GoalFit_Enough(left, goal))
	{
		return true;
	}
	GoalFit_Why(what, left, goal, why, maxlen);
	return false;
}

/** The players of a full team: the goal goes up when more join, and has to be possible then too. */
static int GoalFit_Humans()
{
	int humans = Scale_CountTeamHumans();
	ConVar size = FindConVar("tf_mvm_defenders_team_size");
	return size != null && size.IntValue > humans ? size.IntValue : humans;
}
