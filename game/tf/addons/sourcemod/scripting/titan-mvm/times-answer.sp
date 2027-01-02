// titan-mvm: the website's answer to a wave or mission time (#1443): the best ranked time before it, or
// a new record, in chat and in the log. The times themselves are in times.sp.

#include "wave-afk.sp"

#define TIMES_ANSWER_MAX 60.0 // an answer that comes later than this is only logged

static float s_flTimesSent; // when the last time was sent

void TimesAnswer_OnSent()
{
	s_flTimesSent = GetEngineTime();
}

/** The best time of an answer, 0 without one: in milliseconds, or as one of whole seconds (an old time, or an old website). */
static int Times_BestOf(JSONObject result)
{
	if (result.HasKey("bestMs") && !result.IsNull("bestMs"))
	{
		return result.GetInt("bestMs");
	}
	return result.IsNull("best") ? 0 : Times_Whole(result.GetInt("best"));
}

/** The website's answer to mvm.wave and mvm.mission.complete: the best time before this one. */
public void Times_OnAnswer(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null
		|| !result.HasKey("best") || !result.HasKey("record"))
	{
		return; // still queued, refused, or a website from before the times
	}
	int wave = Times_PackedWave(data);
	int ms = Times_PackedMs(data);
	int best = Times_BestOf(result);
	bool record = result.GetBool("record");
	char line[96], what[16], clock[TIMES_LEN];
	Times_Text(ms, clock, sizeof(clock));
	Times_Compare(ms, best, record, line, sizeof(line));
	if (wave > 0)
	{
		FormatEx(what, sizeof(what), "wave %d", wave);
	}
	else
	{
		strcopy(what, sizeof(what), "mission");
	}
	LogMessage("time: %s %s stored: %s", what, clock, line);
	RatingTimes_OnStored();
	bool late = GetEngineTime() - s_flTimesSent > TIMES_ANSWER_MAX;
	WaveAfk_Tell(result, wave, late);
	if (late)
	{
		return;
	}
	if (best <= 0 && !record)
	{
		return;
	}
	what[0] = CharToUpper(what[0]);
	Titan_PrintPlainAll("%s: %s%s%s.", what, record ? TITAN_COLOR_GOOD : TITAN_COLOR_DEFAULT, line, TITAN_COLOR_DEFAULT);
}
