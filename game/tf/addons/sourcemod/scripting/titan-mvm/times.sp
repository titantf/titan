// titan-mvm: wave and mission times (#1443). Every won wave and mission shows its time in chat, and
// the website's answer adds the best ranked time or a new record (same mission, team size and
// x1000 setting). !times lists the run's waves; the timer on the screen is timer.sp's (#1653). The
// star times next to them are rating.sp's (#1483).
//
//   mission time   the won waves added up: no breaks and no lost tries. A wave that was lost before
//                  counts with its winning try. Each new start of wave 1 is a new run, but until a wave
//                  is won it keeps its lost tries: the website has them in one game (its session key).
//
// Times are in milliseconds (#1832), counted in game ticks (times-pure.sp). What sees a cheat is in
// times-cheats.sp, the website's answers are in times-answer.sp.
//
// A run is off the ranked boards in two ways:
//   unranked   a Cash Pack, Fast mode or its cash, Chaos, a modifier, or a start after wave 1 (TIMES_*). The
//              first reason stays until the next start of wave 1. What happens while wave 1 is set up counts
//              for the run it starts.
//   invalid    a cheat did something in it (#1831): sv_cheats, another game speed, cash by command, a
//              skipped wave, or a command of titan/cheat-commands.inc. The run is still saved, with
//              the reason and the wave, and never counts for a record, stars or bonus XP. It stays
//              invalid to its end, unless staff make it count again (times-ask.sp, #1982).
// Cash and every cheat before or in wave 1 count for each new try of wave 1 too, as what they did
// stays after a lost wave (cash-keep.sp), until the mission starts over. A jump back to wave 1 is no
// start over: everyone keeps the cash and upgrades of the waves before, so its run is invalid (#3689).
//
// Log lines (grep "time:"), with times as "1:02.345":
//   time: run invalid, <reason> (<what>), wave <n>          (wave 0: before wave 1)
//   time: wave <n> of <map> (<popfile>) won in <time>, <n> stars, run <time>, <ranked | not ranked: why | invalid: why>
//   time: wave <n> of <map> (<popfile>) lost after <time>, <n> lost tries in this run
//   time: mission <map> (<popfile>) won in <time>, <n> waves, <n> lost tries, <ranked | ...>
//   time: wave <n>|mission <time> stored: <how it compares>

static bool s_bTimesRun;                      // a run is under way
static int s_iTimesWhy;                       // TIMES_*, of the run
static int s_iTimesCarry;                     // TIMES_*, for the next start of wave 1
static int s_iTimesCheat;                     // CHEAT_*, of the run
static int s_iTimesCheatWave;                 // the wave it happened in, 0 before wave 1
static int s_iTimesCheatCarry;                // CHEAT_*, for each start of wave 1 until the mission starts over
static int s_iTimesWon;                       // last won wave of the run
static int s_iTimesFight;                     // ms in won waves
static int s_iTimesLost;                      // lost tries of the run
static int s_iTimesLast;                      // ms of the wave won last, 0 once the next one starts
static bool s_bTimesDone;                     // the run finished its mission
static bool s_bTimesNext;                     // and since then the mission started over or another one loaded
static int s_iTimesWave[TIMES_WAVES + 1];     // ms, 0 not won yet
static char s_sTimesPopfile[PLATFORM_MAX_PATH];

void Times_Init()
{
	TimesCheats_Init();
	TimesAsk_Init();
	HookEventEx("mvm_reset_stats", Times_OnReset, EventHookMode_PostNoCopy);
	RegConsoleCmd("sm_times", Command_Times, "The times of this MvM run's waves and the best ones");
}

void Times_OnMapStart()
{
	s_bTimesRun = false;
	s_iTimesCarry = TIMES_RANKED;
	s_iTimesCheatCarry = CHEAT_NONE;
	s_sTimesPopfile[0] = '\0';
	TimesAsk_OnMapStart();
	TimesCheats_OnMapStart();
	Times_Clear();
}

static void Times_Clear()
{
	s_iTimesWhy = TIMES_RANKED;
	s_iTimesCheat = CHEAT_NONE;
	s_iTimesCheatWave = 0;
	s_iTimesWon = 0;
	s_iTimesFight = 0;
	s_iTimesLost = 0;
	s_iTimesLast = 0;
	s_bTimesDone = false;
	s_bTimesNext = false;
	for (int wave = 0; wave <= TIMES_WAVES; wave++)
	{
		s_iTimesWave[wave] = 0;
	}
}

/** The mission starts over or another one loads: given cash is gone. A jump to another wave sends this too, and keeps it. */
public void Times_OnReset(Event event, const char[] name, bool dontBroadcast)
{
	if (TimesCheats_NoSkip())
	{
		return; // the mission goes on where it was: no mark comes or goes (#4897)
	}
	bool jump = CashCarry_Jumping();
	s_iTimesCarry = Times_CarryAfterReset(s_iTimesCarry, jump, TIMES_RANKED);
	s_iTimesCheatCarry = Times_CarryAfterReset(s_iTimesCheatCarry, jump, CHEAT_SKIPPED);
	if (!jump)
	{
		s_bTimesNext = s_bTimesDone;
		WaveTeam_Forget();
	}
}

/** What an unranked run costs the team, after the reason. */
#define TIMES_UNPAID "No records, bonus XP or star chests for the team."

/** Something that takes the run off the ranked boards. The first reason stays. */
void Times_Flaw(int why)
{
	if (!Mvm_Playing())
	{
		return;
	}
	char text[64];
	bool setup = Mvm_CurrentWave() <= 1;
	if (s_iTimesCarry == TIMES_RANKED && setup && (why == TIMES_CASH || !g_bWaveActive))
	{
		s_iTimesCarry = why;
		Times_ReasonText(why, text, sizeof(text));
		LogMessage("time: the next run is not ranked: %s", text);
		if (why == TIMES_CASH && !g_bWaveActive) // not said again when the run starts (#3763)
		{
			Titan_PrintToChatAll("This run will not be ranked: %s. %s", text, TIMES_UNPAID);
		}
	}
	if (!s_bTimesRun || s_iTimesWhy != TIMES_RANKED || (setup && !g_bWaveActive))
	{
		return;
	}
	s_iTimesWhy = why;
	Times_ReasonText(why, text, sizeof(text));
	LogMessage("time: the run is no longer ranked: %s", text);
	Titan_PrintToChatAll("This run is no longer ranked: %s. %s", text, TIMES_UNPAID);
}

/** A cheat did something: the run is invalid to its end. The first reason stays. `what` is for the log. */
void Times_Cheat(int reason, const char[] what)
{
	if (!Mvm_Playing() || reason == CHEAT_NONE)
	{
		return;
	}
	char id[16];
	Cheat_Id(reason, id, sizeof(id));
	bool first = Mvm_CurrentWave() <= 1;
	bool before = first && !g_bWaveActive;
	bool news;
	if (first && s_iTimesCheatCarry == CHEAT_NONE)
	{
		s_iTimesCheatCarry = reason;
		news = before;
	}
	if (!before && s_bTimesRun && s_iTimesCheat == CHEAT_NONE)
	{
		s_iTimesCheat = reason;
		s_iTimesCheatWave = first ? 1 : Mvm_CurrentWave();
		news = true;
	}
	if (!news)
	{
		return;
	}
	char label[64];
	Cheat_Label(reason, label, sizeof(label));
	LogMessage("time: run invalid, %s (%s), wave %d", id, what, before ? 0 : s_iTimesCheatWave);
	Titan_PrintToChatAll("This run is invalid: %s. It is saved, but does not count for records, stars or bonus XP.", label);
}

/** A run is played that still counts, so a cheat would end that. Not before wave 1: nothing is lost then. */
bool Times_CanLose()
{
	return Mvm_Playing() && s_bTimesRun && !s_bTimesDone && s_iTimesCheat == CHEAT_NONE
		&& (Mvm_CurrentWave() > 1 || g_bWaveActive);
}

/** The run that is played, or the one that starts next, is no longer invalid. What it was, CHEAT_NONE when it was not. */
int Times_Restore(int &wave)
{
	if (s_bTimesDone) // the finished run keeps its mark: this is about the next one
	{
		int next = s_iTimesCheatCarry;
		wave = 0;
		s_iTimesCheatCarry = CHEAT_NONE;
		return next;
	}
	int reason = s_iTimesCheat != CHEAT_NONE ? s_iTimesCheat : s_iTimesCheatCarry;
	wave = s_iTimesCheatWave;
	s_iTimesCheat = CHEAT_NONE;
	s_iTimesCheatWave = 0;
	s_iTimesCheatCarry = CHEAT_NONE;
	return reason;
}

/** Why the run, or the one that starts next, is not ranked, apart from cheats: TIMES_*. */
int Times_Why()
{
	return s_bTimesNext ? s_iTimesCarry : s_iTimesWhy;
}

/** Staff tests something here (#1639): the run is invalid. `what` goes to the log. */
void Times_StaffTest(const char[] what, int reason = CHEAT_COMMAND)
{
	Times_Cheat(reason, what);
}

/** From Novus_OnWaveStart, once g_bWaveActive is set. True when a new game starts (a new session key). */
bool Times_OnWaveStart(int wave)
{
	char popfile[PLATFORM_MAX_PATH];
	Mvm_Popfile(popfile, sizeof(popfile));
	bool seen = s_bTimesRun && StrEqual(popfile, s_sTimesPopfile);
	bool fresh = !seen || (wave <= 1 && s_iTimesWon > 0);
	bool late = Times_IsLate(wave, seen);
	bool skip = Times_IsSkip(wave, s_iTimesWon, seen);
	if (wave <= 1 || !seen)
	{
		int lost = fresh ? 0 : s_iTimesLost;
		Times_Clear();
		s_iTimesLost = lost;
		s_bTimesRun = true;
		s_iTimesWon = wave <= 1 ? 0 : wave - 1;
		s_iTimesWhy = wave <= 1 ? s_iTimesCarry : TIMES_RANKED;
		if (s_iTimesCarry != TIMES_CASH)
		{
			s_iTimesCarry = TIMES_RANKED;
		}
		strcopy(s_sTimesPopfile, sizeof(s_sTimesPopfile), popfile);
		if (s_iTimesWhy != TIMES_RANKED)
		{
			char text[64];
			Times_ReasonText(s_iTimesWhy, text, sizeof(text));
			LogMessage("time: this run starts not ranked: %s", text);
			if (s_iTimesWhy == TIMES_SETTINGS) // a Cash Pack said so in the setup
			{
				Titan_PrintToChatAll("This run is not ranked: %s. %s", text, TIMES_UNPAID);
			}
		}
		if (wave <= 1 && s_iTimesCheatCarry != CHEAT_NONE)
		{
			s_iTimesCheat = s_iTimesCheatCarry; // of before the run: wave 0
			char id[16];
			Cheat_Id(s_iTimesCheat, id, sizeof(id));
			LogMessage("time: this run starts invalid: %s", id);
		}
	}
	s_iTimesLast = 0;
	Versions_OnWaveStart(wave <= 1 || !seen);
	if (late)
	{
		Times_Flaw(TIMES_LATE);
	}
	if (skip)
	{
		Times_Cheat(CHEAT_SKIPPED, "another wave than the next");
	}
	Times_CheckSettings();
	return fresh;
}

/** Milliseconds of the run so far, or of the finished one: its won waves. */
int Times_RunMs()
{
	return s_iTimesFight;
}

/** Milliseconds of the wave that runs; after a win its time until the next wave starts, after a loss 0. */
int Times_WaveMs()
{
	return Times_InWave() ? Times_SinceStart() : s_iTimesLast;
}

/** Milliseconds since the wave started. */
int Times_SinceStart()
{
	return Times_TicksToMs(GetGameTickCount() - g_iWaveStartTick, GetTickInterval());
}

/** A wave of the run is being played. */
bool Times_InWave()
{
	return s_bTimesRun && g_bWaveActive;
}

/** Lost tries of the run. */
stock int Times_Lost()
{
	return s_iTimesLost;
}

/** The mission is done and still the one on the server: not started over, no other one loaded. */
bool Times_Finished()
{
	return s_bTimesDone && !s_bTimesNext;
}

/** The fields both mvm.* events carry about the run. */
void Times_AddTo(JSONObject payload)
{
	char why[16];
	Times_ReasonId(s_iTimesWhy, why, sizeof(why));
	if (s_iTimesCheat != CHEAT_NONE)
	{
		char id[16];
		Cheat_Id(s_iTimesCheat, id, sizeof(id));
		JSONObject invalid = new JSONObject();
		invalid.SetString("reason", id);
		invalid.SetInt("wave", s_iTimesCheatWave);
		payload.Set("invalid", invalid);
		delete invalid;
		if (why[0] == '\0')
		{
			strcopy(why, sizeof(why), "admin"); // a website from before the reasons keeps it off the boards by this
		}
	}
	payload.SetString("unranked", why);
	Versions_AddTo(payload);
	payload.SetBool("x1000", Scale_X1000());
	payload.SetBool("extendedUpgrades", UpExt_Run());
	Load_AddMods(payload);
	TimesAnswer_OnSent();
}

/** From Novus_EndWave, before the wave is sent. */
void Times_OnWaveEnd(int wave, bool success, int ms)
{
	Times_CheckSettings();
	if (!s_bTimesRun)
	{
		return;
	}
	char map[PLATFORM_MAX_PATH], clock[TIMES_LEN], run[TIMES_LEN], rank[80], star[48], stars[16];
	GetCurrentMap(map, sizeof(map));
	Times_Text(ms, clock, sizeof(clock));
	if (!success)
	{
		s_iTimesLost++;
		s_iTimesLast = 0;
		LogMessage("time: wave %d of %s (%s) lost after %s, %d lost tries in this run", wave, map, s_sTimesPopfile, clock, s_iTimesLost);
		return;
	}
	s_iTimesWon = wave;
	TimesCheats_OnWon(wave);
	s_iTimesFight += ms;
	s_iTimesLast = ms;
	if (wave >= 1 && wave <= TIMES_WAVES)
	{
		s_iTimesWave[wave] = ms;
	}
	Times_Text(Times_RunMs(), run, sizeof(run));
	if (wave < Mvm_TotalWaves() && Rating_Next(Times_RunMs(), star, sizeof(star)))
	{
		Format(star, sizeof(star), " (%s)", star);
	}
	if (Rating_WaveStars(wave, ms, stars, sizeof(stars)))
	{
		Titan_PrintToChatAll("Wave %d done in %s%s, %s%s, the run is at %s%s.", wave, TITAN_COLOR_GOLD, clock, stars, TITAN_COLOR_DEFAULT, run, star);
	}
	else
	{
		strcopy(stars, sizeof(stars), "no star times");
		Titan_PrintToChatAll("Wave %d done in %s%s%s, the run is at %s%s.", wave, TITAN_COLOR_GOLD, clock, TITAN_COLOR_DEFAULT, run, star);
	}
	Times_Rank(rank, sizeof(rank));
	LogMessage("time: wave %d of %s (%s) won in %s, %s, run %s, %s", wave, map, s_sTimesPopfile, clock, stars, run, rank);
}

/** From Event_MissionComplete, before the mission is sent. */
void Times_OnMissionEnd(int waves)
{
	if (!s_bTimesRun)
	{
		return;
	}
	s_bTimesDone = true;
	char total[TIMES_LEN], rank[80], map[PLATFORM_MAX_PATH], lost[32];
	Times_Text(Times_RunMs(), total, sizeof(total));
	Times_Rank(rank, sizeof(rank));
	if (s_iTimesLost > 0)
	{
		FormatEx(lost, sizeof(lost), ", with %d lost tr%s", s_iTimesLost, s_iTimesLost == 1 ? "y" : "ies");
	}
	Titan_PrintToChatAll("Mission done in %s%s%s%s. The time of each wave: %s!times%s.",
		TITAN_COLOR_GOLD, total, TITAN_COLOR_DEFAULT, lost, TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT);
	char text[80];
	if (s_iTimesCheat != CHEAT_NONE)
	{
		Cheat_Label(s_iTimesCheat, text, sizeof(text));
		Titan_PrintToChatAll("This run is invalid: %s. It is saved, but does not count.", text);
	}
	else if (s_iTimesWhy != TIMES_RANKED)
	{
		Times_ReasonText(s_iTimesWhy, text, sizeof(text));
		Titan_PrintToChatAll("This run is not ranked: %s.", text);
	}
	GetCurrentMap(map, sizeof(map));
	LogMessage("time: mission %s (%s) won in %s, %d waves, %d lost tries, %s", map, s_sTimesPopfile, total, waves, s_iTimesLost, rank);
}

/** After the mission is sent: the next start of wave 1 is a new run. !times keeps the finished one. */
void Times_Close()
{
	s_bTimesRun = false;
	s_iTimesCarry = TIMES_RANKED;
	s_iTimesCheatCarry = CHEAT_NONE;
}

static void Times_Rank(char[] out, int maxlen)
{
	char text[80];
	if (s_iTimesCheat != CHEAT_NONE)
	{
		Cheat_Label(s_iTimesCheat, text, sizeof(text));
		FormatEx(out, maxlen, "invalid: %s", text);
		return;
	}
	if (s_iTimesWhy == TIMES_RANKED)
	{
		strcopy(out, maxlen, "ranked");
		return;
	}
	Times_ReasonText(s_iTimesWhy, text, sizeof(text));
	FormatEx(out, maxlen, "not ranked: %s", text);
}

public Action Command_Times(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "%sThe times are a menu in the game.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	Times_Menu(client);
	return Plugin_Handled;
}

/** Rows on a page of the !times menu: a wave takes two lines, and a page holds 511 bytes. */
#define TIMES_MENU_ROWS 5

static void Times_Menu(int client)
{
	char run[TIMES_LEN], rank[80], line[128], stars[128], lost[32];
	Times_Text(Times_RunMs(), run, sizeof(run));
	Times_Rank(rank, sizeof(rank));
	Titan_WrapText(rank, rank, sizeof(rank));
	if (Rating_Times(stars, sizeof(stars)))
	{
		Format(stars, sizeof(stars), "\n%s", stars);
	}
	Menu menu = new Menu(Times_OnMenu);
	if (!s_bTimesRun && !s_bTimesDone)
	{
		Titan_MenuTitle(menu, "Run times\nThe won waves of a run count." ... FIT_FILLER, stars);
	}
	else
	{
		if (s_iTimesLost > 0)
		{
			FormatEx(lost, sizeof(lost), ", lost tries: %d", s_iTimesLost);
		}
		Titan_MenuTitle(menu, "%s %s%s\n%s" ... FIT_FILLER, s_bTimesDone ? "Last run" : "This run", run, lost, rank, stars);
	}
	menu.AddItem("records", "Star times and best runs");
	int waves = Mvm_TotalWaves();
	for (int wave = 1; wave <= TIMES_WAVES; wave++)
	{
		if ((wave <= waves || s_iTimesWave[wave] > 0) && Rating_WaveLine(client, wave, s_iTimesWave[wave], line, sizeof(line)))
		{
			menu.AddItem("", line, ITEMDRAW_DISABLED);
		}
	}
	if (menu.ItemCount == 1)
	{
		menu.AddItem("", "No wave won yet", ITEMDRAW_DISABLED);
	}
	menu.Pagination = TIMES_MENU_ROWS;
	Titan_FitMenu(menu, "run times menu");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Times_OnMenu(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		Records_OpenHere(client); // the one row that can be picked
	}
	return 0;
}

/** TIMES_STATE_*: of the run, and before wave 1 of the run that starts next. */
int Times_State()
{
	bool before = Mvm_CurrentWave() <= 1 && !g_bWaveActive && !Times_Finished();
	if ((before ? s_iTimesCheatCarry : s_iTimesCheat) != CHEAT_NONE)
	{
		return TIMES_STATE_INVALID;
	}
	return (before ? s_iTimesCarry : s_iTimesWhy) != TIMES_RANKED ? TIMES_STATE_UNRANKED : TIMES_STATE_RANKED;
}
