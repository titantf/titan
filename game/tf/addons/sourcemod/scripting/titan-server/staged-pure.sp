// The decisions of staged.sp (#1527, #2770): when a plugin update on disk may change the map.

/** What a plugin update on disk may do now (staged.sp, #1527). */
enum StagedStep
{
	StagedStep_Wait,      // long maps stay
	StagedStep_RoundEnd,  // the map changes when a round ends
	StagedStep_Now        // no round ended in twice the time: the map changes
};

StagedStep Staged_StepAt(int waited, int limit)
{
	if (waited < limit)
	{
		return StagedStep_Wait;
	}
	return waited < 2 * limit ? StagedStep_RoundEnd : StagedStep_Now;
}

/**
 * The minute mark (10, 5 or 1) to announce before the change without a round
 * end, 0 for none. `warned` is the lowest mark already announced (0 = none).
 * Marks come in order, so a late check still warns before the change.
 */
int Staged_WarnMark(int waited, int limit, int warned)
{
	int left = 2 * limit - waited;
	if (warned == 0)
	{
		return left <= 600 ? 10 : 0;
	}
	if (warned == 10)
	{
		return left <= 300 ? 5 : 0;
	}
	return warned == 5 && left <= 60 ? 1 : 0;
}

/**
 * From 10 minutes before to 10 minutes after a New Year show (#2770): one on
 * every full hour, 27 of them, from 31 December 10:00 UTC to 1 January 12:00
 * UTC (titan-seasonal/newyear_pure.sp). As game/server/plugin_pause.py.
 */
bool Staged_ShowPause(int now)
{
	int year = 1970, start = 0, next = 365 * 86400;
	while (now >= next)
	{
		start = next;
		year++;
		next += (year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) ? 366 : 365) * 86400;
	}
	int since = now - (next - 14 * 3600 - 600);
	if (since < 0)
	{
		since = now - (start - 14 * 3600 - 600);
	}
	return since < 27 * 3600 && since % 3600 < 1200;
}
