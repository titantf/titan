// titan-mvm: a won Machine Attacks episode is a finished mission (#1789).
//
// The last wave of an episode never ends: the map asks for the next episode while it runs, so TF2
// sends no mvm_wave_complete and no mvm_mission_complete. titan-episodes reads that ask and calls
// TitanEpisodes_OnEnded, never for an admin's map change, a map vote or an episode that asks for
// itself after a lost round. When the run is won (episode-pure.sp), the running wave ends as won here,
// with its time, and the server gets TF2's own mvm_mission_complete, so every plugin counts the
// mission as any other: the XP, the tasks, the time, the credit grade and the bonus XP.
//
//   once per run   the run is closed by the first signal (novus.sp), so an ask after TF2's own event
//                  counts nothing, and TF2's own event after ours is blocked until the next wave.
//
// Log lines (grep "episode:"):
//   episode: <map> won, wave <n> of <n>: a finished mission
//   episode: <map> ended, not a finished mission: <why>

#include "episode-pure.sp"

static char s_sEpisodeId[EPISODE_ID]; // the episode that is played, "" on any other map
static bool s_bEpisodeLost;           // the last try was lost
static bool s_bEpisodeSecret;         // its secret ending was taken
static bool s_bEpisodeCounted;        // this run's win was sent
static bool s_bEpisodeEnding;         // while it is sent
static int s_iEpisodeSaid;            // the last verdict that was told: a map may ask again

void Episode_Init()
{
	HookEvent("mvm_wave_failed", Episode_OnWaveFailed, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_win", Episode_OnRoundWin);
	HookEvent("teamplay_round_start", Episode_OnRoundStart, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Episode_OnMissionComplete, EventHookMode_Pre);
	HookEntityOutput("trigger_multiple", "OnStartTouch", Episode_OnOutput);
	HookEntityOutput("trigger_multiple", "OnTrigger", Episode_OnOutput);
	HookEntityOutput("func_button", "OnDamaged", Episode_OnOutput);
	HookEntityOutput("math_counter", "OnHitMax", Episode_OnOutput);
}

void Episode_OnMapStart()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	Episode_Id(map, s_sEpisodeId, sizeof(s_sEpisodeId));
	s_bEpisodeSecret = false;
	Episode_OnWaveStart();
}

/** From Novus_OnWaveStart: a new try. */
void Episode_OnWaveStart()
{
	s_bEpisodeLost = false;
	s_bEpisodeCounted = false;
	s_iEpisodeSaid = EPISODE_WON;
}

/** The win of an episode is being sent: its last wave still runs for TF2. */
bool Episode_Ending()
{
	return s_bEpisodeEnding;
}

public void Episode_OnWaveFailed(Event event, const char[] name, bool dontBroadcast)
{
	s_bEpisodeLost = true;
}

public void Episode_OnRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetInt("team") == view_as<int>(TFTeam_Blue))
	{
		s_bEpisodeLost = true;
	}
}

/** The map starts over, its secrets too. */
public void Episode_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	s_bEpisodeSecret = false;
}

/** TF2's own event after ours is the same win. */
public Action Episode_OnMissionComplete(Event event, const char[] name, bool dontBroadcast)
{
	if (s_bEpisodeCounted && !s_bEpisodeEnding)
	{
		LogMessage("episode: TF2 tells the finished mission too, counted already");
		return Plugin_Handled;
	}
	return Plugin_Continue;
}

public void Episode_OnOutput(const char[] output, int caller, int activator, float delay)
{
	if (s_sEpisodeId[0] == '\0' || s_bEpisodeSecret || caller <= MaxClients || !IsValidEntity(caller))
	{
		return;
	}
	char class[64], name[64];
	GetEntityClassname(caller, class, sizeof(class));
	GetEntPropString(caller, Prop_Data, "m_iName", name, sizeof(name));
	if (name[0] == '\0')
	{
		FormatEx(name, sizeof(name), "#%d", GetEntProp(caller, Prop_Data, "m_iHammerID"));
	}
	if (Episode_IsSecret(s_sEpisodeId, class, name, output))
	{
		s_bEpisodeSecret = true;
		LogMessage("episode: %s: the secret ending (%s)", s_sEpisodeId, name);
	}
}

/** titan-episodes: the map of a Machine Attacks episode asked for another episode. */
public void TitanEpisodes_OnEnded()
{
	if (!Mvm_Playing())
	{
		return;
	}
	char map[PLATFORM_MAX_PATH], why[64];
	GetCurrentMap(map, sizeof(map));
	int waves = Mvm_TotalWaves();
	int verdict = Episode_Verdict(g_sSessionKey[0] != '\0', s_bEpisodeLost, s_bEpisodeSecret, g_iWaveNumber, waves);
	if (verdict != EPISODE_WON)
	{
		if (!s_bEpisodeCounted && verdict != s_iEpisodeSaid)
		{
			s_iEpisodeSaid = verdict;
			Episode_Why(verdict, why, sizeof(why));
			LogMessage("episode: %s ended, not a finished mission: %s", map, why);
			if (verdict != EPISODE_NO_RUN)
			{
				Titan_PrintToChatAll("This episode does not count as a finished mission: %s.", why);
			}
		}
		return;
	}
	LogMessage("episode: %s won, wave %d of %d: a finished mission", map, g_iWaveNumber, waves);
	s_bEpisodeCounted = true;
	s_bEpisodeEnding = true;
	if (g_bWaveActive)
	{
		Novus_EndWave(true);
	}
	Event event = CreateEvent("mvm_mission_complete", true);
	if (event == null)
	{
		LogError("episode: mvm_mission_complete can not be sent");
	}
	else
	{
		char popfile[PLATFORM_MAX_PATH];
		Mvm_Popfile(popfile, sizeof(popfile));
		event.SetString("mission", popfile);
		event.Fire(true); // only the server: the players see the episode's own ending
	}
	s_bEpisodeEnding = false;
}
