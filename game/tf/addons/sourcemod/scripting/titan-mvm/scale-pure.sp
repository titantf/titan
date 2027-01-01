// titan-mvm: the pure part of the robot scaling (#615, #1073), no game state: the cut for a
// number of defenders, which robots of a wave stay, the most alive at once, the wave bar entries
// that may be cut, the SpawnCount of a popfile line and a tank's health on x1000 (#1464).
// Included before scale.sp by titan-mvm.sp and by tests/test-titan-mvm.sp. Needs <sourcemod>.

/** Defenders a mission is made for: fewer cut the robots, more add health. */
#define SCALE_BASE 6
/** The biggest group of a mission whose file cannot be read: more than any server has places. */
#define SCALE_LEAST_UNKNOWN 1000
/** No cut goes under a tenth. Only titan_mvm_scale_x1000_cut can take more than three quarters (#1517). */
#define SCALE_MIN 0.1
/** Most health a scaled tank gets. */
#define SCALE_TANK_MAX 100000000.0
/** Most health of a Machine Attacks tank per defender (#1698): 15,000,000 for 8. */
#define SCALE_TANK_EACH 1875000.0
/** Share of a tank's way in which the team shoots it (#1698). */
#define SCALE_TANK_SHARE 0.6

// Flags of a wave bar entry (tf_objective_resource m_nMannVsMachineWaveClassFlags).
#define MVM_CLASS_FLAG_NORMAL (1 << 0)
#define MVM_CLASS_FLAG_SUPPORT (1 << 1)
#define MVM_CLASS_FLAG_MISSION (1 << 2)
#define MVM_CLASS_FLAG_MINIBOSS (1 << 3)
#define MVM_CLASS_FLAG_ALWAYSCRIT (1 << 4)
#define MVM_CLASS_FLAG_SUPPORT_LIMITED (1 << 5)

/** 1 minus `percent` for each defender below 6, never under 0.1; 1.0 at 6 or more and with nobody. */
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

/**
 * Health of a robot with `base` in its mission at x1000 (#1855): times `factor` up to `from` health,
 * only `share` percent of the factor for what is above, never under the mission's own health there.
 * A factor of 1 or less, or a `from` of 0, counts for the whole robot.
 */
int Scale_BigHealth(float base, float factor, float from, float share)
{
	float health = base * factor;
	if (factor > 1.0 && from > 0.0 && base > from)
	{
		float rest = factor * share / 100.0;
		if (rest < 1.0)
		{
			rest = 1.0;
		}
		health = from * factor + (base - from) * (rest > factor ? factor : rest);
	}
	return health < 1.0 ? 1 : RoundToNearest(health);
}

/**
 * Robot health for `players` on Attack on Teufort maps with x1000 (#6343): the first `free` players change nothing, each
 * one after them adds `percent` percent times the mission's difficulty factor `tier`.
 */
float Scale_TeamHealth(int players, int free, float percent, float tier)
{
	return players <= free ? 1.0 : 1.0 + float(players - free) * percent * tier / 100.0;
}

/**
 * Health there of a robot with `base` in its mission: times `factor` up to `from` health. A stronger one keeps its own
 * health until a robot of `from` health would have more, so a boss is never harder than a small team is used to.
 */
int Scale_BossHealth(float base, float factor, float from)
{
	if (factor <= 1.0 || from <= 0.0 || base <= from)
	{
		return RoundToNearest(base * factor);
	}
	return RoundToNearest(from * factor > base ? from * factor : base);
}

/** Damage per second on tanks from `damage` in `seconds`; a shorter fight counts as 10 seconds. */
float Scale_TankRate(float damage, int seconds)
{
	return damage / float(seconds < 10 ? 10 : seconds);
}

/**
 * Most health of a Machine Attacks tank (#1698): SCALE_TANK_EACH per defender, and no more than a
 * team that does `rate` damage per second takes off in SCALE_TANK_SHARE of the `seconds` on its way
 * next to `others` health of other tanks (always a fifth of it). A `rate` or `seconds` of 0 is not known.
 */
int Scale_TankLimit(int defenders, float rate, float seconds, float others)
{
	float limit = SCALE_TANK_EACH * float(defenders < 1 ? 1 : defenders);
	if (rate > 0.0 && seconds > 0.0)
	{
		float team = rate * seconds * SCALE_TANK_SHARE;
		float left = team - others;
		if (left < team / 5.0)
		{
			left = team / 5.0;
		}
		if (left < limit)
		{
			limit = left;
		}
	}
	return limit < 1.0 ? 1 : RoundToNearest(limit);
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
 * The server's own limit of robots alive at once after something else set it to `value`. A mission
 * with a RobotLimit puts back the value it found when it ends, and that can be a cut made here for
 * few defenders. Kept as the server's own, it stalled every wave with a bigger group (#2084). So
 * less than TF2's default (`normal`) never counts; a mission's own lower limit is lost with it.
 */
int Scale_OwnLimit(int value, int normal)
{
	return value > 0 && value < normal ? normal : value;
}

/** Places for robots on a server with `slots` places, `players` of them for players: never under TF2's own `normal` (#2195). */
int Scale_RobotPlaces(int slots, int players, int normal)
{
	return slots - players > normal ? slots - players : normal;
}

/**
 * A mission's own limit (`base`, RobotLimit) without the players' places: no more than `places`, but
 * `least` when a group needs more to fit (#2084). Never over `base`. When nobody knows the groups
 * (SCALE_LEAST_UNKNOWN), the players' places stay free: 32 robots on 32 places let nobody in (#5834).
 */
int Scale_RoomLimit(int base, int places, int least)
{
	int most = places > least || least >= SCALE_LEAST_UNKNOWN ? places : least;
	return most < base ? most : base;
}

/**
 * Most robots alive at once (tf_mvm_max_invaders): `base` times the cut, rounded up, never under
 * `least` (one more than the mission's biggest SpawnCount, plus the support and mission robots alive,
 * so every group still fits and the wave cannot stall, #2084), never over `base`.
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

/**
 * Does robot health grow with the defenders' upgrade spend (#139)? `mode` is titan_mvm_scale_progress: 0 never, 2 on
 * every MvM map, 1 on Machine Attacks maps (`ma`), with x1000 when its own setting says so (`x1000Progress`), and
 * while the extended upgrades are on (`extended`, #1640).
 */
bool Scale_ProgressRuns(int mode, bool ma, bool x1000, bool x1000Progress, bool extended)
{
	if (mode != 1)
	{
		return mode == 2;
	}
	return ma || (x1000 ? x1000Progress : extended);
}

/** May robots of a wave bar entry with these flags be cut? Plain robots only: no giants, tanks, support or mission robots. */
bool Scale_CanCut(int flags)
{
	int keep = MVM_CLASS_FLAG_SUPPORT | MVM_CLASS_FLAG_MISSION | MVM_CLASS_FLAG_MINIBOSS | MVM_CLASS_FLAG_SUPPORT_LIMITED;
	return (flags & MVM_CLASS_FLAG_NORMAL) != 0 && (flags & keep) == 0;
}

/** Does TF2 replace robots of a wave bar entry with these flags when they die? Killing them frees no place for a group (#2084). */
bool Scale_ComesBack(int flags)
{
	return (flags & (MVM_CLASS_FLAG_SUPPORT | MVM_CLASS_FLAG_MISSION | MVM_CLASS_FLAG_SUPPORT_LIMITED)) != 0;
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

/** Credits still in upgrades after `given` came back: never under 0 (a refund also gives what a mission starts with). */
int Scale_SpentAfter(int spent, int given)
{
	return given >= spent ? 0 : spent - given;
}

/** No cash was seen yet. Any amount may be real: after a lost wave a player can be below 0 for a moment (Fast mode). */
#define SCALE_NO_CASH -2147483647

/** Credits spent since the last look: the drop from `last` to `cash`, 0 when there was no last look. */
int Scale_Drop(int last, int cash)
{
	return last == SCALE_NO_CASH || last <= cash ? 0 : last - cash;
}

/** What was spent at TF2's checkpoint, after a refund left `spent`: only a full refund changes the checkpoint. */
int Scale_CheckpointAfter(int checkpoint, int spent, bool full)
{
	return full && checkpoint > spent ? spent : checkpoint;
}
