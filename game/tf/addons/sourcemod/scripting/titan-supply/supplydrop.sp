// Supply drops (legacy titan/loot/supply/drop.sp and the supply-drop branch of
// OnEntityDestroyed in titan/event.sp): a destructible crate lands on the map;
// landing and destruction scatter floor loot (gems, gold, badges, fragments,
// runes) whose pickups are reported as economy.loot (source supplyDrop).

ArrayList g_hSupplyDrops;
/** 15 s tries of the current drop that found no spot away from the last drops. */
static int s_iDropTries;

void SupplyDrop_Init()
{
	g_hSupplyDrops = new ArrayList();
}

void SupplyDrop_Precache()
{
	for (int i = 0; i < HOLIDAY_COUNT; i++)
	{
		PrecacheModel(g_SupplyDrop[i].model);
	}
	PrecacheModel(MDL_SUPPLY_CARRIER);
	PrecacheModel(MDL_SUPPLY_EMPTY);
	PrecacheSound(SOUND_BEEP);
	PrecacheSound(SOUND_EXPLODE);
	PrecacheSound("player/fall_damage_dealt.wav");
	PrecacheSound("ui/itemcrate_smash_ultrarare_short.wav");
	PrecacheSound("physics/metal/metal_box_break1.wav");
	PrecacheSound("physics/metal/metal_box_break2.wav");
	char sound[PLATFORM_MAX_PATH];
	for (int i = 1; i <= 3; i++)
	{
		Format(sound, sizeof(sound), "ambient_mp3/lair/cap_3_rolling_thunder%d.mp3", i);
		PrecacheSound(sound);
	}
	for (int i = 1; i <= 9; i++)
	{
		Format(sound, sizeof(sound), "ambient_mp3/spacebase/spacebase_rumble_0%d.mp3", i);
		PrecacheSound(sound);
	}
}

/** The wait for the next drop, in seconds at the normal rate (#381): drawn from this range, and how much of it is over. */
static float s_flDropWaitMin;
static float s_flDropWaitMax;
static float s_flDropWait;
static float s_flDropWaited;
/** A time-limited map gets one try, more only during a supply event. */
static bool s_bDropOnce;
static bool s_bDropTried;

/** Legacy spawn schedule (OnMapStart in core.sp): near the end of a time-limited map, else every 30–40 min. */
void SupplyDrop_Schedule()
{
	g_hSupplyDrops.Clear();
	Spots_ForgetDrops();
	s_iDropTries = 0;
	ConVar timelimit = FindConVar("mp_timelimit");
	int minutes = timelimit != null ? timelimit.IntValue : 0;
	s_bDropOnce = minutes != 0 && minutes < 60;
	s_bDropTried = false;
	s_flDropWaitMin = s_bDropOnce ? float(minutes) * 60.0 - 600.0 : 1800.0;
	s_flDropWaitMax = s_bDropOnce ? float(minutes) * 60.0 - 300.0 : 2400.0;
	s_flDropWait = GetRandomFloat(s_flDropWaitMin, s_flDropWaitMax);
	s_flDropWaited = 0.0;
}

/**
 * Another `seconds` of the wait at `percent` of the normal rate. During a supply
 * event no drop comes while one is on the map or on its way.
 */
void SupplyDrop_Wait(float seconds, int percent)
{
	bool faster = percent > RATE_NORMAL;
	if (s_bDropOnce && s_bDropTried && !faster)
	{
		return;
	}
	s_flDropWaited = Rate_Advance(s_flDropWaited, seconds, percent);
	if (s_flDropWaited < s_flDropWait || (faster && (s_iDropTries > 0 || SupplyDrop_Current() != -1)))
	{
		return;
	}
	s_bDropTried = true;
	s_flDropWaited = 0.0;
	s_flDropWait = GetRandomFloat(s_flDropWaitMin, s_flDropWaitMax);
	if (s_flDropWait < SUPPLYDROP_WAIT_LEAST)
	{
		s_flDropWait = SUPPLYDROP_WAIT_LEAST;
	}
	Timer_SpawnSupplyDrop(null, false);
}

/** First live supply drop parent (for the M2+M3 camera), or -1. */
int SupplyDrop_Current()
{
	for (int i = g_hSupplyDrops.Length - 1; i >= 0; i--)
	{
		int parent = EntRefToEntIndex(g_hSupplyDrops.Get(i));
		if (parent > 0)
		{
			return parent;
		}
		g_hSupplyDrops.Erase(i);
	}
	return -1;
}

/** `retry`: an earlier call already rolled for this drop (15 s retries skip the roll and the player count). */
public Action Timer_SpawnSupplyDrop(Handle timer, any retry)
{
	if (Util_IsFarmMode())
	{
		return Plugin_Stop;
	}
	if (!retry && (Titan_CountPlayers() < MINPLAYERS_SPECIALSPAWN || Util_IsDodgeball() || GetRandomInt(1, 2) != 1))
	{
		return Plugin_Continue;
	}
	float spot[3];
	if (!Util_IsRoundActive() || !Spots_PickDrop(spot, s_iDropTries >= SUPPLYDROP_PATIENT_TRIES))
	{
		s_iDropTries++;
		CreateTimer(15.0, Timer_SpawnSupplyDrop, true, TIMER_FLAG_NO_MAPCHANGE);
		return Plugin_Continue;
	}
	s_iDropTries = 0;
	SupplyDrop_Launch(spot, "scheduled");
	return Plugin_Continue;
}

/** Announce and drop a supply drop at `spot`; logged with its season model for server log proof. False = no room for it. */
bool SupplyDrop_Launch(const float spot[3], const char[] why)
{
	if (Util_Holiday() == HOLIDAY_APRILFOOLS)
	{
		PrintCenterTextAll("A bomb has landed on the map. Destroy it!\nHold M2 + M3 to look at the bomb.");
		Util_GameMessage("Objective: Locate and Destroy the Bomb", "ico_demolish", 5.0);
	}
	else
	{
		PrintCenterTextAll("A supply drop has landed on the map.\nHold M2 + M3 to look at the supply drop.");
		Util_GameMessage("Objective: Locate the Supply Drop", "ico_notify_flag_dropped", 5.0);
	}
	char sound[PLATFORM_MAX_PATH];
	Format(sound, sizeof(sound), "ambient_mp3/lair/cap_3_rolling_thunder%d.mp3", GetRandomInt(1, 3));
	Util_LootSound(sound);
	float ang[3];
	ang[1] = Supply_RandomYaw();
	int holiday = Util_Holiday();
	float apart = Spots_DropApart(spot);
	if (!SupplyDrop_Create(spot, ang))
	{
		return false;
	}
	char season[16];
	Util_HolidayName(holiday, season, sizeof(season));
	if (apart >= SPOTS_FAR)
	{
		LogMessage("Supply drop (%s) at %.0f %.0f %.0f, season %s, model %s, first drop this map, walk=%d (#1309)", why, spot[0], spot[1], spot[2], season, g_SupplyDrop[holiday].model, g_iTitanSpotsWalk);
	}
	else
	{
		LogMessage("Supply drop (%s) at %.0f %.0f %.0f, season %s, model %s, %.0f units from the nearest of the last drops, walk=%d (#1309)", why, spot[0], spot[1], spot[2], season, g_SupplyDrop[holiday].model, apart, g_iTitanSpotsWalk);
	}
	Spots_RememberDrop(spot);
	return true;
}

bool SupplyDrop_Create(const float origin[3], const float ang[3])
{
	if (!Titan_CanSpawnEntity())
	{
		return false;
	}
	int holiday = Util_Holiday();
	int skin = holiday == HOLIDAY_NONE ? 1 : -1;
	float pos[3];
	pos = origin;
	pos[2] += SUPPLY_SPAWN_HEIGHT;
	Util_CreatePushAway(pos, 5.0);
	Titan_CreateParticleAt("merasmus_spawn", pos, 5.0);

	char name[64];
	int parent = Supply_CreateCarrier("prop_physics_multiplayer", "RareSpawn_SupplyDrop", origin, ang, name, sizeof(name));
	if (parent == -1)
	{
		return false;
	}
	SDKHook(parent, SDKHook_VPhysicsUpdatePost, Hook_SupplyDropLanded);

	int drop = Supply_CreateVisible(parent, g_SupplyDrop[holiday], g_SupplyDrop[holiday].model, "RareSpawn_SupplyDrop", ang, pos, skin);
	if (drop == -1)
	{
		AcceptEntityInput(parent, "Kill");
		return false;
	}
	g_iSupplyDropParent[drop] = EntIndexToEntRef(parent);
	SetEntProp(drop, Prop_Data, "m_takedamage", 2);
	SetEntProp(drop, Prop_Data, "m_iHealth", HEALTH_SUPPLY_DROP * Util_HealthScale(), 1);
	SDKHook(drop, SDKHook_OnTakeDamage, Hook_SupplyDropDamage);
	Titan_SetParent(parent, drop);

	int smoke = Titan_CreateParticleAt("smoke_marker", pos, 30.0);
	if (smoke != -1)
	{
		Titan_SetParent(parent, smoke);
	}
	Util_KeepUpright(parent, name, pos, ang);
	Util_WatchFall(parent, true);
	SetEntPropEnt(parent, Prop_Send, "m_hEffectEntity", drop);
	Outline_Create(drop, pos, Hook_LootOutline);
	g_hSupplyDrops.Push(EntIndexToEntRef(parent));

	Event annotation = CreateEvent("show_annotation");
	if (annotation != null)
	{
		annotation.SetString("text", holiday == HOLIDAY_APRILFOOLS ? "Shoot the bomb to destroy it!" : "Shoot the supply drop to destroy it!");
		annotation.SetString("play_sound", "misc/null.wav");
		annotation.SetFloat("worldPosX", origin[0]);
		annotation.SetFloat("worldPosY", origin[1]);
		annotation.SetFloat("worldPosZ", origin[2]);
		annotation.SetFloat("lifetime", 10.0);
		annotation.SetInt("id", 0);
		annotation.SetInt("follow_entindex", parent);
		annotation.Fire();
	}
	if (holiday == HOLIDAY_APRILFOOLS)
	{
		g_iSupplyDropTimeleft[drop] = DESPAWNTIME_SUPPLYDROP;
		CreateTimer(1.0, Timer_SupplyDropBomb, EntIndexToEntRef(drop), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	return true;
}

/** April Fools bomb: beeps for 5 minutes, then detonates (legacy Timer_SupplyDropDespawn). */
public Action Timer_SupplyDropBomb(Handle timer, int ref)
{
	int drop = EntRefToEntIndex(ref);
	if (drop <= 0)
	{
		return Plugin_Stop;
	}
	if (g_iSupplyDropTimeleft[drop] > 0)
	{
		g_iSupplyDropTimeleft[drop]--;
		EmitSoundToAll(SOUND_BEEP, drop);
		return Plugin_Continue;
	}
	float pos[3], flash[3], column[3];
	GetEntPropVector(drop, Prop_Data, "m_vecAbsOrigin", pos);
	flash = pos;
	column = pos;
	pos[2] += 6.0;
	flash[2] += 236.0;
	column[2] += 1652.0;
	// The whole drop goes: carrier, smoke, upright helper, shot box and outline too (#1042).
	int parent = EntRefToEntIndex(g_iSupplyDropParent[drop]);
	g_iSupplyDropParent[drop] = INVALID_ENT_REFERENCE;
	AcceptEntityInput(parent > 0 ? parent : drop, "KillHierarchy");
	PrintCenterTextAll("A bomb has detonated!");
	EmitSoundToAll(SOUND_EXPLODE);
	Util_ShowParticle(pos, "base_destroyed_smoke_doomsday", 30.0);
	Util_ShowParticle(flash, "flash_doomsday", 10.0);
	Util_ShowParticle(column, "dooms_nuke_collumn", 30.0);
	int shake = CreateEntityByName("env_shake");
	if (Titan_IsValidServerEnt(shake))
	{
		DispatchKeyValue(shake, "amplitude", "50");
		DispatchKeyValue(shake, "radius", "8000");
		DispatchKeyValue(shake, "duration", "4");
		DispatchKeyValue(shake, "frequency", "50");
		DispatchKeyValue(shake, "spawnflags", "4");
		TeleportEntity(shake, pos, NULL_VECTOR, NULL_VECTOR);
		DispatchSpawn(shake);
		AcceptEntityInput(shake, "StartShake");
		Titan_KillEntityIn(shake, 10.0);
	}
	int bomb = CreateEntityByName("tf_generic_bomb");
	if (Titan_IsValidEnt(bomb))
	{
		DispatchKeyValueVector(bomb, "origin", pos);
		DispatchKeyValueFloat(bomb, "damage", 999999.0);
		DispatchKeyValueFloat(bomb, "radius", 1200.0);
		DispatchKeyValue(bomb, "health", "1");
		DispatchSpawn(bomb);
		AcceptEntityInput(bomb, "Detonate");
	}
	return Plugin_Stop;
}

public Action Hook_SupplyDropDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &weapon, float damageForce[3], float damagePosition[3])
{
	if (damage >= 300.0)
	{
		damage = 100.0;
	}
	SetEntityRenderMode(victim, RENDER_TRANSCOLOR);
	SetEntityRenderColor(victim, 255, 255, 255, 255);
	if (Titan_IsValidClient(attacker))
	{
		if (g_bLaw)
		{
			Law_Progress(attacker, 0, LAW_DAMAGE_SUPPLYDROP, RoundFloat(damage));
		}
		Event hurt = CreateEvent("npc_hurt");
		if (hurt != null)
		{
			hurt.SetInt("entindex", victim);
			hurt.SetInt("health", HEALTH_SUPPLY_DROP * Util_HealthScale());
			hurt.SetInt("attacker_player", GetClientUserId(attacker));
			hurt.SetInt("damageamount", RoundFloat(damage));
			hurt.Fire();
		}
	}
	float pos[3], dir[3];
	GetEntPropVector(victim, Prop_Data, "m_vecAbsOrigin", pos);
	if (GetRandomInt(1, 10) == 1)
	{
		TE_SetupSparks(pos, dir, GetRandomInt(1, 10), GetRandomInt(1, 5));
		TE_SendToAll();
	}
	if (Util_Holiday() == HOLIDAY_HALLOWEEN && GetRandomInt(1, 1000) > 990)
	{
		Floor_SpawnCrumpkins(pos, GetRandomInt(3, 5));
	}
	char sound[64];
	Format(sound, sizeof(sound), "physics/metal/metal_box_break%d.wav", GetRandomInt(1, 2));
	EmitSoundToAll(sound, victim, SNDCHAN_BODY, _, _, 0.6, 100);
	return Plugin_Changed;
}

/** Landing: scatter loot and unstick players (legacy Hook_OnSupplyDropLanded). */
public void Hook_SupplyDropLanded(int parent)
{
	if (!Util_HasLanded(parent))
	{
		return;
	}
	float pos[3], dir[3];
	GetEntPropVector(parent, Prop_Data, "m_vecAbsOrigin", pos);
	TE_SetupSparks(pos, dir, 8, 3);
	TE_SendToAll();
	SDKUnhook(parent, SDKHook_VPhysicsUpdatePost, Hook_SupplyDropLanded);
	EmitSoundToAll("player/fall_damage_dealt.wav", parent);
	float loot[3];
	Supply_LootPoint(parent, loot);
	Floor_SpawnGems(loot, GetRandomInt(10, 25), SOURCE_SUPPLYDROP);
	Floor_SpawnGold(loot, GetRandomInt(5, 15));
	Floor_SpawnBadges(loot, GetRandomInt(1, 5), SOURCE_SUPPLYDROP);
	if (Util_Holiday() == HOLIDAY_HALLOWEEN)
	{
		Floor_SpawnCrumpkins(loot, GetRandomInt(5, 10));
	}
	CreateTimer(7.0, Timer_SupplyDropRumble, EntIndexToEntRef(parent), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	Util_UnstickPlayers("supply");
}

public Action Timer_SupplyDropRumble(Handle timer, int ref)
{
	int parent = EntRefToEntIndex(ref);
	if (parent <= 0)
	{
		return Plugin_Stop;
	}
	char sound[PLATFORM_MAX_PATH];
	Format(sound, sizeof(sound), "ambient_mp3/spacebase/spacebase_rumble_0%d.mp3", GetRandomInt(1, 9));
	EmitSoundToAll(sound, parent);
	return Plugin_Continue;
}

/**
 * The visible drop is gone (legacy OnEntityDestroyed). Destroyed by players in
 * a running round or between two MvM waves: loot explosion around it. Removed any other way (round
 * restart clean-up, admin): no loot, so nothing spills into the next round.
 * Either way the carrier and everything on it go too (#1042).
 */
void SupplyDrop_OnDestroyed(int drop)
{
	int parent = EntRefToEntIndex(g_iSupplyDropParent[drop]);
	g_iSupplyDropParent[drop] = INVALID_ENT_REFERENCE;
	g_iSupplyDropTimeleft[drop] = 0;
	if (parent <= 0)
	{
		return;
	}
	if (!Util_IsLootTime() || GetEntProp(drop, Prop_Data, "m_iHealth") > 0)
	{
		AcceptEntityInput(parent, "KillHierarchy");
		return;
	}
	float pos[3];
	GetEntPropVector(drop, Prop_Data, "m_vecAbsOrigin", pos);
	Supply_SpeedBoostAround(pos);
	LogMessage("[Supply] a drop was shot down%s", Util_IsRoundActive() ? "" : " between two waves");
	PrintCenterTextAll(Util_Holiday() == HOLIDAY_APRILFOOLS ? "A bomb has been destroyed!" : "A supply drop has been destroyed!");
	Floor_SpawnGems(pos, GetRandomInt(25, 50), SOURCE_SUPPLYDROP);
	Floor_SpawnGold(pos, GetRandomInt(10, 30));
	Floor_SpawnBadges(pos, GetRandomInt(5, 15), SOURCE_SUPPLYDROP);
	Fragments_Spawn(pos, GetRandomInt(1, 3));
	// Loot pool (#352): one XP vial, a second 1 time in 4, and an item drop box 1 time in 2.
	Floor_SpawnXpVial(pos, SOURCE_SUPPLYDROP);
	if (GetRandomInt(1, 4) == 1)
	{
		Floor_SpawnXpVial(pos, SOURCE_SUPPLYDROP);
	}
	if (GetRandomInt(1, 2) == 1)
	{
		ItemDrop_Spawn(pos);
	}
	Util_LootSound("ui/itemcrate_smash_ultrarare_short.wav", drop);
	Titan_CreateParticleAt("asplode_hoodoo", pos, 7.0);
	Runes_Scatter(pos);
	AcceptEntityInput(parent, "KillHierarchy");
}

/**
 * Round end, map end and unload: remove every supply drop quietly, with
 * anything left of one (a helper prop, an outline whose prop is gone).
 */
void SupplyDrop_RemoveAll()
{
	for (int i = g_hSupplyDrops.Length - 1; i >= 0; i--)
	{
		int parent = EntRefToEntIndex(g_hSupplyDrops.Get(i));
		if (parent > 0)
		{
			Supply_Remove(parent);
		}
	}
	g_hSupplyDrops.Clear();
	char name[64];
	for (int entity = MaxClients + 1; entity < TITAN_ENTITY_SLOTS && entity < GetMaxEntities(); entity++)
	{
		if (!IsValidEntity(entity) || !HasEntProp(entity, Prop_Data, "m_iName"))
		{
			continue;
		}
		GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
		if (StrContains(name, "RareSpawn_SupplyDrop") == 0)
		{
			g_iSupplyDropParent[entity] = INVALID_ENT_REFERENCE;
			AcceptEntityInput(entity, "KillHierarchy");
		}
	}
	Outline_RemoveOrphans();
}

/** Speed boost for players near a destroyed supply (legacy: distance / 20 ≤ 30). */
void Supply_SpeedBoostAround(const float pos[3])
{
	float other[3];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Titan_IsValidClient(i) && IsPlayerAlive(i))
		{
			GetClientAbsOrigin(i, other);
			if (GetVectorDistance(pos, other) / 20.0 <= 30.0)
			{
				TF2_AddCondition(i, TFCond_SpeedBuffAlly, 8.0);
			}
		}
	}
}
