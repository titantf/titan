// titan-mvm: robots follow the number of human defenders (titantf/titan#615). Six defenders
// play a mission as designed. Fewer make robots and tanks weaker (health and damage), more (up to
// tf_mvm_defenders_team_size, 10 on titan) give them more health. TF2's own population
// multipliers carry it: tf_populator_health_multiplier applies as robots and tanks spawn,
// tf_populator_damage_multiplier to every robot hit. The legacy mvmbalancer.smx did the same with
// attributes on each robot. Only on mvm_ maps: Attack on Teufort on other maps keeps its balance.

#define SCALE_BASE 6

static ConVar g_cvScale;
static ConVar g_cvScaleHealth;
static ConVar g_cvScaleDamage;
static ConVar g_cvScaleExtra;
static int g_iScaleDefenders = -1;

void Scale_Init()
{
	g_cvScale = CreateConVar("titan_mvm_scale", "1", "Scale robots to the number of human defenders on mvm_ maps (0 off)", _, true, 0.0, true, 1.0);
	g_cvScaleHealth = CreateConVar("titan_mvm_scale_health", "10", "Percent robot and tank health taken off per defender below 6", _, true, 0.0, true, 15.0);
	g_cvScaleDamage = CreateConVar("titan_mvm_scale_damage", "10", "Percent robot damage taken off per defender below 6", _, true, 0.0, true, 15.0);
	g_cvScaleExtra = CreateConVar("titan_mvm_scale_extra", "10", "Percent robot and tank health added per defender above 6", _, true, 0.0, true, 50.0);
	g_cvScale.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleHealth.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleDamage.AddChangeHook(Scale_OnCvarChanged);
	g_cvScaleExtra.AddChangeHook(Scale_OnCvarChanged);
	HookEvent("player_team", Event_ScaleTeam);
}

public void Scale_OnCvarChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	g_iScaleDefenders = -1;
	Scale_Update();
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

/** Human players on RED (the defenders). */
int Scale_Defenders()
{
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

/** Health multiplier for `defenders` humans: under 6 takes off, over 6 adds, never under 0.25. */
float Scale_Health(int defenders)
{
	if (defenders <= 0)
	{
		return 1.0;
	}
	if (defenders < SCALE_BASE)
	{
		return Scale_Floor(1.0 - (SCALE_BASE - defenders) * g_cvScaleHealth.FloatValue / 100.0);
	}
	return 1.0 + (defenders - SCALE_BASE) * g_cvScaleExtra.FloatValue / 100.0;
}

/** Damage multiplier for `defenders` humans: under 6 takes off, never under 0.25. */
float Scale_Damage(int defenders)
{
	if (defenders <= 0 || defenders >= SCALE_BASE)
	{
		return 1.0;
	}
	return Scale_Floor(1.0 - (SCALE_BASE - defenders) * g_cvScaleDamage.FloatValue / 100.0);
}

static float Scale_Floor(float value)
{
	return value < 0.25 ? 0.25 : value;
}

/** Set TF2's population multipliers for the defenders now in game (1.0 when off). */
void Scale_Update()
{
	ConVar health = FindConVar("tf_populator_health_multiplier");
	ConVar damage = FindConVar("tf_populator_damage_multiplier");
	if (health == null || damage == null)
	{
		return;
	}
	int defenders = Scale_Active() ? Scale_Defenders() : 0;
	if (defenders == g_iScaleDefenders)
	{
		return;
	}
	g_iScaleDefenders = defenders;
	health.FloatValue = Scale_Health(defenders);
	damage.FloatValue = Scale_Damage(defenders);
	if (defenders > 0)
	{
		LogMessage("MvM scale: %d defenders, robot health x%.2f, damage x%.2f", defenders, health.FloatValue, damage.FloatValue);
	}
}

/** A map change or unload leaves TF2's defaults behind. */
void Scale_Reset()
{
	g_iScaleDefenders = -1;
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
}

/** "Robots at 70% health and 70% damage for 3 defenders." at a wave start, when scaled. */
void Scale_Announce()
{
	Scale_Update();
	if (g_iScaleDefenders <= 0)
	{
		return;
	}
	int health = RoundToNearest(Scale_Health(g_iScaleDefenders) * 100.0);
	int damage = RoundToNearest(Scale_Damage(g_iScaleDefenders) * 100.0);
	if (health == 100 && damage == 100)
	{
		return;
	}
	Titan_PrintToChatAll("Robots at %d%% health and %d%% damage for %d defender%s.", health, damage, g_iScaleDefenders, g_iScaleDefenders == 1 ? "" : "s");
}
