// titan-seasonal: what a dead horde zombie leaves (#1512): the worn models that
// became ragdolls, headless bodies and flying parts, with their caps, fades and
// removal, plus the horde's tick rate log line. zombiedeath.sp decides which.

#define ZDEATH_MAX_REMAINS 32        // bodies and parts the server still handles
#define ZDEATH_MAX_RAGDOLLS 8        // ragdolls on a player's PC
#define ZDEATH_RAGDOLL_LIFE 3.5
#define ZDEATH_SOURCE_LIFE 0.5       // the worn model stays this long so every client gets the ragdoll
#define ZDEATH_ANIM_TIME 1.0         // primary_death_headshot: 30 frames at 30 fps
#define ZDEATH_HEADLESS_LIFE 2.5
#define ZDEATH_PART_LIFE 4.0
#define ZDEATH_FADE 0.7
#define ZDEATH_TICK 0.05

enum
{
	ZRemains_Source,   // a worn model that turned into a ragdoll or gibs
	ZRemains_Headless, // a skeleton playing the headshot death
	ZRemains_Part      // a flying head or arm
};

enum struct ZRemains
{
	int type;
	int ref;
	int body;
	int flesh;
	float born;
}

static ZRemains g_Remains[ZDEATH_MAX_REMAINS];
static int g_iRemains;
static Handle g_hZTimer;
static float g_flZRagdoll[ZDEATH_MAX_RAGDOLLS]; // birth times, a ring
static int g_iZRagdollNext;
static ConVar g_cvRagdollMax;
static int g_iZRagdollMax = -1; // the server's own g_ragdoll_maxcount while ours is set, else -1
static float g_flZRateTime;
static int g_iZRateTick;
static float g_flZRateBefore;
static int g_iZDeaths;

void ZombieRemains_Init()
{
	g_cvRagdollMax = FindConVar("g_ragdoll_maxcount");
}

void ZombieRemains_OnMapStart()
{
	g_hZTimer = null; // TIMER_FLAG_NO_MAPCHANGE closed it
	g_iRemains = 0;
	for (int i = 0; i < ZDEATH_MAX_RAGDOLLS; i++)
	{
		g_flZRagdoll[i] = -100.0;
	}
	ZombieRemains_RestoreRagdollMax();
}

void ZombieRemains_OnPluginEnd()
{
	for (int i = g_iRemains - 1; i >= 0; i--)
	{
		ZombieRemains_Drop(i);
	}
	ZombieRemains_RestoreRagdollMax();
}

public void Frame_ZombieRemove(int ref)
{
	int skeleton = EntRefToEntIndex(ref);
	if (skeleton > MaxClients)
	{
		RemoveEntity(skeleton); // its worn models are parented to it
	}
}

int ZombieRemains_Count(int type)
{
	int count = 0;
	for (int i = 0; i < g_iRemains; i++)
	{
		if (g_Remains[i].type == type)
		{
			count++;
		}
	}
	return count;
}

/** How many more bodies and parts fit. */
int ZombieRemains_Room()
{
	return ZDEATH_MAX_REMAINS - g_iRemains;
}

/** `body` and `flesh` are references to what the skeleton wears; a part wears nothing. */
void ZombieRemains_Add(int type, int entity, int body = INVALID_ENT_REFERENCE, int flesh = INVALID_ENT_REFERENCE)
{
	if (type != ZRemains_Part)
	{
		g_iZDeaths++;
	}
	if (g_iRemains >= ZDEATH_MAX_REMAINS)
	{
		RequestFrame(Frame_ZombieRemove, EntIndexToEntRef(entity));
		return;
	}
	ZRemains remains;
	remains.type = type;
	remains.ref = EntIndexToEntRef(entity);
	remains.body = body;
	remains.flesh = flesh;
	remains.born = GetGameTime();
	g_Remains[g_iRemains++] = remains;
	if (g_hZTimer == null)
	{
		g_hZTimer = CreateTimer(ZDEATH_TICK, Timer_ZombieDeath, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** Removes remains `i` and its entities; the last one takes its place. */
static void ZombieRemains_Drop(int i)
{
	int refs[3];
	refs[0] = g_Remains[i].body;
	refs[1] = g_Remains[i].flesh;
	refs[2] = g_Remains[i].ref;
	for (int j = 0; j < sizeof(refs); j++)
	{
		int entity = EntRefToEntIndex(refs[j]);
		if (entity > MaxClients)
		{
			RemoveEntity(entity);
		}
	}
	g_iRemains--;
	if (i != g_iRemains)
	{
		g_Remains[i] = g_Remains[g_iRemains];
	}
}

/** Runs only while something is lying around. */
public Action Timer_ZombieDeath(Handle timer)
{
	float now = GetGameTime();
	for (int i = g_iRemains - 1; i >= 0; i--)
	{
		int entity = EntRefToEntIndex(g_Remains[i].ref);
		float age = now - g_Remains[i].born;
		float life = ZDEATH_SOURCE_LIFE;
		if (g_Remains[i].type == ZRemains_Headless)
		{
			life = ZDEATH_HEADLESS_LIFE;
		}
		else if (g_Remains[i].type == ZRemains_Part)
		{
			life = ZDEATH_PART_LIFE;
		}
		if (entity <= MaxClients || age >= life)
		{
			ZombieRemains_Drop(i);
			continue;
		}
		if (g_Remains[i].type == ZRemains_Source)
		{
			continue;
		}
		if (g_Remains[i].type == ZRemains_Headless)
		{
			float cycle = age / ZDEATH_ANIM_TIME;
			SetEntPropFloat(entity, Prop_Send, "m_flCycle", cycle < 0.99 ? cycle : 0.99);
		}
		if (life - age < ZDEATH_FADE)
		{
			int alpha = RoundToFloor(255.0 * (life - age) / ZDEATH_FADE);
			ZombieRemains_Fade(entity, alpha);
			ZombieRemains_Fade(EntRefToEntIndex(g_Remains[i].body), alpha);
			ZombieRemains_Fade(EntRefToEntIndex(g_Remains[i].flesh), alpha);
		}
	}
	ZombieRemains_LimitRagdolls();
	if (g_iRemains > 0 || g_iZRagdollMax != -1)
	{
		return Plugin_Continue;
	}
	g_hZTimer = null;
	return Plugin_Stop;
}

static void ZombieRemains_Fade(int entity, int alpha)
{
	if (entity > MaxClients)
	{
		SetEntityRenderMode(entity, RENDER_TRANSTEXTURE);
		SetEntityRenderColor(entity, 255, 255, 255, alpha);
	}
}

/** A worn model just became a ragdoll. */
void ZombieRemains_RagdollBorn()
{
	g_flZRagdoll[g_iZRagdollNext] = GetGameTime();
	g_iZRagdollNext = (g_iZRagdollNext + 1) % ZDEATH_MAX_RAGDOLLS;
	ZombieRemains_LimitRagdolls();
}

/**
 * A client ragdoll has no lifetime, only the replicated count g_ragdoll_maxcount:
 * a client fades the oldest ones above it. So the count follows how many are
 * still young, is 0 for two seconds after the last, then goes back.
 * (Player bodies are tf_ragdoll and do not use it.)
 */
static void ZombieRemains_LimitRagdolls()
{
	if (g_cvRagdollMax == null)
	{
		return;
	}
	float now = GetGameTime();
	int young = 0;
	bool recent = false;
	for (int i = 0; i < ZDEATH_MAX_RAGDOLLS; i++)
	{
		float age = now - g_flZRagdoll[i];
		if (age < ZDEATH_RAGDOLL_LIFE)
		{
			young++;
		}
		if (age < ZDEATH_RAGDOLL_LIFE + 2.0)
		{
			recent = true;
		}
	}
	if (!recent)
	{
		ZombieRemains_RestoreRagdollMax();
		return;
	}
	if (g_iZRagdollMax == -1)
	{
		g_iZRagdollMax = g_cvRagdollMax.IntValue;
	}
	if (g_cvRagdollMax.IntValue != young)
	{
		g_cvRagdollMax.SetInt(young, true, false);
	}
}

static void ZombieRemains_RestoreRagdollMax()
{
	if (g_iZRagdollMax != -1 && g_cvRagdollMax != null)
	{
		g_cvRagdollMax.SetInt(g_iZRagdollMax, true, false);
	}
	g_iZRagdollMax = -1;
}

/** Server ticks per second since the last call. */
static float ZombieRemains_TickRate()
{
	float now = GetEngineTime();
	int tick = GetGameTickCount();
	float rate = now > g_flZRateTime ? float(tick - g_iZRateTick) / (now - g_flZRateTime) : 0.0;
	g_flZRateTime = now;
	g_iZRateTick = tick;
	return rate;
}

/** The horde's cost, one log line: ticks per second in the show before it and in its first 20 s. */
void ZombieRemains_HordeAnnounced()
{
	ZombieRemains_TickRate();
}

void ZombieRemains_HordeSpawned(int count)
{
	g_flZRateBefore = ZombieRemains_TickRate();
	g_iZDeaths = 0;
	int hits, goops;
	ZombieBlood_TakeCounts(hits, goops); // start from zero
	CreateTimer(20.0, Timer_HordeTickRate, count, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_HordeTickRate(Handle timer, int count)
{
	int hits, goops;
	ZombieBlood_TakeCounts(hits, goops);
	LogMessage("Horde of %d: %.1f ticks/s before, %.1f in its first 20 s (%d killed, %d bodies or parts left, %d hits with blood or sparks, %d green goops dropped)",
		count, g_flZRateBefore, ZombieRemains_TickRate(), g_iZDeaths, g_iRemains, hits, goops);
	return Plugin_Stop;
}
