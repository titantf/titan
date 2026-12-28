// titan-mvm: the pure part of the team a wave counts for (#1443): how many defenders played it.
// Included by wave-team.sp and by tests/test-titan-mvm-wave-team.sp on its own. Needs nothing.

/** So many defenders have to be in at the same time for this long, in seconds, all parts of the wave together. */
#define WAVE_TEAM_LEAST 60

/** In a short wave it is this part of it: a third. */
#define WAVE_TEAM_PART 3

/** The seconds a number of defenders needs in a wave of `total` seconds. */
int WaveTeam_Least(int total)
{
	int part = (total + WAVE_TEAM_PART - 1) / WAVE_TEAM_PART;
	return part < WAVE_TEAM_LEAST ? part : WAVE_TEAM_LEAST;
}

enum struct WaveTeam
{
	/** Seconds of the wave so far. */
	int total;
	/** The ones of them with exactly this many defenders. */
	int played[MAXPLAYERS + 1];

	void NewWave()
	{
		this.total = 0;
		for (int i = 0; i <= MAXPLAYERS; i++)
		{
			this.played[i] = 0;
		}
	}

	/** One second of the wave. */
	void Second(int defenders)
	{
		if (defenders < 0 || defenders > MAXPLAYERS)
		{
			return;
		}
		this.total++;
		this.played[defenders]++;
	}

	/** The most defenders who were in together for long enough; 0 when nothing was counted. */
	int Size()
	{
		if (this.total == 0)
		{
			return 0;
		}
		int least = WaveTeam_Least(this.total);
		int seconds;
		for (int size = MAXPLAYERS; size > 0; size--)
		{
			seconds += this.played[size]; // with this many or more
			if (seconds >= least)
			{
				return size;
			}
		}
		return 0;
	}
}
