// titan-missions: rules of the Defend the Fort team contract (#1290, sidequest-fort.sp)
// with no game state. Tested alone by tests/test-titan-missions-sq-fort.sp.
// Everything here is `stock`: the plugin and the test each use their own part.
// The health, the siege of the robots and the Sentry Buster's blast come from
// the retired MvM Defend the Fort run (#1142, titan-mvm/run-fort-pure.sp); the
// per-hit cap is the #1091 approach of the NPCs.

#define SQ_FORT_BASE 2500        // health with one defender
#define SQ_FORT_PER_HUMAN 500    // more for every defender
#define SQ_FORT_MOST 8000        // most before the damage factor
#define SQ_FORT_X1000 11.0       // x1000 weapons hit about 11 times as hard (+1000 percent damage)
#define SQ_FORT_REACH 220.0      // a robot this close hits it
#define SQ_FORT_SIGHT 900.0      // a robot this close that sees it shoots it
#define SQ_FORT_HIT_DPS 15.0     // damage a second of a robot in reach
#define SQ_FORT_SHOOT_DPS 2.0    // damage a second of a robot that shoots it
#define SQ_FORT_GIANT 4.0        // a giant counts as this many robots
#define SQ_FORT_TANK_REACH 400.0 // a wave Tank this close rams it
#define SQ_FORT_TANK_DPS 100.0
#define SQ_FORT_BUSTER_REACH 320.0 // a Sentry Buster blowing up this close
#define SQ_FORT_BUSTER_SHARE 0.2   // takes this share of its max health
#define SQ_FORT_HATCH_NEAR 160.0   // MvM: at least this far from the bomb hatch's middle
#define SQ_FORT_HATCH_CLEAR 96.0   // and this far past the hatch's edge
#define SQ_FORT_HATCH_RING 500.0   // at most this much farther out
#define SQ_FORT_HATCH_RISE 160.0   // at most this far above or below the hatch

// What a hit on a fort is (SideQuest_FortHitKind); the cap is found later, by SideQuest_FortHit.
#define SQ_FORT_HIT_COUNTS 0 // the other team's, in the fight
#define SQ_FORT_HIT_OWN 1    // the fort's own team's
#define SQ_FORT_HIT_SETUP 2  // the other team's, before the fight
#define SQ_FORT_HIT_NOBODY 3 // the world's or our NPCs'
#define SQ_FORT_HIT_CAP 4    // the fort lost the most it may in this second
#define SQ_FORT_HIT_KINDS 5

/** MvM: how far from the middle of a bomb hatch of half size `halfSize` the fort stands at least. */
stock float SideQuest_FortNear(float halfSize)
{
	float near = halfSize + SQ_FORT_HATCH_CLEAR;
	return near > SQ_FORT_HATCH_NEAR ? near : SQ_FORT_HATCH_NEAR;
}

/**
 * The fort's max health: SQ_FORT_BASE plus SQ_FORT_PER_HUMAN a defender (at
 * least one), at most SQ_FORT_MOST, times the damage factor (below 1 counts
 * as 1), so a server that hits harder needs as many hits as a stock one.
 */
stock int SideQuest_FortHealth(int defenders, float factor)
{
	int health = SQ_FORT_BASE + SQ_FORT_PER_HUMAN * (defenders > 1 ? defenders : 1);
	health = health > SQ_FORT_MOST ? SQ_FORT_MOST : health;
	return RoundToCeil(float(health) * (factor > 1.0 ? factor : 1.0));
}

/**
 * The damage factor: `setting` when above 0 (titan_sidequests_fort_damage),
 * else SQ_FORT_X1000 on an x1000 server times, on MvM, the robots' damage
 * multiplier `robots` (tf_populator_damage_multiplier) when above 1.
 */
stock float SideQuest_FortFactor(float setting, bool x1000, bool mvm, float robots)
{
	if (setting > 0.0)
	{
		return setting;
	}
	float factor = x1000 ? SQ_FORT_X1000 : 1.0;
	return mvm && robots > 1.0 ? factor * robots : factor;
}

/**
 * Damage one hit takes off: at most `hitCap` (a share) of `most`, and at
 * most `room`, what the per-second cap leaves (negative: no per-second cap).
 * Never below 0.
 */
stock int SideQuest_FortHit(float damage, int most, float hitCap, float room)
{
	float take = damage;
	if (hitCap > 0.0 && take > float(most) * hitCap)
	{
		take = float(most) * hitCap;
	}
	if (room >= 0.0 && take > room)
	{
		take = room;
	}
	return take > 0.0 ? RoundToCeil(take) : 0;
}

/** What a hit from team `source` (0 for the world) on `team`'s fort is; `live` once setup is over. */
stock int SideQuest_FortHitKind(int source, int team, bool live)
{
	if (source == team)
	{
		return SQ_FORT_HIT_OWN;
	}
	if (source < 2) // no team, or a spectator
	{
		return SQ_FORT_HIT_NOBODY;
	}
	return live ? SQ_FORT_HIT_COUNTS : SQ_FORT_HIT_SETUP;
}

/** The tenths of `most` a fort still has, rounded up: 10 whole, 0 down. */
stock int SideQuest_FortTenth(float health, int most)
{
	return most > 0 && health > 0.0 ? RoundToCeil(health * 10.0 / float(most)) : 0;
}

/** The health of the fort that has less left. */
stock float SideQuest_FortWeaker(float red, float blu)
{
	return red < blu ? red : blu;
}

/** A robot's weight in the siege: a giant counts SQ_FORT_GIANT. */
stock float SideQuest_FortWeight(bool giant)
{
	return giant ? SQ_FORT_GIANT : 1.0;
}

/**
 * Siege damage over `seconds`: `reach` robots (weighted) hitting it, `sight`
 * shooting it and `tanks` wave Tanks ramming it, times `factor` (below 1
 * counts as 1).
 */
stock float SideQuest_FortSiege(float reach, float sight, int tanks, float factor, float seconds)
{
	if (seconds <= 0.0)
	{
		return 0.0;
	}
	float dps = reach * SQ_FORT_HIT_DPS + sight * SQ_FORT_SHOOT_DPS + float(tanks > 0 ? tanks : 0) * SQ_FORT_TANK_DPS;
	return dps * seconds * (factor > 1.0 ? factor : 1.0);
}

/** What a Sentry Buster blowing up `distance` away takes off a fort of `most`. */
stock int SideQuest_FortBusterHit(float distance, int most)
{
	if (most <= 0 || distance > SQ_FORT_BUSTER_REACH)
	{
		return 0;
	}
	return RoundToCeil(float(most) * SQ_FORT_BUSTER_SHARE);
}

/** Lost `lost` of `most` in the alert window: at least `share` of it is heavy damage. */
stock bool SideQuest_FortHeavy(int lost, int most, float share)
{
	return most > 0 && lost > 0 && float(lost) >= float(most) * share;
}

/**
 * A look for the setup a fort starts in: 1 it is on (`ready`), 0 look again,
 * -1 no setup. Only MvM looks again, `left` more times: its setup comes some
 * seconds after a won wave.
 */
stock int SideQuest_FortSetupCheck(bool ready, bool mvm, int left)
{
	if (ready)
	{
		return 1;
	}
	return mvm && left > 0 ? 0 : -1;
}

/**
 * One fort's result: -1 down, 1 standing when the clock runs out (`timeUp`)
 * after the fight began (`live`), -1 when the clock ran out before it did,
 * 0 while it goes on.
 */
stock int SideQuest_FortResult(int health, bool timeUp, bool live)
{
	if (health <= 0)
	{
		return -1;
	}
	if (!timeUp)
	{
		return 0;
	}
	return live ? 1 : -1;
}
