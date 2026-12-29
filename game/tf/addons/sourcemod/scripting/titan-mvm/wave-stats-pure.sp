// titan-mvm: what a player did in one wave, and the same for who leaves in it and comes back (#3587):
// kept by SteamID64 until they fight again in that wave, so the next player in the slot has none of it.
// While a bot plays for an AFK player nothing is added, and its points come off the score (#4249).
// The classes are not in here: wave-afk-back-pure.sp gives those back with the seconds.
// Included by novus.sp and by tests/test-titan-mvm-wave-stats.sp on its own. Needs nothing.

enum struct WaveStats
{
	int kills;
	int assists;
	int deaths;
	int damage;
	int giantDamage;
	int giantKills;
	int tankDamage;
	int healing;
	int cash;
	int canteens;
	int scoreStart;
	/** Classes played in the wave, a bit each: 1 << Novus_Class. */
	int classes;
	/** A bot plays for them now, and their score when it started. */
	bool bot;
	int botFrom;
}

/** A bot plays from here on. */
void WaveStats_BotStarts(WaveStats stats, int score)
{
	if (!stats.bot)
	{
		stats.bot = true;
		stats.botFrom = score;
	}
}

/** The player is back: the points of the bot are not theirs. */
void WaveStats_BotStops(WaveStats stats, int score)
{
	if (stats.bot)
	{
		stats.bot = false;
		stats.scoreStart += score > stats.botFrom ? score - stats.botFrom : 0;
	}
}

/** Their own points in the wave. `score`: their score now. */
int WaveStats_Points(WaveStats stats, int score)
{
	int own = stats.bot && score > stats.botFrom ? stats.botFrom : score;
	return own > stats.scoreStart ? own - stats.scoreStart : 0;
}

/** Keeps the numbers of the wave. `score`: their score now; what is kept of it is the part from this wave. */
void WaveStats_Leaves(StringMap left, const char[] steamId, WaveStats stats, int score)
{
	WaveStats kept;
	// What is still kept was not given back yet: they left again before that.
	left.GetArray(steamId, kept, sizeof(kept));
	WaveStats_Add(kept, stats);
	kept.scoreStart -= WaveStats_Points(stats, score);
	left.SetArray(steamId, kept, sizeof(kept));
}

/** Gives them back, once. TF2 counts the score from 0 again after a return, so it starts below that. */
void WaveStats_ComesBack(StringMap left, const char[] steamId, WaveStats stats)
{
	WaveStats kept;
	if (left.GetArray(steamId, kept, sizeof(kept)))
	{
		left.Remove(steamId);
		WaveStats_Add(stats, kept);
		stats.scoreStart += kept.scoreStart;
	}
}

/** Money picked up after the wave was won, by SteamID64 (#4723): the wave itself is sent already. */
void WaveStats_LateCash(StringMap late, const char[] steamId, int amount)
{
	int before;
	late.GetValue(steamId, before);
	if (amount > 0)
	{
		late.SetValue(steamId, before + amount);
	}
}

static void WaveStats_Add(WaveStats to, WaveStats from)
{
	to.kills += from.kills;
	to.assists += from.assists;
	to.deaths += from.deaths;
	to.damage += from.damage;
	to.giantDamage += from.giantDamage;
	to.giantKills += from.giantKills;
	to.tankDamage += from.tankDamage;
	to.healing += from.healing;
	to.cash += from.cash;
	to.canteens += from.canteens;
}
