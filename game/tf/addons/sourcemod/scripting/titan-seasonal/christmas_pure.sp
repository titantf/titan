// titan-seasonal: the pure part of the Christmas Day event (titantf/titan#1611):
// when it is 25 December somewhere, and the letters' colours. Unix seconds and
// UTC only, as for the New Year (newyear_pure.sp, needed first). Included by
// titan-seasonal.sp and by tests/test-titan-seasonal.sp (`bun run game:test:sm`).

#define XM_TEXT        "Merry Christmas"
#define XM_LETTERS     14    // the letters of XM_TEXT, without its space
#define XM_FIRST_ZONE  14    // hours ahead of UTC where the 25th starts first (Kiritimati)
#define XM_LAST_ZONE   -12   // and where it ends last (Baker Island)
#define XM_PERIOD      40    // seconds for the colours to go red, green and back to red
#define XM_STEP        2     // seconds between two colour changes: each one goes to every player (#900)

static const int g_iXMRed[3] = { 255, 40, 40 };
static const int g_iXMGreen[3] = { 40, 220, 80 };

/** The 50 hours of `year` in which it is 25 December somewhere (`end` is the first second after). */
void XM_Window(int year, int &start, int &end)
{
	int day = NY_DaysFromCivil(year, 12, 25);
	start = day * 86400 - XM_FIRST_ZONE * 3600;
	end = (day + 1) * 86400 - XM_LAST_ZONE * 3600;
}

/** It is 25 December somewhere at `now`. */
bool XM_Active(int now)
{
	int start, end;
	XM_Window(NY_YearOf(now), start, end);
	return now >= start && now < end;
}

/** The window running at `now`, else the next one. */
void XM_NextWindow(int now, int &start, int &end)
{
	int year = NY_YearOf(now);
	XM_Window(year, start, end);
	if (now >= end)
	{
		XM_Window(year + 1, start, end);
	}
}

/**
 * The colour of a letter at `centre` (0 left .. 1 right) of the words, at
 * `now`: a wave from red to green and back that spans half its length across
 * the words and moves left to right, a step every XM_STEP seconds. Mixed as light, so the middle stays bright.
 */
void XM_LetterColor(int now, float centre, int rgb[3])
{
	int step = now % XM_PERIOD / XM_STEP * XM_STEP;
	float phase = centre * 0.5 - float(step) / float(XM_PERIOD);
	if (phase < 0.0)
	{
		phase += 1.0;
	}
	float green = phase < 0.5 ? phase * 2.0 : 2.0 - phase * 2.0;
	for (int i = 0; i < 3; i++)
	{
		float a = float(g_iXMRed[i]), b = float(g_iXMGreen[i]);
		rgb[i] = RoundToNearest(SquareRoot(a * a * (1.0 - green) + b * b * green));
	}
}
