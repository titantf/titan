// titan-mvm: wave and mission times (#1443). Every won wave and mission shows its time in chat, and
// the website's answer adds the best ranked time or a new record (same mission, team size and
// x1000 setting). !times lists the run's waves and turns a run timer on the screen on or off. The
// star times next to them are rating.sp's (#1483).
//
//   mission time   from the start of wave 1 to the last won wave, breaks and lost later waves
//                  included; each new start of wave 1 is a new run (the clock of #357)
//   fight time     the won waves only
//
// A run is ranked until something on the TIMES_* list of times-pure.sp happens in it; the first
// reason stays until the next start of wave 1. What happens while wave 1 is set up counts for the
// run it starts. Cash given then or in wave 1 counts for each new try of wave 1 too, as that cash
// stays after a lost wave (cash-keep.sp), until the mission starts over.
//
// Log lines (grep "time:"):
//   time: wave <n> of <map> (<popfile>) won in <s> s, run <s> s, <ranked | not ranked: why>
//   time: mission <map> (<popfile>) won in <s> s, <s> s fighting, <n> waves, <ranked | ...>
//   time: wave <n>|mission <s> s stored: <how it compares>

#define TIMES_WAVES 64
#define TIMES_ANSWER_MAX 60.0 // an answer that comes later than this is only logged

static bool s_bTimesRun;                      // a run is under way
static int s_iTimesWhy;                       // TIMES_*, of the run
static int s_iTimesCarry;                     // TIMES_*, for the next start of wave 1
static int s_iTimesWon;                       // last won wave of the run
static int s_iTimesFight;                     // seconds in won waves
static int s_iTimesTotal;                     // seconds of the finished run, 0 while it goes on
static float s_flTimesStart;                  // GetEngineTime() of the start of wave 1
static float s_flTimesSent;                   // when the last time was sent
static int s_iTimesWave[TIMES_WAVES + 1];     // seconds, 0 not won yet
static int s_iTimesBest[TIMES_WAVES + 1];     // best ranked seconds, 0 not known
static char s_sTimesPopfile[PLATFORM_MAX_PATH];
static ConVar s_cvTimesCheats;
static Cookie s_hTimesCookie;
static Handle s_hTimesHud;
static bool s_bTimesTimer[MAXPLAYERS + 1];    // the player has the run timer on

// Commands that help the defenders or move the mission on.
static const char s_sTimesAdmin[][] =
{
	"sm_god", "sm_fly", "sm_noclip", "sm_respawn", "sm_bring", "sm_goto", "sm_slay", "sm_destroy",
	"sm_robotweapon", "sm_mvmboss", "sm_overchargestorm", "sm_spawnspells"
};
static const char s_sTimesSkip[][] =
{
	"tf_mvm_jump_to_wave", "tf_mvm_nextwave", "tf_mvm_force_victory", "tf_mvm_checkpoint"
};

void Times_Init()
{
	s_hTimesHud = CreateHudSynchronizer();
	s_cvTimesCheats = FindConVar("sv_cheats");
	if (s_cvTimesCheats != null)
	{
		s_cvTimesCheats.AddChangeHook(Times_OnCheats);
	}
	for (int i = 0; i < sizeof(s_sTimesAdmin); i++)
	{
		AddCommandListener(Times_OnAdminCommand, s_sTimesAdmin[i]);
	}
	for (int i = 0; i < sizeof(s_sTimesSkip); i++)
	{
		AddCommandListener(Times_OnSkipCommand, s_sTimesSkip[i]);
	}
	HookEventEx("mvm_reset_stats", Times_OnReset, EventHookMode_PostNoCopy);
	if (GetFeatureStatus(FeatureType_Native, "Cookie.Cookie") == FeatureStatus_Available)
	{
		s_hTimesCookie = new Cookie("titan_mvm_runtimer", "MvM run timer on the screen (1 on, 0 off)", CookieAccess_Private);
	}
	RegConsoleCmd("sm_times", Command_Times, "The times of this MvM run's waves, the best ones, and the run timer on your screen");
	CreateTimer(1.0, Timer_TimesHud, _, TIMER_REPEAT);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client))
		{
			Times_OnCookies(client);
		}
	}
}

void Times_OnMapStart()
{
	s_bTimesRun = false;
	s_iTimesCarry = TIMES_RANKED;
	s_sTimesPopfile[0] = '\0';
	Times_Clear();
}

void Times_OnDisconnect(int client)
{
	s_bTimesTimer[client] = false;
}

/** From OnClientCookiesCached, and at a late load. */
void Times_OnCookies(int client)
{
	if (s_hTimesCookie == null || !AreClientCookiesCached(client))
	{
		return;
	}
	char saved[4];
	s_hTimesCookie.Get(client, saved, sizeof(saved));
	s_bTimesTimer[client] = StrEqual(saved, "1");
}

static void Times_Clear()
{
	s_iTimesWhy = TIMES_RANKED;
	s_iTimesWon = 0;
	s_iTimesFight = 0;
	s_iTimesTotal = 0;
	for (int wave = 0; wave <= TIMES_WAVES; wave++)
	{
		s_iTimesWave[wave] = 0;
		s_iTimesBest[wave] = 0;
	}
}

/** The mission starts over or another one loads: given cash is gone. */
public void Times_OnReset(Event event, const char[] name, bool dontBroadcast)
{
	s_iTimesCarry = TIMES_RANKED;
}

/** Something that takes the run off the ranked boards. The first reason stays. */
void Times_Flaw(int why)
{
	if (!Mvm_Playing())
	{
		return;
	}
	bool setup = Mvm_CurrentWave() <= 1;
	if (s_iTimesCarry == TIMES_RANKED && setup && (why == TIMES_CASH || !g_bWaveActive))
	{
		s_iTimesCarry = why;
	}
	if (!s_bTimesRun || s_iTimesWhy != TIMES_RANKED || (setup && !g_bWaveActive))
	{
		return;
	}
	s_iTimesWhy = why;
	char text[64];
	Times_ReasonText(why, text, sizeof(text));
	Titan_PrintToChatAll("This run is no longer ranked: %s.", text);
}

static void Times_CheckSettings()
{
	if (s_cvTimesCheats != null && s_cvTimesCheats.BoolValue)
	{
		Times_Flaw(TIMES_CHEATS);
	}
	if (Fast_On() || g_bChaosOn || g_iMods != 0)
	{
		Times_Flaw(TIMES_SETTINGS);
	}
}

public void Times_OnCheats(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (convar.BoolValue)
	{
		Times_Flaw(TIMES_CHEATS);
	}
}

public Action Times_OnAdminCommand(int client, const char[] command, int args)
{
	// Anyone can type the command: it only does something for those who may use it.
	if (client == 0 || CheckCommandAccess(client, command, ADMFLAG_ROOT))
	{
		Times_Flaw(TIMES_ADMIN);
	}
	return Plugin_Continue;
}

public Action Times_OnSkipCommand(int client, const char[] command, int args)
{
	if (args < 2)
	{
		CashCarry_OnJump(); // without a share of the money to start with, everyone keeps their cash
	}
	if (client == 0 || (s_cvTimesCheats != null && s_cvTimesCheats.BoolValue))
	{
		Times_Flaw(TIMES_SKIPPED);
	}
	return Plugin_Continue;
}

/** From Novus_OnWaveStart, once g_bWaveActive is set. True when a new game starts (a new session key). */
bool Times_OnWaveStart(int wave)
{
	char popfile[PLATFORM_MAX_PATH];
	Mvm_Popfile(popfile, sizeof(popfile));
	bool seen = s_bTimesRun && StrEqual(popfile, s_sTimesPopfile);
	bool fresh = !seen || (wave <= 1 && s_iTimesWon > 0);
	int flaw = Times_StartFlaw(wave, s_iTimesWon, seen);
	if (wave <= 1 || !seen)
	{
		Times_Clear();
		s_bTimesRun = true;
		s_iTimesWon = wave <= 1 ? 0 : wave - 1;
		s_iTimesWhy = wave <= 1 ? s_iTimesCarry : TIMES_RANKED;
		if (s_iTimesCarry != TIMES_CASH)
		{
			s_iTimesCarry = TIMES_RANKED;
		}
		s_flTimesStart = GetEngineTime();
		strcopy(s_sTimesPopfile, sizeof(s_sTimesPopfile), popfile);
	}
	if (flaw != TIMES_RANKED)
	{
		Times_Flaw(flaw);
	}
	Times_CheckSettings();
	return fresh;
}

/** Seconds of the run so far, or of the finished one. */
int Times_RunSeconds()
{
	if (s_iTimesTotal > 0)
	{
		return s_iTimesTotal;
	}
	int seconds = s_bTimesRun ? RoundFloat(GetEngineTime() - s_flTimesStart) : 0;
	return seconds < 0 ? 0 : seconds;
}

/** The fields both mvm.* events carry about the run. */
void Times_AddTo(JSONObject payload)
{
	char why[16];
	Times_ReasonId(s_iTimesWhy, why, sizeof(why));
	payload.SetString("unranked", why);
	payload.SetBool("x1000", Scale_X1000());
	s_flTimesSent = GetEngineTime();
}

int Times_FightSeconds()
{
	return s_iTimesFight;
}

/** From Novus_EndWave, before the wave is sent. */
void Times_OnWaveEnd(int wave, bool success, int seconds)
{
	Times_CheckSettings();
	if (!success || !s_bTimesRun)
	{
		return;
	}
	s_iTimesWon = wave;
	s_iTimesFight += seconds;
	if (wave >= 1 && wave <= TIMES_WAVES)
	{
		s_iTimesWave[wave] = seconds;
	}
	char clock[16], run[16], rank[80], star[48];
	Times_Clock(seconds, clock, sizeof(clock));
	Times_Clock(Times_RunSeconds(), run, sizeof(run));
	if (wave < Mvm_TotalWaves() && Rating_Next(Times_RunSeconds(), star, sizeof(star)))
	{
		Format(star, sizeof(star), " (%s)", star);
	}
	Titan_PrintToChatAll("Wave %d done in %s%s%s, the run is at %s%s.", wave, TITAN_COLOR_GOLD, clock, TITAN_COLOR_DEFAULT, run, star);
	Times_Rank(rank, sizeof(rank));
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	LogMessage("time: wave %d of %s (%s) won in %d s, run %d s, %s", wave, map, s_sTimesPopfile, seconds, Times_RunSeconds(), rank);
}

/** From Event_MissionComplete, before the mission is sent. */
void Times_OnMissionEnd(int waves)
{
	if (!s_bTimesRun)
	{
		return;
	}
	s_iTimesTotal = Times_RunSeconds();
	char total[16], fight[16], rank[80], map[PLATFORM_MAX_PATH];
	Times_Clock(s_iTimesTotal, total, sizeof(total));
	Times_Clock(s_iTimesFight, fight, sizeof(fight));
	Times_Rank(rank, sizeof(rank));
	Titan_PrintToChatAll("Mission done in %s%s%s, %s of it fighting. The time of each wave: %s!times%s.",
		TITAN_COLOR_GOLD, total, TITAN_COLOR_DEFAULT, fight, TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT);
	if (s_iTimesWhy != TIMES_RANKED)
	{
		char text[64];
		Times_ReasonText(s_iTimesWhy, text, sizeof(text));
		Titan_PrintToChatAll("This run is not ranked: %s.", text);
	}
	GetCurrentMap(map, sizeof(map));
	LogMessage("time: mission %s (%s) won in %d s, %d s fighting, %d waves, %s", map, s_sTimesPopfile, s_iTimesTotal, s_iTimesFight, waves, rank);
}

/** After the mission is sent: the next start of wave 1 is a new run. !times keeps the finished one. */
void Times_Close()
{
	s_bTimesRun = false;
	s_iTimesCarry = TIMES_RANKED;
}

static void Times_Rank(char[] out, int maxlen)
{
	if (s_iTimesWhy == TIMES_RANKED)
	{
		strcopy(out, maxlen, "ranked");
		return;
	}
	char text[64];
	Times_ReasonText(s_iTimesWhy, text, sizeof(text));
	FormatEx(out, maxlen, "not ranked: %s", text);
}

/** Wave (0 the mission) and seconds in one number for the callback. */
int Times_Pack(int wave, int seconds)
{
	return (wave << 16) | (seconds > 0xFFFF ? 0xFFFF : seconds);
}

/** The website's answer to mvm.wave and mvm.mission.complete: the best time before this one. */
public void Times_OnAnswer(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null
		|| !result.HasKey("best") || !result.HasKey("record"))
	{
		return; // still queued, refused, or a website from before the times
	}
	int wave = view_as<int>(data) >> 16;
	int seconds = view_as<int>(data) & 0xFFFF;
	int best = result.IsNull("best") ? -1 : result.GetInt("best");
	bool record = result.GetBool("record");
	char line[96], what[16];
	Times_Compare(seconds, best, record, line, sizeof(line));
	if (wave > 0)
	{
		FormatEx(what, sizeof(what), "wave %d", wave);
	}
	else
	{
		strcopy(what, sizeof(what), "mission");
	}
	LogMessage("time: %s %d s stored: %s", what, seconds, line);
	if (GetEngineTime() - s_flTimesSent > TIMES_ANSWER_MAX)
	{
		return;
	}
	if (wave > 0 && wave <= TIMES_WAVES)
	{
		s_iTimesBest[wave] = record ? seconds : (best < 0 ? 0 : best);
	}
	if (best < 0 && !record)
	{
		return;
	}
	what[0] = CharToUpper(what[0]);
	Titan_PrintToChatAll("%s: %s%s%s.", what, record ? TITAN_COLOR_GOOD : TITAN_COLOR_DEFAULT, line, TITAN_COLOR_DEFAULT);
}

public Action Command_Times(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "%sThe times are a menu in the game.", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	Times_Menu(client);
	return Plugin_Handled;
}

static void Times_Menu(int client)
{
	char run[16], fight[16], rank[80], line[96], stars[128];
	Times_Clock(Times_RunSeconds(), run, sizeof(run));
	Times_Clock(s_iTimesFight, fight, sizeof(fight));
	Times_Rank(rank, sizeof(rank));
	if (Rating_Times(stars, sizeof(stars)))
	{
		Format(stars, sizeof(stars), "\n%s", stars);
	}
	Menu menu = new Menu(Times_OnMenu);
	if (!s_bTimesRun && s_iTimesTotal == 0)
	{
		Titan_MenuTitle(menu, "Run times\nThe clock starts with wave 1.%s", stars);
	}
	else
	{
		Titan_MenuTitle(menu, "%s %s, fighting %s\n%s%s", s_iTimesTotal > 0 ? "Last run" : "This run", run, fight, rank, stars);
	}
	FormatEx(line, sizeof(line), "Run timer on screen: %s", s_bTimesTimer[client] ? "on" : "off");
	menu.AddItem("timer", line);
	for (int wave = 1; wave <= TIMES_WAVES; wave++)
	{
		if (s_iTimesWave[wave] == 0)
		{
			continue;
		}
		char clock[16], best[16];
		Times_Clock(s_iTimesWave[wave], clock, sizeof(clock));
		FormatEx(line, sizeof(line), "Wave %d: %s", wave, clock);
		if (s_iTimesBest[wave] > 0)
		{
			Times_Clock(s_iTimesBest[wave], best, sizeof(best));
			Format(line, sizeof(line), "%s (best %s)", line, best);
		}
		menu.AddItem("", line, ITEMDRAW_DISABLED);
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Times_OnMenu(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select && item == 0)
	{
		s_bTimesTimer[client] = !s_bTimesTimer[client];
		if (s_hTimesCookie != null && AreClientCookiesCached(client))
		{
			s_hTimesCookie.Set(client, s_bTimesTimer[client] ? "1" : "0");
		}
		if (!s_bTimesTimer[client])
		{
			ClearSyncHud(client, s_hTimesHud);
		}
		Times_Menu(client);
	}
	return 0;
}

public Action Timer_TimesHud(Handle timer)
{
	if (!s_bTimesRun || s_iTimesTotal > 0)
	{
		return Plugin_Continue;
	}
	char run[16], star[48];
	Times_Clock(Times_RunSeconds(), run, sizeof(run));
	Rating_Next(Times_RunSeconds(), star, sizeof(star));
	SetHudTextParams(0.03, 0.3, 1.2, 224, 218, 102, 255);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_bTimesTimer[client] && Mvm_IsHuman(client))
		{
			ShowSyncHudText(client, s_hTimesHud, "Run %s%s%s%s", run, star[0] == '\0' ? "" : "\n", star,
				s_iTimesWhy == TIMES_RANKED ? "" : "\nnot ranked");
		}
	}
	return Plugin_Continue;
}
