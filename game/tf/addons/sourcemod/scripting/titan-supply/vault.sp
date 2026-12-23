// Vaults (legacy titan/loot/supply/vault.sp + the vault branch of
// OnEntityDestroyed): a sturdier destructible that only admins spawn (its map
// timer was already disabled in the legacy core). Gems from its landing are
// reported with source "vault".

void Vault_Precache()
{
	PrecacheModel(g_Vault.model);
	PrecacheModel(MDL_SUPPLY_CARRIER);
	PrecacheSound("misc/halloween/spell_spawn_boss.wav");
	PrecacheSound("misc/halloween/spell_spawn_boss_disappear.wav");
	PrecacheSound("misc/halloween_eyeball/book_spawn.wav");
}

void Vault_Create(const float origin[3])
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	PrintCenterTextAll("A vault has landed on the map.");
	Util_GameMessage("Objective: Locate the Vault", "ico_notify_flag_dropped", 5.0);
	EmitSoundToAll("misc/halloween/spell_spawn_boss.wav");
	float pos[3], ang[3];
	pos = origin;
	ang[1] = Supply_RandomYaw();
	Util_CreatePushAway(pos, 5.0);
	Titan_CreateParticleAt("merasmus_spawn", pos, 5.0);

	char name[64];
	int parent = Supply_CreateCarrier("prop_physics_multiplayer", "RareSpawn_Vault", origin, ang, name, sizeof(name));
	if (parent == -1)
	{
		return;
	}
	SDKHook(parent, SDKHook_VPhysicsUpdatePost, Hook_VaultLanded);

	int vault = Supply_CreateVisible(parent, g_Vault, g_Vault.model, "RareSpawn_Vault", ang, pos);
	if (vault == -1)
	{
		AcceptEntityInput(parent, "Kill");
		return;
	}
	g_iVaultParent[vault] = EntIndexToEntRef(parent);
	SetEntProp(vault, Prop_Data, "m_takedamage", 2);
	SetEntProp(vault, Prop_Data, "m_iHealth", HEALTH_VAULT * Util_HealthScale(), 1);
	SDKHook(vault, SDKHook_OnTakeDamage, Hook_VaultDamage);
	Titan_SetParent(parent, vault);
	Util_KeepUpright(parent, name, pos, ang);
	Util_WatchFall(parent, true);
	SetEntPropEnt(parent, Prop_Send, "m_hEffectEntity", vault);
	Outline_Create(vault, pos, Hook_LootOutline);

	Event annotation = CreateEvent("show_annotation");
	if (annotation != null)
	{
		annotation.SetString("text", "Destroy the vault to loot it!");
		annotation.SetString("play_sound", "misc/null.wav");
		annotation.SetFloat("worldPosX", origin[0]);
		annotation.SetFloat("worldPosY", origin[1]);
		annotation.SetFloat("worldPosZ", origin[2]);
		annotation.SetFloat("lifetime", 10.0);
		annotation.SetInt("id", 0);
		annotation.SetInt("follow_entindex", parent);
		annotation.Fire();
	}
}

public Action Hook_VaultDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &weapon, float damageForce[3], float damagePosition[3])
{
	if (damage >= 300.0)
	{
		damage = 100.0;
	}
	if (Titan_IsValidClient(attacker))
	{
		if (g_bLaw)
		{
			Law_Progress(attacker, 0, LAW_DAMAGE_VAULT, RoundFloat(damage));
		}
		Event hurt = CreateEvent("npc_hurt");
		if (hurt != null)
		{
			hurt.SetInt("entindex", victim);
			hurt.SetInt("health", HEALTH_VAULT * Util_HealthScale());
			hurt.SetInt("attacker_player", GetClientUserId(attacker));
			hurt.SetInt("damageamount", RoundFloat(damage));
			hurt.Fire();
		}
	}
	if (GetRandomInt(1, 10) == 1)
	{
		float pos[3], dir[3];
		GetEntPropVector(victim, Prop_Data, "m_vecAbsOrigin", pos);
		TE_SetupSparks(pos, dir, GetRandomInt(1, 10), GetRandomInt(1, 5));
		TE_SendToAll();
	}
	char sound[64];
	Format(sound, sizeof(sound), "physics/metal/metal_box_break%d.wav", GetRandomInt(1, 2));
	EmitSoundToAll(sound, victim, SNDCHAN_BODY, _, _, 0.6, 100);
	return Plugin_Changed;
}

public void Hook_VaultLanded(int parent)
{
	if (!Util_HasLanded(parent))
	{
		return;
	}
	float pos[3], dir[3];
	GetEntPropVector(parent, Prop_Data, "m_vecAbsOrigin", pos);
	TE_SetupSparks(pos, dir, 8, 3);
	TE_SendToAll();
	SDKUnhook(parent, SDKHook_VPhysicsUpdatePost, Hook_VaultLanded);
	EmitSoundToAll("player/fall_damage_dealt.wav", parent);
	float loot[3];
	Supply_LootPoint(parent, loot);
	Floor_SpawnGems(loot, GetRandomInt(10, 25), SOURCE_VAULT);
	Floor_SpawnGold(loot, GetRandomInt(1, 5));
	CreateTimer(7.0, Timer_VaultRumble, EntIndexToEntRef(parent), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	Util_UnstickPlayers("vault");
}

public Action Timer_VaultRumble(Handle timer, int ref)
{
	int parent = EntRefToEntIndex(ref);
	if (parent <= 0)
	{
		return Plugin_Stop;
	}
	EmitSoundToAll("misc/halloween_eyeball/book_spawn.wav", parent);
	return Plugin_Continue;
}

/** Destroyed by players: gold shower (legacy OnEntityDestroyed; its coin drop was a no-op). */
void Vault_OnDestroyed(int vault)
{
	int parent = EntRefToEntIndex(g_iVaultParent[vault]);
	g_iVaultParent[vault] = INVALID_ENT_REFERENCE;
	if (parent <= 0)
	{
		return;
	}
	float pos[3];
	GetEntPropVector(vault, Prop_Data, "m_vecAbsOrigin", pos);
	Supply_SpeedBoostAround(pos);
	PrintCenterTextAll("A vault has been destroyed!");
	Floor_SpawnGold(pos, GetRandomInt(30, 100));
	EmitSoundToAll("misc/halloween/spell_spawn_boss_disappear.wav", vault);
	Titan_CreateParticleAt("fireSmoke_collumn_mvmAcres", pos, 7.0);
	AcceptEntityInput(parent, "KillHierarchy");
}
