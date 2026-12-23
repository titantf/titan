// titan-mvm: the pure parts of the wave and mission times (#1443): why a run is not ranked, the
// clock text and the line that compares a time with the best one. Included by titan-mvm.sp and by
// tests/test-titan-mvm-times.sp on its own; test-titan-mvm-rating.sp only uses the clock, so the
// rest is `stock`. Needs <sourcemod>.

/** Why a run is off the ranked boards. The names are those of `unranked` in the mvm.* events. */
enum
{
	TIMES_RANKED = 0,
	TIMES_CHEATS,
	TIMES_SKIPPED,
	TIMES_ADMIN,
	TIMES_CASH,
	TIMES_SETTINGS,
	TIMES_LATE
};

/** The value sent as `unranked` ("" while the run is ranked). */
stock void Times_ReasonId(int why, char[] out, int maxlen)
{
	static const char ids[][] = { "", "cheats", "skipped", "admin", "cash", "settings", "late" };
	strcopy(out, maxlen, why >= 0 && why < sizeof(ids) ? ids[why] : "");
}

/** The same for players, to end a sentence with. */
stock void Times_ReasonText(int why, char[] out, int maxlen)
{
	static const char texts[][] =
	{
		"it is ranked",
		"cheats were on",
		"waves were skipped",
		"an admin command helped",
		"cash was given",
		"Fast mode, Chaos or a run modifier was on",
		"it did not start at wave 1"
	};
	strcopy(out, maxlen, why >= 0 && why < sizeof(texts) ? texts[why] : "");
}

/**
 * What is wrong with starting `wave` after `won` was the last won wave of this run. Wave 1 always
 * starts a new run; `seen` is false when this run's wave 1 was not seen (the plugin came later).
 */
stock int Times_StartFlaw(int wave, int won, bool seen)
{
	if (wave <= 1)
	{
		return TIMES_RANKED;
	}
	if (!seen)
	{
		return TIMES_LATE;
	}
	return wave == won + 1 ? TIMES_RANKED : TIMES_SKIPPED;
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

/** How a time does against the best ranked one before it (-1: there was none). */
stock void Times_Compare(int seconds, int best, bool record, char[] out, int maxlen)
{
	char clock[16], apart[16];
	Times_Clock(best, clock, sizeof(clock));
	Times_Clock(seconds > best ? seconds - best : best - seconds, apart, sizeof(apart));
	if (record && best < 0)
	{
		strcopy(out, maxlen, "new record, the first ranked time");
	}
	else if (record)
	{
		FormatEx(out, maxlen, "new record, %s faster than %s", apart, clock);
	}
	else if (best < 0)
	{
		strcopy(out, maxlen, "no ranked time yet");
	}
	else if (seconds == best)
	{
		FormatEx(out, maxlen, "as fast as the best time, %s", clock);
	}
	else
	{
		FormatEx(out, maxlen, "best time %s, %s %s", clock, apart, seconds > best ? "faster" : "slower");
	}
}
