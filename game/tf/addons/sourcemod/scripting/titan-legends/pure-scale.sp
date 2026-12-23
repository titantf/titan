// titan-legends: the pure part of scaling and the neutral legend (#862, #1052),
// no game state: the mode a legend fights in, the spawn interval and health
// rescale for the live humans (the robot health itself is in pure.sp), the
// health it fights with on x1000 and what a hit then takes from the pool
// (#1464), the robots' side, and the neutral legend's rules.
// Included right after pure.sp by titan-legends.sp and by
// tests/test-titan-legends.sp. Needs <sourcemod>, <titan/difficulty> and pure.sp first.

/**
 * The mode a legend fights in: the MvM difficulty (the first five are the
 * TitanTier_* of <titan/difficulty>, in its order), Attack on Teufort or a
 * normal server.
 */
enum
{
	LegendMode_Normal = 0,
	LegendMode_Intermediate,
	LegendMode_Advanced,
	LegendMode_Expert,
	LegendMode_666,
	LegendMode_Aot,
	LegendMode_Pub,
	LegendMode_Count
}

/** Server log names of each mode: the kind of server, then the MvM difficulty. */
static const char g_sLegendModeKinds[][] = { "mvm", "mvm", "mvm", "mvm", "mvm", "aot", "normal" };
static const char g_sLegendModeDifficulty[][] = { "normal", "intermediate", "advanced", "expert", "666", "none", "none" };

/** "mvm", "aot" or "normal" for a LegendMode_* value (the server log line). */
void Legends_ModeKind(int mode, char[] out, int maxlen)
{
	if (mode < 0 || mode >= LegendMode_Count)
	{
		mode = LegendMode_Pub;
	}
	strcopy(out, maxlen, g_sLegendModeKinds[mode]);
}

/** The MvM difficulty of a LegendMode_* value, "none" outside MvM. */
void Legends_ModeDifficulty(int mode, char[] out, int maxlen)
{
	if (mode < 0 || mode >= LegendMode_Count)
	{
		mode = LegendMode_Pub;
	}
	strcopy(out, maxlen, g_sLegendModeDifficulty[mode]);
}

/**
 * Seconds between legends (#910's one-wave interval, a normal server's
 * cadence) for the humans in the fight (#1052): `base` / (1 + perHuman x the
 * humans past the first), never under `minimum` (unless `base` is) and never
 * over `base`. A base of 0 or less (off) stays as it is.
 */
float Legends_ScaledInterval(float base, int humans, float perHuman, int humanCap, float minimum)
{
	if (base <= 0.0)
	{
		return base;
	}
	if (humanCap >= 0 && humans > humanCap)
	{
		humans = humanCap;
	}
	int extra = humans > 1 ? humans - 1 : 0;
	if (perHuman < 0.0)
	{
		perHuman = 0.0;
	}
	float interval = base / (1.0 + perHuman * float(extra));
	if (interval < minimum)
	{
		interval = minimum;
	}
	return interval > base ? base : interval;
}

/**
 * The legend's health when its robot health changes mid-fight (a human joined
 * or left, #1052): the same fraction of the new maximum, from 1 to `newMax`.
 */
int Legends_RescaleHealth(int health, int oldMax, int newMax)
{
	if (newMax < 1)
	{
		return 1;
	}
	if (oldMax < 1)
	{
		return newMax;
	}
	int scaled = RoundToFloor(float(health) * float(newMax) / float(oldMax) + 0.5);
	if (scaled > newMax)
	{
		scaled = newMax;
	}
	return scaled < 1 ? 1 : scaled;
}

/* ------------------------------ x1000 (#1464) --------------------------------- */

// With TF2x1000 the players deal many times the usual damage, so the robot
// fights with more health than the pool loses for it. The pool loses the
// robot's health of any other server (the pool's points); each hit takes its
// share of them, still at most LEGENDS_HIT_CAP.

/**
 * How many times its pool points a legend robot has as health on x1000:
 * `base` for one human plus `perExtra` for each one more, humans up to
 * `humanCap`. Never under 1.
 */
float Legends_X1000Factor(int humans, float base, float perExtra, int humanCap)
{
	if (humanCap >= 0 && humans > humanCap)
	{
		humans = humanCap;
	}
	int extra = humans > 1 ? humans - 1 : 0;
	float factor = base + (perExtra > 0.0 ? perExtra : 0.0) * float(extra);
	return factor < 1.0 ? 1.0 : factor;
}

/** The health a robot worth `poolHealth` points fights with at `factor`: at least 1, at most LEGENDS_ROBOT_MAX. */
int Legends_PlayHealth(int poolHealth, float factor)
{
	if (factor <= 1.0)
	{
		return Legends_RobotHealth(poolHealth, LEGENDS_ROBOT_MAX);
	}
	float health = float(poolHealth) * factor;
	if (health >= float(LEGENDS_ROBOT_MAX))
	{
		return LEGENDS_ROBOT_MAX;
	}
	return Legends_RobotHealth(RoundToFloor(health + 0.5), LEGENDS_ROBOT_MAX);
}

/** The pool points `health` of a robot of `playMax` health and `poolMax` points stands for. */
int Legends_PoolPoints(int health, int playMax, int poolMax)
{
	if (health <= 0 || playMax <= 0 || poolMax <= 0)
	{
		return 0;
	}
	if (health >= playMax)
	{
		return poolMax;
	}
	return RoundToFloor(float(health) * float(poolMax) / float(playMax) + 0.5);
}

/**
 * The pool points of a hit that took `dealt` of a robot's `health`: the share
 * between its points before and after, so small hits add up without a loss,
 * at most LEGENDS_HIT_CAP.
 */
int Legends_PoolHit(int health, int dealt, int playMax, int poolMax)
{
	int points = Legends_PoolPoints(health, playMax, poolMax) - Legends_PoolPoints(health - dealt, playMax, poolMax);
	int cap = RoundFloat(LEGENDS_HIT_CAP);
	if (points > cap)
	{
		points = cap;
	}
	return points < 0 ? 0 : points;
}

/* ----------------------------- sides (#862) ----------------------------------- */

/**
 * The side (2 RED, 3 BLU) the legend joins on a robot server (#862): the
 * robots' side, the one with no humans. Machine Attacks and Attack on Teufort's
 * defend mode keep the humans on RED, so the robots are BLU; when the humans
 * play BLU on Attack on Teufort the robots are RED. With humans on both sides
 * it stays BLU.
 */
int Legends_RobotSide(int redHumans, int bluHumans)
{
	return bluHumans > 0 && redHumans == 0 ? 2 : 3;
}

/** The other team of RED (2) or BLU (3). */
int Legends_OtherTeam(int team)
{
	return team == 2 ? 3 : 2;
}

/**
 * While a neutral legend is out the server turns friendly fire on (#862) so
 * both teams can hurt it; this says which hits stay blocked: a hit between two
 * players or buildings of the same team (2 or 3), not to oneself, with no
 * legend on either end.
 */
bool Legends_NeutralBlocks(int attackerTeam, int victimTeam, bool legendInvolved, bool self)
{
	return !self && !legendInvolved && attackerTeam >= 2 && attackerTeam == victimTeam;
}

/**
 * The side a neutral legend fights on next (#862), so it hunts both teams
 * fairly: it turns on the team of the nearest player it sees
 * (`nearestTeam`, 0 when it sees none) and, seeing nobody, it changes sides
 * after `maxSide` seconds. Never sooner than `minGap` seconds after the last
 * change (`sinceChange`).
 */
int Legends_NeutralSide(int team, int nearestTeam, float sinceChange, float minGap, float maxSide)
{
	if (sinceChange < minGap)
	{
		return team;
	}
	if (nearestTeam >= 2)
	{
		return nearestTeam == team ? Legends_OtherTeam(team) : team;
	}
	return sinceChange >= maxSide ? Legends_OtherTeam(team) : team;
}

/** The team a neutral legend's bot joins (#862): the one with fewer players, RED on a tie. */
int Legends_NeutralStartTeam(int redPlayers, int bluPlayers)
{
	return bluPlayers < redPlayers ? 3 : 2;
}

/**
 * A normal server's next neutral legend is due (#862): none out, the cadence
 * on (`interval` above 0), at least `minHumans` humans, and `interval`
 * seconds since the last one left (or since the map started).
 */
bool Legends_NormalDue(float sinceLast, float interval, int humans, int minHumans, bool bossOut)
{
	return !bossOut && interval > 0.0 && humans >= minHumans && sinceLast >= interval;
}

/** The tf_bot_add class name of a TFClassType value, "" for an unknown class. */
void Legends_BotClassName(int classType, char[] out, int maxlen)
{
	switch (classType)
	{
		case 1: strcopy(out, maxlen, "scout");
		case 2: strcopy(out, maxlen, "sniper");
		case 3: strcopy(out, maxlen, "soldier");
		case 4: strcopy(out, maxlen, "demoman");
		case 5: strcopy(out, maxlen, "medic");
		case 6: strcopy(out, maxlen, "heavyweapons");
		case 7: strcopy(out, maxlen, "pyro");
		case 8: strcopy(out, maxlen, "spy");
		case 9: strcopy(out, maxlen, "engineer");
		default: strcopy(out, maxlen, "");
	}
}
