// Tests of the upgrade names and the packing of the auto-upgrade hint (titan-mvm/autoupgrade-names.sp,
// #1327): readable names, the fallback, and pages that never cut or drop an upgrade; of the text form
// of a player's own upgrade order (titan-mvm/autoupgrade-order-pure.sp); of whose list the station has and
// who buys from it (titan-mvm/autoupgrade-lists.sp, #1596); of what is never bought and what is paid first
// (titan-mvm/autoupgrade-never.sp, #1693); of the extended upgrades after the plan and in a player's order
// (titan-mvm/autoupgrade-steps.sp and autoupgrade-order-steps.sp, #1640); of what comes back after a class change or a
// weapon swap (titan-mvm/autoupgrade-lost-pure.sp, #1595); and that TF2 shows the whole of
// each chat line about it (titan-mvm/autoupgrade-text.sp, #1550); and of how much of a batch is done at once
// (titan-mvm/autoupgrade-tries.sp, #2287). Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/autoupgrade-text.sp"
#include "../titan-mvm/autoupgrade-tries.sp"
#include "../titan-mvm/autoupgrade-lists.sp"
#include "../titan-mvm/autoupgrade-steps.sp"
#include "../titan-mvm/autoupgrade-lost-pure.sp"
#include "../titan-mvm/autoupgrade-names.sp"
#include "../titan-mvm/autoupgrade-order-pure.sp"
#include "../titan-mvm/autoupgrade-order-steps.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm auto-upgrade hint",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/autoupgrade-names.sp and autoupgrade-order-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-autoupgrade");
	Tests_Run("AutoName_Of", Test_Names);
	Tests_Run("AutoHint_Add", Test_Pages);
	Tests_Run("a hint page is drawn whole", Test_PageRoom);
	Tests_Run("AutoOrder_Read", Test_OrderText);
	Tests_Run("AutoOrder_Toggle", Test_OrderChange);
	Tests_Run("AutoOrder_Rank", Test_OrderRank);
	Tests_Run("AUTO_TEXT", Test_ChatLines);
	Tests_Run("AutoLists_Of", Test_ListNames);
	Tests_Run("AutoLists_Holds", Test_ListBuyers);
	Tests_Run("AutoLists_Useless", Test_ListUseless);
	Tests_Run("AutoLists_PaidFirst", Test_PaidFirst);
	Tests_Run("AutoNever_Is", Test_Never);
	AutoUpgrade_LoadPlans();
	Tests_Run("the extended upgrades", Test_More);
	Tests_Run("AutoOrder_Make, extended", Test_MoreOrder);
	Tests_Run("AutoLost_Take, weapon swap", Test_LostWeapon);
	Tests_Run("AutoLost_Take, class change", Test_LostClass);
	Tests_Run("AutoLost_Take, lost wave", Test_LostWave);
	Tests_Run("AutoLost_Sane", Test_LostSane);
	Tests_Run("AutoTries", Test_Tries);
	Tests_End();
}

void Test_Tries()
{
	AssertFalse("room for one more", AutoTries_Full(AUTO_MAX_TRIES - 1, false, 0));
	AssertTrue("full", AutoTries_Full(AUTO_MAX_TRIES, false, 3));
	AssertTrue("a canteen waits for the next part", AutoTries_Full(AUTO_MAX_TRIES, true, 0));
	AssertFalse("a canteen begun is filled", AutoTries_Full(AUTO_MAX_TRIES + 1, true, 1));
	// 16 buys in one tick were too much for a player's connection (#2287).
	AssertTrue("a part fits", AUTO_MAX_TRIES < 16);
	// A long list of a player with a lot of cash, 200 tries, is through well before a wave starts.
	AssertTrue("a big batch ends in time", 200.0 / AUTO_MAX_TRIES * AUTO_TICK <= 10.0);
	AssertTrue("the price may be higher", AutoTries_CashMayHelp(500, 400));
	AssertFalse("a cap", AutoTries_CashMayHelp(800, 400));
}

/** TITAN_CHAT_PRINT_BYTES (titan/common/chat.inc) less the closing NUL: a longer line is cut. */
#define CHAT_LINE_MAX 249

void Test_ChatLines()
{
	char texts[][] =
	{
		AUTO_TEXT_ON, AUTO_TEXT_ON_ORDER, AUTO_TEXT_OFF, AUTO_TEXT_OFF_ORDER, AUTO_TEXT_START_OFF, AUTO_TEXT_ORDER_WAITS
	};
	for (int i = 0; i < sizeof(texts); i++)
	{
		int bytes = strlen(TITAN_TAG) + strlen(texts[i]);
		PrintToServer("chat line %d: %d of %d bytes", i, bytes, CHAT_LINE_MAX);
		AssertTrue("fits one chat line", bytes <= CHAT_LINE_MAX);
		AssertEq("no format character", FindCharInString(texts[i], '%'), -1);
	}
	char held[256];
	FormatEx(held, sizeof(held), AUTO_TEXT_HELD, "Engineer");
	AssertTrue("the waiting line fits", strlen(TITAN_TAG) + strlen(held) <= CHAT_LINE_MAX);
	FormatEx(held, sizeof(held), AUTO_TEXT_BACK_WEAPON, "1,000,000,000");
	AssertTrue("the weapon refund fits", strlen(TITAN_TAG) + strlen(held) <= CHAT_LINE_MAX);
	FormatEx(held, sizeof(held), AUTO_TEXT_BACK_CLASS, "1,000,000,000", "Engineer");
	AssertTrue("the class refund fits", strlen(TITAN_TAG) + strlen(held) <= CHAT_LINE_MAX);
}

void Test_Names()
{
	char name[AUTO_NAME_LEN];
	AutoName_Of("dmg taken from bullets reduced", name, sizeof(name));
	AssertTrue("resistance", StrEqual(name, "bullet resistance"));
	AutoName_Of("REPAIR rate increased", name, sizeof(name));
	AssertTrue("any case", StrEqual(name, "repair speed"));
	AutoName_Of("Some_new Attribute", name, sizeof(name));
	AssertTrue("fallback", StrEqual(name, "some new attribute"));
}

void Test_Pages()
{
	char page[168], part[AUTO_NAME_LEN];
	int line = 0, lines = 0, added = 0;
	AssertTrue("first", AutoHint_Add(page, sizeof(page), "damage x4", line, lines));
	AssertTrue("second", AutoHint_Add(page, sizeof(page), "health regen x5", line, lines));
	AssertTrue("one line", StrEqual(page, "damage x4, health regen x5"));
	AssertEq("line length", line, 26);
	strcopy(part, sizeof(part), "bullet resistance x3");
	AssertTrue("wraps", AutoHint_Add(page, sizeof(page), part, line, lines));
	AssertTrue("new line", StrEqual(page, "damage x4, health regen x5,\nbullet resistance x3"));
	AssertEq("two lines", lines, 2);
	while (added < 20 && AutoHint_Add(page, sizeof(page), part, line, lines))
	{
		added++;
	}
	AssertEq("full after three lines", added, 3);
	AssertEq("three lines", lines, AUTO_HINT_LINES);
	AssertTrue("last one whole", StrEqual(page[strlen(page) - strlen(part)], part));
}

/** The longest title and money line with a full page of upgrades: the client draws 127 characters. */
void Test_PageRoom()
{
	char page[AUTO_HINT_BODY], text[256];
	int line = 0, lines = 0;
	while (AutoHint_Add(page, sizeof(page), "ammo x1", line, lines))
	{
	}
	AssertTrue("full", strlen(page) > AUTO_HINT_BODY - 12);
	FormatEx(text, sizeof(text), "Auto-upgrade also bought\n%s\n$%s spent, $%s left", page, "1,000,000", "1,000,000");
	AssertTrue("fits", strlen(text) < AUTO_HINT_LEN);
}

void Test_OrderText()
{
	// The website's test has the same three ids (scripts/game/mvm-upgrades.test.ts).
	AssertEq("body id", AutoOrder_Id("player", "health regen"), 0x3751);
	AssertEq("any case", AutoOrder_Id("Primary", "Damage Bonus"), 0xdd67);
	AssertEq("canteen id", AutoOrder_Id("canteen", "critboost"), 0x05da);

	char text[AUTO_ORDER_LEN] = "1C,6BWC3751dd673751,7zz";
	char entry[AUTO_ORDER_ENTRY];
	AutoOrder order;
	AssertTrue("has an entry", AutoOrder_Entry(text, 6, entry, sizeof(entry)));
	AssertTrue("entry", StrEqual(entry, "BWC3751dd673751"));
	AssertTrue("reads", AutoOrder_Read(entry, order));
	AssertTrue("groups", StrEqual(order.groups, "BWC"));
	AssertEq("twice is once", order.count, 2);
	AssertEq("second pick", order.picks[1], 0xdd67);
	AutoOrder_Write(order, entry, sizeof(entry));
	AssertTrue("writes", StrEqual(entry, "BWC3751dd67"));
	AssertFalse("no entry", AutoOrder_Entry(text, 3, entry, sizeof(entry)));
	AssertTrue("half an order", AutoOrder_Entry(text, 1, entry, sizeof(entry)));
	AssertFalse("orders nothing", AutoOrder_Read(entry, order));
	AutoOrder_Entry(text, 7, entry, sizeof(entry));
	AssertFalse("no order at all", AutoOrder_Read(entry, order));

	strcopy(text, sizeof(text), "1BWC,6WBC3751");
	AutoOrder_Put(text, sizeof(text), 3, "05da");
	AssertTrue("added", StrEqual(text, "1BWC,305da,6WBC3751"));
	AutoOrder_Put(text, sizeof(text), 1, "");
	AssertTrue("taken out", StrEqual(text, "305da,6WBC3751"));

	// Chosen before titan-api had the account's settings: those classes change, the others stay.
	AutoOrder_Merge(text, sizeof(text), "3BWC3751,8CWB", 1 << 3 | 1 << 8);
	AssertTrue("chosen early", StrEqual(text, "3BWC3751,6WBC3751,8CWB"));
	AutoOrder_Merge(text, sizeof(text), "8CWB", 1 << 6);
	AssertTrue("back to Titan's order early", StrEqual(text, "3BWC3751,8CWB"));
}

void Test_OrderChange()
{
	AutoOrder order;
	AutoOrder_Read("", order);
	for (int i = 0; i < AUTO_ORDER_PICKS; i++)
	{
		AssertTrue("picks", AutoOrder_Toggle(order, 100 + i));
	}
	AssertFalse("all used", AutoOrder_Toggle(order, 200));
	AssertTrue("taken back", AutoOrder_Toggle(order, 103));
	AssertEq("one less", order.count, AUTO_ORDER_PICKS - 1);
	AssertEq("gone", AutoOrder_PickAt(order, 103), -1);
	AssertEq("next moved up", AutoOrder_PickAt(order, 104), 3);
	AutoOrder_First(order, 1);
	AssertTrue("body first", StrEqual(order.groups, "BWC"));
	AutoOrder_First(order, 2);
	AssertTrue("canteen first", StrEqual(order.groups, "CBW"));
	AssertEq("group letter", AutoOrder_GroupIndex(order.groups[2]), 0);
}

void Test_OrderRank()
{
	AutoOrder order;
	AutoOrder_Read("3751", order);
	AssertEq("pick leads the plan", AutoOrder_Rank(order, 1, 0x3751), 0);
	AssertEq("the rest of any group", AutoOrder_Rank(order, 0, 1), AutoOrder_Rank(order, 2, 2));
	AutoOrder_Read("BWCdd67", order);
	AssertTrue("body before a weapon pick", AutoOrder_Rank(order, 1, 1) < AutoOrder_Rank(order, 0, 0xdd67));
	AssertTrue("pick before other weapons", AutoOrder_Rank(order, 0, 0xdd67) < AutoOrder_Rank(order, 0, 1));
	AssertEq("last rank", AutoOrder_Rank(order, 2, 1), AUTO_ORDER_RANKS - 1);
}

void Test_ListNames()
{
	char path[96];
	for (int class = 1; class < sizeof(g_AutoClassNames); class++)
	{
		FormatEx(path, sizeof(path), "scripts/ma_pu/mvm_pu_%s.txt", g_AutoClassNames[class]);
		AssertEq(path, AutoLists_Of(path), class);
		FormatEx(path, sizeof(path), "scripts/items/mvm_pu_%s_new.txt", g_AutoClassNames[class]);
		AssertEq(path, AutoLists_Of(path), class);
		FormatEx(path, sizeof(path), "scripts/titan_upgrades/extended_%s.txt", g_AutoClassNames[class]);
		AssertEq(path, AutoLists_Of(path), class);
	}
	char shared[][] =
	{
		"scripts/items/mvm_upgrades.txt", "scripts/items/mvm_pu_new.txt", "scripts/ma_pu/mvm_pu.txt",
		"scripts/items/mvm_pu_po_new.txt", "scripts/ma_pu/mvm_pu_po.txt", "scripts/items/mvm_pu_pa_new.txt",
		"scripts/ma_pu/mvm_pu_pa.txt", "scripts/ma_pu/mvm_pu_melee.txt", "SCRIPTS\\MA_PU\\MVM_PU.TXT"
	};
	for (int i = 0; i < sizeof(shared); i++)
	{
		AssertEq(shared[i], AutoLists_Of(shared[i]), AUTO_LIST_SHARED);
	}
	char unknown[][] =
	{
		"", ".txt", "scripts/items/mvm_upgrades_stinky.txt", "scripts/ma_pu/mvm_pu_robot.txt", "scripts/ma_pu/mvm_pu_",
		"scripts/ma_pu/mvm_pu_.txt", "scripts/ma_pu/mvm_puheavy.txt", "scripts/mvm_pu_heavy/list.txt",
		"scripts/titan_upgrades/extended.txt", "scripts/titan_upgrades/extended_robot.txt"
	};
	for (int i = 0; i < sizeof(unknown); i++)
	{
		AssertEq(unknown[i], AutoLists_Of(unknown[i]), AUTO_LIST_UNKNOWN);
	}
}

/** Each class with each list. */
void Test_ListBuyers()
{
	for (int class = 1; class < sizeof(g_AutoClassNames); class++)
	{
		AssertFalse("a shared list", AutoLists_Holds(AUTO_LIST_SHARED, class));
		AssertFalse("an unknown list, for the plan", AutoLists_Holds(AUTO_LIST_UNKNOWN, class));
		for (int list = 1; list < sizeof(g_AutoClassNames); list++)
		{
			AssertTrue(g_AutoClassNames[list], AutoLists_Holds(list, class) == (list != class));
		}
	}
}

void Test_ListUseless()
{
	AssertTrue("blast on a shotgun", AutoLists_Useless("Blast radius increased", 1, "tf_weapon_shotgun_soldier", true));
	AssertFalse("blast on a rocket launcher", AutoLists_Useless("Blast radius increased", 0, "tf_weapon_rocketlauncher", true));
	AssertTrue("blast on the Dragon's Fury", AutoLists_Useless("blast radius increased", 0, "tf_weapon_rocketlauncher_fireball", false));
	AssertTrue("bullets on a shovel", AutoLists_Useless("bullets per shot bonus", 2, "tf_weapon_shovel", false));
	AssertFalse("bullets on a minigun", AutoLists_Useless("bullets per shot bonus", 0, "tf_weapon_minigun", false));
	AssertTrue("bullets on the Rescue Ranger", AutoLists_Useless("bullets per shot bonus", 0, "tf_weapon_shotgun_building_rescue", true));
	AssertTrue("reload on a bat", AutoLists_Useless("reload time decreased while healed", 2, "tf_weapon_bat", false));
	AssertFalse("reload on a pistol", AutoLists_Useless("reload time decreased while healed", 1, "tf_weapon_pistol", true));
	AssertTrue("reach on a pistol", AutoLists_Useless("melee range multiplier", 1, "tf_weapon_pistol", true));
	AssertFalse("works on every weapon", AutoLists_Useless("minicrits become crits", 2, "tf_weapon_bat", false));
	AssertFalse("a body upgrade", AutoLists_Useless("bullets per shot bonus", -1, "", false));
}

void Test_PaidFirst()
{
	AssertTrue("the Medic's shield", AutoLists_PaidFirst("generate rage on heal"));
	AssertTrue("any case", AutoLists_PaidFirst("Generate Rage On Heal"));
	AssertFalse("healing mastery", AutoLists_PaidFirst("healing mastery"));
	AssertFalse("nothing held", AutoLists_PaidFirst(""));
}

void Test_Never()
{
	// The classes: 3 Soldier, 5 Medic, 6 Heavy, 7 Pyro, 9 Engineer.
	AssertTrue("crooked rockets", AutoNever_Is(3, "projectile spread angle penalty", false));
	AssertTrue("any case", AutoNever_Is(3, "Projectile Spread Angle Penalty", true));
	AssertFalse("not the Heavy's", AutoNever_Is(6, "projectile spread angle penalty", true));
	for (int class = 1; class < sizeof(g_AutoClassNames); class++)
	{
		AssertTrue("jump height, every class", AutoNever_Is(class, "increased jump height", false));
	}
	AssertTrue("knockback rage", AutoNever_Is(6, "generate rage on damage", false));
	AssertFalse("the shield is no rage", AutoNever_Is(5, "generate rage on heal", true));
	AssertTrue("burn damage on TF2's list", AutoNever_Is(7, "weapon burn dmg increased", true));
	AssertFalse("burn damage on Machine Attacks", AutoNever_Is(7, "weapon burn dmg increased", false));
	AssertTrue("disposable sentry on TF2's list", AutoNever_Is(9, "engy disposable sentries", true));
	AssertFalse("disposable sentry on Machine Attacks", AutoNever_Is(9, "engy disposable sentries", false));
	AssertFalse("half a name", AutoNever_Is(3, "projectile spread", true));
}

static bool More_Has(ArrayList steps, int slot, const char[] attr)
{
	AutoStep step;
	for (int s = 0; s < steps.Length; s++)
	{
		steps.GetArray(s, step);
		if (step.slot == slot && StrEqual(step.attr, attr, false))
		{
			return true;
		}
	}
	return false;
}

/** Every class has extended upgrades after its plan, the late ones last, and none that is never bought. */
void Test_More()
{
	AutoStep step;
	for (int class = 1; class < sizeof(g_AutoClassNames); class++)
	{
		AssertTrue(g_AutoClassNames[class], g_hAutoMore[class].Length > 20);
		bool late = false;
		for (int s = 0; s < g_hAutoMore[class].Length; s++)
		{
			g_hAutoMore[class].GetArray(s, step);
			AssertTrue("is an extended one", step.more);
			AssertFalse("the late ones are last", late && !step.extra);
			AssertFalse(step.attr, AutoMore_Never(class, step.attr) || AutoNever_Is(class, step.attr, true));
			late = step.extra;
		}
		for (int s = 0; s < g_hAutoMoreNever[class].Length; s++)
		{
			g_hAutoMoreNever[class].GetArray(s, step);
			AssertTrue(step.attr, AutoMore_Never(class, step.attr));
		}
	}
}

/** The player's own pick wins, also an extended one and one that is never bought. */
void Test_MoreOrder()
{
	AutoOrder order;
	AutoStep step;
	for (int class = 1; class < sizeof(g_AutoClassNames); class++)
	{
		AutoOrder_Read("", order);
		ArrayList plan = AutoOrder_Make(class, order);
		AssertEq("no pick: Titan's plan", plan.Length, g_hAutoPlans[class].Length);
		delete plan;
		ArrayList all = AutoOrder_Steps(class);
		int picked = 0;
		for (int s = 0; s < all.Length; s++)
		{
			all.GetArray(s, step);
			if (!step.more)
			{
				continue;
			}
			picked++;
			AssertFalse("is listed once", AutoOrder_Again(all, s));
			AutoOrder_Read("", order);
			AutoOrder_Toggle(order, AutoOrder_StepId(step));
			plan = AutoOrder_Make(class, order);
			AutoStep first;
			plan.GetArray(0, first);
			AssertTrue(step.attr, first.own && first.more && first.slot == step.slot && StrEqual(first.attr, step.attr));
			AssertEq("one more step", plan.Length, g_hAutoPlans[class].Length + 1);
			delete plan;
		}
		AssertTrue("has some to pick", picked > 0);
		delete all;
	}
	// The website's test has the same id (scripts/game/mvm-upgrades.test.ts).
	step.slot = AUTO_SLOT_PLAYER;
	step.more = true;
	strcopy(step.attr, sizeof(step.attr), "headshot damage increase");
	AssertEq("extended id", AutoOrder_StepId(step), 0xa276);
	AssertTrue("the Sniper has it", More_Has(g_hAutoMore[2], AUTO_SLOT_PLAYER, "headshot damage increase"));
}

/* What a player bought, and what they have on: a Soldier (3) or a Pyro (7). */
static void Lost_Buy(ArrayList bought, int class, int item, int upgrade, int cost)
{
	LostEntry entry;
	entry.class = class;
	entry.item = item;
	entry.upgrade = upgrade;
	entry.cost = cost;
	bought.PushArray(entry, sizeof(entry));
}

static ArrayList Lost_Soldier()
{
	ArrayList bought = new ArrayList(sizeof(LostEntry));
	Lost_Buy(bought, 3, 205, 4, 400);          // the rocket launcher
	Lost_Buy(bought, 3, LOST_BODY, 30, 150);   // the body
	Lost_Buy(bought, 3, 205, 4, 400);
	Lost_Buy(bought, 3, 10, 6, 125);           // the shotgun, half price
	Lost_Buy(bought, 3, 489, 50, 100);         // the canteen
	return bought;
}

static ArrayList Lost_Items(int first, int second)
{
	ArrayList has = new ArrayList();
	has.Push(first);
	has.Push(second);
	has.Push(6);
	return has;
}

void Test_LostWeapon()
{
	LostSum sum;
	ArrayList bought = Lost_Soldier();
	ArrayList has = Lost_Items(205, 10);
	AutoLost_Take(bought, 3, 3, has, true, sum);
	AssertEq("nothing swapped", sum.count, 0);
	AssertEq("nothing taken out", bought.Length, 5);
	delete has;

	has = Lost_Items(228, 10); // the Black Box
	AutoLost_Take(bought, 3, 3, has, true, sum);
	AssertEq("exactly what the launcher's upgrades cost", sum.cash, 800);
	AssertEq("both of them", sum.count, 2);
	AssertEq("which item", sum.item, 205);
	AssertEq("body, shotgun and canteen stay", bought.Length, 3);
	AutoLost_Take(bought, 3, 3, has, true, sum);
	AssertEq("not twice", sum.cash, 0);
	delete has;

	has = Lost_Items(205, 10); // back to the first launcher: its upgrades are gone, and paid back
	AutoLost_Take(bought, 3, 3, has, true, sum);
	AssertEq("swap back", sum.cash, 0);
	delete has;
	delete bought;

	bought = Lost_Soldier();
	has = Lost_Items(228, 1153);
	AutoLost_Take(bought, 3, 3, has, true, sum);
	AssertEq("two weapons", sum.cash, 925);
	AssertEq("body and canteen stay", bought.Length, 2);
	delete has;
	delete bought;
}

void Test_LostClass()
{
	LostSum sum;
	ArrayList bought = Lost_Soldier();
	ArrayList has = Lost_Items(208, 12);
	AutoLost_Take(bought, 3, 3, has, false, sum);
	AssertEq("a respawn as the same class", sum.cash, 0);
	AutoLost_Take(bought, 7, 3, has, false, sum);
	AssertEq("still the picked class", sum.cash, 0);
	Lost_Buy(bought, 7, 208, 4, 500);
	AutoLost_Take(bought, 7, 7, has, true, sum);
	AssertEq("a weapon check leaves the other class alone", sum.cash, 0);
	AutoLost_Take(bought, 7, 7, has, false, sum);
	AssertEq("weapons and body of the old class", sum.cash, 1075);
	AssertEq("which class", sum.class, 3);
	AssertEq("the canteen and the new class stay", bought.Length, 2);
	AutoLost_Take(bought, 7, 7, has, false, sum);
	AssertEq("not twice", sum.cash, 0);
	delete has;
	delete bought;
}

/** TF2 puts back the list and the spending of the checkpoint together: the same cash comes back once more. */
void Test_LostWave()
{
	LostSum sum;
	ArrayList has = Lost_Items(228, 10);
	int earned = 2000, spent = 1175;
	ArrayList bought = Lost_Soldier();
	AutoLost_Take(bought, 3, 3, has, true, sum);
	AssertEq("before the loss", earned - (spent - sum.cash), 1625);
	delete bought;
	bought = Lost_Soldier();
	AutoLost_Take(bought, 3, 3, has, true, sum);
	AssertEq("after the loss", earned - (spent - sum.cash), 1625);
	delete bought;
	delete has;
}

void Test_LostSane()
{
	ArrayList bought = Lost_Soldier();
	AssertTrue("a real list", AutoLost_Sane(bought));
	Lost_Buy(bought, 3, 205, -5, 100);
	AssertFalse("no such upgrade", AutoLost_Sane(bought));
	bought.Clear();
	Lost_Buy(bought, 40, 205, 5, 100);
	AssertFalse("no such class", AutoLost_Sane(bought));
	delete bought;
}
