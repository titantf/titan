// pets_tf2: the numbers of stray pets (titantf/titan#3610): how near a player must be, and the seconds of play that
// the website is told. Only numbers in here, no game calls: scripts/game/pets-strays.test.ts runs this file as it is.

#define STRAY_ROW "stray" // the row "Stray Pets" of the list of a player's own pets (own-menu.sp)

#define STRAY_REACH 130.0  // units from the feet of a player to a stray they can feed
#define STRAY_WIDE 80.0    // a big one can be fed from this much further at most
#define STRAY_UP 90.0      // units it may be above or below them
#define STRAY_CLOSE 40.0   // nearer than this they need not look at it
#define STRAY_AIM 0.6      // else it must be in front of them: the cosine of the angle
#define STRAY_AWAY 3.0     // times the reach: so far they may step back while the menu is open
#define STRAY_NEAR 600.0   // units at which a player reads its marker and hears that it is hungry
#define STRAY_SECONDS_MAX 36000 // most seconds of play in one question

/** Units between two places, without their height. */
stock float Stray_Flat(const float a[3], const float b[3])
{
	float x = b[0] - a[0], y = b[1] - a[1];
	return SquareRoot(x * x + y * y);
}

/** Both are on the same floor and at most `far` units apart. */
stock bool Stray_Near(const float feet[3], const float at[3], float far)
{
	return Stray_Flat(feet, at) <= far && FloatAbs(at[2] - feet[2]) <= STRAY_UP;
}

/** How much further away a stray that reaches `reach` units from its middle can be fed. */
stock float Stray_Wide(float reach)
{
	return reach > STRAY_WIDE ? STRAY_WIDE : reach;
}

/** A player with their feet here, who looks in the direction `yaw` (degrees), can feed the stray at `at`. */
stock bool Stray_Reaches(const float feet[3], float yaw, const float at[3], float wide)
{
	if (!Stray_Near(feet, at, STRAY_REACH + wide))
		return false;
	float away = Stray_Flat(feet, at);
	if (away <= STRAY_CLOSE)
		return true;
	float turn = yaw * 0.0174533;
	return ((at[0] - feet[0]) * Cosine(turn) + (at[1] - feet[1]) * Sine(turn)) / away >= STRAY_AIM;
}

/** The seconds of play after `more` of them; those of a very long wait do not all count. */
stock int Stray_Seconds(int seconds, int more)
{
	int total = seconds + more;
	return total > STRAY_SECONDS_MAX ? STRAY_SECONDS_MAX : total;
}
