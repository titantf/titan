// titan-mvm: the team a run counts for (#1443), for its star times, best times and records. It is
// the largest team of the run's won waves. The team of a wave is the one that played it
// (wave-team-pure.sp), and never less than the defenders at its end. `mvm.wave` and
// `mvm.mission.complete` send it as `teamSize`.

#include "wave-team-pure.sp"

static WaveTeam s_WaveTeam; // the wave that runs
static int s_iTeam;         // the largest team in a won wave of this run

/** Another map or mission, or this one from the start. */
void WaveTeam_Forget()
{
	s_iTeam = 0;
	s_WaveTeam.NewWave();
}

/** `newRun`: the waves before it are of another run. */
void WaveTeam_OnWaveStart(int wave, bool newRun)
{
	s_WaveTeam.NewWave();
	if (wave <= 1 || newRun)
	{
		s_iTeam = 0;
	}
}

/** From Timer_WaveAfk, each second of a wave's fight. */
void WaveTeam_Second()
{
	s_WaveTeam.Second(Rating_Defenders());
}

/** The wave was won. */
void WaveTeam_OnWaveWon()
{
	int team = s_WaveTeam.Size();
	int left = Rating_Defenders();
	team = left > team ? left : team;
	if (team > s_iTeam)
	{
		s_iTeam = team;
	}
}

/** Defenders as the website counts them: the players mvm.wave lists. */
static int Rating_Defenders()
{
	int count;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Novus_Participant(client))
		{
			count++;
		}
	}
	return count;
}

/** The team a run counts for: the largest one of its waves. */
int Rating_Team()
{
	int team = Rating_Defenders();
	return team > s_iTeam ? team : s_iTeam;
}
