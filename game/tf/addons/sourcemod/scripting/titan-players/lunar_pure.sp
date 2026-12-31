// titan-players: the days of Lunar New Year, for !today and !events (#5147).
// The same days as the Red Packet and the seasonal events page have
// (packages/contracts/src/lunar-new-year.ts); scripts/game/lunar-days.test.ts
// compares the two. Pure: no clock, no cvars. Tested in tests/players-events.sp.

#define LUNAR_DAYS 15
/** Under "Upcoming" for the half month before. */
#define LUNAR_SOON_DAYS 16

/** Year, month and day of New Year's Day. Always ends before March, so leap years do not matter. */
static const int g_iLunarDays[][] =
{
	{ 2027, 2, 6 },
	{ 2028, 1, 26 },
	{ 2029, 2, 13 },
	{ 2030, 2, 3 }
};

/** Day of the year (1 January is 1) for January and February; 100 from March on. */
stock int Lunar_DayOfYear(int month, int day)
{
	return month == 1 ? day : month == 2 ? 31 + day : 100;
}

/** Day of the year on which the festival of `year` starts, 0 for a year without a date. */
stock int Lunar_FirstDay(int year)
{
	for (int i = 0; i < sizeof(g_iLunarDays); i++)
	{
		if (g_iLunarDays[i][0] == year)
		{
			return Lunar_DayOfYear(g_iLunarDays[i][1], g_iLunarDays[i][2]);
		}
	}
	return 0;
}

stock bool Lunar_IsActive(int year, int month, int day)
{
	int first = Lunar_FirstDay(year);
	int today = Lunar_DayOfYear(month, day);
	return first > 0 && today >= first && today < first + LUNAR_DAYS;
}

stock bool Lunar_IsUpcoming(int year, int month, int day)
{
	int first = Lunar_FirstDay(year);
	int today = Lunar_DayOfYear(month, day);
	return first > 0 && today < first && today >= first - LUNAR_SOON_DAYS;
}

/** "6 - 20 Feb" or "26 Jan - 9 Feb": this year's days, or next year's once they are over. */
stock void Lunar_Dates(int year, int month, int day, char[] out, int maxlen)
{
	int first = Lunar_FirstDay(year);
	if (first == 0 || Lunar_DayOfYear(month, day) >= first + LUNAR_DAYS)
	{
		first = Lunar_FirstDay(year + 1);
	}
	if (first == 0)
	{
		strcopy(out, maxlen, "January or February");
		return;
	}
	int last = first + LUNAR_DAYS - 1;
	if (first > 31)
	{
		Format(out, maxlen, "%d - %d Feb", first - 31, last - 31);
	}
	else if (last > 31)
	{
		Format(out, maxlen, "%d Jan - %d Feb", first, last - 31);
	}
	else
	{
		Format(out, maxlen, "%d - %d Jan", first, last);
	}
}
