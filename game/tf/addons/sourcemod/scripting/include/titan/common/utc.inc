// UTC date printing. Titan runs on one clock: every date a player is shown is
// UTC and says so. SourceMod's FormatTime() prints in the game box's own time
// zone, so a time formatted with it must never be labelled "UTC"; these stocks
// work the calendar out from the unix timestamp instead.
#if defined _titan_common_utc_included
 #endinput
#endif
#define _titan_common_utc_included

stock const char g_sTitanUtcMonths[][] =
{
	"January", "February", "March", "April", "May", "June",
	"July", "August", "September", "October", "November", "December"
};

/**
 * Calendar fields of a unix timestamp in UTC. `weekday`: 0 = Sunday.
 * Days-to-civil conversion after Howard Hinnant's public domain algorithm.
 */
stock void Titan_UtcParts(int timestamp, int &year, int &month, int &day, int &hour, int &minute, int &weekday)
{
	int days = timestamp / 86400;
	int rest = timestamp % 86400;
	if (rest < 0)
	{
		rest += 86400;
		days--;
	}
	hour = rest / 3600;
	minute = (rest % 3600) / 60;
	// 1 January 1970 was a Thursday.
	weekday = (days + 4) % 7;
	if (weekday < 0)
	{
		weekday += 7;
	}
	int z = days + 719468;
	int era = (z >= 0 ? z : z - 146096) / 146097;
	int doe = z - era * 146097;
	int yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
	int doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
	int mp = (5 * doy + 2) / 153;
	day = doy - (153 * mp + 2) / 5 + 1;
	month = mp < 10 ? mp + 3 : mp - 9;
	year = yoe + era * 400 + (month <= 2 ? 1 : 0);
}

/** 1796133900 → "1 December 2026". */
stock void Titan_FormatUtcDate(int timestamp, char[] out, int maxlen)
{
	int year, month, day, hour, minute, weekday;
	Titan_UtcParts(timestamp, year, month, day, hour, minute, weekday);
	Format(out, maxlen, "%d %s %d", day, g_sTitanUtcMonths[month - 1], year);
}

/** 1796133900 → "1 December 2026 14:05 UTC". */
stock void Titan_FormatUtcDateTime(int timestamp, char[] out, int maxlen)
{
	int year, month, day, hour, minute, weekday;
	Titan_UtcParts(timestamp, year, month, day, hour, minute, weekday);
	Format(out, maxlen, "%d %s %d %02d:%02d UTC", day, g_sTitanUtcMonths[month - 1], year, hour, minute);
}

/** 1796133900 → "1 Dec 14:05 UTC" (menus, where a line is short). */
stock void Titan_FormatUtcShort(int timestamp, char[] out, int maxlen)
{
	int year, month, day, hour, minute, weekday;
	Titan_UtcParts(timestamp, year, month, day, hour, minute, weekday);
	char name[4];
	strcopy(name, sizeof(name), g_sTitanUtcMonths[month - 1]);
	Format(out, maxlen, "%d %s %02d:%02d UTC", day, name, hour, minute);
}

/** 1796133900 → "1 Dec" (the UTC day; lists of dates under a heading that says UTC). */
stock void Titan_FormatUtcDay(int timestamp, char[] out, int maxlen)
{
	int year, month, day, hour, minute, weekday;
	Titan_UtcParts(timestamp, year, month, day, hour, minute, weekday);
	char name[4];
	strcopy(name, sizeof(name), g_sTitanUtcMonths[month - 1]);
	Format(out, maxlen, "%d %s", day, name);
}
