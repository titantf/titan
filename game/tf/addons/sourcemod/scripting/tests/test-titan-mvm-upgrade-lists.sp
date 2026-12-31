// Tests of each player's own upgrade list on Machine Attacks (titan-mvm/upgrade-lists-pure.sp, #1675): which list a
// sign is for, the place in the combined list, what a class sees, and the wait while the station's screen is open.
// Also the rules of the extended station on the other maps (titan-mvm/upgrade-extended-pure.sp, #1640), and what TF2
// asks for an upgrade (AutoLists_Price of titan-mvm/autoupgrade-lists.sp).
// Run by `bun run game:test:sm`. The same on a real server: game/tests/upgrade-lists.sh.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/autoupgrade-lists.sp"
#include "../titan-mvm/upgrade-lists-pure.sp"
#include "../titan-mvm/upgrade-extended-pure.sp"

static ArrayList s_hPool;
static ArrayList s_hLists;

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm own upgrade lists",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/upgrade-lists-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	s_hPool = new ArrayList(sizeof(UpEntry));
	s_hLists = new ArrayList(sizeof(UpList));
	Tests_Begin("titan-mvm-upgrade-lists");
	Tests_Run("the list of a file and of a sign", Test_Kinds);
	Tests_Run("the path in a map output", Test_Paths);
	Tests_Run("places in a list and in the pool", Test_Places);
	Tests_Run("an upgrade TF2 leaves out", Test_Drop);
	Tests_Run("what a class starts with and sees", Test_Views);
	Tests_Run("the screen is open", Test_Open);
	Tests_Run("extended: lists without a file", Test_MenuLists);
	Tests_Run("extended: a mission with its own upgrades", Test_OwnLine);
	Tests_Run("extended: who can buy it", Test_Names);
	Tests_Run("extended: what the player carries", Test_Carries);
	Tests_Run("extended: what works on a weapon", Test_Works);
	Tests_Run("the Spy's revolver and sapper", Test_WeaponSlot);
	Tests_Run("what TF2 asks", Test_Price);
	Tests_End();
}

/** As CTFGameRules::GetCostForUpgrade: seven upgrades cost half on a class's lesser weapons. */
void Test_Price()
{
	AssertEq("Soldier's launcher", AutoLists_Price("fire rate bonus", 400, 0, 3), 400);
	AssertEq("Soldier's shotgun", AutoLists_Price("fire rate bonus", 400, 1, 3), 200);
	AssertEq("Soldier's shovel", AutoLists_Price("fire rate bonus", 400, 2, 3), 200);
	AssertEq("Demoman's launcher", AutoLists_Price("fire rate bonus", 400, 0, 4), 400);
	AssertEq("Demoman's stickies", AutoLists_Price("clip size bonus upgrade", 400, 1, 4), 400);
	AssertEq("Demoman's sword", AutoLists_Price("heal on kill", 200, 2, 4), 100);
	AssertEq("Engineer's shotgun", AutoLists_Price("fire rate bonus", 400, 0, 9), 200);
	AssertEq("Engineer's pistol", AutoLists_Price("maxammo secondary increased", 250, 1, 9), 125);
	AssertEq("Engineer's wrench", AutoLists_Price("fire rate bonus", 400, 2, 9), 400);
	AssertEq("Spy's revolver", AutoLists_Price("projectile penetration", 400, 1, 8), 200);
	AssertEq("Spy's knife", AutoLists_Price("fire rate bonus", 400, 2, 8), 400);
	AssertEq("Heavy's minigun", AutoLists_Price("projectile penetration heavy", 400, 0, 6), 400);
	AssertEq("any case", AutoLists_Price("Clip Size Bonus", 400, 1, 3), 200);
	AssertEq("another upgrade", AutoLists_Price("damage bonus", 400, 1, 3), 400);
	AssertEq("on the player", AutoLists_Price("heal on kill", 200, -1, 3), 200);
	AssertEq("a canteen", AutoLists_Price("critboost", 100, 9, 5), 100);
}

/** A map with NORMAL, PREMIUM, Scout, Soldier and SUPPORT. "damage" is in three of them, once in the pool. */
static void Fill()
{
	UpPure_Clear(s_hPool, s_hLists);
	int normal = UpPure_AddList(s_hLists, "scripts/items/mvm_upgrades.txt");
	int premium = UpPure_AddList(s_hLists, "scripts/items/mvm_pu_new.txt");
	int scout = UpPure_AddList(s_hLists, "scripts/items/mvm_pu_scout_new.txt");
	int soldier = UpPure_AddList(s_hLists, "scripts/items/mvm_pu_soldier_new.txt");
	int support = UpPure_AddList(s_hLists, "scripts/items/mvm_pu_po_new.txt");
	Add(normal, "damage", "400");
	Add(normal, "speed", "100");
	Add(premium, "ammo", "50");
	Add(premium, "damage", "400");
	Add(scout, "jump", "200");
	Add(scout, "damage", "400");
	Add(soldier, "rocket", "300");
	Add(soldier, "jump", "250");
	Add(support, "shield", "500");
}

static void Add(int list, const char[] attr, const char[] cost)
{
	UpEntry entry;
	strcopy(entry.attr, sizeof(entry.attr), attr);
	strcopy(entry.cost, sizeof(entry.cost), cost);
	UpPure_AddEntry(s_hPool, s_hLists, list, entry);
}

static void At(int list, int place, const char[] attr, const char[] cost)
{
	UpEntry entry;
	s_hPool.GetArray(UpPure_ToPool(s_hLists, list, place), entry, sizeof(entry));
	AssertStrEq("the same upgrade", entry.attr, attr);
	AssertStrEq("at the same price", entry.cost, cost);
}

void Test_Kinds()
{
	AssertEq("TF2's own", UpPure_KindOf("scripts/items/mvm_upgrades.txt"), UPKIND_NORMAL);
	AssertEq("PREMIUM", UpPure_KindOf("scripts/ma_pu/mvm_pu.txt"), UPKIND_PREMIUM);
	AssertEq("SUPPORT", UpPure_KindOf("scripts/items/mvm_pu_po_new.txt"), UPKIND_SUPPORT);
	AssertEq("PACKAGE", UpPure_KindOf("scripts/items/mvm_pu_pa_new.txt"), UPKIND_PACKAGE);
	AssertEq("MELEE", UpPure_KindOf("scripts/ma_pu/mvm_pu_melee.txt"), UPKIND_MELEE);
	AssertEq("any other", UpPure_KindOf("scripts/items/mine.txt"), UPKIND_UNKNOWN);
	static const char ends[][] = { "n", "sc", "sn", "so", "de", "me", "he", "py", "sp", "en", "p", "po", "pa" };
	static const char files[][] = { "upgrades", "pu_scout", "pu_sniper", "pu_soldier", "pu_demoman", "pu_medic", "pu_heavy", "pu_pyro", "pu_spy", "pu_engineer", "pu", "pu_po", "pu_pa" };
	char name[64], path[64];
	for (int i = 0; i < sizeof(ends); i++)
	{
		FormatEx(name, sizeof(name), "upgrade_button_%s", ends[i]);
		FormatEx(path, sizeof(path), "scripts/items/mvm_%s.txt", files[i]);
		AssertEq(name, UpPure_KindOfSign(name), UpPure_KindOf(path));
	}
	AssertEq("not a sign", UpPure_KindOfSign("door_button"), UPKIND_UNKNOWN);
	AssertEq("a sign nobody knows", UpPure_KindOfSign("upgrade_button_x"), UPKIND_UNKNOWN);
	UpPure_KindName(3, name, sizeof(name));
	AssertStrEq("a class's name", name, "Soldier");
}

void Test_Paths()
{
	char path[PLATFORM_MAX_PATH];
	AssertTrue("with commas", UpPure_PathIn("tf_gamerules,SetCustomUpgradesFile,scripts/items/mvm_pu_new.txt,0,-1", path, sizeof(path)));
	AssertStrEq("its path", path, "scripts/items/mvm_pu_new.txt");
	AssertTrue("with ESC", UpPure_PathIn("tf_gamerules\x1BSetCustomUpgradesFile\x1Bscripts/ma_pu/mvm_pu.txt\x1B0\x1B-1", path, sizeof(path)));
	AssertStrEq("its path too", path, "scripts/ma_pu/mvm_pu.txt");
	AssertFalse("another output", UpPure_PathIn("door,Open,,0,-1", path, sizeof(path)));
	AssertFalse("no path", UpPure_PathIn("tf_gamerules,SetCustomUpgradesFile,,0,-1", path, sizeof(path)));
}

void Test_Places()
{
	Fill();
	AssertEq("each different upgrade once", s_hPool.Length, 7);
	AssertEq("the same file again is the same list", UpPure_AddList(s_hLists, "scripts/items/MVM_PU_new.txt"), 1);
	At(2, 0, "jump", "200");
	At(2, 1, "damage", "400");
	At(3, 1, "jump", "250"); // the other price is another upgrade
	AssertEq("PREMIUM's damage is NORMAL's", UpPure_ToPool(s_hLists, 1, 1), UpPure_ToPool(s_hLists, 0, 0));
	AssertEq("past the end", UpPure_ToPool(s_hLists, 2, 2), -1);
	AssertEq("below the start", UpPure_ToPool(s_hLists, 2, -1), -1);
	AssertEq("no list", UpPure_ToPool(s_hLists, -1, 0), -1);
}

void Test_Drop()
{
	Fill();
	UpPure_Drop(s_hPool, s_hLists, UpPure_ToPool(s_hLists, 2, 0));
	AssertEq("one less", s_hPool.Length, 6);
	At(2, 0, "damage", "400"); // moved up, as in the player's own game
	At(3, 0, "rocket", "300");
	At(3, 1, "jump", "250");
	At(4, 0, "shield", "500");
}

void Test_Views()
{
	Fill();
	AssertEq("a Scout starts with the Scout's", UpPure_AfterClass(s_hLists, 1, 0), 2);
	AssertEq("a Soldier with the Soldier's", UpPure_AfterClass(s_hLists, 3, 0), 3);
	AssertEq("a Spy has none here: the map's first", UpPure_AfterClass(s_hLists, 8, 0), 0);
	AssertEq("auto-upgrade: PREMIUM and the own list", UpPure_AutoView(s_hLists, 1, 0, 2), (1 << 1) | (1 << 2));
	AssertEq("not another class's that was opened", UpPure_AutoView(s_hLists, 1, 0, 3), (1 << 1) | (1 << 2));
	AssertEq("SUPPORT when picked", UpPure_AutoView(s_hLists, 1, 0, 4), (1 << 1) | (1 << 2) | (1 << 4));
	AssertEq("the menu has the map's first and the picked one too", UpPure_MenuView(s_hLists, 1, 0, 3), (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3));
}

void Test_Open()
{
	UpPlayer player;
	player.list = 2;
	player.next = -1;
	AssertTrue("closed: at once", UpPure_Pick(player, 1));
	AssertEq("has it", player.list, 1);
	player.open = true;
	AssertFalse("open: it waits", UpPure_Pick(player, 4));
	AssertFalse("the last one counts", UpPure_Pick(player, 3));
	AssertEq("still the old one", player.list, 1);
	AssertTrue("closed again", UpPure_Close(player));
	AssertEq("has the last one", player.list, 3);
	AssertFalse("nothing waits any more", UpPure_Close(player));
}

void Test_MenuLists()
{
	Fill();
	int scout = UpPure_PushList(s_hLists, "", UPKIND_MENU + 1);
	int soldier = UpPure_PushList(s_hLists, "", UPKIND_MENU + 3);
	AssertEq("two lists without a file are two lists", soldier, scout + 1);
	UpEntry entry;
	s_hPool.GetArray(3, entry, sizeof(entry));
	AssertEq("an upgrade is found again", UpPure_Find(s_hPool, entry), 3);
	strcopy(entry.cost, sizeof(entry.cost), "9");
	AssertEq("another price is another upgrade", UpPure_Find(s_hPool, entry), -1);
	int before = s_hPool.Get(3, UpEntry::lists);
	UpPure_PutIn(s_hPool, s_hLists, soldier, 3);
	AssertEq("it is in that list too", s_hPool.Get(3, UpEntry::lists), before | (1 << soldier));
	AssertEq("at its first place", UpPure_ToPool(s_hLists, soldier, 0), 3);
	AssertEq("no class's own station", UpPure_AfterClass(s_hLists, 9, 0), 0);
	char name[16];
	UpPure_KindName(UPKIND_MENU + 3, name, sizeof(name));
	AssertStrEq("its name", name, "EXTENDED");
}

void Test_OwnLine()
{
	AssertTrue("rafmod's list", UpExtPure_OwnLine("CustomUpgradesFile \"mvm_upgrades_freedom.txt\" [$SIGSEGV]"));
	AssertTrue("in quotes", UpExtPure_OwnLine("\"CustomUpgradesFile\"\t\"mvm_upgrades_freedom.txt\""));
	AssertTrue("rafmod's own station", UpExtPure_OwnLine("ExtendedUpgrades [$SIGSEGV]"));
	AssertTrue("only that one", UpExtPure_OwnLine("ExtendedUpgradesOnly 1"));
	AssertTrue("an output", UpExtPure_OwnLine("\"OnTrigger\" \"gamerules,SetCustomUpgradesFile,scripts/items/mvm_upgrades_stinky.txt,0,-1\""));
	AssertFalse("another key", UpExtPure_OwnLine("StartingCurrency 400"));
	AssertFalse("an empty line", UpExtPure_OwnLine(""));
	AssertFalse("TF2's own path", UpExtPure_OwnPath("scripts/items/mvm_upgrades.txt"));
	AssertFalse("no path", UpExtPure_OwnPath(""));
	AssertTrue("a path of the map", UpExtPure_OwnPath("scripts/items/mvm_upgrades_stinky.txt"));
}

void Test_Names()
{
	AssertTrue("everybody", UpExtPure_Names("all", "spy"));
	AssertTrue("the last one", UpExtPure_Names("scout heavy", "heavy"));
	AssertFalse("another class", UpExtPure_Names("scout heavy", "spy"));
	AssertFalse("nobody", UpExtPure_Names("", "spy"));
}

void Test_Carries()
{
	static const char pyro[] = ",tf_weapon_flamethrower:208,tf_weapon_shotgun_pyro:12,";
	static const char phlog[] = ",tf_weapon_flamethrower:594,tf_weapon_shotgun_pyro:12,";
	AssertTrue("nothing is needed", UpExtPure_Carries("", pyro));
	AssertTrue("a flamethrower", UpExtPure_Carries("flamethrower", phlog));
	AssertTrue("one with an airblast", UpExtPure_Carries("flamethrower !594", pyro));
	AssertFalse("not the Phlogistinator", UpExtPure_Carries("flamethrower !594", phlog));
	AssertTrue("the second of two", UpExtPure_Carries("rocketlauncher shotgun", pyro));
	AssertFalse("none of two", UpExtPure_Carries("rocketlauncher minigun", pyro));
}

void Test_Works()
{
	AssertTrue("a gun", UpExtPure_Works("restore health on kill", 0, "tf_weapon_scattergun"));
	AssertTrue("a melee weapon", UpExtPure_Works("restore health on kill", 2, "tf_weapon_bat"));
	AssertFalse("a Medi Gun kills nobody", UpExtPure_Works("restore health on kill", 1, "tf_weapon_medigun"));
	AssertTrue("less damage works on it", UpExtPure_Works("dmg from ranged reduced", 1, "tf_weapon_medigun"));
	AssertFalse("a worn item", UpExtPure_Works("restore health on kill", 1, ""));
	AssertFalse("the buildings", UpExtPure_Works("restore health on kill", 5, "tf_weapon_pda_engineer_build"));
}

void Test_WeaponSlot()
{
	int spy = AutoClass("spy"), scout = AutoClass("scout");
	AssertEq("the Spy's revolver", AutoLists_WeaponSlot(spy, 1), 0);
	AssertEq("his sapper", AutoLists_WeaponSlot(spy, 4), 1);
	AssertEq("his knife", AutoLists_WeaponSlot(spy, 2), 2);
	AssertEq("a Scout's pistol", AutoLists_WeaponSlot(scout, 1), 1);
	AssertEq("a Scout's gun", AutoLists_WeaponSlot(scout, 0), 0);
	AssertTrue("a revolver kills", UpExtPure_Works("restore health on kill", 1, "tf_weapon_revolver"));
	AssertFalse("a sapper does not", UpExtPure_Works("restore health on kill", 1, "tf_weapon_builder"));
}

static int AutoClass(const char[] name)
{
	for (int i = 1; i < sizeof(g_AutoClassNames); i++)
	{
		if (StrEqual(g_AutoClassNames[i], name))
		{
			return i;
		}
	}
	return 0;
}
