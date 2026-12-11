// Supply drop fragments (legacy titan/loot/fragment.sp, SpawnLoot +
// Timer_PickupLoot) and item drop boxes (titan/loot/item.sp: Spawn_ItemDrop,
// Timer_PickupDrop, Timer_DropItems). Rewards are rolled by the server
// (economy.loot kind fragment / item).

void Fragments_Precache()
{
	for (int i = 0; i < sizeof(g_sLootModels); i++)
	{
		PrecacheModel(g_sLootModels[i]);
	}
	for (int i = 0; i < sizeof(g_sLootHalloweenModels); i++)
	{
		PrecacheModel(g_sLootHalloweenModels[i]);
	}
	PrecacheModel(MDL_LOOT_APRILFOOLS);
	for (int i = 0; i < sizeof(g_sItemDropModels); i++)
	{
		PrecacheModel(g_sItemDropModels[i]);
	}
	PrecacheSound("ui/item_gift_wrap_unwrap.wav");
	PrecacheSound("ui/item_gift_wrap_use.wav");
}

/** A physics prop that can be looted with [RELOAD], with a glow outline. */
static int Fragments_SpawnProp(const char[] model, const char[] prefix, float pos[3], float size)
{
	if (!Titan_CanSpawnEntity())
	{
		return -1;
	}
	float vel[3], ang[3];
	ang[0] = 90.0;
	vel[0] = GetRandomFloat(-200.0, 200.0);
	vel[1] = GetRandomFloat(-200.0, 200.0);
	vel[2] = GetRandomFloat(300.0, 500.0);
	pos[0] += GetRandomFloat(-100.0, 100.0);
	pos[1] += GetRandomFloat(-100.0, 100.0);
	pos[2] += GetRandomFloat(10.0, 50.0);
	int entity = CreateEntityByName("prop_physics_override");
	if (!Titan_IsValidEnt(entity))
	{
		return -1;
	}
	char name[64];
	Format(name, sizeof(name), "%s%d", prefix, entity);
	DispatchKeyValue(entity, "targetname", name);
	DispatchKeyValueVector(entity, "origin", pos);
	DispatchKeyValueVector(entity, "basevelocity", vel);
	DispatchKeyValueVector(entity, "velocity", vel);
	DispatchKeyValue(entity, "spawnflags", "4");
	DispatchKeyValue(entity, "massScale", "100.0");
	DispatchKeyValue(entity, "model", model);
	DispatchSpawn(entity);
	SetEntityGravity(entity, 0.5);
	SetEntPropFloat(entity, Prop_Data, "m_flFriction", 0.8);
	SetEntPropFloat(entity, Prop_Send, "m_flElasticity", 0.45);
	SetEntProp(entity, Prop_Data, "m_CollisionGroup", 1);
	SetEntProp(entity, Prop_Data, "m_usSolidFlags", 0x18);
	SetEntProp(entity, Prop_Data, "m_nSolidType", 6);
	if (size > 0.0)
	{
		SetEntPropFloat(entity, Prop_Send, "m_flModelScale", size);
	}
	char scale[16];
	if (size > 0.0)
	{
		FloatToString(size, scale, sizeof(scale));
	}
	Util_CreateOutline(entity, model, scale, pos, ang, Hook_OutlineTransmit);
	return entity;
}

/** Legacy SpawnLoot: fragments thrown out of a destroyed supply drop. */
void Fragments_Spawn(const float origin[3], int count)
{
	float pos[3];
	pos = origin;
	pos[2] += 30.0;
	int holiday = Util_Holiday();
	for (int i = 0; i < count; i++)
	{
		char model[PLATFORM_MAX_PATH];
		if (holiday == HOLIDAY_APRILFOOLS)
		{
			strcopy(model, sizeof(model), MDL_LOOT_APRILFOOLS);
		}
		else if (holiday == HOLIDAY_HALLOWEEN)
		{
			strcopy(model, sizeof(model), g_sLootHalloweenModels[GetRandomInt(0, sizeof(g_sLootHalloweenModels) - 1)]);
		}
		else
		{
			strcopy(model, sizeof(model), g_sLootModels[GetRandomInt(0, sizeof(g_sLootModels) - 1)]);
		}
		int entity = Fragments_SpawnProp(model, "FloorLoot_SupplyDrop_Fragment", pos, 1.0);
		if (entity != -1)
		{
			Titan_KillEntityIn(entity, DESPAWNTIME_SUPPLYDROPLOOT);
		}
	}
}

void Fragments_Collect(int client, int pickup)
{
	float pos[3];
	GetEntPropVector(pickup, Prop_Data, "m_vecAbsOrigin", pos);
	pos[2] += 25.0;
	Titan_CreateParticleAt("bday_confetti", pos, 3.0);
	AcceptEntityInput(pickup, "KillHierarchy");
	Loot_Emit(client, "fragment", SOURCE_SUPPLYDROP);
	if (g_bLaw)
	{
		Law_Progress(client, 0, LAW_SUPPLY_DROP_FRAGMENT);
	}
	char sound[64];
	strcopy(sound, sizeof(sound), GetRandomInt(1, 2) == 1 ? "ui/item_gift_wrap_unwrap.wav" : "ui/item_gift_wrap_use.wav");
	EmitSoundToClient(client, sound);
}

// ---- item drops ----

/** Legacy Spawn_ItemDrop: a cardboard box with a golden light. */
void ItemDrop_Spawn(const float origin[3])
{
	float pos[3];
	pos = origin;
	pos[2] += 30.0;
	int entity = Fragments_SpawnProp(g_sItemDropModels[GetRandomInt(0, sizeof(g_sItemDropModels) - 1)], "FloorLoot_ItemDrop", pos, 0.0);
	if (entity == -1)
	{
		return;
	}
	int light = CreateEntityByName("light_dynamic");
	if (Titan_IsValidEnt(light))
	{
		DispatchKeyValue(light, "_light", "255 215 0");
		SetEntProp(light, Prop_Send, "m_Exponent", 5);
		SetEntPropFloat(light, Prop_Send, "m_Radius", 150.0);
		DispatchSpawn(light);
		TeleportEntity(light, pos, NULL_VECTOR, NULL_VECTOR);
		Titan_SetParent(entity, light);
	}
}

void ItemDrop_Collect(int client, int pickup)
{
	float pos[3];
	GetEntPropVector(pickup, Prop_Data, "m_vecAbsOrigin", pos);
	pos[2] += 25.0;
	Titan_CreateParticleAt("crate_drop", pos, 3.0);
	AcceptEntityInput(pickup, "KillHierarchy");
	Util_StopSound(client, "ui/item_gift_wrap_unwrap.wav");
	Loot_Emit(client, "item", SOURCE_DROP);
}

/**
 * Legacy Timer_DropItems (every 20 min): with ≥ 6 players, up to three item
 * drop boxes appear at saved positions (1/30, 1/20 on weekends), and every
 * player gets an item-drop roll; the SERVER rolls the player's 1/30.
 */
public Action Timer_DropItems(Handle timer)
{
	char weekday[16];
	FormatTime(weekday, sizeof(weekday), "%A");
	bool weekend = StrEqual(weekday, "Saturday") || StrEqual(weekday, "Sunday");
	if (Titan_CountPlayers() >= MINPLAYERS_SPECIALSPAWN && !Util_IsFarmMode())
	{
		for (int i = 0; i < 3; i++)
		{
			int roll = GetRandomInt(1, weekend ? 20 : 30);
			if (roll == 1)
			{
				ItemDrop_Spawn(g_flPosItemDrop[0]);
			}
			else if (roll == 5)
			{
				ItemDrop_Spawn(g_flPosItemDrop[1]);
			}
			else if (roll == 10)
			{
				ItemDrop_Spawn(g_flPosItemDrop[2]);
			}
		}
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Titan_IsValidClient(client, false))
		{
			Loot_Emit(client, "item", SOURCE_TIMER);
		}
	}
	return Plugin_Continue;
}
