// Supply chests (legacy titan/loot/supply/chest.sp): one to three chests land
// every 25–30 minutes; searching one ([RELOAD], 5 s) yields a Supply Chest
// Fragment + XP (economy.loot kind fragment, source supplyChest) and a rune.

void SupplyChest_Precache()
{
	for (int i = 0; i < HOLIDAY_COUNT; i++)
	{
		PrecacheModel(g_sSupplyChestModel[i]);
	}
	PrecacheModel("models/props_manor/coffin_02.mdl");
	PrecacheSound("ui/item_open_crate.wav");
}

void SupplyChest_Schedule()
{
	CreateTimer(GetRandomFloat(1500.0, 1800.0), Timer_SpawnSupplyChest, false, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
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
	if (!Util_IsRoundActive())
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
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	float pos[3];
	pos = origin;
	Util_CreatePushAway(pos, 3.0);
	Titan_CreateParticleAt("merasmus_spawn", pos, 5.0);
	float other[3], ang[3];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Titan_IsValidClient(i) || !IsPlayerAlive(i))
		{
			continue;
		}
		GetEntPropVector(i, Prop_Send, "m_vecOrigin", other);
		if (GetVectorDistance(pos, other) / 50.0 <= 5.0)
		{
			GetClientEyeAngles(i, ang);
			pos[1] += 30.0;
			TeleportEntity(i, pos, ang, NULL_VECTOR);
			if (!IsFakeClient(i))
			{
				PrintToChat(i, "\x07FF4040You were pushed away due to a supply spawn. Please type /stuck if you are stuck in a wall or object.");
			}
		}
	}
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
	ang[1] = GetRandomFloat(0.0, 360.0);
	Titan_CreateParticleAt("merasmus_tp", pos, 5.0);

	int holiday = Util_Holiday();
	char model[PLATFORM_MAX_PATH];
	strcopy(model, sizeof(model), g_sSupplyChestModel[holiday]);
	if (holiday == HOLIDAY_HALLOWEEN && GetRandomInt(0, 1) == 1)
	{
		strcopy(model, sizeof(model), "models/props_manor/coffin_02.mdl");
	}
	int parent = CreateEntityByName("prop_physics_multiplayer");
	if (!Titan_IsValidEnt(parent))
	{
		return Plugin_Stop;
	}
	char name[64];
	Format(name, sizeof(name), "RareSpawn_SupplyChest%d", parent);
	DispatchKeyValue(parent, "targetname", name);
	DispatchKeyValueVector(parent, "origin", pos);
	DispatchKeyValueVector(parent, "angles", ang);
	DispatchKeyValue(parent, "model", model);
	DispatchKeyValue(parent, "modelscale", g_sSupplyChestScale[holiday]);
	if (holiday == HOLIDAY_NONE)
	{
		SetEntProp(parent, Prop_Send, "m_nSkin", 1);
	}
	DispatchKeyValue(parent, "massScale", "10000.0");
	DispatchSpawn(parent);
	SetEntityRenderMode(parent, RENDER_TRANSCOLOR);
	SetEntityRenderColor(parent, 0, 0, 0, 0);
	SDKHook(parent, SDKHook_VPhysicsUpdatePost, Hook_SupplyChestLanded);

	int chest = CreateEntityByName("prop_dynamic_override");
	if (!Titan_IsValidEnt(chest))
	{
		AcceptEntityInput(parent, "Kill");
		return Plugin_Stop;
	}
	DispatchKeyValue(chest, "targetname", "RareSpawn_SupplyChest");
	DispatchKeyValueVector(chest, "origin", pos);
	DispatchKeyValueVector(chest, "angles", ang);
	DispatchKeyValue(chest, "solid", "2");
	DispatchKeyValue(chest, "model", model);
	DispatchKeyValue(chest, "modelscale", g_sSupplyChestScale[holiday]);
	if (holiday == HOLIDAY_NONE)
	{
		SetEntProp(chest, Prop_Send, "m_nSkin", 1);
	}
	DispatchSpawn(chest);
	g_iSupplyChestParent[chest] = EntIndexToEntRef(parent);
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
	SetEntPropEnt(parent, Prop_Send, "m_hEffectEntity", chest);
	Titan_SetParent(parent, chest);
	Util_CreateOutline(chest, model, g_sSupplyChestScale[holiday], pos, ang, Hook_OutlineTransmit, 1);
	CreateTimer(DESPAWNTIME_SUPPLYCHEST, Timer_SupplyChestDespawn, EntIndexToEntRef(chest), TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public void Hook_SupplyChestLanded(int parent)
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
	SDKUnhook(parent, SDKHook_VPhysicsUpdatePost, Hook_SupplyChestLanded);
	EmitSoundToAll("player/fall_damage_dealt.wav", parent);
	float loot[3];
	loot = pos;
	loot[2] += 30.0;
	Floor_SpawnGems(loot, GetRandomInt(5, 10), SOURCE_SUPPLYCHEST);
	Floor_SpawnGold(pos, GetRandomInt(1, 5));
	Floor_SpawnBadges(pos, GetRandomInt(1, 5), SOURCE_SUPPLYCHEST);
	if (Util_Holiday() == HOLIDAY_HALLOWEEN)
	{
		Floor_SpawnCrumpkins(loot, GetRandomInt(3, 5));
	}
}

void SupplyChest_Collect(int client, int pickup)
{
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
	EmitSoundToClient(client, GetRandomInt(1, 2) == 1 ? "ui/item_gift_wrap_unwrap.wav" : "ui/item_gift_wrap_use.wav");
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
