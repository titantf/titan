// titan-robotweapons: pure rules of the wear of weapons that are in a player's
// Titan inventory (#1599). A record per copy (copies.sp keeps them) says how
// much its owner has left and how much is left of the one another player
// fights with: a borrower wears down only what they hold, never the owner's
// copy. Wear only goes down, here and in the inventory. No game state here;
// tests in tests/test-titan-robotweapons.sp.

/** One copy in a Titan inventory, for as long as the map runs. */
enum struct RobotWeaponCopy
{
	/** This server's own number for it (never used twice), known before the inventory has given its id. */
	int serial;
	/** Its id in the inventory, "" until the site answered. */
	char id[32];
	/** Steam account whose inventory has it. */
	int account;
	/** Durability its owner has left; 0 = broken. */
	int left;
	/** Durability of the one another player fights with. */
	int lent;
	/** Durability the inventory was told last. */
	int saved;
	/** Durability when new; 0 = it never wears (a Legend's weapon). */
	int max;
}

/** A copy with `left` durability, that the inventory knows about. */
void RobotCopy_Open(RobotWeaponCopy copy, int serial, int account, const char[] id, int left, int max)
{
	copy.serial = serial;
	copy.account = account;
	strcopy(copy.id, sizeof(RobotWeaponCopy::id), id);
	copy.max = max > 0 ? max : 0;
	copy.left = copy.max > 0 ? RobotCopy_Clamp(left, 1, copy.max) : 0;
	copy.lent = copy.left;
	copy.saved = copy.left;
}

/** What `account` has left of it when they hold it. */
int RobotCopy_Left(const RobotWeaponCopy copy, int account)
{
	return account == copy.account || copy.left < copy.lent ? copy.left : copy.lent;
}

/** `account` used it: it wears by `amount`. Returns what they have left, 0 = it breaks for them. */
int RobotCopy_Wear(RobotWeaponCopy copy, int account, int amount)
{
	int left = RobotCopy_Clamp(RobotCopy_Left(copy, account) - amount, 0, copy.max);
	if (account == copy.account)
	{
		copy.left = left;
	}
	else
	{
		copy.lent = left;
	}
	return left;
}

/** The inventory says it has `left`: the lower number counts, so an old answer mends nothing. */
void RobotCopy_Merge(RobotWeaponCopy copy, int left)
{
	if (copy.max <= 0)
	{
		return;
	}
	copy.saved = RobotCopy_Clamp(left, 1, copy.max);
	if (copy.saved < copy.left)
	{
		copy.left = copy.saved;
	}
}

/** The inventory has to hear about its wear: it has an id and wore since the last time. */
bool RobotCopy_IsDue(const RobotWeaponCopy copy)
{
	return copy.max > 0 && copy.id[0] != '\0' && copy.left != copy.saved;
}

/** Its owner wore it out. */
bool RobotCopy_IsBroken(const RobotWeaponCopy copy)
{
	return copy.max > 0 && copy.left <= 0;
}

static int RobotCopy_Clamp(int value, int low, int high)
{
	return value < low ? low : (value > high ? high : value);
}
