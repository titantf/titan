// Farm perks: names, prices and sums (titantf/titan#1754). No game calls, so tests/test-farm-perks.sp can
// run them. The prices are shown only: the website charges, from packages/game-contract domains/farm-perks.ts,
// and scripts/game/farm-perks.test.ts keeps the two equal.

/** Perks, in the order of the website: the place is the bit in the mask. */
enum
{
	FarmPerk_Rate = 0,
	FarmPerk_Ammo,
	FarmPerk_God,
	FarmPerk_Crit,
	FarmPerk_Speed,
	FarmPerk_Teleport,
	FarmPerk_Count
};

#define FARM_POOL_ALL   0 // time for all perks together; the time of perk p is at p + 1
#define FARM_POOLS      7
#define FARM_ALL_PERKS  63
#define FARM_GEMS       100
#define FARM_GEMS_ALL   200
#define FARM_WARN       300 // seconds left at the warning
#define FARM_RATE_FIRST 5

stock const char g_sFarmPoolIds[FARM_POOLS][] = { "all", "fire_rate", "ammo", "god", "crit", "speed", "teleport" };
stock const char g_sFarmPoolNames[FARM_POOLS][] = {
	"All perks", "Rate of fire", "Infinite ammo", "God mode", "Always crit", "Speed", "Teleport"
};
stock const char g_sFarmPoolTexts[FARM_POOLS][] = {
	"Every perk at once, for the price of two.",
	"Fire and reload up to 10 times faster.",
	"No ammo use and no reload.",
	"Nothing can hurt you while you farm.",
	"Every hit is a crit.",
	"Run faster with every class.",
	"!farmspot takes you to the targets."
};
/** Rates of fire a player can pick. */
stock const int g_iFarmRates[] = { 2, 3, 5, 7, 10 };
/** Minutes on sale. */
stock const int g_iFarmMinutes[] = { 10, 30, 60, 600 };

/** Gems for `minutes` of a pool. */
stock int Farm_Cost(int pool, int minutes)
{
	return minutes * (pool == FARM_POOL_ALL ? FARM_GEMS_ALL : FARM_GEMS);
}

/** The next rate of fire in the list; from the last one back to the first. */
stock int Farm_NextRate(int rate)
{
	for (int i = 0; i < sizeof(g_iFarmRates); i++)
	{
		if (g_iFarmRates[i] > rate)
		{
			return g_iFarmRates[i];
		}
	}
	return g_iFarmRates[0];
}

/** What a perk does to its attribute: `value` while it works, 1.0 (off) once after that, 0.0 = not ours, leave it (#3249). */
stock float Farm_Effect(int perk, int before, int active, float value)
{
	if (active & (1 << perk))
	{
		return value;
	}
	return (before & (1 << perk)) ? 1.0 : 0.0;
}

/** The perks that work now: switched on, and Titan+ or time left for it. */
stock int Farm_Active(int mask, bool plus, const int left[FARM_POOLS])
{
	if (plus || left[FARM_POOL_ALL] > 0)
	{
		return mask & FARM_ALL_PERKS;
	}
	int active = 0;
	for (int perk = 0; perk < FarmPerk_Count; perk++)
	{
		if ((mask & (1 << perk)) && left[perk + 1] > 0)
		{
			active |= 1 << perk;
		}
	}
	return active;
}

/**
 * The times that run down while `active` works, as bits of pools. Time for all perks goes first, and while
 * there is some the time of a single perk stands still. Nothing runs down with Titan+.
 */
stock int Farm_Running(int active, bool plus, const int left[FARM_POOLS])
{
	if (plus || active == 0)
	{
		return 0;
	}
	return left[FARM_POOL_ALL] > 0 ? 1 << FARM_POOL_ALL : active << 1;
}

/** The running pool that ends first, or -1. */
stock int Farm_FirstToEnd(int running, const int left[FARM_POOLS])
{
	int first = -1;
	for (int pool = 0; pool < FARM_POOLS; pool++)
	{
		if ((running & (1 << pool)) && (first == -1 || left[pool] < left[first]))
		{
			first = pool;
		}
	}
	return first;
}

/** "All perks 9:05" / "God mode 1:02:09" */
stock void Farm_Clock(int seconds, char[] out, int maxlen)
{
	if (seconds >= 3600)
	{
		Format(out, maxlen, "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60);
	}
	else
	{
		Format(out, maxlen, "%d:%02d", seconds / 60, seconds % 60);
	}
}

/** The time on the page of a pool: time for all perks runs first, a perk's own time after it (#4035). */
stock void Farm_LeftText(int pool, const int left[FARM_POOLS], char[] out, int maxlen)
{
	char clock[16];
	Farm_Clock(left[pool], clock, sizeof(clock));
	if (pool == FARM_POOL_ALL || left[FARM_POOL_ALL] <= 0)
	{
		Format(out, maxlen, "Time left: %s", clock);
		return;
	}
	char all[16];
	Farm_Clock(left[FARM_POOL_ALL], all, sizeof(all));
	Format(out, maxlen, "%s: %s left", g_sFarmPoolNames[FARM_POOL_ALL], all);
	if (left[pool] > 0)
	{
		Format(out, maxlen, "%s, then %s", out, clock);
	}
}

/** The small line on the screen; empty when no perk works. */
stock void Farm_Line(int active, bool plus, const int left[FARM_POOLS], char[] out, int maxlen)
{
	out[0] = '\0';
	if (active == 0)
	{
		return;
	}
	if (plus)
	{
		strcopy(out, maxlen, "Farm perks on (Titan+)");
		return;
	}
	int pool = Farm_FirstToEnd(Farm_Running(active, plus, left), left);
	if (pool == -1)
	{
		return;
	}
	char clock[16];
	Farm_Clock(left[pool], clock, sizeof(clock));
	Format(out, maxlen, "%s: %s left", g_sFarmPoolNames[pool], clock);
}

/**
 * The team our own target belongs on (0 = RED, 1 = BLU): the one without an AFK player on its spot. When neither
 * has one, the opponent of the team with more players who play; as many on both: it stays.
 */
stock int Farm_TargetTeam(int current, const int standing[2], const int playing[2])
{
	bool redFree = standing[0] == 0, bluFree = standing[1] == 0;
	if (redFree != bluFree)
	{
		return redFree ? 0 : 1;
	}
	if (redFree && playing[0] != playing[1])
	{
		return playing[0] > playing[1] ? 1 : 0;
	}
	return current < 0 ? 0 : current;
}

/** What there is to shoot now, and whether it counts for a strange weapon: shown before a purchase. */
stock void Farm_TargetText(int players, bool ours, char[] out, int maxlen)
{
	if (players > 0)
	{
		Format(out, maxlen, "Targets now: %d player%s\nStrange weapons count them", players, players == 1 ? "" : "s");
	}
	else
	{
		strcopy(out, maxlen, ours ? "Target now: our own account\nStrange weapons count it" : "No target right now\nStrange weapons ignore bots");
	}
}

/** "10 minutes" / "1 hour" / "10 hours" */
stock void Farm_MinutesText(int minutes, char[] out, int maxlen)
{
	if (minutes >= 60 && minutes % 60 == 0)
	{
		Format(out, maxlen, "%d hour%s", minutes / 60, minutes == 60 ? "" : "s");
	}
	else
	{
		Format(out, maxlen, "%d minute%s", minutes, minutes == 1 ? "" : "s");
	}
}
