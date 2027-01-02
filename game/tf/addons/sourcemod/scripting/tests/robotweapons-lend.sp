// Tests of lending (titan-robotweapons/copy-rules.sp and pure.sp, #7016): a weapon
// out of a player's Titan inventory that they drop stays theirs. There is one of it,
// its wear counts once, and it is theirs again whatever the other player does.
// Part of test-titan-robotweapons.sp.

/** A weapon out of the inventory of Steam account 42, as the loadout puts it in their hands. */
static void Lend_Fill(RobotWeaponItem item, int max)
{
	item.here = true;
	item.defindex = 205;
	item.keptBy = 42;
	item.copy = 1;
	item.maxDurability = max;
	item.durability = max;
}

/** Whose it is. */
void Test_LendWhose()
{
	AssertFalse("your own weapon", RobotCopy_IsBorrowed(42, 42));
	AssertTrue("another player's", RobotCopy_IsBorrowed(42, 7));
	AssertFalse("in no inventory: who takes it keeps it", RobotCopy_IsBorrowed(0, 7));
}

/** Dropped, taken, dropped and taken back: one weapon at each step, and always the owner's. */
void Test_LendOne()
{
	RobotWeaponItem owner, ground, other;
	Lend_Fill(owner, 900);
	AssertTrue("the owner drops it", RobotWeapon_Move(owner, ground));
	AssertFalse("nothing in the owner's hands", owner.here);
	AssertFalse("not a second one from the same hands", RobotWeapon_Move(owner, other));
	AssertTrue("a teammate takes it", RobotWeapon_Move(ground, other));
	AssertFalse("nothing on the ground", ground.here);
	AssertFalse("nobody else finds it there", RobotWeapon_Move(ground, owner));
	AssertTrue("the teammate only has it on loan", RobotCopy_IsBorrowed(other.keptBy, 7));
	AssertTrue("the teammate drops it", RobotWeapon_Move(other, ground));
	AssertTrue("the owner takes it back", RobotWeapon_Move(ground, owner));
	AssertFalse("it is the owner's own again", RobotCopy_IsBorrowed(owner.keptBy, 42));
	AssertEq("the same record", owner.copy, 1);
	AssertTrue("one of it", owner.here && !ground.here && !other.here);
}

/** A weapon that never wears (a Legend's) is one thing too: no durability does not mean no weapon. */
void Test_LendLegend()
{
	RobotWeaponItem owner, ground, other;
	Lend_Fill(owner, 0);
	AssertTrue("dropped", RobotWeapon_Move(owner, ground));
	AssertFalse("gone from the hands", owner.here);
	AssertTrue("taken", RobotWeapon_Move(ground, other));
	AssertFalse("gone from the ground", ground.here);
	AssertTrue("in the other's hands", other.here);
}

/** The wear of the borrower is the owner's, counted once, and never breaks the weapon. */
void Test_LendWear()
{
	RobotWeaponCopy copy;
	RobotCopy_Open(copy, 1, 42, "id", 300, 900, 0);
	RobotCopy_Wear(copy, 42, 50);
	AssertEq("lent out as worn as it was", RobotCopy_Left(copy, 7), 250);
	AssertEq("the borrower wears it", RobotCopy_Wear(copy, 7, 100), 150);
	AssertEq("once, for the owner too", RobotCopy_Left(copy, 42), 150);
	AssertEq("the next one starts there", RobotCopy_Left(copy, 8), 150);
	AssertTrue("the inventory hears it", RobotCopy_IsDue(copy));
	AssertEq("used up: back to its owner", RobotCopy_Wear(copy, 7, 900), 0);
	AssertEq("with something left", RobotCopy_Left(copy, 42), 1);
	AssertFalse("not broken", RobotCopy_IsBroken(copy));
	AssertEq("nobody else gets a shot out of it", RobotCopy_Wear(copy, 8, 1), 0);
	AssertFalse("still not broken", RobotCopy_IsBroken(copy));
	AssertEq("only its owner wears it out", RobotCopy_Wear(copy, 42, 1), 0);
	AssertTrue("then it is", RobotCopy_IsBroken(copy));
}

/** Sold while the former owner held it, then dropped by the new one: one durability again. */
void Test_LendAfterTrade()
{
	RobotWeaponCopy copy;
	RobotCopy_Open(copy, 1, 42, "id", 300, 900, 0);
	RobotCopy_Trade(copy, 7, 300, 0);
	AssertEq("the former owner wears their own", RobotCopy_Wear(copy, 42, 100), 200);
	AssertEq("not the new owner's", RobotCopy_Left(copy, 7), 300);
	RobotCopy_Lend(copy);
	AssertEq("lent out by the new owner", RobotCopy_Left(copy, 42), 300);
	AssertEq("and worn", RobotCopy_Wear(copy, 42, 10), 290);
	AssertEq("for both", RobotCopy_Left(copy, 7), 290);
}

/** The site hears again and again that it is out, well before its 10 minutes are over. */
void Test_LendLease()
{
	AssertTrue("at once", RobotCopy_IsLeaseDue(0.0, 100.0));
	AssertFalse("not every second", RobotCopy_IsLeaseDue(100.0, 101.0));
	AssertFalse("not before its time", RobotCopy_IsLeaseDue(100.0, 99.0 + ROBOTCOPY_LEASE_RENEW));
	AssertTrue("then again", RobotCopy_IsLeaseDue(100.0, 100.0 + ROBOTCOPY_LEASE_RENEW));
	AssertTrue("a new map starts the clock again", RobotCopy_IsLeaseDue(900.0, 5.0));
	AssertTrue("two reports can be missed", ROBOTCOPY_LEASE_RENEW * 2.0 < 600.0);
}
