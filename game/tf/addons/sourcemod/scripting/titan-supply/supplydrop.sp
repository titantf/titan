// Supply drops (legacy titan/loot/supply/drop.sp and the supply-drop branch of
// OnEntityDestroyed in titan/event.sp): a destructible crate lands on the map;
// landing and destruction scatter floor loot (gems, gold, badges, fragments,
// runes) whose pickups are reported as economy.loot (source supplyDrop).

ArrayList g_hSupplyDrops;

void SupplyDrop_Init()
{
	g_hSupplyDrops = new ArrayList();
}

void SupplyDrop_Precache()
{
	for (int i = 0; i < HOLIDAY_COUNT; i++)
	{
		PrecacheModel(g_sSupplyDropModel[i]);
	}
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

/** Legacy spawn schedule (OnMapStart in core.sp): near the end of a time-limited map, else every 30–40 min. */
void SupplyDrop_Schedule()
{
	g_hSupplyDrops.Clear();
	ConVar timelimit = FindConVar("mp_timelimit");
	int minutes = timelimit != null ? timelimit.IntValue : 0;
	if (minutes != 0 && minutes < 60)
	{
		float limit = float(minutes) * 60.0;
		CreateTimer(GetRandomFloat(limit - 600.0, limit - 300.0), Timer_SpawnSupplyDrop, false, TIMER_FLAG_NO_MAPCHANGE);
	}
	else
	{
		CreateTimer(GetRandomFloat(1800.0, 2400.0), Timer_SpawnSupplyDrop, false, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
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

public Action Timer_SpawnSupplyDrop(Handle timer, any ignorePlayers)
{
	if (Util_IsFarmMode())
	{
		return Plugin_Stop;
	}
	bool force = view_as<bool>(ignorePlayers);
	if (!force && (Titan_CountPlayers() < MINPLAYERS_SPECIALSPAWN || Util_IsDodgeball() || GetRandomInt(1, 2) != 1))
	{
		return Plugin_Continue;
	}
	if (!Util_IsRoundActive())
	{
		CreateTimer(15.0, Timer_SpawnSupplyDrop, ignorePlayers, TIMER_FLAG_NO_MAPCHANGE);
		return Plugin_Continue;
	}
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
	EmitSoundToAll(sound);
	float ang[3];
	ang[1] = GetRandomFloat(0.0, 360.0);
	SupplyDrop_Create(g_flPosSupplyDrop, ang);
	return Plugin_Continue;
}

void SupplyDrop_Create(const float origin[3], const float ang[3])
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int holiday = Util_Holiday();
	float pos[3];
	pos = origin;
	pos[2] += g_flSupplyDropOffset[holiday];
	Util_CreatePushAway(pos, 5.0);
	Titan_CreateParticleAt("merasmus_spawn", pos, 5.0);

	int parent = CreateEntityByName("prop_physics_multiplayer");
	if (!Titan_IsValidEnt(parent))
	{
		return;
	}
	char name[64];
	Format(name, sizeof(name), "RareSpawn_SupplyDrop%d", parent);
	DispatchKeyValue(parent, "targetname", name);
	DispatchKeyValueVector(parent, "origin", pos);
	DispatchKeyValueVector(parent, "angles", ang);
	DispatchKeyValue(parent, "model", g_sSupplyDropModel[holiday]);
	DispatchKeyValue(parent, "modelscale", g_sSupplyDropScale[holiday]);
	if (holiday == HOLIDAY_NONE)
	{
		SetEntProp(parent, Prop_Send, "m_nSkin", 1);
	}
	DispatchKeyValue(parent, "massScale", "10000.0");
	DispatchSpawn(parent);
	SetEntityRenderMode(parent, RENDER_TRANSCOLOR);
	SetEntityRenderColor(parent, 0, 0, 0, 0);
	SDKHook(parent, SDKHook_VPhysicsUpdatePost, Hook_SupplyDropLanded);

	pos[2] += g_flSupplyDropInnerOffset[holiday];
	int drop = CreateEntityByName("prop_dynamic_override");
	if (!Titan_IsValidEnt(drop))
	{
		AcceptEntityInput(parent, "Kill");
		return;
	}
	DispatchKeyValue(drop, "targetname", "RareSpawn_SupplyDrop");
	DispatchKeyValueVector(drop, "origin", pos);
	DispatchKeyValueVector(drop, "angles", ang);
	DispatchKeyValue(drop, "solid", "2");
	DispatchKeyValue(drop, "model", g_sSupplyDropModel[holiday]);
	DispatchKeyValue(drop, "modelscale", g_sSupplyDropScale[holiday]);
	if (holiday == HOLIDAY_NONE)
	{
		SetEntProp(drop, Prop_Send, "m_nSkin", 1);
	}
	DispatchSpawn(drop);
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
	int upright = CreateEntityByName("phys_keepupright");
	if (Titan_IsValidEnt(upright))
	{
		DispatchKeyValueVector(upright, "origin", pos);
		DispatchKeyValueVector(upright, "angles", ang);
		DispatchKeyValue(upright, "attach1", name);
		DispatchKeyValue(upright, "angularlimit", "45");
		DispatchSpawn(upright);
		Titan_SetParent(parent, upright);
		ActivateEntity(upright);
	}
	SetEntPropEnt(parent, Prop_Send, "m_hEffectEntity", drop);
	Util_CreateOutline(drop, g_sSupplyDropModel[holiday], g_sSupplyDropScale[holiday], pos, ang, Hook_SupplyDropOutline, holiday == HOLIDAY_NONE ? 1 : -1);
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
}

public Action Hook_SupplyDropOutline(int outline, int client)
{
	if (!Titan_IsValidClient(client) || !IsPlayerAlive(client))
	{
		return Plugin_Handled;
	}
	return Util_GetAimTarget(client, LOOTING_DISTANCE_SUPPLY_DROP) == EntRefToEntIndex(g_iOutline[outline]) ? Plugin_Continue : Plugin_Handled;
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
	g_iSupplyDropParent[drop] = INVALID_ENT_REFERENCE;
	AcceptEntityInput(drop, "KillHierarchy");
	PrintCenterTextAll("A bomb has detonated!");
	EmitSoundToAll(SOUND_EXPLODE);
	Util_ShowParticle(pos, "base_destroyed_smoke_doomsday", 30.0);
	Util_ShowParticle(flash, "flash_doomsday", 10.0);
	Util_ShowParticle(column, "dooms_nuke_collumn", 30.0);
	int shake = CreateEntityByName("env_shake");
	if (Titan_IsValidEnt(shake))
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
	int outline = GetEntPropEnt(victim, Prop_Data, "m_hEffectEntity");
	if (Titan_IsValidEnt(outline))
	{
		SetEntityRenderMode(outline, RENDER_TRANSCOLOR);
		SetEntityRenderColor(outline, 255, 255, 255, 255);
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
	float mins[3], maxs[3], end[3], pos[3];
	GetEntPropVector(parent, Prop_Send, "m_vecMins", mins);
	GetEntPropVector(parent, Prop_Send, "m_vecMaxs", maxs);
	maxs[2] += 5.0;
	GetEntPropVector(parent, Prop_Send, "m_vecOrigin", pos);
	TR_TraceHullFilter(end, pos, mins, maxs, MASK_SOLID, Trace_WorldOnly, parent);
	if (!TR_DidHit())
	{
		return;
	}
	float dir[3];
	TE_SetupSparks(pos, dir, 8, 3);
	TE_SendToAll();
	SDKUnhook(parent, SDKHook_VPhysicsUpdatePost, Hook_SupplyDropLanded);
	EmitSoundToAll("player/fall_damage_dealt.wav", parent);
	float loot[3];
	loot = g_flPosSupplyDrop;
	loot[2] += 30.0;
	Floor_SpawnGems(loot, GetRandomInt(10, 25), SOURCE_SUPPLYDROP);
	Floor_SpawnGold(loot, GetRandomInt(5, 15));
	Floor_SpawnBadges(pos, GetRandomInt(1, 5), SOURCE_SUPPLYDROP);
	if (Util_Holiday() == HOLIDAY_HALLOWEEN)
	{
		Floor_SpawnCrumpkins(pos, GetRandomInt(5, 10));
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

/** Destroyed by players (legacy OnEntityDestroyed): loot explosion around it. */
void SupplyDrop_OnDestroyed(int drop)
{
	int parent = EntRefToEntIndex(g_iSupplyDropParent[drop]);
	g_iSupplyDropParent[drop] = INVALID_ENT_REFERENCE;
	g_iSupplyDropTimeleft[drop] = 0;
	if (parent <= 0)
	{
		return;
	}
	float pos[3];
	GetEntPropVector(drop, Prop_Data, "m_vecAbsOrigin", pos);
	Supply_SpeedBoostAround(pos);
	PrintCenterTextAll(Util_Holiday() == HOLIDAY_APRILFOOLS ? "A bomb has been destroyed!" : "A supply drop has been destroyed!");
	Floor_SpawnGems(pos, GetRandomInt(25, 50), SOURCE_SUPPLYDROP);
	Floor_SpawnGold(pos, GetRandomInt(10, 30));
	Floor_SpawnBadges(pos, GetRandomInt(5, 15), SOURCE_SUPPLYDROP);
	Fragments_Spawn(pos, GetRandomInt(1, 3));
	EmitSoundToAll("ui/itemcrate_smash_ultrarare_short.wav", drop);
	Titan_CreateParticleAt("asplode_hoodoo", pos, 7.0);
	Runes_Scatter(pos);
	AcceptEntityInput(parent, "KillHierarchy");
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
