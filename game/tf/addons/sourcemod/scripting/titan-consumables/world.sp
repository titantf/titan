// titan-consumables: world effects (legacy consumable/{nuke,thanossnap}.sp,
// egg/{merasmus,monoculus,skeletonhorde}.sp, titan/boss/function.sp
// SpawnBoss and titan/event/event.sp SpawnSkeleton).

#define SOUND_NUKE_LAUNCH "misc/doomsday_missile_launch.wav"
#define SOUND_NUKE_EXPLODE "misc/doomsday_missile_explosion.wav"
#define SOUND_SNAP "items/powerup_pickup_supernova_activate.wav"
#define MONOCULUS_BASEHEALTH 8000
#define MONOCULUS_HEALTH_PER_PLAYER 200
#define MERASMUS_BASEHEALTH 33750
#define MERASMUS_HEALTH_PER_PLAYER 2500
#define MAX_BOSS_DAMAGE 150.0
#define SKELETON_LIFETIME 60.0

static Handle s_hBossHud;

void World_Precache()
{
	PrecacheSound(SOUND_NUKE_LAUNCH, true);
	PrecacheSound(SOUND_NUKE_EXPLODE, true);
	PrecacheSound(SOUND_SNAP, true);
	if (s_hBossHud == null)
	{
		s_hBossHud = CreateHudSynchronizer();
	}
}

static int World_Shaker(const float pos[3], const char[] amplitude, const char[] frequency)
{
	int shaker = CreateEntityByName("env_shake");
	if (shaker == -1)
	{
		return -1;
	}
	DispatchKeyValue(shaker, "amplitude", amplitude);
	DispatchKeyValue(shaker, "radius", "8000");
	DispatchKeyValue(shaker, "duration", "4");
	DispatchKeyValue(shaker, "frequency", frequency);
	DispatchKeyValue(shaker, "spawnflags", "4");
	TeleportEntity(shaker, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(shaker);
	AcceptEntityInput(shaker, "StartShake");
	Cons_KillLater(shaker, 10.0);
	return shaker;
}

/* ---------------------------------- nuke ---------------------------------- */

/** Mark the aimed point, detonate 6.1 s later, radiation for 3.6 s (legacy nuke.sp). */
bool World_Nuke(int client)
{
	float pos[3];
	if (!Cons_AimPoint(client, pos))
	{
		Titan_PrintToChat(client, "This is not a valid spawn point.");
		return false;
	}
	PrintCenterTextAll("%N has launched a nuke", client);
	World_Shaker(pos, "16", "20");
	EmitSoundToAll(SOUND_NUKE_LAUNCH);
	Cons_Particle(pos, "ping_circle", 5.0);
	Cons_Particle(pos, "smoke_marker", 5.0);
	DataPack pack;
	CreateDataTimer(6.1, Timer_NukeHits, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteFloat(pos[0]);
	pack.WriteFloat(pos[1]);
	pack.WriteFloat(pos[2]);
	return true;
}

public Action Timer_NukeHits(Handle timer, DataPack pack)
{
	pack.Reset();
	float pos[3], flash[3], column[3];
	pos[0] = pack.ReadFloat();
	pos[1] = pack.ReadFloat();
	pos[2] = pack.ReadFloat();
	flash = pos;
	column = pos;
	pos[2] += 6.0;
	flash[2] += 236.0;
	column[2] += 1652.0;

	EmitSoundToAll(SOUND_NUKE_EXPLODE);
	Cons_Particle(pos, "base_destroyed_smoke_doomsday", 30.0);
	Cons_Particle(flash, "flash_doomsday", 10.0);
	Cons_Particle(column, "dooms_nuke_collumn", 30.0);
	World_Shaker(pos, "50", "50");

	int bomb = CreateEntityByName("tf_generic_bomb");
	if (bomb != -1)
	{
		DispatchKeyValueVector(bomb, "origin", pos);
		DispatchKeyValueFloat(bomb, "damage", 999999.0);
		DispatchKeyValueFloat(bomb, "radius", 1200.0);
		DispatchKeyValue(bomb, "health", "1");
		DispatchSpawn(bomb);
		AcceptEntityInput(bomb, "Detonate");
	}

	DataPack radiation;
	CreateDataTimer(0.2, Timer_NukeRadiation, radiation, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	radiation.WriteFloat(pos[0]);
	radiation.WriteFloat(pos[1]);
	radiation.WriteFloat(pos[2]);
	radiation.WriteCell(18);
	return Plugin_Stop;
}

public Action Timer_NukeRadiation(Handle timer, DataPack pack)
{
	pack.Reset();
	float pos[3], target[3];
	pos[0] = pack.ReadFloat();
	pos[1] = pack.ReadFloat();
	pos[2] = pack.ReadFloat();
	DataPackPos repeatsAt = pack.Position;
	int repeats = pack.ReadCell();
	if (repeats <= 0)
	{
		return Plugin_Stop;
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || !IsPlayerAlive(i))
		{
			continue;
		}
		GetClientAbsOrigin(i, target);
		if (GetVectorDistance(pos, target) <= 1200.0)
		{
			SDKHooks_TakeDamage(i, i, i, 10.0, DMG_PREVENT_PHYSICS_FORCE | DMG_RADIATION);
		}
	}
	pack.Position = repeatsAt;
	pack.WriteCell(repeats - 1);
	return Plugin_Continue;
}

/* ------------------------------- Thanos snap ------------------------------ */

bool World_ThanosSnap()
{
	EmitSoundToAll(SOUND_SNAP);
	EmitSoundToAll(SOUND_SNAP);
	PrintCenterTextAll("Thanos fingers has snapped!");
	CreateTimer(0.7, Timer_ThanosSnap, _, TIMER_FLAG_NO_MAPCHANGE);
	return true;
}

public Action Timer_ThanosSnap(Handle timer)
{
	ServerCommand("sm_smite @all");
	return Plugin_Stop;
}

/* ---------------------------------- eggs ---------------------------------- */

bool World_MerasmusEgg(int client)
{
	float pos[3];
	if (!Cons_AimPoint(client, pos))
	{
		Titan_PrintToChat(client, "This is not a valid spawn point.");
		return false;
	}
	return World_SpawnBoss(pos, "merasmus");
}

bool World_MonoculusEgg(int client)
{
	float pos[3];
	if (!Cons_AimPoint(client, pos) || !Cons_CanSpawnEntity(client))
	{
		Titan_PrintToChat(client, "This is not a valid spawn point.");
		return false;
	}
	World_PushAway(pos, 3.0);
	Cons_Particle(pos, "eyeboss_tp_vortex", 5.0);
	float target[3], angles[3];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Cons_IsValid(i) || !IsPlayerAlive(i))
		{
			continue;
		}
		GetEntPropVector(i, Prop_Send, "m_vecOrigin", target);
		if (GetVectorDistance(pos, target) / 50.0 <= 5.0)
		{
			GetClientEyeAngles(i, angles);
			pos[1] += 30.0;
			TeleportEntity(i, pos, angles, NULL_VECTOR);
			PrintToChat(i, "\x07FF4040You were pushed away due to a MONOCULUS spawn. Please type /stuck if you are stuck in a wall or object.");
		}
	}
	DataPack pack;
	CreateDataTimer(2.1, Timer_MonoculusEgg, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteFloat(pos[0]);
	pack.WriteFloat(pos[1]);
	pack.WriteFloat(pos[2]);
	return true;
}

public Action Timer_MonoculusEgg(Handle timer, DataPack pack)
{
	pack.Reset();
	float pos[3];
	pos[0] = pack.ReadFloat();
	pos[1] = pack.ReadFloat();
	pos[2] = pack.ReadFloat();
	World_SpawnBoss(pos, "eyeball_boss");
	return Plugin_Stop;
}

bool World_SkeletonHordeEgg(int client)
{
	int count = GetRandomInt(2, 5);
	float origin[3], angles[3];
	GetClientAbsOrigin(client, origin);
	int team = GetClientTeam(client);
	for (int i = 0; i < count; i++)
	{
		if (!Cons_CanSpawnEntity(client))
		{
			break;
		}
		int skeleton = CreateEntityByName("tf_zombie");
		if (skeleton == -1)
		{
			continue;
		}
		angles[1] = GetRandomFloat(1.0, 360.0);
		TeleportEntity(skeleton, origin, angles, NULL_VECTOR);
		DispatchSpawn(skeleton);
		SetEntProp(skeleton, Prop_Send, "m_iTeamNum", team);
		SetEntProp(skeleton, Prop_Send, "m_nSkin", team - 2);
		Cons_KillLater(skeleton, SKELETON_LIFETIME);
	}
	return true;
}

static void World_PushAway(const float pos[3], float time)
{
	int push = CreateEntityByName("point_push");
	if (push == -1)
	{
		return;
	}
	DispatchKeyValue(push, "enabled", "1");
	DispatchKeyValue(push, "magnitude", "1000.0");
	DispatchKeyValue(push, "radius", "270.0");
	DispatchKeyValue(push, "inner_radius", "200.0");
	DispatchKeyValue(push, "spawnflags", "8");
	DispatchSpawn(push);
	ActivateEntity(push);
	AcceptEntityInput(push, "TurnOn");
	AcceptEntityInput(push, "Enable");
	TeleportEntity(push, pos, NULL_VECTOR, NULL_VECTOR);
	Cons_KillLater(push, time);
}

/** Legacy SpawnBoss: health scales with the player count (and the x10 mods), damage capped. */
static bool World_SpawnBoss(const float pos[3], const char[] type)
{
	if (!Cons_CanSpawnEntity())
	{
		return false;
	}
	int boss = CreateEntityByName(type);
	if (boss == -1)
	{
		return false;
	}
	TeleportEntity(boss, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(boss);
	bool eye = StrEqual(type, "eyeball_boss");
	int players = Titan_CountPlayers();
	int health = eye ? MONOCULUS_BASEHEALTH + players * MONOCULUS_HEALTH_PER_PLAYER
		: MERASMUS_BASEHEALTH + players * MERASMUS_HEALTH_PER_PLAYER;
	health += RoundFloat(float(health) * World_HealthMultiplierBonus());
	SetEntProp(boss, Prop_Data, "m_iHealth", health);
	SetEntProp(boss, Prop_Data, "m_iMaxHealth", health);
	SetEntProp(boss, Prop_Data, "m_iTeamNum", eye ? 5 : 0);
	SDKHook(boss, SDKHook_OnTakeDamage, World_OnBossDamage);

	bool machineAttacks = World_IsMachineAttacks();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Cons_IsHuman(i))
		{
			continue;
		}
		if (eye)
		{
			PrintToChat(i, "\x07FFFFFFBeware! \x078650ACMONOCULUS!\x07FFFFFF is lurking about...");
		}
		else
		{
			PrintToChat(i, "\x07ADFF2FMERASMUS!\x07FFFFFF has appeared!");
		}
		if (!machineAttacks)
		{
			if (eye)
			{
				SetHudTextParams(-1.0, 0.73, 5.0, 134, 80, 172, 255);
				ShowSyncHudText(i, s_hBossHud, "Beware! MONOCULUS is lurking about...");
			}
			else
			{
				SetHudTextParams(-1.0, 0.73, 5.0, 173, 255, 47, 255);
				ShowSyncHudText(i, s_hBossHud, "MERASMUS has appeared!");
			}
		}
	}
	return true;
}

static float World_HealthMultiplierBonus()
{
	static const char cvars[][] = { "tf2x10_enabled", "tf2x100_enabled", "tf2x1000_enabled" };
	static const float bonus[] = { 1.2, 1.4, 1.6 };
	for (int i = 0; i < sizeof(cvars); i++)
	{
		ConVar cv = FindConVar(cvars[i]);
		if (cv != null && cv.IntValue == 1)
		{
			return bonus[i];
		}
	}
	return 0.0;
}

static bool World_IsMachineAttacks()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return StrContains(map, "mvm_ma_") != -1;
}

public Action World_OnBossDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype,
                                 int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	bool changed = false;
	if (damage > MAX_BOSS_DAMAGE)
	{
		damage = MAX_BOSS_DAMAGE;
		changed = true;
	}
	int points = RoundFloat(damage);
	Cons_LawProgress(attacker, LAW_BOSS_DAMAGE, points);
	if (inflictor != attacker)
	{
		Cons_LawProgress(inflictor, LAW_BOSS_DAMAGE, points);
	}
	return changed ? Plugin_Changed : Plugin_Continue;
}
