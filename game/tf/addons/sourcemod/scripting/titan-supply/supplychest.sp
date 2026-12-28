// Supply chests (legacy titan/loot/supply/chest.sp): one to three chests land
// every 25–30 minutes, more often during a supply event (rate.sp); searching one ([RELOAD], 5 s) yields a Supply Chest
// Fragment + XP (economy.loot kind fragment, source supplyChest) and a rune.

void SupplyChest_Precache()
{
	for (int i = 0; i < HOLIDAY_COUNT; i++)
	{
		PrecacheModel(g_SupplyChest[i].model);
	}
	PrecacheModel(MDL_SUPPLY_COFFIN_ALT);
	PrecacheModel(MDL_SUPPLY_CARRIER);
	PrecacheSound("ui/item_open_crate.wav");
}

/** Seconds at the normal rate until the next chests, and how many of them are over (#381). */
static float s_flChestWait;
static float s_flChestWaited;

void SupplyChest_Schedule()
{
	s_flChestWait = GetRandomFloat(1500.0, 1800.0);
	s_flChestWaited = 0.0;
}

/** Another `seconds` of the wait at `percent` of the normal rate. Chests despawn long before the next ones, also at the fastest rate. */
void SupplyChest_Wait(float seconds, int percent)
{
	s_flChestWaited = Rate_Advance(s_flChestWaited, seconds, percent);
	if (s_flChestWaited >= s_flChestWait)
	{
		SupplyChest_Schedule();
		Timer_SpawnSupplyChest(null, false);
	}
}

public Action Timer_SpawnSupplyChest(Handle timer, any ignorePlayers)
{
	if (Util_IsFarmMode())
	{
		return Plugin_Stop;
	}
	if (!view_as<bool>(ignorePlayers) && Titan_CountPlayers() < MINPLAYERS_SPECIALSPAWN)
	{
		return Plugin_Continue;
	}
	if (!Util_IsRoundActive() || !Util_IsSpot(g_flPosSupplyChest[0]))
	{
		CreateTimer(15.0, Timer_SpawnSupplyChest, ignorePlayers, TIMER_FLAG_NO_MAPCHANGE);
		return Plugin_Continue;
	}
	PrintCenterTextAll("Supply chests have arrived. Locate them!");
	SupplyChest_Create(g_flPosSupplyChest[0]);
	if (GetRandomInt(1, 2) == 2)
	{
		SupplyChest_Create(g_flPosSupplyChest[1]);
	}
	if (GetRandomInt(1, 3) == 3)
	{
		SupplyChest_Create(g_flPosSupplyChest[2]);
	}
	return Plugin_Continue;
}

/** Push players away, then drop the chest 2.1 s later (legacy Create_SupplyChest). */
void SupplyChest_Create(const float origin[3])
{
	if (!Titan_CanSpawnEntity() || !Util_IsSpot(origin))
	{
		return;
	}
	Util_CreatePushAway(origin, 3.0);
	Titan_CreateParticleAt("merasmus_spawn", origin, 5.0);
	DataPack pack = new DataPack();
	pack.WriteFloat(origin[0]);
	pack.WriteFloat(origin[1]);
	pack.WriteFloat(origin[2]);
	CreateTimer(2.1, Timer_SupplyChestDrop, pack, TIMER_FLAG_NO_MAPCHANGE | TIMER_DATA_HNDL_CLOSE);
}

public Action Timer_SupplyChestDrop(Handle timer, DataPack pack)
{
	if (!Titan_CanSpawnEntity())
	{
		return Plugin_Stop;
	}
	float pos[3], ang[3];
	pack.Reset();
	pos[0] = pack.ReadFloat();
	pos[1] = pack.ReadFloat();
	pos[2] = pack.ReadFloat();
	ang[1] = Supply_RandomYaw();
	Titan_CreateParticleAt("merasmus_tp", pos, 5.0);

	int holiday = Util_Holiday();
	int skin = holiday == HOLIDAY_NONE ? 1 : -1;
	char model[PLATFORM_MAX_PATH];
	strcopy(model, sizeof(model), g_SupplyChest[holiday].model);
	if (holiday == HOLIDAY_HALLOWEEN && GetRandomInt(0, 1) == 1)
	{
		strcopy(model, sizeof(model), MDL_SUPPLY_COFFIN_ALT); // same size as coffin_01, so the row's box fits
	}
	char name[64];
	int parent = Supply_CreateCarrier("prop_physics_multiplayer", "RareSpawn_SupplyChest", pos, ang, name, sizeof(name));
	if (parent == -1)
	{
		return Plugin_Stop;
	}
	SDKHook(parent, SDKHook_VPhysicsUpdatePost, Hook_SupplyChestLanded);

	int chest = Supply_CreateVisible(parent, g_SupplyChest[holiday], model, "RareSpawn_SupplyChest", ang, pos, skin);
	if (chest == -1)
	{
		AcceptEntityInput(parent, "Kill");
		return Plugin_Stop;
	}
	g_iSupplyChestParent[chest] = EntIndexToEntRef(parent);
	Util_KeepUpright(parent, name, pos, ang);
	Util_WatchFall(parent, true);
	SetEntPropEnt(parent, Prop_Send, "m_hEffectEntity", chest);
	Titan_SetParent(parent, chest);
	Outline_Create(chest, pos, Hook_LootOutline);
	CreateTimer(DESPAWNTIME_SUPPLYCHEST, Timer_SupplyChestDespawn, EntIndexToEntRef(chest), TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public void Hook_SupplyChestLanded(int parent)
{
	if (!Util_HasLanded(parent))
	{
		return;
	}
	float pos[3], dir[3];
	GetEntPropVector(parent, Prop_Data, "m_vecAbsOrigin", pos);
	TE_SetupSparks(pos, dir, 8, 3);
	TE_SendToAll();
	SDKUnhook(parent, SDKHook_VPhysicsUpdatePost, Hook_SupplyChestLanded);
	EmitSoundToAll("player/fall_damage_dealt.wav", parent);
	Util_UnstickPlayers("supply");
	float loot[3];
	Supply_LootPoint(parent, loot);
	SupplyChest_Spill(loot);
}

/** The loot a landed chest spills. */
void SupplyChest_Spill(const float loot[3])
{
	Floor_SpawnGems(loot, GetRandomInt(5, 10), SOURCE_SUPPLYCHEST);
	Floor_SpawnGold(loot, GetRandomInt(1, 5));
	Floor_SpawnBadges(loot, GetRandomInt(1, 5), SOURCE_SUPPLYCHEST);
	if (Util_Holiday() == HOLIDAY_HALLOWEEN)
	{
		Floor_SpawnCrumpkins(loot, GetRandomInt(3, 5));
	}
}

/**
 * TitanSupply_SpillChestLoot(pos): the Piñata of titan-consumables (#935), a
 * fixed total (#1770). The server pays what is not picked up to its user.
 */
public any Native_SpillChestLoot(Handle plugin, int numParams)
{
	if (!Titan_CanSpawnEntity() || !Util_IsRoundActive())
	{
		return false;
	}
	float pos[3];
	GetNativeArray(1, pos, sizeof(pos));
	Floor_SpawnGems(pos, PINATA_GEMS, SOURCE_PINATA);
	Floor_SpawnGold(pos, PINATA_GOLD);
	Floor_SpawnBadges(pos, PINATA_BADGES, SOURCE_PINATA);
	return true;
}

/** TitanSupply_DropXpBadges(pos, count): the Medal Shower of titan-consumables (#935). */
public any Native_DropXpBadges(Handle plugin, int numParams)
{
	int count = GetNativeCell(2);
	if (count < 1 || !Titan_CanSpawnEntity() || !Util_IsRoundActive())
	{
		return false;
	}
	float pos[3];
	GetNativeArray(1, pos, sizeof(pos));
	Floor_SpawnBadges(pos, count, SOURCE_DROP);
	return true;
}

/** TitanSupply_DropDuck(pos): the Duck Rain of titan-consumables (#935). */
public any Native_DropDuck(Handle plugin, int numParams)
{
	if (!Titan_CanSpawnEntity() || !Util_IsRoundActive())
	{
		return false;
	}
	float pos[3];
	GetNativeArray(1, pos, sizeof(pos));
	return Floor_SpawnDuck(pos, SOURCE_DROP);
}

/** TitanSupply_SpawnCrumpkins(pos, count): the Crumpkin Patch of titan-consumables (#891). */
public any Native_SpawnCrumpkins(Handle plugin, int numParams)
{
	if (!Titan_CanSpawnEntity() || !Util_IsRoundActive())
	{
		return 0;
	}
	float pos[3];
	GetNativeArray(1, pos, sizeof(pos));
	return Floor_SpawnCrumpkins(pos, GetNativeCell(2));
}

void SupplyChest_Collect(int client, int pickup)
{
	if (g_iSupplyChestParent[pickup] == INVALID_ENT_REFERENCE || Floor_Doomed(pickup))
	{
		return; // somebody else took it in the same frame
	}
	float pos[3];
	GetEntPropVector(pickup, Prop_Data, "m_vecAbsOrigin", pos);
	pos[2] += 25.0;
	if (Titan_CanSpawnEntity())
	{
		Titan_CreateParticleAt("bday_confetti", pos, 3.0);
		Runes_Make(pos, 30.0);
	}
	int parent = EntRefToEntIndex(g_iSupplyChestParent[pickup]);
	g_iSupplyChestParent[pickup] = INVALID_ENT_REFERENCE;
	AcceptEntityInput(parent > 0 ? parent : pickup, "KillHierarchy");
	Util_StopSound(client, "ui/item_open_crate.wav");
	Util_AnnounceAll(client, "looted", SUPPLY_RARITY_MYTHIC, "Supply Chest");
	Loot_Emit(client, "fragment", SOURCE_SUPPLYCHEST);
	if (g_bLaw)
	{
		Law_Progress(client, 0, LAW_SUPPLY_CHEST);
	}
	Util_LootSoundTo(client, GetRandomInt(1, 2) == 1 ? "ui/item_gift_wrap_unwrap.wav" : "ui/item_gift_wrap_use.wav");
}

public Action Timer_SupplyChestDespawn(Handle timer, int ref)
{
	int chest = EntRefToEntIndex(ref);
	if (chest <= 0)
	{
		return Plugin_Stop;
	}
	int parent = EntRefToEntIndex(g_iSupplyChestParent[chest]);
	g_iSupplyChestParent[chest] = INVALID_ENT_REFERENCE;
	if (parent > 0)
	{
		AcceptEntityInput(parent, "KillHierarchy");
	}
	return Plugin_Stop;
}
