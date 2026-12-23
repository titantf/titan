// titan-mvm: the pure part of the robot scaling (#615, #1073), no game state: the cut for a
// number of defenders, which robots of a wave stay, the most alive at once, the wave bar entries
// that may be cut, the SpawnCount of a popfile line and a tank's health on x1000 (#1464).
// Included before scale.sp by titan-mvm.sp and by tests/test-titan-mvm.sp. Needs <sourcemod>.

/** Defenders a mission is made for: fewer cut the robots, more add health. */
#define SCALE_BASE 6
/** No cut goes under a quarter. */
#define SCALE_MIN 0.25
/** Most health a scaled tank gets. */
#define SCALE_TANK_MAX 100000000.0

// Flags of a wave bar entry (tf_objective_resource m_nMannVsMachineWaveClassFlags).
#define MVM_CLASS_FLAG_NORMAL (1 << 0)
#define MVM_CLASS_FLAG_SUPPORT (1 << 1)
#define MVM_CLASS_FLAG_MISSION (1 << 2)
#define MVM_CLASS_FLAG_MINIBOSS (1 << 3)
#define MVM_CLASS_FLAG_ALWAYSCRIT (1 << 4)
#define MVM_CLASS_FLAG_SUPPORT_LIMITED (1 << 5)

/** 1 minus `percent` for each defender below 6, never under 0.25; 1.0 at 6 or more and with nobody. */
float Scale_Cut(int defenders, float percent)
{
	if (defenders <= 0 || defenders >= SCALE_BASE)
	{
		return 1.0;
	}
	float value = 1.0 - (SCALE_BASE - defenders) * percent / 100.0;
	return value < SCALE_MIN ? SCALE_MIN : value;
}

/** 1 plus `percent` for each defender above 6; 1.0 at 6 or fewer. */
float Scale_Extra(int defenders, float percent)
{
	return defenders <= SCALE_BASE ? 1.0 : 1.0 + (defenders - SCALE_BASE) * percent / 100.0;
}

/** A difficulty's damage factor from its health factor: half of what it adds (x1.5 health, x1.25 damage). */
float Scale_TierDamage(float health)
{
	return 1.0 + (health - 1.0) / 2.0;
}

/** Health of a tank with `base` in its mission: times the robots' multiplier and the tank factor. */
int Scale_TankHealth(float base, float multiplier, float tank)
{
	float health = base * multiplier * tank;
	if (health < 1.0)
	{
		return 1;
	}
	return health > SCALE_TANK_MAX ? RoundToNearest(SCALE_TANK_MAX) : RoundToNearest(health);
}

/** `health` of `oldMax` as the same share of `newMax`, at least 1. */
int Scale_KeepShare(int health, int oldMax, int newMax)
{
	if (oldMax <= 0 || health >= oldMax)
	{
		return newMax;
	}
	int kept = RoundToNearest(float(health) / float(oldMax) * float(newMax));
	return kept < 1 ? 1 : kept;
}

/** Whole percent of a wave's plain robots that spawn for `defenders` (25 to 100). */
int Scale_KeepPercent(int defenders, float percent)
{
	int keep = RoundToNearest(Scale_Cut(defenders, percent) * 100.0);
	if (keep < 25)
	{
		return 25;
	}
	return keep > 100 ? 100 : keep;
}

/** Robots that stay of `total` at `keep` percent, rounded up: one of each kind always stays. */
int Scale_Kept(int total, int keep)
{
	if (total <= 0)
	{
		return 0;
	}
	if (keep >= 100)
	{
		return total;
	}
	return (total * keep + 99) / 100;
}

/**
 * Does the robot spawned `index`-th (from 0) of `total` stay? The cut is spread over the wave
 * (the first stays, then every other one at 50%), and a robot past `total` always stays.
 * Over 0 .. total - 1 exactly Scale_Kept(total, keep) stay.
 */
bool Scale_Keeps(int index, int total, int keep)
{
	if (index < 0 || index >= total || keep >= 100)
	{
		return true;
	}
	return Scale_Kept(index + 1, keep) > Scale_Kept(index, keep);
}

/**
 * Robots of one kind that stay over the whole wave: the `kept` that stayed of the first `spawned`,
 * plus the ones Scale_Keeps keeps of the rest at `keep` percent now. At the wave start (nothing
 * spawned) Scale_Kept(total, keep); when the percent rises mid-wave only the rest follows it.
 */
int Scale_KindStay(int total, int spawned, int kept, int keep)
{
	if (spawned > total)
	{
		spawned = total;
	}
	if (spawned < 0)
	{
		spawned = 0;
	}
	return kept + Scale_Kept(total, keep) - Scale_Kept(spawned, keep);
}

/**
 * Most robots alive at once (tf_mvm_max_invaders): `base` times the cut, rounded up, never under
 * `least` (one more than the mission's biggest SpawnCount, so every group still fits and the
 * wave cannot stall), never over `base`.
 */
int Scale_AliveCap(int base, int defenders, float percent, int least)
{
	if (base <= 0)
	{
		return base;
	}
	int cap = RoundToCeil(base * Scale_Cut(defenders, percent));
	if (cap < least)
	{
		cap = least;
	}
	if (cap > base)
	{
		cap = base;
	}
	return cap < 1 ? 1 : cap;
}

/** May robots of a wave bar entry with these flags be cut? Plain robots only: no giants, tanks, support or mission robots. */
bool Scale_CanCut(int flags)
{
	int keep = MVM_CLASS_FLAG_SUPPORT | MVM_CLASS_FLAG_MISSION | MVM_CLASS_FLAG_MINIBOSS | MVM_CLASS_FLAG_SUPPORT_LIMITED;
	return (flags & MVM_CLASS_FLAG_NORMAL) != 0 && (flags & keep) == 0;
}

/** The number of a popfile "SpawnCount" line (quotes and a // comment allowed), 0 for any other line. */
int Scale_SpawnCountOf(const char[] line)
{
	char text[256];
	strcopy(text, sizeof(text), line);
	int comment = StrContains(text, "//");
	if (comment != -1)
	{
		text[comment] = '\0';
	}
	TrimString(text);
	if (text[0] == '\0')
	{
		return 0;
	}
	char key[32];
	int next = BreakString(text, key, sizeof(key));
	if (next == -1 || !StrEqual(key, "SpawnCount", false))
	{
		return 0;
	}
	char value[16];
	BreakString(text[next], value, sizeof(value));
	int count = StringToInt(value);
	return count > 0 ? count : 0;
}
