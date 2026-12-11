// titan-seasonal: the pure part of the holiday calendar: the Holiday enum, the
// bootstrap key of each holiday and what a forced `titan_force_holiday` value
// switches on. Included by titan-seasonal.sp before globals.sp, and by
// tests/test-titan-seasonal.sp, which runs these functions inside SourceMod
// (`bun run game:test:sm`). Needs <sourcemod> first.

enum Holiday
{
	Holiday_Lunar = 0,
	Holiday_Valentines,
	Holiday_AprilFools,
	Holiday_AprilFoolsPhase1,
	Holiday_RickMay,
	Holiday_Birthday,
	Holiday_Halloween,
	Holiday_HalloweenPhase1,
	Holiday_Christmas,
	Holiday_ChristmasPhase1,
	Holiday_ChristmasPhase2,
	Holiday_Count
}

static const char g_sHolidayKeys[][] =
{
	"lunar", "valentines", "aprilFools", "aprilFoolsPhase1", "rickMay", "birthday",
	"halloween", "halloweenPhase1", "christmas", "christmasPhase1", "christmasPhase2"
};

/** Bootstrap path `seasonal.active.<key>` of a holiday. */
void Holiday_ActivePath(Holiday holiday, char[] path, int maxlen)
{
	Format(path, maxlen, "seasonal.active.%s", g_sHolidayKeys[holiday]);
}

/**
 * Holidays switched on by a forced value (legacy TitanEvent, 1 to 11; call it
 * for `forced` >= 1 only). A phase forces its holiday and vice versa.
 */
void Holiday_ApplyForced(int forced, bool holidays[Holiday_Count])
{
	for (int i = 0; i < view_as<int>(Holiday_Count); i++)
	{
		holidays[i] = false;
	}
	Holiday h = view_as<Holiday>(forced - 1);
	if (forced <= view_as<int>(Holiday_Count))
	{
		holidays[h] = true;
	}
	// Legacy groups: a phase forces its holiday and vice versa.
	holidays[Holiday_AprilFools] = forced == 3 || forced == 4;
	holidays[Holiday_AprilFoolsPhase1] = forced == 3 || forced == 4;
	holidays[Holiday_Halloween] = forced == 7 || forced == 8;
	holidays[Holiday_HalloweenPhase1] = forced == 7 || forced == 8;
	bool christmas = forced >= 9 && forced <= 11;
	holidays[Holiday_Christmas] = christmas;
	holidays[Holiday_ChristmasPhase1] = christmas;
	holidays[Holiday_ChristmasPhase2] = christmas;
}
