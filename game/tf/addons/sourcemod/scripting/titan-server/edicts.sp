// titan-server: edict watchdog (#730, #39).
//
// The engine hands a freed edict out again only about a second after it was
// freed. On x1000 a burst of rockets, pipes, syringes, ragdolls and drops can
// free several hundred edicts a second, so the 2048 slots run out
// ("ED_Alloc: no free edicts", the server crashes) while far fewer are in use.
// A 32-player bot test crashed this way with about 1,560 in use and 488 freed
// in the last second.
//
// It counts the edicts freed in the last EDICTS_LOCK_TICKS ticks of 0.1 s
// ("locked"), at once on every free and again every tick, and:
// - publishes the locked count as titan_edicts_locked. Titan_EntityRoom()
//   (common/entity.inc) counts it as used, so cosmetic and loot spawns stop
//   while the real table is still safe;
// - refuses new short-lived entities (projectiles, drops, ragdolls, effects:
//   CreateEntityByName returns nothing, which their creators check for) while fewer than EDICTS_BLOCK_MARGIN edicts are really free.
//   Other classes are never refused: the game uses some of them without a
//   check and crashes (a map light's beam during a round restart, a sprite
//   trail on a Demoman's charge). Edict Limiter's own block
//   (ed_lowedict_block_threshold) never triggers on our servers: a test with
//   the threshold at 1,900 and 1,250 free still spawned everything.
//   Particles and props are not refused either, because plugins make them
//   unchecked: EngiPads kept a refused particle as entity 0, the world, and
//   killed it with the pad, which crashed the server. Spell projectiles
//   (tf_projectile_spell*, tf_projectile_lightningorb) are not refused either:
//   the spellbook takes the charge before it makes the projectile, so a refused
//   cast was a lost spell with nothing to see (no skeletons, no Monoculus, #978).
//   A cast makes only a handful, against the EDICTS_BLOCK_MARGIN of room;
// - lets the engine reuse the recently freed edicts at once while fewer than
//   EDICTS_REUSE_FREE are really free (checked in ED_Alloc itself), the way the game does after a round's map
//   cleanup. The second's wait only protects how a client blends one object into
//   the next; without this a full round start on a Slender map stopped the server
//   with 1,155 in use and 893 waiting (#1289);
// - never lets a running map lose its world entity (UTIL_Remove on entity 0).
//   The game rules go with it and the next frame crashes;
// - removes dropped weapons and ammo packs while fewer than
//   EDICTS_SWEEP_FREE slots are really free, a few per tick.
// `sm_edicts` prints the numbers; the map's peak is logged at map end. The
// heartbeat carries the count and the most since the last one (#410).

#undef REQUIRE_EXTENSIONS
#include <dhooks>
#define REQUIRE_EXTENSIONS
#include <titan/common/tag>

#define EDICTS_TICK 0.1
#define EDICTS_LOCK_TICKS 13
#define EDICTS_PUBLISH_STEP 16
// Room kept for the classes that are never refused.
#define EDICTS_BLOCK_MARGIN 256
// Below this many really free, waiting edicts are handed out again at once.
#define EDICTS_REUSE_FREE 128
#define EDICTS_SWEEP_FREE 640
#define EDICTS_SWEEP_MAX 16
#define EDICTS_LOG_EVERY 300
#define EDICTS_LOG_STEP 64
#define EDICTS_WORLD_LOGS 10

int g_iEdFreed[EDICTS_LOCK_TICKS];
int g_iEdSlot;
int g_iEdUsed;
int g_iEdLocked;
int g_iEdLockedNow;
int g_iEdPublished;
// Edicts in use that the engine's own number misses: RemoveEdict() takes an edict off it twice (#4087).
int g_iEdMissed;
// Off from map end to map start: the teardown frees every edict at once.
bool g_bEdLive;
bool g_bEdBlock;
bool g_bEdReuse;
bool g_bEdWorldGuard;
Address g_pEdWorld;
int g_iEdWorldSaves;
int g_iEdPeak;
int g_iEdPeakUsed;
int g_iEdPeakLocked;
int g_iEdMaxUsed;
// Most in use since the last heartbeat; a map change does not reset it.
int g_iEdBeatUsed;
int g_iEdSwept;
int g_iEdRefused;
int g_iEdTightTicks;
int g_iEdLoggedUsed;
int g_iEdLoggedRefused;
int g_iEdReuses;
Handle g_hEdReuse;
ConVar g_cvEdLocked;
StringMap g_smEdRefuse;

void Edicts_Init()
{
	g_cvEdLocked = CreateConVar("titan_edicts_locked", "0", "Edicts freed in the last 1.3 s, still unusable for the engine. Set by titan-server on a free, in steps of 16 and never too low, and exactly every 0.1 s; read by Titan_EntityRoom().", FCVAR_DONTRECORD);
	RegAdminCmd("sm_edicts", Command_Edicts, ADMFLAG_GENERIC, "Edicts in use, recently freed and free, and this map's peak.");

	// Refused near the limit, besides every other tf_projectile_*: short-lived,
	// and every creator in server_srv.so checks for a missing entity. Never add
	// env_sprite or env_spritetrail: CSprite::SpriteCreate and
	// CSpriteTrail::SpriteTrailCreate use the entity unchecked. The same goes
	// for tf_projectile_jar, through the Wheel of Doom's jar rain.
	static const char refuse[][] = {
		"tf_ammo_pack", "tf_dropped_weapon", "tf_ragdoll", "halloween_souls_pack",
		"tf_halloween_pickup"
	};
	g_smEdRefuse = new StringMap();
	for (int i = 0; i < sizeof(refuse); i++)
	{
		g_smEdRefuse.SetValue(refuse[i], true);
	}
	g_smEdRefuse.SetValue("tf_projectile_jar", false);
	// Spells: the cast is paid before the projectile exists (#978). The
	// tf_projectile_spell* classes are let through in Detour_EdictsCreate.
	g_smEdRefuse.SetValue("tf_projectile_lightningorb", false);
	Edicts_HookCreate();
}

/**
 * Detours the creation of entities, so spawns can be refused near the limit, and
 * of edicts, so the waiting ones are handed out before the engine gives up.
 */
static void Edicts_HookCreate()
{
	if (GetFeatureStatus(FeatureType_Native, "DynamicDetour.FromConf") != FeatureStatus_Available)
	{
		LogError("Edict guard: DHooks missing, spawns are not refused near the limit");
		return;
	}
	GameData conf = new GameData("tf2.titan");
	if (conf == null)
	{
		LogError("Edict guard: gamedata tf2.titan missing, spawns are not refused near the limit");
		return;
	}
	DynamicDetour detour = DynamicDetour.FromConf(conf, "CreateEntityByName");
	DynamicDetour alloc = DynamicDetour.FromConf(conf, "ED_Alloc");
	DynamicDetour remove = DynamicDetour.FromConf(conf, "UTIL_Remove");
	StartPrepSDKCall(SDKCall_Static);
	if (PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "ED_AllowImmediateReuse"))
	{
		g_hEdReuse = EndPrepSDKCall();
	}
	g_bEdReuse = g_hEdReuse != null && alloc != null && alloc.Enable(Hook_Pre, Detour_EdictsAlloc);
	if (!g_bEdReuse)
	{
		LogError("Edict guard: ED_Alloc not hooked or ED_AllowImmediateReuse not found, a burst of freed edicts can still fill the server");
	}
	delete conf;
	g_bEdWorldGuard = remove != null && remove.Enable(Hook_Pre, Detour_EdictsRemove);
	if (!g_bEdWorldGuard)
	{
		LogError("Edict guard: UTIL_Remove not hooked, a plugin can delete the world entity");
	}
	if (detour == null || !detour.Enable(Hook_Pre, Detour_EdictsCreate))
	{
		LogError("Edict guard: CreateEntityByName not hooked, spawns are not refused near the limit");
		return;
	}
	g_bEdBlock = true;
}

/** Before the engine looks for a free edict: near the limit, the waiting ones count as free. */
public MRESReturn Detour_EdictsAlloc(DHookReturn result, DHookParam params)
{
	if (!g_bEdLive || g_iEdLockedNow <= 0
		|| GetMaxEntities() - GetEntityCount() - g_iEdMissed - g_iEdLockedNow >= EDICTS_REUSE_FREE)
	{
		return MRES_Ignored;
	}
	SDKCall(g_hEdReuse);
	for (int i = 0; i < EDICTS_LOCK_TICKS; i++)
	{
		g_iEdFreed[i] = 0;
	}
	g_iEdLockedNow = 0;
	Edicts_Publish(0);
	g_iEdReuses++;
	return MRES_Ignored;
}

public MRESReturn Detour_EdictsCreate(DHookReturn result, DHookParam params)
{
	if (!g_bEdLive || GetMaxEntities() - GetEntityCount() - g_iEdMissed - g_iEdLockedNow >= EDICTS_BLOCK_MARGIN)
	{
		return MRES_Ignored;
	}
	char classname[64];
	params.GetString(1, classname, sizeof(classname));
	bool refuse;
	if (!g_smEdRefuse.GetValue(classname, refuse))
	{
		refuse = strncmp(classname, "tf_projectile_", 14) == 0
			&& strncmp(classname, "tf_projectile_spell", 19) != 0;
	}
	if (!refuse)
	{
		return MRES_Ignored;
	}
	g_iEdRefused++;
	result.Value = 0;
	return MRES_Supercede;
}

/** The map's own cleanup removes the world another way, so this only sees plugins and map inputs. */
public MRESReturn Detour_EdictsRemove(DHookParam params)
{
	if (!g_bEdLive || g_pEdWorld == Address_Null || params.Get(1) != g_pEdWorld)
	{
		return MRES_Ignored;
	}
	if (++g_iEdWorldSaves <= EDICTS_WORLD_LOGS)
	{
		LogStackTrace("Stopped the removal of the world entity (%d this map)", g_iEdWorldSaves);
	}
	return MRES_Supercede;
}

void Edicts_OnMapStart()
{
	g_pEdWorld = GetEntityAddress(0);
	g_iEdWorldSaves = 0;
	for (int i = 0; i < EDICTS_LOCK_TICKS; i++)
	{
		g_iEdFreed[i] = 0;
	}
	g_iEdPeak = g_iEdPeakUsed = g_iEdPeakLocked = g_iEdMaxUsed = g_iEdSwept = g_iEdRefused = g_iEdTightTicks = g_iEdReuses = 0;
	g_iEdLockedNow = g_iEdMissed = g_iEdLoggedUsed = g_iEdLoggedRefused = 0;
	Edicts_Publish(0);
	g_bEdLive = true;
	CreateTimer(EDICTS_TICK, Timer_Edicts, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

void Edicts_OnMapEnd()
{
	g_bEdLive = false;
	Edicts_Publish(0);
	// The recently freed count is an upper bound: round restarts free and
	// refill hundreds of edicts at once, so the busiest moment can pass the limit.
	LogMessage("Edicts on this map: up to %d of %d in use; busiest moment %d in use + %d recently freed; %d s near the limit, %d drops cleared, %d spawns refused, %d early reuses, %d missed by the engine",
		g_iEdMaxUsed, GetMaxEntities(), g_iEdPeakUsed, g_iEdPeakLocked, g_iEdTightTicks / 10, g_iEdSwept, g_iEdRefused, g_iEdReuses, g_iEdMissed);
}

void Edicts_OnPluginEnd()
{
	g_bEdLive = false;
}

/** Edicts in use now: the world, every player slot and the entities. */
int Edicts_InUse()
{
	return MaxClients + 1 + Titan_GetEntityCount();
}

/** The most in use since the last call, at least `inUse` (the count now). */
int Edicts_TakePeak(int inUse)
{
	int peak = g_iEdBeatUsed > inUse ? g_iEdBeatUsed : inUse;
	g_iEdBeatUsed = 0;
	return peak;
}

void Edicts_OnEntityDestroyed(int entity)
{
	// Entities without an edict come as a negative reference.
	if (g_bEdLive && entity > MaxClients && entity < GetMaxEntities())
	{
		g_iEdFreed[g_iEdSlot]++;
		// Setting a ConVar is slow and a round start frees hundreds in one frame (#2632), so go up in steps:
		// the number is never too low, and at most EDICTS_PUBLISH_STEP - 1 too high until the next tick.
		if (++g_iEdLockedNow > g_iEdPublished)
		{
			Edicts_Publish(g_iEdLockedNow + EDICTS_PUBLISH_STEP - 1);
		}
	}
}

/** Tell Titan_EntityRoom() how many edicts are locked. */
static void Edicts_Publish(int locked)
{
	g_iEdPublished = locked;
	// Not again when it says that already: a new value goes to everything that watches settings (#3971).
	if (g_cvEdLocked != null && g_cvEdLocked.IntValue != locked)
	{
		g_cvEdLocked.IntValue = locked;
	}
}

public Action Timer_Edicts(Handle timer)
{
	int locked = 0;
	for (int i = 0; i < EDICTS_LOCK_TICKS; i++)
	{
		locked += g_iEdFreed[i];
	}
	g_iEdSlot = (g_iEdSlot + 1) % EDICTS_LOCK_TICKS;
	g_iEdLockedNow = locked - g_iEdFreed[g_iEdSlot];
	g_iEdFreed[g_iEdSlot] = 0;
	Edicts_Publish(g_iEdLockedNow);

	g_iEdLocked = locked;
	g_iEdUsed = Edicts_InUse();
	g_iEdMissed = g_iEdUsed - GetEntityCount();
	if (g_iEdUsed > g_iEdBeatUsed)
	{
		g_iEdBeatUsed = g_iEdUsed;
	}

	if (g_iEdUsed > g_iEdMaxUsed)
	{
		g_iEdMaxUsed = g_iEdUsed;
	}
	int busy = g_iEdUsed + locked;
	if (busy > g_iEdPeak)
	{
		g_iEdPeak = busy;
		g_iEdPeakUsed = g_iEdUsed;
		g_iEdPeakLocked = locked;
	}

	int room = GetMaxEntities() - busy;
	if (room < EDICTS_SWEEP_FREE)
	{
		g_iEdTightTicks++;
		g_iEdSwept += Edicts_Sweep(EDICTS_SWEEP_MAX);
		// Some maps are this full all the time: only a change for the worse is news (#5303).
		if (g_iEdTightTicks % EDICTS_LOG_EVERY == 1
			&& (g_iEdUsed >= g_iEdLoggedUsed + EDICTS_LOG_STEP || g_iEdRefused > g_iEdLoggedRefused))
		{
			g_iEdLoggedUsed = g_iEdUsed;
			g_iEdLoggedRefused = g_iEdRefused;
			LogMessage("Edicts near the limit: %d in use, %d recently freed, %d free; %d spawns refused so far",
				g_iEdUsed, locked, room, g_iEdRefused);
		}
	}
	return Plugin_Continue;
}

/** Removes up to `max` dropped weapons, then ammo packs. Returns how many. */
int Edicts_Sweep(int max)
{
	static const char kinds[][] = { "tf_dropped_weapon", "tf_ammo_pack" };
	int removed = 0;
	for (int k = 0; k < sizeof(kinds) && removed < max; k++)
	{
		int entity = -1;
		while (removed < max && (entity = FindEntityByClassname(entity, kinds[k])) != -1)
		{
			RemoveEntity(entity);
			removed++;
		}
	}
	return removed;
}

public Action Command_Edicts(int client, int args)
{
	ReplyToCommand(client, TITAN_TAG_PLAIN ... "Edicts: %d in use, %d recently freed, %d free of %d. Most in use this map: %d. Spawn guard: %s, %d refused this map. Early reuse: %s, %d this map. World guard: %s, %d removals stopped.",
		g_iEdUsed, g_iEdLocked, GetMaxEntities() - g_iEdUsed - g_iEdLocked, GetMaxEntities(), g_iEdMaxUsed,
		g_bEdBlock ? "on" : "off (see the error log)", g_iEdRefused,
		g_bEdReuse ? "on" : "off (see the error log)", g_iEdReuses,
		g_bEdWorldGuard ? "on" : "off (see the error log)", g_iEdWorldSaves);
	return Plugin_Handled;
}
