// titan-mvm: what the robot heads (heads.sp), spell drops (spells.sp) and gauntlet perks
// (perks.sp) of #883 share: where they run, and what a robot is.

/** They may run on this map: an MvM mvm_ map, not Machine Attacks or another special map. */
bool Extras_MapOk()
{
	return Mvm_MapContains("mvm_") && !Mvm_IsSpecial() && Mvm_Playing();
}

/** A wave is being played (not between waves, not on the win or fail screen). */
bool Extras_WaveRunning()
{
	if (GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		return false;
	}
	int resource = Mvm_ObjectiveResource();
	return resource != -1 && GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves") == 0;
}

/** A reload in the middle of a mission loses its run, votes and perks: the players are told (#3339). */
void Extras_TellReloaded()
{
	if (!g_bLate || FindEntityByClassname(-1, "tf_gamerules") == -1 || !Mvm_Playing()
		|| (Mvm_CurrentWave() <= 1 && !Extras_WaveRunning()))
	{
		return;
	}
	Titan_PrintToChatAll("The MvM extras restarted: modifiers, perks and Chaos are off, and this mission does not count for the records.");
}

/** Max health with upgrades, attributes and perks (the player resource), else the player's own. */
int Extras_MaxHealth(int client)
{
	int resource = GetPlayerResourceEntity();
	if (resource > 0 && IsValidEntity(resource) && HasEntProp(resource, Prop_Send, "m_iMaxHealth"))
	{
		int maxHealth = GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client);
		if (maxHealth > 0)
		{
			return maxHealth;
		}
	}
	return HasEntProp(client, Prop_Data, "m_iMaxHealth") ? GetEntProp(client, Prop_Data, "m_iMaxHealth") : 0;
}

/** A Sentry Buster, also one with a mission's own class icon: TF2 gives each its stock model (#3267). */
bool Extras_IsBuster(int client)
{
	if (HasEntProp(client, Prop_Send, "m_iszClassIcon"))
	{
		char icon[64];
		GetEntPropString(client, Prop_Send, "m_iszClassIcon", icon, sizeof(icon));
		if (Titan_IsBusterIcon(icon))
		{
			return true;
		}
	}
	return Titan_IsBusterModel(client);
}

/** A robot with TF2's boss health bar. */
bool Extras_IsBoss(int client)
{
	return HasEntProp(client, Prop_Send, "m_bUseBossHealthBar") && GetEntProp(client, Prop_Send, "m_bUseBossHealthBar") != 0;
}

/** A living defender. */
bool Extras_IsLiveDefender(int client)
{
	return Mods_IsDefender(client) && IsPlayerAlive(client);
}

/** Heals a living defender by `percent` of their max health, never above it. */
void Extras_HealPercent(int client, float percent)
{
	int health = GetClientHealth(client);
	int healed = Mods_BloodlustHealth(health, Extras_MaxHealth(client), percent);
	if (healed > health)
	{
		SetEntityHealth(client, healed);
	}
}

/** Moves `at` down to `lift` units above the floor under it. */
void Extras_ToFloor(float at[3], float lift)
{
	Handle trace = TR_TraceRayFilterEx(at, view_as<float>({ 90.0, 0.0, 0.0 }), MASK_SOLID_BRUSHONLY, RayType_Infinite, Extras_OnFloorTrace);
	if (TR_DidHit(trace))
	{
		TR_GetEndPosition(at, trace);
		at[2] += lift;
	}
	delete trace;
}

public bool Extras_OnFloorTrace(int entity, int mask)
{
	return entity == 0;
}
