// titan-autoplay: TF2's own bots in Slender Fortress run from the boss (#6319).
//
// They fill the rounds and walk with TF2's bot brain, which knows no boss: a boss is a `base_npc` of the CBaseNPC
// extension and no enemy to it. The old sf2bots plugin, which leads them to the pages, looks for a
// `monster_generic`, a kind of boss the mode no longer has. So they walked straight into it.
//
// While a boss scares a bot, the survivor of slender.sp walks for it: the same rules as for an AFK player (near, or near
// and in sight, and a few seconds after that). Then TF2's brain and sf2bots have it back. This needs neither
// titan_autoplay_enabled nor the setting of the mode, which are about AFK players.

#define SLENDER_BOT_LOOK 0.3   // seconds between two looks of one bot, with at most one trace each

static ConVar s_cvBotsFlee;
static bool s_bRuns[MAXPLAYERS + 1];
static float s_flLookAt[MAXPLAYERS + 1];
static float s_flRunSince[MAXPLAYERS + 1];
static Profiler s_hBotCost;

// One line in the log for each map.
static int s_iRuns;
static float s_flRunSeconds;
static float s_flBotMs;
static float s_flBotWorst;
static float s_flBotTickMs;
static int s_iBotTick;
static int s_iBotTicks;

void SlenderBots_Init()
{
	s_cvBotsFlee = CreateConVar("titan_slender_bots_flee", "1",
		"The bots that fill Slender Fortress run from a boss that is near (#6319): 0 off, 1 on", _, true, 0.0, true, 1.0);
	s_hBotCost = new Profiler();
}

void SlenderBots_OnMapStart()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		SlenderBots_Reset(i);
	}
}

/** A new life, or a new bot. Their looks are spread over the ticks. */
void SlenderBots_Reset(int client)
{
	s_bRuns[client] = false;
	s_flLookAt[client] = GetGameTime() + GetTickInterval() * float(client % 20);
	Slender_Reset(client); // a time of the map before is no fright
}

/** What it did on this map, for the log. */
void SlenderBots_Report()
{
	if (s_iRuns > 0)
	{
		LogMessage("slender bots: ran from a boss %d times, %.0f seconds together, %.3f ms a tick on average and %.2f ms at most (#6319)",
			s_iRuns, s_flRunSeconds, s_flBotMs / float(s_iBotTicks > 0 ? s_iBotTicks : 1), s_flBotWorst);
	}
	s_iRuns = 0;
	s_flRunSeconds = 0.0;
	s_flBotMs = 0.0;
	s_flBotWorst = 0.0;
	s_flBotTickMs = 0.0;
	s_iBotTicks = 0;
}

/** Does this bot run from a boss now? Asked every tick for every living bot, so it mostly answers from what it knows. */
bool SlenderBots_Drives(int client)
{
	if (g_ModeOwn != ModeOwn_Slender || !IsFakeClient(client))
	{
		return false;
	}
	float now = GetGameTime();
	if (s_bRuns[client])
	{
		if (s_cvBotsFlee.BoolValue && Slender_IsRunning(client, now))
		{
			return true;
		}
		s_bRuns[client] = false;
		s_flRunSeconds += now - s_flRunSince[client];
		s_flLookAt[client] = now + SLENDER_BOT_LOOK;
		return false;
	}
	if (now < s_flLookAt[client] || !s_cvBotsFlee.BoolValue)
	{
		return false;
	}
	s_flLookAt[client] = now + SLENDER_BOT_LOOK;
	s_hBotCost.Start();
	bool scared = Slender_Scares(client, now) && Nav_Ready();
	if (scared)
	{
		Drive_Reset(client);
		Slender_KeepRunning(client, now);
		s_bRuns[client] = true;
		s_flRunSince[client] = now;
		s_iRuns++;
	}
	s_hBotCost.Stop();
	SlenderBots_Cost(client, s_hBotCost.Time * 1000.0);
	return scared;
}

/** Time spent on a bot in this tick; nothing for an AFK player. */
void SlenderBots_Cost(int client, float ms)
{
	if (!IsFakeClient(client))
	{
		return;
	}
	int tick = GetGameTickCount();
	if (tick != s_iBotTick)
	{
		s_iBotTick = tick;
		s_flBotTickMs = 0.0;
		s_iBotTicks++;
	}
	s_flBotTickMs += ms;
	s_flBotMs += ms;
	s_flBotWorst = s_flBotTickMs > s_flBotWorst ? s_flBotTickMs : s_flBotWorst;
}
