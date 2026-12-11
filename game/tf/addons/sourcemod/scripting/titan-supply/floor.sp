// Floor loot (legacy titan/loot/{gem,badge,drop,crumpkin,gold}.sp): touch
// pickups spawned by deaths and supply events. Gems, badges and XP vials are
// reported as economy.loot (the server rolls gem drop vs lucky coin, badge XP
// and vial tier); crumpkins (crit candy) and gold are in-game only.

#define FLOOR_PICKUP_GRACE 1.3

float g_flSpawnedAt[TITAN_ENTITY_SLOTS];

void Floor_Precache()
{
	for (int i = 0; i < sizeof(g_sGemModels); i++)
	{
		PrecacheModel(g_sGemModels[i]);
	}
	for (int i = 1; i < HOLIDAY_COUNT; i++)
	{
		PrecacheModel(g_sGemHolidayModel[i]);
	}
	PrecacheModel(MDL_BADGEDROP);
	PrecacheModel(MDL_XPDROP);
	PrecacheModel(MDL_CRUMPKIN);
	PrecacheModel(MDL_GOLD);
	PrecacheSound("ui/item_medal_pickup.wav");
	PrecacheSound("items/pumpkin_drop.wav");
	PrecacheSound("items/pumpkin_pickup.wav");
}

/** A tf_halloween_pickup that kills itself on pickup or after `lifetime`. */
static int Floor_CreatePickup(const char[] model, const char[] scale, const char[] particle, const char[] sound)
{
	if (!Titan_CanSpawnEntity() || !Util_IsRoundActive())
	{
		return -1;
	}
	int entity = CreateEntityByName("tf_halloween_pickup");
	if (!Titan_IsValidEnt(entity))
	{
		return -1;
	}
	DispatchKeyValue(entity, "powerup_model", model);
	DispatchKeyValue(entity, "modelscale", scale);
	DispatchKeyValue(entity, "pickup_sound", sound);
	DispatchKeyValue(entity, "pickup_particle", particle);
	g_flSpawnedAt[entity] = GetEngineTime();
	return entity;
}

static void Floor_Launch(int entity, const float pos[3], bool spin)
{
	TeleportEntity(entity, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(entity);
	ActivateEntity(entity);
	SetEntityMoveType(entity, MOVETYPE_FLYGRAVITY);
	SetEntProp(entity, Prop_Data, "m_iEFlags", (1 << 23) | (1 << 22) | (2 << 18));
	float vel[3], ang[3];
	vel[0] = GetRandomFloat(-300.0, 300.0);
	vel[1] = GetRandomFloat(-300.0, 300.0);
	vel[2] = GetRandomFloat(300.0, 500.0);
	if (spin)
	{
		ang[1] = GetRandomFloat(0.0, 360.0);
	}
	TeleportEntity(entity, NULL_VECTOR, ang, vel);
	SetEntProp(entity, Prop_Data, "m_MoveCollide", 1);
}

static void Floor_KillOnPickup(int entity, float lifetime)
{
	SetVariantString("OnRedPickup !self:Kill::0.0:1");
	AcceptEntityInput(entity, "AddOutput");
	SetVariantString("OnBluePickup !self:Kill::0.0:1");
	AcceptEntityInput(entity, "AddOutput");
	Titan_KillEntityIn(entity, lifetime);
}

/** Valid human toucher, alive and visible, after the spawn grace time. */
static bool Floor_CanPickup(int entity, int client, bool humansOnly = true)
{
	if (!Titan_IsValidClient(client, !humansOnly) || !IsPlayerAlive(client) || Titan_IsInvisible(client))
	{
		return false;
	}
	return GetEngineTime() - g_flSpawnedAt[entity] >= FLOOR_PICKUP_GRACE;
}

// ---- gems (legacy SpawnGems / Hook_GemTouch) ----

void Floor_SpawnGems(const float origin[3], int count, int source)
{
	int holiday = Util_Holiday();
	float pos[3];
	pos = origin;
	for (int i = 0; i < count; i++)
	{
		char model[PLATFORM_MAX_PATH];
		if (holiday == HOLIDAY_NONE)
		{
			strcopy(model, sizeof(model), g_sGemModels[GetRandomInt(0, sizeof(g_sGemModels) - 1)]);
		}
		else
		{
			strcopy(model, sizeof(model), g_sGemHolidayModel[holiday]);
		}
		int entity = Floor_CreatePickup(model, g_sGemHolidayScale[holiday], "bday_confetti_colors", "vo/null.mp3");
		if (entity == -1)
		{
			return;
		}
		g_iLootSource[entity] = source;
		Floor_Launch(entity, pos, true);
		SDKHook(entity, SDKHook_Touch, Hook_GemTouch);
		Floor_KillOnPickup(entity, 30.0);
	}
}

public Action Hook_GemTouch(int entity, int client)
{
	if (!Floor_CanPickup(entity, client))
	{
		return Plugin_Handled;
	}
	SDKUnhook(entity, SDKHook_Touch, Hook_GemTouch);
	EmitSoundToAll("ui/item_medal_pickup.wav", client);
	Loot_Emit(client, "gems", g_iLootSource[entity]);
	if (g_bLaw)
	{
		Law_Progress(client, 0, LAW_PICKUP_GEM);
	}
	return Plugin_Continue;
}

// ---- XP badges (legacy SpawnBadges / Hook_BadgeTouch) ----

void Floor_SpawnBadges(const float origin[3], int count, int source)
{
	float pos[3];
	pos = origin;
	pos[2] += 40.0;
	for (int i = 0; i < count; i++)
	{
		int entity = Floor_CreatePickup(MDL_BADGEDROP, "0.8", "bday_confetti_colors", "vo/null.mp3");
		if (entity == -1)
		{
			return;
		}
		g_iLootSource[entity] = source;
		Floor_Launch(entity, pos, true);
		SetEntProp(entity, Prop_Data, "m_nSkin", GetRandomInt(0, 48));
		SDKHook(entity, SDKHook_Touch, Hook_BadgeTouch);
		Floor_KillOnPickup(entity, 30.0);
	}
}

public Action Hook_BadgeTouch(int entity, int client)
{
	if (!Floor_CanPickup(entity, client))
	{
		return Plugin_Handled;
	}
	SDKUnhook(entity, SDKHook_Touch, Hook_BadgeTouch);
	EmitSoundToAll("ui/item_medal_pickup.wav", client);
	Loot_Emit(client, "xpBadge", g_iLootSource[entity]);
	return Plugin_Continue;
}

// ---- XP vials (legacy SpawnDrop / Hook_XPDropTouch): the server rolls 1 000–50 000 XP ----

void Floor_SpawnXpVial(const float pos[3], int source)
{
	int entity = Floor_CreatePickup(MDL_XPDROP, "1.5", "", "vo/null.mp3");
	if (entity == -1)
	{
		return;
	}
	g_iLootSource[entity] = source;
	float vel[3];
	vel[0] = GetRandomFloat(-128.0, 128.0);
	vel[1] = GetRandomFloat(-128.0, 128.0);
	vel[2] = GetRandomFloat(64.0, 256.0);
	DispatchSpawn(entity);
	ActivateEntity(entity);
	SetEntityModel(entity, MDL_XPDROP);
	SetEntityMoveType(entity, MOVETYPE_STEP);
	SetEntProp(entity, Prop_Data, "m_nSkin", GetRandomInt(0, 6));
	TeleportEntity(entity, pos, NULL_VECTOR, vel);
	SDKHook(entity, SDKHook_Touch, Hook_XpVialTouch);
	Floor_KillOnPickup(entity, 60.0);
}

public Action Hook_XpVialTouch(int entity, int client)
{
	if (!Titan_IsValidClient(client, false) || !IsPlayerAlive(client) || Titan_IsInvisible(client)
		|| GetEngineTime() - g_flSpawnedAt[entity] < 2.0)
	{
		return Plugin_Handled;
	}
	SDKUnhook(entity, SDKHook_Touch, Hook_XpVialTouch);
	Loot_Emit(client, "xpVial", g_iLootSource[entity]);
	if (g_bLaw)
	{
		Law_Progress(client, 0, LAW_PICKUP_XPDROP);
	}
	return Plugin_Continue;
}

// ---- crumpkins (legacy SpawnCrumpkins): crit candy, law progress only ----

void Floor_SpawnCrumpkins(const float origin[3], int count)
{
	float pos[3];
	pos = origin;
	for (int i = 0; i < count; i++)
	{
		int entity = Floor_CreatePickup(MDL_CRUMPKIN, "1.1", "", "items/pumpkin_pickup.wav");
		if (entity == -1)
		{
			return;
		}
		Floor_Launch(entity, pos, false);
		SDKHook(entity, SDKHook_Touch, Hook_CrumpkinTouch);
		Floor_KillOnPickup(entity, 30.0);
		EmitSoundToAll("items/pumpkin_drop.wav", entity);
	}
}

public Action Hook_CrumpkinTouch(int entity, int client)
{
	if (!Floor_CanPickup(entity, client, false))
	{
		return Plugin_Handled;
	}
	SDKUnhook(entity, SDKHook_Touch, Hook_CrumpkinTouch);
	TF2_AddCondition(client, TFCond_HalloweenCritCandy, 3.2);
	if (g_bLaw && !IsFakeClient(client))
	{
		Law_Progress(client, 0, LAW_PICKUP_CRUMPKIN);
	}
	return Plugin_Continue;
}

// ---- gold ingots (legacy SpawnGold): cosmetic, law progress only ----

static const char g_sGoldTypes[4][] = { "Bronze", "Silver", "Gold", "Platinum" };
static const int g_iGoldAmounts[4] = { 10, 30, 50, 100 };
int g_iGoldTier[TITAN_ENTITY_SLOTS];

void Floor_SpawnGold(const float origin[3], int count, float offset = 20.0)
{
	float pos[3], ang[3];
	pos = origin;
	pos[2] += offset;
	ang[1] = GetRandomFloat(0.0, 360.0);
	for (int i = 0; i < count; i++)
	{
		pos[0] += GetRandomFloat(-100.0, 100.0);
		pos[1] += GetRandomFloat(-100.0, 100.0);
		pos[2] += GetRandomFloat(10.0, 50.0);
		int roll = GetRandomInt(1, 100);
		int tier = roll >= 95 ? 3 : (roll >= 80 ? 2 : (roll >= 50 ? 1 : 0));
		if (!Titan_CanSpawnEntity() || !Util_IsRoundActive())
		{
			return;
		}
		int entity = CreateEntityByName("tf_halloween_pickup");
		if (!Titan_IsValidEnt(entity))
		{
			return;
		}
		g_iGoldTier[entity] = tier;
		g_flSpawnedAt[entity] = GetEngineTime();
		DispatchKeyValueVector(entity, "origin", pos);
		DispatchKeyValue(entity, "pickup_sound", "vo/null.mp3");
		DispatchSpawn(entity);
		SetEntityMoveType(entity, MOVETYPE_FLYGRAVITY);
		SetEntProp(entity, Prop_Data, "m_iEFlags", (1 << 23) | (1 << 22) | (2 << 18));
		float vel[3];
		vel[0] = GetRandomFloat(-300.0, 300.0);
		vel[1] = GetRandomFloat(-300.0, 300.0);
		vel[2] = GetRandomFloat(300.0, 500.0);
		TeleportEntity(entity, NULL_VECTOR, ang, vel);
		SetEntProp(entity, Prop_Data, "m_MoveCollide", 1);
		SetEntPropFloat(entity, Prop_Send, "m_flModelScale", 1.4);
		Floor_KillOnPickup(entity, 30.0);
		SDKHook(entity, SDKHook_Touch, Hook_GoldTouch);
		SDKHook(entity, SDKHook_StartTouch, Hook_GoldTouch);
		SetEntityModel(entity, MDL_GOLD);
		Titan_AttachParticle(entity, "australium_bar_glow");
	}
}

public Action Hook_GoldTouch(int entity, int client)
{
	if (!Floor_CanPickup(entity, client))
	{
		return Plugin_Handled;
	}
	SDKUnhook(entity, SDKHook_Touch, Hook_GoldTouch);
	SDKUnhook(entity, SDKHook_StartTouch, Hook_GoldTouch);
	EmitSoundToAll("ui/item_medal_pickup.wav", client);
	if (g_bLaw)
	{
		Law_Progress(client, 0, LAW_PICKUP_GOLD);
	}
	int tier = g_iGoldTier[entity];
	PrintHintText(client, "You have picked up %d gold (%s).", g_iGoldAmounts[tier], g_sGoldTypes[tier]);
	return Plugin_Continue;
}

// ---- death drops (legacy Event_DropGems / Event_DropXP; coin drops were already disabled) ----

public void Event_FloorDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (Titan_CountPlayers() < MINPLAYERS_SPECIALSPAWN || Util_IsFarmMode()
		|| (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER))
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (!Titan_IsValidClient(victim) || !Titan_IsValidClient(attacker) || victim == attacker)
	{
		return;
	}
	bool bot = IsFakeClient(victim);
	float pos[3];
	GetClientAbsOrigin(victim, pos);
	if (GetRandomInt(1, bot ? 1000 : 100) == 1)
	{
		float vial[3];
		vial = pos;
		vial[2] += 15.0;
		Floor_SpawnXpVial(vial, SOURCE_DEATH);
	}
	if (g_bInSpawn[victim])
	{
		return;
	}
	if (GetRandomInt(1, bot ? 100 : 10) == 1)
	{
		Floor_SpawnGems(pos, GetRandomInt(5, 10), SOURCE_DEATH);
	}
	if (GetRandomInt(1, bot ? 70 : 7) == 1)
	{
		Floor_SpawnBadges(pos, GetRandomInt(3, 8), SOURCE_DEATH);
	}
}

/** Remove every tf_halloween_pickup at round end (legacy Event_RoundEnd: fell-out-of-level crash). */
public void Event_FloorRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_halloween_pickup")) != -1)
	{
		if (Titan_IsValidEnt(entity))
		{
			RemoveEntity(entity);
		}
	}
}
