// titan-consumables: the Horsemann Egg (titantf/titan#1049). Summons the
// Horseless Headless Horsemann (stock headless_hatman) where the player aims,
// with the health scaling of the other boss eggs (world.sp) and the same
// damage cap. One at a time per server, then a cooldown; he leaves after
// HORSEMANN_LIFETIME seconds. He walks on the map's navigation mesh, so a map
// without one refuses the egg. Normal modes only (Slots_ModeAllows).
//
// Where he rises (#1278): the aim point only when it is within HORSEMANN_REACH
// of the user, else a short way in front of them, because he only chases
// players near him (a summon 5000 units off on a big map stood alone for his
// whole lifetime). The point is dropped to the floor, snapped onto the nearest
// nav area a team can walk to, kept out of spawn rooms and hurt triggers, and
// must fit him. If he vanishes or never moves nor gets hurt in his first
// HORSEMANN_STUCK seconds, he is removed and the egg refunded.

#include <titan/spots/snap>

#define HORSEMANN_BASEHEALTH 3000
#define HORSEMANN_HEALTH_PER_PLAYER 200
#define HORSEMANN_LIFETIME 180.0
#define HORSEMANN_COOLDOWN 300.0
#define HORSEMANN_REACH 1200.0 // farthest aim point from the user (he chases players about 1500 units away)
#define HORSEMANN_FRONT 200.0  // the fallback: this far in front of the user
#define HORSEMANN_SNAP 384.0   // nav area search radius around the floor point
#define HORSEMANN_DROP 1024.0  // farthest floor below the point
#define HORSEMANN_LIFT 26.0    // 24 for his half width on ground of 45 degrees, and 2 above it
#define HORSEMANN_CHECK 5.0    // seconds between the checks after he rises
#define HORSEMANN_STUCK 25.0   // no move and no hurt for this long: he cannot reach anyone
#define HORSEMANN_MOVED 64.0
#define HORSEMANN_EVENT_LEN 80
#define HORSEMANN_MODEL "models/bots/headless_hatman.mdl"
#define HORSEMANN_AXE "models/weapons/c_models/c_bigaxe/c_bigaxe.mdl"

static int s_iHorsemann = INVALID_ENT_REFERENCE;
static float s_fHorsemannAt;
static int s_iHorsemannUser;                        // userid of the summoner
static char s_sHorsemannEvent[HORSEMANN_EVENT_LEN]; // the consume to refund
static float s_fHorsemannSpawn[3];
static bool s_bHorsemannSettled;                    // he moved or was hurt: no refund any more

/** Runs on every map start (Globals_OnMapStart). */
void Horsemann_Precache()
{
	static const char sounds[][] = {
		"Halloween.HeadlessBossAlert", "Halloween.HeadlessBossAttack", "Halloween.HeadlessBossAxeHitFlesh",
		"Halloween.HeadlessBossAxeHitWorld", "Halloween.HeadlessBossBoo", "Halloween.HeadlessBossDeath",
		"Halloween.HeadlessBossDying", "Halloween.HeadlessBossFootfalls", "Halloween.HeadlessBossLaugh",
		"Halloween.HeadlessBossPain", "Halloween.HeadlessBossSpawn", "Halloween.HeadlessBossSpawnRumble"
	};
	s_iHorsemann = INVALID_ENT_REFERENCE;
	s_fHorsemannAt = 0.0;
	s_iHorsemannUser = 0;
	TitanSpots_OnMapStart();
	TitanSpots_SnapOnMapStart();
	PrecacheModel(HORSEMANN_MODEL, true);
	PrecacheModel(HORSEMANN_AXE, true);
	for (int i = 0; i < sizeof(sounds); i++)
	{
		PrecacheScriptSound(sounds[i]);
	}
}

bool Horsemann_HasNav()
{
	char map[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	Format(path, sizeof(path), "maps/%s.nav", map);
	return FileExists(path, true);
}

static bool Horsemann_IsOut()
{
	int boss = EntRefToEntIndex(s_iHorsemann);
	return boss > MaxClients && IsValidEntity(boss);
}

static int Horsemann_CooldownLeft()
{
	if (s_fHorsemannAt <= 0.0)
	{
		return 0;
	}
	float left = s_fHorsemannAt + HORSEMANN_COOLDOWN - GetEngineTime();
	return left > 0.0 ? RoundToCeil(left) : 0;
}

/** The floor below `at` (players do not count). */
bool Horsemann_Ground(const float at[3], float ground[3])
{
	float from[3], to[3];
	for (int i = 0; i < 3; i++)
	{
		from[i] = at[i];
		to[i] = at[i];
	}
	from[2] += 16.0;
	to[2] -= HORSEMANN_DROP;
	TR_TraceRayFilter(from, to, MASK_PLAYERSOLID, RayType_EndPoint, Cons_TraceIgnorePlayers);
	if (!TR_DidHit())
	{
		return false;
	}
	TR_GetEndPosition(ground);
	return true;
}

/**
 * Room for his body at `spot` (walls and props; players get pushed, and what they
 * walk through does not count). On a slope his feet reach into the ground, so the
 * spot is raised until he stands clear of it (#2728); he drops the rest.
 */
bool Horsemann_Fits(float spot[3])
{
	float mins[3] = { -24.0, -24.0, 0.0 };
	float maxs[3] = { 24.0, 24.0, 100.0 };
	float start[3];
	start = spot;
	for (float lift = 2.0; lift <= HORSEMANN_LIFT; lift += 4.0)
	{
		start[2] = spot[2] + lift;
		TR_TraceHullFilter(start, start, mins, maxs, MASK_PLAYERSOLID, Giant_TraceRoom);
		if (!TR_DidHit())
		{
			if (lift > 2.0)
			{
				spot[2] = start[2];
			}
			return true;
		}
	}
	return false;
}

/** A walkable spot for him from the point `at`; false with the reason for the player. */
static bool Horsemann_Place(const float at[3], float spot[3], char[] reason, int maxlen)
{
	float ground[3];
	if (!Horsemann_Ground(at, ground))
	{
		strcopy(reason, maxlen, "there is no ground there");
		return false;
	}
	if (!TitanSpots_Snap(ground, HORSEMANN_SNAP, spot, reason, maxlen)
		|| !TitanSpots_PointOk(spot, "horsemann-egg", reason, maxlen, false))
	{
		return false;
	}
	if (!Horsemann_Fits(spot))
	{
		strcopy(reason, maxlen, "there is no room for him there");
		return false;
	}
	return true;
}

/** A point HORSEMANN_FRONT in front of the user, stopped short of walls. */
static void Horsemann_Front(int client, float front[3])
{
	float origin[3], angles[3], dir[3], to[3];
	GetClientAbsOrigin(client, origin);
	GetClientEyeAngles(client, angles);
	angles[0] = 0.0;
	GetAngleVectors(angles, dir, NULL_VECTOR, NULL_VECTOR);
	origin[2] += 24.0;
	for (int i = 0; i < 3; i++)
	{
		to[i] = origin[i] + dir[i] * HORSEMANN_FRONT;
	}
	float mins[3] = { -24.0, -24.0, 0.0 };
	float maxs[3] = { 24.0, 24.0, 48.0 };
	TR_TraceHullFilter(origin, to, mins, maxs, MASK_PLAYERSOLID, Cons_TraceIgnorePlayers);
	TR_GetEndPosition(front);
}

/** Where he rises: the aim point when it is near the user, else in front of them. */
static bool Horsemann_Spot(int client, float spot[3], char[] reason, int maxlen)
{
	float origin[3], aim[3], front[3];
	GetClientAbsOrigin(client, origin);
	char frontReason[96];
	if (Cons_AimPoint(client, aim) && GetVectorDistance(origin, aim) <= HORSEMANN_REACH)
	{
		if (Horsemann_Place(aim, spot, reason, maxlen))
		{
			return true;
		}
		Horsemann_Front(client, front);
		return Horsemann_Place(front, spot, frontReason, sizeof(frontReason)); // the aim's reason stays
	}
	Horsemann_Front(client, front);
	return Horsemann_Place(front, spot, reason, maxlen);
}

/** Refusals before the consume: the egg is not spent. */
bool Horsemann_CheckUsable(int client)
{
	float spot[3];
	char reason[96];
	if (!IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You must be alive to use this.");
	}
	else if (!Horsemann_HasNav())
	{
		Titan_PrintPlain(client, "\x07FF4040The Horsemann cannot walk on this map. The item was not consumed.");
	}
	else if (Horsemann_IsOut())
	{
		Titan_PrintPlain(client, "\x07FF4040The Horseless Headless Horsemann is already out. The item was not consumed.");
	}
	else if (Horsemann_CooldownLeft() > 0)
	{
		Titan_PrintPlain(client, "\x07FF4040The Horsemann rests for %d more %s. The item was not consumed.", Horsemann_CooldownLeft(), Horsemann_CooldownLeft() == 1 ? "second" : "seconds");
	}
	else if (!Horsemann_Spot(client, spot, reason, sizeof(reason)))
	{
		Titan_PrintPlain(client, "\x07FF4040The Horsemann cannot rise there: %s. Aim at open ground near you. The item was not consumed.", reason);
	}
	else
	{
		return true;
	}
	return false;
}

/** Applied consume `eventId`: summon him near where the player aims. False = refund. */
bool Horsemann_Apply(int client, const char[] eventId)
{
	float pos[3];
	char reason[96];
	if (!IsPlayerAlive(client) || Horsemann_IsOut() || Horsemann_CooldownLeft() > 0)
	{
		return false;
	}
	if (!Cons_CanSpawnEntity(client))
	{
		return false;
	}
	if (!Horsemann_Spot(client, pos, reason, sizeof(reason)))
	{
		Titan_PrintPlain(client, "\x07FF4040The Horsemann cannot rise there: %s. Your egg is refunded.", reason);
		LogMessage("Horsemann Egg: %L refunded, no spot (%s)", client, reason);
		return false;
	}
	int boss = CreateEntityByName("headless_hatman");
	if (boss == -1)
	{
		return false;
	}
	float origin[3], angles[3];
	GetClientAbsOrigin(client, origin);
	angles[1] = ArcTangent2(origin[1] - pos[1], origin[0] - pos[0]) * 180.0 / FLOAT_PI; // facing the user
	TeleportEntity(boss, pos, angles, NULL_VECTOR);
	DispatchSpawn(boss);
	if (!IsValidEntity(boss))
	{
		Titan_PrintPlain(client, "\x07FF4040The Horsemann could not rise. Your egg is refunded.");
		LogMessage("Horsemann Egg: %L refunded, the boss did not spawn at %.0f %.0f %.0f", client, pos[0], pos[1], pos[2]);
		return false;
	}
	int health = HORSEMANN_BASEHEALTH + Titan_CountPlayers() * HORSEMANN_HEALTH_PER_PLAYER;
	health += RoundFloat(float(health) * World_HealthMultiplierBonus());
	SetEntProp(boss, Prop_Data, "m_iHealth", health);
	SetEntProp(boss, Prop_Data, "m_iMaxHealth", health);
	SDKHook(boss, SDKHook_OnTakeDamage, World_OnBossDamage);
	SDKHook(boss, SDKHook_OnTakeDamagePost, Horsemann_OnHurt);
	s_iHorsemann = EntIndexToEntRef(boss);
	s_fHorsemannAt = GetEngineTime();
	s_iHorsemannUser = GetClientUserId(client);
	strcopy(s_sHorsemannEvent, sizeof(s_sHorsemannEvent), eventId);
	s_fHorsemannSpawn = pos;
	s_bHorsemannSettled = false;
	Cons_Particle(pos, "halloween_boss_summon", 5.0);
	EmitGameSoundToAll("Halloween.HeadlessBossSpawnRumble");
	CreateTimer(HORSEMANN_LIFETIME, Timer_HorsemannLeaves, s_iHorsemann, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(HORSEMANN_CHECK, Timer_HorsemannCheck, s_iHorsemann, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);

	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s summoned the \x07FF8000Horseless Headless Horsemann\x01!", name);
	PrintCenterTextAll("The Horseless Headless Horsemann has risen!");
	LogMessage("Horsemann Egg: %L summoned the Horsemann at %.0f %.0f %.0f (%.0f units away) with %d health",
		client, pos[0], pos[1], pos[2], GetVectorDistance(origin, pos), health);
	return true;
}

public void Horsemann_OnHurt(int victim, int attacker, int inflictor, float damage, int damagetype)
{
	if (EntIndexToEntRef(victim) == s_iHorsemann && damage > 0.0)
	{
		s_bHorsemannSettled = true;
	}
}

/** The Horsemann `client` summoned has neither moved nor been hurt yet. */
bool Horsemann_IsUnsettled(int client)
{
	return !s_bHorsemannSettled && s_iHorsemannUser != 0 && s_iHorsemannUser == GetClientUserId(client);
}

/** Refund the summoner when he never got to fight (#1278). */
static void Horsemann_Refund(const char[] why, const char[] logWhy)
{
	s_fHorsemannAt = 0.0; // no cooldown for a summon that did not happen
	int client = GetClientOfUserId(s_iHorsemannUser);
	s_iHorsemannUser = 0;
	if (!Cons_IsHuman(client))
	{
		LogMessage("Horsemann Egg: %s; the summoner left, no refund", logWhy);
		return;
	}
	Titan_PrintPlain(client, "\x07FF4040%s Your Horsemann Egg is refunded.", why);
	LogMessage("Horsemann Egg: %L refunded (%s)", client, logWhy);
	Results_Undelivered(client, s_sHorsemannEvent, "Item_HorsemannEgg");
}

/** The first seconds after he rises: he must still be there and get moving. */
public Action Timer_HorsemannCheck(Handle timer, int ref)
{
	if (ref != s_iHorsemann || s_bHorsemannSettled)
	{
		return Plugin_Stop;
	}
	int boss = EntRefToEntIndex(ref);
	if (boss <= MaxClients || !IsValidEntity(boss))
	{
		s_iHorsemann = INVALID_ENT_REFERENCE;
		Horsemann_Refund("The Horsemann vanished before he could fight.", "vanished");
		return Plugin_Stop;
	}
	float pos[3];
	GetEntPropVector(boss, Prop_Data, "m_vecAbsOrigin", pos);
	if (GetVectorDistance(pos, s_fHorsemannSpawn) > HORSEMANN_MOVED)
	{
		s_bHorsemannSettled = true;
		return Plugin_Stop;
	}
	if (GetEngineTime() - s_fHorsemannAt < HORSEMANN_STUCK)
	{
		return Plugin_Continue;
	}
	Cons_Particle(pos, "ghost_appearation", 3.0);
	RemoveEntity(boss);
	s_iHorsemann = INVALID_ENT_REFERENCE;
	Titan_PrintPlainAll("The \x07FF8000Horseless Headless Horsemann\x01 could not reach anyone and went back to the underworld.");
	Horsemann_Refund("The Horsemann could not reach anyone from there.", "stuck at his spawn");
	return Plugin_Stop;
}

/** Plugin unload: nobody would send him home any more. */
void Horsemann_Remove()
{
	int boss = EntRefToEntIndex(s_iHorsemann);
	if (boss > MaxClients)
	{
		RemoveEntity(boss);
	}
}

public Action Timer_HorsemannLeaves(Handle timer, int ref)
{
	int boss = EntRefToEntIndex(ref);
	if (boss <= MaxClients || !IsValidEntity(boss))
	{
		return Plugin_Stop; // he was killed
	}
	float pos[3];
	GetEntPropVector(boss, Prop_Send, "m_vecOrigin", pos);
	Cons_Particle(pos, "ghost_appearation", 3.0);
	EmitGameSoundToAll("Halloween.HeadlessBossBoo", SOUND_FROM_WORLD, SND_NOFLAGS, -1, pos);
	RemoveEntity(boss);
	Titan_PrintPlainAll("The \x07FF8000Horseless Headless Horsemann\x01 has gone back to the underworld.");
	LogMessage("Horsemann Egg: the Horsemann left after %.0f seconds", HORSEMANN_LIFETIME);
	return Plugin_Stop;
}
