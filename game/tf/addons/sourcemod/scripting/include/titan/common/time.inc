// Shared time formatting stocks (ported from titan/stock/time.sp; buffers instead of array
// returns; "now" is passed in, use TitanAPI_Now()). FROZEN for domains (§10.1.1).
#if defined _titan_common_time_included
 #endinput
#endif
#define _titan_common_time_included

/** 3725.5 s → "01:02:05.5" (precision 0..3 decimals). */
stock void Titan_TimeToDigits(float seconds, int precision, char[] out, int maxlen)
{
	bool negative = seconds < 0.0;
	if (negative)
	{
		seconds = -seconds;
	}
	int hours = RoundToFloor(seconds / 3600.0);
	int minutes = RoundToFloor((seconds - hours * 3600.0) / 60.0);
	float rest = seconds - hours * 3600.0 - minutes * 60.0;
	char secs[16];
	switch (precision)
	{
		case 1: Format(secs, sizeof(secs), "%04.1f", rest);
		case 2: Format(secs, sizeof(secs), "%05.2f", rest);
		case 3: Format(secs, sizeof(secs), "%06.3f", rest);
		default: Format(secs, sizeof(secs), "%02d", RoundToFloor(rest));
	}
	if (hours > 0)
	{
		Format(out, maxlen, "%s%02d:%02d:%s", negative ? "-" : "", hours, minutes, secs);
	}
	else
	{
		Format(out, maxlen, "%s%02d:%s", negative ? "-" : "", minutes, secs);
	}
}

/** 90061 s → "1d 1h 1m" (seconds only below one hour). */
stock void Titan_DurationToString(int seconds, char[] out, int maxlen)
{
	if (seconds <= 0)
	{
		strcopy(out, maxlen, "0s");
		return;
	}
	int days = seconds / 86400;
	int hours = (seconds % 86400) / 3600;
	int minutes = (seconds % 3600) / 60;
	int secs = seconds % 60;
	out[0] = '\0';
	if (days > 0)
	{
		Format(out, maxlen, "%dd ", days);
	}
	if (hours > 0)
	{
		Format(out, maxlen, "%s%dh ", out, hours);
	}
	if (minutes > 0)
	{
		Format(out, maxlen, "%s%dm ", out, minutes);
	}
	if (days == 0 && hours == 0 && secs > 0)
	{
		Format(out, maxlen, "%s%ds", out, secs);
	}
	TrimString(out);
}

/** "5 mins ago" / "in 2 days" relative to `now` (legacy GetTimeAgo). */
stock void Titan_TimeAgo(int then, int now, char[] out, int maxlen)
{
	int diff = now - then;
	bool future = diff < 0;
	int d = future ? -diff : diff;
	char unit[8];
	int amount;
	if (d < 60)
	{
		amount = d;
		strcopy(unit, sizeof(unit), "sec");
	}
	else if (d < 3600)
	{
		amount = d / 60;
		strcopy(unit, sizeof(unit), "min");
	}
	else if (d < 86400)
	{
		amount = d / 3600;
		strcopy(unit, sizeof(unit), "hour");
	}
	else if (d < 604800)
	{
		amount = d / 86400;
		strcopy(unit, sizeof(unit), "day");
	}
	else if (d < 2419200)
	{
		amount = d / 604800;
		strcopy(unit, sizeof(unit), "week");
	}
	else if (d < 31536000)
	{
		amount = d / 2419200;
		strcopy(unit, sizeof(unit), "month");
	}
	else
	{
		FormatTime(out, maxlen, "%Y-%m-%d", then);
		return;
	}
	Format(out, maxlen, future ? "in %d %s%s" : "%d %s%s ago", amount, unit, amount == 1 ? "" : "s");
}
