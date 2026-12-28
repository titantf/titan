// titan-mvm: the pure part of the buffs for leftover cash (#2006), no game state: what is for sale, prices,
// limits and strengths. Included before buffs.sp and by tests/test-titan-mvm-buffs.sp. Needs <sourcemod>.

#define BUFFS_DAMAGE 0        // for the buyer, until the wave ends
#define BUFFS_RESIST 1
#define BUFFS_RELOAD 2
#define BUFFS_SPEED 3
#define BUFFS_REGEN 4
#define BUFFS_SELF 5          // how many of those
#define BUFFS_TEAM_SPEED 5    // for the team, at once and short
#define BUFFS_TEAM_HEAL 6
#define BUFFS_TEAM_RESPAWN 7
#define BUFFS_TEAM_CRITS 8
#define BUFFS_TEAM_UBER 9
#define BUFFS_REPAIR 10       // the buyer's own buildings
#define BUFFS_COUNT 11

#define BUFFS_TEAM_WAIT 45.0  // seconds between two team buffs
#define BUFFS_POT_SECONDS 60.0
#define BUFFS_REGEN_PERCENT 2.0

// First price and limit per wave. The issue asks for prices well above the station's; the price doubles with
// each buy of the same thing in a wave.
static const int s_iBuffPrice[BUFFS_COUNT] = { 3000, 2500, 2000, 1500, 1500, 3000, 4000, 4000, 8000, 10000, 1500 };
static const int s_iBuffLimit[BUFFS_COUNT] = { 3, 3, 3, 2, 3, 3, 3, 3, 3, 3, 4 };
static const float s_fBuffSeconds[BUFFS_COUNT] = { 0.0, 0.0, 0.0, 0.0, 0.0, 12.0, 0.0, 0.0, 8.0, 6.0, 0.0 };

// What a player types after !buffs, and how the menu and chat call it.
static const char s_sBuffKey[BUFFS_COUNT][] =
{
	"damage", "resist", "reload", "speed", "regen", "teamspeed", "heal", "respawn", "crits", "uber", "repair"
};
static const char s_sBuffName[BUFFS_COUNT][] =
{
	"Damage +15%", "Damage taken -10%", "Reload 15% faster", "Move speed +10%", "Heal 2% a second",
	"Speed for 12 s", "Full health + ammo", "Respawn everyone", "Crits for 8 s", "Uber for 6 s", "Repair buildings"
};

stock bool Buffs_IsItem(int item)
{
	return item >= 0 && item < BUFFS_COUNT;
}

stock bool Buffs_IsTeam(int item)
{
	return item >= BUFFS_TEAM_SPEED && item <= BUFFS_TEAM_UBER;
}

/** How often it can be bought in a wave: a team buff by the whole team together. */
stock int Buffs_Limit(int item)
{
	return Buffs_IsItem(item) ? s_iBuffLimit[item] : 0;
}

/** The price after `bought` buys in this wave, 0 when there is nothing left to buy. */
stock int Buffs_Price(int item, int bought)
{
	return bought >= 0 && bought < Buffs_Limit(item) ? s_iBuffPrice[item] << bought : 0;
}

stock float Buffs_Seconds(int item)
{
	return Buffs_IsItem(item) ? s_fBuffSeconds[item] : 0.0;
}

stock void Buffs_Name(int item, char[] out, int maxlen)
{
	strcopy(out, maxlen, Buffs_IsItem(item) ? s_sBuffName[item] : "");
}

/** The item a player typed, -1 for none. */
stock int Buffs_Find(const char[] key)
{
	for (int item = 0; item < BUFFS_COUNT; item++)
	{
		if (StrEqual(key, s_sBuffKey[item], false))
		{
			return item;
		}
	}
	return -1;
}

/** The damage a player deals, times this. */
stock float Buffs_DamageOut(int level)
{
	return 1.0 + 0.15 * float(level);
}

/** The damage a player takes, times this. */
stock float Buffs_DamageIn(int level)
{
	return 1.0 - 0.1 * float(level);
}

/** The reload time, times this. */
stock float Buffs_ReloadTime(int level)
{
	return 1.0 - 0.15 * float(level);
}

stock float Buffs_MoveSpeed(int level)
{
	return 1.0 + 0.1 * float(level);
}

/** Percent of the player's max health each second. */
stock float Buffs_Regen(int level)
{
	return BUFFS_REGEN_PERCENT * float(level);
}

/** What goes into the pot: never more than the player has or than is missing. */
stock int Buffs_Pledge(int amount, int cash, int already, int missing)
{
	int most = cash - already < missing ? cash - already : missing;
	int pledge = amount < most ? amount : most;
	return pledge > 0 ? pledge : 0;
}

#define BUFFS_KEEP_LEAST 0.1 // a shorter rest is not worth giving back

/** When a boost of `seconds` given now ends, next to one that lasts until `until`: the longer one counts, as in TF2. */
stock float Buffs_KeepUntil(float until, float now, float seconds)
{
	return now + seconds > until ? now + seconds : until;
}

/** Seconds of a boost to give back when something ended it at `now`, 0.0 for none. */
stock float Buffs_KeepLeft(float until, float now)
{
	return until - now >= BUFFS_KEEP_LEAST ? until - now : 0.0;
}

/** Whole seconds left, rounded up, 0 when it is over. */
stock int Buffs_Left(float until, float now)
{
	return until > now ? RoundToCeil(until - now) : 0;
}
