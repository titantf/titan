// titan-mvm: the run timer on the screen (#1653), like the one of a jump server, in the layout of the
// old Novus MvM timer (#1764). It only shows what times.sp and rating.sp know: it has no clock and no
// records of its own.
//
//   center panel   two lines during the whole mission: "12:34.567 (+1:05.123)", the run (the won waves and the
//                  running one) with the wave in brackets, over "[Wave 5]". A break has the won waves
//                  over "[Setup]". After a wave the clock stands still for a while and the second line
//                  says how it went.
//   right panel    one block, with a blank line before the mission: the wave with the stars its time still gets and
//                  their limit, the player's best (PR) and the best on Titan with its holder (WR),
//                  each with the time left to beat it; then the same of the mission. titan-hud draws
//                  that panel for every plugin (#1413), so nothing overwrites anything.
//
// Settings, all on the account: mvmTimer, mvmTimerClock, mvmTimes, mvmTimesPr, mvmTimesWr and
// mvmTimesStars. TF2's own HUD keeps the wave number bar, boss health and team clocks (#1649): this
// timer draws no HUD text.
//
// The center panel is drawn by titan/run-clock.inc, which every run timer shares (#4164): another
// plugin's hint ("New Item: ...") stays a few seconds before the clock is back.
//
// Log lines (grep "timer:"), in a break, TIMER_LOG_AT ms into a wave and at its end, with the
// lines of both panels between slashes:
//   timer: wave <n> of <map> (<popfile>), center "<text>" to <n> players, side "<text>"
// and the moment a running wave costs a star, from the redraw of the right panel that shows it:
//   timer: a star less at <time> of wave <n>, side "<text>"
// and what the running clock of a wave cost (#1832):
//   timer: wave <n>, clock drawn <n> times every <s> s, <us> us each, <us> us at most

#include <titan/run-clock>
#include "timer-pure.sp"

#define TIMER_OWNER "mvm-timer"
#define TIMER_ORDER 10            // above tracked contracts (20 to 29)
#define TIMER_HOLD 12.0           // seconds a final time stays
#define TIMER_HOLD_FINISHED 20.0
#define TIMER_LOG_AT 10000        // ms
#define TIMER_REST 0.5            // seconds between two draws while no wave runs, and between two looks at the settings

static int s_iTimerState;                        // TIMER_*, of the last ended wave
static int s_iTimerWave;
static float s_flTimerHold;                      // GetEngineTime() until its final time is gone
static char s_sTimerPopfile[PLATFORM_MAX_PATH];  // its mission
static int s_iTimerMs;                           // of the running wave when it was last drawn
static int s_iTimerLogged;                       // wave and state whose log line is written
static int s_iTimerStars;                        // Timer_StarsLeft of the running wave when a panel was last drawn
static int s_iTimerWaveBest[MAXPLAYERS + 1];     // the player's best before the wave ended
static int s_iTimerRunBest[MAXPLAYERS + 1];
static bool s_bTimerOn[MAXPLAYERS + 1];          // the settings, as last read
static int s_iTimerClock[MAXPLAYERS + 1];
static float s_flTimerRead[MAXPLAYERS + 1];
static float s_flTimerNext;                      // GetEngineTime() of the next draw
static ConVar s_cvTimerRate;
static Profiler s_hTimerCost;                    // of the draws of the running wave, in microseconds
static int s_iTimerDrawn;
static float s_flTimerCost;
static float s_flTimerWorst;

void Timer_Init()
{
	RunClock_Init();
	s_cvTimerRate = CreateConVar("titan_mvm_timer_rate", "0.1", "Seconds between two draws of the run timer while a wave goes on", _, true, 0.05, true, 1.0);
	s_hTimerCost = new Profiler();
}

void Timer_OnMapStart()
{
	s_flTimerHold = 0.0;
	s_iTimerLogged = 0;
	s_iTimerStars = 0;
	for (int client = 0; client <= MaxClients; client++)
	{
		Timer_OnDisconnect(client);
	}
}

void Timer_OnDisconnect(int client)
{
	RunClock_Reset(client);
	s_flTimerRead[client] = 0.0;
	s_iTimerWaveBest[client] = 0;
	s_iTimerRunBest[client] = 0;
}

/** A setting of the player, or its default while the account is not loaded. */
static int Timer_Setting(int client, const char[] key, int fallback)
{
	int value;
	return g_bApi && TitanAPI_GetSetting(client, key, value) ? value : fallback;
}

/** From Novus_EndWave, after times.sp counted the wave. */
void Timer_OnWaveEnd(int wave, bool success)
{
	Timer_LogCost(wave);
	s_iTimerMs = Times_SinceStart(); // where the clock of a lost wave stands
	if (success && s_iTimerState == TIMER_FINISHED && GetEngineTime() < s_flTimerHold)
	{
		return; // the game told the end of the mission first
	}
	Timer_Stop(wave, success ? TIMER_WON : TIMER_LOST, TIMER_HOLD);
}

/** From Event_MissionComplete, after times.sp closed the run's time. */
void Timer_OnMissionEnd()
{
	Timer_Stop(g_iWaveNumber < 1 ? s_iTimerWave : g_iWaveNumber, TIMER_FINISHED, TIMER_HOLD_FINISHED);
}

static void Timer_Stop(int wave, int state, float hold)
{
	s_iTimerWave = wave;
	s_iTimerState = state;
	s_flTimerHold = GetEngineTime() + hold;
	Mvm_Popfile(s_sTimerPopfile, sizeof(s_sTimerPopfile));
	s_iTimerLogged = 0;
	s_iTimerStars = 0;
	Timer_Draw();
}

/** The clock at this moment, without the player's bests. */
static void Timer_View(TimerView view)
{
	if (Times_InWave())
	{
		view.state = TIMER_RUNNING;
		view.wave = g_iWaveNumber < 1 ? 1 : g_iWaveNumber;
		view.waveMs = Times_WaveMs();
		view.runMs = Times_RunMs() + view.waveMs;
		return;
	}
	if (GetEngineTime() < s_flTimerHold)
	{
		char popfile[PLATFORM_MAX_PATH];
		Mvm_Popfile(popfile, sizeof(popfile));
		if (StrEqual(popfile, s_sTimerPopfile)) // else another mission was loaded
		{
			view.state = s_iTimerState;
			view.wave = s_iTimerWave;
			view.waveMs = Times_WaveMs();
			view.runMs = Times_RunMs();
			if (s_iTimerState == TIMER_LOST)
			{
				// The run does not count a lost try: the clock stands where it stopped.
				view.waveMs = s_iTimerMs;
				view.runMs += s_iTimerMs;
			}
			return;
		}
	}
	view.state = TIMER_SETUP;
	view.wave = Mvm_CurrentWave();
	view.waveMs = 0;
	view.runMs = view.wave <= 1 ? 0 : Times_RunMs();
}

/** Each frame: the clock is drawn every titan_mvm_timer_rate seconds while it runs. A SourceMod timer is no finer than 0.1 s. */
void Timer_OnGameFrame()
{
	float now = GetEngineTime();
	if (now < s_flTimerNext)
	{
		return;
	}
	if (!Times_InWave())
	{
		s_flTimerNext = now + TIMER_REST;
		Timer_Draw();
		return;
	}
	s_flTimerNext = now + s_cvTimerRate.FloatValue;
	s_hTimerCost.Start();
	Timer_Draw();
	s_hTimerCost.Stop();
	float took = s_hTimerCost.Time * 1000000.0;
	s_iTimerDrawn++;
	s_flTimerCost += took;
	if (took > s_flTimerWorst)
	{
		s_flTimerWorst = took;
	}
}

/** What the clock of a wave cost the server. */
static void Timer_LogCost(int wave)
{
	if (s_iTimerDrawn > 0)
	{
		LogMessage("timer: wave %d, clock drawn %d times every %.2f s, %.0f us each, %.0f us at most", wave, s_iTimerDrawn,
			s_cvTimerRate.FloatValue, s_flTimerCost / float(s_iTimerDrawn), s_flTimerWorst);
	}
	s_iTimerDrawn = 0;
	s_flTimerCost = 0.0;
	s_flTimerWorst = 0.0;
}

/** The settings and the bests change seldom: they are read twice a second. */
static void Timer_Read(int client, int wave, bool live, float now)
{
	if (now - s_flTimerRead[client] < TIMER_REST)
	{
		return;
	}
	s_flTimerRead[client] = now;
	s_bTimerOn[client] = Timer_Setting(client, "mvmTimer", 1) != 0;
	int clock = Timer_Setting(client, "mvmTimerClock", TIMER_CLOCK_BOTH);
	s_iTimerClock[client] = clock < TIMER_CLOCK_BOTH || clock > TIMER_CLOCK_RUN ? TIMER_CLOCK_BOTH : clock;
	if (live)
	{
		s_iTimerWaveBest[client] = Times_WaveBest(client, wave);
		s_iTimerRunBest[client] = Times_MissionBest(client);
	}
}

static void Timer_Draw()
{
	TimerView view;
	if (!Mvm_Playing())
	{
		return;
	}
	Timer_View(view);
	char text[RUNCLOCK_TEXT], first[RUNCLOCK_TEXT], same[TIMER_CLOCK_RUN + 1][RUNCLOCK_TEXT];
	int sent, firstClient;
	float now = GetEngineTime();
	bool live = view.state == TIMER_RUNNING || view.state == TIMER_SETUP;
	bool own = view.state == TIMER_WON || view.state == TIMER_FINISHED; // the text has the player's best in it
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Mvm_IsHuman(client))
		{
			continue;
		}
		Timer_Read(client, view.wave, live, now);
		if (!s_bTimerOn[client])
		{
			continue;
		}
		int clock = s_iTimerClock[client];
		if (own)
		{
			view.waveBest = s_iTimerWaveBest[client];
			view.runBest = s_iTimerRunBest[client];
			Timer_CenterText(view, clock, text, sizeof(text));
		}
		else
		{
			if (same[clock][0] == '\0')
			{
				Timer_CenterText(view, clock, same[clock], sizeof(same[]));
			}
			strcopy(text, sizeof(text), same[clock]);
		}
		sent++;
		if (firstClient == 0)
		{
			firstClient = client;
			first = text;
		}
		RunClock_Send(client, text, now);
	}
	int what = view.wave * 10 + view.state + 1;
	if (firstClient != 0 && s_iTimerLogged != what && (view.state != TIMER_RUNNING || view.waveMs >= TIMER_LOG_AT))
	{
		s_iTimerLogged = what;
		Timer_Log(view, firstClient, first, sent);
	}
}

/** What the first player with the timer on was sent, without names. */
static void Timer_Log(TimerView view, int client, char text[RUNCLOCK_TEXT], int sent)
{
	char map[PLATFORM_MAX_PATH], popfile[PLATFORM_MAX_PATH], side[256];
	GetCurrentMap(map, sizeof(map));
	Mvm_Popfile(popfile, sizeof(popfile));
	Timer_Side(client, view, false, side, sizeof(side));
	TrimString(side);
	ReplaceString(text, sizeof(text), "\n", " / ");
	ReplaceString(side, sizeof(side), "\n", " / ");
	LogMessage("timer: wave %d of %s (%s), center \"%s\" to %d players, side \"%s\"", view.wave, map, popfile, text, sent,
		side[0] == '\0' ? "off" : side);
}

/** titan-hud is about to draw the player's right panel. */
public void TitanHud_OnPanelRefresh(int client)
{
	if (!Mvm_IsHuman(client))
	{
		return;
	}
	NetStorm_Panel(client); // the countdown of an Overcharge Storm, on every map (charge-network.sp)
	TitanHud_ClearPanel(client, TIMER_OWNER);
	if (!Mvm_Playing())
	{
		return;
	}
	TimerView view;
	Timer_View(view);
	char text[256];
	if (Timer_Side(client, view, true, text, sizeof(text)))
	{
		TitanHud_SetPanelLine(client, TIMER_OWNER, TIMER_ORDER, text);
		Timer_LogStars(client, view);
	}
}

/** Once per lost star: what the first panel drawn after it says, without names. */
static void Timer_LogStars(int client, TimerView view)
{
	int limits[RATING_TIMES];
	if (view.state != TIMER_RUNNING || Timer_Setting(client, "mvmTimesStars", 1) == 0
		|| Timer_Setting(client, "mvmTimerClock", TIMER_CLOCK_BOTH) != TIMER_CLOCK_BOTH)
	{
		return; // this player does not see both lines of stars
	}
	int wave = Rating_WaveLimits(view.wave, limits) ? Rating_Stars(view.waveMs, limits) : 0;
	int mission = Rating_MissionLimits(limits) ? Rating_Stars(view.runMs, limits) : 0;
	int before = s_iTimerStars;
	s_iTimerStars = Timer_StarsLeft(wave, mission);
	if (!Timer_StarLost(before, s_iTimerStars))
	{
		return;
	}
	char side[256], clock[TIMES_LEN];
	Timer_Side(client, view, false, side, sizeof(side));
	TrimString(side);
	ReplaceString(side, sizeof(side), "\n", " / ");
	Times_Text(view.waveMs, clock, sizeof(clock));
	LogMessage("timer: a star less at %s of wave %d, side \"%s\"", clock, view.wave, side);
}

/** The player's lines of the right panel, the wave and then the mission. False when there are none. */
static bool Timer_Side(int client, TimerView view, bool names, char[] out, int maxlen)
{
	out[0] = '\0';
	if (view.wave < 1 || Timer_Setting(client, "mvmTimes", 1) == 0) // wave 0: no mission yet
	{
		return false;
	}
	int show = (Timer_Setting(client, "mvmTimesPr", 1) != 0 ? TIMER_SHOW_PR : 0)
		| (Timer_Setting(client, "mvmTimesWr", 1) != 0 ? TIMER_SHOW_WR : 0)
		| (Rating_Answered() && Timer_Setting(client, "mvmTimesStars", 1) != 0 ? TIMER_SHOW_STARS : 0);
	int clock = Timer_Setting(client, "mvmTimerClock", TIMER_CLOCK_BOTH);
	bool counting = view.state == TIMER_RUNNING;
	// A lost try is over: its wave starts again at 0:00.
	int lost = view.state == TIMER_LOST ? view.waveMs : 0;
	char title[16], holder[64], wave[160], mission[160];
	int limits[RATING_TIMES];
	bool known;
	int state = Times_State();
	if (clock != TIMER_CLOCK_RUN)
	{
		known = Rating_WaveLimits(view.wave, limits);
		Timer_Record(view.wave, names, holder, sizeof(holder));
		FormatEx(title, sizeof(title), "Wave %d", view.wave);
		Timer_PanelText(title, show, Times_WaveBest(client, view.wave), Times_WaveBest(0, view.wave), holder, view.waveMs - lost,
			counting, known, limits, clock == TIMER_CLOCK_BOTH ? TIMES_STATE_RANKED : state, wave, sizeof(wave),
			Rating_Estimated());
	}
	if (clock != TIMER_CLOCK_WAVE)
	{
		known = Rating_MissionLimits(limits);
		Timer_Record(0, names, holder, sizeof(holder));
		Timer_PanelText("Mission", show, Times_MissionBest(client), Times_MissionBest(0), holder, view.runMs - lost,
			counting, known, limits, state, mission, sizeof(mission), Rating_Estimated());
	}
	Timer_JoinPanel(wave, mission, out, maxlen);
	if (out[0] == '\0')
	{
		return false;
	}
	StrCat(out, maxlen, " \n"); // the end of a block for titan-hud
	return true;
}

/** Who holds the record of a wave, 0 the mission; empty when the website did not say. */
static void Timer_Record(int wave, bool names, char[] holder, int maxlen)
{
	if (!names || !Times_BestHolder(wave, holder, maxlen))
	{
		holder[0] = '\0';
	}
	Timer_Holder(holder);
}
