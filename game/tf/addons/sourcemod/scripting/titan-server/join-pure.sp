// titan-server: the team of a joining player in modes with a team of their own.
// No game natives here: tests/test-titan-server.sp and, for the party,
// tests/test-titan-server-party.sp test it. Needs pure.sp first.

/**
 * The Hidden (#3843): BLU is the Hidden alone, so everybody else joins RED. On BLU the mode refuses
 * every class. 0 for modes without such a rule.
 */
int Join_ModeTeam(const char[] serverType)
{
	return StrContains(serverType, "The Hidden") != -1 ? JOIN_TEAM_RED : 0;
}

/**
 * One more player on `team` keeps the teams within mp_teams_unbalance_limit, as TF2 counts it:
 * at most `limit` players more than the other team. 0 = the server has no limit.
 */
bool Join_StaysInLimit(int team, int red, int blue, int limit)
{
	int more = team == JOIN_TEAM_RED ? red - blue : blue - red;
	return limit <= 0 || more + 1 <= limit;
}

/**
 * The team of the joining player's party (#4954): the one with more of its members. 0 = no such team,
 * or it would get too big; the smaller team is right then.
 *
 * @param partyRed   Members of the party on RED; partyBlue on BLU.
 * @param red        Players on RED without bots; blue on BLU.
 * @param allRed     The same with the bots, which TF2 counts too; allBlue on BLU.
 * @param limit      mp_teams_unbalance_limit.
 */
int Join_PartyTeam(int partyRed, int partyBlue, int red, int blue, int allRed, int allBlue, int limit)
{
	if (partyRed == partyBlue)
	{
		return 0;
	}
	int team = partyRed > partyBlue ? JOIN_TEAM_RED : JOIN_TEAM_BLUE;
	return Join_StaysInLimit(team, red, blue, limit) && Join_StaysInLimit(team, allRed, allBlue, limit) ? team : 0;
}
