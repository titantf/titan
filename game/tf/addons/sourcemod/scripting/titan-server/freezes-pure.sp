// titan-server: which gap between two frames is a freeze worth a log line. No game calls, so tests/ can run it.

/** Shorter gaps are a busy frame, not a freeze that players see. */
#define FREEZE_MS 100
/** The first seconds of a map are its loading, not play. */
#define FREEZE_MAP_SECONDS 10.0
/** Lines per map; after them one line per minute (#2834), and the line at the end of the map counts them all. */
#define FREEZE_LINES 25
/** Seconds that one line covers after the first FREEZE_LINES. */
#define FREEZE_GROUP_SECONDS 60.0
/** An event this many seconds ago is named as what came just before. */
#define FREEZE_EVENT_SECONDS 5.0

bool Freeze_Is(int ms, float mapSeconds, int humans)
{
	return ms >= FREEZE_MS && mapSeconds >= FREEZE_MAP_SECONDS && humans > 0;
}

/** Whether the freezes since `start` get their line now: there are some, and their minute is over. */
bool Freeze_GroupOver(int count, float start, float now)
{
	return count > 0 && now - start >= FREEZE_GROUP_SECONDS;
}

/** The first minutes of a map, where its slow frames are counted apart: up to 10 s, 1 min and 5 min. */
#define FREEZE_SPANS 3

/** Which of them a frame belongs to, -1 for the rest of the map. */
int Freeze_Span(float mapSeconds)
{
	if (mapSeconds < FREEZE_MAP_SECONDS)
	{
		return 0;
	}
	if (mapSeconds < 60.0)
	{
		return 1;
	}
	return mapSeconds < 300.0 ? 2 : -1;
}

/**
 * What a frame took beyond its own length. In slow motion (`speed`, host_timescale below 1) a frame is long on
 * purpose: Saxton Hale's rage at 0.1 makes each one 150 ms, and 19 of them in one map were logged as freezes.
 */
int Freeze_Beyond(int ms, float tick, float speed)
{
	if (speed <= 0.0 || speed >= 1.0)
	{
		return ms;
	}
	int slow = RoundToNearest((tick / speed - tick) * 1000.0);
	return ms > slow ? ms - slow : 0;
}

/** What happened just before: "wave start 0.3 s before", or "nothing noted". `ago` is below 0 when nothing has happened yet. */
void Freeze_Before(const char[] event, float ago, char[] buffer, int maxlen)
{
	if (event[0] == '\0' || ago < 0.0 || ago > FREEZE_EVENT_SECONDS)
	{
		strcopy(buffer, maxlen, "nothing noted");
		return;
	}
	FormatEx(buffer, maxlen, "%s %.1f s before", event, ago + 0.05); // SourceMod cuts digits off, it does not round
}

/**
 * Where a slow round start spent its time: TF2 first takes the old map entities away, then makes the new ones and brings
 * the players back, then the plugins hear of the round. `first` and `event` are ms from the start of the frame, or -1.
 */
void Freeze_Parts(int ms, int first, int event, char[] buffer, int maxlen)
{
	buffer[0] = '\0';
	if (event < 0)
	{
		return;
	}
	if (first < 0 || first > event)
	{
		first = event;
	}
	int rest = ms > event ? ms - event : 0;
	FormatEx(buffer, maxlen, ": %d ms until the first new entity, %d until the round start event, %d after it", first, event - first, rest);
}
