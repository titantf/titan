// titan-mvm: what the gauntlet perks do (#883, perks.sp).
//
//   Quick Hands, Rapid Fire, Deep Pockets, Overheal, Fleet Foot: TF2 attributes on the player, set
//     again whenever they get their weapons. They need tf2attributes; without it nobody is offered one.
//   Sandbag Plating, Glass Cannon: the player's max health (SDKHook_GetMaxHealth).
//   Steady Aim, Glass Cannon, Giant Slayer, Thick Skin: one damage hook on players and tanks.
//   Bloodthirst, Scavenger, Killing Spree, Phoenix: player_death.
//   Second Wind: SDKHook_OnTakeDamageAlive.
//
// Every hook is only there while somebody has a perk that needs it.

#define PERKS_AMMO_MAX 6           // ammo packs of Scavenger on the ground at once
#define PERKS_AMMO_SECONDS 30.0
#define PERKS_PHOENIX_RADIUS 300.0
#define PERKS_PHOENIX_TANK 600.0   // a tank's origin is far from its sides
#define PERKS_PHOENIX_SECONDS 10.0
#define PERKS_PHOENIX_SOUND "weapons/explode1.wav"
#define PERKS_PHOENIX_EFFECT "ExplosionCore_MidAir"

static bool g_bPerksDamage;                               // players and tanks have the damage hook
static bool g_bPerksAttributes[MAXPLAYERS + 1];           // this file set attributes on the player
static int g_iPerksWinds[MAXPLAYERS + 1];                 // Second Winds used this wave
static bool g_bPerksRisen[MAXPLAYERS + 1];                // Phoenix used this wave
static float g_fPerksRiseAt[MAXPLAYERS + 1];              // game time Phoenix brings them back from this death (0 none)
static float g_fPerksKills[MAXPLAYERS + 1][PERKS_SPREE_KILLS];
static int g_iPerksAmmo[PERKS_AMMO_MAX] = { INVALID_ENT_REFERENCE, ... };

void PerksEffects_Init()
{
	HookEvent("post_inventory_application", Event_PerksInventory);
	HookEvent("player_spawn", Event_PerksSpawn);
	HookEvent("player_death", Event_PerksDeath);
	HookEvent("mvm_wave_failed", Event_PerksWaveLost, EventHookMode_PostNoCopy);
}

void PerksEffects_Precache()
{
	PrecacheSound(PERKS_PHOENIX_SOUND);
	Titan_PrecacheParticle(PERKS_PHOENIX_EFFECT);
}

static bool PerksEffects_HasAttributes()
{
	return GetFeatureStatus(FeatureType_Native, "TF2Attrib_SetByName") == FeatureStatus_Available;
}

/** The perks nobody is offered now. */
void PerksEffects_Excluded(bool excluded[PERKS_COUNT])
{
	bool missing = !PerksEffects_HasAttributes();
	excluded[PERKS_QUICK_HANDS] = missing;
	excluded[PERKS_RAPID_FIRE] = missing;
	excluded[PERKS_DEEP_POCKETS] = missing;
	excluded[PERKS_OVERHEAL] = missing;
	excluded[PERKS_FLEET_FOOT] = missing;
	// These modifiers keep the downed down (mods-respawn.sp).
	excluded[PERKS_PHOENIX] = Mods_Has(MODS_HARDCORE) || Mods_Has(MODS_NO_RESPAWNS);
}

void PerksEffects_WaveBegin()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iPerksWinds[client] = 0;
		g_bPerksRisen[client] = false;
	}
}

void PerksEffects_WaveEnd()
{
	for (int slot = 0; slot < PERKS_AMMO_MAX; slot++)
	{
		int pack = EntRefToEntIndex(g_iPerksAmmo[slot]);
		if (Titan_IsValidEnt(pack))
		{
			RemoveEntity(pack);
		}
		g_iPerksAmmo[slot] = INVALID_ENT_REFERENCE;
	}
}

public void Event_PerksWaveLost(Event event, const char[] name, bool dontBroadcast)
{
	PerksEffects_WaveEnd();
}

void PerksEffects_Forget(int client)
{
	g_bPerksAttributes[client] = false;
	g_iPerksWinds[client] = 0;
	g_bPerksRisen[client] = false;
	g_fPerksRiseAt[client] = 0.0;
	for (int kill = 0; kill < PERKS_SPREE_KILLS; kill++)
	{
		g_fPerksKills[client][kill] = 0.0;
	}
}

/** What the player used up in this wave: Second Winds and Phoenix. */
void PerksEffects_GetUsed(int client, int used[2])
{
	used[0] = g_iPerksWinds[client];
	used[1] = g_bPerksRisen[client] ? 1 : 0;
}

void PerksEffects_SetUsed(int client, const int used[2])
{
	g_iPerksWinds[client] = used[0];
	g_bPerksRisen[client] = used[1] != 0;
}

/** The player's levels changed, or they got new weapons. */
void PerksEffects_Apply(int client)
{
	SDKUnhook(client, SDKHook_GetMaxHealth, Perks_OnGetMaxHealth);
	if (Perks_Level(client, PERKS_SANDBAG) > 0 || Perks_Level(client, PERKS_GLASS_CANNON) > 0)
	{
		SDKHook(client, SDKHook_GetMaxHealth, Perks_OnGetMaxHealth);
	}
	SDKUnhook(client, SDKHook_OnTakeDamageAlive, Perks_OnTakeDamageAlive);
	if (Perks_Level(client, PERKS_SECOND_WIND) > 0)
	{
		SDKHook(client, SDKHook_OnTakeDamageAlive, Perks_OnTakeDamageAlive);
	}
	if (!g_bPerksDamage && (Perks_Level(client, PERKS_STEADY_AIM) > 0 || Perks_Level(client, PERKS_GLASS_CANNON) > 0
		|| Perks_Level(client, PERKS_GIANT_SLAYER) > 0 || Perks_Level(client, PERKS_THICK_SKIN) > 0))
	{
		g_bPerksDamage = true;
		PerksEffects_HookAll(true);
	}
	PerksEffects_SetAttributes(client);
}

/** Every perk is gone (perks.sp has forgotten the levels): what this file put on players goes too. */
void PerksEffects_Clear()
{
	PerksEffects_WaveEnd();
	if (g_bPerksDamage)
	{
		g_bPerksDamage = false;
		PerksEffects_HookAll(false);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client))
		{
			PerksEffects_Apply(client);
		}
		PerksEffects_Forget(client);
	}
}

// ---- attributes ----

static void PerksEffects_SetAttributes(int client)
{
	int quick = Perks_Level(client, PERKS_QUICK_HANDS);
	int rapid = Perks_Level(client, PERKS_RAPID_FIRE);
	int deep = Perks_Level(client, PERKS_DEEP_POCKETS);
	int overheal = Perks_Level(client, PERKS_OVERHEAL);
	int fleet = Perks_Level(client, PERKS_FLEET_FOOT);
	bool wanted = quick + rapid + deep + overheal + fleet > 0;
	if ((!wanted && !g_bPerksAttributes[client]) || !PerksEffects_HasAttributes())
	{
		return;
	}
	g_bPerksAttributes[client] = wanted;
	PerksEffects_SetAttribute(client, "reload time increased hidden", quick, 1.0 - 0.15 * float(quick));
	PerksEffects_SetAttribute(client, "fire rate bonus HIDDEN", rapid, 1.0 - 0.1 * float(rapid));
	PerksEffects_SetAttribute(client, "clip size penalty HIDDEN", deep, 1.0 + 0.25 * float(deep));
	PerksEffects_SetAttribute(client, "hidden primary max ammo bonus", deep, 1.0 + 0.25 * float(deep));
	PerksEffects_SetAttribute(client, "hidden secondary max ammo penalty", deep, 1.0 + 0.25 * float(deep));
	PerksEffects_SetAttribute(client, "patient overheal penalty", overheal, 1.0 + 0.4 * float(overheal));
	PerksEffects_SetAttribute(client, "major move speed bonus", fleet, 1.0 + 0.07 * float(fleet));
	TF2Attrib_ClearCache(client);
	// a weapon that was fired before remembers its own speed and clip until it is cleared too
	for (int i = 0; i < GetEntPropArraySize(client, Prop_Send, "m_hMyWeapons"); i++)
	{
		int weapon = GetEntPropEnt(client, Prop_Send, "m_hMyWeapons", i);
		if (weapon != -1)
		{
			TF2Attrib_ClearCache(weapon);
		}
	}
	if (IsPlayerAlive(client))
	{
		TF2_AddCondition(client, TFCond_SpeedBuffAlly, 0.01); // TF2 works out the move speed again
	}
}

static void PerksEffects_SetAttribute(int client, char[] name, int level, float value)
{
	if (level > 0)
	{
		TF2Attrib_SetByName(client, name, value);
	}
	else
	{
		TF2Attrib_RemoveByName(client, name);
	}
}

public void Event_PerksInventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (g_bPerksAny && Mods_IsDefender(client) && Perks_Active())
	{
		// After the other plugins and TF2's upgrades had their turn.
		CreateTimer(0.1, Timer_PerksInventory, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_PerksInventory(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (g_bPerksAny && Extras_IsLiveDefender(client))
	{
		Perks_Load(client);
		PerksEffects_Apply(client);
	}
	return Plugin_Stop;
}

// ---- health and damage ----

public Action Perks_OnGetMaxHealth(int client, int &maxHealth)
{
	if (client < 1 || client > MaxClients || maxHealth <= 0)
	{
		return Plugin_Continue;
	}
	maxHealth = Perks_MaxHealth(maxHealth, g_iPerkLevel[client]);
	return Plugin_Changed;
}

static void PerksEffects_HookAll(bool hook)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			PerksEffects_HookDamage(client, hook);
		}
	}
	int tank = -1;
	while ((tank = FindEntityByClassname(tank, "tank_boss")) != -1)
	{
		PerksEffects_HookDamage(tank, hook);
	}
}

static void PerksEffects_HookDamage(int entity, bool hook)
{
	SDKUnhook(entity, SDKHook_OnTakeDamage, Perks_OnTakeDamage);
	if (hook)
	{
		SDKHook(entity, SDKHook_OnTakeDamage, Perks_OnTakeDamage);
	}
}

void Perks_OnEntityCreated(int entity, const char[] classname)
{
	if (g_bPerksDamage && entity > MaxClients && StrEqual(classname, "tank_boss", false))
	{
		PerksEffects_HookDamage(entity, true);
	}
}

public void Event_PerksSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	g_fPerksRiseAt[client] = 0.0; // back up: Phoenix does not wait for their next death (#6410)
	if (client != 0 && g_bPerksDamage)
	{
		PerksEffects_HookDamage(client, true);
	}
}

/** Players and tanks (tank_boss). */
public Action Perks_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (attacker < 1 || attacker > MaxClients || attacker == victim || !IsClientInGame(attacker))
	{
		return Plugin_Continue;
	}
	float scale = 1.0;
	bool tank = victim > MaxClients;
	if (tank || Mods_IsRobot(victim))
	{
		if (!Mods_IsDefender(attacker))
		{
			return Plugin_Continue;
		}
		bool slayer = Perks_Level(attacker, PERKS_GIANT_SLAYER) > 0;
		scale = Perks_DamageOut(g_iPerkLevel[attacker], slayer && (tank || Titan_IsGiant(victim)));
	}
	else if (Mods_IsDefender(victim))
	{
		scale = Perks_DamageIn(g_iPerkLevel[victim]);
	}
	if (scale == 1.0)
	{
		return Plugin_Continue;
	}
	damage *= scale;
	return Plugin_Changed;
}

/** Second Wind: a deadly hit leaves the player at 1 health, and safe for 2 seconds. */
public Action Perks_OnTakeDamageAlive(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	int health = GetClientHealth(victim);
	if (float(health) - damage >= 1.0 || g_iPerksWinds[victim] >= Perks_Level(victim, PERKS_SECOND_WIND)
		|| !Extras_IsLiveDefender(victim) || !Extras_WaveRunning())
	{
		return Plugin_Continue;
	}
	g_iPerksWinds[victim]++;
	damage = health > 1 ? float(health - 1) : 0.0;
	TF2_AddCondition(victim, TFCond_Ubercharged, 2.0);
	Titan_PrintHint(victim, "Second Wind: that hit would have killed you");
	return Plugin_Changed;
}

// ---- kills and deaths ----

public void Event_PerksDeath(Event event, const char[] name, bool dontBroadcast)
{
	// A Dead Ringer feign is no death.
	if (!g_bPerksAny || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) != 0)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (Mods_IsRobot(victim))
	{
		int killer = GetClientOfUserId(event.GetInt("attacker"));
		if (Extras_IsLiveDefender(killer))
		{
			PerksEffects_Kill(killer, victim);
		}
	}
	else if (Mods_IsDefender(victim) && Perks_Level(victim, PERKS_PHOENIX) > 0 && !g_bPerksRisen[victim] && Extras_WaveRunning())
	{
		g_bPerksRisen[victim] = true;
		PerksEffects_Phoenix(victim);
	}
}

static void PerksEffects_Kill(int client, int robot)
{
	int thirst = Perks_Level(client, PERKS_BLOODTHIRST);
	if (thirst > 0)
	{
		Extras_HealPercent(client, PERKS_BLOODTHIRST_PERCENT * float(thirst));
	}
	if (GetRandomInt(0, 99) < PERKS_SCAVENGER_PERCENT * Perks_Level(client, PERKS_SCAVENGER))
	{
		PerksEffects_DropAmmo(robot);
	}
	if (Perks_Level(client, PERKS_KILLING_SPREE) > 0)
	{
		float now = GetGameTime();
		for (int kill = 0; kill < PERKS_SPREE_KILLS - 1; kill++)
		{
			g_fPerksKills[client][kill] = g_fPerksKills[client][kill + 1];
		}
		g_fPerksKills[client][PERKS_SPREE_KILLS - 1] = now;
		if (g_fPerksKills[client][0] > 0.0 && now - g_fPerksKills[client][0] <= PERKS_SPREE_SECONDS)
		{
			TF2_AddCondition(client, TFCond_Buffed, PERKS_SPREE_SECONDS);
		}
	}
}

/** Scavenger: a small ammo pack where the robot fell, at most PERKS_AMMO_MAX around. */
static void PerksEffects_DropAmmo(int robot)
{
	int slot = 0;
	while (slot < PERKS_AMMO_MAX && EntRefToEntIndex(g_iPerksAmmo[slot]) != INVALID_ENT_REFERENCE)
	{
		slot++;
	}
	if (slot >= PERKS_AMMO_MAX || !Titan_CanSpawnEntity())
	{
		return;
	}
	int pack = CreateEntityByName("item_ammopack_small");
	if (!Titan_IsValidEnt(pack))
	{
		return;
	}
	float at[3];
	GetClientAbsOrigin(robot, at);
	at[2] += 16.0;
	Extras_ToFloor(at, 16.0);
	DispatchKeyValue(pack, "AutoMaterialize", "0"); // a taken one stays gone
	DispatchKeyValueVector(pack, "origin", at);
	if (!DispatchSpawn(pack))
	{
		RemoveEntity(pack);
		return;
	}
	TeleportEntity(pack, at, NULL_VECTOR, NULL_VECTOR);
	g_iPerksAmmo[slot] = EntIndexToEntRef(pack);
	Titan_KillEntityIn(pack, PERKS_AMMO_SECONDS);
}

/** Phoenix: an explosion where the player fell, and back in 10 seconds with half their health. */
static void PerksEffects_Phoenix(int client)
{
	float at[3];
	GetClientAbsOrigin(client, at);
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteFloatArray(at, sizeof(at));
	RequestFrame(Frame_PerksBlast, pack); // not from inside the hit that killed them
	if (!Mods_Has(MODS_HARDCORE) && !Mods_Has(MODS_NO_RESPAWNS))
	{
		g_fPerksRiseAt[client] = GetGameTime() + PERKS_PHOENIX_SECONDS;
		CreateTimer(PERKS_PHOENIX_SECONDS, Timer_PerksRise, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
		Titan_PrintToChat(client, "Phoenix: you are back in %d seconds.", RoundToNearest(PERKS_PHOENIX_SECONDS));
	}
}

public void Frame_PerksBlast(DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	float at[3], center[3];
	pack.ReadFloatArray(at, sizeof(at));
	delete pack;
	if (client == 0 || !IsClientInGame(client))
	{
		return;
	}
	at[2] += 40.0;
	Titan_CreateParticleAt(PERKS_PHOENIX_EFFECT, at, 3.0);
	EmitSoundToAll(PERKS_PHOENIX_SOUND, SOUND_FROM_WORLD, SNDCHAN_AUTO, SNDLEVEL_GUNFIRE, SND_NOFLAGS, SNDVOL_NORMAL, SNDPITCH_NORMAL, -1, at);
	for (int robot = 1; robot <= MaxClients; robot++)
	{
		if (!Mods_IsRobot(robot) || !IsPlayerAlive(robot))
		{
			continue;
		}
		GetClientAbsOrigin(robot, center);
		center[2] += 40.0;
		if (GetVectorDistance(at, center) <= PERKS_PHOENIX_RADIUS)
		{
			bool big = Titan_IsGiant(robot) || Extras_IsBoss(robot) || Extras_IsBuster(robot);
			SDKHooks_TakeDamage(robot, client, client, Perks_PhoenixDamage(Extras_MaxHealth(robot), big), DMG_BLAST);
		}
	}
	int tank = -1;
	while ((tank = FindEntityByClassname(tank, "tank_boss")) != -1)
	{
		GetEntPropVector(tank, Prop_Send, "m_vecOrigin", center);
		if (GetVectorDistance(at, center) <= PERKS_PHOENIX_TANK)
		{
			SDKHooks_TakeDamage(tank, client, client, Perks_PhoenixDamage(GetEntProp(tank, Prop_Data, "m_iMaxHealth"), true), DMG_BLAST);
		}
	}
}

public Action Timer_PerksRise(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	// Not the death this timer is for: they were back in between. A timer may run a moment early.
	if (g_fPerksRiseAt[client] == 0.0 || GetGameTime() < g_fPerksRiseAt[client] - 0.5)
	{
		return Plugin_Stop;
	}
	g_fPerksRiseAt[client] = 0.0;
	if (g_bPerksAny && Mods_IsDefender(client) && !IsPlayerAlive(client) && Extras_WaveRunning()
		&& !Mods_Has(MODS_HARDCORE) && !Mods_Has(MODS_NO_RESPAWNS))
	{
		TF2_RespawnPlayer(client);
		CreateTimer(0.2, Timer_PerksRisen, userId, TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Stop;
}

public Action Timer_PerksRisen(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (Extras_IsLiveDefender(client))
	{
		int half = Extras_MaxHealth(client) / 2;
		SetEntityHealth(client, half < 1 ? 1 : half);
	}
	return Plugin_Stop;
}
