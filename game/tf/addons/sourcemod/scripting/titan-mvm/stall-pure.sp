// titan-mvm: the pure part of the stall watch (#411), no game state: since when the wave counter is
// at 0 although it should not be. Included by stall.sp and by tests/test-titan-mvm-stall.sp on its own.
// Needs <sourcemod>.

/**
 * A player the game counts as ready to play (CTFPlayer::IsReadyToPlay): on a team and with a class
 * chosen. The first round of a map starts, and the mission is read, only once there is one.
 */
stock bool Stall_ReadyToPlay(int team, int wantedClass)
{
	return team > 1 && wantedClass > 0; // team 1: spectators, class 0: none chosen
}

/**
 * Since when the wave counter is wrongly at 0, -1.0 while it is not. `since`: the last answer.
 * `ready`: players ready to play. Without one 0 is right: the game has not read the mission yet.
 */
stock float Stall_ZeroSince(float since, float now, int wave, int ready)
{
	if (wave != 0 || ready <= 0)
	{
		return -1.0;
	}
	return since < 0.0 ? now : since;
}
