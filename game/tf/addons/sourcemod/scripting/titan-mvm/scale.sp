// titan-mvm: robots follow the number of human defenders (titantf/titan#615, #1073). Six defenders
// play a mission as designed. Fewer make robots and tanks weaker (health and damage), make waves
// smaller and allow fewer robots alive at once; more (up to tf_mvm_defenders_team_size, 10 on titan)
// give them more health. Only on mvm_ maps: Attack on Teufort on other maps keeps its balance.
//
// Health and damage: TF2's own population multipliers, tf_populator_health_multiplier as robots
// and tanks spawn, tf_populator_damage_multiplier on every robot hit. The legacy mvmbalancer.smx
// did the same with attributes on each robot.
//
// Smaller waves (#1073): scale-wave.sp. Fewer alive at once: tf_mvm_max_invaders (TF2's limit of
// live robots, 22) drops by titan_mvm_scale_alive percent per missing defender, never under one
// more than the mission's biggest SpawnCount (a group that never fits would stall the wave), and is
// put back at 6 defenders, at a map end and when the plugin unloads. Machine Attacks maps keep all
// their robots and the server's limit (#1345, Scale_CountOn in ma-vanilla.sp).
//
// x1000 (titantf/titan#915): while TF2x1000 runs (tf2x1000_enabled 1) the defenders have x1000
// weapons and the robots do not, so robot and tank health and robot damage get one more factor on
// top (titan_mvm_scale_x1000_*, set in the MvM map configs), and the mission's difficulty counts
// (#1464, #1466). Normal MvM and Machine Attacks keep x1. That part is in scale-x1000.sp, the pure
// part (the cut, which robot stays, the alive limit) in scale-pure.sp.
//
// Progress (titantf/titan#139): upgraded defenders outscale the robots, so robot and tank health
// also grows with the credits the defenders have spent (titan_mvm_scale_progress_step percent per
// titan_mvm_scale_progress_credits spent, on average per defender now on RED) and optionally per
// wave, up to titan_mvm_scale_progress_cap. Spend is a drop in a defender's cash (upgrades,
// canteens, buybacks), sampled each second; a failed wave puts it back to the wave start. On
// Machine Attacks maps by default (their missions are one long wave, so it grows inside it), and
// with TF2x1000 on every map, up to titan_mvm_scale_progress_x1000_cap (#1464).

static ConVar g_cvScale;
static ConVar g_cvScaleHealth;
static ConVar g_cvScaleDamage;
static ConVar g_cvScaleExtra;
ConVar g_cvScaleCount;
static ConVar g_cvScaleAlive;
static ConVar g_cvScaleTest;
static ConVar g_cvMaxInvaders;
int g_iScaleDefenders = -1;
bool g_bScaleX1000;
int g_iScaleTier;               // TitanTier_* of the mission while TF2x1000 is on, else Normal
int g_iScaleAliveBase = -1;  // the server's own tf_mvm_max_invaders
static int g_iScaleAliveCap = -1;   // the value set here, -1 none
static bool g_bScaleSelf;           // tf_mvm_max_invaders is being set here
static char g_sScalePop[PLATFORM_MAX_PATH];
static int g_iScalePopLeast;
static ConVar g_cvScaleProgress;
static ConVar g_cvScaleProgressStep;
static ConVar g_cvScaleProgressCredits;
static ConVar g_cvScaleProgressWave;
static ConVar g_cvScaleProgressCap;
static float g_fScaleProgress = 1.0;               // the progress factor set now
static int g_iScaleSpentUser[MAXPLAYERS + 1];      // userid the spend below belongs to
static int g_iScaleSpent[MAXPLAYERS + 1];          // credits spent this mission
static int g_iScaleSpentWave[MAXPLAYERS + 1];      // ... at the wave start
static int g_iScaleCash[MAXPLAYERS + 1] = { -1, ... };  // cash at the last sample, -1 none

void Scale_Init()
{
	g_cvScale = CreateConVar("titan_mvm_scale", "1", "Scale robots to the number of human defenders on mvm_ maps (0 off)", _, true, 0.0, true, 1.0);
	g_cvScaleHealth = CreateConVar("titan_mvm_scale_health", "10", "Percent robot and tank health taken off per defender below 6", _, true, 0.0, true, 15.0);
	g_cvScaleDamage = CreateConVar("titan_mvm_scale_damage", "10", "Percent robot damage taken off per defender below 6", _, true, 0.0, true, 15.0);
	g_cvScaleExtra = CreateConVar("titan_mvm_scale_extra", "10", "Percent robot and tank health added per defender above 6", _, true, 0.0, true, 50.0);
	g_cvScaleCount = CreateConVar("titan_mvm_scale_count", "10", "Percent fewer plain robots per wave per defender below 6 (giants, tanks, support and mission robots all stay)", _, true, 0.0, true, 15.0);
	g_cvScaleAlive = CreateConVar("titan_mvm_scale_alive", "10", "Percent fewer robots alive at once (tf_mvm_max_invaders) per defender below 6", _, true, 0.0, true, 10.0);
	g_cvScaleTest = CreateConVar("titan_mvm_scale_defenders", "0", "Tests: scale as if this many defenders were on RED (0 counts the humans)", _, true, 0.0, true, 10.0);
	ScaleX1000_Init();
	g_cvScale.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleHealth.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleDamage.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleExtra.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleCount.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleAlive.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleTest.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleProgress = CreateConVar("titan_mvm_scale_progress", "1", "Robot and tank health grows with the defenders' upgrade spend and waves: 0 off, 1 Machine Attacks maps (mvm_ma_), 2 every mvm_ map", _, true, 0.0, true, 2.0);
	g_cvScaleProgressStep = CreateConVar("titan_mvm_scale_progress_step", "5", "Percent robot and tank health added per titan_mvm_scale_progress_credits spent per defender", _, true, 0.0, true, 50.0);
	g_cvScaleProgressCredits = CreateConVar("titan_mvm_scale_progress_credits", "1000", "Credits spent per defender (on average) for one titan_mvm_scale_progress_step", _, true, 100.0, true, 100000.0);
	g_cvScaleProgressWave = CreateConVar("titan_mvm_scale_progress_wave", "0", "Percent robot and tank health added per wave after the first", _, true, 0.0, true, 50.0);
	g_cvScaleProgressCap = CreateConVar("titan_mvm_scale_progress_cap", "2", "Most the progress factor reaches (2 = double health)", _, true, 1.0, true, 10.0);
	g_cvScaleProgress.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleProgressStep.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleProgressCredits.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleProgressWave.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleProgressCap.AddChangeHook(Scale_OnCvarChanged);
	CreateTimer(1.0, Timer_ScaleProgress, _, TIMER_REPEAT);
	HookEvent("mvm_wave_failed", Event_ScaleProgressFailed, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", Event_ScaleProgressReset, EventHookMode_PostNoCopy);
	g_cvMaxInvaders = FindConVar("tf_mvm_max_invaders");
	if (g_cvMaxInvaders != null)
	{
		g_iScaleAliveBase = g_cvMaxInvaders.IntValue;
		g_cvMaxInvaders.AddChangeHook(Scale_OnInvadersChanged);
	}
	HookEvent("player_team", Event_ScaleTeam);
	HookEvent("player_spawn", Event_ScaleSpawn);
	HookEvent("player_death", Event_ScaleDeath, EventHookMode_Pre);
	HookEvent("mvm_wave_complete", Event_ScaleWaveEnd);
	HookEvent("mvm_wave_failed", Event_ScaleWaveEnd);
	HookEvent("mvm_mission_complete", Event_ScaleWaveEnd);
}

public void Scale_OnCvarChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	g_iScaleDefenders = -1;
	Scale_Update();
}

/** A config or staff changed tf_mvm_max_invaders: that is the server's value from now on. */
public void Scale_OnInvadersChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (g_bScaleSelf)
	{
		return;
	}
	g_iScaleAliveBase = StringToInt(newValue);
	g_iScaleAliveCap = -1;
	g_iScaleDefenders = -1;
	RequestFrame(Frame_ScaleUpdate);
}

public void Event_ScaleTeam(Event event, const char[] name, bool dontBroadcast)
{
	// player_team fires before the player is on the new team
	RequestFrame(Frame_ScaleUpdate);
}

public void Frame_ScaleUpdate(any unused)
{
	Scale_Update();
}

/** Human players on RED (the defenders), or titan_mvm_scale_defenders while a test sets it. */
int Scale_Defenders()
{
	if (g_cvScaleTest.IntValue > 0)
	{
		return g_cvScaleTest.IntValue;
	}
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client) && GetClientTeam(client) == view_as<int>(TFTeam_Red))
		{
			count++;
		}
	}
	return count;
}

bool Scale_Active()
{
	return g_cvScale.BoolValue && Mvm_MapContains("mvm_") && Mvm_Playing();
}

/** Health multiplier for `defenders` humans: under 6 takes off, over 6 adds, never under 0.25; times x1000. */
float Scale_Health(int defenders)
{
	if (defenders <= 0)
	{
		return 1.0;
	}
	if (defenders < SCALE_BASE)
	{
		return Scale_Cut(defenders, ScaleX1000_Cut(g_cvScaleHealth.FloatValue)) * Scale_X1000Health();
	}
	return Scale_Extra(defenders, g_cvScaleExtra.FloatValue) * Scale_X1000Health();
}

/** Damage multiplier for `defenders` humans: under 6 takes off, never under 0.25; times x1000, which also adds over 6. */
float Scale_Damage(int defenders)
{
	if (defenders <= 0)
	{
		return 1.0;
	}
	return Scale_Cut(defenders, g_cvScaleDamage.FloatValue) * Scale_X1000Damage() * ScaleX1000_ExtraDamage(defenders);
}

/** The most robots alive at once for `defenders` humans, -1 without tf_mvm_max_invaders. */
static int Scale_AliveFor(int defenders)
{
	if (g_cvMaxInvaders == null || g_iScaleAliveBase <= 0)
	{
		return -1;
	}
	if (defenders <= 0 || defenders >= SCALE_BASE || !Scale_CountOn())
	{
		return g_iScaleAliveBase;
	}
	return Scale_AliveCap(g_iScaleAliveBase, defenders, g_cvScaleAlive.FloatValue, Scale_PopLeast());
}

/** tf_mvm_max_invaders now (22 in TF2), 0 without it. */
int Scale_AliveNow()
{
	return g_cvMaxInvaders == null ? 0 : g_cvMaxInvaders.IntValue;
}

static void Scale_SetAlive(int cap)
{
	if (g_cvMaxInvaders == null || cap <= 0)
	{
		return;
	}
	g_iScaleAliveCap = cap;
	if (g_cvMaxInvaders.IntValue != cap)
	{
		g_bScaleSelf = true;
		g_cvMaxInvaders.IntValue = cap;
		g_bScaleSelf = false;
	}
}

/**
 * One more than the biggest SpawnCount in the mission's popfile: TF2 spawns a group only when all
 * of it fits under tf_mvm_max_invaders. A big number (no cut) when the popfile cannot be read.
 */
static int Scale_PopLeast()
{
	int resource = Mvm_ObjectiveResource();
	if (resource == -1)
	{
		return 1000;
	}
	char path[PLATFORM_MAX_PATH];
	GetEntPropString(resource, Prop_Send, "m_iszMvMPopfileName", path, sizeof(path));
	if (path[0] == '\0')
	{
		return 1000;
	}
	if (StrEqual(path, g_sScalePop))
	{
		return g_iScalePopLeast;
	}
	strcopy(g_sScalePop, sizeof(g_sScalePop), path);
	File file = OpenFile(path, "r", true, NULL_STRING);
	if (file == null)
	{
		g_iScalePopLeast = 1000;
		LogMessage("MvM scale: cannot read %s, robots alive at once stay at the server's limit", path);
		return g_iScalePopLeast;
	}
	int most = 0;
	char line[256];
	while (file.ReadLine(line, sizeof(line)))
	{
		int count = Scale_SpawnCountOf(line);
		if (count > most)
		{
			most = count;
		}
	}
	delete file;
	g_iScalePopLeast = most + 1;
	return g_iScalePopLeast;
}

/** Set TF2's population multipliers and robot limit for the defenders now in game (TF2's own when off). */
void Scale_Update()
{
	ConVar health = FindConVar("tf_populator_health_multiplier");
	ConVar damage = FindConVar("tf_populator_damage_multiplier");
	if (health == null || damage == null)
	{
		return;
	}
	int defenders = Scale_Active() ? Scale_Defenders() : 0;
	bool x1000 = Scale_X1000();
	int tier = x1000 && defenders > 0 ? Titan_CurrentTier() : TitanTier_Normal;
	int alive = Scale_AliveFor(defenders);
	float progress = defenders > 0 ? Scale_ProgressNow() : 1.0;
	if (defenders == g_iScaleDefenders && x1000 == g_bScaleX1000 && tier == g_iScaleTier && alive == g_iScaleAliveCap && progress == g_fScaleProgress)
	{
		return;
	}
	g_iScaleDefenders = defenders;
	g_bScaleX1000 = x1000;
	g_iScaleTier = tier;
	g_fScaleProgress = progress;
	health.FloatValue = Scale_Health(defenders) * progress;
	damage.FloatValue = Scale_Damage(defenders);
	Scale_SetAlive(alive);
	// The robots per wave follow defenders who join mid-wave too (only up).
	Scale_WaveDefenders(defenders);
	ScaleX1000_UpdateTanks();
	if (defenders > 0)
	{
		char difficulty[16];
		Titan_TierName(tier, difficulty, sizeof(difficulty));
		LogMessage("MvM scale: %d defenders, robot health x%.2f, damage x%.2f, %d%% of the plain robots per wave, at most %d alive at once (server %d) (x1000 factor health x%.2f, damage x%.2f, progress health x%.2f), %s mission", defenders, health.FloatValue, damage.FloatValue, Scale_CountOn() ? Scale_KeepPercent(defenders, g_cvScaleCount.FloatValue) : 100, Scale_AliveNow(), g_iScaleAliveBase, Scale_X1000Health(), Scale_X1000Damage(), progress, difficulty);
	}
}

/** A map change or unload leaves TF2's defaults behind. */
void Scale_Reset()
{
	g_iScaleDefenders = -1;
	g_fScaleProgress = 1.0;
	Scale_ProgressForget();
	ScaleX1000_Reset();
	Scale_EndWave();
	ConVar health = FindConVar("tf_populator_health_multiplier");
	ConVar damage = FindConVar("tf_populator_damage_multiplier");
	if (health != null)
	{
		health.FloatValue = 1.0;
	}
	if (damage != null)
	{
		damage.FloatValue = 1.0;
	}
	if (g_iScaleAliveCap != -1 && g_iScaleAliveBase > 0)
	{
		Scale_SetAlive(g_iScaleAliveBase);
	}
	g_iScaleAliveCap = -1;
	g_sScalePop[0] = '\0';
}

/**
 * At a wave start: plan the cut and say it. "Robots at 70% health and 70% damage, 28 of 40 robots
 * this wave, at most 16 at once, for 3 defenders." With x1000 "(x1000: health x20, damage x1.75
 * included)" follows. 6 defenders or more keep the old line (more health only).
 */
void Scale_Announce()
{
	Scale_SampleSpend();
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iScaleSpentWave[client] = g_iScaleSpent[client];
	}
	Scale_Update();
	Scale_StartWave(false);
	Scale_ProgressWave();
}

/** Progress (#139) is on for this map: titan_mvm_scale_progress 2, or 1 on a Machine Attacks map or with TF2x1000. */
static bool Scale_ProgressOn()
{
	int mode = g_cvScaleProgress.IntValue;
	return mode == 2 || (mode == 1 && (Mvm_MapContains("mvm_ma_") || ScaleX1000_Progress()));
}

/** 1 + `wavePercent` per wave after the first + `step` percent per whole `credits` spent, at most `cap`. */
static float Scale_Progress(int wave, int spent, float wavePercent, float step, int credits, float cap)
{
	float percent = 0.0;
	if (wave > 1)
	{
		percent += (wave - 1) * wavePercent;
	}
	if (spent > 0 && credits > 0)
	{
		percent += (spent / credits) * step;
	}
	float value = 1.0 + percent / 100.0;
	return value > cap ? cap : value;
}

/** The progress health factor now, 1.0 when off for this map. */
static float Scale_ProgressNow()
{
	if (!Scale_ProgressOn())
	{
		return 1.0;
	}
	return Scale_Progress(Mvm_CurrentWave(), Scale_SpentAverage(), g_cvScaleProgressWave.FloatValue, g_cvScaleProgressStep.FloatValue, g_cvScaleProgressCredits.IntValue, ScaleX1000_ProgressCap(g_cvScaleProgressCap.FloatValue));
}

/** Credits spent this mission, on average over the human defenders now on RED. */
static int Scale_SpentAverage()
{
	int total = 0;
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client) && GetClientTeam(client) == view_as<int>(TFTeam_Red))
		{
			count++;
			if (g_iScaleSpentUser[client] == GetClientUserId(client))
			{
				total += g_iScaleSpent[client];
			}
		}
	}
	return count == 0 ? 0 : total / count;
}

/** Add each defender's cash drop since the last sample to their spend (a new player starts at 0). */
static void Scale_SampleSpend()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Mvm_IsHuman(client) || GetClientTeam(client) != view_as<int>(TFTeam_Red))
		{
			continue;
		}
		int userid = GetClientUserId(client);
		int cash = GetEntProp(client, Prop_Send, "m_nCurrency");
		if (g_iScaleSpentUser[client] != userid)
		{
			g_iScaleSpentUser[client] = userid;
			g_iScaleSpent[client] = 0;
			g_iScaleSpentWave[client] = 0;
		}
		else if (g_iScaleCash[client] > cash)
		{
			g_iScaleSpent[client] += g_iScaleCash[client] - cash;
		}
		g_iScaleCash[client] = cash;
	}
}

public Action Timer_ScaleProgress(Handle timer)
{
	if (Scale_ProgressOn() && Scale_Active())
	{
		Scale_SampleSpend();
		Scale_Update();
	}
	return Plugin_Continue;
}

/** A failed wave: TF2 puts upgrades and cash back to the wave start, so does the spend. */
public void Event_ScaleProgressFailed(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 0; client <= MaxClients; client++)
	{
		g_iScaleSpent[client] = g_iScaleSpentWave[client];
		g_iScaleCash[client] = -1;
	}
}

/** mvm_reset_stats: the mission restarted or changed. */
public void Event_ScaleProgressReset(Event event, const char[] name, bool dontBroadcast)
{
	Scale_ProgressForget();
}

static void Scale_ProgressForget()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		g_iScaleSpentUser[client] = 0;
		g_iScaleSpent[client] = 0;
		g_iScaleSpentWave[client] = 0;
		g_iScaleCash[client] = -1;
	}
}

/**
 * At a wave start: log the progress factor (every scaled wave, also when off for the map) and, when
 * it adds health, say it: "Robots +15% health as the mission goes on (3000 credits spent per defender)."
 */
static void Scale_ProgressWave()
{
	if (g_iScaleDefenders <= 0)
	{
		return;
	}
	int spent = Scale_SpentAverage();
	ConVar health = FindConVar("tf_populator_health_multiplier");
	LogMessage("MvM scale progress wave %d: robot health x%.2f from progress (%s; %d credits spent per defender, %.0f%% per %d credits, %.0f%% per wave, cap x%.2f), robot health in all x%.2f", Mvm_CurrentWave(), g_fScaleProgress, Scale_ProgressOn() ? "on" : "off on this map", spent, g_cvScaleProgressStep.FloatValue, g_cvScaleProgressCredits.IntValue, g_cvScaleProgressWave.FloatValue, ScaleX1000_ProgressCap(g_cvScaleProgressCap.FloatValue), health == null ? 0.0 : health.FloatValue);
	int percent = RoundToNearest((g_fScaleProgress - 1.0) * 100.0);
	if (percent > 0)
	{
		Titan_PrintPlainAll("\x07ADFF2FRobots +%d%% health as the mission goes on (%d credits spent per defender).", percent, spent);
	}
}
