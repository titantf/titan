// The minutes of `play_time` and `play_active` (playtime.sp). Pure: no players, no events (tests/test-titan-law-playtime.sp).

#define PLAYTIME_POINT_SECONDS 60

/** One part minute for each of these (Playtime_Pot). */
#define PLAYTIME_POTS 3

/**
 * One counted second for `userid` in a slot whose seconds belong to `owner`.
 * Returns true when it completes a minute (the seconds start again at 0).
 */
bool Playtime_Step(int userid, int &owner, int &seconds)
{
	if (owner != userid)
	{
		owner = userid;
		seconds = 0;
	}
	if (++seconds < PLAYTIME_POINT_SECONDS)
	{
		return false;
	}
	seconds = 0;
	return true;
}

/**
 * The part minute a second goes to. In the zombie modes a player is a human and a zombie in turn, and "Survive as a
 * Human" asks for one of them, alive: a minute is all of one side there (#5206). Everywhere else there is one.
 */
int Playtime_Pot(bool zombies, bool alive, int team)
{
	return zombies && alive ? (team == 2 ? 1 : 2) : 0;
}
