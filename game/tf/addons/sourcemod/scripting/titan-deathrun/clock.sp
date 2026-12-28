// titan-deathrun: the clock of a run in the center panel and the records in the right panel (#4164). The
// drawing is titan/run-clock.inc, the texts of PR and WR are titan/run-times.inc, both shared with the timer of
// MvM; so are the settings of the account: mvmTimer (the clock), mvmTimes (the right panel), mvmTimesPr and
// mvmTimesWr (its lines). Maps have no star times yet, so there is no line of stars.

#define CLOCK_RATE 0.1        // seconds between two draws
#define CLOCK_REST 0.5        // seconds between two looks at the settings
#define CLOCK_HOLD 12.0       // seconds a final time stays
#define CLOCK_OWNER "deathrun-timer"
#define CLOCK_ORDER 10        // above tracked contracts, as the timer of MvM

static float s_flClockNext;
static float s_flClockRead[MAXPLAYERS + 1];
static float s_flClockHold[MAXPLAYERS + 1];
static bool s_bClockOn[MAXPLAYERS + 1];

/** A new round: no final time stays. */
void Clock_Clear()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		s_flClockHold[client] = 0.0;
	}
}

/** Another map: the time of the engine goes on, the panels are gone. */
void Clock_OnMapStart()
{
	s_flClockNext = 0.0;
	for (int client = 0; client <= MaxClients; client++)
	{
		Clock_OnDisconnect(client);
	}
}

void Clock_OnDisconnect(int client)
{
	RunClock_Reset(client);
	s_flClockHold[client] = 0.0;
	s_flClockRead[client] = 0.0;
}

void Clock_OnFinish(int client)
{
	s_flClockHold[client] = GetEngineTime() + CLOCK_HOLD;
	s_flClockNext = 0.0;
}

/** A setting of the player, or its default while the account is not loaded. */
static int Clock_Setting(int client, const char[] key, int fallback)
{
	int value;
	return g_bApi && TitanAPI_GetSetting(client, key, value) ? value : fallback;
}

void Clock_OnGameFrame()
{
	float now = GetEngineTime();
	if (now < s_flClockNext)
	{
		return;
	}
	s_flClockNext = now + CLOCK_RATE;
	char running[RUNCLOCK_TEXT], text[RUNCLOCK_TEXT];
	Dr_CenterText(DR_RUNNING, Runs_Ms(), 0, g_bDrFree, running, sizeof(running));
	for (int client = 1; client <= MaxClients; client++)
	{
		bool runs = g_bDrRound && g_DrRun[client].state == DR_RUNNING;
		bool done = g_DrRun[client].state == DR_DONE && now < s_flClockHold[client];
		if ((!runs && !done) || !Dr_IsHuman(client))
		{
			continue;
		}
		if (now - s_flClockRead[client] >= CLOCK_REST)
		{
			s_flClockRead[client] = now;
			s_bClockOn[client] = Clock_Setting(client, "mvmTimer", 1) != 0;
		}
		if (!s_bClockOn[client])
		{
			continue;
		}
		if (runs)
		{
			RunClock_Send(client, running, now);
			continue;
		}
		Dr_CenterText(DR_DONE, g_DrRun[client].ms, g_DrRun[client].best, g_DrRun[client].free, text, sizeof(text));
		RunClock_Send(client, text, now);
	}
}

/** titan-hud is about to draw the player's right panel. */
public void TitanHud_OnPanelRefresh(int client)
{
	if (!Dr_IsHuman(client))
	{
		return;
	}
	TitanHud_ClearPanel(client, CLOCK_OWNER);
	// On a map without a start and finish there is nothing to beat.
	if (!g_bDrMode || !g_bDrAreas || Clock_Setting(client, "mvmTimes", 1) == 0)
	{
		return;
	}
	int show = (Clock_Setting(client, "mvmTimesPr", 1) != 0 ? TIMER_SHOW_PR : 0)
		| (Clock_Setting(client, "mvmTimesWr", 1) != 0 ? TIMER_SHOW_WR : 0);
	bool done = g_DrRun[client].state == DR_DONE;
	bool runs = g_bDrRound && g_DrRun[client].state == DR_RUNNING;
	bool free = done ? g_DrRun[client].free : g_bDrFree;
	int list = free ? 1 : 0;
	char text[256];
	Dr_PanelText(show, g_iDrGroup, free, Records_Best(client, list), g_iDrRecord[list], g_sDrHolder[list],
		done ? g_DrRun[client].ms : Runs_Ms(), runs, text, sizeof(text));
	if (text[0] != '\0')
	{
		TitanHud_SetPanelLine(client, CLOCK_OWNER, CLOCK_ORDER, text);
	}
}
