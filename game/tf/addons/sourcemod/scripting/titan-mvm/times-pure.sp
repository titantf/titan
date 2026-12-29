// titan-mvm: the pure parts of the wave and mission times (#1443, #1832): why a run is not ranked, the
// text of a time and the line that compares one with the best. Included by titan-mvm.sp and by
// tests/test-titan-mvm-times.sp on its own; the timer's and the rating's tests use only the clock, so
// the rest is `stock`. The time itself is in titan/run-times.inc. Needs <sourcemod>.

#include <titan/run-times>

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
 * A jump to `wave` leaves out or repeats a wave. Attack on Teufort jumps to the wave the mission is at when
 * the players change sides, and to the next one after a wave its objective won: neither does (#4897).
 * `won` is the wave won in this same tick, 0 for none: `current` is still that one then.
 */
stock bool Times_JumpSkips(int wave, int current, int won)
{
	return wave != (won > 0 ? won + 1 : current);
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
