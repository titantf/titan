// Tests of the upgrades that follow a player's weapon slot (titan-mvm/autoupgrade-carry-pure.sp, #1647):
// onto a robot, giant, Legend or Titan loadout weapon and back, what does not fit is paid back once, also
// after a lost wave, and the mark that says what an upgrade was. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/autoupgrade-text.sp"
#include "../titan-mvm/autoupgrade-lost-pure.sp"
#include "../titan-mvm/autoupgrade-carry-pure.sp"

#define OWN 205       // the player's rocket launcher
#define ROBOT 18      // a robot's
#define LEGEND 730    // a Legend's
#define ACCOUNT 7

/** TITAN_CHAT_PRINT_BYTES (titan/common/chat.inc) less the closing NUL: a longer line is cut. */
#define CHAT_LINE_MAX 249

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm upgrades on custom weapons",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/autoupgrade-carry-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-upgrade-carry");
	Tests_Run("own upgrades go onto a robot weapon and back", Test_ThereAndBack);
	Tests_Run("from a robot weapon to a Legend's", Test_CustomToCustom);
	Tests_Run("again after a death or resupply", Test_Again);
	Tests_Run("what does not fit is paid back once", Test_Refused);
	Tests_Run("what was bought for the weapon itself stays", Test_BoughtOnIt);
	Tests_Run("a lost wave", Test_LostWave);
	Tests_Run("other slots, classes and players", Test_Others);
	Tests_Run("the swap refund leaves carried upgrades alone", Test_SwapRefund);
	Tests_Run("AutoCarry_Mark", Test_Marks);
	Tests_Run("the station's refund keeps Fast mode's cash", Test_RespecCash);
	Tests_Run("AUTO_TEXT_CARRIED", Test_ChatLines);
	Tests_End();
}

/** A mission of 400 cash with Fast mode's 29,600 on top. */
void Test_RespecCash()
{
	// 5,000 spent: TF2 gives 400, the player has all 30,000 again.
	AssertEq("the bonus is back", AutoCarry_RespecCash(25000, 400, 30000, true), 30000);
	// Nothing bought: the count drops to 400 too.
	AssertEq("nothing bought, nothing lost", AutoCarry_RespecCash(30000, 400, 30000, false), 30000);
	AssertEq("a refused refund adds nothing", AutoCarry_RespecCash(25000, 25000, 54600, false), 25000);
	AssertEq("without Fast mode it is TF2's count", AutoCarry_RespecCash(100, 400, 400, true), 400);
	// 29,600 spent, exactly the bonus: TF2's count is the 400 the player had left.
	AssertEq("the bonus spent to the last coin", AutoCarry_RespecCash(400, 400, 30000, true), 30000);
}

static void Buy(ArrayList bought, int class, int item, int upgrade, int cost)
{
	LostEntry entry;
	entry.class = class;
	entry.item = item;
	entry.upgrade = upgrade;
	entry.cost = cost;
	entry.mark = AutoCarry_Mark(upgrade);
	bought.PushArray(entry, sizeof(entry));
}

/** A Soldier's: two on the launcher, body, shotgun, canteen. */
static ArrayList Soldier()
{
	ArrayList bought = new ArrayList(sizeof(LostEntry));
	Buy(bought, 3, OWN, 4, 400);
	Buy(bought, 3, LOST_BODY, 30, 150);
	Buy(bought, 3, OWN, 5, 300);
	Buy(bought, 3, 10, 6, 125);
	Buy(bought, 3, 489, 50, 100);
	return bought;
}

static int Worth(ArrayList bought)
{
	int cash = 0;
	for (int i = 0; i < bought.Length; i++)
	{
		cash += bought.Get(i, LostEntry::cost);
	}
	return cash;
}

static int CountOn(ArrayList bought, int class, int item)
{
	ArrayList which = new ArrayList();
	AutoCarry_On(bought, class, item, which);
	int count = which.Length;
	delete which;
	return count;
}

/** Auto-upgrade buys one for the robot weapon that the station does not list for it: a resupply keeps it. */
void Test_BoughtOnIt()
{
	ArrayList bought = Soldier();
	Buy(bought, 3, ROBOT, 9, 550);
	ArrayList from = new ArrayList();
	from.Push(OWN);
	ArrayList which = new ArrayList();
	CarrySum sum;
	AutoCarry_Retag(bought, 3, from, ROBOT, which, sum);
	AssertEq("came from the launcher", sum.moved, 2);
	AssertTrue("asks about the first", AutoCarry_Asks(which, 0));
	AssertTrue("asks about the second", AutoCarry_Asks(which, 2));
	AssertFalse("not about the one bought for it", AutoCarry_Asks(which, 5));

	which.Clear();
	AutoCarry_Retag(bought, 3, from, ROBOT, which, sum);
	AssertEq("a resupply asks about none", which.Length, 0);
	delete which;
	delete from;
	delete bought;
}

/**
 * The Soldier has `item` in the slot now, as AutoCarry_Put does it. `all`: a new custom weapon. TF2 turns down
 * the upgrade `refuse` (-1 none).
 */
static void Put(ArrayList bought, ArrayList used, int item, bool all, int refuse, CarrySum sum)
{
	CarrySum none;
	sum = none;
	if (all)
	{
		AutoCarry_Use(used, ACCOUNT, 3, 0, item);
	}
	ArrayList from = AutoCarry_UsedIn(used, ACCOUNT, 3, 0);
	from.Push(OWN);
	ArrayList which = new ArrayList();
	AutoCarry_Retag(bought, 3, from, item, which, sum);
	if (all)
	{
		AutoCarry_On(bought, 3, item, which);
	}
	ArrayList refused = new ArrayList();
	for (int i = 0; i < which.Length; i++)
	{
		if (bought.Get(which.Get(i), LostEntry::upgrade) == refuse)
		{
			refused.Push(which.Get(i));
		}
	}
	AutoCarry_PayBack(bought, which, refused, sum);
	delete refused;
	delete which;
	delete from;
}

void Test_ThereAndBack()
{
	ArrayList bought = Soldier();
	ArrayList used = new ArrayList(sizeof(CarryUsed));
	CarrySum sum;
	Put(bought, used, ROBOT, true, -1, sum);
	AssertEq("both moved", sum.moved, 2);
	AssertEq("from the own launcher", sum.from, OWN);
	AssertEq("both work", sum.kept, 2);
	AssertEq("worth", sum.worth, 700);
	AssertEq("nothing back", sum.cash, 0);
	AssertEq("on the robot weapon", CountOn(bought, 3, ROBOT), 2);
	AssertEq("none on the own one", CountOn(bought, 3, OWN), 0);
	AssertEq("no money made or lost", Worth(bought), 1075);

	Buy(bought, 3, ROBOT, 7, 250); // bought with the robot weapon in the hands
	Put(bought, used, OWN, false, -1, sum);
	AssertEq("all three on the own launcher", CountOn(bought, 3, OWN), 3);
	AssertEq("moved back", sum.moved, 3);
	Put(bought, used, OWN, false, -1, sum);
	AssertEq("not again", sum.moved, 0);
	AssertEq("still the same money", Worth(bought), 1325);
	delete used;
	delete bought;
}

void Test_CustomToCustom()
{
	ArrayList bought = Soldier();
	ArrayList used = new ArrayList(sizeof(CarryUsed));
	CarrySum sum;
	Put(bought, used, ROBOT, true, -1, sum);
	Buy(bought, 3, ROBOT, 7, 250);
	Put(bought, used, LEGEND, true, -1, sum);
	AssertEq("all on the Legend's", CountOn(bought, 3, LEGEND), 3);
	AssertEq("from the robot weapon", sum.from, ROBOT);
	AssertEq("two custom weapons known", used.Length, 2);
	delete used;
	delete bought;
}

void Test_Again()
{
	ArrayList bought = Soldier();
	ArrayList used = new ArrayList(sizeof(CarryUsed));
	CarrySum sum;
	Put(bought, used, ROBOT, true, -1, sum);
	Put(bought, used, ROBOT, true, -1, sum);
	AssertEq("a new weapon gets both", sum.kept, 2);
	AssertEq("nothing moves", sum.moved, 0);
	AssertEq("no money", sum.cash, 0);
	AssertEq("known once", used.Length, 1);

	// A robot weapon with the number of the player's own.
	Put(bought, used, OWN, true, -1, sum);
	Put(bought, used, OWN, true, -1, sum);
	AssertEq("the same item number", sum.kept, 2);
	delete used;
	delete bought;
}

void Test_Refused()
{
	ArrayList bought = Soldier();
	ArrayList used = new ArrayList(sizeof(CarryUsed));
	CarrySum sum;
	Put(bought, used, ROBOT, true, 4, sum);
	AssertEq("one fits", sum.kept, 1);
	AssertEq("one does not", sum.refused, 1);
	AssertEq("its price", sum.cash, 400);
	AssertEq("out of the list", bought.Length, 4);
	AssertEq("list and cash are what was paid", Worth(bought) + sum.cash, 1075);
	Put(bought, used, ROBOT, true, 4, sum);
	AssertEq("not twice", sum.cash, 0);
	Put(bought, used, OWN, false, 4, sum);
	AssertEq("not on the way back", sum.cash, 0);
	AssertEq("the other one is back", CountOn(bought, 3, OWN), 1);
	delete used;
	delete bought;
}

/** TF2 puts the list and the spending of the checkpoint back together: the same cash comes back once more. */
void Test_LostWave()
{
	int earned = 2000, spent = 1075;
	ArrayList used = new ArrayList(sizeof(CarryUsed));
	CarrySum sum;
	ArrayList bought = Soldier();
	Put(bought, used, ROBOT, true, 4, sum);
	AssertEq("before the loss", earned - (spent - sum.cash), 1325);
	delete bought;
	bought = Soldier();
	Put(bought, used, ROBOT, true, 4, sum);
	AssertEq("after the loss", earned - (spent - sum.cash), 1325);
	AssertEq("the rest is on the weapon again", CountOn(bought, 3, ROBOT), 1);
	delete bought;
	delete used;
}

void Test_Others()
{
	ArrayList bought = Soldier();
	Buy(bought, 6, OWN, 4, 500); // another class, the same number
	ArrayList used = new ArrayList(sizeof(CarryUsed));
	AutoCarry_Use(used, ACCOUNT, 3, 1, 10);
	AutoCarry_Use(used, ACCOUNT + 1, 3, 0, 489);
	CarrySum sum;
	Put(bought, used, ROBOT, true, -1, sum);
	AssertEq("only the launcher's", sum.moved, 2);
	AssertEq("the shotgun keeps its own", CountOn(bought, 3, 10), 1);
	AssertEq("the body too", CountOn(bought, 3, LOST_BODY), 1);
	AssertEq("the canteen too", CountOn(bought, 3, 489), 1);
	AssertEq("the other class too", CountOn(bought, 6, OWN), 1);
	ArrayList items = AutoCarry_UsedIn(used, ACCOUNT, 3, 0);
	AssertEq("one in this slot", items.Length, 1);
	AssertEq("the robot weapon", items.Get(0), ROBOT);
	delete items;
	delete used;
	delete bought;
}

void Test_SwapRefund()
{
	ArrayList bought = Soldier();
	ArrayList used = new ArrayList(sizeof(CarryUsed));
	CarrySum sum;
	Put(bought, used, ROBOT, true, -1, sum);
	ArrayList has = new ArrayList();
	has.Push(OWN); // in the loadout
	has.Push(ROBOT); // in the hands
	has.Push(10);
	LostSum lost;
	AutoLost_Take(bought, 3, 3, has, true, lost);
	AssertEq("nothing is paid back for a carried upgrade", lost.cash, 0);
	delete has;
	delete used;
	delete bought;
}

void Test_Marks()
{
	AssertEq("the first", AutoCarry_MarkId(AutoCarry_Mark(0), 1), 0);
	AssertEq("the last", AutoCarry_MarkId(AutoCarry_Mark(CARRY_MARK_MOST), CARRY_MARK_MOST + 1), CARRY_MARK_MOST);
	AssertEq("not known", AutoCarry_MarkId(AutoCarry_Mark(5), 5), -1);
	AssertEq("empty bytes", AutoCarry_MarkId(0, 100), -1);
	AssertEq("other bytes", AutoCarry_MarkId(0xFFFF, CARRY_MARK_MOST + 1), -1);
	ArrayList bought = Soldier();
	ArrayList used = new ArrayList(sizeof(CarryUsed));
	CarrySum sum;
	Put(bought, used, ROBOT, true, -1, sum);
	AssertEq("the mark moves with the upgrade", AutoCarry_MarkId(bought.Get(2, LostEntry::mark), 100), 5);
	delete used;
	delete bought;
}

void Test_ChatLines()
{
	char line[256];
	FormatEx(line, sizeof(line), AUTO_TEXT_CARRIED, 1000);
	AssertTrue("all of them", strlen(TITAN_TAG) + strlen(line) <= CHAT_LINE_MAX);
	FormatEx(line, sizeof(line), AUTO_TEXT_CARRIED_SOME, 1000, "1,000,000,000");
	AssertTrue("some of them", strlen(TITAN_TAG) + strlen(line) <= CHAT_LINE_MAX);
	FormatEx(line, sizeof(line), AUTO_TEXT_CARRIED_NONE, "1,000,000,000");
	AssertTrue("none of them", strlen(TITAN_TAG) + strlen(line) <= CHAT_LINE_MAX);
}
