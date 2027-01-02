// Part of test-titan-robotweapons.sp: one found weapon per slot (#1682,
// titan/found-weapon-rules).

void Test_FoundSlots()
{
	AssertTrue("primary", TitanFound_IsSlot(0));
	AssertTrue("secondary", TitanFound_IsSlot(1));
	AssertTrue("melee", TitanFound_IsSlot(2));
	AssertFalse("a construction tool or disguise kit", TitanFound_IsSlot(3));
	AssertFalse("no slot", TitanFound_IsSlot(-1));
	AssertEq("no slot has no bit", TitanFound_SlotBit(-1), 0);
	AssertEq("three slots, three bits", TitanFound_SlotBit(0) | TitanFound_SlotBit(1) | TitanFound_SlotBit(2), 7);
}

void Test_FoundPlaces()
{
	bool used[(MAXPLAYERS + 1) * TITAN_FOUND_SLOTS];
	int shared = 0;
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
		{
			int at = TitanFound_At(client, slot);
			shared += used[at] ? 1 : 0;
			used[at] = true;
		}
	}
	AssertEq("no slot of any player shares a place", shared, 0);

	// A primary in the hands, then a melee, then another melee: only the melee moves.
	RobotWeaponItem held[2 * TITAN_FOUND_SLOTS], melee, other, ground;
	held[TitanFound_At(1, 0)].here = true;
	held[TitanFound_At(1, 0)].maxDurability = 400;
	held[TitanFound_At(1, 0)].defindex = 205;
	melee.here = true;
	melee.maxDurability = 400;
	melee.defindex = 264;
	melee.slot = 2;
	other.here = true;
	other.maxDurability = 900;
	other.defindex = 1071;
	other.slot = 2;
	AssertTrue("the melee fits next to the primary", RobotWeapon_Move(melee, held[TitanFound_At(1, melee.slot)]));
	AssertFalse("a second melee does not", RobotWeapon_Move(other, held[TitanFound_At(1, other.slot)]));
	AssertTrue("the first one goes to the ground", RobotWeapon_Move(held[TitanFound_At(1, other.slot)], ground));
	AssertTrue("then it does", RobotWeapon_Move(other, held[TitanFound_At(1, other.slot)]));
	AssertEq("the primary stayed", held[TitanFound_At(1, 0)].defindex, 205);
	AssertEq("the new melee is in the hands", held[TitanFound_At(1, 2)].defindex, 1071);
	AssertEq("the old one is on the ground", ground.defindex, 264);
}

void Test_FoundPair()
{
	int primary = TitanFound_SlotBit(0), secondary = TitanFound_SlotBit(1), melee = TitanFound_SlotBit(2);
	AssertTrue("melee taken next to a primary", TitanFound_IsPair(primary | melee, 2));
	AssertTrue("primary taken next to a melee", TitanFound_IsPair(primary | melee, 0));
	AssertTrue("all three", TitanFound_IsPair(primary | secondary | melee, 2));
	AssertFalse("a secondary taken later says it no second time", TitanFound_IsPair(primary | secondary | melee, 1));
	AssertFalse("primary alone", TitanFound_IsPair(primary, 0));
	AssertFalse("primary and secondary", TitanFound_IsPair(primary | secondary, 0));
	AssertFalse("secondary and melee", TitanFound_IsPair(secondary | melee, 2));
}
