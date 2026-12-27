// titan-tf2loadout: the rules of the random loadout event (#212): which weapon
// is next, what stays of a player's health and ammo, and the modes it does not
// run in. No game state here; tests in tests/tf2loadout-random.sp. The
// weapons to draw from are in random_data.sp.

/** Seconds one set of weapons lasts. */
#define RAND_PERIOD 60
/** Seconds before a change that chat names the next weapons. */
#define RAND_NOTICE 10
/** The last seconds of the countdown on the screen. */
#define RAND_COUNT 5
/** Classes by TFClassType, 0 unused. */
#define RAND_CLASSES 10
/** Numbers in a row of g_iRandWeapons. */
#define RAND_COLUMNS 3
/** The Gunslinger: an Engineer keeps it, as another wrench takes their mini-sentry. */
#define RAND_GUNSLINGER 142

/** More modes than those of titan/loadout-off: the weapons are fixed, bought or upgraded there. */
static const char s_sRandOffModes[][] = { "attack-on-teufort", "bowling", "mann-vs-mann" };

bool Rand_IsOffMode(const char[] mode)
{
	for (int i = 0; i < sizeof(s_sRandOffModes); i++)
	{
		if (StrEqual(mode, s_sRandOffModes[i]))
		{
			return true;
		}
	}
	return Pvp_IsOffMode(mode);
}

int Rand_Count()
{
	return sizeof(g_iRandWeapons) / RAND_COLUMNS;
}

/** Weapons of this class and slot, `except` left out. */
static int Rand_Choices(int classType, int slot, int except)
{
	int found = 0;
	for (int i = 0; i < Rand_Count(); i++)
	{
		int row = i * RAND_COLUMNS;
		if (g_iRandWeapons[row] == classType && g_iRandWeapons[row + 1] == slot && g_iRandWeapons[row + 2] != except)
		{
			found++;
		}
	}
	return found;
}

/**
 * The next weapon of a class and slot, never the one they have `now`; 0 for a
 * slot this class has no weapons in. `roll`: any number from 0.
 */
int Rand_Pick(int classType, int slot, int now, int roll)
{
	int choices = Rand_Choices(classType, slot, now);
	if (choices == 0)
	{
		return 0;
	}
	int left = roll % choices;
	for (int i = 0; i < Rand_Count(); i++)
	{
		int row = i * RAND_COLUMNS;
		if (g_iRandWeapons[row] != classType || g_iRandWeapons[row + 1] != slot || g_iRandWeapons[row + 2] == now)
		{
			continue;
		}
		if (left-- == 0)
		{
			return g_iRandWeapons[row + 2];
		}
	}
	return 0;
}

/** The weapon's name for chat, "" for one that is not in the table. */
void Rand_Name(int defindex, char[] name, int maxlen)
{
	name[0] = '\0';
	for (int i = 0; i < Rand_Count(); i++)
	{
		if (g_iRandWeapons[i * RAND_COLUMNS + 2] == defindex)
		{
			strcopy(name, maxlen, g_sRandNames[i]);
			return;
		}
	}
}

/** What a weapon slot is in the site's loadouts, for Tf2L_GivesIn. */
Tf2Slot Rand_SlotKind(int slot)
{
	switch (slot)
	{
		case 0: return Tf2Slot_Primary;
		case 1: return Tf2Slot_Secondary;
		case 2: return Tf2Slot_Melee;
		case 4: return Tf2Slot_Pda2;
	}
	return Tf2Slot_None;
}

/** The same share of ammo as before: they had `have` of `most`, and can carry `mostNow` now. */
int Rand_Share(int have, int most, int mostNow)
{
	if (have <= 0 || mostNow <= 0)
	{
		return 0;
	}
	if (most <= 0 || have >= most)
	{
		return mostNow;
	}
	return RoundToCeil(float(have) / float(most) * float(mostNow));
}

/**
 * The health to give a player who had `was` of `most` before the change and has
 * `now` of `mostNow`: the same share, less what they lost since. `capped`: TF2
 * gave them their items in between, so more health than before is not theirs.
 */
int Rand_Health(int was, int most, int now, int mostNow, bool capped)
{
	int base = capped && now > was ? was : now;
	if (most > 0 && mostNow > 0 && most != mostNow)
	{
		base += RoundToNearest(float(was) * float(mostNow) / float(most)) - was;
	}
	return base < 1 ? 1 : base;
}
