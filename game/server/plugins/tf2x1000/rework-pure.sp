// tf2x1000: the maths of rework.sp (titantf/Weapon-Multipliers#4). No engine calls, so
// tests/test-tf2x1000-rework.sp covers it.

/** Heads that count, as in TF2's own 15 health per head. */
#define REWORK_HEADS_MOST  4
/** Overheal stops at 1.5 times the most health, as in TF2. */
#define REWORK_OVERHEAL    1.5
/** Seconds that the own bleed lasts after a miss, as in TF2. */
#define REWORK_BLEED_OWN   5.0
/** Part of the Mmmph that a hit of the Phlogistinator gives. */
#define REWORK_MMMPH       0.3333

/**
 * Health that the heads of a sword add to the health it has in the weapon list. The first head counts as the listed
 * health, which the sword has from the start, so 5,000 in the list is 20,000 with four heads. None with Demoman boots on.
 */
stock float Rework_HeadHealth(float listed, int heads, bool boots)
{
	if (boots || listed <= 0.0 || heads < 2)
	{
		return 0.0;
	}
	return listed * float((heads > REWORK_HEADS_MOST ? REWORK_HEADS_MOST : heads) - 1);
}

/**
 * The bleed time for a hit at this map time. TF2 takes the length of a bleed for the time of its first tick, so a bleed
 * longer than the map is old does nothing until the map is that old.
 */
stock float Rework_BleedTime(float listed, float now, bool own)
{
	float time = own && listed > REWORK_BLEED_OWN ? REWORK_BLEED_OWN : listed;
	return time > now ? now : time;
}

/** The health after a heal that may go over the most health. Never less than it was. */
stock int Rework_Overheal(int health, int most, float heal)
{
	int cap = RoundToFloor(float(most) * REWORK_OVERHEAL);
	if (heal <= 0.0 || health >= cap)
	{
		return health;
	}
	return heal >= float(cap - health) ? cap : health + RoundToFloor(heal);
}

/** The Mmmph bar after a hit that took it from `before` to `after`. */
stock float Rework_Mmmph(float before, float after)
{
	return after > before ? before + (after - before) * REWORK_MMMPH : after;
}
