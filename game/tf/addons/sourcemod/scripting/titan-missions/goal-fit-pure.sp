// titan-missions: which goal contracts need something that only some MvM missions have (#4444).
// Pure text, no game state: included by titan-missions.sp and by tests/test-titan-missions-goalfit.sp.

#define GOALFIT_ANY -1   // nothing special

/** What a goal needs of the mission (TITAN_LEFT_*), from its law code and its rule as JSON. */
int GoalFit_Needs(const char[] code, const char[] filter)
{
	if (StrEqual(code, "destroy_tank"))
	{
		return TITAN_LEFT_TANKS;
	}
	if (StrEqual(code, "damage_tank"))
	{
		return TITAN_LEFT_TANK_HEALTH;
	}
	if (!StrEqual(code, "kill"))
	{
		return GOALFIT_ANY;
	}
	if (StrContains(filter, "Sentry Buster", false) != -1)
	{
		return TITAN_LEFT_BUSTERS;
	}
	bool giant = StrContains(filter, "\"giant\":true") != -1 || StrContains(filter, "\"giant\": true") != -1;
	return giant ? TITAN_LEFT_GIANTS : GOALFIT_ANY;
}

/** A rule as JSON that asks for nothing more. */
bool GoalFit_NoFilter(const char[] filter)
{
	return filter[0] == '\0' || StrEqual(filter, "{}") || StrEqual(filter, "null");
}

/** A goal a Machine Attacks map can give (#7009): it has no bomb to stop, few or no Tanks and Sentry Busters, and
 *  its only wave is the whole story. */
bool GoalFit_Story(const char[] code)
{
	return StrContains(code, "bomb") == -1 && StrContains(code, "tank") == -1 && StrContains(code, "wave") == -1
		&& StrContains(code, "sentrybuster") == -1;
}

/** How many a goal needs of something that counts once for each player of the team, as a destroyed tank does. */
int GoalFit_Shared(int goal, int humans)
{
	return humans > 1 ? (goal + humans - 1) / humans : goal;
}

/** Can a mission with `left` of it give `goal`? */
bool GoalFit_Enough(int left, int goal)
{
	return left != TITAN_LEFT_UNKNOWN && left >= goal;
}

/** Why it can't, for the server log. */
void GoalFit_Why(int what, int left, int goal, char[] out, int maxlen)
{
	static const char names[][] = { "giants", "tanks", "tank health", "Sentry Busters" }; // TITAN_LEFT_*
	if (left == TITAN_LEFT_UNKNOWN)
	{
		FormatEx(out, maxlen, "the waves of this mission can not be read, so nobody knows its %s", names[what]);
		return;
	}
	FormatEx(out, maxlen, "the waves still to come have %d %s, a full team needs %d", left, names[what], goal);
}
