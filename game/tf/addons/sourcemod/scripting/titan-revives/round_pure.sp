// When a round takes revives (#4260), without engine calls so the tests can
// run it (tests/test-titan-revives.sp). Outside MvM nobody comes back once the
// round is decided or in Sudden Death, so a revive must not do it either.

/** `arena`: its rounds run in RoundState_Stalemate, as Sudden Death does elsewhere. MvM keeps TF2's own rules. */
bool Round_TakesRevives(RoundState state, bool mvm, bool arena)
{
	if (mvm)
	{
		return true;
	}
	if (state == RoundState_TeamWin || state == RoundState_GameOver)
	{
		return false;
	}
	return arena || state != RoundState_Stalemate;
}
