// titan-legends: the health a legend robot fights with, what the pool loses
// for it, and the health and size of one forced spawn.
// A robot has two numbers: its health (the HUD, the boss bar, the fight) and
// its pool points (scale.sp, capped by the pool): what a kill takes from the
// legend's pool. They are the same number except on x1000, where the robot
// has titan_legends_scale_x1000 times its points as health (#1464), and for a
// spawn with a health of its own (#1081). Then each hit is reported as the
// points it stands for (at most 150, SpawnOpts_PoolCredit), and the kill's
// `remaining` is the rest (SpawnOpts_Remaining), so a kill always takes
// exactly the pool points.
// Forced spawns (#1081, sm_spawnlegend <legend> [health] [size], admin.sp):
// the options only change that spawn's gameplay: `health` as its health and
// `size` as its model scale (SetModelScale, so the hull grows with it;
// clamped to 0.5..3.0). A spawn with its own health is not rescaled when
// humans join or leave (Scale_Tick). The options wait for the legend they
// were given for (the neutral bot joins a moment later) and expire after
// LEGENDS_OPTS_TTL seconds or at the map change. State is per robot client,
// so several legends at once each keep their own.

#define LEGENDS_OPTS_TTL       30.0
#define LEGENDS_OPTS_SCALE_MIN 0.5
#define LEGENDS_OPTS_SCALE_MAX 3.0

/* The options of the next spawn of legend s_sPendingId (health 0 / scale 0.0 = default). */
static char s_sPendingId[32];
static int s_iPendingHealth;
static float s_fPendingScale;
static float s_fPendingAt;

/* Per legend robot: its pool points, its health, and whether an admin gave that health. */
static int s_iPoolMax[MAXPLAYERS + 1];
static int s_iPlayMax[MAXPLAYERS + 1];
static bool s_bFixed[MAXPLAYERS + 1];
static float s_fScale[MAXPLAYERS + 1];
/** Pool points its scored hits took so far (SpawnOpts_PoolCredit). */
static int s_iPoolTaken[MAXPLAYERS + 1];

/** Health argument: a whole number 1..LEGENDS_ROBOT_MAX, or 0 / "-" for the default; -1 when not valid. */
int SpawnOpts_ParseHealth(const char[] arg)
{
	if (StrEqual(arg, "-"))
	{
		return 0;
	}
	int value;
	if (StringToIntEx(arg, value) != strlen(arg) || value < 0 || value > LEGENDS_ROBOT_MAX)
	{
		return -1;
	}
	return value;
}

/** Size argument: a model scale clamped to 0.5..3.0, or 0 / "-" for the default; -1.0 when not a number. */
float SpawnOpts_ParseScale(const char[] arg)
{
	if (StrEqual(arg, "-"))
	{
		return 0.0;
	}
	float value;
	if (arg[0] == '\0' || StringToFloatEx(arg, value) != strlen(arg) || value < 0.0)
	{
		return -1.0;
	}
	if (value == 0.0)
	{
		return 0.0;
	}
	if (value < LEGENDS_OPTS_SCALE_MIN)
	{
		return LEGENDS_OPTS_SCALE_MIN;
	}
	return value > LEGENDS_OPTS_SCALE_MAX ? LEGENDS_OPTS_SCALE_MAX : value;
}

/** A number argument of sm_spawnlegend (health or size), not a legend name. */
bool SpawnOpts_IsNumber(const char[] arg)
{
	if (StrEqual(arg, "-"))
	{
		return true;
	}
	float value;
	return arg[0] != '\0' && StringToFloatEx(arg, value) == strlen(arg);
}

/** The next spawn of `legendId` takes these options (0 = default); cleared with ("", 0, 0.0). */
void SpawnOpts_SetNext(const char[] legendId, int health, float scale)
{
	strcopy(s_sPendingId, sizeof(s_sPendingId), legendId);
	s_iPendingHealth = health;
	s_fPendingScale = scale;
	s_fPendingAt = GetEngineTime();
}

void SpawnOpts_Reset()
{
	SpawnOpts_SetNext("", 0, 0.0);
}

/**
 * Spawn_Promote: the health `client` fights with as `legend`, worth
 * `poolHealth` pool points (Scale_SpawnHealth): `playHealth`
 * (Scale_PlayHealth), or the pending option given for this legend.
 */
int SpawnOpts_Health(int client, const Legend legend, int poolHealth, int playHealth)
{
	s_iPoolMax[client] = poolHealth;
	s_iPlayMax[client] = playHealth;
	s_bFixed[client] = false;
	s_fScale[client] = 0.0;
	s_iPoolTaken[client] = 0;
	if (s_sPendingId[0] != '\0' && StrEqual(s_sPendingId, legend.id)
		&& GetEngineTime() - s_fPendingAt <= LEGENDS_OPTS_TTL)
	{
		if (s_iPendingHealth > 0)
		{
			s_iPlayMax[client] = s_iPendingHealth;
			s_bFixed[client] = true;
		}
		s_fScale[client] = s_fPendingScale;
	}
	SpawnOpts_Reset();
	return s_iPlayMax[client];
}

/** Spawn_Promote: the model scale of `client`, its option or `fallback` (the default size). */
float SpawnOpts_Scale(int client, float fallback)
{
	return s_fScale[client] > 0.0 ? s_fScale[client] : fallback;
}

/** The legend robot `client` has its own health: no rescale for the humans (Scale_Tick). */
bool SpawnOpts_HealthFixed(int client)
{
	return s_bFixed[client];
}

/** The pool points of the legend robot `client`: what its kill takes from the pool, the most one player's loot counts. */
int SpawnOpts_PoolMax(int client)
{
	return s_iPoolMax[client];
}

/** Scale_Tick: other pool points and health for the humans now; what the hits took keeps its share. */
void SpawnOpts_Rescale(int client, int poolHealth, int playHealth)
{
	if (s_iPoolMax[client] > 0)
	{
		s_iPoolTaken[client] = RoundToFloor(float(s_iPoolTaken[client]) * float(poolHealth) / float(s_iPoolMax[client]) + 0.5);
	}
	s_iPoolMax[client] = poolHealth;
	s_iPlayMax[client] = playHealth;
}

/** The robot's health is not its pool points (x1000, or an admin's own health). */
static bool SpawnOpts_Converts(int client)
{
	return s_iPlayMax[client] > 0 && s_iPoolMax[client] > 0 && s_iPlayMax[client] != s_iPoolMax[client];
}

/**
 * Fight_OnTakeDamage: the pool points of a hit on `client` at `health` that
 * takes `dealt` of it: `credited` (the capped hit) when health and points are
 * the same, else the points it stands for, at most LEGENDS_HIT_CAP (the rest
 * of a kill goes in `remaining`, SpawnOpts_Remaining).
 */
int SpawnOpts_PoolCredit(int client, int health, int dealt, int credited)
{
	int points = credited;
	if (SpawnOpts_Converts(client))
	{
		points = Legends_PoolHit(health, dealt, s_iPlayMax[client], s_iPoolMax[client]);
		int left = s_iPoolMax[client] - s_iPoolTaken[client];
		if (points > left)
		{
			points = left < 0 ? 0 : left;
		}
	}
	s_iPoolTaken[client] += points;
	return points;
}

/**
 * Fight_Killed: `remaining` of the kill of `client`: the pool points no scored
 * hit took. On a normal server with no health of its own the robot's health
 * no hit took (`remaining`, Legends_Remaining); there every hit scores whole.
 */
int SpawnOpts_Remaining(int client, int remaining)
{
	if (!g_bRobotServer && !SpawnOpts_Converts(client))
	{
		return remaining;
	}
	int left = s_iPoolMax[client] - s_iPoolTaken[client];
	return left < 0 ? 0 : left;
}
