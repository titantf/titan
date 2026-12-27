// titan-mvm: the pure parts of the mission rating (#1483): TF2's credit grades, the stars of a time
// and the texts for them. The website gives a finished mission its stars, grade and bonus XP; the
// limits here must be those of MVM_RATING.gradeFrom in packages/game-contract (mvm-rating.ts).
// Included by titan-mvm.sp and by tests/test-titan-mvm-rating.sp on its own, after times-pure.sp
// (Times_Clock, Times_Text). Times are in milliseconds, the limits of the stars in seconds. Needs <sourcemod>.

/** Star times of a mission: the slowest seconds that still get 5, 4, 3 and 2 stars. */
#define RATING_TIMES 4

/** Bytes of five stars of 3 bytes each, and the end mark. */
#define RATING_STARS_LEN 16

/**
 * The grade for the credits picked up, with the limits of TF2's own end-of-wave screen
 * (RatingScoreUpdate in tf_hud_mann_vs_machine_status.cpp). False when nothing dropped.
 */
bool Rating_Grade(int acquired, int dropped, char[] out, int maxlen)
{
	static const char grades[][] = { "A+", "A", "B", "C", "D" };
	static const float from[] = { 1.0, 0.9, 0.8, 0.7, 0.6 };
	out[0] = '\0';
	if (dropped <= 0)
	{
		return false;
	}
	if (acquired > dropped)
	{
		acquired = dropped; // as TF2: more than what dropped never counts
	}
	float share = float(acquired) / float(dropped);
	for (int i = 0; i < sizeof(from); i++)
	{
		if (share >= from[i])
		{
			strcopy(out, maxlen, grades[i]);
			return true;
		}
	}
	strcopy(out, maxlen, "F");
	return true;
}

/** "A+, all of them picked up", "B, 85% picked up"; 99.9% is still 99%. */
void Rating_CreditText(int acquired, int dropped, char[] out, int maxlen)
{
	char grade[4];
	if (!Rating_Grade(acquired, dropped, grade, sizeof(grade)))
	{
		strcopy(out, maxlen, "none dropped");
		return;
	}
	if (acquired >= dropped)
	{
		FormatEx(out, maxlen, "%s, all of them picked up", grade);
		return;
	}
	FormatEx(out, maxlen, "%s, %d%% picked up", grade, RoundToFloor(float(acquired) * 100.0 / float(dropped)));
}

/** The stars of a time: any clear gets one. */
int Rating_Stars(int ms, const int times[RATING_TIMES])
{
	for (int i = 0; i < RATING_TIMES; i++)
	{
		if (ms <= times[i] * 1000)
		{
			return 5 - i;
		}
	}
	return 1;
}

/**
 * "★★★★" for 4 stars (#1764). No ☆ for the lost ones: the panel's font (Verdana) has no such letter, so
 * what a player sees would depend on their PC. `out` holds RATING_STARS_LEN bytes.
 */
void Rating_StarText(int stars, char[] out, int maxlen)
{
	out[0] = '\0';
	for (int i = 0; i < stars && i < 5; i++)
	{
		StrCat(out, maxlen, "★");
	}
}

/** "★★★★★ 36:00" for a run that is at `ms`: its stars and the last second it keeps them. One star has no limit. */
void Rating_NextText(int ms, const int times[RATING_TIMES], char[] out, int maxlen)
{
	int stars = Rating_Stars(ms, times);
	Rating_StarText(stars, out, maxlen);
	if (stars > 1)
	{
		char clock[16];
		Times_Clock(times[5 - stars], clock, sizeof(clock));
		Format(out, maxlen, "%s %s", out, clock);
	}
}

/** "★★★★★ 36:00, ★★★★ 45:00, ★★★ 54:00, ★★ 1:12:00". */
void Rating_TimesText(const int times[RATING_TIMES], char[] out, int maxlen)
{
	out[0] = '\0';
	char clock[16], stars[RATING_STARS_LEN];
	for (int i = 0; i < RATING_TIMES; i++)
	{
		Times_Clock(times[i], clock, sizeof(clock));
		Rating_StarText(5 - i, stars, sizeof(stars));
		Format(out, maxlen, "%s%s%s %s", out, i == 0 ? "" : ", ", stars, clock);
	}
}

/**
 * What a player should know before a wave: "★★★★★ 2:35, your best 2:50.120, best of all 2:31.004 by
 * Name": the limit in seconds, the best times as times-pure.sp has them. One of 0 is not known; false
 * when there is nothing to say.
 */
bool Rating_WaveText(int limit, int own, int best, const char[] holder, char[] out, int maxlen)
{
	char clock[TIMES_LEN];
	out[0] = '\0';
	if (limit > 0)
	{
		Times_Clock(limit, clock, sizeof(clock));
		FormatEx(out, maxlen, "★★★★★ %s", clock);
	}
	if (own > 0)
	{
		Times_Text(own, clock, sizeof(clock));
		Format(out, maxlen, "%s%syour best %s", out, out[0] == '\0' ? "" : ", ", clock);
	}
	if (best > 0)
	{
		Times_Text(best, clock, sizeof(clock));
		Format(out, maxlen, "%s%sbest of all %s%s%s", out, out[0] == '\0' ? "" : ", ", clock, holder[0] == '\0' ? "" : " by ", holder);
	}
	return out[0] != '\0';
}

/** `percent` of the mission XP for `won` of `total` waves, at least 1. */
int Rating_JumpShare(int percent, int won, int total)
{
	if (won >= total)
	{
		return percent;
	}
	int share = percent * won / total;
	return share < 1 ? 1 : share;
}
