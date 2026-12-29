// titan-api: which part of a player's data holds up a game frame (#2834). An
// answer is read, kept and told to the other plugins inside one frame. The log
// says how long each of the three took when they were slow, and which section
// the other plugins were slow with, also after a small update (`hot`) or a
// class change. No player is named: the lines are read next to the freeze lines.

#include <profiler>

/** From this many ms on, the log has a line about a whole answer. */
#define SLOW_ANSWER_MS 50
/** From this many ms on, it has one about what the other plugins did with one section. */
#define SLOW_SECTION_MS 20

Profiler Slow_Start()
{
	Profiler clock = new Profiler();
	clock.Start();
	return clock;
}

/** Milliseconds since `clock` started, or since its last lap. It goes on from here. */
float Slow_Lap(Profiler clock)
{
	clock.Stop();
	float ms = clock.Time * 1000.0;
	clock.Start();
	return ms;
}

/** The other plugins were told about `what`: a section's name, or "the first load". */
void Slow_LogTold(Profiler clock, const char[] what)
{
	float ms = Slow_Lap(clock);
	if (ms >= float(SLOW_SECTION_MS))
	{
		LogMessage("%s the other plugins took %.0f ms with a player's new data (%s)", PLUGIN_TAG, ms, what);
	}
}

/** The answer that is unpacked now, one at a time: the clock and what is known so far. */
static Profiler s_Answer;
static float s_fRead;
static float s_fKeep;
/** The part of s_fKeep that was spent in the local database. */
static float s_fDatabase;

void Slow_AnswerStart()
{
	delete s_Answer; // still there when the last answer had no data
	s_Answer = Slow_Start();
}

void Slow_AnswerRead()
{
	s_fRead = Slow_Lap(s_Answer);
	Store_TakeBusy();
}

/** Called by Players_ApplySnapshot before it tells the other plugins. */
void Slow_AnswerKept()
{
	s_fKeep = Slow_Lap(s_Answer);
	s_fDatabase = Store_TakeBusy();
}

/** The other plugins know it too: the end of the frame's work on this answer. */
void Slow_AnswerTold(int client, bool full)
{
	float tell = Slow_Lap(s_Answer);
	delete s_Answer;
	float all = s_fRead + s_fKeep + tell;
	if (all >= float(SLOW_ANSWER_MS))
	{
		LogMessage("%s a player's data took %.0f ms to unpack: %.0f to read, %.0f to keep (%.0f in the database), %.0f in the other plugins (%s, %d values held)",
			PLUGIN_TAG, all, s_fRead, s_fKeep, s_fDatabase, tell,
			full ? "everything" : "some sections", g_Flat[client] == null ? 0 : g_Flat[client].Size);
	}
}
