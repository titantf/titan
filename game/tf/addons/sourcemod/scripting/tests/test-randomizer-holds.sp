// Tests of which class may get which weapon in Randomizer (game/server/plugins/randomizer/holds_pure.sp,
// titantf/titan#2904). Run by the workflow "Plugin tests on a server" with `randomizer-holds`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../../../../../server/plugins/randomizer/holds_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: Randomizer holds",
	author = "Titan",
	description = "SourceMod tests of randomizer/holds_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

// Numbers of TFClassType and of Randomizer's WeaponSlot.
enum { Scout = 1, Sniper, Soldier, DemoMan, Medic, Heavy, Pyro, Spy, Engineer };
enum { Primary = 0, Secondary, Melee };

public void OnPluginStart()
{
	Tests_Begin("randomizer-holds");
	Tests_Run("Holds_Can own weapons", Test_Own);
	Tests_Run("Holds_Can T-poses", Test_TPose);
	Tests_Run("Holds_Can wrong poses", Test_WrongPose);
	Tests_Run("Holds_Can by slot", Test_Slot);
	Tests_Run("Holds_Pick keeps", Test_Keep);
	Tests_Run("Holds_Pick another", Test_Another);
	Tests_Run("Holds_Pick nothing left", Test_Nothing);
	Tests_End();
}

/** Every class keeps its own weapons: index, slot, class. */
void Test_Own()
{
	static const int own[][] = {
		{ 13, Primary, Scout }, { 45, Primary, Scout }, { 448, Primary, Scout }, { 812, Secondary, Scout }, { 222, Secondary, Scout },
		{ 56, Primary, Sniper }, { 14, Primary, Sniper }, { 58, Secondary, Sniper },
		{ 18, Primary, Soldier }, { 441, Primary, Soldier }, { 442, Secondary, Soldier }, { 199, Secondary, Soldier },
		{ 19, Primary, DemoMan }, { 20, Secondary, DemoMan }, { 132, Melee, DemoMan },
		{ 17, Primary, Medic }, { 29, Secondary, Medic }, { 8, Melee, Medic },
		{ 15, Primary, Heavy }, { 42, Secondary, Heavy }, { 199, Secondary, Heavy },
		{ 21, Primary, Pyro }, { 39, Secondary, Pyro }, { 1179, Secondary, Pyro },
		{ 24, Primary, Spy }, { 735, Secondary, Spy }, { 810, Secondary, Spy }, { 4, Melee, Spy }, { 638, Melee, Spy },
		{ 199, Primary, Engineer }, { 141, Primary, Engineer }, { 140, Secondary, Engineer }, { 142, Melee, Engineer }
	};
	char name[64];
	for (int i = 0; i < sizeof(own); i++)
	{
		FormatEx(name, sizeof(name), "weapon %d on class %d", own[i][0], own[i][2]);
		AssertTrue(name, Holds_Can(own[i][0], own[i][1], own[i][2]));
	}
}

void Test_TPose()
{
	AssertFalse("Spy with a Rocket Launcher", Holds_Can(18, Primary, Spy));
	AssertFalse("Spy with a Cow Mangler", Holds_Can(441, Primary, Spy));
	AssertFalse("Spy with a Stickybomb Launcher", Holds_Can(20, Secondary, Spy));
	AssertTrue("Spy with a Grenade Launcher", Holds_Can(19, Primary, Spy));
	AssertTrue("Spy with a Shortstop", Holds_Can(220, Primary, Spy));
	AssertFalse("Soldier with a Flare Gun", Holds_Can(39, Secondary, Soldier));
	AssertFalse("Medic with an Eyelander", Holds_Can(132, Melee, Medic));
	AssertFalse("Medic with a Sharp Dresser", Holds_Can(638, Melee, Medic));
	AssertTrue("Medic with a Knife", Holds_Can(4, Melee, Medic));
	AssertFalse("Heavy with a Huntsman", Holds_Can(56, Primary, Heavy));
	AssertFalse("Pyro with a Gunslinger", Holds_Can(142, Melee, Pyro));
	AssertFalse("Scout with a Thermal Thruster", Holds_Can(1179, Secondary, Scout));
	AssertFalse("Sniper with a Righteous Bison", Holds_Can(442, Secondary, Sniper));
	AssertFalse("Heavy with a Sapper", Holds_Can(735, Secondary, Heavy));
}

void Test_WrongPose()
{
	AssertFalse("Scout with a Huntsman", Holds_Can(56, Primary, Scout));
	AssertFalse("Engineer with a Huntsman", Holds_Can(56, Primary, Engineer));
	AssertFalse("Engineer with a Force-A-Nature", Holds_Can(45, Primary, Engineer));
	AssertFalse("Sniper with a Soda Popper", Holds_Can(448, Primary, Sniper));
	AssertFalse("Scout with a Gunslinger", Holds_Can(142, Melee, Scout));
	AssertFalse("Engineer with a Sapper", Holds_Can(735, Secondary, Engineer));
}

void Test_Slot()
{
	AssertFalse("a Shotgun as the Spy's primary", Holds_Can(199, Primary, Spy));
	AssertTrue("a Shotgun as the Spy's secondary", Holds_Can(199, Secondary, Spy));
	AssertFalse("a Panic Attack as the Spy's primary", Holds_Can(1153, Primary, Spy));
	AssertTrue("a Shotgun as the Scout's primary", Holds_Can(199, Primary, Scout));
}

ArrayList ListOf(const int[] items, int count)
{
	ArrayList list = new ArrayList();
	for (int i = 0; i < count; i++)
		list.Push(items[i]);
	return list;
}

void Test_Keep()
{
	static const int items[] = { 13, 24, 56 };
	ArrayList list = ListOf(items, sizeof(items));
	AssertEq("a weapon the class can hold stays", Holds_Pick(13, Primary, Soldier, list), 13);
	AssertEq("also when it is not in the list", Holds_Pick(18, Primary, Medic, list), 18);
	AssertEq("no weapon stays no weapon", Holds_Pick(-1, Primary, Spy, list), -1);
	delete list;
}

void Test_Another()
{
	static const int items[] = { 13, 18, 24, 56, 199, 220 };
	ArrayList list = ListOf(items, sizeof(items));
	int revolver, shortstop, wrong;
	for (int i = 0; i < 400; i++)
	{
		switch (Holds_Pick(18, Primary, Spy, list))
		{
			case 24: revolver++;
			case 220: shortstop++;
			default: wrong++;
		}
	}
	AssertEq("only weapons the Spy can hold", wrong, 0);
	AssertTrue("both of them come", revolver > 100 && shortstop > 100);
	delete list;
}

void Test_Nothing()
{
	static const int items[] = { 13, 18 };
	ArrayList list = ListOf(items, sizeof(items));
	AssertEq("nothing the Spy can hold", Holds_Pick(18, Primary, Spy, list), -1);
	AssertEq("no list", Holds_Pick(18, Primary, Spy, null), -1);
	list.Clear();
	AssertEq("an empty list", Holds_Pick(18, Primary, Spy, list), -1);
	delete list;
}
