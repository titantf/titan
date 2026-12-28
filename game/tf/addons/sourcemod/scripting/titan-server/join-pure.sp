// titan-server: the team of a joining player in modes with a team of their own.
// No game natives here: tests/test-titan-server.sp tests it. Needs pure.sp first.

/**
 * The Hidden (#3843): BLU is the Hidden alone, so everybody else joins RED. On BLU the mode refuses
 * every class. 0 for modes without such a rule.
 */
int Join_ModeTeam(const char[] serverType)
{
	return StrContains(serverType, "The Hidden") != -1 ? JOIN_TEAM_RED : 0;
}
