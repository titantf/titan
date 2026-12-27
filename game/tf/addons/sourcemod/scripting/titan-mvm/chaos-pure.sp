// titan-mvm: the pure rules of Chaos mode (#693): the votes, the two effect
// pools, the stacking boosts and the timed pulses. No game state, so
// tests/test-titan-mvm-chaos.sp includes this file on its own.

// Effects the defenders vote on, 3 at a time; each can be picked once a mission.
#define CHAOS_RED_HASTE 0
#define CHAOS_RED_REGEN 1
#define CHAOS_RED_SKIN 2
#define CHAOS_RED_VAMPIRE 3
#define CHAOS_RED_CRITS 4
#define CHAOS_RED_UBER 5
#define CHAOS_RED_MINICRITS 6
#define CHAOS_RED_MARKED 7
#define CHAOS_RED_GRAVITY 8
#define CHAOS_RED_COUNT 9

// Effects the robots roll, one at a time; each once a mission.
#define CHAOS_BOT_HASTE 0
#define CHAOS_BOT_REGEN 1
#define CHAOS_BOT_IRONCLAD 2
#define CHAOS_BOT_VAMPIRE 3
#define CHAOS_BOT_KRITZ 4
#define CHAOS_BOT_UBER 5
#define CHAOS_BOT_HEXED 6
#define CHAOS_BOT_COUNT 7

// Once a team's pool is empty it gets this repeatable boost instead: +10% damage a stack.
#define CHAOS_BOOST_STEP 0.1
#define CHAOS_BOOST_MAX 10

#define CHAOS_PICKS 3

char g_sChaosRedNames[CHAOS_RED_COUNT][] = { "Haste", "Regeneration", "Thick Skin", "Vampire", "Crit Bursts", "Uber Pulse", "Mini-Crits", "Marked Robots", "Low Gravity" };
char g_sChaosRedInfo[CHAOS_RED_COUNT][] = {
	"you move faster",
	"you heal 3% health a second",
	"you take 25% less damage",
	"each robot hit heals 3% health",
	"5 s of crits every 20 s",
	"3 s of Uber every 30 s",
	"your shots always mini-crit",
	"your hits mark robots for 5 s",
	"you fall at half gravity"
};
char g_sChaosBotNames[CHAOS_BOT_COUNT][] = { "Haste", "Regenerating", "Ironclad", "Vampiric", "Kritz Bursts", "Uber Pulse", "Hexed" };
char g_sChaosBotInfo[CHAOS_BOT_COUNT][] = {
	"robots move faster",
	"robots heal 1% of their health a second",
	"robots take 20% less damage",
	"each hit on you heals the robot 1% of its health",
	"robots get 4 s of crits every 20 s",
	"robots get 2 s of Uber every 30 s",
	"you are Marked for Death for 3 s when a robot hits you"
};
#define CHAOS_RED_BOOST_NAME "Power Surge"
#define CHAOS_BOT_BOOST_NAME "Overclock"

/** Yes votes of a yes/no vote: item 0 is "yes"; `votes` are the winner's, `total` all cast. */
stock int Chaos_YesVotes(int winner, int votes, int total)
{
	return winner == 0 ? votes : total - votes;
}

/** More than `needed` (a share) of every defender who could vote said yes; not voting is a no. */
stock bool Chaos_VotePasses(int yes, int voters, float needed)
{
	return voters > 0 && float(yes) / float(voters) > needed;
}

/** Effects still in a pool: `taken` has a bit for each one picked already. */
stock int Chaos_PoolLeft(int taken, int count)
{
	int left;
	for (int i = 0; i < count; i++)
	{
		left += (taken & (1 << i)) == 0 ? 1 : 0;
	}
	return left;
}

/** The `n`th effect (from 0) still in a pool, -1 past the end. */
stock int Chaos_PoolNth(int taken, int count, int n)
{
	for (int i = 0; i < count; i++)
	{
		if ((taken & (1 << i)) == 0 && n-- == 0)
		{
			return i;
		}
	}
	return -1;
}

/** Damage factor of `stacks` boosts (Power Surge, Overclock), at most CHAOS_BOOST_MAX. */
stock float Chaos_BoostFactor(int stacks)
{
	if (stacks < 0)
	{
		stacks = 0;
	}
	return 1.0 + CHAOS_BOOST_STEP * float(stacks < CHAOS_BOOST_MAX ? stacks : CHAOS_BOOST_MAX);
}

/** Health after healing `share` of `maxHealth` (at least 1), never above the max and never down. */
stock int Chaos_Heal(int health, int maxHealth, float share)
{
	if (health <= 0 || health >= maxHealth)
	{
		return health;
	}
	int amount = RoundToNearest(float(maxHealth) * share);
	amount = amount < 1 ? 1 : amount;
	return health + amount > maxHealth ? maxHealth : health + amount;
}

/** A timed pulse (crits, Uber) fires on this second of an effect's life: every `every` seconds. */
stock bool Chaos_PulseNow(int seconds, int every)
{
	return every > 0 && seconds > 0 && seconds % every == 0;
}

/** A new round of effects is due: every `cycle` seconds of wave time. */
stock bool Chaos_CycleDue(int waveSeconds, int cycle)
{
	return cycle > 0 && waveSeconds > 0 && waveSeconds % cycle == 0;
}
