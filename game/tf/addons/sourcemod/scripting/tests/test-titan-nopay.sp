// Tests of the idle server rule (include/titan/nopay.inc, #1728): when play pays
// nothing, and which law codes still count. scripts/game/idle-pay.test.ts keeps
// the codes equal to the API's list.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/nopay>

#include "harness.sp"

public Plugin myinfo =
{
	name = "Titan tests: nopay",
	author = "Titan",
	description = "SourceMod tests of the idle server pay rule",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-nopay");
	Tests_Run("TitanNoPay_ServerType", Test_ServerType);
	Tests_Run("TitanNoPay_CodeCounts", Test_CodeCounts);
	Tests_Run("TitanNoPay_LawCounts", Test_LawCounts);
	Tests_End();
}

void Test_ServerType()
{
	AssertTrue("the live server", TitanNoPay_ServerType("Idle", true));
	AssertTrue("by the type alone", TitanNoPay_ServerType("Idle", false));
	AssertTrue("any case, inside a longer type", TitanNoPay_ServerType("HK idle 1", false));
	AssertTrue("sandbox", TitanNoPay_ServerType("Sandbox", false));
	AssertTrue("titan_idle before the type is set", TitanNoPay_ServerType("Unknown", true));
	AssertFalse("a normal server", TitanNoPay_ServerType("Unknown", false));
	AssertFalse("MvM", TitanNoPay_ServerType("Attack on Teufort", false));
	AssertFalse("no type", TitanNoPay_ServerType("", false));
}

void Test_CodeCounts()
{
	AssertTrue("time played", TitanNoPay_CodeCounts("play_time"));
	AssertTrue("time played while not AFK", TitanNoPay_CodeCounts("play_active"));
	AssertTrue("the inventory opened", TitanNoPay_CodeCounts("open_inventory"));
	AssertTrue("being there at the New Year show", TitanNoPay_CodeCounts("newyear_show"));
	AssertTrue("a job by its end", TitanNoPay_CodeCounts("finish_job_guild"));
	AssertTrue("a bowling pin", TitanNoPay_CodeCounts("bowl_pin"));
	static const char play[][] = { "kill", "kill_assist", "damage", "win_round", "play_round", "xp", "capture", "" };
	for (int i = 0; i < sizeof(play); i++)
	{
		AssertFalse(play[i], TitanNoPay_CodeCounts(play[i]));
	}
}

void Test_LawCounts()
{
	AssertTrue("a kill with titan_idle_law 1", TitanNoPay_LawCounts("kill", true));
	AssertTrue("damage with titan_idle_law 1", TitanNoPay_LawCounts("damage", true));
	AssertFalse("a kill with titan_idle_law 0", TitanNoPay_LawCounts("kill", false));
	AssertTrue("a bowling pin with titan_idle_law 0", TitanNoPay_LawCounts("bowl_pin", false));
	AssertTrue("time played with titan_idle_law 0", TitanNoPay_LawCounts("play_time", false));
}
