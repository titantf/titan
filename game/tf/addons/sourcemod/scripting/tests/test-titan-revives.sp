// Tests of the text and timing of titan-revives' HUD box
// (titan-revives/box_pure.sp, #1438) and of the rules that keep a respawn
// waiting for a revive (hold_pure.sp, #1680). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <titan/common/utf8>

#include "harness.sp"
#include "../titan-revives/box_pure.sp"
#include "../titan-revives/hold_pure.sp"
#include "../titan-revives/round_pure.sp"

/** titan_revive_hold_grace and titan_revive_hold_limit in these tests. */
#define GRACE 2.0
#define LIMIT 20.0

public Plugin myinfo =
{
	name = "Titan tests: titan-revives",
	author = "Titan",
	description = "SourceMod tests of titan-revives/box_pure.sp and hold_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-revives");
	Tests_Run("Box_Text", Test_Text);
	Tests_Run("Box_EndText", Test_EndText);
	Tests_Run("Box_Due", Test_Due);
	Tests_Run("Hold start", Test_HoldStart);
	Tests_Run("Hold grace", Test_HoldGrace);
	Tests_Run("Hold limit", Test_HoldLimit);
	Tests_Run("Hold limit without a respawn time", Test_HoldLimitUnknown);
	Tests_Run("Hold death animation", Test_HoldDying);
	Tests_Run("Hold own choice", Test_HoldChoice);
	Tests_Run("Hold clean state", Test_HoldClean);
	Tests_Run("Hold_IsOverride", Test_HoldOverride);
	Tests_Run("Round_TakesRevives", Test_Round);
	Tests_End();
}

void Test_Round()
{
	AssertTrue("a running round", Round_TakesRevives(RoundState_RoundRunning, false, false));
	AssertTrue("setup", Round_TakesRevives(RoundState_Preround, false, false));
	AssertFalse("won", Round_TakesRevives(RoundState_TeamWin, false, false));
	AssertFalse("the map is over", Round_TakesRevives(RoundState_GameOver, false, false));
	AssertFalse("Sudden Death", Round_TakesRevives(RoundState_Stalemate, false, false));
	AssertTrue("a running arena round", Round_TakesRevives(RoundState_Stalemate, false, true));
	AssertFalse("an arena round that is won", Round_TakesRevives(RoundState_TeamWin, false, true));
	AssertTrue("MvM between waves", Round_TakesRevives(RoundState_BetweenRounds, true, false));
	AssertTrue("MvM keeps TF2's rules", Round_TakesRevives(RoundState_TeamWin, true, false));
}

void Test_Text()
{
	char text[REVIVE_BOX_LEN];
	Box_Text("Scout", 0, 40, 75, text, sizeof(text));
	AssertStrEq("alone", text, "Reviving Scout  40 / 75");
	Box_Text("Scout", 1, 40, 75, text, sizeof(text));
	AssertStrEq("one other", text, "Reviving Scout with 1 other merc  40 / 75");
	Box_Text("Scout", 3, 40, 75, text, sizeof(text));
	AssertStrEq("more", text, "Reviving Scout with 3 other mercs  40 / 75");
	Box_Text("Scout", 0, 80, 75, text, sizeof(text));
	AssertStrEq("never over the top", text, "Reviving Scout  75 / 75");
	Box_Text("Scout", 0, -5, 75, text, sizeof(text));
	AssertStrEq("never under zero", text, "Reviving Scout  0 / 75");
	Box_Text("%attack%", 0, 1, 75, text, sizeof(text));
	AssertEq("no key bind in a name", StrContains(text, "%"), -1);
	// 31 bytes is the longest name TF2 keeps; every % grows to 3 bytes.
	Box_Text("%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%", 99, 1000, 1000, text, sizeof(text));
	AssertTrue("the health fits behind the longest name", StrContains(text, "1000 / 1000") > 0);
}

void Test_EndText()
{
	char text[REVIVE_BOX_LEN];
	Box_EndText("Scout", true, text, sizeof(text));
	AssertStrEq("revived", text, "Revive over: Scout is back up");
	Box_EndText("Scout", false, text, sizeof(text));
	AssertStrEq("stepped away", text, "Stopped reviving Scout");
	Box_EndText("100%", false, text, sizeof(text));
	AssertEq("no percent sign", StrContains(text, "%"), -1);
}

void Test_Due()
{
	AssertFalse("not every tick", Box_Due(0.25, true));
	AssertTrue("every second tick", Box_Due(0.5, true));
	AssertFalse("the same text waits", Box_Due(1.0, false));
	AssertTrue("but goes again before TF2 hides it", Box_Due(2.0, false));
}

/** A tick at `now` of a player TF2 respawns at `next`. */
int Tick(ReviveHold hold, float now, bool reviving, float next)
{
	return Hold_Step(hold, now, reviving, true, next, GRACE, LIMIT);
}

void Test_HoldStart()
{
	ReviveHold hold;
	hold.Reset();
	AssertEq("nobody revives: TF2 respawns", Tick(hold, 100.0, false, 101.0), HoldStep_None);
	AssertFalse("no hold", hold.Active());
	AssertEq("a teammate revives", Tick(hold, 100.5, true, 101.0), HoldStep_Hold);
	AssertTrue("held", hold.Active());
	AssertFalse("the respawn timer still runs", hold.due);
	AssertTrue("nothing waited yet", hold.waited == 0.0);
	// TF2 moved on to the next wave at 111.0.
	AssertEq("still held past the wave", Tick(hold, 101.5, true, 111.0), HoldStep_Hold);
	AssertTrue("the respawn time passed", hold.due);
	AssertTrue("waited from that wave on", FloatAbs(hold.waited - 0.5) < 0.01);
	AssertTrue("and up to now", FloatAbs(Hold_Waited(hold, 101.75) - 0.75) < 0.01);
}

void Test_HoldGrace()
{
	ReviveHold hold;
	hold.Reset();
	Tick(hold, 100.0, true, 100.5);
	Tick(hold, 101.0, true, 110.5);
	AssertEq("the reviver left", Tick(hold, 101.25, false, 110.5), HoldStep_Hold);
	AssertEq("grace", hold.phase, Hold_Grace);
	AssertEq("they come back", Tick(hold, 102.0, true, 110.5), HoldStep_Hold);
	AssertEq("reviving again", hold.phase, Hold_Reviving);
	AssertEq("the grace starts anew", Tick(hold, 103.75, false, 110.5), HoldStep_Hold);
	AssertEq("the grace is over", Tick(hold, 104.0, false, 110.5), HoldStep_Stopped);
	AssertTrue("and the respawn is due", hold.due);

	hold.Reset();
	Hold_Step(hold, 100.0, true, true, 100.0, 0.0, LIMIT);
	AssertEq("no grace at 0", Hold_Step(hold, 100.25, false, true, 110.0, 0.0, LIMIT), HoldStep_Stopped);
}

void Test_HoldLimit()
{
	ReviveHold hold;
	hold.Reset();
	// Ten seconds of revives before the respawn time cost nothing.
	Tick(hold, 90.0, true, 100.0);
	AssertEq("before the respawn time", Tick(hold, 99.0, true, 100.0), HoldStep_Hold);
	AssertEq("just under the limit", Tick(hold, 119.5, true, 130.0), HoldStep_Hold);
	AssertEq("the limit", Tick(hold, 120.0, true, 130.0), HoldStep_Limit);

	// Step on and off the marker: the waits add up.
	hold.Reset();
	Tick(hold, 100.0, true, 100.0);
	Tick(hold, 112.0, true, 110.0);
	hold.Stop(false);
	AssertFalse("stopped", hold.Active());
	AssertEq("a second revive", Tick(hold, 120.0, true, 120.0), HoldStep_Hold);
	AssertEq("counts on from the first", Tick(hold, 128.0, true, 130.0), HoldStep_Limit);
	hold.Stop(true);
	AssertEq("no third one", Tick(hold, 129.0, true, 130.0), HoldStep_None);
}

void Test_HoldLimitUnknown()
{
	ReviveHold hold;
	hold.Reset();
	Tick(hold, 100.0, true, 0.0);
	AssertEq("held", Tick(hold, 110.0, true, 0.0), HoldStep_Hold);
	AssertFalse("never due", hold.due);
	AssertEq("but the limit still ends it", Tick(hold, 120.0, true, 0.0), HoldStep_Limit);

	// No Respawns: the next respawn is far away, so the revive costs nothing.
	hold.Reset();
	Tick(hold, 100.0, true, 99999.0);
	AssertEq("a locked respawn has no limit", Tick(hold, 200.0, true, 99999.0), HoldStep_Hold);
	AssertFalse("and is never due", hold.due);
}

void Test_HoldDying()
{
	// mp_disable_respawn_times 1: the respawn time is always in the past.
	ReviveHold hold;
	hold.Reset();
	Hold_Step(hold, 100.0, true, false, 95.0, GRACE, LIMIT);
	Hold_Step(hold, 105.0, true, false, 95.0, GRACE, LIMIT);
	AssertFalse("not due in the death animation", hold.due);
	AssertTrue("nor counted", hold.waited == 0.0);
	Hold_Step(hold, 105.25, true, true, 95.0, GRACE, LIMIT);
	AssertTrue("due after it", hold.due);
	AssertTrue("counted from there", FloatAbs(hold.waited - 0.25) < 0.01);
}

void Test_HoldChoice()
{
	ReviveHold hold;
	hold.Reset();
	Tick(hold, 100.0, true, 100.0);
	AssertTrue("may choose", hold.due);
	hold.Stop(true);
	AssertFalse("no hold any more", hold.Active());
	AssertEq("the reviver does not start it again", Tick(hold, 100.25, true, 110.0), HoldStep_None);
	AssertEq("over for this death", hold.phase, Hold_Over);
}

void Test_HoldClean()
{
	ReviveHold hold;
	hold.Reset();
	Tick(hold, 100.0, true, 100.0);
	Tick(hold, 110.0, true, 110.0);
	hold.Stop(true);
	hold.Reset();
	AssertEq("no phase", hold.phase, Hold_None);
	AssertFalse("not due", hold.due);
	AssertTrue("nothing waited", hold.waited == 0.0 && Hold_Waited(hold, 500.0) == 0.0);
	AssertEq("the next death is held again", Tick(hold, 200.0, true, 205.0), HoldStep_Hold);
	AssertTrue("with its own respawn time", hold.nextSpawn == 205.0);
}

void Test_HoldOverride()
{
	AssertTrue("the map's 8 seconds", Hold_IsOverride(8.0, 100.0, 108.0));
	AssertFalse("none", Hold_IsOverride(-1.0, 100.0, 108.0));
	AssertFalse("another field", Hold_IsOverride(3.0, 100.0, 108.0));
	AssertFalse("zero", Hold_IsOverride(0.0, 100.0, 100.0));
	AssertFalse("no respawn time known", Hold_IsOverride(8.0, -8.0, 0.0));
}
