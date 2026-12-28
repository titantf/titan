// Times of a run (titantf/titan#1443, #1653, #4164), for every plugin with a run timer: MvM and
// Deathrun now, jump, surf and bhop maps later. The text of a time, how far it is from a best one, and
// the lines PR and WR of the side panel. No game state: tests include it on its own. What draws the
// clock on the screen is titan/run-clock.inc. Needs <sourcemod>.
//
// A time is one whole number: its milliseconds, 0 for none. Times from before the milliseconds are
// known in whole seconds only: they carry TIMES_WHOLE and are shown as they were saved, "21:34".
#if defined _titan_run_times_included
 #endinput
#endif
#define _titan_run_times_included

/** A time that was saved in whole seconds. */
#define TIMES_WHOLE (1 << 30)

/** Room for a time: "11:58:20.123". */
#define TIMES_LEN 16

/** Lines of the side panel, one bit per setting of the account. */
#define TIMER_SHOW_PR    1  // mvmTimesPr
#define TIMER_SHOW_WR    2  // mvmTimesWr
#define TIMER_SHOW_STARS 4  // mvmTimesStars

#define TIMER_PANEL_GAP " \n"  // a blank line: titan-hud ends its blocks with the same one

#define TIMER_NAME_MAX 20   // bytes of a record holder's name that are shown
#define TIMER_LINE_MAX 46   // bytes of a record line: a holder that does not fit is left out

/** 62 is "1:02", 3725 is "1:02:05". */
stock void Times_Clock(int seconds, char[] out, int maxlen)
{
	if (seconds < 0)
	{
		seconds = 0;
	}
	if (seconds >= 3600)
	{
		FormatEx(out, maxlen, "%d:%02d:%02d", seconds / 3600, (seconds / 60) % 60, seconds % 60);
		return;
	}
	FormatEx(out, maxlen, "%d:%02d", seconds / 60, seconds % 60);
}

/** A time that was saved in whole seconds, 0 for none. */
stock int Times_Whole(int seconds)
{
	return seconds > 0 ? (seconds * 1000) | TIMES_WHOLE : 0;
}

stock bool Times_IsWhole(int time)
{
	return (time & TIMES_WHOLE) != 0;
}

/** The milliseconds of a time, to compare it. */
stock int Times_Ms(int time)
{
	return time & ~TIMES_WHOLE;
}

/** 62345 is "1:02.345", 3725004 is "1:02:05.004"; a time in whole seconds "1:02". */
stock void Times_Text(int time, char[] out, int maxlen)
{
	// A negative number has the bit of TIMES_WHOLE set too.
	time = time < 0 ? 0 : time;
	int ms = Times_Ms(time);
	Times_Clock(ms / 1000, out, maxlen);
	if (!Times_IsWhole(time))
	{
		Format(out, maxlen, "%s.%03d", out, ms % 1000);
	}
}

/** How far a time is from a best one. In whole seconds, rounded down, when the best one is: no made-up milliseconds. */
stock int Times_Apart(int time, int best)
{
	int apart = Times_Ms(time) - Times_Ms(best);
	if (apart < 0)
	{
		apart = -apart;
	}
	return Times_IsWhole(time) || Times_IsWhole(best) ? Times_Whole(apart / 1000) : apart;
}

/** Seconds and milliseconds of game ticks: exact however long the server is up. */
stock int Times_TicksToMs(int ticks, float interval)
{
	return ticks > 0 ? RoundFloat(float(ticks) * interval * 1000.0) : 0;
}

/** "0:04.250 faster" for a final time against the player's best. */
stock void Timer_AgainstText(int ms, int best, char[] out, int maxlen)
{
	if (best <= 0)
	{
		strcopy(out, maxlen, "first time");
		return;
	}
	int distance = Times_Apart(ms, best);
	if (Times_Ms(distance) == 0)
	{
		strcopy(out, maxlen, "same time");
		return;
	}
	char apart[TIMES_LEN];
	Times_Text(distance, apart, sizeof(apart));
	FormatEx(out, maxlen, "%s %s", apart, ms > Times_Ms(best) ? "slower" : "faster");
}

/** A name for one line of the panel: no line breaks, at most TIMER_NAME_MAX bytes, no half letter. */
stock void Timer_Holder(char[] name)
{
	for (int i = 0; name[i] != '\0'; i++)
	{
		if (name[i] > 0 && name[i] < ' ')
		{
			name[i] = ' ';
		}
	}
	TrimString(name);
	if (strlen(name) <= TIMER_NAME_MAX)
	{
		return;
	}
	int end = TIMER_NAME_MAX;
	while (end > 0 && (name[end] & 0xC0) == 0x80)
	{
		end--; // never half of a UTF-8 letter
	}
	name[end] = '\0';
}

/** One line of a record: "PR  2:31.250 (-1:26.127)", with what is left to beat it while the clock runs (`counting`). */
stock void Timer_RecordLine(const char[] name, int best, const char[] holder, int ms, bool counting, char[] out, int maxlen)
{
	if (best <= 0)
	{
		FormatEx(out, maxlen, "%s  none yet", name);
		return;
	}
	char time[TIMES_LEN];
	Times_Text(best, time, sizeof(time));
	FormatEx(out, maxlen, "%s  %s", name, time);
	if (counting)
	{
		Times_Text(Times_Apart(ms, best), time, sizeof(time));
		Format(out, maxlen, "%s (%s%s)", out, ms > Times_Ms(best) ? "+" : "-", time);
	}
	if (holder[0] != '\0' && strlen(out) + 2 + strlen(holder) <= TIMER_LINE_MAX)
	{
		Format(out, maxlen, "%s  %s", out, holder);
	}
}

/** Adds the lines PR and WR that `show` has to a block of the panel, each with a line break after it. */
stock void Timer_AddRecords(int show, int best, int record, const char[] holder, int ms, bool counting, char[] out, int maxlen)
{
	char line[64];
	if (show & TIMER_SHOW_PR)
	{
		Timer_RecordLine("PR", best, "", ms, counting, line, sizeof(line));
		Format(out, maxlen, "%s%s\n", out, line);
	}
	if (show & TIMER_SHOW_WR)
	{
		Timer_RecordLine("WR", record, holder, ms, counting, line, sizeof(line));
		Format(out, maxlen, "%s%s\n", out, line);
	}
}

/** Two blocks with a blank line between them; without it when one of them is empty. */
stock void Timer_JoinPanel(const char[] first, const char[] second, char[] out, int maxlen)
{
	FormatEx(out, maxlen, "%s%s%s", first, first[0] != '\0' && second[0] != '\0' ? TIMER_PANEL_GAP : "", second);
}
