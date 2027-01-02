// titan-robotweapons: pure rules of the wear of weapons that are in a player's
// Titan inventory (#1599). A record per copy (copies.sp keeps them) says how
// much is left of it. A player who borrows it (#7016) wears the owner's copy, but
// never to the end: with 1 left it goes back to its owner. Only one that was sold
// while the former owner fights with it counts for the two apart: what they
// do with it never wears the new owner's. Wear only goes down, here and in the inventory, until its owner repairs
// it on titan.tf (#1658) or gives it more than a new one has (#1844): the
// inventory counts both as repairs of the copy, so an answer or a report from
// before the last one changes nothing. No game state here; tests in
// tests/robotweapons-copies.sp.

/** The site hears this often that a copy is out on the server (#7016). */
#define ROBOTCOPY_LEASE_RENEW 240.0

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
	/** It was traded while the former owner had it in game: theirs wears by itself (`lent`). */
	bool apart;
	int lent;
	/** Durability the inventory was told last. */
	int saved;
	/** Durability when new; 0 = it never wears (a Legend's weapon). */
	int max;
	/** How often it was repaired on titan.tf, as far as this server knows. */
	int repairs;
}

/** A copy with `left` durability, that the inventory knows about. */
void RobotCopy_Open(RobotWeaponCopy copy, int serial, int account, const char[] id, int left, int max, int repairs)
{
	copy.serial = serial;
	copy.account = account;
	strcopy(copy.id, sizeof(RobotWeaponCopy::id), id);
	copy.max = max > 0 ? max : 0;
	copy.left = copy.max > 0 ? RobotCopy_Clamp(left, 1, RobotWeapon_Most(copy.max)) : 0;
	copy.apart = false;
	copy.lent = copy.left;
	copy.saved = copy.left;
	copy.repairs = repairs;
}

/** What `account` has left of it when they hold it. */
int RobotCopy_Left(const RobotWeaponCopy copy, int account)
{
	return account == copy.account || !copy.apart || copy.left < copy.lent ? copy.left : copy.lent;
}

/** Its owner lets another player use it: one copy, one durability. */
void RobotCopy_Lend(RobotWeaponCopy copy)
{
	copy.apart = false;
}

/**
 * `account` used it: it wears by `amount`. Returns what they have left, 0 = it
 * breaks for its owner, or has to go back to them from a borrower: nobody breaks
 * the weapon of another player.
 */
int RobotCopy_Wear(RobotWeaponCopy copy, int account, int amount)
{
	int left = RobotCopy_Clamp(RobotCopy_Left(copy, account) - amount, 0, RobotWeapon_Most(copy.max));
	if (account == copy.account)
	{
		copy.left = left;
	}
	else if (!copy.apart)
	{
		copy.left = left > 1 ? left : 1;
		return left > 1 ? left : 0;
	}
	else
	{
		copy.lent = left;
	}
	return left;
}

/**
 * The inventory says it has `left`, after `repairs` repairs. No repair since:
 * the lower number counts, so an old answer mends nothing. True when it was
 * repaired: that number counts for everyone, less the wear the inventory had
 * not heard of yet. One that broke here after the repair on titan.tf is whole
 * again.
 */
bool RobotCopy_Merge(RobotWeaponCopy copy, int left, int repairs)
{
	if (copy.max <= 0 || repairs < copy.repairs)
	{
		return false;
	}
	if (repairs > copy.repairs)
	{
		int unsaved = copy.left > 0 && copy.saved > copy.left ? copy.saved - copy.left : 0;
		copy.repairs = repairs;
		copy.saved = RobotCopy_Clamp(left, 1, RobotWeapon_Most(copy.max));
		copy.left = RobotCopy_Clamp(copy.saved - unsaved, 1, RobotWeapon_Most(copy.max));
		copy.lent = copy.left;
		return true;
	}
	copy.saved = RobotCopy_Clamp(left, 1, RobotWeapon_Most(copy.max));
	if (copy.saved < copy.left)
	{
		copy.left = copy.saved;
	}
	return false;
}

/**
 * `account` owns it now, with `left` in the inventory after `repairs` repairs. What the one before did
 * with it after the trade is theirs alone: it never wears or breaks the new
 * owner's copy.
 */
void RobotCopy_Trade(RobotWeaponCopy copy, int account, int left, int repairs)
{
	copy.lent = RobotCopy_Left(copy, copy.account);
	copy.apart = true;
	copy.account = account;
	copy.left = copy.max > 0 ? RobotCopy_Clamp(left, 1, RobotWeapon_Most(copy.max)) : 0;
	copy.saved = copy.left;
	copy.repairs = repairs;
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

/** `holder` uses a weapon out of the inventory of `owner` (Steam accounts, 0 = nobody's). */
bool RobotCopy_IsBorrowed(int owner, int holder)
{
	return owner != 0 && owner != holder;
}

/** The site has to hear (again) that the copy is out on the server: what it hears counts for 10 minutes. `told` is when it did last, 0.0 = never. */
bool RobotCopy_IsLeaseDue(float told, float now)
{
	return told <= 0.0 || now - told >= ROBOTCOPY_LEASE_RENEW || now < told;
}

static int RobotCopy_Clamp(int value, int low, int high)
{
	return value < low ? low : (value > high ? high : value);
}
