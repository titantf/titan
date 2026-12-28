// Floor loot (legacy titan/loot/{gem,badge,drop,crumpkin,gold}.sp): touch
// pickups spawned by deaths and supply events. Gems, badges and XP vials are
// reported as economy.loot (the server rolls gem drop vs lucky coin, badge XP
// and vial tier); crumpkins (crit candy) and gold are in-game only. Their
// sounds follow the `lootSounds` setting (Util_LootSound).

#define FLOOR_PICKUP_GRACE 1.3
// The bonus duck of End of the Line, or the duck of the shooting range without it.
#define MDL_DUCK "models/workshop/player/items/pyro/eotl_ducky/eotl_bonus_duck.mdl"
#define MDL_DUCK_FALLBACK "models/items/target_duck.mdl"

float g_flSpawnedAt[TITAN_ENTITY_SLOTS];
int g_iFloorLoot[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... }; // reference of a pickup made here (magnet.sp)
static char s_sDuckModel[PLATFORM_MAX_PATH];

void Floor_Precache()
{
	for (int i = 0; i < sizeof(g_sGemModels); i++)
	{
		PrecacheModel(g_sGemModels[i]);
	}
	for (int i = 1; i < HOLIDAY_COUNT; i++)
	{
		PrecacheModel(g_GemHoliday[i].model);
	}
	PrecacheModel(MDL_BADGEDROP);
	strcopy(s_sDuckModel, sizeof(s_sDuckModel), MDL_DUCK);
	if (!FileExists(s_sDuckModel, true))
	{
		strcopy(s_sDuckModel, sizeof(s_sDuckModel), MDL_DUCK_FALLBACK);
	}
	PrecacheModel(s_sDuckModel);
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
	if (!Titan_CanSpawnEntity() || !Util_IsLootTime())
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
	g_iFloorLoot[entity] = EntIndexToEntRef(entity);
	return entity;
}

/**
 * EFL_KILLME: UTIL_Remove() has queued the entity for the end-of-frame delete.
 * A tf_halloween_pickup that spawns inside solid or over a pit ("Item
 * tf_halloween_pickup fell out of level") is removed inside DispatchSpawn.
 */
#define FLOOR_EFL_KILLME (1 << 0)

/** True once the engine has queued the entity for deletion; touch it no more. */
bool Floor_Doomed(int entity)
{
	return (GetEntProp(entity, Prop_Data, "m_iEFlags") & FLOOR_EFL_KILLME) != 0;
}

/**
 * The legacy flag set (no think, no physics simulation). It overwrote
 * m_iEFlags and so cleared EFL_KILLME on a pickup that had just fallen out of
 * the level; the round-end sweep then removed it again, the engine deleted it
 * twice and the server crashed in CGlobalEntityList::CleanupDeleteList when a
 * player died in a pit as the round ended (HK x1000, vsh_teul_rc3, #1147).
 */
static void Floor_SetFlyFlags(int entity)
{
	int killme = GetEntProp(entity, Prop_Data, "m_iEFlags") & FLOOR_EFL_KILLME;
	SetEntProp(entity, Prop_Data, "m_iEFlags", killme | (1 << 23) | (1 << 22) | (2 << 18));
}

/** Spawns and throws the pickup; false when it fell out of the level and is already gone. */
static bool Floor_Launch(int entity, const float pos[3], bool spin)
{
	TeleportEntity(entity, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(entity);
	if (Floor_Doomed(entity))
	{
		return false;
	}
	ActivateEntity(entity);
	Supply_PickupReach(entity);
	SetEntityMoveType(entity, MOVETYPE_FLYGRAVITY);
	Floor_SetFlyFlags(entity);
	float vel[3], ang[3];
	Spots_LootThrow(pos, vel); // lands where players can walk (#1295)
	if (spin)
	{
		ang[1] = GetRandomFloat(0.0, 360.0);
	}
	TeleportEntity(entity, NULL_VECTOR, ang, vel);
	SetEntProp(entity, Prop_Data, "m_MoveCollide", 1);
	return true;
}

static void Floor_KillOnPickup(int entity, float lifetime)
{
	SetVariantString("OnRedPickup !self:Kill::0.0:1");
	AcceptEntityInput(entity, "AddOutput");
	SetVariantString("OnBluePickup !self:Kill::0.0:1");
	AcceptEntityInput(entity, "AddOutput");
	Titan_KillEntityIn(entity, lifetime);
}

/**
 * Valid human toucher, alive and visible, after the spawn grace time. A player
 * the server plays for leaves loot on the floor for the others (#1417).
 */
bool Floor_CanPickup(int entity, int client, bool humansOnly = true)
{
	if (!Titan_IsValidClient(client, !humansOnly) || !IsPlayerAlive(client) || Titan_IsInvisible(client)
		|| (humansOnly && TitanAutoplay_Is(client)))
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
			strcopy(model, sizeof(model), g_GemHoliday[holiday].model);
		}
		int entity = Floor_CreatePickup(model, g_GemHoliday[holiday].scale, "bday_confetti_colors", "vo/null.mp3");
		if (entity == -1)
		{
			return;
		}
		g_iLootSource[entity] = source;
		if (!Floor_Launch(entity, pos, true))
		{
			continue;
		}
		Supply_GemBox(entity, g_GemHoliday[holiday]);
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
	Util_LootSound("ui/item_medal_pickup.wav", client);
	Loot_Emit(client, "gems", g_iLootSource[entity]);
	if (g_bLaw)
	{
		Law_Progress(client, 0, LAW_PICKUP_GEM);
	}
	return Plugin_Continue;
}

// ---- XP badges (legacy SpawnBadges / Hook_BadgeTouch) ----
// The stock Casual rank badge (MDL_BADGEDROP), drawn as a round tiered medal
// like the shop art (#1067, #1130): no bullets, plates or banner (the wings),
// only the stars. Skin = TF2's (level - 1) / 25 over 8 prestiges of 6 steps:
// the prestige sets the metal (0 bronze, 30 silver, 42 gold), the step the
// logo colour. Bodygroup bases in the model: bullets 1, plates 5, banner 20,
// stars 40, logo 240 (body 0 = TF2 logo, all extras blank).

#define BADGE_BODY_STARS 40

static const int g_iBadgeTierSkin[5] = { 0, 31, 44, 46, 47 }; // bronze, silver, gold, gold violet, gold red
static const int g_iBadgeTierWeight[5] = { 40, 27, 18, 10, 5 }; // per cent; stars = tier + 1

/** A random medal tier (0 = bronze), higher tiers rarer; cosmetic only. */
static int Floor_BadgeTier()
{
	int roll = GetRandomInt(1, 100);
	for (int tier = 0; tier < sizeof(g_iBadgeTierWeight); tier++)
	{
		roll -= g_iBadgeTierWeight[tier];
		if (roll <= 0)
		{
			return tier;
		}
	}
	return 0;
}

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
		if (!Floor_Launch(entity, pos, true))
		{
			continue;
		}
		int tier = Floor_BadgeTier();
		SetEntProp(entity, Prop_Send, "m_nSkin", g_iBadgeTierSkin[tier]);
		SetEntProp(entity, Prop_Send, "m_nBody", (tier + 1) * BADGE_BODY_STARS);
		SDKHook(entity, SDKHook_Touch, Hook_BadgeTouch);
		Floor_KillOnPickup(entity, 30.0);
	}
}

public Action Hook_BadgeTouch(int entity, int client)
{
	// The hourly badge limit does not count the pieces of a Piñata (#1770).
	if (!Floor_CanPickup(entity, client)
		|| (g_iLootSource[entity] != SOURCE_PINATA && Loot_MedalsPaused(client)))
	{
		return Plugin_Handled;
	}
	SDKUnhook(entity, SDKHook_Touch, Hook_BadgeTouch);
	Util_LootSound("ui/item_medal_pickup.wav", client);
	Loot_Emit(client, "xpBadge", g_iLootSource[entity]);
	return Plugin_Continue;
}

// ---- ducks of the Duck Rain (#935): an XP badge with another model ----

/** One duck that falls straight down from `pos`. False when there is none. */
bool Floor_SpawnDuck(const float pos[3], int source)
{
	int entity = Floor_CreatePickup(s_sDuckModel, "1.0", "bday_confetti_colors", "vo/null.mp3");
	if (entity == -1)
	{
		return false;
	}
	g_iLootSource[entity] = source;
	if (!Floor_Launch(entity, pos, true))
	{
		return false;
	}
	float fall[3];
	fall[2] = -100.0; // no throw: the caller picked the ground below
	TeleportEntity(entity, NULL_VECTOR, NULL_VECTOR, fall);
	SDKHook(entity, SDKHook_Touch, Hook_BadgeTouch); // same XP and same hourly limit
	Floor_KillOnPickup(entity, 30.0);
	return true;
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
	if (Floor_Doomed(entity))
	{
		return;
	}
	ActivateEntity(entity);
	SetEntityModel(entity, MDL_XPDROP);
	Supply_PickupReach(entity);
	SetEntityMoveType(entity, MOVETYPE_STEP);
	SetEntProp(entity, Prop_Data, "m_nSkin", GetRandomInt(0, 6));
	TeleportEntity(entity, pos, NULL_VECTOR, vel);
	SDKHook(entity, SDKHook_Touch, Hook_XpVialTouch);
	Floor_KillOnPickup(entity, 60.0);
}

public Action Hook_XpVialTouch(int entity, int client)
{
	if (!Titan_IsValidClient(client, false) || !IsPlayerAlive(client) || Titan_IsInvisible(client)
		|| GetEngineTime() - g_flSpawnedAt[entity] < 2.0 || TitanAutoplay_Is(client))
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

/** Returns how many were thrown. */
int Floor_SpawnCrumpkins(const float origin[3], int count)
{
	int thrown = 0;
	float pos[3];
	pos = origin;
	for (int i = 0; i < count; i++)
	{
		int entity = Floor_CreatePickup(MDL_CRUMPKIN, "1.1", "", "items/pumpkin_pickup.wav");
		if (entity == -1)
		{
			break;
		}
		if (!Floor_Launch(entity, pos, false))
		{
			continue;
		}
		SDKHook(entity, SDKHook_Touch, Hook_CrumpkinTouch);
		Floor_KillOnPickup(entity, 30.0);
		Util_LootSound("items/pumpkin_drop.wav", entity);
		thrown++;
	}
	return thrown;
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
// No pickup text: a gold bar pays nothing, so "picked up 30 gold" read as a lost reward (#931).
// Tiers use the item rarity names, and the ingot is tinted in that rarity colour (#131).

static const int g_iGoldColors[4][3] = { { 126, 126, 126 }, { 0, 170, 76 }, { 0, 142, 193 }, { 172, 0, 230 } };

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
		if (!Titan_CanSpawnEntity() || !Util_IsLootTime())
		{
			return;
		}
		int entity = CreateEntityByName("tf_halloween_pickup");
		if (!Titan_IsValidEnt(entity))
		{
			return;
		}
		g_flSpawnedAt[entity] = GetEngineTime();
		g_iFloorLoot[entity] = EntIndexToEntRef(entity);
		DispatchKeyValueVector(entity, "origin", pos);
		DispatchKeyValue(entity, "pickup_sound", "vo/null.mp3");
		DispatchSpawn(entity);
		if (Floor_Doomed(entity))
		{
			continue;
		}
		SetEntityMoveType(entity, MOVETYPE_FLYGRAVITY);
		Floor_SetFlyFlags(entity);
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
		SetEntityRenderColor(entity, g_iGoldColors[tier][0], g_iGoldColors[tier][1], g_iGoldColors[tier][2], 255);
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
	Util_LootSound("ui/item_medal_pickup.wav", client);
	if (g_bLaw)
	{
		Law_Progress(client, 0, LAW_PICKUP_GOLD);
	}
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
		if (Titan_IsValidEnt(entity) && !Floor_Doomed(entity))
		{
			RemoveEntity(entity);
		}
	}
}
