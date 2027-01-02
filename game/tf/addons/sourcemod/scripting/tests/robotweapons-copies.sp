// Tests of the wear of weapons in a player's Titan inventory
// (titan-robotweapons/copy-rules.sp, #1599): saving, repairs (#1658),
// reinforcing (#1844) and trades; lending is in robotweapons-lend.sp. Part of test-titan-robotweapons.sp.

/** The wear of a kept weapon (#1599): saved when it changed, broken once at zero. */
void Test_CopyWear()
{
	RobotWeaponCopy copy;
	RobotCopy_Open(copy, 1, 42, "", 900, 900, 0);
	AssertEq("new", RobotCopy_Left(copy, 42), 900);
	AssertEq("one shot", RobotCopy_Wear(copy, 42, 1), 899);
	AssertFalse("no id yet: nothing to save", RobotCopy_IsDue(copy));
	strcopy(copy.id, sizeof(RobotWeaponCopy::id), "id");
	AssertTrue("it wore, so it is saved", RobotCopy_IsDue(copy));
	copy.saved = copy.left;
	AssertFalse("saved once", RobotCopy_IsDue(copy));
	AssertFalse("not broken", RobotCopy_IsBroken(copy));
	AssertEq("never below zero", RobotCopy_Wear(copy, 42, 5000), 0);
	AssertTrue("broken", RobotCopy_IsBroken(copy));
	AssertTrue("the inventory hears it", RobotCopy_IsDue(copy));
	copy.saved = copy.left;
	AssertFalse("once", RobotCopy_IsDue(copy));

	RobotCopy_Open(copy, 2, 42, "id", 0, 400, 0);
	AssertFalse("a copy that loads is never broken", RobotCopy_IsBroken(copy));
}

void Test_CopyMerge()
{
	RobotWeaponCopy copy;
	RobotCopy_Open(copy, 1, 42, "id", 300, 900, 0);
	RobotCopy_Wear(copy, 42, 50);
	RobotCopy_Merge(copy, 300, 0);
	AssertEq("an old answer mends nothing", copy.left, 250);
	AssertTrue("and the wear is still to be saved", RobotCopy_IsDue(copy));
	RobotCopy_Merge(copy, 120, 0);
	AssertEq("worn on another server", copy.left, 120);
	AssertFalse("known already", RobotCopy_IsDue(copy));
}

/** A repair on titan.tf (#1658): its number counts, and nothing from before it does. */
void Test_CopyRepair()
{
	RobotWeaponCopy copy;
	RobotCopy_Open(copy, 1, 42, "id", 100, 900, 0);
	RobotCopy_Wear(copy, 42, 20);
	AssertTrue("repaired", RobotCopy_Merge(copy, 550, 1));
	AssertEq("less the wear not saved yet", RobotCopy_Left(copy, 42), 530);
	AssertTrue("which is still to be saved", RobotCopy_IsDue(copy));
	AssertEq("the one in another player's hands too", RobotCopy_Left(copy, 7), 530);
	AssertFalse("the same answer again", RobotCopy_Merge(copy, 550, 1));
	AssertEq("mends nothing", copy.left, 530);
	AssertFalse("an answer from before the repair", RobotCopy_Merge(copy, 90, 0));
	AssertEq("changes nothing", copy.left, 530);
	AssertEq("and is not what was saved", copy.saved, 550);

	RobotCopy_Open(copy, 2, 42, "id", 30, 900, 1);
	RobotCopy_Wear(copy, 42, 30);
	AssertTrue("it broke here", RobotCopy_IsBroken(copy));
	AssertTrue("after a repair on titan.tf", RobotCopy_Merge(copy, 480, 2));
	AssertFalse("whole again", RobotCopy_IsBroken(copy));
	AssertEq("with the repaired durability", copy.left, 480);
	AssertFalse("nothing to save", RobotCopy_IsDue(copy));

	RobotCopy_Trade(copy, 7, 480, 2);
	AssertFalse("the new owner has the repairs too", RobotCopy_Merge(copy, 480, 2));

	RobotCopy_Open(copy, 3, 42, "id", 0, 0, 0);
	AssertFalse("a Legend's is never repaired", RobotCopy_Merge(copy, 1, 1));
}

/** A Weapon Reinforcement Kit on titan.tf (#1844): more than full, and the extra wears off first. */
void Test_CopyReinforced()
{
	RobotWeaponCopy copy;
	RobotCopy_Open(copy, 1, 42, "id", 400, 400, 0);
	RobotCopy_Wear(copy, 42, 10);
	AssertTrue("reinforced", RobotCopy_Merge(copy, 600, 1));
	AssertEq("less the wear not saved yet", copy.left, 590);
	AssertEq("one shot takes the extra", RobotCopy_Wear(copy, 42, 1), 589);
	AssertEq("then the weapon's own", RobotCopy_Wear(copy, 42, 200), 389);
	AssertFalse("an answer from before the wear", RobotCopy_Merge(copy, 600, 1));
	AssertEq("does not bring the extra back", copy.left, 389);

	RobotCopy_Open(copy, 2, 42, "id", 600, 400, 1);
	AssertEq("the extra is there on the next map", copy.left, 600);
	AssertEq("and in another player's hands", RobotCopy_Wear(copy, 7, 1), 599);
	RobotCopy_Trade(copy, 7, 600, 1);
	AssertEq("and after a trade", RobotCopy_Left(copy, 7), 600);
	RobotCopy_Open(copy, 3, 42, "id", 5000, 400, 1);
	AssertEq("never more than twice full", copy.left, 800);
}

void Test_CopyTrade()
{
	RobotWeaponCopy copy;
	RobotCopy_Open(copy, 1, 42, "id", 300, 900, 0);
	RobotCopy_Wear(copy, 42, 300); // traded on the site, but still in the old owner's hands
	RobotCopy_Trade(copy, 7, 300, 0);
	AssertFalse("the old owner's break is not the new owner's", RobotCopy_IsBroken(copy));
	AssertFalse("nothing to save", RobotCopy_IsDue(copy));
	AssertEq("the new owner has what the inventory says", RobotCopy_Left(copy, 7), 300);
	AssertEq("the old owner's stays broken", RobotCopy_Left(copy, 42), 0);
	AssertEq("the new owner wears it", RobotCopy_Wear(copy, 7, 1), 299);
	AssertTrue("and that is saved", RobotCopy_IsDue(copy));
}

void Test_CopyLegend()
{
	RobotWeaponCopy copy;
	RobotCopy_Open(copy, 1, 42, "id", 0, 0, 0);
	RobotCopy_Wear(copy, 42, 5);
	AssertFalse("not broken", RobotCopy_IsBroken(copy));
	AssertFalse("nothing to save", RobotCopy_IsDue(copy));
}
