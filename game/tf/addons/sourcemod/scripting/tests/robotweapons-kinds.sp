// Tests of the weapons charged robots drop (titan-robotweapons/kind-rules.sp, #1830)
// and of a weapon's wear (#1843) and its name with it (#1661). Part of test-titan-robotweapons.sp.

#include "../titan-mvm/charge-pure.sp"

/** The name with the wear, the same everywhere (#1661). */
void Test_Label()
{
	char label[ROBOTWEAPON_LABEL_BYTES];
	RobotWeapon_Label("Captain Crocket's Rocket Launcher", 320, 400, label, sizeof(label));
	AssertStrEq("worn", label, "Captain Crocket's Rocket Launcher (80%)");
	RobotWeapon_Label("Giant Heavy's Minigun", 900, 900, label, sizeof(label));
	AssertStrEq("new", label, "Giant Heavy's Minigun (100%)");
	RobotWeapon_Label("Giant Heavy's Minigun", 1, 900, label, sizeof(label));
	AssertStrEq("almost gone", label, "Giant Heavy's Minigun (1%)");
	RobotWeapon_Label("Giant Heavy's Minigun", 1350, 900, label, sizeof(label));
	AssertStrEq("reinforced (#1844)", label, "Giant Heavy's Minigun (Reinforced 150%)");
	RobotWeapon_Label("The Larper's Shotgun", 0, 0, label, sizeof(label));
	AssertStrEq("a Legend's never wears", label, "The Larper's Shotgun");

	char title[96]; // as RobotWeaponItem.title
	for (int i = 0; i < sizeof(title) - 1; i++)
	{
		title[i] = 'a';
	}
	RobotWeapon_Label(title, 10, 5, label, sizeof(label));
	AssertEq("the longest title fits", strlen(label), strlen(title) + 18);
}

/** The same uses and the same time in the hands cost half of what they did (1 per use, 1 per 5 seconds), and a drop saves nothing (#1843). */
void Test_Lasts()
{
	RobotWeaponItem hands, ground;
	hands.durability = 400;
	hands.here = true;
	hands.maxDurability = 400;
	int uses, held;
	for (int i = 0; i < 100; i++)
	{
		uses += RobotWeapon_CountUse(hands);
		held += RobotWeapon_CountSecond(hands);
	}
	AssertEq("100 uses cost 50, not 100", uses, 50);
	AssertEq("100 seconds cost 10, not 20", held, 10);

	AssertEq("the first use is free", RobotWeapon_CountUse(hands), 0);
	AssertTrue("dropped", RobotWeapon_Move(hands, ground));
	AssertTrue("taken again", RobotWeapon_Move(ground, hands));
	AssertEq("the second still costs", RobotWeapon_CountUse(hands), 1);
	AssertEq("counting alone leaves the durability to copies.sp", hands.durability, 400);
}

/** titan/robot-kind has the numbers, names and colours of titan-mvm's charged robots. */
void Test_KindNames()
{
	AssertEq("as many", TITAN_KINDS, CHARGE_TIERS);
	AssertTrue("the same numbers", TITAN_KIND_NONE == CHARGE_NONE && TITAN_KIND_OVERCLOCKED == CHARGE_OVER
		&& TITAN_KIND_AUSTRALIUM == CHARGE_MEGA && TITAN_KIND_CURSED == CHARGE_CHAOS);
	for (int kind = 0; kind < TITAN_KINDS; kind++)
	{
		AssertStrEq("name", TITAN_KIND_NAMES[kind], g_sChargeNames[kind]);
		AssertStrEq("chat colour", TITAN_KIND_CHAT[kind], g_sChargeChat[kind]);
	}
}

static void Test_KindChance(const char[] name, const char[] robot, const char[] giant, int robots, int giants)
{
	int drops[2];
	for (int i = 0; i < 1000; i++)
	{
		float roll = (float(i) + 0.5) / 1000.0;
		drops[0] += roll < RobotWeapon_Chance(RobotWeaponSource_Robot, StringToFloat(robot), StringToFloat(giant)) ? 1 : 0;
		drops[1] += roll < RobotWeapon_Chance(RobotWeaponSource_Giant, StringToFloat(robot), StringToFloat(giant)) ? 1 : 0;
	}
	char what[48];
	Format(what, sizeof(what), "%s, of 1000", name);
	AssertEq(what, drops[0], robots);
	Format(what, sizeof(what), "%s giant, of 1000", name);
	AssertEq(what, drops[1], giants);
	AssertTrue("a Sentry Buster or Legend: never",
		RobotWeapon_Chance(RobotWeaponSource_None, StringToFloat(robot), StringToFloat(giant)) == 0.0);
}

void Test_KindChances()
{
	Test_KindChance("Overclocked", ROBOTKIND_OVERCLOCKED_CHANCE, ROBOTKIND_OVERCLOCKED_GIANT, 80, 350);
	Test_KindChance("Australium", ROBOTKIND_AUSTRALIUM_CHANCE, ROBOTKIND_AUSTRALIUM_GIANT, 250, 600);
	Test_KindChance("Cursed", ROBOTKIND_CURSED_CHANCE, ROBOTKIND_CURSED_GIANT, 1000, 1000);
}

/** A robot and a giant of one kind have the same shares. */
static void Test_KindShare(const char[] name, const char[] base, const char[] mythic, const char[] exotic, int bases, int mythics, int exotics)
{
	int count[3];
	for (int i = 0; i < 1000; i++)
	{
		count[view_as<int>(TitanFound_TierOf((float(i) + 0.5) / 1000.0, StringToFloat(base), StringToFloat(mythic), StringToFloat(exotic)))]++;
	}
	char what[48];
	Format(what, sizeof(what), "%s base, of 1000", name);
	AssertEq(what, count[0], bases);
	Format(what, sizeof(what), "%s mythic, of 1000", name);
	AssertEq(what, count[1], mythics);
	Format(what, sizeof(what), "%s exotic, of 1000", name);
	AssertEq(what, count[2], exotics);
}

void Test_KindShares()
{
	Test_KindShare("Overclocked", ROBOTKIND_OVERCLOCKED_BASE, ROBOTKIND_OVERCLOCKED_MYTHIC, ROBOTKIND_OVERCLOCKED_EXOTIC, 450, 350, 200);
	Test_KindShare("Australium", ROBOTKIND_AUSTRALIUM_BASE, ROBOTKIND_AUSTRALIUM_MYTHIC, ROBOTKIND_AUSTRALIUM_EXOTIC, 0, 650, 350);
	Test_KindShare("Cursed", ROBOTKIND_CURSED_BASE, ROBOTKIND_CURSED_MYTHIC, ROBOTKIND_CURSED_EXOTIC, 0, 400, 600);
}

void Test_KindOwner()
{
	char owner[64], title[96];
	RobotKind_Owner(TITAN_KIND_NONE, "Soldier", owner, sizeof(owner));
	AssertStrEq("a normal robot", owner, "Soldier");
	RobotKind_Owner(TITAN_KIND_AUSTRALIUM, "Soldier", owner, sizeof(owner));
	AssertStrEq("the kind comes first", owner, "Australium Soldier");
	TitanFound_Title(owner, "Rocket Launcher", title, sizeof(title));
	AssertStrEq("its weapon", title, "Australium Soldier's Rocket Launcher");
	RobotKind_Owner(TITAN_KIND_CURSED, "Giant Heavy", owner, sizeof(owner));
	AssertStrEq("a giant", owner, "Cursed Giant Heavy");
	RobotKind_Owner(TITAN_KIND_OVERCLOCKED, "Overclocked Scout", owner, sizeof(owner));
	AssertStrEq("never twice", owner, "Overclocked Scout");
	RobotKind_Owner(TITAN_KINDS, "Scout", owner, sizeof(owner));
	AssertStrEq("a kind nobody knows", owner, "Scout");
	AssertFalse("chat: a normal one", RobotKind_IsSpecial(TITAN_KIND_NONE));
	AssertFalse("chat: Overclocked", RobotKind_IsSpecial(TITAN_KIND_OVERCLOCKED));
	AssertTrue("chat: Australium", RobotKind_IsSpecial(TITAN_KIND_AUSTRALIUM));
	AssertTrue("chat: Cursed", RobotKind_IsSpecial(TITAN_KIND_CURSED));
}

static bool Test_Gild(int kind, int defindex, const char[] model, RobotWeaponItem item)
{
	item.defindex = defindex;
	item.attrCount = 1;
	item.attrs[0] = 6;
	item.values[0] = 0.77;
	strcopy(item.model, sizeof(RobotWeaponItem::model), model);
	return RobotKind_Gild(kind, item);
}

/** An Australium robot's weapon is gold where TF2 has a gold one; its stats and rarity stay. */
void Test_KindGold()
{
	RobotWeaponItem item;
	char launcher[] = "models/weapons/c_models/c_rocketlauncher/c_rocketlauncher.mdl";
	AssertTrue("the plain launcher", Test_Gild(TITAN_KIND_AUSTRALIUM, 18, launcher, item));
	AssertEq("its twin has the gold", item.defindex, 205);
	AssertTrue("gold", TitanFound_IsGold(item.attrs, item.values, item.attrCount));
	AssertTrue("the stat stays", item.attrCount == 2 && item.attrs[0] == 6 && item.values[0] == 0.77);
	AssertTrue("gold is no stat", TitanRarity_Score(item.attrs, item.values, 2) == TitanRarity_Score(item.attrs, item.values, 1));
	AssertFalse("and nothing of an x1000 server", RobotWeapon_IsX1000(item));
	AssertTrue("a second time", RobotKind_Gild(TITAN_KIND_AUSTRALIUM, item));
	AssertEq("changes nothing", item.attrCount, 2);
	AssertTrue("one with a gold style of its own", Test_Gild(TITAN_KIND_AUSTRALIUM, 228, "models/workshop/weapons/c_models/c_blackbox/c_blackbox.mdl", item));
	AssertEq("stays that weapon", item.defindex, 228);
	AssertFalse("a weapon TF2 has no gold for", Test_Gild(TITAN_KIND_AUSTRALIUM, 127, "models/weapons/c_models/c_directhit/c_directhit.mdl", item));
	AssertTrue("stays as it is", item.defindex == 127 && item.attrCount == 1);
	AssertFalse("a Cursed robot's", Test_Gild(TITAN_KIND_CURSED, 18, launcher, item));
	AssertFalse("a normal robot's", Test_Gild(TITAN_KIND_NONE, 18, launcher, item));
	AssertTrue("stay as they are", item.defindex == 18 && item.attrCount == 1);
}

/** All places on the ground are taken: the weakest weapon goes, never for a less rare one. */
void Test_DropReplace()
{
	AssertTrue("a Common goes before a Rare", RobotDrop_GoesFirst(TitanWeaponRarity_Common, 2.0, 90.0, TitanWeaponRarity_Rare, 9.0, 10.0));
	AssertFalse("an Exotic not before a Mythic, however weak", RobotDrop_GoesFirst(TitanWeaponRarity_Exotic, -5.0, 10.0, TitanWeaponRarity_Mythic, 40.0, 90.0));
	AssertTrue("of two Mythics the weaker one", RobotDrop_GoesFirst(TitanWeaponRarity_Mythic, 3.0, 90.0, TitanWeaponRarity_Mythic, 4.0, 10.0));
	AssertTrue("of two alike the one that vanishes sooner", RobotDrop_GoesFirst(TitanWeaponRarity_Mythic, 3.0, 10.0, TitanWeaponRarity_Mythic, 3.0, 90.0));
	AssertFalse("not the other", RobotDrop_GoesFirst(TitanWeaponRarity_Mythic, 3.0, 90.0, TitanWeaponRarity_Mythic, 3.0, 10.0));
	AssertFalse("a Base never takes an Exotic's place", RobotDrop_MayReplace(TitanWeaponRarity_Legendary, TitanWeaponRarity_Exotic));
	AssertFalse("nor a Mythic's", RobotDrop_MayReplace(TitanWeaponRarity_Common, TitanWeaponRarity_Mythic));
	AssertTrue("an Exotic takes an Exotic's", RobotDrop_MayReplace(TitanWeaponRarity_Exotic, TitanWeaponRarity_Exotic));
	AssertTrue("a Mythic takes a Base's", RobotDrop_MayReplace(TitanWeaponRarity_Mythic, TitanWeaponRarity_Legendary));
}
