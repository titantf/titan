// titan-mvm: robots on Attack on Teufort maps with TF2x1000 (titantf/titan#6343). The players have the x1000
// weapons there too, but the scaling of scale.sp is for mvm_ maps only, so robots kept the health of normal
// TF2 for a team of any size. On the live servers teams of three or more lost none of 68 waves there, one
// player lost 11% of the waves and two lost 25% (24 to 31 December 2026).
//
// So one or two players keep what they had. Each player after the second adds titan_mvm_scale_aot percent robot
// health, times the difficulty of the mission: an advanced one has x1.65 for 3 players, x3.6 for 6 and x6.2
// for 10, about half of what mvm_ maps have. Robots hit as hard as before, and none are taken out of a wave.
//
// Bosses: what a mission gives more than titan_mvm_scale_x1000_big health (10,000) keeps its own health until a
// plain robot of that size would have more (Scale_BossHealth), so a 40,000 health Pyro is the same for up to
// five players of an advanced mission.
//
// Tanks: Attack on Teufort scales them itself (its aot_tank_scale, x11 on x1000), from the health they spawn
// with, so TF2 makes them with x1.
//
// Included by scale.sp.

/** Players that change nothing. */
#define SCALE_AOT_FREE 2

static ConVar s_cvAot;
int g_iScaleAot;          // players the robots are scaled for on an Attack on Teufort map, 0 off
static bool s_bAotTank;   // TF2 makes a tank: its multiplier is 1.0 for a moment

void ScaleAot_Init()
{
	s_cvAot = CreateConVar("titan_mvm_scale_aot", "50", "Attack on Teufort maps with TF2x1000: percent robot health added per player after the second, times the difficulty of the mission (0 off)", _, true, 0.0, true, 500.0);
	s_cvAot.AddChangeHook(Scale_OnCvarChanged);
}

/** The players to scale for, 0 when this map is not Attack on Teufort with TF2x1000. */
int ScaleAot_Players(bool on)
{
	return on && s_cvAot.FloatValue > 0.0 && Scale_X1000() && Mvm_IsAOT() && !Mvm_MapContains("mvm_") && Mvm_Playing() ? Scale_Defenders() : 0;
}

/** Robot health for `players` in a mission of difficulty `tier`. */
float ScaleAot_Health(int players, int tier)
{
	return Scale_TeamHealth(players, SCALE_AOT_FREE, s_cvAot.FloatValue, Titan_TierFactor(tier));
}

void ScaleAot_Log(int tier, float health)
{
	char difficulty[16];
	Titan_TierName(tier, difficulty, sizeof(difficulty));
	char list[32];
	ConVar cv = FindConVar("tf2x1000_list"); // empty: the default list only
	if (cv != null)
	{
		cv.GetString(list, sizeof(list));
	}
	LogMessage("MvM scale on Attack on Teufort: %d players with x1000 weapons (list \"%s\"), robot health x%.2f, damage x1.00, tanks by Attack on Teufort, %s mission", g_iScaleAot, list, health, difficulty);
}

/** At a wave start, only when the robots have more health than in the mission. */
void ScaleAot_Announce()
{
	int health = RoundToNearest(ScaleX1000_Multiplier() * 100.0);
	if (g_iScaleAot > 0 && health > 100)
	{
		Titan_PrintPlainAll("\x07ADFF2FRobots at %d%% health for %d players.", health, g_iScaleAot);
	}
}

/** A robot of the wave: BLU, or RED while the players attack. */
bool ScaleAot_IsRobot(int client)
{
	return g_iScaleAot > 0 && IsClientInGame(client) && IsFakeClient(client) && !IsClientSourceTV(client) && !IsClientReplay(client)
		&& GetClientTeam(client) == Mvm_RobotTeam();
}

/** A tank was created: TF2 reads the multiplier right after this, before it spawns. */
void ScaleAot_TankMade()
{
	ConVar health = FindConVar("tf_populator_health_multiplier");
	if (g_iScaleAot <= 0 || health == null)
	{
		return;
	}
	s_bAotTank = true;
	health.FloatValue = 1.0;
	RequestFrame(Frame_ScaleAotTank); // a tank that never spawned
}

public void Frame_ScaleAotTank(any unused)
{
	ScaleAot_TankOut();
}

/** The tank spawned: the robots' multiplier again. */
void ScaleAot_TankOut()
{
	ConVar health = FindConVar("tf_populator_health_multiplier");
	if (s_bAotTank && health != null)
	{
		health.FloatValue = g_iScaleAot > 0 ? ScaleAot_Health(g_iScaleAot, g_iScaleTier) : 1.0;
	}
	s_bAotTank = false;
}

void ScaleAot_Reset()
{
	g_iScaleAot = 0;
	s_bAotTank = false;
}
