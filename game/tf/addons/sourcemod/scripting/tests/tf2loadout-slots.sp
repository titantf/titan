// titan-tf2loadout/slots_pure.sp: random slots (titantf/titan#2285). Part of
// test-titan-tf2loadout.sp.

/* What the filter of these tests lets through, by number. */
static bool s_bFits[64];

public bool Slots_TestFits(int index, any data)
{
	return s_bFits[index + data];
}

static void Slots_Let(int from, int to, bool fits)
{
	for (int i = from; i <= to; i++)
	{
		s_bFits[i] = fits;
	}
}

/** Every slot has its own number. */
public void Test_RandomKeys()
{
	bool seen[SLOTS_KEYS];
	int count = 0;
	for (int slot = 0; slot <= view_as<int>(Tf2Slot_Taunt); slot++)
	{
		for (int place = 0; place <= 9; place++)
		{
			int key = Slots_Key(view_as<Tf2Slot>(slot), place);
			bool weapon = Tf2L_IsWeapon(view_as<Tf2Slot>(slot));
			if (key == -1 || (weapon && place > 0))
			{
				continue;
			}
			AssertTrue("in range", key >= 0 && key < SLOTS_KEYS);
			AssertFalse("once", seen[key]);
			seen[key] = true;
			count++;
		}
	}
	AssertEq("4 weapons, 3 hats, 8 taunts", count, SLOTS_KEYS);
	AssertEq("no Sapper or toolbox", Slots_Key(Tf2Slot_Building, 0), -1);
	AssertEq("no build PDA or Disguise Kit", Slots_Key(Tf2Slot_Pda, 0), -1);
	AssertEq("no fourth hat", Slots_Key(Tf2Slot_Cosmetic, 4), -1);
	AssertEq("no ninth taunt", Slots_Key(Tf2Slot_Taunt, 9), -1);
}

/** Primary, secondary and melee of a class, and what the revolver and the watch of a Spy are. */
public void Test_RandomWeaponSlots()
{
	AssertEq("Soldier's primary", Slots_WeaponSlot(3, Tf2Slot_Primary), 0);
	AssertEq("Soldier's secondary", Slots_WeaponSlot(3, Tf2Slot_Secondary), 1);
	AssertEq("Soldier's melee", Slots_WeaponSlot(3, Tf2Slot_Melee), 2);
	AssertEq("a Soldier has no watch", Slots_WeaponSlot(3, Tf2Slot_Pda2), -1);
	AssertEq("Spy's revolver", Slots_WeaponSlot(8, Tf2Slot_Secondary), 0);
	AssertEq("Spy's knife", Slots_WeaponSlot(8, Tf2Slot_Melee), 2);
	AssertEq("Spy's watch", Slots_WeaponSlot(8, Tf2Slot_Pda2), 4);
	AssertEq("a hat", Slots_WeaponSlot(3, Tf2Slot_Cosmetic), -1);
	AssertEq("a taunt", Slots_WeaponSlot(3, Tf2Slot_Taunt), -1);
}

public void Test_RandomCodes()
{
	int items[] = { 0, 1, 205, 1071, 30000 };
	for (int i = 0; i < sizeof(items); i++)
	{
		for (int gold = 0; gold < 2; gold++)
		{
			int code = Slots_Code(items[i], gold == 1);
			AssertTrue("never 0", code != 0);
			AssertEq("number", Slots_CodePick(code), items[i]);
			AssertEq("gold", view_as<int>(Slots_CodeGold(code)), gold);
		}
	}
	AssertFalse("nothing is not gold", Slots_CodeGold(0));
}

/** Not the same item twice in a row, and every item has its turn. */
public void Test_RandomDraw()
{
	Slots_Let(0, 63, true);
	bool seen[5];
	int last = -1;
	for (int i = 0; i < 400; i++)
	{
		int index = Slots_Draw(5, last, Slots_TestFits, 0);
		AssertTrue("one of them", index >= 0 && index < 5);
		AssertTrue("another one", index != last);
		seen[index] = true;
		last = index;
	}
	for (int i = 0; i < sizeof(seen); i++)
	{
		AssertTrue("has its turn", seen[i]);
	}
	AssertEq("two in turn", Slots_Draw(2, 0, Slots_TestFits, 0), 1);
	AssertEq("the only one again", Slots_Draw(1, 0, Slots_TestFits, 0), 0);
	AssertEq("an empty selection", Slots_Draw(0, -1, Slots_TestFits, 0), -1);
}

/** Only items that fit, also when it is one of many. */
public void Test_RandomFits()
{
	Slots_Let(0, 63, false);
	AssertEq("none fits", Slots_Draw(60, -1, Slots_TestFits, 0), -1);
	AssertEq("the last one does not fit any more", Slots_Draw(60, 7, Slots_TestFits, 0), -1);
	s_bFits[41] = true;
	AssertEq("the only one of 60", Slots_Draw(60, -1, Slots_TestFits, 0), 41);
	AssertEq("the only one, and they had it", Slots_Draw(60, 41, Slots_TestFits, 0), 41);
	AssertEq("the data goes along", Slots_Draw(60, -1, Slots_TestFits, 1), 40);
	s_bFits[12] = true;
	AssertEq("the other of two", Slots_Draw(60, 41, Slots_TestFits, 0), 12);
	AssertEq("and back", Slots_Draw(60, 12, Slots_TestFits, 0), 41);
}

/** Two hats on the same part of the body are never picked together. */
public void Test_RandomHats()
{
	int mask[TF2L_HATS] = { 1, 2, 0 };
	int group[TF2L_HATS] = { 1, 6, 0 };
	AssertTrue("bare head", Slots_HatFits(1, 1, mask, group, 0));
	AssertFalse("two on the head", Slots_HatFits(1, 1, mask, group, 1));
	AssertTrue("a badge with a hat", Slots_HatFits(8, 8, mask, group, 2));
	AssertFalse("ruled out by the second", Slots_HatFits(4, 4, mask, group, 2));
	AssertFalse("no fourth hat", Slots_HatFits(8, 8, mask, group, TF2L_HATS));
}

/** MvM: a weapon stays from the first wave or upgrade on. */
public void Test_RandomMvm()
{
	AssertFalse("before the first wave", Slots_Keeps(true, Tf2Slot_Primary, false, false));
	AssertTrue("from the first wave on", Slots_Keeps(true, Tf2Slot_Primary, true, false));
	AssertTrue("an upgrade before it", Slots_Keeps(true, Tf2Slot_Melee, false, true));
	AssertTrue("the watch too", Slots_Keeps(true, Tf2Slot_Pda2, true, false));
	AssertFalse("a hat still changes", Slots_Keeps(true, Tf2Slot_Cosmetic, true, true));
	AssertFalse("a taunt still changes", Slots_Keeps(true, Tf2Slot_Taunt, true, true));
	AssertFalse("other modes", Slots_Keeps(false, Tf2Slot_Primary, true, true));
	AssertFalse("the first wave again", Slots_IsNewRun(1, 1));
	AssertFalse("the next wave", Slots_IsNewRun(3, 4));
	AssertTrue("the mission from its start", Slots_IsNewRun(3, 1));
	AssertFalse("no wave yet", Slots_IsNewRun(0, 1));
}

/** Which slots get a random item in the event (#212), with a weapon from MvM, with "use my own", in a mode. */
public void Test_RandomRolls()
{
	AssertTrue("a weapon", Slots_Rolls(Tf2Slot_Primary, PvpOff_None, false, false, false));
	AssertFalse("the event goes first", Slots_Rolls(Tf2Slot_Primary, PvpOff_None, true, false, false));
	AssertTrue("a hat in the event", Slots_Rolls(Tf2Slot_Cosmetic, PvpOff_None, true, false, false));
	AssertTrue("a taunt in the event", Slots_Rolls(Tf2Slot_Taunt, PvpOff_None, true, false, false));
	AssertFalse("a weapon from MvM goes first", Slots_Rolls(Tf2Slot_Melee, PvpOff_None, false, true, false));
	AssertFalse("their own weapon", Slots_Rolls(Tf2Slot_Melee, PvpOff_None, false, false, true));
	AssertFalse("a match", Slots_Rolls(Tf2Slot_Primary, PvpOff_Match, false, false, false));
	AssertTrue("a hat in a match", Slots_Rolls(Tf2Slot_Cosmetic, PvpOff_Match, false, false, false));
	AssertFalse("medieval: no primary", Slots_Rolls(Tf2Slot_Primary, PvpOff_Medieval, false, false, false));
	AssertTrue("medieval: melee", Slots_Rolls(Tf2Slot_Melee, PvpOff_Medieval, false, false, false));
}

/** An Engineer's sentry stays: no swap between the Gunslinger and a wrench. */
public void Test_RandomWrench()
{
	AssertTrue("no buildings", Slots_WrenchFits(RAND_GUNSLINGER, false, 7));
	AssertFalse("to the Gunslinger", Slots_WrenchFits(RAND_GUNSLINGER, true, 7));
	AssertFalse("from the Gunslinger", Slots_WrenchFits(7, true, RAND_GUNSLINGER));
	AssertTrue("another wrench", Slots_WrenchFits(155, true, 7));
	AssertTrue("the Gunslinger again", Slots_WrenchFits(RAND_GUNSLINGER, true, RAND_GUNSLINGER));
}

public void Test_RandomNames()
{
	char name[32];
	Slots_Name(Tf2Slot_Primary, 0, name, sizeof(name));
	AssertStrEq("weapon", name, "Primary");
	Slots_Name(Tf2Slot_Cosmetic, 2, name, sizeof(name));
	AssertStrEq("hat", name, "Cosmetic 2");
	AssertEq("stock Rocket Launcher", Slots_StockTwin(18), 205);
	AssertEq("stock Bat", Slots_StockTwin(0), 190);
	AssertEq("no twin", Slots_StockTwin(45), 45);
	Rand_Name(Slots_StockTwin(18), name, sizeof(name));
	AssertStrEq("a name to read", name, "Rocket Launcher");
}

public void Test_RandomPlain()
{
	Tf2Item item;
	item.paint = 5;
	Slots_Plain(item, 3, Tf2Slot_Taunt, 4, 1157);
	AssertTrue("a taunt in its place", Tf2L_IsTauntAt(item, 3, 4));
	AssertEq("number", item.defindex, 1157);
	AssertEq("nothing left from before", item.paint, 0);
	AssertEq("no style", item.style, -1);
	AssertEq("no quality", item.quality, -1);
	Slots_Plain(item, 3, Tf2Slot_Melee, 0, 1071);
	AssertEq("a plain Golden Frying Pan", item.style, 0);
}

/** The signature: other settings are another loadout. */
public void Test_RandomSign()
{
	Tf2Random slot;
	slot.classType = 3;
	slot.slot = Tf2Slot_Cosmetic;
	slot.place = 1;
	slot.items = 4;
	int before = Slots_Sign(slot);
	slot.count = 99;
	AssertEq("a new item in the pool is no change", Slots_Sign(slot), before);
	slot.everything = true;
	AssertTrue("everything", Slots_Sign(slot) != before);
	slot.everything = false;
	slot.items = 3;
	AssertTrue("one item less", Slots_Sign(slot) != before);
	slot.items = 4;
	slot.place = 2;
	AssertTrue("another slot", Slots_Sign(slot) != before);
}

/** Whether the weapon that the player has is the one of the loadout (#7007). */
public void Test_IsSame()
{
	Tf2Item a;
	Tf2Item b;
	Slots_Plain(a, 3, Tf2Slot_Primary, 0, 205);
	Slots_Plain(b, 3, Tf2Slot_Primary, 0, 205);
	a.counterCount = 1;
	b.counterCount = 1;
	AssertTrue("the same", Slots_IsSame(a, b));
	a.counterCounts[0] = 12;
	AssertTrue("it counted a kill since", Slots_IsSame(a, b));
	a.counterTypes[0] = 1;
	AssertTrue("it counts something else", !Slots_IsSame(a, b));
	a.counterTypes[0] = 0;
	a.skin = 200;
	AssertTrue("another skin", !Slots_IsSame(a, b));
	a.skin = b.skin;
	a.killstreak = b.killstreak + 1;
	AssertTrue("another killstreak kit", !Slots_IsSame(a, b));
	a.killstreak = b.killstreak;
	a.defindex = 18;
	AssertTrue("another weapon", !Slots_IsSame(a, b));
}
