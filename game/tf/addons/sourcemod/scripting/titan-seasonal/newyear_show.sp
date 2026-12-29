// titan-seasonal: the New Year show (titantf/titan#1540), played by newyear.sp:
//   - in the last ten seconds small sparks around every player, growing with
//     the count;
//   - at nought an opening volley, a steady middle and a finale
//     (NY_ShowSeconds: longest in UTC+8, then the other big time zones):
//     shells and big bursts in the sky, in the 3D skybox where the map has one,
//     small ones and fountains around every player (newyear_volley.sp), confetti around the players,
//     out of the spawn doors, over the objectives and on a kill;
//   - between the midnights of 31 December and 1 January a light burst now and
//     then.
//
// How many bursts and sounds go off when is newyear_show_pure.sp's; what a
// player is sent of it is newyear_fx.sp's: effects that end by themselves and a
// few flares, from a budget for each player. An MvM victory show
// (fireworks_victory.sp) waits while this one plays; the show of a Fireworks Show
// item (fireworks_item.sp, #1979) ends when the countdown begins.
//
// Other plugins hear of every start and end (TitanSeasonal_OnNewYearShow,
// include titan/seasonal), previews and tests marked as such.

#define NYS_PLACES        32      // spawn doors and objectives with confetti
#define NYS_SEE_CONFETTI  2500.0
#define NYS_SEE_KILL      1500.0
#define NYS_PLACE_TICKS   8       // ticks between two places' confetti in the opening and the finale
#define NYS_PLACE_STEADY  16      // and in between
#define NYS_PLACE_BIG     8       // every so many of them one with balloons

static Handle s_hShowTimer;
static Handle s_hReportTimer;
static int s_iShowAt;                 // midnight of the running show (unix)
static int s_iShowLength;             // its seconds; 0 = no show
static int s_iShowTick;
static float s_flNextRain;
static float s_flNextKill;
static float s_flPlaces[NYS_PLACES][3];
static int s_iPlaces;
static int s_iPlace;                  // the next one to get confetti
static bool s_bShowPreview;           // it is a preview or a test
static bool s_bShowTold;              // the forward's last word: it is on
static GlobalForward s_fwdShow;
static bool s_bCounting;              // a countdown or show the log has not closed yet
static bool s_bCountTest;             // an admin's
static char s_sWhy[64];

void NYShow_Init()
{
	NYFx_Init();
	s_fwdShow = new GlobalForward("TitanSeasonal_OnNewYearShow", ET_Ignore, Param_Cell, Param_Cell, Param_Cell);
	HookEvent("player_death", Event_NYShowDeath);
}

void NYShow_OnMapStart()
{
	s_hShowTimer = null; // TIMER_FLAG_NO_MAPCHANGE ended them
	s_hReportTimer = null;
	s_iShowLength = 0;
	s_bCounting = false;
	s_flNextRain = 0.0;
	s_flNextKill = 0.0;
	NYFx_OnMapStart();
	Skybox_OnMapStart();
	Near_OnMapStart();
	Volley_Reset();
}

/** The New Year's show right now: the full one, a lighter one only while an MvM wave runs (#1768). */
NyShow NYShow_Kind()
{
	return Seasonal_IsMvM() && GameRules_GetRoundState() == RoundState_RoundRunning ? NyShow_Mvm : NyShow_Full;
}

/** A New Year show is playing (not its countdown). */
bool NYShow_On()
{
	return s_iShowLength != 0;
}

/** A countdown or a show is on, or is just being closed. */
bool NYShow_Busy()
{
	return s_bCounting || NYShow_On();
}

/** Tells the other plugins that the show of s_iShowAt started or ended, once for each. */
static void NYShow_Tell()
{
	if (!NY_IsNews(s_bShowTold, NYShow_On()))
	{
		return;
	}
	Call_StartForward(s_fwdShow);
	Call_PushCell(s_bShowTold);
	Call_PushCell(s_iShowAt);
	Call_PushCell(s_bShowPreview);
	Call_Finish();
}

/** Native TitanSeasonal_GetNewYearShow(midnight, preview): the show that is on. */
public any Native_GetNewYearShow(Handle plugin, int numParams)
{
	bool on = NYShow_On();
	SetNativeCellRef(1, on ? s_iShowAt : 0);
	SetNativeCellRef(2, on && s_bShowPreview);
	return on;
}

/** A countdown or show of `sm_newyear` is on. */
bool NYShow_Testing()
{
	return s_bCounting && s_bCountTest;
}

/** The numbers start over; the edicts "before" are the ones in use now. A `test` is an admin's. */
void NYShow_Begin(bool test)
{
	if (g_bFwItem)
	{
		Fireworks_Stop("stopped: the New Year countdown takes over");
	}
	NYShow_Finish("a new countdown began", true);
	s_bCounting = true;
	s_bCountTest = test;
	NYFx_ResetNumbers(NYShow_Kind());
}

/** The last ten seconds: sparks around every player, more of them as `left` runs out. */
void NYShow_Count(int left)
{
	int bursts = NY_CountBursts(left);
	if (!NYFx_Use(NYShow_Kind(), NyStage_Finale))
	{
		return;
	}
	Volley_BeginRound();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Volley_Watches(client))
		{
			continue;
		}
		for (int i = 0; i < bursts; i++)
		{
			Near_Aim(client, client);
		}
	}
	Volley_EndRound();
}

/** The show for the midnight at unix time `at`, from wherever in it the clock stands; a `preview` is one of an admin's. */
void NYShow_Start(int at, int length, bool preview)
{
	if (!s_bCounting || NYShow_On())
	{
		NYShow_Begin(preview); // a map change or a reload after midnight, or an old show still on
	}
	s_iShowAt = at;
	s_iShowLength = length;
	s_bShowPreview = preview;
	s_iShowTick = 0;
	s_flNextRain = 0.0;
	Volley_Reset();
	NYShow_FindPlaces();
	if (s_hShowTimer == null)
	{
		s_hShowTimer = CreateTimer(VOLLEY_TICK, Timer_NYShow, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	NYShow_Tick(); // the opening volley starts on the stroke
	NYShow_Tell();
}

/**
 * Ends the show and logs its numbers: two seconds later, when the sky clock
 * and the edicts it held are really gone, or right `now`. What is still in the
 * air fades by itself.
 */
void NYShow_Finish(const char[] why, bool now = false)
{
	if (s_iShowLength != 0)
	{
		Volley_Reset();
	}
	s_iShowLength = 0;
	delete s_hShowTimer;
	NYShow_Tell();
	if (!s_bCounting)
	{
		return;
	}
	if (s_hReportTimer == null)
	{
		strcopy(s_sWhy, sizeof(s_sWhy), why);
	}
	if (now)
	{
		delete s_hReportTimer;
		s_bCounting = false;
		NYShow_Report();
	}
	else if (s_hReportTimer == null)
	{
		s_hReportTimer = CreateTimer(2.0, Timer_NYShowReport, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_NYShowReport(Handle timer)
{
	s_hReportTimer = null;
	s_bCounting = false;
	NYShow_Report();
	return Plugin_Stop;
}

/** The closing log line, `s_sWhy` first ("done UTC+8", "stopped: map change"). */
static void NYShow_Report()
{
	char map[PLATFORM_MAX_PATH], rates[256], load[384], sky[448];
	GetCurrentMap(map, sizeof(map));
	NYFx_Rates(NYShow_Kind(), rates, sizeof(rates));
	NYFx_Load(NYShow_Kind(), load, sizeof(load));
	Skybox_Numbers(NYShow_Kind(), sky, sizeof(sky));
	LogMessage("New Year show: %s on %s: %s; %s", s_sWhy, map, rates, load);
	LogMessage("New Year show: %s", sky);
}

/** Between midnights: one burst in front of every player. */
void NYShow_Light()
{
	if (s_bCounting || g_iFwUntil != 0 || !NYFx_Use(NYShow_Kind(), NyStage_Light))
	{
		return; // a countdown or a show is on, or it is turned off
	}
	Volley_Reset(); // no plan to be ahead of
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Volley_Watches(client) && NYFx_LoadOf(client) == 0) // else someone else's burst is in view
		{
			Volley_Aim(client, NY_KIND_BIG);
		}
	}
}

public Action Timer_NYShow(Handle timer)
{
	if (NY_StageAt(GetTime() - s_iShowAt, s_iShowLength) == NyStage_Over)
	{
		s_hShowTimer = null;
		s_iShowLength = 0; // no confetti on kills any more; NYShow_Finish logs the numbers
		Volley_Reset(); // nothing moves the shells on from here: their flares would stay in the sky
		NYShow_Tell();
		return Plugin_Stop;
	}
	NYShow_Tick();
	return Plugin_Continue;
}

/** An eighth of a second of the show: its bursts, shells and sounds, then the confetti. */
static void NYShow_Tick()
{
	NyStage stage = NY_StageAt(GetTime() - s_iShowAt, s_iShowLength);
	NyShow show = NYShow_Kind();
	if (!Volley_Tick(show, stage))
	{
		return;
	}
	bool full = stage != NyStage_Steady;
	int slower = show == NyShow_Mvm ? 2 : 1;
	int tick = s_iShowTick++;
	int every = (full ? NYS_PLACE_TICKS : NYS_PLACE_STEADY) * slower;
	if (s_iPlaces > 0 && tick % every == 0)
	{
		NYFx_Burst(s_flPlaces[s_iPlace], tick / every % NYS_PLACE_BIG == 0 ? NY_KIND_CONFETTI : NY_KIND_RAIN, NYS_SEE_CONFETTI);
		s_iPlace = (s_iPlace + 1) % s_iPlaces;
	}
	float now = GetGameTime();
	if (now < s_flNextRain)
	{
		return;
	}
	s_flNextRain = now + (full ? 3.0 : 8.0) * float(slower);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Volley_Watches(client))
		{
			NYShow_Rain(client);
		}
	}
}

/** Confetti falling around a player, on their own screen. */
static void NYShow_Rain(int client)
{
	float eye[3], pos[3];
	GetClientEyePosition(client, eye);
	pos = eye;
	pos[2] += 160.0;
	TR_TraceRayFilter(eye, pos, MASK_SOLID_BRUSHONLY, RayType_EndPoint, NYFx_TraceView);
	if (TR_DidHit())
	{
		TR_GetEndPosition(pos);
		pos[2] -= 16.0;
	}
	NYFx_Burst(pos, NY_KIND_RAIN, NYS_SEE_KILL, client);
}

/** The spawn doors (else some spawn points) and the objectives. */
static void NYShow_FindPlaces()
{
	s_iPlaces = 0;
	s_iPlace = 0;
	NYShow_AddPlaces("func_respawnroomvisualizer", 16, 0.0);
	if (s_iPlaces == 0)
	{
		NYShow_AddPlaces("info_player_teamspawn", 8, 96.0);
	}
	NYShow_AddPlaces("team_control_point", 8, 128.0);
	NYShow_AddPlaces("item_teamflag", 4, 96.0);
	NYShow_AddPlaces("mapobj_cart_dispenser", 2, 128.0);
}

static void NYShow_AddPlaces(const char[] classname, int most, float over)
{
	int entity = -1;
	for (int added = 0; added < most && s_iPlaces < NYS_PLACES; added++)
	{
		entity = FindEntityByClassname(entity, classname);
		if (entity == -1)
		{
			return;
		}
		// The middle: a brush entity's own origin is often the world's.
		float pos[3], mins[3], maxs[3];
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", pos);
		GetEntPropVector(entity, Prop_Send, "m_vecMins", mins);
		GetEntPropVector(entity, Prop_Send, "m_vecMaxs", maxs);
		for (int axis = 0; axis < 3; axis++)
		{
			s_flPlaces[s_iPlaces][axis] = pos[axis] + (mins[axis] + maxs[axis]) * 0.5;
		}
		s_flPlaces[s_iPlaces][2] += over;
		s_iPlaces++;
	}
}

/** A kill while the show runs: a little confetti for the players near it. */
public void Event_NYShowDeath(Event event, const char[] name, bool dontBroadcast)
{
	float now = GetGameTime();
	if (s_iShowLength == 0 || now < s_flNextKill || (event.GetInt("death_flags") & SNOW_DEATH_FEIGN))
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (victim == 0 || attacker == 0 || attacker == victim
		|| !NYFx_Use(NYShow_Kind(), NY_StageAt(GetTime() - s_iShowAt, s_iShowLength)))
	{
		return;
	}
	s_flNextKill = now + (Seasonal_IsMvM() ? 2.0 : 0.3);
	float pos[3];
	GetClientAbsOrigin(victim, pos);
	pos[2] += 48.0;
	NYFx_Burst(pos, NY_KIND_RAIN, NYS_SEE_KILL);
}
