// titan-mvm: the pure parts of a won Machine Attacks episode (#1789): when an ended episode is a
// finished mission, and the maps' secret endings, which skip the fight.
// Included by titan-mvm.sp and by tests/test-titan-mvm-episode.sp on its own. Needs <sourcemod>.

#define EPISODE_ID 16

#define EPISODE_WON 0
#define EPISODE_NO_RUN 1  // no wave was started, or this run is counted already
#define EPISODE_LOST 2    // the last try was lost and no new one started
#define EPISODE_SECRET 3  // a secret ending
#define EPISODE_EARLY 4   // waves of the mission are left

// "<episode> <class> <name> <output>": what fires when players take a map's secret ending. From the
// entity data of the maps in the rotation. An entity without a name has "#<hammer id>" instead.
static const char s_sEpisodeSecrets[][] =
{
	"1 trigger_multiple secret_multiple OnStartTouch",
	"2 trigger_multiple secret_multiple OnStartTouch",
	"3 trigger_multiple #1657240 OnStartTouch",
	"4 trigger_multiple #4374588 OnStartTouch",
	"10 trigger_multiple #1314413 OnTrigger",
	"10b trigger_multiple trigger_secret OnStartTouch",
	"12 func_button secret_button OnDamaged",
	"12b1 math_counter secret_count OnHitMax",
	"12b2 math_counter secret_count OnHitMax",
	"12b3 math_counter secret_count OnHitMax",
	"13 trigger_multiple trig_secret OnStartTouch",
	"14 trigger_multiple secret_skip_trigger OnStartTouch",
	"15 trigger_multiple secret_mapchange OnStartTouch",
	"15 trigger_multiple secret6 OnStartTouch",
	"16b func_button secret_button OnDamaged"
};

/** "12b1" for mvm_ma_ep12b1_3_v3. False on any other map. */
bool Episode_Id(const char[] map, char[] out, int maxlen)
{
	out[0] = '\0';
	if (strncmp(map, "mvm_ma_ep", 9) != 0 || !IsCharNumeric(map[9]))
	{
		return false;
	}
	if (SplitString(map[9], "_", out, maxlen) == -1)
	{
		strcopy(out, maxlen, map[9]);
	}
	return true;
}

/** Whether this output of this entity is a secret ending of the episode. */
bool Episode_IsSecret(const char[] id, const char[] class, const char[] name, const char[] output)
{
	char key[160];
	FormatEx(key, sizeof(key), "%s %s %s %s", id, class, name, output);
	for (int i = 0; i < sizeof(s_sEpisodeSecrets); i++)
	{
		if (StrEqual(key, s_sEpisodeSecrets[i], false))
		{
			return true;
		}
	}
	return false;
}

/**
 * What an episode that its map ended is worth. `run`: a run is open and not counted yet; `wave`: the
 * last wave that started, from 1; `waves`: those of the mission.
 */
int Episode_Verdict(bool run, bool lost, bool secret, int wave, int waves)
{
	if (!run || wave < 1)
	{
		return EPISODE_NO_RUN;
	}
	if (lost)
	{
		return EPISODE_LOST;
	}
	if (secret)
	{
		return EPISODE_SECRET;
	}
	return wave < waves ? EPISODE_EARLY : EPISODE_WON;
}

/** Why an episode is no finished mission, for the log and the chat. */
void Episode_Why(int verdict, char[] out, int maxlen)
{
	switch (verdict)
	{
		case EPISODE_WON:
		{
			strcopy(out, maxlen, "won");
		}
		case EPISODE_LOST:
		{
			strcopy(out, maxlen, "the last try was lost");
		}
		case EPISODE_SECRET:
		{
			strcopy(out, maxlen, "the secret ending skips the fight");
		}
		case EPISODE_EARLY:
		{
			strcopy(out, maxlen, "not all waves were played");
		}
		default:
		{
			strcopy(out, maxlen, "no wave was played");
		}
	}
}
