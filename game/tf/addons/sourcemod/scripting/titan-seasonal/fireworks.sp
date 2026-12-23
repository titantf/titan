// titan-seasonal: fireworks, the old MvM victory fireworks
// (Plugins/_inactive/fireworks_mvm.sp, fired on mvm_mission_complete) brought
// back for two shows that share this code:
//   - the New Year (titantf/titan#1243, newyear.sp): over the whole play area
//     under the sky until the given time;
//   - an MvM mission won (titantf/titan#1328, victory.sp, and its test command
//     sm_fireworks_test): around the RED team only, a full opening, then a
//     light, steady rhythm until the mission or the map changes (#1524).
// Every 0.3 to 0.8 s a few flare shells go up from the ground and burst into a
// stock particle.
//
// Changed from the old plugin: no custom sounds to download (stock flare
// launch and detonator sounds instead of sound/fireworks/*.mp3), no particle
// list or per-map position file (a fixed list of stock effects; sky.sp's play
// area for the New Year, the living RED players or RED's spawn for a victory),
// and the shells pass through everything (noclip, not solid), so they never
// hit a player, a building or the sky.
//
// Crash safety (both shows): every shell and particle is tracked by entity
// reference and removed by its own timer; at most FW_MAX_LIVE of them are alive
// at once (a victory: VICTORY_MAX_LIVE and VICTORY_MAX_BURSTS in its opening,
// then VICTORY_STEADY_LIVE, one firework, so the last one is gone before the
// next goes up); each launch first counts the edicts and nothing goes up past
// FW_EDICT_CEILING (or the engine limit less TITAN_ENTITY_RESERVE, the lower),
// and every entity is checked again (Titan_CanSpawnEntity). A victory show
// stops, its entities removed, on a round restart, a failed wave, another
// mission, a new wave or its setup (victory.sp) and an unload; it waits while
// nobody is on RED. Timers never outlive the map. The caps: fireworks_pure.sp;
// the victory show itself: fireworks_victory.sp.

#define FW_FLARE_CLASS     "tf_projectile_flare"
#define FW_MAX_SHELLS      12      // New Year: shells in the air at once
#define FW_MAX_LIVE        48      // any show: shells and burst particles alive at once
#define FW_EDICT_CEILING   1800    // no new firework with more edicts than this in use
#define FW_GLOW_LIFE       0.5
#define FW_SOUND_LAUNCH    "weapons/flare_detonator_launch.wav"
#define FW_SOUND_BURST     "weapons/flare_detonator_explode.wav"

#define VICTORY_HEAR       3000.0  // a victory's sounds go to players this close only

static const char g_sFireworkBursts[][] =
{
	"utaunt_firework_teamcolor_red",
	"utaunt_firework_teamcolor_blue",
	"ExplosionCore_MidAir_Flare",
	"bday_confetti",
	"achieved"
};

int g_iFwUntil;             // unix time the fireworks stop (0 = off)
static int s_iFwShells;     // shells up right now
int g_iFwLaunched;          // shells launched by this show
int g_iFwSkipped;           // fireworks this show left out for edicts, the cap or no spot
static Handle s_hFwTimer;
static int s_iFwLive[FW_MAX_LIVE] = { INVALID_ENT_REFERENCE, ... }; // every shell and particle up, by reference

// The running show: the New Year's (over the play area) or a victory's (near RED).
bool g_bFwNearRed;
bool g_bFwSteady;           // a victory past its opening
int g_iFwMaxShells;
int g_iFwMaxLive;

void Fireworks_OnMapStart()
{
	g_iFwUntil = 0;
	s_iFwShells = 0;
	s_hFwTimer = null; // TIMER_FLAG_NO_MAPCHANGE ended it
	for (int i = 0; i < FW_MAX_LIVE; i++)
	{
		s_iFwLive[i] = INVALID_ENT_REFERENCE; // the old map's entities are gone
	}
	PrecacheSound(FW_SOUND_LAUNCH);
	PrecacheSound(FW_SOUND_BURST);
	for (int i = 0; i < sizeof(g_sFireworkBursts); i++)
	{
		Titan_PrecacheParticle(g_sFireworkBursts[i]);
	}
	Titan_PrecacheParticle("lowV_impactglow");
}

/** Shells launched by the last (or current) show. */
int Fireworks_Launched()
{
	return g_iFwLaunched;
}

/** New Year fireworks over the play area until unix time `until` (a running show is extended). */
void Fireworks_Start(int until)
{
	if (g_iFwUntil != 0 && g_bFwNearRed)
	{
		Fireworks_LogDone("taken over by the New Year fireworks");
	}
	if (g_iFwUntil == 0 || g_bFwNearRed)
	{
		g_iFwLaunched = 0;
		g_iFwSkipped = 0;
	}
	g_bFwNearRed = false;
	g_bFwSteady = false;
	g_iFwMaxShells = FW_MAX_SHELLS;
	g_iFwMaxLive = FW_MAX_LIVE;
	Fireworks_Run(until);
}

/** Edicts in use now, counting the ones freed in the last second (Titan_LockedEdicts). */
int Fireworks_EdictsUsed()
{
	return Titan_GetEntityCount() + Titan_LockedEdicts();
}

/** The most edicts in use that still lets a firework go up. */
int Fireworks_EdictLimit()
{
	int limit = GetMaxEntities() - TITAN_ENTITY_RESERVE;
	return limit < FW_EDICT_CEILING ? limit : FW_EDICT_CEILING;
}

void Fireworks_Run(int until)
{
	g_iFwUntil = until;
	if (s_hFwTimer == null)
	{
		Fireworks_Next(GetRandomFloat(0.05, 0.3));
	}
}

void Fireworks_Next(float delay)
{
	s_hFwTimer = CreateTimer(delay, Timer_Fireworks, _, TIMER_FLAG_NO_MAPCHANGE);
}

/** Ends the show; with `clear` its shells and particles go at once (a round restart). */
void Fireworks_Stop(bool clear = false, const char[] why = "")
{
	if (g_iFwUntil != 0 && g_bFwNearRed)
	{
		if (why[0] == '\0')
		{
			Fireworks_LogDone("stopped");
		}
		else
		{
			Fireworks_LogDone(why);
		}
	}
	g_iFwUntil = 0;
	if (!clear)
	{
		return;
	}
	for (int i = 0; i < FW_MAX_LIVE; i++)
	{
		Fireworks_Remove(s_iFwLive[i]);
	}
}

/** The New Year ends its own show only (a victory show runs on). */
void Fireworks_StopNewYear()
{
	if (!g_bFwNearRed)
	{
		Fireworks_Stop();
	}
}

public Action Timer_Fireworks(Handle timer)
{
	s_hFwTimer = null;
	if (g_iFwUntil == 0)
	{
		return Plugin_Stop;
	}
	if (g_bFwNearRed)
	{
		Fireworks_VictoryTick();
		return Plugin_Stop;
	}
	if (GetTime() >= g_iFwUntil)
	{
		g_iFwUntil = 0;
		return Plugin_Stop;
	}
	Fireworks_Salvo(GetRandomInt(1, 4));
	Fireworks_Next(GetRandomFloat(0.3, 0.7));
	return Plugin_Stop;
}

/** Up to `salvo` shells now; the ones without edicts, room or a spot are left out and counted. */
void Fireworks_Salvo(int salvo)
{
	int used = Fireworks_EdictsUsed();
	int limit = Fireworks_EdictLimit();
	for (int i = 0; i < salvo; i++)
	{
		if (s_iFwShells >= g_iFwMaxShells)
		{
			break; // the air is full: the next salvo
		}
		if (used + FW_PER_FIREWORK > limit || !Fireworks_Launch())
		{
			g_iFwSkipped++;
			continue;
		}
		used += FW_PER_FIREWORK;
	}
}

/** Entities of the show alive now (removed or cleaned-up ones free their slot). */
int Fireworks_LiveCount()
{
	int live = 0;
	for (int i = 0; i < FW_MAX_LIVE; i++)
	{
		if (s_iFwLive[i] != INVALID_ENT_REFERENCE && EntRefToEntIndex(s_iFwLive[i]) != INVALID_ENT_REFERENCE)
		{
			live++;
		}
	}
	return live;
}

/** Keeps `entity` on the live list; false (and the entity removed) when the list is full. */
static bool Fireworks_Track(int entity)
{
	int ref = EntIndexToEntRef(entity);
	int live = 0;
	int slot = -1;
	for (int i = 0; i < FW_MAX_LIVE; i++)
	{
		if (s_iFwLive[i] != INVALID_ENT_REFERENCE && EntRefToEntIndex(s_iFwLive[i]) != INVALID_ENT_REFERENCE)
		{
			live++;
		}
		else if (slot == -1)
		{
			slot = i;
		}
	}
	if (slot == -1 || live >= g_iFwMaxLive)
	{
		RemoveEntity(entity);
		return false;
	}
	s_iFwLive[slot] = ref;
	return true;
}

/** Removes a show entity by reference (gone already: nothing to do) and frees its slot. */
static void Fireworks_Remove(int ref)
{
	if (ref == INVALID_ENT_REFERENCE)
	{
		return;
	}
	for (int i = 0; i < FW_MAX_LIVE; i++)
	{
		if (s_iFwLive[i] == ref)
		{
			s_iFwLive[i] = INVALID_ENT_REFERENCE;
		}
	}
	int entity = EntRefToEntIndex(ref);
	if (entity != INVALID_ENT_REFERENCE)
	{
		RemoveEntity(entity);
	}
}

/** One shell from the ground, up to a random height; false when it could not go up. */
static bool Fireworks_Launch()
{
	// Room for the shell and, later, its burst and glow, under the show's cap.
	if (Fireworks_LiveCount() + s_iFwShells * (FW_PER_FIREWORK - 1) + FW_PER_FIREWORK > g_iFwMaxLive)
	{
		return false;
	}
	float pos[3], burstZ;
	bool spot = g_bFwNearRed ? Victory_LaunchSpot(pos, burstZ) : Sky_LaunchSpot(pos, burstZ);
	if (!spot || !Titan_CanSpawnEntity())
	{
		return false;
	}
	int shell = CreateEntityByName(FW_FLARE_CLASS);
	if (shell <= MaxClients || !IsValidEntity(shell))
	{
		return false; // refused near the edict limit (titan-server edicts.sp)
	}
	if (!Fireworks_Track(shell))
	{
		return false;
	}
	SetEntProp(shell, Prop_Send, "m_iTeamNum", GetRandomInt(2, 3)); // red or blue trail
	DispatchSpawn(shell);
	SetEntityMoveType(shell, MOVETYPE_NOCLIP);
	SetEntProp(shell, Prop_Send, "m_nSolidType", 0);   // SOLID_NONE: touches nothing
	SetEntProp(shell, Prop_Send, "m_usSolidFlags", 4); // FSOLID_NOT_SOLID
	SetEntProp(shell, Prop_Send, "m_CollisionGroup", 1); // COLLISION_GROUP_DEBRIS
	float angles[3] = { -90.0, 0.0, 0.0 };
	float velocity[3] = { 0.0, 0.0, FW_SPEED };
	TeleportEntity(shell, pos, angles, velocity);
	float top = GetRandomFloat(pos[2] + (burstZ - pos[2]) * 0.55, burstZ);
	float flight = (top - pos[2]) / FW_SPEED;
	flight = flight < 0.3 ? 0.3 : (flight > 2.5 ? 2.5 : flight);
	if (!g_bFwNearRed || !g_bFwSteady)
	{
		Fireworks_Sound(FW_SOUND_LAUNCH, SNDLEVEL_SCREAMING, 0.6, GetRandomInt(90, 110), pos);
	}
	s_iFwShells++;
	g_iFwLaunched++;
	CreateTimer(flight, Timer_FireworkBurst, EntIndexToEntRef(shell), TIMER_FLAG_NO_MAPCHANGE);
	return true;
}

/** The shell bursts: a random stock effect, a glow and the bang. */
public Action Timer_FireworkBurst(Handle timer, int ref)
{
	if (s_iFwShells > 0)
	{
		s_iFwShells--;
	}
	int shell = EntRefToEntIndex(ref);
	if (shell == INVALID_ENT_REFERENCE)
	{
		return Plugin_Stop; // removed by a round restart or Fireworks_Stop
	}
	float pos[3];
	GetEntPropVector(shell, Prop_Data, "m_vecAbsOrigin", pos);
	Fireworks_Remove(ref);
	Fireworks_Particle(g_sFireworkBursts[GetRandomInt(0, sizeof(g_sFireworkBursts) - 1)], pos, FW_BURST_LIFE);
	Fireworks_Particle("lowV_impactglow", pos, FW_GLOW_LIFE);
	if (!g_bFwNearRed || !g_bFwSteady)
	{
		Fireworks_Sound(FW_SOUND_BURST, SNDLEVEL_GUNFIRE, 1.0, GetRandomInt(85, 115), pos);
	}
	else if (g_iFwLaunched % VICTORY_STEADY_LOUD == 0)
	{
		Fireworks_Sound(FW_SOUND_BURST, SNDLEVEL_SCREAMING, 0.3, GetRandomInt(85, 115), pos); // under voice and the vote
	}
	return Plugin_Stop;
}

/** A tracked particle, removed by its own timer after `life` seconds. */
static void Fireworks_Particle(const char[] effect, const float pos[3], float life)
{
	int particle = Titan_CreateParticleAt(effect, pos);
	if (particle == -1 || !Fireworks_Track(particle))
	{
		return;
	}
	CreateTimer(life, Timer_FireworkFade, EntIndexToEntRef(particle), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_FireworkFade(Handle timer, int ref)
{
	Fireworks_Remove(ref);
	return Plugin_Stop;
}

/** New Year: heard over the whole map, as before. A victory: only by the players near it. */
static void Fireworks_Sound(const char[] sample, int level, float volume, int pitch, const float pos[3])
{
	if (!g_bFwNearRed)
	{
		EmitSoundToAll(sample, SOUND_FROM_WORLD, SNDCHAN_AUTO, level, SND_NOFLAGS, volume, pitch, _, pos);
		return;
	}
	int clients[MAXPLAYERS];
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || IsFakeClient(client))
		{
			continue;
		}
		float eye[3];
		GetClientEyePosition(client, eye);
		if (GetVectorDistance(eye, pos) <= VICTORY_HEAR)
		{
			clients[count++] = client;
		}
	}
	if (count > 0)
	{
		EmitSound(clients, count, sample, SOUND_FROM_WORLD, SNDCHAN_AUTO, level, SND_NOFLAGS, volume, pitch, _, pos);
	}
}
