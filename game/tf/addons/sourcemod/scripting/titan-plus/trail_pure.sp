// titan-plus: when the Titan+ trail behind a player has to be drawn again (#4889). trail.sp asks it each time the
// account is loaded or changed.
// No game calls here, so tests/test-titan-plus.sp can include it.

/**
 * True when the trail behind a player is not the one they should have. `drawn` is its type, 0 when there is none;
 * `wanted` is the saved type, 0 without Titan+. The colour of no trail does not count.
 */
bool Trail_Differs(int wanted, const char[] wantedColor, int drawn, const char[] drawnColor)
{
	return wanted != drawn || (wanted > 0 && !StrEqual(wantedColor, drawnColor, false));
}
