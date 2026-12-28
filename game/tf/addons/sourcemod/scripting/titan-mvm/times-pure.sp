// titan-mvm: the pure parts of the wave and mission times (#1443, #1832): why a run is not ranked, the
// text of a time and the line that compares one with the best. Included by titan-mvm.sp and by
// tests/test-titan-mvm-times.sp on its own; the timer's and the rating's tests use only the clock, so
// the rest is `stock`. Needs <sourcemod>.
//
// A time is one whole number: its milliseconds, 0 for none. Times from before the milliseconds are
// known in whole seconds only: they carry TIMES_WHOLE and are shown as they were saved, "21:34".

/** A time that was saved in whole seconds. */
#define TIMES_WHOLE (1 << 30)

/** Room for a time: "11:58:20.123". */
#define TIMES_LEN 16

/** Most waves a mission has times of, the website's MVM_MAX_WAVES. The longest one we have is of 181. */
#define TIMES_WAVES 300

/** Seconds to enter a command again that would end a ranked run (times-ask.sp). */
#define TIMES_AGAIN 10.0

// Times_Pack: a cell has the mission's times first (74 hours of them), then 3.7 hours for each wave.
#define TIMES_PACK_MISSION (1 << 28)
#define TIMES_PACK_WAVE 13400000

/** Why a run is off the ranked boards, while it is not invalid (titan/cheat-commands.inc). */
enum
{
	TIMES_RANKED = 0,
	TIMES_CASH,       // a Cash Pack
	TIMES_SETTINGS,
	TIMES_LATE
};

/** What the timer shows of a run. */
enum
{
	TIMES_STATE_RANKED = 0,
	TIMES_STATE_UNRANKED,
	TIMES_STATE_INVALID
};

/** The value sent as `unranked` ("" while the run is ranked). */
stock void Times_ReasonId(int why, char[] out, int maxlen)
{
	static const char ids[][] = { "", "cash", "settings", "late" };
	strcopy(out, maxlen, why >= 0 && why < sizeof(ids) ? ids[why] : "");
}

/** The same for players, to end a sentence with. */
stock void Times_ReasonText(int why, char[] out, int maxlen)
{
	static const char texts[][] =
	{
		"it is ranked",
		"a Cash Pack was used",
		"Fast mode, Chaos, a run modifier or new weapon stats were on",
		"it did not start at wave 1"
	};
	strcopy(out, maxlen, why >= 0 && why < sizeof(texts) ? texts[why] : "");
}

/** The same line was entered not long ago. `before` is empty when there was none. */
stock bool Times_IsAgain(const char[] before, float at, const char[] line, float now)
{
	return before[0] != '\0' && StrEqual(before, line) && now >= at && now - at <= TIMES_AGAIN;
}

/** Wave 1 was not seen: the plugin came later. */
stock bool Times_IsLate(int wave, bool seen)
{
	return wave > 1 && !seen;
}

/** `wave` starts after `won` was the last won one of this run, and another one was next. Wave 1 always starts a new run. */
stock bool Times_IsSkip(int wave, int won, bool seen)
{
	return wave > 1 && seen && wave != won + 1;
}

/**
 * What the next start of wave 1 is marked with after TF2's mvm_reset_stats: nothing when the mission
 * starts over. After a jump to another wave the mark stays, or it is `skipped`, as the cash stays.
 */
stock int Times_CarryAfterReset(int mark, bool jump, int skipped)
{
	if (!jump)
	{
		return 0;
	}
	return mark != 0 ? mark : skipped;
}

/** 62 is "1:02", 3725 is "1:02:05". */
void Times_Clock(int seconds, char[] out, int maxlen)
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

/** Wave (0 the mission) and time in one number for the callback of an event. */
stock int Times_Pack(int wave, int ms)
{
	int most = (wave < 1 ? TIMES_PACK_MISSION : TIMES_PACK_WAVE) - 1;
	return Times_PackFloor(wave > TIMES_WAVES ? TIMES_WAVES : wave) + (ms > most ? most : ms);
}

/** The packed number of a wave (0 the mission) with a time of 0. */
stock int Times_PackFloor(int wave)
{
	return wave < 1 ? cellmin : cellmin + TIMES_PACK_MISSION + (wave - 1) * TIMES_PACK_WAVE;
}

stock int Times_PackedWave(int data)
{
	int wave = 0;
	while (wave < TIMES_WAVES && data >= Times_PackFloor(wave + 1))
	{
		wave++;
	}
	return wave;
}

stock int Times_PackedMs(int data)
{
	return data - Times_PackFloor(Times_PackedWave(data));
}

/** How a time does against the best ranked one before it (0: there was none). */
stock void Times_Compare(int time, int best, bool record, char[] out, int maxlen)
{
	char text[TIMES_LEN], apart[TIMES_LEN];
	Times_Text(best, text, sizeof(text));
	int distance = Times_Apart(time, best);
	Times_Text(distance, apart, sizeof(apart));
	if (record && best <= 0)
	{
		strcopy(out, maxlen, "new record, the first ranked time");
	}
	else if (record && distance == 0)
	{
		FormatEx(out, maxlen, "new record, just under %s", text);
	}
	else if (record)
	{
		FormatEx(out, maxlen, "new record, %s faster than %s", apart, text);
	}
	else if (best <= 0)
	{
		strcopy(out, maxlen, "no ranked time yet");
	}
	else if (distance == 0)
	{
		FormatEx(out, maxlen, "as fast as the best time, %s", text);
	}
	else
	{
		FormatEx(out, maxlen, "best time %s, %s %s", text, apart, Times_Ms(time) > Times_Ms(best) ? "faster" : "slower");
	}
}
