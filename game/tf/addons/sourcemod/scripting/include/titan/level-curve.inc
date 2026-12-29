// The career level curve, pure number logic (also run by the SourceMod tests).
// Mirror of the API's curve: packages/contracts/src/level-curve.ts and its
// tiers in packages/contracts/src/level-tiers.ts, whose test reads this table.
#if defined _titan_level_curve_included
 #endinput
#endif
#define _titan_level_curve_included

/**
 * From 25,000 XP on: first level, total XP where it starts, XP per level. A
 * level costs more from level 10,000 (#134).
 */
stock const int TITAN_LEVEL_TIERS[6][3] = {
	{ 25, 25000, 20000 },
	{ 10000, 199525000, 40000 },
	{ 12500, 299525000, 60000 },
	{ 15000, 449525000, 80000 },
	{ 17500, 649525000, 100000 },
	{ 20000, 899525000, 200000 }
};

/** Row of TITAN_LEVEL_TIERS for `xp` (0 below 25,000 XP too). */
stock int TitanLevel_Tier(int xp)
{
	int tier = sizeof(TITAN_LEVEL_TIERS) - 1;
	while (tier > 0 && xp < TITAN_LEVEL_TIERS[tier][1])
	{
		tier--;
	}
	return tier;
}

/** Level of `xp` (packages/contracts/src/level-curve.ts calculateLevel). */
stock int TitanLevel_FromXp(int xp)
{
	if (xp <= 25000)
	{
		int level = xp / 1000;
		return level < 1 ? 1 : level;
	}
	int tier = TitanLevel_Tier(xp);
	return TITAN_LEVEL_TIERS[tier][0] + (xp - TITAN_LEVEL_TIERS[tier][1]) / TITAN_LEVEL_TIERS[tier][2];
}

/** XP where `level` starts (packages/contracts/src/level-curve.ts xpForLevel). */
stock int TitanLevel_XpOf(int level)
{
	if (level <= 25)
	{
		return level <= 1 ? 0 : level * 1000;
	}
	int tier = sizeof(TITAN_LEVEL_TIERS) - 1;
	while (tier > 0 && level < TITAN_LEVEL_TIERS[tier][0])
	{
		tier--;
	}
	return TITAN_LEVEL_TIERS[tier][1] + (level - TITAN_LEVEL_TIERS[tier][0]) * TITAN_LEVEL_TIERS[tier][2];
}

/** XP inside the current level of `xp`, and the XP the whole level takes. */
stock void TitanLevel_Progress(int xp, int &current, int &span)
{
	if (xp <= 25000)
	{
		span = 1000;
		current = xp % span;
		return;
	}
	int tier = TitanLevel_Tier(xp);
	span = TITAN_LEVEL_TIERS[tier][2];
	current = (xp - TITAN_LEVEL_TIERS[tier][1]) % span;
}
