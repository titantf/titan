// titan-supply: the pure part of how often supplies come (rate.sp, #381):
// percents of the normal rate, the item box odds and the wait that runs faster
// while an event is on. Included by titan-supply.sp before globals.sp and by
// tests/test-titan-supply.sp. Needs nothing.

#define RATE_NORMAL 100
#define RATE_MOST 500          // five times as often: more would put supplies on top of each other
#define ITEMBOX_ODDS 30        // an item box roll wins a spot 1 in 30 at the normal rate
#define ITEMBOX_SPOTS 3        // saved item box spots; a roll wins at most one of them

/** The percent of an effect: 0 (it does not run) is the normal rate, and never more than RATE_MOST. */
int Rate_Percent(int effect)
{
	if (effect <= 0)
	{
		return RATE_NORMAL;
	}
	return effect > RATE_MOST ? RATE_MOST : effect;
}

/** Two effects on the same thing: 150 at the weekend times 200 of an event is 300. */
int Rate_Both(int first, int second)
{
	return Rate_Percent(first) * Rate_Percent(second) / RATE_NORMAL;
}

/** One in how many rolls wins one certain item box spot: 30 at 100 percent, 20 at 150. */
int Rate_ItemBoxOdds(int percent)
{
	int odds = percent > 0 ? ITEMBOX_ODDS * RATE_NORMAL / percent : ITEMBOX_ODDS;
	return odds < ITEMBOX_SPOTS ? ITEMBOX_SPOTS : odds;
}

/**
 * When the next supply drop of the server's boost level comes (#6311), in unix time; 0 without
 * one. `next` is the time from before: it stays, and only a wait longer than a whole one (more
 * drops an hour now, or a clock that was set back) gets shorter.
 */
int Rate_BoostNext(int next, int now, int perHour)
{
	if (perHour <= 0)
	{
		return 0;
	}
	int latest = now + 3600 / perHour;
	return next <= 0 || next > latest ? latest : next;
}

/** The wait after `seconds` more at `percent`: at 200 it is over in half the time. */
float Rate_Advance(float waited, float seconds, int percent)
{
	return waited + seconds * float(percent) / float(RATE_NORMAL);
}
