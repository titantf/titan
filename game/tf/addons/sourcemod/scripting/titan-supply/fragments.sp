// Supply drop fragments (legacy titan/loot/fragment.sp, SpawnLoot +
// Timer_PickupLoot) and item drop boxes (titan/loot/item.sp: Spawn_ItemDrop,
// Timer_PickupDrop, Timer_DropItems). Rewards are rolled by the server
// (economy.loot kind fragment / item).

/** Seconds between two fragments for one player (#225), and the engine time from which each may take the next. */
static ConVar g_cvFragmentCooldown;
float g_flFragmentReady[MAXPLAYERS + 1];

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
static int Fragments_SpawnProp(const char[] model, const char[] prefix, const float origin[3], float size)
{
	if (!Titan_CanSpawnEntity())
	{
		return -1;
	}
	// Dropped onto a floor point players can walk to (#1295), popping straight
	// up: a sideways throw sent fragments over fences and player clips, out of reach.
	float pos[3], vel[3];
	Spots_LootLanding(origin, pos);
	pos[2] += 24.0;
	vel[2] = GetRandomFloat(150.0, 250.0);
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
	Util_WatchFall(entity);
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
	Outline_Create(entity, pos, Hook_LootOutline);
	return entity;
}

/** Legacy SpawnLoot: fragments thrown out of a destroyed supply drop. */
void Fragments_Spawn(const float origin[3], int count)
{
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
		int entity = Fragments_SpawnProp(model, "FloorLoot_SupplyDrop_Fragment", origin, 1.0);
		if (entity != -1)
		{
			Titan_KillEntityIn(entity, DESPAWNTIME_SUPPLYDROPLOOT);
		}
	}
}

/** Seconds until the player may pick up another fragment (#225); 0.0 when they may now. */
float Fragments_Wait(int client)
{
	float left = g_flFragmentReady[client] - GetEngineTime();
	return left > 0.0 ? left : 0.0;
}

/** The loot hint of a fragment: how to pick it up, or how long until this player can. */
void Fragments_PanelText(int client, char[] text, int maxlen)
{
	float wait = Fragments_Wait(client);
	if (wait > 0.0)
	{
		Format(text, maxlen, "You can pick up another SUPPLY DROP FRAGMENT in %ds\n \n", RoundToCeil(wait));
		return;
	}
	strcopy(text, maxlen, "Hold [RELOAD] to Pickup SUPPLY DROP FRAGMENT\n \n");
}

void Fragments_Collect(int client, int pickup)
{
	if (Floor_Doomed(pickup))
	{
		return; // somebody else took it in the same frame
	}
	g_flFragmentReady[client] = GetEngineTime() + g_cvFragmentCooldown.FloatValue;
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
	Util_LootSoundTo(client, sound);
}

// ---- item drops ----

/** Legacy Spawn_ItemDrop: a cardboard box with a golden light. */
void ItemDrop_Spawn(const float origin[3])
{
	if (!Util_IsSpot(origin))
	{
		return;
	}
	int entity = Fragments_SpawnProp(g_sItemDropModels[GetRandomInt(0, sizeof(g_sItemDropModels) - 1)], "FloorLoot_ItemDrop", origin, 0.0);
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
		float pos[3];
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", pos);
		DispatchSpawn(light);
		TeleportEntity(light, pos, NULL_VECTOR, NULL_VECTOR);
		Titan_SetParent(entity, light);
	}
}

void ItemDrop_Collect(int client, int pickup)
{
	if (Floor_Doomed(pickup))
	{
		return; // somebody else took it in the same frame
	}
	float pos[3];
	GetEntPropVector(pickup, Prop_Data, "m_vecAbsOrigin", pos);
	pos[2] += 25.0;
	Titan_CreateParticleAt("crate_drop", pos, 3.0);
	AcceptEntityInput(pickup, "KillHierarchy");
	Util_StopSound(client, "ui/item_gift_wrap_unwrap.wav");
	Loot_Emit(client, "item", SOURCE_DROP);
}

/**
 * Legacy Timer_DropItems (every 20 min of a map): with ≥ 6 players, up to
 * three item drop boxes appear at saved positions, each roll 1 in 30 for one
 * of them. The weekend and supply events raise the odds (rate.sp, #381).
 * The per-player roll moved to Timer_PlayTime below.
 */
public Action Timer_DropItems(Handle timer)
{
	if (Titan_CountPlayers() >= MINPLAYERS_SPECIALSPAWN && !Util_IsFarmMode())
	{
		int odds = Rate_ItemBoxOdds(Rate_ItemBoxes());
		for (int i = 0; i < 3; i++)
		{
			int spot = GetRandomInt(1, odds) - 1;
			if (spot < ITEMBOX_SPOTS)
			{
				ItemDrop_Spawn(g_flPosItemDrop[spot]);
			}
		}
	}
	return Plugin_Continue;
}

/**
 * The per-player item roll every 20 minutes of play (#850). It used to share
 * the map timer above, so a player only rolled when a map lasted 20 minutes;
 * play time now carries over map changes, keyed by userid (it stays the same
 * across a map change). Entries unseen for 10 minutes are dropped.
 */
#define PLAYTIME_ROLL_SECONDS 1200
#define PLAYTIME_TICK_SECONDS 10
#define PLAYTIME_FORGET_TICKS 60

static StringMap g_hPlayTime;
static int g_iPlayTimeTick;

void Fragments_Init()
{
	g_cvFragmentCooldown = CreateConVar("titan_supply_fragment_cooldown", "5.0",
		"Seconds a player waits after picking up a supply drop fragment before they can pick up another one; 0 turns the wait off", _, true, 0.0, true, 60.0);
	g_hPlayTime = new StringMap();
	CreateTimer(float(PLAYTIME_TICK_SECONDS), Timer_PlayTime, _, TIMER_REPEAT);
}

public Action Timer_PlayTime(Handle timer)
{
	g_iPlayTimeTick++;
	char key[16];
	int entry[2]; // seconds played since the last roll, last tick seen
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Titan_IsValidClient(client, false))
		{
			continue;
		}
		IntToString(GetClientUserId(client), key, sizeof(key));
		if (!g_hPlayTime.GetArray(key, entry, sizeof(entry)))
		{
			entry[0] = 0;
		}
		entry[0] += PLAYTIME_TICK_SECONDS;
		entry[1] = g_iPlayTimeTick;
		if (entry[0] >= PLAYTIME_ROLL_SECONDS)
		{
			entry[0] -= PLAYTIME_ROLL_SECONDS;
			Loot_Emit(client, "item", SOURCE_TIMER);
		}
		g_hPlayTime.SetArray(key, entry, sizeof(entry));
	}
	if (g_iPlayTimeTick % PLAYTIME_FORGET_TICKS == 0)
	{
		StringMapSnapshot snap = g_hPlayTime.Snapshot();
		for (int i = 0; i < snap.Length; i++)
		{
			snap.GetKey(i, key, sizeof(key));
			if (g_hPlayTime.GetArray(key, entry, sizeof(entry))
				&& g_iPlayTimeTick - entry[1] > PLAYTIME_FORGET_TICKS)
			{
				g_hPlayTime.Remove(key);
			}
		}
		delete snap;
	}
	return Plugin_Continue;
}
