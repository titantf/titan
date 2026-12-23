// Tests of the upgrade names and the packing of the auto-upgrade hint (titan-mvm/autoupgrade-names.sp,
// #1327): readable names, the fallback, and pages that never cut or drop an upgrade; of the text form
// of a player's own upgrade order (titan-mvm/autoupgrade-order-pure.sp); of whose list the station has and
// who buys from it (titan-mvm/autoupgrade-lists.sp, #1596); and that TF2 shows the whole of
// each chat line about it (titan-mvm/autoupgrade-text.sp, #1550). Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/autoupgrade-text.sp"
#include "../titan-mvm/autoupgrade-lists.sp"
#include "../titan-mvm/autoupgrade-names.sp"
#include "../titan-mvm/autoupgrade-order-pure.sp"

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
	Tests_Run("AutoOrder_Read", Test_OrderText);
	Tests_Run("AutoOrder_Toggle", Test_OrderChange);
	Tests_Run("AutoOrder_Rank", Test_OrderRank);
	Tests_Run("AUTO_TEXT", Test_ChatLines);
	Tests_Run("AutoLists_Of", Test_ListNames);
	Tests_Run("AutoLists_Holds", Test_ListBuyers);
	Tests_Run("AutoLists_Useless", Test_ListUseless);
	Tests_End();
}

/** TITAN_CHAT_LINE_BYTES (titan/common/chat.inc) less the closing NUL: a longer line is cut. */
#define CHAT_LINE_MAX 252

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
		"scripts/ma_pu/mvm_pu_.txt", "scripts/ma_pu/mvm_puheavy.txt", "scripts/mvm_pu_heavy/list.txt"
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
