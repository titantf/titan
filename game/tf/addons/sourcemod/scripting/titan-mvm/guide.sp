// titan-mvm: the guide of the Machine Attacks maps (#1603). It knows the map's current goal from the
// map's guide file (guide-file.sp) and stays quiet while the team gets on. Without progress it says
// what to do in chat (45 s), marks the goal through walls (90 s), shows the way with the next door or
// stairs (135 s), draws a trail (3 min), then says exactly what to do (225 s) and again every 2 min.
// !hint (guide-ask.sp) starts at the marker at any time, !hint off turns the automatic help off.
// Progress is a step done, the goal used, someone much closer to it, a tank (or the boss of a boss step)
// damaged, and for a while a robot killed (in a fight step always). The clock stands still in story scenes,
// between waves, with nobody active, and when the stall watch (stall.sp) says that no robots come.

#include <titan/common/setting>

#define GUIDE_TICK 1.0
#define GUIDE_CLOSER 600.0        // units nearer to the goal that count as progress: not a walk around a room

/** Where the team is in the guide. */
enum GuideWhere
{
	GuideWhere_None = 0, // no guide here
	GuideWhere_Unknown,  // loaded in the middle of a round: no help until the next one
	GuideWhere_Done,     // past the last step
	GuideWhere_Soon,     // the step is known, but its story scene runs or it has not begun
	GuideWhere_Open
}

ConVar g_cvGuideChat, g_cvGuideRepeat, g_cvGuideSeconds;
int g_iGuideShown;                // the highest help the team got by itself in this step
static ConVar s_cvGuide, s_cvGuideMark, s_cvGuideMore;
static ConVar s_cvGuideFight, s_cvGuideNew, s_cvGuideNewSteps;
static Cookie s_hGuideOff, s_hGuideDone;

#include "guide-ask.sp"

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

void Guide_Init()
{
	s_cvGuide = CreateConVar("titan_mvm_guide", "1", "Guide on Machine Attacks maps: help when the team is stuck, and !hint (0 off)", _, true, 0.0, true, 1.0);
	g_cvGuideChat = CreateConVar("titan_mvm_guide_chat", "45", "Seconds without progress until a chat line says what to do", _, true, 5.0, true, 900.0);
	s_cvGuideMark = CreateConVar("titan_mvm_guide_mark", "90", "Seconds without progress until a marker shows the goal", _, true, 5.0, true, 900.0);
	s_cvGuideMore = CreateConVar("titan_mvm_guide_more", "135", "Seconds without progress until the way there is shown; a trail and the exact action follow as far apart as this is from the marker", _, true, 5.0, true, 1800.0);
	g_cvGuideRepeat = CreateConVar("titan_mvm_guide_repeat", "120", "Seconds between two hints after that", _, true, 30.0, true, 1800.0);
	s_cvGuideFight = CreateConVar("titan_mvm_guide_fight", "120", "Robots killed count as progress until this many seconds without anything done for the goal", _, true, 0.0, true, 1800.0);
	s_cvGuideNew = CreateConVar("titan_mvm_guide_new", "0.6", "New players get help after this share of the time", _, true, 0.1, true, 1.0);
	s_cvGuideNewSteps = CreateConVar("titan_mvm_guide_new_steps", "20", "A player is new until this many steps were done with them", _, true, 0.0, true, 1000.0);
	g_cvGuideSeconds = CreateConVar("titan_mvm_guide_seconds", "60", "Seconds the marker, the way and the trail stay, or until the goal is done", _, true, 3.0, true, 120.0);
	if (GetFeatureStatus(FeatureType_Native, "Cookie.Cookie") == FeatureStatus_Available)
	{
		s_hGuideOff = new Cookie("titan_mvm_guide_off", "Machine Attacks hints (1 off, 0 on)", CookieAccess_Private);
		s_hGuideDone = new Cookie("titan_mvm_guide_done", "Machine Attacks steps done", CookieAccess_Private);
	}
	RegConsoleCmd("sm_hint", Command_GuideHint, "Show the team what to do next and where on a Machine Attacks map, more each time (!hint off and !hint on for the automatic hints)");
	Guide_RouteInit();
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
	Guide_RouteMapStart();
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
	Guide_RouteCleanup();
}

void Guide_OnDisconnect(int client)
{
	s_bGuideOff[client] = false;
	s_iGuideDone[client] = 0;
	s_iGuideStage[client] = GUIDE_QUIET;
	Guide_Unmark(client);
	Guide_RouteStop(client, false);
	Guide_AskForget(client);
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
	GuideStep step;
	bool fight = Guide_Current(step) && step.fight;
	if (g_GuideSteps == null || !(fight || Guide_FightCounts(s_fGuideGoal, s_cvGuideFight.FloatValue))
		|| !Guide_IsRobot(GetClientOfUserId(event.GetInt("userid"))) || !Mvm_IsHuman(GetClientOfUserId(event.GetInt("attacker"))))
	{
		return;
	}
	if (fight)
	{
		Guide_Progress();
	}
	Guide_Reset();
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
	int found = Guide_Find(sig, true);
	if (found != -1)
	{
		if (found != s_iGuideStep)
		{
			Guide_Go(found); // the map went on without the steps before it
		}
		g_GuideSteps.GetArray(found, step);
		if (++s_iGuideCount < step.count)
		{
			Guide_Progress();
		}
		else
		{
			Guide_Finish(step);
		}
	}
	// The end of one step can be the start of the next.
	found = Guide_Find(sig, false);
	if (found != -1)
	{
		if (found != s_iGuideStep)
		{
			Guide_Go(found);
		}
		if (!s_bGuideStarted)
		{
			s_bGuideStarted = true;
			s_fGuideBegan = GetGameTime();
		}
		return;
	}
	if (Guide_Current(step) && Guide_InList(step.use, sig) && Guide_SpotUsed(sig))
	{
		Guide_Progress();
	}
}

/** The first step from the current one on that ends (`done`) or begins at `sig`, -1 for none.
 *  Only in the current step's wave: a tank or a wave start of this wave is not one of a later wave. */
static int Guide_Find(const char[] sig, bool done)
{
	GuideStep step;
	int wave = 0;
	for (int i = s_iGuideStep; i < g_GuideSteps.Length; i++)
	{
		g_GuideSteps.GetArray(i, step);
		if (i == s_iGuideStep)
		{
			wave = step.wave;
		}
		else if (!Guide_SameWave(wave, step.wave))
		{
			return -1;
		}
		if (Guide_InList(done ? step.done : step.start, sig))
		{
			return i;
		}
	}
	return -1;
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
	g_iGuideShown = GUIDE_QUIET;
	Guide_AskStep();
	Guide_HideAll();
	GuideStep step;
	if (g_GuideSteps != null && index < g_GuideSteps.Length)
	{
		g_GuideSteps.GetArray(index, step);
		s_bGuideStarted = step.start[0] == '\0';
		Guide_SpotsLoad(step);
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
	Guide_AskProgress();
	Guide_Reset();
}

/** The clock starts again. What is on the screen stays: the goal is still to be done. */
static void Guide_Reset()
{
	s_fGuideStuck = 0.0;
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iGuideStage[client] = GUIDE_QUIET;
	}
}

/** The step the team is at, once it has begun and its story scene is over. */
static bool Guide_Current(GuideStep step)
{
	return Guide_Where(step) == GuideWhere_Open;
}

/** The team is at a boss fight, its story scene included (stuck.sp asks). */
bool Guide_BossFight()
{
	GuideStep step;
	return Guide_Where(step) >= GuideWhere_Soon && s_bGuideStarted && step.boss;
}

/** Where the team is, and the step from GuideWhere_Soon on. */
GuideWhere Guide_Where(GuideStep step)
{
	if (g_GuideSteps == null || !s_cvGuide.BoolValue)
	{
		return GuideWhere_None;
	}
	if (!s_bGuideKnown)
	{
		return GuideWhere_Unknown;
	}
	if (s_iGuideStep >= g_GuideSteps.Length)
	{
		return GuideWhere_Done;
	}
	g_GuideSteps.GetArray(s_iGuideStep, step);
	return s_bGuideStarted && GetGameTime() >= s_fGuideBegan + step.wait ? GuideWhere_Open : GuideWhere_Soon;
}

public Action Timer_Guide(Handle timer)
{
	GuideStep step;
	GuideWhere where = Guide_Where(step);
	if (where >= GuideWhere_Soon && Guide_SpotsLook(step))
	{
		s_fGuideBest = -1.0; // another place is next
	}
	if (where != GuideWhere_Open || Mission_BetweenWaves()
		|| GameRules_GetRoundState() != RoundState_RoundRunning || (step.robots && Stall_NoRobots()))
	{
		return Plugin_Continue;
	}
	float near = -1.0, pos[3], place[3];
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
			float distance = Guide_Nearest(pos, place);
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
		bool first = s_fGuideBest < 0.0;
		s_fGuideBest = near;
		if (!first)
		{
			Guide_Progress();
			return Plugin_Continue;
		}
	}
	if (!Guide_AskTick(step, GUIDE_TICK))
	{
		Guide_Help(step);
	}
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
		int stage = Guide_Stage(s_fGuideStuck, factor, g_cvGuideChat.FloatValue, s_cvGuideMark.FloatValue,
			s_cvGuideMore.FloatValue, g_cvGuideRepeat.FloatValue);
		if (stage <= s_iGuideStage[client])
		{
			continue;
		}
		s_iGuideStage[client] = stage;
		Guide_Give(client, step, stage, false, shown == 0);
		shown++;
		if (stage > highest)
		{
			highest = stage;
		}
	}
	if (shown > 0)
	{
		s_iGuideHints++;
		g_iGuideShown = highest > g_iGuideShown ? highest : g_iGuideShown;
		char kind[48];
		Guide_KindName(highest, kind, sizeof(kind));
		LogMessage("titan-mvm: guide hint: map %s, step %s, stuck %d s, %s, %d players", g_sGuideMap, step.id,
			RoundToFloor(s_fGuideStuck), kind, shown);
	}
}

bool Guide_IsOff(int client)
{
	return s_bGuideOff[client];
}

/** !hint on and !hint off: the automatic hints. */
void Guide_SetOff(int client, bool off)
{
	s_bGuideOff[client] = off;
	if (s_hGuideOff != null)
	{
		s_hGuideOff.Set(client, off ? "1" : "0");
	}
	Titan_SaveSetting(client, "maHints", !off);
}

bool Guide_Plays(int client)
{
	return Mvm_IsHuman(client) && TF2_GetClientTeam(client) == TFTeam_Red;
}

static bool Guide_IsRobot(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && IsFakeClient(client) && TF2_GetClientTeam(client) == TFTeam_Blue;
}
