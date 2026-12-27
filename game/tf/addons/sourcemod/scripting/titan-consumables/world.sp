// titan-consumables: world effects (legacy consumable/thanossnap.sp,
// egg/{merasmus,monoculus,skeletonhorde}.sp, titan/boss/function.sp
// SpawnBoss and titan/event/event.sp SpawnSkeleton). The nuke is in nuke.sp,
// the Horsemann Egg in horsemann.sp.

#include "truce.sp"

#define SOUND_SNAP "items/powerup_pickup_supernova_activate.wav"
#define SOUND_LIGHTNING "ambient/explosions/explode_9.wav"
#define SNAP_DAMAGE 1000000.0
#define STRIKE_KILLICON "spellbook_lightning"
#define SNAP_LOG_NAME "thanos_snap"
#define MONOCULUS_BASEHEALTH 8000
#define MONOCULUS_HEALTH_PER_PLAYER 200
#define MERASMUS_BASEHEALTH 33750
#define MERASMUS_HEALTH_PER_PLAYER 2500
#define MAX_BOSS_DAMAGE 150.0
#define SKELETON_LIFETIME 60.0

static Handle s_hBossHud;
static char s_sStrikeLog[32]; // log name of the lightning kill that happens now (World_Strike), else empty
static bool s_bSnapUsed; // once per map on each server (#122), reset in World_Precache

void World_Init()
{
	HookEvent("player_death", World_OnPlayerDeathPre, EventHookMode_Pre);
	Truce_Init();
}

/** Runs on every map start (Globals_OnMapStart). */
void World_Precache()
{
	s_bSnapUsed = false;
	Nuke_Precache();
	PrecacheSound(SOUND_SNAP, true);
	PrecacheSound(SOUND_LIGHTNING, true);
	if (s_hBossHud == null)
	{
		s_hBossHud = CreateHudSynchronizer();
	}
}

int World_Shaker(const float pos[3], const char[] amplitude, const char[] frequency)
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

/* ------------------------------- Thanos snap ------------------------------ */

bool World_SnapUsed()
{
	return s_bSnapUsed;
}

bool World_ThanosSnap(int client)
{
	if (s_bSnapUsed)
	{
		// another snap went off while this consume was in flight: refunded
		Titan_PrintPlain(client, "\x07FF4040Thanos Snap was already used on this map. The item was not consumed.");
		return false;
	}
	s_bSnapUsed = true;
	EmitSoundToAll(SOUND_SNAP);
	EmitSoundToAll(SOUND_SNAP);
	PrintCenterTextAll("Thanos fingers has snapped!");
	CreateTimer(0.7, Timer_ThanosSnap, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	return true;
}

/**
 * Lightning strikes everyone, the user included (legacy `sm_smite @all`, a
 * command of a plugin that is not on every server). Enemies are kills of the user.
 */
public Action Timer_ThanosSnap(Handle timer, int userid)
{
	int user = GetClientOfUserId(userid); // 0 when the user left
	int team = user != 0 ? GetClientTeam(user) : 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Cons_IsValid(i) || !IsPlayerAlive(i))
		{
			continue;
		}
		World_Lightning(i);
		if (user != 0 && GetClientTeam(i) != team)
		{
			World_Strike(i, user, SNAP_DAMAGE, DMG_GENERIC | DMG_ALWAYSGIB, SNAP_LOG_NAME);
		}
		if (IsPlayerAlive(i))
		{
			ForcePlayerSuicide(i); // team mates, the user, and enemies that cannot be hurt
		}
	}
	return Plugin_Stop;
}

/** Lightning of `user` hurts `victim`: a kill shows the lightning icon and is logged as `logName` (Thanos Snap, Chain Lightning). */
void World_Strike(int victim, int user, float damage, int type, const char[] logName)
{
	strcopy(s_sStrikeLog, sizeof(s_sStrikeLog), logName);
	SDKHooks_TakeDamage(victim, user, user, damage, type | DMG_PREVENT_PHYSICS_FORCE);
	s_sStrikeLog[0] = '\0';
}

/** A bolt and thunder on `client` that everyone sees and hears (Thanos Snap, Struck by Lightning, Chain Lightning). */
void World_Lightning(int client)
{
	float ground[3], sky[3];
	GetClientAbsOrigin(client, ground);
	sky = ground;
	sky[0] += GetRandomFloat(-500.0, 500.0);
	sky[1] += GetRandomFloat(-500.0, 500.0);
	sky[2] += 800.0;
	TE_SetupBeamPoints(sky, ground, g_iBeamSprite, g_iHaloSprite, 0, 0, 0.3, 20.0, 10.0, 0, 1.0, { 255, 255, 255, 255 }, 3);
	TE_SendToAll();
	EmitAmbientSound(SOUND_LIGHTNING, ground, client, SNDLEVEL_RAIDSIREN);
}

/** Kill feed of World_Strike: the lightning icon, logged under its own name ("thanos_snap"). */
public Action World_OnPlayerDeathPre(Event event, const char[] name, bool dontBroadcast)
{
	if (s_sStrikeLog[0] == '\0')
	{
		return Plugin_Continue;
	}
	event.SetString("weapon", STRIKE_KILLICON);
	event.SetString("weapon_logclassname", s_sStrikeLog);
	return Plugin_Changed;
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

bool World_MonoculusEgg(int client, const char[] eventId)
{
	float pos[3];
	if (!Cons_AimPoint(client, pos) || !Cons_CanSpawnEntity(client))
	{
		Titan_PrintToChat(client, "This is not a valid spawn point.");
		return false;
	}
	World_PushAway(pos, 3.0);
	Cons_Particle(pos, "eyeboss_tp_vortex", 5.0);
	float target[3], angles[3], aside[3];
	aside = pos; // the boss still comes where the player aimed
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Cons_IsValid(i) || !IsPlayerAlive(i))
		{
			continue;
		}
		GetClientAbsOrigin(i, target);
		if (GetVectorDistance(pos, target) / 50.0 <= 5.0)
		{
			GetClientEyeAngles(i, angles);
			aside[1] += 30.0;
			TeleportEntity(i, aside, angles, NULL_VECTOR);
			PrintToChat(i, "\x07FF4040You were pushed away due to a MONOCULUS spawn. Please type /stuck if you are stuck in a wall or object.");
		}
	}
	DataPack pack;
	CreateDataTimer(2.1, Timer_MonoculusEgg, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteFloat(pos[0]);
	pack.WriteFloat(pos[1]);
	pack.WriteFloat(pos[2]);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteString(eventId);
	return true;
}

public Action Timer_MonoculusEgg(Handle timer, DataPack pack)
{
	pack.Reset();
	float pos[3];
	pos[0] = pack.ReadFloat();
	pos[1] = pack.ReadFloat();
	pos[2] = pack.ReadFloat();
	if (!World_SpawnBoss(pos, "eyeball_boss"))
	{
		int client = GetClientOfUserId(pack.ReadCell());
		char eventId[80];
		pack.ReadString(eventId, sizeof(eventId));
		if (Cons_IsHuman(client))
		{
			Results_Undelivered(client, eventId, "Item_MonoculusEgg");
		}
	}
	return Plugin_Stop;
}

bool World_SkeletonHordeEgg(int client)
{
	int count = GetRandomInt(2, 5), risen;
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
		risen++;
	}
	return risen > 0;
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

float World_HealthMultiplierBonus()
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
