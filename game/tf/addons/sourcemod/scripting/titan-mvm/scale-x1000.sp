// titan-mvm: what TF2x1000 adds to the robot scaling (titantf/titan#915, #1464, #1466). While
// tf2x1000_enabled is 1 the defenders have x1000 weapons and the robots do not, so on top of the
// defender scaling (scale.sp) come, each times the other (the numbers go with the weapon list of the
// MvM servers, configs/x1000.mvm.txt, #1517):
//
// - titan_mvm_scale_x1000_health / _damage: robot and tank health, robot damage
// - titan_mvm_scale_x1000_cut: the health taken off per defender below 6, steeper than the 10 of the
//   other maps: teams of 6 won nearly every wave, one defender lost most (x20 for 6, x6 alone)
// - the mission's difficulty (titan_mvm_difficulty_*, include/titan/difficulty.inc): all of the
//   factor on health, half of what it adds on damage. titan-legends reads the same ConVars.
// - titan_mvm_scale_x1000_extra percent health per defender above 6, in place of the
//   titan_mvm_scale_extra of the other maps (#1855), and titan_mvm_scale_extra_damage percent damage
// - the upgrade progress (#139) on every map with TF2x1000, with its own cap
// - titan_mvm_scale_x1000_tank on tanks only: everybody can shoot a tank all the time. A tank
//   already on its way follows a change of the scaling and keeps the share of health it has left.
// - robots with very high health in their mission take only a part of all this: scale-big.sp (#1855)
//
// Normal MvM and Machine Attacks maps (tf2x1000_enabled 0) get none of this.
// Included after scale.sp by titan-mvm.sp.

/** Tanks followed at once. */
#define SCALE_TANKS 16

static ConVar s_cvHealth;
static ConVar s_cvCut;
static ConVar s_cvExtra;
static ConVar s_cvDamage;
static ConVar s_cvExtraDamage;
static ConVar s_cvTank;
static ConVar s_cvProgress;
static ConVar s_cvProgressCap;
static int s_iTankRef[SCALE_TANKS] = { INVALID_ENT_REFERENCE, ... };
static float s_fTankBase[SCALE_TANKS];  // health without any scaling, 0.0 until the frame after its spawn
static float s_fTankSet[SCALE_TANKS];   // tf_populator_health_multiplier TF2 made it with
static float s_fTankSpawn[SCALE_TANKS]; // game time

void ScaleX1000_Init()
{
	s_cvHealth = CreateConVar("titan_mvm_scale_x1000_health", "20", "Robot and tank health factor on top of the defender scaling while TF2x1000 is on", _, true, 1.0, true, 200.0);
	s_cvCut = CreateConVar("titan_mvm_scale_x1000_cut", "14", "Percent robot and tank health taken off per defender below 6 while TF2x1000 is on, in place of titan_mvm_scale_health", _, true, 0.0, true, 18.0);
	s_cvExtra = CreateConVar("titan_mvm_scale_x1000_extra", "5", "Percent robot and tank health added per defender above 6 while TF2x1000 is on, in place of titan_mvm_scale_extra", _, true, 0.0, true, 50.0);
	s_cvDamage = CreateConVar("titan_mvm_scale_x1000_damage", "1.75", "Robot damage factor on top of the defender scaling while TF2x1000 is on", _, true, 1.0, true, 20.0);
	s_cvExtraDamage = CreateConVar("titan_mvm_scale_extra_damage", "5", "Percent robot damage added per defender above 6 while TF2x1000 is on", _, true, 0.0, true, 50.0);
	s_cvTank = CreateConVar("titan_mvm_scale_x1000_tank", "1.5", "Tank health factor on top of titan_mvm_scale_x1000_health while TF2x1000 is on", _, true, 1.0, true, 20.0);
	s_cvProgress = CreateConVar("titan_mvm_scale_progress_x1000", "1", "While TF2x1000 is on robot health also grows with the defenders' upgrade spend (needs titan_mvm_scale_progress 1 or 2)", _, true, 0.0, true, 1.0);
	s_cvProgressCap = CreateConVar("titan_mvm_scale_progress_x1000_cap", "1.3", "Most the progress factor reaches while TF2x1000 is on", _, true, 1.0, true, 10.0);
	ConVar normal = CreateConVar("titan_mvm_difficulty_normal", "1.0", "Health factor of robots, tanks and Legends in a normal mission (robots and tanks only while TF2x1000 is on)", _, true, 0.5, true, 10.0);
	ConVar intermediate = CreateConVar("titan_mvm_difficulty_intermediate", "1.15", "Health factor of robots, tanks and Legends in an intermediate mission", _, true, 0.5, true, 10.0);
	ConVar advanced = CreateConVar("titan_mvm_difficulty_advanced", "1.3", "Health factor of robots, tanks and Legends in an advanced mission", _, true, 0.5, true, 10.0);
	ConVar expert = CreateConVar("titan_mvm_difficulty_expert", "1.5", "Health factor of robots, tanks and Legends in an expert mission", _, true, 0.5, true, 10.0);
	ConVar nightmare = CreateConVar("titan_mvm_difficulty_666", "2.0", "Health factor of robots, tanks and Legends in a 666 mission", _, true, 0.5, true, 10.0);
	// CreateConVar leaves the limits of a convar that is there already, so a reload would keep the old 15.
	s_cvCut.SetBounds(ConVarBound_Upper, true, 18.0);
	s_cvHealth.AddChangeHook(Scale_OnCvarChanged);
	s_cvCut.AddChangeHook(Scale_OnCvarChanged);
	s_cvExtra.AddChangeHook(Scale_OnCvarChanged);
	s_cvDamage.AddChangeHook(Scale_OnCvarChanged);
	s_cvExtraDamage.AddChangeHook(Scale_OnCvarChanged);
	s_cvTank.AddChangeHook(Scale_OnCvarChanged);
	s_cvProgress.AddChangeHook(Scale_OnCvarChanged);
	s_cvProgressCap.AddChangeHook(Scale_OnCvarChanged);
	normal.AddChangeHook(Scale_OnCvarChanged);
	intermediate.AddChangeHook(Scale_OnCvarChanged);
	advanced.AddChangeHook(Scale_OnCvarChanged);
	expert.AddChangeHook(Scale_OnCvarChanged);
	nightmare.AddChangeHook(Scale_OnCvarChanged);
}

/** TF2x1000 is on for this map (tf2x1000_enabled 1; Machine Attacks maps set 0 and unload it). */
bool Scale_X1000()
{
	ConVar cv = FindConVar("tf2x1000_enabled");
	return cv != null && cv.BoolValue;
}

/** x1000 health factor with the mission's difficulty in it, 1.0 without TF2x1000. */
float Scale_X1000Health()
{
	return g_bScaleX1000 ? s_cvHealth.FloatValue * Titan_TierFactor(g_iScaleTier) : 1.0;
}

/** Tank health factor on top of the robots' one, 1.0 without TF2x1000. */
float Scale_X1000Tank()
{
	return g_bScaleX1000 ? s_cvTank.FloatValue : 1.0;
}

/** Percent health taken off per defender below 6: `normal` without TF2x1000. */
float ScaleX1000_Cut(float normal)
{
	return g_bScaleX1000 ? s_cvCut.FloatValue : normal;
}

/** Percent health added per defender above 6: `normal` without TF2x1000. */
float ScaleX1000_Extra(float normal)
{
	return g_bScaleX1000 ? s_cvExtra.FloatValue : normal;
}

/** x1000 damage factor with half the mission's difficulty in it, 1.0 without TF2x1000. */
float Scale_X1000Damage()
{
	return g_bScaleX1000 ? s_cvDamage.FloatValue * Scale_TierDamage(Titan_TierFactor(g_iScaleTier)) : 1.0;
}

/** Robot damage factor for the defenders above 6, 1.0 without TF2x1000. */
float ScaleX1000_ExtraDamage(int defenders)
{
	return g_bScaleX1000 ? Scale_Extra(defenders, s_cvExtraDamage.FloatValue) : 1.0;
}

/** Robot health grows with the upgrade spend because TF2x1000 is on. */
bool ScaleX1000_Progress()
{
	return s_cvProgress.BoolValue && Scale_X1000();
}

/** The most the progress factor reaches: `normal` without TF2x1000. */
float ScaleX1000_ProgressCap(float normal)
{
	return Scale_X1000() ? s_cvProgressCap.FloatValue : normal;
}

/** The health multiplier TF2 makes robots and tanks with now. */
float ScaleX1000_Multiplier()
{
	ConVar cv = FindConVar("tf_populator_health_multiplier");
	return cv == null ? 1.0 : cv.FloatValue;
}

/** The slot that holds `ref`, -1 for none; INVALID_ENT_REFERENCE finds a free slot. */
static int ScaleX1000_Slot(int ref)
{
	for (int slot = 0; slot < SCALE_TANKS; slot++)
	{
		if (s_iTankRef[slot] == ref)
		{
			return slot;
		}
	}
	return -1;
}

/** A tank spawned (Hook_TankSpawn): give it the tank factor once TF2 is done with it. */
void ScaleX1000_OnTank(int tank)
{
	if (!g_bScaleX1000 || g_iScaleDefenders <= 0)
	{
		return;
	}
	int slot = ScaleX1000_Slot(INVALID_ENT_REFERENCE);
	float multiplier = ScaleX1000_Multiplier();
	if (slot == -1 || multiplier <= 0.0)
	{
		return;
	}
	s_iTankRef[slot] = EntIndexToEntRef(tank);
	s_fTankBase[slot] = 0.0;
	s_fTankSet[slot] = multiplier;
	s_fTankSpawn[slot] = GetGameTime();
	RequestFrame(Frame_ScaleTank, s_iTankRef[slot]);
}

public void Frame_ScaleTank(int ref)
{
	int slot = ScaleX1000_Slot(ref);
	int tank = EntRefToEntIndex(ref);
	if (slot == -1 || tank <= MaxClients || !IsValidEntity(tank))
	{
		return;
	}
	int made = GetEntProp(tank, Prop_Data, "m_iMaxHealth");
	if (made <= 0)
	{
		s_iTankRef[slot] = INVALID_ENT_REFERENCE;
		return;
	}
	s_fTankBase[slot] = float(made) / s_fTankSet[slot];
	ScaleX1000_SetTank(slot, tank);
	LogMessage("MvM scale tank %d: %d health (%d in the mission, robots x%.2f, tank x%.2f), %d defenders", tank, GetEntProp(tank, Prop_Data, "m_iMaxHealth"), RoundToNearest(s_fTankBase[slot]), ScaleX1000_Multiplier(), s_cvTank.FloatValue, g_iScaleDefenders);
}

/** The health of the tank in `slot` for the scaling now; the share it has left stays. */
static void ScaleX1000_SetTank(int slot, int tank)
{
	int max = GetEntProp(tank, Prop_Data, "m_iMaxHealth");
	int health = GetEntProp(tank, Prop_Data, "m_iHealth");
	int next = Scale_TankHealth(s_fTankBase[slot], ScaleX1000_Multiplier(), s_cvTank.FloatValue);
	if (health <= 0 || max <= 0 || next == max)
	{
		return;
	}
	SetEntProp(tank, Prop_Data, "m_iMaxHealth", next);
	SetEntProp(tank, Prop_Data, "m_iHealth", Scale_KeepShare(health, max, next));
}

/** The scaling changed (Scale_Update): tanks on their way follow. */
void ScaleX1000_UpdateTanks()
{
	if (!g_bScaleX1000 || g_iScaleDefenders <= 0)
	{
		return;
	}
	for (int slot = 0; slot < SCALE_TANKS; slot++)
	{
		if (s_iTankRef[slot] == INVALID_ENT_REFERENCE || s_fTankBase[slot] <= 0.0)
		{
			continue;
		}
		int tank = EntRefToEntIndex(s_iTankRef[slot]);
		if (tank > MaxClients && IsValidEntity(tank))
		{
			ScaleX1000_SetTank(slot, tank);
		}
	}
}

/** OnEntityDestroyed: log how long a tank held (#1464), destroyed or not. */
void ScaleX1000_OnDestroyed(int entity)
{
	if (entity <= MaxClients || entity >= 2048)
	{
		return;
	}
	int ref = EntIndexToEntRef(entity);
	int slot = ref == INVALID_ENT_REFERENCE ? -1 : ScaleX1000_Slot(ref);
	if (slot == -1)
	{
		return;
	}
	int health = GetEntProp(entity, Prop_Data, "m_iHealth");
	LogMessage("MvM scale tank %d gone after %.0f s with %d of %d health left, %d defenders", entity, GetGameTime() - s_fTankSpawn[slot], health < 0 ? 0 : health, GetEntProp(entity, Prop_Data, "m_iMaxHealth"), g_iScaleDefenders);
	s_iTankRef[slot] = INVALID_ENT_REFERENCE;
}

/** A map end or unload: forget the tanks. */
void ScaleX1000_Reset()
{
	for (int slot = 0; slot < SCALE_TANKS; slot++)
	{
		s_iTankRef[slot] = INVALID_ENT_REFERENCE;
	}
}

/** 8.0 as "8", 1.5 as "1.5", 1.25 as "1.25". */
void Scale_Factor(float value, char[] buffer, int maxlen)
{
	int hundredths = RoundToNearest(value * 100.0);
	if (hundredths % 100 == 0)
	{
		FormatEx(buffer, maxlen, "%d", hundredths / 100);
	}
	else if (hundredths % 10 == 0)
	{
		FormatEx(buffer, maxlen, "%.1f", value);
	}
	else
	{
		FormatEx(buffer, maxlen, "%.2f", value);
	}
}
