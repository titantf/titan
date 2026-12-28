// titan-mvm: the pure part of the AFK time in a wave (#1985): one player, one second at a time,
// and who had no class in it (#3179).
// Included by wave-afk.sp and by tests/test-titan-mvm-wave-afk.sp on its own. Needs nothing.

/** Seconds without input that make a player AFK. They count too: it starts at the last input. */
#define WAVE_AFK_AFTER 30

/** The first seconds a player is alive in a fight after joining count for nothing. */
#define WAVE_AFK_JOIN 15

/** AFK for more than this share of the seconds alive, in percent: it does not count (MVM_AFK.share in packages/game-contract). */
#define WAVE_AFK_PERCENT 50

/** Whether a wave or a run does not count for a player, as isMvmAfk in the game contract says it. */
bool WaveAway_TooLong(int afk, int alive)
{
	return alive > 0 && afk * 100 > alive * WAVE_AFK_PERCENT;
}

/**
 * Whether `classes` (a bit each: 1 << Novus_Class, 0 is none) says they never had one: they did not
 * play. Being dead is no reason: who has a class and dies at once still counts.
 */
bool WaveAway_NoClass(int classes)
{
	return (classes & ~1) == 0;
}

enum struct WaveAway
{
	/** Of the wave: seconds alive in the fight or watching it, and the ones of them without input or watching. */
	int alive;
	int afk;
	/** Seconds since the last input, breaks and dead time too. */
	int idle;
	/** The ones of them in this wave that are not in `afk` yet. */
	int pending;
	/** Seconds in a fight since they joined, up to WAVE_AFK_JOIN. */
	int joined;

	/** A new wave. Who was AFK in the break is AFK from its first second. */
	void NewWave()
	{
		this.alive = 0;
		this.afk = 0;
		this.pending = 0;
	}

	void Input()
	{
		this.idle = 0;
		this.pending = 0;
	}

	/** One second of a fight in the spectators (#3585): away. The first ones after joining the server do not count. */
	void Watch()
	{
		if (this.joined < WAVE_AFK_JOIN)
		{
			this.joined++;
			return;
		}
		this.alive++;
		this.afk++;
	}

	/** One second. `fights`: alive while a wave runs. `away`: the bot plays for them, or they typed !afk. */
	void Second(bool fights, bool input, bool away)
	{
		if (input && !away)
		{
			this.Input();
		}
		else
		{
			this.idle++;
		}
		if (!fights)
		{
			return;
		}
		if (this.joined < WAVE_AFK_JOIN)
		{
			this.joined++;
			return;
		}
		this.alive++;
		if (input && !away)
		{
			return;
		}
		this.pending++;
		if (away || this.idle >= WAVE_AFK_AFTER)
		{
			this.afk += this.pending;
			this.pending = 0;
		}
	}
}
