// titan-mvm: the guide of the Machine Attacks maps (#1603). It knows the map's current goal from the
// map's guide file (guide-file.sp) and stays quiet while the team gets on. Without progress it says
// what to do in chat (45 s), marks the goal through walls (90 s), then does both with more detail
// (3 min) and again every 2 min. !hint shows the goal at any time, !hint off turns the help off.
// Progress is a step done, the goal used, someone closer to it, a tank (or the boss of a boss step)
// damaged, and for a while a robot killed. The clock stands still in story scenes, between waves,
// with nobody active, and when the stall watch (stall.sp) says that no robots come.
// After a load in the middle of a round the step is not known: no help until the next round.

#define GUIDE_TICK 1.0
#define GUIDE_CLOSER 200.0        // units nearer to the goal that count as progress
#define GUIDE_ASK_WAIT 3.0        // seconds between two !hint of one player

static ConVar s_cvGuide, s_cvGuideChat, s_cvGuideMark, s_cvGuideMore, s_cvGuideRepeat;
static ConVar s_cvGuideFight, s_cvGuideNew, s_cvGuideNewSteps, s_cvGuideSeconds;
static Cookie s_hGuideOff, s_hGuideDone;

static const char s_sGuideKind[][] = { "", "chat", "marker", "chat and marker" }; // by stage

static bool s_bGuideKnown;     // the round's steps were followed from its start
static bool s_bGuideStarted;   // the current step has begun
static int s_iGuideStep;
static int s_iGuideCount;      // `done` outputs of the step so far
static int s_iGuideHints;      // hints shown in this step
static float s_fGuideBegan;
static float s_fGuideStuck;    // seconds without progress, pauses left out
static float s_fGuideGoal;     // the same, robots killed not counted
static float s_fGuideBest;     // nearest anyone was to the goal in this step
static float s_fGuideLongest;  // longest time stuck in this step

static bool s_bGuideOff[MAXPLAYERS + 1];
static int s_iGuideDone[MAXPLAYERS + 1];   // steps this player saw done, on any map
static int s_iGuideStage[MAXPLAYERS + 1];
static float s_fGuideAsk[MAXPLAYERS + 1];

void Guide_Init()
{
	s_cvGuide = CreateConVar("titan_mvm_guide", "1", "Guide on Machine Attacks maps: help when the team is stuck, and !hint (0 off)", _, true, 0.0, true, 1.0);
	s_cvGuideChat = CreateConVar("titan_mvm_guide_chat", "45", "Seconds without progress until a chat line says what to do", _, true, 5.0, true, 900.0);
	s_cvGuideMark = CreateConVar("titan_mvm_guide_mark", "90", "Seconds without progress until a marker shows the goal", _, true, 5.0, true, 900.0);
	s_cvGuideMore = CreateConVar("titan_mvm_guide_more", "180", "Seconds without progress until both come again with more detail", _, true, 5.0, true, 1800.0);
	s_cvGuideRepeat = CreateConVar("titan_mvm_guide_repeat", "120", "Seconds between two hints after that", _, true, 30.0, true, 1800.0);
	s_cvGuideFight = CreateConVar("titan_mvm_guide_fight", "120", "Robots killed count as progress until this many seconds without anything done for the goal", _, true, 0.0, true, 1800.0);
	s_cvGuideNew = CreateConVar("titan_mvm_guide_new", "0.6", "New players get help after this share of the time", _, true, 0.1, true, 1.0);
	s_cvGuideNewSteps = CreateConVar("titan_mvm_guide_new_steps", "20", "A player is new until this many steps were done with them", _, true, 0.0, true, 1000.0);
	s_cvGuideSeconds = CreateConVar("titan_mvm_guide_seconds", "30", "Seconds the marker stays without progress", _, true, 3.0, true, 120.0);
	if (GetFeatureStatus(FeatureType_Native, "Cookie.Cookie") == FeatureStatus_Available)
	{
		s_hGuideOff = new Cookie("titan_mvm_guide_off", "Machine Attacks hints (1 off, 0 on)", CookieAccess_Private);
		s_hGuideDone = new Cookie("titan_mvm_guide_done", "Machine Attacks steps done", CookieAccess_Private);
	}
	RegConsoleCmd("sm_hint", Command_GuideHint, "Show what to do next on a Machine Attacks map (!hint off and !hint on for the automatic hints)");
	HookEvent("teamplay_round_start", Guide_OnRound, EventHookMode_PostNoCopy);
	HookEvent("mvm_begin_wave", Guide_OnWave, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Guide_OnWaveDone, EventHookMode_PostNoCopy);
	HookEvent("mvm_tank_destroyed_by_players", Guide_OnTank, EventHookMode_PostNoCopy);
	HookEvent("player_death", Guide_OnDeath);
	HookEvent("player_hurt", Guide_OnHurt);
	HookEventEx("npc_hurt", Guide_OnNpcHurt, EventHookMode_PostNoCopy);
	CreateTimer(GUIDE_TICK, Timer_Guide, _, TIMER_REPEAT);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client))
		{
			Guide_OnCookies(client);
		}
	}
}

void Guide_OnMapStart()
{
	s_bGuideKnown = false;
	Guide_Go(0);
	GuideFile_Load();
}

void Guide_OnMapEnd()
{
	s_bGuideKnown = false;
	GuideFile_Clear();
}

void Guide_OnPluginEnd()
{
	Guide_HideAll();
}

void Guide_OnDisconnect(int client)
{
	s_bGuideOff[client] = false;
	s_iGuideDone[client] = 0;
	s_iGuideStage[client] = GUIDE_QUIET;
	Guide_Unmark(client);
	s_fGuideAsk[client] = 0.0;
}

/** From OnClientCookiesCached, and at a late load. */
void Guide_OnCookies(int client)
{
	if (s_hGuideOff == null || !AreClientCookiesCached(client))
	{
		return;
	}
	char saved[12];
	s_hGuideOff.Get(client, saved, sizeof(saved));
	s_bGuideOff[client] = StrEqual(saved, "1");
	s_hGuideDone.Get(client, saved, sizeof(saved));
	s_iGuideDone[client] = StringToInt(saved);
}

/** A round starts, also after a lost wave: the map is as new, so its wave's first step is next. */
public void Guide_OnRound(Event event, const char[] name, bool dontBroadcast)
{
	if (g_GuideSteps == null)
	{
		return;
	}
	s_bGuideKnown = true;
	Guide_Go(Guide_FirstOf(Mvm_CurrentWave()));
}

public void Guide_OnWave(Event event, const char[] name, bool dontBroadcast)
{
	if (g_GuideSteps == null || !s_bGuideKnown)
	{
		return;
	}
	int first = Guide_FirstOf(Mvm_CurrentWave());
	if (first > s_iGuideStep && first < g_GuideSteps.Length)
	{
		Guide_Go(first);
	}
	Guide_Signal("wave_start");
}

public void Guide_OnWaveDone(Event event, const char[] name, bool dontBroadcast)
{
	Guide_Signal("wave_complete");
}

public void Guide_OnTank(Event event, const char[] name, bool dontBroadcast)
{
	Guide_Signal("tank_destroyed");
}

public void Guide_OnDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (g_GuideSteps == null || !Guide_FightCounts(s_fGuideGoal, s_cvGuideFight.FloatValue))
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (Guide_IsRobot(victim) && Mvm_IsHuman(GetClientOfUserId(event.GetInt("attacker"))))
	{
		Guide_Reset();
	}
}

public void Guide_OnHurt(Event event, const char[] name, bool dontBroadcast)
{
	GuideStep step;
	if (!Guide_Current(step) || !step.boss)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (Guide_IsRobot(victim) && GetEntProp(victim, Prop_Send, "m_bIsMiniBoss") != 0
		&& Mvm_IsHuman(GetClientOfUserId(event.GetInt("attacker"))))
	{
		Guide_Progress();
	}
}

public void Guide_OnNpcHurt(Event event, const char[] name, bool dontBroadcast)
{
	if (g_GuideSteps != null)
	{
		Guide_Progress();
	}
}

/** Something a guide file can name happened: an entity output, a wave event, a tank destroyed. */
void Guide_Signal(const char[] sig)
{
	if (g_GuideSteps == null || !s_bGuideKnown)
	{
		return;
	}
	GuideStep step;
	for (int i = s_iGuideStep; i < g_GuideSteps.Length; i++)
	{
		g_GuideSteps.GetArray(i, step);
		if (!Guide_InList(step.done, sig))
		{
			continue;
		}
		if (i != s_iGuideStep)
		{
			Guide_Go(i); // the map went on without the steps before it
		}
		if (++s_iGuideCount < step.count)
		{
			Guide_Progress();
			break;
		}
		Guide_Finish(step);
		break;
	}
	// The end of one step can be the start of the next.
	for (int i = s_iGuideStep; i < g_GuideSteps.Length; i++)
	{
		g_GuideSteps.GetArray(i, step);
		if (Guide_InList(step.start, sig))
		{
			if (i != s_iGuideStep)
			{
				Guide_Go(i);
			}
			if (!s_bGuideStarted)
			{
				s_bGuideStarted = true;
				s_fGuideBegan = GetGameTime();
			}
			return;
		}
	}
	if (Guide_Current(step) && Guide_InList(step.use, sig))
	{
		Guide_Progress();
	}
}

static void Guide_Finish(GuideStep step)
{
	LogMessage("titan-mvm: guide step done: map %s, step %s, hints %d, longest stuck %d s, took %d s",
		g_sGuideMap, step.id, s_iGuideHints, RoundToFloor(s_fGuideLongest), RoundToFloor(GetGameTime() - s_fGuideBegan));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Guide_Plays(client))
		{
			s_iGuideDone[client]++;
			if (s_hGuideDone != null && AreClientCookiesCached(client))
			{
				char saved[12];
				IntToString(s_iGuideDone[client], saved, sizeof(saved));
				s_hGuideDone.Set(client, saved);
			}
		}
	}
	Guide_Go(s_iGuideStep + 1);
}

/** Step `index` is next. It begins at once, or at its `start` output. */
static void Guide_Go(int index)
{
	s_iGuideStep = index;
	s_iGuideCount = 0;
	s_iGuideHints = 0;
	s_fGuideBest = -1.0;
	s_fGuideLongest = 0.0;
	s_fGuideBegan = GetGameTime();
	s_bGuideStarted = false;
	GuideStep step;
	if (g_GuideSteps != null && index < g_GuideSteps.Length)
	{
		g_GuideSteps.GetArray(index, step);
		s_bGuideStarted = step.start[0] == '\0';
	}
	Guide_Progress();
}

/** The first step of a wave, or past the last one when the file says nothing about that wave. */
static int Guide_FirstOf(int wave)
{
	GuideStep step;
	for (int i = 0; i < g_GuideSteps.Length; i++)
	{
		g_GuideSteps.GetArray(i, step);
		if (step.wave >= wave || (step.wave == 0 && wave <= 1))
		{
			return i;
		}
	}
	return g_GuideSteps.Length;
}

/** The team did something for the goal. */
static void Guide_Progress()
{
	s_fGuideGoal = 0.0;
	Guide_Reset();
}

static void Guide_Reset()
{
	s_fGuideStuck = 0.0;
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iGuideStage[client] = GUIDE_QUIET;
	}
	Guide_HideAll();
}

/** The step the team is at, once it has begun and its story scene is over. */
static bool Guide_Current(GuideStep step)
{
	if (g_GuideSteps == null || !s_bGuideKnown || !s_bGuideStarted || s_iGuideStep >= g_GuideSteps.Length)
	{
		return false;
	}
	g_GuideSteps.GetArray(s_iGuideStep, step);
	return GetGameTime() >= s_fGuideBegan + step.wait;
}

public Action Timer_Guide(Handle timer)
{
	GuideStep step;
	if (!s_cvGuide.BoolValue || !Guide_Current(step) || Mission_BetweenWaves()
		|| GameRules_GetRoundState() != RoundState_RoundRunning || (step.robots && Stall_NoRobots()))
	{
		return Plugin_Continue;
	}
	float near = -1.0, pos[3];
	int active = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Guide_Plays(client) || TitanAfk_Is(client))
		{
			continue;
		}
		active++;
		if (IsPlayerAlive(client))
		{
			GetClientAbsOrigin(client, pos);
			float distance = GetVectorDistance(pos, step.at);
			if (near < 0.0 || distance < near)
			{
				near = distance;
			}
		}
	}
	if (active == 0)
	{
		return Plugin_Continue;
	}
	s_fGuideStuck += GUIDE_TICK;
	s_fGuideGoal += GUIDE_TICK;
	if (s_fGuideStuck > s_fGuideLongest)
	{
		s_fGuideLongest = s_fGuideStuck;
	}
	if (near >= 0.0 && Guide_Closer(s_fGuideBest, near, GUIDE_CLOSER))
	{
		s_fGuideBest = near;
		Guide_Progress();
		return Plugin_Continue;
	}
	Guide_Help(step);
	return Plugin_Continue;
}

/** Give every player the help that is due for them, and log what was shown. */
static void Guide_Help(GuideStep step)
{
	int shown = 0, highest = GUIDE_QUIET;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_bGuideOff[client] || !Guide_Plays(client) || TitanAfk_Is(client))
		{
			continue;
		}
		float factor = s_iGuideDone[client] < s_cvGuideNewSteps.IntValue ? s_cvGuideNew.FloatValue : 1.0;
		int stage = Guide_Stage(s_fGuideStuck, factor, s_cvGuideChat.FloatValue, s_cvGuideMark.FloatValue,
			s_cvGuideMore.FloatValue, s_cvGuideRepeat.FloatValue);
		if (stage <= s_iGuideStage[client])
		{
			continue;
		}
		s_iGuideStage[client] = stage;
		if (stage != GUIDE_MARK)
		{
			Guide_Say(client, step, stage >= GUIDE_MORE);
		}
		if (stage >= GUIDE_MARK)
		{
			Guide_Mark(client, step, s_cvGuideSeconds.FloatValue);
		}
		shown++;
		if (stage > highest)
		{
			highest = stage;
		}
	}
	if (shown > 0)
	{
		s_iGuideHints++;
		LogMessage("titan-mvm: guide hint: map %s, step %s, stuck %d s, %s, %d players", g_sGuideMap, step.id,
			RoundToFloor(s_fGuideStuck), s_sGuideKind[highest > GUIDE_MORE ? GUIDE_MORE : highest], shown);
	}
}

/** !hint: the goal and its marker, to this player only. !hint on and !hint off: the automatic hints. */
public Action Command_GuideHint(int client, int args)
{
	if (!Mvm_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char arg[8];
	GetCmdArg(1, arg, sizeof(arg));
	bool off = StrEqual(arg, "off", false);
	if (off || StrEqual(arg, "on", false))
	{
		s_bGuideOff[client] = off;
		if (s_hGuideOff != null)
		{
			s_hGuideOff.Set(client, off ? "1" : "0");
		}
		Titan_PrintToChat(client, "%s", off ? "Hints are off. !hint still shows the goal, !hint on brings them back." : "Hints are on.");
		return Plugin_Handled;
	}
	if (GetGameTime() < s_fGuideAsk[client] && s_fGuideAsk[client] - GetGameTime() <= GUIDE_ASK_WAIT)
	{
		return Plugin_Handled;
	}
	s_fGuideAsk[client] = GetGameTime() + GUIDE_ASK_WAIT;
	GuideStep step;
	if (!s_cvGuide.BoolValue || g_GuideSteps == null)
	{
		Titan_PrintToChat(client, "There is no guide for this map.");
	}
	else if (Guide_Current(step))
	{
		Guide_Say(client, step, true);
		Guide_Mark(client, step, s_cvGuideSeconds.FloatValue);
	}
	else if (!s_bGuideKnown)
	{
		Titan_PrintToChat(client, "The guide starts with the next round.");
	}
	else if (s_iGuideStep >= g_GuideSteps.Length)
	{
		Titan_PrintToChat(client, "Every goal of this map is done.");
	}
	else
	{
		Titan_PrintToChat(client, "The next goal is not open yet. Try again in a moment.");
	}
	return Plugin_Handled;
}

static bool Guide_Plays(int client)
{
	return Mvm_IsHuman(client) && TF2_GetClientTeam(client) == TFTeam_Red;
}

static bool Guide_IsRobot(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && IsFakeClient(client) && TF2_GetClientTeam(client) == TFTeam_Blue;
}
